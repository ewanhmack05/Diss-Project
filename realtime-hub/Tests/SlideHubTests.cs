using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using RealtimeHub.Presence;
using RealtimeHub.Slides;

namespace RealtimeHub.Tests;

// Real SignalR clients over real WebSockets, just against the in-memory
// test server rather than a port.
public class SlideHubTests : IClassFixture<HubFactory>
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);
    private readonly HubFactory _factory;

    public SlideHubTests(HubFactory factory)
    {
        _factory = factory;
    }

    // Signed in as userId (see TestAuthHandler), with display name "User {userId}".
    private async Task<HubConnection> ConnectAsync(string userId, string accessToken = "")
    {
        var server = _factory.Server;
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(server.BaseAddress, $"/hubs/slides?test-user={userId}&access_token={accessToken}"), options =>
            {
                options.Transports = HttpTransportType.WebSockets;
                options.SkipNegotiation = true;
                options.WebSocketFactory = async (context, ct) =>
                    await server.CreateWebSocketClient().ConnectAsync(context.Uri, ct);
            })
            .AddJsonProtocol(options => HubJson.Configure(options.PayloadSerializerOptions))
            .Build();
        await connection.StartAsync();
        return connection;
    }

    // Each test gets its own slide so rooms don't leak between tests.
    private static string NewRoom() => $"test-{Guid.NewGuid():N}";

    private static Task<JoinResult> Join(HubConnection c, string roomId) =>
        c.InvokeAsync<JoinResult>("JoinSession", roomId);

    private static TaskCompletionSource<T> Listen<T>(HubConnection c, string method)
    {
        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        c.On<T>(method, value => tcs.TrySetResult(value));
        return tcs;
    }

    private static Task<DocState> OpenDoc(HubConnection c, string docId, byte[] seed) =>
        c.InvokeAsync<DocState>("OpenDoc", docId, seed);

    private static Sketch LineSketch(double x) =>
        new("annotation", JsonSerializer.SerializeToElement(new
        {
            shape = "line",
            colour = "#ff0000",
            lineThickness = 2,
            lineStyle = "solid",
            geoJson = $"{{\"type\":\"LineString\",\"coordinates\":[[0,0],[{x},{x}]]}}",
        }));

    // Same short wait the other "not sent" checks use.
    private static async Task AssertNothing<T>(params TaskCompletionSource<T>[] listeners)
    {
        await Task.Delay(200);
        foreach (var l in listeners) Assert.False(l.Task.IsCompleted);
    }

    private static AnnotationOp CreateOp() => new(
        OpKind.Create, OpEntity.Annotation, Guid.NewGuid(),
        JsonSerializer.SerializeToElement(new { label = "test", shape = "polygon" }));

    [Fact]
    public async Task Join_ReturnsWhoIsAlreadyThere_AndTellsThem()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");

        var aJoin = await Join(a, slide);
        Assert.Empty(aJoin.Others);

        var joined = Listen<Participant>(a, nameof(ISlideClient.UserJoined));
        var bJoin = await Join(b, slide);

        var seen = await joined.Task.WaitAsync(Timeout);
        Assert.Equal("b", seen.UserId);
        Assert.Equal(slide, seen.RoomId);
        Assert.Single(bJoin.Others, p => p.UserId == "a");
        Assert.NotEqual(aJoin.Me.Colour, bJoin.Me.Colour);
    }

    [Fact]
    public async Task Join_TakesWhoYouAreFromTheToken()
    {
        await using var alice = await ConnectAsync("alice");

        var joined = await Join(alice, NewRoom());

        Assert.Equal("alice", joined.Me.UserId);
        Assert.Equal("User alice", joined.Me.DisplayName);
    }

    [Fact]
    public async Task Join_OnlyLetsInPeopleInTheSession()
    {
        await using var alice = await ConnectAsync("alice");

        var ex = await Assert.ThrowsAsync<HubException>(() => Join(alice, "locked-session"));

        Assert.Contains("not in that session", ex.Message);
    }

    [Fact]
    public async Task NotSignedIn_CantConnect()
    {
        await Assert.ThrowsAnyAsync<Exception>(() => ConnectAsync(""));
    }

    [Fact]
    public async Task NotifySession_ReachesEveryoneElseInTheRoom_NotOtherRooms()
    {
        var room = NewRoom();
        await using var alice = await ConnectAsync("alice");
        await using var bob = await ConnectAsync("bob");
        await using var carol = await ConnectAsync("carol");
        await Join(alice, room);
        await Join(bob, room);
        await Join(carol, NewRoom());
        var bobGot = Listen<MessageWaiting>(bob, nameof(ISlideClient.MessageWaiting));
        var aliceGot = Listen<MessageWaiting>(alice, nameof(ISlideClient.MessageWaiting));
        var carolGot = Listen<MessageWaiting>(carol, nameof(ISlideClient.MessageWaiting));
        var (conversation, message) = (Guid.NewGuid(), Guid.NewGuid());

        await alice.InvokeAsync("NotifySession", conversation, message);

        Assert.Equal(new MessageWaiting(conversation, message), await bobGot.Task.WaitAsync(Timeout));
        await Task.Delay(200);
        Assert.False(aliceGot.Task.IsCompleted);
        Assert.False(carolGot.Task.IsCompleted);
    }

    [Fact]
    public async Task ACellCountGroupOp_GoesToOthers()
    {
        var room = NewRoom();
        await using var alice = await ConnectAsync("alice");
        await using var bob = await ConnectAsync("bob");
        await Join(alice, room);
        await Join(bob, room);
        var got = Listen<StampedOp>(bob, nameof(ISlideClient.AnnotationOp));
        var id = Guid.NewGuid();

        await alice.InvokeAsync<StampedOp>("SendAnnotationOp", new AnnotationOp(OpKind.Delete, OpEntity.CellCountGroup, id));

        var op = (await got.Task.WaitAsync(Timeout)).Op;
        Assert.Equal((OpEntity.CellCountGroup, id), (op.Entity, op.Id));
    }

    [Fact]
    public async Task NotifySession_NeedsARoom_AndIds()
    {
        await using var alice = await ConnectAsync("alice");

        await Assert.ThrowsAsync<HubException>(() => alice.InvokeAsync("NotifySession", Guid.NewGuid(), Guid.NewGuid()));
        await Join(alice, NewRoom());
        await Assert.ThrowsAsync<HubException>(() => alice.InvokeAsync("NotifySession", Guid.Empty, Guid.NewGuid()));
    }

    [Fact]
    public async Task AnnotationOp_GoesToOthers_WithIncreasingSeq()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        var received = Listen<StampedOp>(b, nameof(ISlideClient.AnnotationOp));
        var echoedToSender = Listen<StampedOp>(a, nameof(ISlideClient.AnnotationOp));

        var op = CreateOp();
        var first = await a.InvokeAsync<StampedOp>("SendAnnotationOp", op);
        var got = await received.Task.WaitAsync(Timeout);

        Assert.Equal(op.Id, got.Op.Id);
        Assert.Equal(OpKind.Create, got.Op.Kind);
        Assert.Equal("test", got.Op.Data!.Value.GetProperty("label").GetString());
        Assert.Equal("a", got.UserId);
        Assert.Equal(first.Seq, got.Seq);

        var second = await a.InvokeAsync<StampedOp>("SendAnnotationOp",
            new AnnotationOp(OpKind.Delete, OpEntity.Annotation, op.Id));
        Assert.True(second.Seq > first.Seq);

        await Task.Delay(200);
        Assert.False(echoedToSender.Task.IsCompleted);
    }

    [Fact]
    public async Task CollectionOp_GoesToOthers_WithoutData()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        var received = Listen<StampedOp>(b, nameof(ISlideClient.AnnotationOp));
        await a.InvokeAsync<StampedOp>("SendAnnotationOp",
            new AnnotationOp(OpKind.Update, OpEntity.Collection, Guid.NewGuid()));

        var got = await received.Task.WaitAsync(Timeout);
        Assert.Equal(OpEntity.Collection, got.Op.Entity);
        Assert.Null(got.Op.Data);
    }

    [Fact]
    public async Task OnlyTheHost_SetsNavigation_AndLateJoinersGetIt()
    {
        var slide = NewRoom();
        await using var host = await ConnectAsync("host-a");
        await using var b = await ConnectAsync("b");
        var hostJoin = await Join(host, slide);
        var bJoin = await Join(b, slide);
        Assert.True(hostJoin.Me.Host);
        Assert.False(bJoin.Me.Host);
        Assert.Equal(NavigationMode.Free, bJoin.Navigation);

        var refused = await Assert.ThrowsAsync<HubException>(() => b.InvokeAsync("SetNavigation", NavigationMode.Present));
        Assert.Contains("Only the host", refused.Message);

        var toB = Listen<NavigationMode>(b, nameof(ISlideClient.NavigationChanged));
        var toHost = Listen<NavigationMode>(host, nameof(ISlideClient.NavigationChanged));
        await host.InvokeAsync("SetNavigation", NavigationMode.Follow);
        Assert.Equal(NavigationMode.Follow, await toB.Task.WaitAsync(Timeout));
        Assert.Equal(NavigationMode.Follow, await toHost.Task.WaitAsync(Timeout));

        await using var c = await ConnectAsync("c");
        var late = await Join(c, slide);
        Assert.Equal(NavigationMode.Follow, late.Navigation);
        Assert.Contains(late.Others, p => p.Host && p.UserId == "host-a");
    }

    [Fact]
    public async Task Screen_IsRelayed_AndGivenToLateJoiners()
    {
        var slide = NewRoom();
        await using var host = await ConnectAsync("host-a");
        await using var b = await ConnectAsync("b");
        await Join(host, slide);
        await Join(b, slide);

        var received = Listen<ScreenUpdate>(b, nameof(ISlideClient.ScreenUpdated));
        var screen = JsonSerializer.SerializeToElement(new { panels = new[] { "ruler" }, tabs = new { annotations = "saved" } });
        await host.InvokeAsync("UpdateScreen", screen);
        var got = await received.Task.WaitAsync(Timeout);
        Assert.Equal("saved", got.Screen.GetProperty("tabs").GetProperty("annotations").GetString());

        await using var c = await ConnectAsync("c");
        var late = await Join(c, slide);
        Assert.Equal("ruler", late.Others.Single(p => p.Host).Screen!.Value.GetProperty("panels")[0].GetString());

        await Assert.ThrowsAsync<HubException>(() =>
            host.InvokeAsync("UpdateScreen", JsonSerializer.SerializeToElement(new[] { "not", "an", "object" })));
        await Assert.ThrowsAsync<HubException>(() =>
            host.InvokeAsync("UpdateScreen", JsonSerializer.SerializeToElement(new { big = new string('x', SlideHub.MaxScreenLength) })));
    }

    [Fact]
    public async Task ViewOnly_IsntAskedIntoCounts_AndCantStartThem()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var viewer = await ConnectAsync("viewer-v");
        await Join(a, slide);
        var joined = await Join(viewer, slide);
        Assert.False(joined.Me.CanEdit);
        var viewerId = joined.Me.ConnectionId;

        var comparison = await StartComparison(a);
        Assert.DoesNotContain(comparison.Counters, c => c.ConnectionId == viewerId);
        var shared = await a.InvokeAsync<SharedCount>("StartSharedCount", SharedSettings);
        Assert.DoesNotContain(shared.Contributors, c => c.ConnectionId == viewerId);

        // Turning up part way through doesn't get them an invite either.
        await using var late = await ConnectAsync("viewer-late");
        var lateJoin = await Join(late, slide);
        var lateId = lateJoin.Me.ConnectionId;
        Assert.DoesNotContain(lateJoin.Comparison!.Counters, c => c.ConnectionId == lateId);
        Assert.DoesNotContain(lateJoin.SharedCount!.Contributors, c => c.ConnectionId == lateId);

        await using var other = await ConnectAsync("viewer-w");
        await Join(other, NewRoom());
        var refused = await Assert.ThrowsAsync<HubException>(() => StartComparison(other));
        Assert.Contains("only view", refused.Message);
        await Assert.ThrowsAsync<HubException>(() => other.InvokeAsync<SharedCount>("StartSharedCount", SharedSettings));
    }

    [Fact]
    public async Task GoingViewOnly_TakesYouOutOfCounts()
    {
        var slide = NewRoom();
        var userId = $"b-{Guid.NewGuid():N}";
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync(userId);
        await Join(a, slide);
        var bId = (await Join(b, slide)).Me.ConnectionId;
        await using var host = await ConnectAsync("host-h");
        await using var c = await ConnectAsync("c");
        await Join(host, slide);
        await Join(c, slide);
        var comparison = await StartComparison(a);
        Assert.Contains(comparison.Counters, c => c.ConnectionId == bId);

        var changed = Listen<Comparison?>(a, nameof(ISlideClient.ComparisonChanged));
        var toThem = Listen<Participant>(b, nameof(ISlideClient.ParticipantUpdated));
        var toHost = Listen<Participant>(host, nameof(ISlideClient.ParticipantUpdated));
        var toOthers = Listen<Participant>(c, nameof(ISlideClient.ParticipantUpdated));
        TestSessionAccess.Changed[userId] = SessionRole.Viewer;
        await b.InvokeAsync("RefreshRole", "token");

        Assert.False((await toThem.Task.WaitAsync(Timeout)).CanEdit);
        Assert.False((await toHost.Task.WaitAsync(Timeout)).CanEdit);
        await AssertNothing(toOthers);

        var after = await changed.Task.WaitAsync(Timeout);
        Assert.True(after is null || after.Counters.All(c => c.ConnectionId != bId));
        await Assert.ThrowsAsync<HubException>(() => StartComparison(b));
    }

    // A connection outlives the token it was opened with, which only lasts 15 minutes.
    [Fact]
    public async Task MadeAnEditor_AfterTheirFirstTokenRanOut_CanEdit()
    {
        var slide = NewRoom();
        var userId = $"viewer-{Guid.NewGuid():N}";
        var firstToken = $"first-{userId}";
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync(userId, firstToken);
        await Join(a, slide);
        Assert.False((await Join(b, slide)).Me.CanEdit);
        TestSessionAccess.RunOut[firstToken] = true;
        TestSessionAccess.Changed[userId] = SessionRole.Editor;

        var heard = Listen<StampedOp>(a, nameof(ISlideClient.AnnotationOp));
        await b.InvokeAsync("RefreshRole", "second");
        await b.InvokeAsync<StampedOp>("SendAnnotationOp", CreateOp());

        Assert.Equal(userId, (await heard.Task.WaitAsync(Timeout)).UserId);
    }

    [Fact]
    public async Task OnlyTheHost_SendsRequests_ToWhoTheyPick()
    {
        var slide = NewRoom();
        await using var host = await ConnectAsync("host-a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        await Join(host, slide);
        var bId = (await Join(b, slide)).Me.ConnectionId;
        await Join(c, slide);

        var toB = Listen<HostRequest>(b, nameof(ISlideClient.RequestReceived));
        var toC = Listen<HostRequest>(c, nameof(ISlideClient.RequestReceived));
        var data = JsonSerializer.SerializeToElement(new { panel = "ruler" });
        await host.InvokeAsync("SendRequest", new[] { bId }, "openPanel", data);

        var got = await toB.Task.WaitAsync(Timeout);
        Assert.Equal("openPanel", got.Kind);
        Assert.Equal("User host-a", got.FromName);
        Assert.Equal("ruler", got.Data!.Value.GetProperty("panel").GetString());
        await AssertNothing(toC);

        // Null is everyone else.
        await host.InvokeAsync("SendRequest", null, "look", null);
        Assert.Equal("look", (await toC.Task.WaitAsync(Timeout)).Kind);

        var refused = await Assert.ThrowsAsync<HubException>(() => b.InvokeAsync("SendRequest", null, "look", null));
        Assert.Contains("Only the host", refused.Message);
    }

    [Fact]
    public async Task Slides_AreKeptApart()
    {
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, NewRoom());
        await Join(b, NewRoom());

        var received = Listen<StampedOp>(b, nameof(ISlideClient.AnnotationOp));
        await a.InvokeAsync<StampedOp>("SendAnnotationOp", CreateOp());

        await Task.Delay(200);
        Assert.False(received.Task.IsCompleted);
    }

    [Fact]
    public async Task Viewport_IsRelayed_AndGivenToLateJoiners()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        var aJoin = await Join(a, slide);
        await Join(b, slide);

        var updated = Listen<ViewportUpdate>(b, nameof(ISlideClient.ViewportUpdated));
        var viewport = new Viewport([100, 200], 4, 0.5, [0, 0, 200, 400]);
        await a.InvokeAsync("UpdateViewport", viewport);

        var got = await updated.Task.WaitAsync(Timeout);
        Assert.Equal(aJoin.Me.ConnectionId, got.ConnectionId);
        Assert.Equal(4, got.Viewport.Resolution);

        var cJoin = await Join(c, slide);
        var aSeenByC = Assert.Single(cJoin.Others, p => p.UserId == "a");
        Assert.Equal([100, 200], aSeenByC.Viewport!.Center);
    }

    [Fact]
    public async Task ViewportSlice_IsRelayed_AndGivenToLateJoiners()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        await Join(a, slide);
        await Join(b, slide);

        var updated = Listen<ViewportUpdate>(b, nameof(ISlideClient.ViewportUpdated));
        await a.InvokeAsync("UpdateViewport", new Viewport([100, 200], 4, 0, [0, 0, 200, 400], Z: 7));

        Assert.Equal(7, (await updated.Task.WaitAsync(Timeout)).Viewport.Z);
        var cJoin = await Join(c, slide);
        Assert.Equal(7, Assert.Single(cJoin.Others, p => p.UserId == "a").Viewport!.Z);
    }

    [Fact]
    public async Task ViewportWithoutSlice_IsStillTaken()
    {
        // A viewer from before slices went out sends no z at all.
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        var updated = Listen<ViewportUpdate>(b, nameof(ISlideClient.ViewportUpdated));
        await a.InvokeAsync("UpdateViewport", new { center = new[] { 1.0, 2.0 }, resolution = 1.0, rotation = 0.0, extent = new[] { 0.0, 0.0, 2.0, 4.0 } });

        Assert.Null((await updated.Task.WaitAsync(Timeout)).Viewport.Z);
    }

    [Fact]
    public async Task ViewportCamera_IsRelayed_AndGivenToLateJoiners()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        await Join(a, slide);
        await Join(b, slide);

        var updated = Listen<ViewportUpdate>(b, nameof(ISlideClient.ViewportUpdated));
        var camera = new Camera([1.2, 0.8, 9.5], [0, 0, 0], 40);
        await a.InvokeAsync("UpdateViewport", new Viewport([100, 200], 4, 0, [0, 0, 200, 400], Z: 3, Camera: camera));

        var got = (await updated.Task.WaitAsync(Timeout)).Viewport.Camera!;
        Assert.Equal([1.2, 0.8, 9.5], got.Position);
        Assert.Equal(40, got.Fov);
        var cJoin = await Join(c, slide);
        Assert.Equal([0.0, 0, 0], Assert.Single(cJoin.Others, p => p.UserId == "a").Viewport!.Camera!.Target);
    }

    [Theory]
    [InlineData(new[] { 1.0, 2.0 }, new[] { 0.0, 0, 0 }, 40)]
    [InlineData(new[] { 1.0, 2.0, 3.0 }, new[] { 0.0, 0 }, 40)]
    [InlineData(new double[0], new[] { 0.0, 0, 0 }, 40)]
    [InlineData(new[] { 1.0, 2.0, 3.0 }, new[] { 0.0, 0, 0 }, 0)]
    [InlineData(new[] { 1.0, 2.0, 3.0 }, new[] { 0.0, 0, 0 }, 180)]
    public async Task ViewportWithABadCamera_IsRefused(double[] position, double[] target, double fov)
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await Join(a, slide);

        await Assert.ThrowsAsync<HubException>(() =>
            a.InvokeAsync("UpdateViewport", new Viewport([1, 2], 1, 0, [0, 0, 2, 4], Camera: new Camera(position, target, fov))));
    }

    [Fact]
    public async Task ViewportOnANegativeSlice_IsRefused()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await Join(a, slide);

        await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("UpdateViewport", new Viewport([1, 2], 1, 0, [0, 0, 2, 4], Z: -1)));
    }

    [Fact]
    public async Task Disconnect_TellsTheRoom()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        var b = await ConnectAsync("b");
        await Join(a, slide);
        var bId = (await Join(b, slide)).Me.ConnectionId;

        var left = Listen<string>(a, nameof(ISlideClient.UserLeft));
        await b.DisposeAsync();

        Assert.Equal(bId, await left.Task.WaitAsync(Timeout));
    }

    [Fact]
    public async Task JoiningAnotherSlide_LeavesTheFirst()
    {
        var first = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, first);
        var bId = (await Join(b, first)).Me.ConnectionId;

        var left = Listen<string>(a, nameof(ISlideClient.UserLeft));
        await Join(b, NewRoom());

        Assert.Equal(bId, await left.Task.WaitAsync(Timeout));
    }

    [Fact]
    public async Task SendingBeforeJoining_Fails()
    {
        await using var a = await ConnectAsync("a");
        var ex = await Assert.ThrowsAsync<HubException>(() =>
            a.InvokeAsync<StampedOp>("SendAnnotationOp", CreateOp()));
        Assert.Contains("Join a session first", ex.Message);
    }

    [Fact]
    public async Task Sketch_IsRelayed_KeptForLateJoiners_AndCleared()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var aJoin = await Join(a, slide);
        await Join(b, slide);

        var updated = Listen<SketchUpdate>(b, nameof(ISlideClient.SketchUpdated));
        var echoed = Listen<SketchUpdate>(a, nameof(ISlideClient.SketchUpdated));
        await a.InvokeAsync("UpdateSketch", LineSketch(5));

        var got = await updated.Task.WaitAsync(Timeout);
        Assert.Equal(aJoin.Me.ConnectionId, got.ConnectionId);
        Assert.Equal("annotation", got.Tool);
        Assert.Contains("[5,5]", got.Sketch!.Data.GetProperty("geoJson").GetString());
        await AssertNothing(echoed);

        // A second tool sits alongside the first rather than replacing it.
        var ruler = new Sketch("ruler", JsonSerializer.SerializeToElement(new { from = new[] { 0, 0 }, to = new[] { 3, 4 }, done = true }));
        await a.InvokeAsync("UpdateSketch", ruler);
        await using var c = await ConnectAsync("c");
        var aSeenByC = Assert.Single((await Join(c, slide)).Others, p => p.UserId == "a");
        Assert.Equal(["annotation", "ruler"], aSeenByC.Sketches!.Keys.Order());

        var cleared = Listen<SketchUpdate>(b, nameof(ISlideClient.SketchUpdated));
        await a.InvokeAsync("ClearSketch", "annotation");
        var clearedUpdate = await cleared.Task.WaitAsync(Timeout);
        Assert.Equal("annotation", clearedUpdate.Tool);
        Assert.Null(clearedUpdate.Sketch);

        await using var d = await ConnectAsync("d");
        var aSeenByD = Assert.Single((await Join(d, slide)).Others, p => p.UserId == "a");
        Assert.Equal(["ruler"], aSeenByD.Sketches!.Keys);

        await a.InvokeAsync("ClearSketch", "ruler");
        await using var e = await ConnectAsync("e");
        Assert.Null(Assert.Single((await Join(e, slide)).Others, p => p.UserId == "a").Sketches);
    }

    [Fact]
    public async Task Sketch_NeedsATool_AndAJoinedSlide()
    {
        await using var a = await ConnectAsync("a");
        var notJoined = await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("UpdateSketch", LineSketch(1)));
        Assert.Contains("Join a session first", notJoined.Message);

        await Join(a, NewRoom());
        var noTool = await Assert.ThrowsAsync<HubException>(() =>
            a.InvokeAsync("UpdateSketch", LineSketch(1) with { Tool = "" }));
        Assert.Contains("sketch.tool is required", noTool.Message);

        var noData = await Assert.ThrowsAsync<HubException>(() =>
            a.InvokeAsync("UpdateSketch", new { tool = "annotation" }));
        Assert.Contains("sketch.data is required", noData.Message);

        await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("ClearSketch", ""));
        for (var i = 0; i < SlideHub.MaxSketchTools; i++)
            await a.InvokeAsync("UpdateSketch", LineSketch(1) with { Tool = $"tool-{i}" });
        var tooMany = await Assert.ThrowsAsync<HubException>(() =>
            a.InvokeAsync("UpdateSketch", LineSketch(1) with { Tool = "one-more" }));
        Assert.Contains("tools sketching at once", tooMany.Message);
    }

    // Everyone else draws it as it comes, and gets it again on reloading, since
    // the hub hands it to whoever joins.
    [Theory]
    [InlineData("annotation", """{"colour":"#ff0000","lineThickness":2,"geoJson":"nonsense"}""")]
    [InlineData("annotation", """{"colour":"#ff0000","lineThickness":2,"geoJson":"{\"type\":\"Point\",\"coordinates\":[0,0]}"}""")]
    [InlineData("annotation", """{"colour":"#ff0000","lineThickness":2,"geoJson":"{\"type\":\"LineString\",\"coordinates\":[[0,null]]}"}""")]
    [InlineData("annotation", """{"colour":"red","lineThickness":2,"geoJson":"{\"type\":\"LineString\",\"coordinates\":[[0,0]]}"}""")]
    [InlineData("annotation", "null")]
    [InlineData("ruler", "{}")]
    [InlineData("ruler", """{"from":[0],"to":[1,1]}""")]
    [InlineData("ruler", """{"from":[0,1e999],"to":[1,1]}""")]
    [InlineData("cellCount", """{"dots":[null],"dotSize":4,"count":1,"roiGeoJson":null}""")]
    [InlineData("cellCount", """{"dots":null,"dotSize":4,"count":1,"roiGeoJson":null}""")]
    [InlineData("cellCount", """{"dots":[],"dotSize":4,"count":0,"roiGeoJson":"{}"}""")]
    [InlineData("marker3d", """{"box":null,"colour":"#ff0000"}""")]
    [InlineData("marker3d", """{"box":{"minX":1},"colour":"#ff0000"}""")]
    public async Task ASketchNothingCanDraw_IsTurnedDown_AndReachesNobody(string tool, string data)
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        var updated = Listen<SketchUpdate>(b, nameof(ISlideClient.SketchUpdated));

        await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("UpdateSketch", new Sketch(tool, JsonDocument.Parse(data).RootElement)));

        await AssertNothing(updated);
        await using var c = await ConnectAsync("c");
        Assert.All((await Join(c, slide)).Others, p => Assert.Null(p.Sketches));
    }

    [Theory]
    [InlineData("annotation", """{"shape":"polygon","colour":"#ff000080","lineThickness":2,"lineStyle":"solid","geoJson":"{\"type\":\"Feature\",\"geometry\":{\"type\":\"Polygon\",\"coordinates\":[[[0,0],[1.5,1]]]},\"properties\":null}"}""")]
    [InlineData("cellCount", """{"dots":[{"x":1,"y":2,"colour":"#fff"}],"dotSize":4,"count":1,"roiGeoJson":null,"slice":3}""")]
    [InlineData("cellCount", """{"dots":[],"dotSize":4,"count":0,"roiGeoJson":"{\"type\":\"Polygon\",\"coordinates\":[[[0,0],[1,1]]]}"}""")]
    [InlineData("marker3d", """{"box":{"minX":1,"minY":1,"maxX":2,"maxY":2,"sliceFrom":0,"sliceTo":3},"colour":"#ff0000"}""")]
    public async Task WhatTheViewerSends_GetsThrough_ButNotFromViewOnly(string tool, string data)
    {
        var slide = NewRoom();
        var sketch = new Sketch(tool, JsonDocument.Parse(data).RootElement);
        await using var a = await ConnectAsync("a");
        await using var viewer = await ConnectAsync("viewer-sketch");
        await Join(a, slide);
        await Join(viewer, slide);

        await a.InvokeAsync("UpdateSketch", sketch);
        await Assert.ThrowsAsync<HubException>(() => viewer.InvokeAsync("UpdateSketch", sketch));
        await viewer.InvokeAsync("UpdateSketch", new Sketch("ruler", JsonSerializer.SerializeToElement(new { from = new[] { 0, 0 }, to = new[] { 3, 4 }, done = false })));
    }

    [Fact]
    public async Task AViewportNothingCanDraw_IsTurnedDown()
    {
        await using var a = await ConnectAsync("a");
        await Join(a, NewRoom());
        var good = new Viewport([1, 2], 1, 0, [0, 0, 2, 4]);
        await a.InvokeAsync("UpdateViewport", good);
        foreach (var bad in new[]
        {
            good with { Center = null! }, good with { Center = [1] }, good with { Extent = null! }, good with { Extent = [0, 0, 1] },
            good with { Extent = [2, 0, 0, 4] }, good with { Resolution = 0 }, good with { Resolution = -1 },
        })
            await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("UpdateViewport", bad));
        await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("UpdateViewport", (Viewport?)null));
    }

    // annotation-store being down isn't the same as not being in the session.
    [Fact]
    public async Task Join_SaysSoWhenItCouldntCheck()
    {
        await using var a = await ConnectAsync("a");
        var problem = await Assert.ThrowsAsync<HubException>(() => Join(a, "down-session"));
        Assert.Contains("Couldn't check", problem.Message);
    }

    [Fact]
    public async Task OpenDoc_FirstOpenerSeeds_LaterSeedsAreIgnored()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        var bId = (await Join(b, slide)).Me.ConnectionId;

        var aState = await OpenDoc(a, "ann-1", [1, 2, 3]);
        Assert.True(aState.Seeded);
        Assert.Equal([1, 2, 3], Assert.Single(aState.Updates));
        Assert.Equal([aId], aState.Editors);

        var editors = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        var bState = await OpenDoc(b, "ann-1", [9, 9]);
        Assert.False(bState.Seeded);
        Assert.Equal(aState.InstanceId, bState.InstanceId);
        Assert.Equal([1, 2, 3], Assert.Single(bState.Updates));
        Assert.Equal([aId, bId], bState.Editors);

        var changed = await editors.Task.WaitAsync(Timeout);
        Assert.Equal("ann-1", changed.DocId);
        Assert.Equal([aId, bId], changed.Editors);

        // Opening again changes nothing.
        var again = await OpenDoc(a, "ann-1", [7]);
        Assert.False(again.Seeded);
        Assert.Equal([aId, bId], again.Editors);
    }

    [Fact]
    public async Task DocUpdate_OnlyGoesToOtherEditorsOfThatDoc()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        await using var d = await ConnectAsync("d");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        await Join(b, slide);
        await Join(c, slide);
        await Join(d, NewRoom());

        await OpenDoc(a, "ann-1", [1]);
        await OpenDoc(b, "ann-1", [2]);
        await OpenDoc(d, "ann-1", [3]);

        var toB = Listen<DocUpdate>(b, nameof(ISlideClient.DocUpdated));
        var toA = Listen<DocUpdate>(a, nameof(ISlideClient.DocUpdated));
        var toC = Listen<DocUpdate>(c, nameof(ISlideClient.DocUpdated));
        var toD = Listen<DocUpdate>(d, nameof(ISlideClient.DocUpdated));
        await a.InvokeAsync("SendDocUpdate", "ann-1", new byte[] { 4, 5 });

        var got = await toB.Task.WaitAsync(Timeout);
        Assert.Equal("ann-1", got.DocId);
        Assert.Equal(aId, got.ConnectionId);
        Assert.Equal([4, 5], got.Update);
        await AssertNothing(toA, toC, toD);

        await using var e = await ConnectAsync("e");
        await Join(e, slide);
        var eState = await OpenDoc(e, "ann-1", [6]);
        Assert.Equal([[1], [4, 5]], eState.Updates);
    }

    [Fact]
    public async Task DocUpdate_WithoutOpeningTheDoc_Fails()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        await OpenDoc(a, "ann-1", [1]);

        var ex = await Assert.ThrowsAsync<HubException>(() =>
            b.InvokeAsync("SendDocUpdate", "ann-1", new byte[] { 2 }));
        Assert.Contains("Open the doc first", ex.Message);
    }

    [Fact]
    public async Task ClosingTheLastEditor_DropsTheDoc()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        await Join(b, slide);

        var first = await OpenDoc(a, "ann-1", [1]);
        await OpenDoc(b, "ann-1", [2]);

        var editors = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        await b.InvokeAsync("CloseDoc", "ann-1");
        Assert.Equal([aId], (await editors.Task.WaitAsync(Timeout)).Editors);

        // Closing twice is a no-op.
        await a.InvokeAsync("CloseDoc", "ann-1");
        await a.InvokeAsync("CloseDoc", "ann-1");

        var reopened = await OpenDoc(b, "ann-1", [3]);
        Assert.True(reopened.Seeded);
        Assert.NotEqual(first.InstanceId, reopened.InstanceId);
        Assert.Equal([3], Assert.Single(reopened.Updates));
    }

    [Fact]
    public async Task Disconnecting_ClosesTheEditorsDocs()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        var b = await ConnectAsync("b");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        await Join(b, slide);
        await OpenDoc(a, "ann-1", [1]);

        var bOpened = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        await OpenDoc(b, "ann-1", [2]);
        await bOpened.Task.WaitAsync(Timeout);

        var bGone = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        await b.DisposeAsync();
        Assert.Equal([aId], (await bGone.Task.WaitAsync(Timeout)).Editors);
    }

    [Fact]
    public async Task SwitchingSlide_ClosesTheEditorsDocs()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        await Join(b, slide);
        await OpenDoc(a, "ann-1", [1]);

        var bOpened = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        await OpenDoc(b, "ann-1", [2]);
        await bOpened.Task.WaitAsync(Timeout);

        var bGone = Listen<DocEditors>(a, nameof(ISlideClient.DocEditorsChanged));
        await Join(b, NewRoom());
        Assert.Equal([aId], (await bGone.Task.WaitAsync(Timeout)).Editors);

        var toB = Listen<DocUpdate>(b, nameof(ISlideClient.DocUpdated));
        await a.InvokeAsync("SendDocUpdate", "ann-1", new byte[] { 3 });
        await AssertNothing(toB);
    }

    [Fact]
    public async Task BadDocIdsAndUpdates_AreRejected()
    {
        await using var a = await ConnectAsync("a");
        await Join(a, NewRoom());

        async Task Rejected(string method, object?[] args, string message)
        {
            var ex = await Assert.ThrowsAsync<HubException>(() => a.InvokeCoreAsync(method, args));
            Assert.Contains(message, ex.Message);
        }

        await Rejected("OpenDoc", ["", new byte[] { 1 }], "docId is required");
        await Rejected("OpenDoc", [new string('x', SlideHub.MaxDocIdLength + 1), new byte[] { 1 }], "docId is longer");
        await Rejected("OpenDoc", ["ann-1", Array.Empty<byte>()], "seed is required");
        await Rejected("OpenDoc", ["ann-1", new byte[SlideHub.MaxDocUpdateBytes + 1]], "seed is bigger");

        await OpenDoc(a, "ann-1", [1]);
        await Rejected("SendDocUpdate", ["ann-1", new byte[SlideHub.MaxDocUpdateBytes + 1]], "update is bigger");
        await Rejected("SendDocUpdate", ["ann-1", Array.Empty<byte>()], "update is required");

        // Right at the limit is fine.
        await a.InvokeAsync("SendDocUpdate", "ann-1", new byte[SlideHub.MaxDocUpdateBytes]);
    }

    [Fact]
    public async Task MessagesOver32KB_GetThrough()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        var received = Listen<StampedOp>(b, nameof(ISlideClient.AnnotationOp));
        var points = new string('1', 100 * 1024);
        var op = new AnnotationOp(OpKind.Create, OpEntity.Annotation, Guid.NewGuid(),
            JsonSerializer.SerializeToElement(new { points }));
        await a.InvokeAsync<StampedOp>("SendAnnotationOp", op);

        var got = await received.Task.WaitAsync(Timeout);
        Assert.Equal(points, got.Op.Data!.Value.GetProperty("points").GetString());
    }

    [Fact]
    public async Task DocsEndpoint_ReportsSizes()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        var state = await OpenDoc(a, "ann-1", [1, 2, 3]);
        await a.InvokeAsync("SendDocUpdate", "ann-1", new byte[] { 4, 5, 6, 7, 8 });
        await OpenDoc(b, "ann-1", [9]);

        var docs = await _factory.CreateClient()
            .GetFromJsonAsync<List<DocSummary>>($"/rooms/{slide}/docs");

        var doc = Assert.Single(docs!);
        Assert.Equal(new DocSummary("ann-1", state.InstanceId, 2, 2, 8), doc);
    }

    // On a slice, so the equality checks below show it reaches everyone.
    private static readonly ComparisonSettings Settings = new("{\"type\":\"Polygon\"}", 6, 20, Slice: 4);

    private static Task<Comparison> StartComparison(HubConnection c) =>
        c.InvokeAsync<Comparison>("StartComparison", Settings);

    private static ComparisonDot[] Dots(params double[] xs) => xs.Select(x => new ComparisonDot(x, x)).ToArray();

    // Waits for the first ComparisonChanged that matches, skipping any before it.
    private static Task<Comparison?> NextComparison(HubConnection c, Func<Comparison?, bool> match)
    {
        var tcs = new TaskCompletionSource<Comparison?>(TaskCreationOptions.RunContinuationsAsynchronously);
        c.On<Comparison?>(nameof(ISlideClient.ComparisonChanged), value =>
        {
            if (match(value)) tcs.TrySetResult(value);
        });
        return tcs.Task.WaitAsync(Timeout);
    }

    private static CounterState StateOf(Comparison comparison, string connectionId) =>
        comparison.Counters.Single(c => c.ConnectionId == connectionId).State;

    [Fact]
    public async Task Comparison_InvitesEveryone_AndHidesDotsUntilTheReveal()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        var bId = (await Join(b, slide)).Me.ConnectionId;
        var cId = (await Join(c, slide)).Me.ConnectionId;

        var invited = NextComparison(b, x => x is not null);
        var started = await StartComparison(a);
        Assert.Equal(aId, started.HostConnectionId);
        Assert.Equal(aId, started.Counters[0].ConnectionId);
        Assert.Equal(CounterState.Counting, StateOf(started, aId));
        Assert.Equal(CounterState.Invited, StateOf(started, bId));
        Assert.Equal(Settings, (await invited)!.Settings);

        await b.InvokeAsync("JoinComparison", started.Id);

        var aHandedIn = NextComparison(b, x => x is not null && StateOf(x, aId) == CounterState.Submitted);
        await a.InvokeAsync("SubmitComparison", started.Id, Dots(1, 2, 3));
        var blind = (await aHandedIn)!;
        Assert.False(blind.Revealed);
        Assert.All(blind.Counters, counter => Assert.Null(counter.Dots));

        // c never answered, so it goes ahead without them.
        var revealed = NextComparison(c, x => x is { Revealed: true });
        await b.InvokeAsync("SubmitComparison", started.Id, Dots(1, 2));
        var result = (await revealed)!;
        Assert.Equal([aId, bId], result.Counters.Select(x => x.ConnectionId));
        Assert.Equal(3, result.Counters[0].Dots!.Count);
        Assert.Equal(2, result.Counters[1].Dots!.Count);
        Assert.DoesNotContain(result.Counters, x => x.ConnectionId == cId);
    }

    [Fact]
    public async Task Comparison_OneAtATime_AndLateJoinersAreInvited()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        await Join(a, slide);
        await Join(b, slide);
        var started = await StartComparison(a);

        var ex = await Assert.ThrowsAsync<HubException>(() => StartComparison(b));
        Assert.Contains("already running", ex.Message);

        var aSeesC = NextComparison(a, x => x?.Counters.Count == 3);
        var cJoin = await Join(c, slide);
        Assert.Equal(started.Id, cJoin.Comparison!.Id);
        Assert.Equal(CounterState.Invited, StateOf(cJoin.Comparison, cJoin.Me.ConnectionId));
        await aSeesC;
    }

    [Fact]
    public async Task Comparison_IsDropped_OnceItCantGetToTwo()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        var bId = (await Join(b, slide)).Me.ConnectionId;
        var started = await StartComparison(a);

        var declined = NextComparison(a, x => x is not null && x.Counters.All(c => c.ConnectionId != bId));
        await b.InvokeAsync("LeaveComparison", started.Id);
        await declined;

        var dropped = NextComparison(a, x => x is null);
        await a.InvokeAsync("SubmitComparison", started.Id, Dots(1));
        Assert.Null(await dropped);

        var comparison = await _factory.CreateClient().GetAsync($"/rooms/{slide}/comparison");
        Assert.Equal(System.Net.HttpStatusCode.NoContent, comparison.StatusCode);
    }

    [Fact]
    public async Task Comparison_CounterDropping_CanTriggerTheReveal()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var c = await ConnectAsync("c");
        await Join(a, slide);
        await Join(b, slide);
        await Join(c, slide);
        var started = await StartComparison(a);
        await b.InvokeAsync("JoinComparison", started.Id);
        await c.InvokeAsync("JoinComparison", started.Id);
        await a.InvokeAsync("SubmitComparison", started.Id, Dots(1));
        await b.InvokeAsync("SubmitComparison", started.Id, Dots(1));

        var revealed = NextComparison(a, x => x is { Revealed: true });
        await c.DisposeAsync();
        Assert.Equal(2, (await revealed)!.Counters.Count);
    }

    [Fact]
    public async Task Comparison_RevealedOne_GoesOnceEveryoneLeaves_OrANewOneStarts()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        var first = await StartComparison(a);
        await b.InvokeAsync("JoinComparison", first.Id);
        await a.InvokeAsync("SubmitComparison", first.Id, Dots(1));
        await b.InvokeAsync("SubmitComparison", first.Id, Dots(1));

        // A revealed one doesn't block the next.
        var second = await StartComparison(b);
        Assert.NotEqual(first.Id, second.Id);
        await a.InvokeAsync("JoinComparison", second.Id);
        await a.InvokeAsync("SubmitComparison", second.Id, Dots(2));
        await b.InvokeAsync("SubmitComparison", second.Id, Dots(2));

        var aLeft = NextComparison(b, x => x is { Counters.Count: 1 });
        await a.InvokeAsync("LeaveComparison", second.Id);
        await aLeft;
        var gone = NextComparison(a, x => x is null);
        await b.InvokeAsync("LeaveComparison", second.Id);
        Assert.Null(await gone);
    }

    private static readonly SharedCountSettings SharedSettings = new(null, 6, 20, Slice: 4);

    private static Task<SharedCount> StartShared(HubConnection c) =>
        c.InvokeAsync<SharedCount>("StartSharedCount", SharedSettings);

    private static SharedDot Dot(double x) => new(Guid.NewGuid(), x, x, "#fff614");

    private static Task<SharedCount?> NextShared(HubConnection c, Func<SharedCount?, bool> match)
    {
        var tcs = new TaskCompletionSource<SharedCount?>(TaskCreationOptions.RunContinuationsAsynchronously);
        c.On<SharedCount?>(nameof(ISlideClient.SharedCountChanged), value =>
        {
            if (match(value)) tcs.TrySetResult(value);
        });
        return tcs.Task.WaitAsync(Timeout);
    }

    [Fact]
    public async Task SharedCount_DotsGoToEveryoneElse_AndLateJoinersCatchUp()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        var bId = (await Join(b, slide)).Me.ConnectionId;

        var started = await StartShared(a);
        Assert.Equal(ContributorState.Joined, started.Contributors.Single(c => c.ConnectionId == aId).State);
        Assert.Equal(ContributorState.Invited, started.Contributors.Single(c => c.ConnectionId == bId).State);
        Assert.Equal("b", started.Contributors.Single(c => c.ConnectionId == bId).UserId);
        Assert.Equal(SharedSettings, started.Settings);
        await b.InvokeAsync("JoinSharedCount", started.Id);

        var toB = Listen<SharedDotAdded>(b, nameof(ISlideClient.SharedDotAdded));
        var toA = Listen<SharedDotAdded>(a, nameof(ISlideClient.SharedDotAdded));
        // Whatever connection id the client claims, the hub uses the real one.
        var dot = Dot(5) with { ConnectionId = "someone-else" };
        await a.InvokeAsync("AddSharedDot", started.Id, dot);
        var got = await toB.Task.WaitAsync(Timeout);
        Assert.Equal(dot.Id, got.Dot.Id);
        Assert.Equal(aId, got.Dot.ConnectionId);
        await AssertNothing(toA);

        await b.InvokeAsync("AddSharedDot", started.Id, Dot(9));

        await using var c = await ConnectAsync("c");
        var cJoin = await Join(c, slide);
        Assert.Equal(2, cJoin.SharedCount!.Dots.Count);
        Assert.Equal(ContributorState.Invited,
            cJoin.SharedCount.Contributors.Single(x => x.ConnectionId == cJoin.Me.ConnectionId).State);
    }

    [Fact]
    public async Task SharedCount_OnlyYourOwnDotsCanBeRemoved()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        var started = await StartShared(a);
        await b.InvokeAsync("JoinSharedCount", started.Id);

        var dot = Dot(1);
        await a.InvokeAsync("AddSharedDot", started.Id, dot);
        var notYours = await Assert.ThrowsAsync<HubException>(() => b.InvokeAsync("RemoveSharedDot", started.Id, dot.Id));
        Assert.Contains("only remove your own", notYours.Message);

        var removed = Listen<SharedDotRemoved>(b, nameof(ISlideClient.SharedDotRemoved));
        await a.InvokeAsync("RemoveSharedDot", started.Id, dot.Id);
        Assert.Equal(dot.Id, (await removed.Task.WaitAsync(Timeout)).DotId);

        // Redo puts the same id back.
        await a.InvokeAsync("AddSharedDot", started.Id, dot);
        var twice = await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("AddSharedDot", started.Id, dot));
        Assert.Contains("already there", twice.Message);
    }

    [Fact]
    public async Task SharedCount_LeaversKeepTheirDots_AndHostingPassesOn()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await using var c = await ConnectAsync("c");
        var aId = (await Join(a, slide)).Me.ConnectionId;
        var bId = (await Join(b, slide)).Me.ConnectionId;
        var cId = (await Join(c, slide)).Me.ConnectionId;
        var started = await StartShared(a);
        await b.InvokeAsync("JoinSharedCount", started.Id);
        await a.InvokeAsync("AddSharedDot", started.Id, Dot(1));

        // c only had an invite, so they just go.
        var cGone = NextShared(b, x => x is not null && x.Contributors.All(p => p.ConnectionId != cId));
        await c.InvokeAsync("LeaveSharedCount", started.Id);
        await cGone;

        var aLeft = NextShared(b, x => x?.HostConnectionId == bId);
        await a.InvokeAsync("LeaveSharedCount", started.Id);
        var after = (await aLeft)!;
        Assert.Equal(ContributorState.Left, after.Contributors.Single(p => p.ConnectionId == aId).State);
        Assert.Single(after.Dots);

        var notHost = await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("AddSharedDot", started.Id, Dot(2)));
        Assert.Contains("Join the shared count first", notHost.Message);

        // Last one out drops it.
        var dropped = NextShared(a, x => x is null);
        await b.InvokeAsync("LeaveSharedCount", started.Id);
        Assert.Null(await dropped);
    }

    [Fact]
    public async Task SharedCount_OnlyTheHostCanFinish_AndItEndsForEveryone()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        var started = await StartShared(a);
        await b.InvokeAsync("JoinSharedCount", started.Id);

        var ex = await Assert.ThrowsAsync<HubException>(() => b.InvokeAsync("FinishSharedCount", started.Id));
        Assert.Contains("Only the host", ex.Message);
        var again = await Assert.ThrowsAsync<HubException>(() => StartShared(b));
        Assert.Contains("already running", again.Message);

        var ended = NextShared(b, x => x is null);
        await a.InvokeAsync("FinishSharedCount", started.Id);
        Assert.Null(await ended);

        var endpoint = await _factory.CreateClient().GetAsync($"/rooms/{slide}/sharedcount");
        Assert.Equal(System.Net.HttpStatusCode.NoContent, endpoint.StatusCode);
    }

    [Fact]
    public async Task SharedCount_HostDropping_PassesItOn()
    {
        var slide = NewRoom();
        var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        var bId = (await Join(b, slide)).Me.ConnectionId;
        var started = await StartShared(a);
        await b.InvokeAsync("JoinSharedCount", started.Id);

        var handedOver = NextShared(b, x => x?.HostConnectionId == bId);
        await a.DisposeAsync();
        await handedOver;
    }

    [Fact]
    public async Task Comparison_BadCallsAreRejected()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);

        async Task Rejected(HubConnection c, string method, object?[] args, string message)
        {
            var ex = await Assert.ThrowsAsync<HubException>(() => c.InvokeCoreAsync(method, args));
            Assert.Contains(message, ex.Message);
        }

        await Rejected(a, "StartComparison", [Settings with { RoiGeoJson = "" }], "roiGeoJson is required");
        await Rejected(a, "StartComparison", [Settings with { DotSize = 0 }], "dotSize must be above 0");
        await Rejected(a, "StartComparison", [Settings with { MatchRadius = 0 }], "matchRadius must be above 0");
        await Rejected(a, "JoinComparison", [Guid.NewGuid()], "isn't running");

        var started = await StartComparison(a);
        await Rejected(b, "SubmitComparison", [started.Id, Dots(1)], "not counting");
        await Rejected(a, "JoinComparison", [started.Id], "not invited");
        await Rejected(a, "SubmitComparison", [started.Id, new ComparisonDot[SlideHub.MaxComparisonDots + 1]], "More than");
    }

    private RoomChecks Checks => _factory.Services.GetRequiredService<RoomChecks>();

    private static Task ClosedAsync(HubConnection c)
    {
        var closed = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        c.Closed += _ => { closed.TrySetResult(); return Task.CompletedTask; };
        return closed.Task;
    }

    // Taken out, the session ended or their account turned off, whatever their
    // viewer does about it.
    [Theory]
    [InlineData("taken out")]
    [InlineData("ended")]
    [InlineData("token ran out")]
    public async Task NotInTheSessionAnyMore_IsOutOfTheRoom_AtTheNextCheck(string how)
    {
        var slide = NewRoom();
        var (userId, token) = ($"gone-{Guid.NewGuid():N}", $"token-{Guid.NewGuid():N}");
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync(userId, token);
        await Join(a, slide);
        await Join(b, slide);
        await Checks.CheckAsync(CancellationToken.None);
        await b.InvokeAsync<StampedOp>("SendAnnotationOp", CreateOp());

        var closed = ClosedAsync(b);
        var left = Listen<string>(a, nameof(ISlideClient.UserLeft));
        if (how == "taken out") TestSessionAccess.Removed[userId] = true;
        else if (how == "ended") TestSessionAccess.Ended[slide] = true;
        else TestSessionAccess.RunOut[token] = true;
        try
        {
            await Checks.CheckAsync(CancellationToken.None);
            await closed.WaitAsync(Timeout);
            if (how != "ended") await left.Task.WaitAsync(Timeout);
        }
        finally
        {
            TestSessionAccess.Ended.TryRemove(slide, out _);
        }
    }

    [Fact]
    public async Task ANewTokenKeepsYouIn_AndTheStoreBeingDownDoesntPutYouOut()
    {
        var slide = NewRoom();
        var (userId, first) = ($"stays-{Guid.NewGuid():N}", $"token-{Guid.NewGuid():N}");
        await using var a = await ConnectAsync(userId, first);
        await Join(a, slide);
        var told = Listen<Participant>(a, nameof(ISlideClient.ParticipantUpdated));
        await a.InvokeAsync("RefreshRole", "second");
        TestSessionAccess.RunOut[first] = true;
        await Checks.CheckAsync(CancellationToken.None);
        TestSessionAccess.Unreachable[slide] = true;
        await Checks.CheckAsync(CancellationToken.None);

        await a.InvokeAsync<StampedOp>("SendAnnotationOp", CreateOp());
        // Nothing's changed, so an open form isn't made to start again.
        await AssertNothing(told);
    }

    [Fact]
    public async Task RefreshRole_WhenTheyreNotInIt_ClosesTheConnection()
    {
        var userId = $"gone-{Guid.NewGuid():N}";
        await using var b = await ConnectAsync(userId);
        await Join(b, NewRoom());
        var closed = ClosedAsync(b);
        TestSessionAccess.Removed[userId] = true;
        await Assert.ThrowsAnyAsync<Exception>(async () => { await b.InvokeAsync("RefreshRole", "token"); await closed.WaitAsync(Timeout); await b.InvokeAsync("LeaveSession"); });
        await closed.WaitAsync(Timeout);
    }

    // The host took a viewer's editing away, and their own viewer didn't say.
    [Fact]
    public async Task MadeViewOnly_IsNoticedAtTheNextCheck()
    {
        var userId = $"demoted-{Guid.NewGuid():N}";
        await using var b = await ConnectAsync(userId);
        await Join(b, NewRoom());
        TestSessionAccess.Changed[userId] = SessionRole.Viewer;
        await Checks.CheckAsync(CancellationToken.None);
        await Assert.ThrowsAsync<HubException>(() => b.InvokeAsync("SendAnnotationOp", CreateOp()));
    }

    [Fact]
    public async Task ViewOnly_CantStartADoc_ButWatchesOnceAnEditorDoes()
    {
        var slide = NewRoom();
        await using var viewer = await ConnectAsync($"viewer-{Guid.NewGuid():N}");
        await using var editor = await ConnectAsync("e");
        await Join(viewer, slide);
        await Join(editor, slide);

        Assert.Null(await viewer.InvokeAsync<DocState?>("OpenDoc", "doc", new byte[] { 9, 9 }));
        var heard = Listen<DocEditors>(viewer, nameof(ISlideClient.DocEditorsChanged));
        var started = await OpenDoc(editor, "doc", [1]);
        Assert.True(started.Seeded);
        Assert.Equal([[1]], started.Updates);

        await heard.Task.WaitAsync(Timeout);
        var watching = await OpenDoc(viewer, "doc", [9, 9]);
        Assert.False(watching.Seeded);
        Assert.Equal([[1]], watching.Updates);
    }

    [Fact]
    public async Task Docs_AreCapped_HowManyEach_AndHowMuchInOne()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var b = await ConnectAsync("b");
        await Join(a, slide);
        await Join(b, slide);
        for (var i = 0; i < SlideHub.MaxDocsEach; i++) await OpenDoc(a, $"doc{i}", [1]);
        await Assert.ThrowsAsync<HubException>(() => OpenDoc(a, "one more", [1]));
        await OpenDoc(a, "doc0", [1]);
        await OpenDoc(b, "one more", [1]);
        await a.InvokeAsync("CloseDoc", "doc1");
        await OpenDoc(a, "one more", [1]);

        var big = new byte[SlideHub.MaxDocUpdateBytes];
        for (var i = 0; i < SlideHub.MaxDocBytes / SlideHub.MaxDocUpdateBytes - 1; i++) await a.InvokeAsync("SendDocUpdate", "doc0", big);
        await Assert.ThrowsAsync<HubException>(() => a.InvokeAsync("SendDocUpdate", "doc0", big));
    }

    [Fact]
    public async Task Sketches_AreCappedTogether_AndToARulerForViewOnly()
    {
        var slide = NewRoom();
        await using var a = await ConnectAsync("a");
        await using var viewer = await ConnectAsync($"viewer-{Guid.NewGuid():N}");
        await Join(a, slide);
        await Join(viewer, slide);
        Task Send(HubConnection c, string tool, int size) => c.InvokeAsync("UpdateSketch",
            new Sketch(tool, JsonSerializer.SerializeToElement(new { from = new[] { 0, 0 }, to = new[] { 1, 1 }, extra = new string('a', size) })));

        await Send(a, "one", 600_000);
        await Send(a, "one", 600_000);
        await Assert.ThrowsAsync<HubException>(() => Send(a, "two", 600_000));
        await Send(viewer, "ruler", 10);
        await Assert.ThrowsAsync<HubException>(() => Send(viewer, "ruler", 2000));
    }

    // Nothing the viewer does comes near it, and a bulk change's messages all go
    // at once.
    [Fact]
    public async Task CallingTooOften_IsTurnedDown_ButNotABulkChangesMessages()
    {
        await using var a = await ConnectAsync("a");
        await Join(a, NewRoom());
        async Task<int> RefusedAsync(int calls, Func<Task> call) =>
            (await Task.WhenAll(Enumerable.Range(0, calls).Select(async _ =>
            {
                try { await call(); return 0; }
                catch (HubException) { return 1; }
            }))).Sum();

        Assert.Equal(0, await RefusedAsync(2000, () => a.InvokeAsync("SendAnnotationOp", CreateOp())));
        Assert.True(await RefusedAsync(2000, () => a.InvokeAsync("ClearSketch", "ruler")) > 0);
        await Task.Delay(500);
        await a.InvokeAsync("ClearSketch", "ruler");
    }

    [Fact]
    public async Task SharedCount_EveryoneDropping_IsKeptForThemToComeBackTo()
    {
        var slide = NewRoom();
        var a = await ConnectAsync("a");
        await Join(a, slide);
        var count = await a.InvokeAsync<SharedCount>("StartSharedCount", new SharedCountSettings(null, 6, 5));
        await a.InvokeAsync("AddSharedDot", count.Id, new SharedDot(Guid.NewGuid(), 1, 2, "#ff0000"));
        await a.DisposeAsync();

        await using var back = await ConnectAsync("a");
        var joined = await Join(back, slide);
        for (var i = 0; i < 50 && joined.SharedCount?.HostConnectionId is null; i++) joined = await Join(back, slide);
        Assert.Single(joined.SharedCount!.Dots);
        await back.InvokeAsync("JoinSharedCount", count.Id);
        // Whoever comes back first runs it, or nobody could finish it.
        await back.InvokeAsync("FinishSharedCount", count.Id);
        Assert.Null((await Join(back, slide)).SharedCount);
    }

    [Fact]
    public void SharedCount_NobodyComesBackTo_GoesAfterAWhile_AndTheRoomWithIt()
    {
        var clock = new Clock();
        var rooms = new SlideRooms(clock);
        rooms.Join("room", "a", "a", "A", SessionRole.Editor);
        rooms.Join("room", "b", "b", "B", SessionRole.Editor);
        var id = rooms.StartSharedCount("a", new SharedCountSettings(null, 6, 5))!.SharedCount!.Id;
        rooms.AddSharedDot("a", id, new SharedDot(Guid.NewGuid(), 1, 2, "#ff0000"));
        rooms.Leave("a");
        // Turning down the invite to it doesn't lose it.
        rooms.LeaveSharedCount("b", id);
        rooms.Leave("b");

        clock.Now += SlideRooms.KeepCountFor - TimeSpan.FromSeconds(1);
        Assert.Empty(rooms.DropLeftCounts(clock.Now));
        Assert.NotNull(rooms.SharedCountInRoom("room"));
        clock.Now += TimeSpan.FromSeconds(1);
        Assert.Equal("room", Assert.Single(rooms.DropLeftCounts(clock.Now)).RoomId);
        Assert.Empty(rooms.Summary());
    }

    [Fact]
    public void SharedCount_TheLastOneChoosingToStop_EndsIt()
    {
        var rooms = new SlideRooms(new Clock());
        rooms.Join("room", "a", "a", "A", SessionRole.Editor);
        var id = rooms.StartSharedCount("a", new SharedCountSettings(null, 6, 5))!.SharedCount!.Id;
        rooms.AddSharedDot("a", id, new SharedDot(Guid.NewGuid(), 1, 2, "#ff0000"));
        Assert.Null(rooms.LeaveSharedCount("a", id)!.SharedCount);
    }

    private class Clock : TimeProvider
    {
        public DateTimeOffset Now = DateTimeOffset.UtcNow;
        public override DateTimeOffset GetUtcNow() => Now;
    }
}
