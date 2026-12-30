using Microsoft.AspNetCore.SignalR;
using RealtimeHub.Auth;

namespace RealtimeHub.Presence;

public interface IPresenceClient
{
    // Someone came online, or where they are changed.
    Task UserOnline(OnlineUser user);
    Task UserOffline(UserOffline user);
    Task MessageWaiting(MessageWaiting waiting);
}

// Who's online, and everyone with an account, for the viewer's Users tab.
// Separate from SlideHub, since the viewer stays connected here the whole
// time it's open, in a session or not.
public class PresenceHub(OnlineUsers online, IUserDirectory directory, ILogger<PresenceHub> logger) : Hub<IPresenceClient>
{
    public const int MaxIdLength = 128;

    public override async Task OnConnectedAsync()
    {
        var user = Context.User!;
        var changed = online.Connect(Context.ConnectionId, user.UserId(), user.DisplayName());
        if (changed is not null) await Clients.Others.UserOnline(changed);
        await base.OnConnectedAsync();
    }

    // Everyone online right now, you included - the client leaves itself out.
    public OnlineSnapshot Online() => online.Snapshot();

    // Everyone with an account in Keycloak, online or not, you included. The
    // hub saw them leave, so its time beats Keycloak's, which is up to a
    // token renewal behind.
    public async Task<IReadOnlyList<DirectoryUser>> Users()
    {
        try
        {
            var everyone = await directory.AllAsync(Context.ConnectionAborted);
            return [.. everyone.Select(u => u with { LastOnline = online.LastOnline(u.UserId) ?? u.LastOnline })];
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            logger.LogWarning(e, "Couldn't get the user list");
            throw new HubException("Couldn't get the user list from Keycloak");
        }
    }

    // Accounts turned off in Keycloak, so the viewer can mark them wherever
    // their name still shows - in a session, in Messages.
    public async Task<IReadOnlyList<DirectoryUser>> Deactivated()
    {
        try
        {
            return await directory.DeactivatedAsync(Context.ConnectionAborted);
        }
        catch (Exception e) when (e is not OperationCanceledException)
        {
            logger.LogWarning(e, "Couldn't get the deactivated accounts");
            throw new HubException("Couldn't get the deactivated accounts from Keycloak");
        }
    }

    public async Task SetWhere(PresenceWhere where)
    {
        if (where is null) throw new HubException("where is required");
        if (where.SlideId?.Length > MaxIdLength || where.SessionId?.Length > MaxIdLength)
            throw new HubException($"slideId and sessionId are up to {MaxIdLength} characters");
        var changed = online.SetWhere(Context.ConnectionId, where);
        if (changed is not null) await Clients.Others.UserOnline(changed);
    }

    // Says something's waiting in messaging, to every tab they have open and your
    // own other tabs. Nothing happens if they're offline - it's saved, and they
    // find it on their next load.
    public async Task NotifyUser(string userId, Guid conversationId, Guid messageId)
    {
        if (string.IsNullOrWhiteSpace(userId)) throw new HubException("userId is required");
        if (conversationId == Guid.Empty || messageId == Guid.Empty) throw new HubException("conversationId and messageId are required");
        var targets = online.ConnectionsOf(userId)
            .Concat(online.ConnectionsOf(Context.User!.UserId()))
            .Where(connection => connection != Context.ConnectionId)
            .Distinct()
            .ToList();
        if (targets.Count > 0) await Clients.Clients(targets).MessageWaiting(new MessageWaiting(conversationId, messageId));
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        var (changed, offline) = online.Disconnect(Context.ConnectionId);
        if (changed is not null) await Clients.All.UserOnline(changed);
        if (offline is not null) await Clients.All.UserOffline(offline);
        await base.OnDisconnectedAsync(exception);
    }
}
