namespace RealtimeHub.Slides;

// Shared count state. Kept as plain lists rather than records like the
// comparison, since dots come in one click at a time and copying the whole
// list for each would add up.
public partial class SlideRooms
{
    // Long enough for the Wi-Fi to come back, or the page to be reloaded.
    public static readonly TimeSpan KeepCountFor = TimeSpan.FromMinutes(5);

    // Counts everyone dropped out of and nobody came back to.
    public IReadOnlyList<SharedCountChange> DropLeftCounts(DateTimeOffset now)
    {
        lock (_lock)
        {
            var dropped = _rooms.Where(r => r.Value.SharedCount?.Left is { } left && now - left >= KeepCountFor).ToList();
            foreach (var (roomId, room) in dropped)
            {
                room.SharedCount = null;
                if (room.Participants.Count == 0) _rooms.Remove(roomId);
            }
            return [.. dropped.Select(r => new SharedCountChange(r.Key, null))];
        }
    }

    private class SharedCountState(Guid id, string host, SharedCountSettings settings)
    {
        public Guid Id { get; } = id;
        public string Host { get; set; } = host;
        // Since when nobody's been counting. Null while someone is.
        public DateTimeOffset? Left { get; set; }
        public SharedCountSettings Settings { get; } = settings;
        public DateTimeOffset Started { get; } = DateTimeOffset.UtcNow;
        public List<Contributor> Contributors { get; } = new();
        public List<SharedDot> Dots { get; } = new();

        public SharedCount Snapshot() => new(Id, Host, Settings, Started, Contributors.ToList(), Dots.ToList());

        public Contributor? Find(string connectionId) => Contributors.FirstOrDefault(c => c.ConnectionId == connectionId);

        public void Set(Contributor contributor) =>
            Contributors[Contributors.FindIndex(c => c.ConnectionId == contributor.ConnectionId)] = contributor;
    }

    // Everyone else in the room who can edit is invited. Null if the connection isn't in a room.
    public SharedCountChange? StartSharedCount(string connectionId, SharedCountSettings settings)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (room.SharedCount is not null) throw new CountException("A shared count is already running");
            if (!room.Participants[connectionId].CanEdit) throw new CountException(ViewOnly);

            var state = new SharedCountState(Guid.NewGuid(), connectionId, settings);
            state.Contributors.AddRange(room.Participants.Values
                .Where(p => p.CanEdit)
                .OrderBy(p => p.ConnectionId == connectionId ? 0 : 1)
                .Select(p => new Contributor(p.ConnectionId, p.UserId, p.DisplayName, p.Colour,
                    p.ConnectionId == connectionId ? ContributorState.Joined : ContributorState.Invited)));
            room.SharedCount = state;
            return new SharedCountChange(roomId, state.Snapshot());
        }
    }

    // From an invite, or back in after leaving.
    public SharedCountChange? JoinSharedCount(string connectionId, Guid sharedCountId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var state = CurrentShared(_rooms[roomId], sharedCountId);
            var me = state.Find(connectionId) ?? throw new CountException("You're not invited to that shared count");
            if (me.State == ContributorState.Joined) throw new CountException("You're already in that shared count");

            state.Set(me with { State = ContributorState.Joined });
            // Back to one everybody had dropped out of, so there's no host.
            if (state.Left is not null) (state.Left, state.Host) = (null, connectionId);
            return new SharedCountChange(roomId, state.Snapshot());
        }
    }

    // Null if they weren't in it. Their dots stay either way.
    public SharedCountChange? LeaveSharedCount(string connectionId, Guid sharedCountId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (room.SharedCount?.Id != sharedCountId) return null;
            return RemoveContributor(room, connectionId, onPurpose: true) ? new SharedCountChange(roomId, room.SharedCount?.Snapshot()) : null;
        }
    }

    // Returns the dot as stored, with who placed it. Null if not in a slide.
    public (string RoomId, SharedDot Dot)? AddSharedDot(string connectionId, Guid sharedCountId, SharedDot dot)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var state = JoinedShared(_rooms[roomId], sharedCountId, connectionId);
            if (state.Dots.Count >= SlideHub.MaxSharedDots) throw new CountException($"The shared count is full ({SlideHub.MaxSharedDots} dots)");
            if (state.Dots.Any(d => d.Id == dot.Id)) throw new CountException("That dot is already there");

            var stored = dot with { ConnectionId = connectionId };
            state.Dots.Add(stored);
            return (roomId, stored);
        }
    }

    // Only your own - undo, not deleting other people's.
    public string? RemoveSharedDot(string connectionId, Guid sharedCountId, Guid dotId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var state = JoinedShared(_rooms[roomId], sharedCountId, connectionId);
            var index = state.Dots.FindIndex(d => d.Id == dotId);
            if (index < 0) throw new CountException("That dot isn't there");
            if (state.Dots[index].ConnectionId != connectionId) throw new CountException("You can only remove your own dots");

            state.Dots.RemoveAt(index);
            return roomId;
        }
    }

    // Host only. Ends it for everyone - the host saves it from their own copy.
    public SharedCountChange? FinishSharedCount(string connectionId, Guid sharedCountId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            var state = CurrentShared(room, sharedCountId);
            if (state.Host != connectionId) throw new CountException("Only the host can finish the shared count");

            room.SharedCount = null;
            return new SharedCountChange(roomId, null);
        }
    }

    public SharedCount? SharedCountInRoom(string roomId)
    {
        lock (_lock)
        {
            return _rooms.TryGetValue(roomId, out var room) ? room.SharedCount?.Snapshot() : null;
        }
    }

    private static SharedCountState CurrentShared(Room room, Guid sharedCountId) =>
        room.SharedCount?.Id == sharedCountId
            ? room.SharedCount
            : throw new CountException("That shared count isn't running any more");

    private static SharedCountState JoinedShared(Room room, Guid sharedCountId, string connectionId)
    {
        var state = CurrentShared(room, sharedCountId);
        if (state.Find(connectionId)?.State != ContributorState.Joined)
            throw new CountException("Join the shared count first");
        return state;
    }

    // Caller holds the lock. False if they weren't in it. An invite just
    // goes, but someone with dots is kept as Left so the dots keep a name.
    // Hosting passes to whoever joined first. With nobody left in it the count
    // is dropped, unless it has dots and the last one didn't choose to stop
    // counting - then it's kept a while for them to come back to.
    private bool RemoveContributor(Room room, string connectionId, bool onPurpose = false)
    {
        var state = room.SharedCount;
        var me = state?.Find(connectionId);
        if (state is null || me is null || me.State == ContributorState.Left) return false;

        if (me.State == ContributorState.Joined && state.Dots.Any(d => d.ConnectionId == connectionId))
            state.Set(me with { State = ContributorState.Left });
        else
            state.Contributors.Remove(me);

        var joined = state.Contributors.Where(c => c.State == ContributorState.Joined).ToList();
        if (joined.Count == 0 && (state.Dots.Count == 0 || (onPurpose && me.State == ContributorState.Joined))) room.SharedCount = null;
        else if (joined.Count == 0) state.Left ??= time.GetUtcNow();
        else if (state.Host == connectionId) state.Host = joined[0].ConnectionId;
        return true;
    }
}
