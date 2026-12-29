using System.Text.Json;
using Microsoft.AspNetCore.SignalR;
using RealtimeHub.Auth;
using RealtimeHub.Presence;

namespace RealtimeHub.Slides;

// What the hub can call on a client. Method names are what the JS client
// listens for with connection.on("UserJoined", ...).
public interface ISlideClient
{
    Task UserJoined(Participant participant);
    Task UserLeft(string connectionId);
    Task ViewportUpdated(ViewportUpdate update);
    Task SketchUpdated(SketchUpdate update);
    Task ScreenUpdated(ScreenUpdate update);
    Task NavigationChanged(NavigationMode mode);
    // Only to them and the host - nobody else needs to know.
    Task ParticipantUpdated(Participant participant);
    Task RequestReceived(HostRequest request);
    Task AnnotationOp(StampedOp op);
    Task DocUpdated(DocUpdate update);
    Task DocEditorsChanged(DocEditors editors);
    // Null once it's been dropped.
    Task ComparisonChanged(Comparison? comparison);
    // Null once it's been finished or dropped.
    Task SharedCountChanged(SharedCount? sharedCount);
    Task SharedDotAdded(SharedDotAdded added);
    Task SharedDotRemoved(SharedDotRemoved removed);
    Task MessageWaiting(MessageWaiting waiting);
}

// One SignalR group per room, and a room is a session - its collection's
// id (see JoinSession). A connection is in at most one room at a
// time - joining another just moves it. Everyone is signed in (see
// Program.cs), and who they are comes from their Keycloak token, or for a
// guest from an invite link, their guest token (see Auth/GuestTokens.cs).
// Each open shared doc gets its own group inside the room. Shared count
// methods are in SlideHub.SharedCount.cs.
public partial class SlideHub(SlideRooms rooms, RoomChecks checks, ISessionAccess sessions, ILogger<SlideHub> logger) : Hub<ISlideClient>
{
    public const int MaxDocIdLength = 128;
    public const int MaxDocUpdateBytes = 64 * 1024;
    // Everything typed in one form while it's open, tens of thousands of letters.
    public const int MaxDocBytes = 1024 * 1024;
    // Forms one person has open in a room. The viewer opens one or two.
    public const int MaxDocsEach = 20;
    public const int MaxRoiGeoJsonLength = 16 * 1024;
    public const int MaxComparisonDots = 10_000;
    public const int MaxSharedDots = 10_000;
    public const int MaxScreenLength = 4 * 1024;
    public const int MaxSketchTools = 8;
    public const int MaxSketchToolLength = 32;
    // All of one person's together, since anyone joining is sent the lot.
    public const int MaxSketchLength = 1024 * 1024;
    // From view only, which is a ruler.
    public const int MaxViewOnlySketchLength = 1024;
    public const int MaxRequestKindLength = 32;
    public const int MaxRequestDataLength = 4 * 1024;

    public static string GroupName(string roomId) => $"room:{roomId}";
    public static string DocGroupName(string roomId, string docId) => $"doc:{roomId}:{docId}";

    // roomId is the session's collection id. Only people in the session get
    // in - annotation-store says who is (see SessionAccess).
    public async Task<JoinResult> JoinSession(string roomId)
    {
        if (string.IsNullOrWhiteSpace(roomId)) throw new HubException("roomId is required");
        var user = Context.User ?? throw new HubException("Sign in first");
        if (user.IsGuest()) throw new HubException("Guest links join with JoinAsGuest");
        var userId = user.UserId();
        var role = await RoleIn(roomId, userId, AccessToken())
            ?? throw new HubException("You're not in that session, or it's ended");

        var result = await EnterRoom(roomId, userId, user.DisplayName(), role, guest: false);
        logger.LogInformation("{UserId} joined session {RoomId} ({Count} others)",
            userId, roomId, result.Others.Count);
        return result;
    }

    // Someone from an invite link without an account (see docs/guests.md).
    // Only into the session their token is for, and always view only. The
    // name is only kept in the room, so it's never logged - just the guest id.
    public async Task<JoinResult> JoinAsGuest(string roomId, string name)
    {
        if (string.IsNullOrWhiteSpace(roomId)) throw new HubException("roomId is required");
        var user = Context.User;
        if (user is null || !user.IsGuest()) throw new HubException("JoinAsGuest is for guest links - use JoinSession");
        if (roomId != user.GuestSessionId()) throw new HubException("Your link is for a different session");
        var (displayName, problem) = GuestName.Check(name);
        if (problem is not null) throw new HubException(problem);

        // annotation-store says viewer for a guest's own session, so this is
        // just to turn them away once it's ended.
        var guestId = user.UserId();
        if (await RoleIn(roomId, guestId, AccessToken()) is null)
            throw new HubException("That session has ended");

        var result = await EnterRoom(roomId, guestId, displayName!, SessionRole.Viewer, guest: true);
        logger.LogInformation("{UserId} joined session {RoomId} as a guest ({Count} others)",
            guestId, roomId, result.Others.Count);
        return result;
    }

    // Not being able to ask is said as that, rather than telling someone
    // they're not in a session they are in.
    private async Task<SessionRole?> RoleIn(string roomId, string userId, string accessToken)
    {
        try
        {
            return await sessions.RoleInAsync(roomId, userId, accessToken, Context.ConnectionAborted);
        }
        catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !Context.ConnectionAborted.IsCancellationRequested))
        {
            logger.LogWarning("Couldn't check {UserId} is in session {RoomId}: {Problem}", userId, roomId, e.Message);
            throw new HubException("Couldn't check you're in that session - try again");
        }
    }

    private async Task<JoinResult> EnterRoom(string roomId, string userId, string displayName, SessionRole role, bool guest)
    {
        await LeaveCurrentRoom();

        // Into the group before the snapshot, as OpenDoc does, so nothing falls between them.
        await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(roomId));
        var result = rooms.Join(roomId, Context.ConnectionId, userId, displayName, role, guest);
        checks.Watch(Context, AccessToken());
        await Clients.OthersInGroup(GroupName(roomId)).UserJoined(result.Me);
        // They've just been added to it as invited, so everyone else's list is out of date.
        if (result.Comparison is { Revealed: false })
            await Clients.OthersInGroup(GroupName(roomId)).ComparisonChanged(result.Comparison);
        if (result.SharedCount is not null)
            await Clients.OthersInGroup(GroupName(roomId)).SharedCountChanged(result.SharedCount);
        return result;
    }

    public Task LeaveSession() => LeaveCurrentRoom();

    // Clients throttle this to ~10/sec, the hub just passes it on.
    public async Task UpdateViewport(Viewport viewport)
    {
        if (viewport is null) throw new HubException("viewport is required");
        if (SketchChecks.Problem(viewport) is { } problem) throw new HubException(problem);
        var me = rooms.SetViewport(Context.ConnectionId, viewport) ?? throw NotJoined();
        await Clients.OthersInGroup(GroupName(me.RoomId))
            .ViewportUpdated(new ViewportUpdate(Context.ConnectionId, viewport));
    }

    // Kept on the participant like the viewport, one per tool - a new one
    // for a tool replaces that tool's last one.
    public async Task UpdateSketch(Sketch sketch)
    {
        if (sketch is null) throw new HubException("sketch is required - ClearSketch clears one");
        ValidateTool(sketch.Tool, "sketch.tool");
        // A missing data field can't be serialised back out, so it would
        // break the relay rather than just this call.
        if (sketch.Data.ValueKind == JsonValueKind.Undefined)
            throw new HubException("sketch.data is required");
        if (SketchChecks.Problem(sketch) is { } problem) throw new HubException(problem);

        var me = Counting(() => rooms.SetSketch(Context.ConnectionId, sketch.Tool, sketch)) ?? throw NotJoined();
        await Clients.OthersInGroup(GroupName(me.RoomId))
            .SketchUpdated(new SketchUpdate(Context.ConnectionId, sketch.Tool, sketch));
    }

    // Done or given up with that tool. The others stay.
    public async Task ClearSketch(string tool)
    {
        ValidateTool(tool, "tool");
        var me = rooms.SetSketch(Context.ConnectionId, tool, null) ?? throw NotJoined();
        await Clients.OthersInGroup(GroupName(me.RoomId))
            .SketchUpdated(new SketchUpdate(Context.ConnectionId, tool, null));
    }

    private static void ValidateTool(string tool, string name)
    {
        if (string.IsNullOrWhiteSpace(tool)) throw new HubException($"{name} is required");
        if (tool.Length > MaxSketchToolLength) throw new HubException($"{name} is longer than {MaxSketchToolLength} characters");
    }

    // What's on screen besides the map, for Present. Kept on the participant
    // like the viewport, so someone joining a Present part way through gets
    // the host's. The hub doesn't look inside it.
    public async Task UpdateScreen(JsonElement screen)
    {
        if (screen.ValueKind != JsonValueKind.Object) throw new HubException("screen has to be an object");
        if (screen.GetRawText().Length > MaxScreenLength)
            throw new HubException($"screen is longer than {MaxScreenLength} characters");

        var me = rooms.SetScreen(Context.ConnectionId, screen) ?? throw NotJoined();
        await Clients.OthersInGroup(GroupName(me.RoomId))
            .ScreenUpdated(new ScreenUpdate(Context.ConnectionId, screen));
    }

    // After the host changes your role, and whenever you get a new token -
    // checked with annotation-store, not taken from the client. Going view only
    // takes you out of any count, and not being in the session any more closes
    // the connection. A guest is always view only and has the one token, so
    // there's nothing to check. accessToken is their one now - the one they
    // connected with has often run out by the time this is called.
    public async Task RefreshRole(string accessToken)
    {
        if (Context.User?.IsGuest() == true) return;
        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        var role = await RoleIn(me.RoomId, me.UserId, accessToken);
        if (role is not null) checks.Watch(Context, accessToken);
        await checks.ApplyAsync(me, role);
    }

    // Host only. to is connection ids, or null for everyone else in the room.
    // Anyone named who isn't in the room is skipped.
    public async Task SendRequest(IReadOnlyList<string>? to, string kind, JsonElement? data)
    {
        if (string.IsNullOrWhiteSpace(kind) || kind.Length > MaxRequestKindLength)
            throw new HubException($"kind is required, up to {MaxRequestKindLength} characters");
        if (data is { } d && d.GetRawText().Length > MaxRequestDataLength)
            throw new HubException($"data is longer than {MaxRequestDataLength} characters");
        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        var targets = rooms.RequestTargets(Context.ConnectionId, to)
            ?? throw new HubException("Only the host can ask people to do things");
        if (targets.Count == 0) return;
        await Clients.Clients(targets).RequestReceived(new HostRequest(Context.ConnectionId, me.DisplayName, kind, data));
    }

    // Host only. Goes to everyone, host included.
    public async Task SetNavigation(NavigationMode mode)
    {
        if (!Enum.IsDefined(mode)) throw new HubException("Unknown navigation mode");
        if (rooms.Get(Context.ConnectionId) is null) throw NotJoined();
        var roomId = rooms.SetNavigation(Context.ConnectionId, mode)
            ?? throw new HubException("Only the host can change how people move round");
        await Clients.Group(GroupName(roomId)).NavigationChanged(mode);
    }

    // Says something's waiting in the session's chat, to everyone else in the room.
    // Ids only, and messaging decides who can read it. View only people can talk
    // in it, but guests can't use it at all.
    public async Task NotifySession(Guid conversationId, Guid messageId)
    {
        if (conversationId == Guid.Empty || messageId == Guid.Empty) throw new HubException("conversationId and messageId are required");
        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        if (me.Guest) throw new HubException("Guests can't use the session's chat");
        await Clients.OthersInGroup(GroupName(me.RoomId)).MessageWaiting(new MessageWaiting(conversationId, messageId));
    }

    // Relay only - the sender still saves to annotation-store itself for now.
    // Returns the stamped op so the sender knows its seq too. Not from view only.
    public async Task<StampedOp> SendAnnotationOp(AnnotationOp op)
    {
        if (op.Id == Guid.Empty) throw new HubException("op.id is required");
        // A collection op is just a nudge to fetch the session again, so it has no data.
        if (op.Kind != OpKind.Delete && op.Entity != OpEntity.Collection && op.Data is null)
            throw new HubException("op.data is required for create/update");

        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        var stamped = Counting(() => rooms.Stamp(Context.ConnectionId, op)) ?? throw NotJoined();
        await Clients.OthersInGroup(GroupName(me.RoomId)).AnnotationOp(stamped);
        return stamped;
    }

    // Starts a comparison count on the host's ROI, inviting everyone else in
    // the room. The host is counting straight away.
    public async Task<Comparison> StartComparison(ComparisonSettings settings)
    {
        if (settings is null) throw new HubException("settings are required");
        if (string.IsNullOrWhiteSpace(settings.RoiGeoJson)) throw new HubException("settings.roiGeoJson is required");
        if (settings.RoiGeoJson.Length > MaxRoiGeoJsonLength)
            throw new HubException($"settings.roiGeoJson is longer than {MaxRoiGeoJsonLength} characters");
        if (settings.DotSize <= 0) throw new HubException("settings.dotSize must be above 0");
        if (!double.IsFinite(settings.MatchRadius) || settings.MatchRadius <= 0)
            throw new HubException("settings.matchRadius must be above 0");

        var change = Counting(() => rooms.StartComparison(Context.ConnectionId, settings)) ?? throw NotJoined();
        await Broadcast(change);
        return change.Comparison!.Blind();
    }

    public async Task JoinComparison(Guid comparisonId)
    {
        var change = Counting(() => rooms.JoinComparison(Context.ConnectionId, comparisonId)) ?? throw NotJoined();
        await Broadcast(change);
    }

    // Declines an invite, gives up part way, or closes the results.
    public async Task LeaveComparison(Guid comparisonId)
    {
        var change = rooms.LeaveComparison(Context.ConnectionId, comparisonId);
        if (change is not null) await Broadcast(change);
    }

    public async Task SubmitComparison(Guid comparisonId, IReadOnlyList<ComparisonDot> dots)
    {
        if (dots is null) throw new HubException("dots are required");
        if (dots.Count > MaxComparisonDots) throw new HubException($"More than {MaxComparisonDots} dots");
        if (dots.Any(d => d is null || !double.IsFinite(d.X) || !double.IsFinite(d.Y)))
            throw new HubException("Every dot needs a finite x and y");

        var change = Counting(() => rooms.SubmitComparison(Context.ConnectionId, comparisonId, dots)) ?? throw NotJoined();
        await Broadcast(change);
    }

    // The seed is only used if nobody's editing the doc yet, and never from view
    // only, or they'd be putting text in an editor's form. They get null until
    // an editor opens it, and hear that as DocEditorsChanged.
    public async Task<DocState?> OpenDoc(string docId, byte[] seed)
    {
        ValidateDocId(docId);
        ValidateUpdate(seed, "seed");
        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        var group = DocGroupName(me.RoomId, docId);

        // Into the group before the snapshot, so any update that lands after
        // it still reaches us. Getting one twice is harmless to Yjs, missing
        // one isn't.
        await Groups.AddToGroupAsync(Context.ConnectionId, group);
        DocState? state;
        try
        {
            state = Counting(() => rooms.OpenDoc(Context.ConnectionId, me.RoomId, docId, seed)) ?? throw NotJoined();
        }
        catch (HubException)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, group);
            throw;
        }
        if (state.Updates.Count == 0) return null;

        await Clients.OthersInGroup(group).DocEditorsChanged(new DocEditors(docId, state.Editors));
        logger.LogInformation("{UserId} opened doc {DocId} on {RoomId} ({Editors} editors, {Updates} updates)",
            me.UserId, docId, me.RoomId, state.Editors.Count, state.Updates.Count);
        return state;
    }

    // Not from view only - they can open a doc to watch it, that's all.
    public async Task SendDocUpdate(string docId, byte[] update)
    {
        ValidateUpdate(update, "update");
        var me = rooms.Get(Context.ConnectionId) ?? throw NotJoined();
        if (docId is null || !Counting(() => rooms.AppendDocUpdate(Context.ConnectionId, me.RoomId, docId, update)))
            throw new HubException("Open the doc first");

        await Clients.OthersInGroup(DocGroupName(me.RoomId, docId))
            .DocUpdated(new DocUpdate(docId, Context.ConnectionId, update));
    }

    public async Task CloseDoc(string docId)
    {
        if (docId is null) return;
        var closed = rooms.CloseDoc(Context.ConnectionId, docId);
        if (closed is null) return;
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, DocGroupName(closed.RoomId, docId));
        await AfterDocClosed(closed);
    }

    // SignalR drops the connection from its groups on its own, but the
    // room still needs tidying and everyone else needs telling.
    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        checks.Forget(Context.ConnectionId);
        var left = rooms.Leave(Context.ConnectionId);
        if (left is not null)
        {
            var me = left.Participant;
            await Clients.Group(GroupName(me.RoomId)).UserLeft(me.ConnectionId);
            foreach (var doc in left.Docs) await AfterDocClosed(doc);
            if (left.Comparison is not null) await Broadcast(left.Comparison);
            if (left.SharedCount is not null) await Broadcast(left.SharedCount);
            logger.LogInformation("{UserId} dropped from session {RoomId}", me.UserId, me.RoomId);
        }
        await base.OnDisconnectedAsync(exception);
    }

    private async Task LeaveCurrentRoom()
    {
        checks.Forget(Context.ConnectionId);
        var left = rooms.Leave(Context.ConnectionId);
        if (left is null) return;
        var me = left.Participant;
        await Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(me.RoomId));
        foreach (var doc in left.Docs)
        {
            await Groups.RemoveFromGroupAsync(Context.ConnectionId, DocGroupName(doc.RoomId, doc.DocId));
            await AfterDocClosed(doc);
        }
        await Clients.Group(GroupName(me.RoomId)).UserLeft(me.ConnectionId);
        if (left.Comparison is not null) await Broadcast(left.Comparison);
        if (left.SharedCount is not null) await Broadcast(left.SharedCount);
    }

    // Everyone in the room gets it, sender included, so there's one path
    // for keeping the client's copy up to date.
    private Task Broadcast(ComparisonChange change) =>
        Clients.Group(GroupName(change.RoomId)).ComparisonChanged(change.Comparison?.Blind());

    // Turns the rooms' CountException into a HubException, so the reason
    // gets back to the caller. Used for view only refusals too.
    private static T Counting<T>(Func<T> call)
    {
        try
        {
            return call();
        }
        catch (CountException e)
        {
            throw new HubException(e.Message);
        }
    }

    // Tell whoever still has the doc open, or note that it's gone.
    private async Task AfterDocClosed(ClosedDoc doc)
    {
        if (doc.Editors.Count > 0)
        {
            await Clients.Group(DocGroupName(doc.RoomId, doc.DocId))
                .DocEditorsChanged(new DocEditors(doc.DocId, doc.Editors));
        }
        else
        {
            logger.LogInformation("Dropped doc {DocId} on {RoomId} ({Updates} updates)",
                doc.DocId, doc.RoomId, doc.Updates);
        }
    }

    private static void ValidateDocId(string docId)
    {
        if (string.IsNullOrWhiteSpace(docId)) throw new HubException("docId is required");
        if (docId.Length > MaxDocIdLength) throw new HubException($"docId is longer than {MaxDocIdLength} characters");
    }

    private static void ValidateUpdate(byte[] bytes, string name)
    {
        if (bytes is null || bytes.Length == 0) throw new HubException($"{name} is required");
        if (bytes.Length > MaxDocUpdateBytes) throw new HubException($"{name} is bigger than {MaxDocUpdateBytes} bytes");
    }

    // The token this connection signed in with, to ask annotation-store on
    // the user's behalf. Browsers send it as ?access_token=, anything else in
    // the usual header.
    private string AccessToken()
    {
        var request = Context.GetHttpContext()?.Request;
        if (request is null) return "";
        var fromQuery = request.Query["access_token"].FirstOrDefault();
        if (!string.IsNullOrEmpty(fromQuery)) return fromQuery;
        var header = request.Headers.Authorization.FirstOrDefault() ?? "";
        return header.StartsWith("Bearer ", StringComparison.OrdinalIgnoreCase) ? header["Bearer ".Length..] : "";
    }

    private static HubException NotJoined() => new("Join a session first");
}
