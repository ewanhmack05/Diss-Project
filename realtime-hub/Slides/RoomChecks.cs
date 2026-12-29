using System.Collections.Concurrent;
using Microsoft.AspNetCore.SignalR;

namespace RealtimeHub.Slides;

// Every minute, asks annotation-store again whether everyone in a room should
// still be there. A connection outlives the token it was opened with, and it's
// only their own viewer that leaves when they're taken out, the session ends or
// their account's turned off. Their viewer sends each new token (RefreshRole), so
// one that stops is out once its last runs out.
public class RoomChecks(SlideRooms rooms, IServiceScopeFactory scopes, IHubContext<SlideHub, ISlideClient> hub, TimeProvider time, ILogger<RoomChecks> logger)
    : BackgroundService
{
    public static readonly TimeSpan Every = TimeSpan.FromMinutes(1);
    private const int AtOnce = 8;

    private readonly ConcurrentDictionary<string, (string Token, Action Close)> _connections = new();

    // The newest token someone's shown they're let in with.
    public void Watch(HubCallerContext connection, string token) => _connections[connection.ConnectionId] = (token, connection.Abort);

    public void Forget(string connectionId) => _connections.TryRemove(connectionId, out _);

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        using var timer = new PeriodicTimer(Every, time);
        while (await timer.WaitForNextTickAsync(stoppingToken))
        {
            try
            {
                await CheckAsync(stoppingToken);
            }
            catch (Exception e) when (e is not OperationCanceledException)
            {
                logger.LogError(e, "Couldn't check who's in the rooms");
            }
        }
    }

    public async Task CheckAsync(CancellationToken cancellationToken)
    {
        foreach (var dropped in rooms.DropLeftCounts(time.GetUtcNow()))
            await hub.Clients.Group(SlideHub.GroupName(dropped.RoomId)).SharedCountChanged(null);

        await using var scope = scopes.CreateAsyncScope();
        var sessions = scope.ServiceProvider.GetRequiredService<ISessionAccess>();
        await Parallel.ForEachAsync(_connections, new ParallelOptions { MaxDegreeOfParallelism = AtOnce, CancellationToken = cancellationToken }, async (connection, ct) =>
        {
            if (rooms.Get(connection.Key) is not { } person) return;
            SessionRole? role;
            try
            {
                role = await sessions.RoleInAsync(person.RoomId, person.UserId, connection.Value.Token, ct);
            }
            catch (Exception e) when (e is HttpRequestException || (e is TaskCanceledException && !ct.IsCancellationRequested))
            {
                // Not being able to ask isn't a no.
                return;
            }
            // They've moved or sent a newer token since.
            if (rooms.Get(connection.Key)?.RoomId != person.RoomId || !_connections.TryGetValue(connection.Key, out var now) || now.Token != connection.Value.Token) return;
            await ApplyAsync(person, role);
        });
    }

    // Closing the connection rather than only leaving the room, so their viewer
    // tries to join again, and is told why it can't or gets back in with a new token.
    public async Task ApplyAsync(Participant person, SessionRole? role)
    {
        if (role is null)
        {
            logger.LogInformation("{UserId} isn't in session {RoomId} any more, so they're out of its room", person.UserId, person.RoomId);
            if (_connections.TryRemove(person.ConnectionId, out var connection)) connection.Close();
            return;
        }
        // Always view only, whatever the store says.
        if (person.Guest) return;
        var change = rooms.SetRole(person.ConnectionId, role.Value);
        if (change is null) return;
        await hub.Clients.Clients([person.ConnectionId, .. change.Hosts]).ParticipantUpdated(change.Participant);
        var room = hub.Clients.Group(SlideHub.GroupName(person.RoomId));
        if (change.Comparison is not null) await room.ComparisonChanged(change.Comparison.Comparison?.Blind());
        if (change.SharedCount is not null) await room.SharedCountChanged(change.SharedCount.SharedCount);
    }
}
