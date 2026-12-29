using System.Text.Json;

namespace RealtimeHub.Slides;

// A doc this connection no longer has open. No editors left means it was
// dropped, and Updates is how many it was holding.
public record ClosedDoc(string RoomId, string DocId, IReadOnlyList<string> Editors, int Updates);

// Comparison is null once it's been dropped.
public record ComparisonChange(string RoomId, Comparison? Comparison);

// SharedCount is null once it's been dropped or finished.
public record SharedCountChange(string RoomId, SharedCount? SharedCount);

// After someone's role is checked again. The changes are set if going view
// only took them out of a count.
// Hosts are the host's connections, who get told along with them.
public record RoleChange(
    Participant Participant,
    IReadOnlyList<string> Hosts,
    ComparisonChange? Comparison,
    SharedCountChange? SharedCount);

// Comparison and SharedCount are only set if they were part of one.
public record LeaveResult(
    Participant Participant,
    IReadOnlyList<ClosedDoc> Docs,
    ComparisonChange? Comparison,
    SharedCountChange? SharedCount);

// Thrown for comparison or shared count calls that don't fit its current
// state, e.g. joining one that's already revealed, or for view only trying
// to change something. The message goes back to the client.
public class CountException(string message) : Exception(message);

public record DocSummary(string DocId, Guid InstanceId, int Editors, int Updates, long Bytes);

// Who's in which room - one per session (see SlideHub.JoinSession). In memory only - fine while there's one copy
// of the hub (see docs/libraries.md), and nothing here needs to survive a
// restart since clients just rejoin.
// Shared counts are in SharedCounts.cs.
public partial class SlideRooms(TimeProvider time)
{
    private static readonly string[] Palette =
    [
        "#e6194b", "#3cb44b", "#4363d8", "#f58231", "#911eb4",
        "#42d4f4", "#f032e6", "#9a6324", "#469990", "#800000",
    ];

    private const string ViewOnly = "You can only view this session, so you can't start a count";
    private const string ViewOnlyEdit = "You can only view this session, so you can't change anything in it";

    private readonly Lock _lock = new();
    private readonly Dictionary<string, Room> _rooms = new();
    private readonly Dictionary<string, string> _roomByConnection = new();

    private class Room
    {
        public Dictionary<string, Participant> Participants { get; } = new();
        public Dictionary<string, SharedDoc> Docs { get; } = new();
        public long Seq;
        // One of each at a time per room.
        public Comparison? Comparison;
        public SharedCountState? SharedCount;
        // Lasts while anyone's in the room, like everything else here.
        public NavigationMode Navigation;
    }

    private class SharedDoc
    {
        public Guid InstanceId { get; } = Guid.NewGuid();
        // None until an editor opens it - only people watching have.
        public List<byte[]> Updates { get; } = new();
        public List<string> Editors { get; } = new();
    }

    public JoinResult Join(string roomId, string connectionId, string userId, string displayName, SessionRole role, bool guest = false)
    {
        lock (_lock)
        {
            if (!_rooms.TryGetValue(roomId, out var room))
            {
                room = new Room();
                _rooms[roomId] = room;
            }

            var me = new Participant(connectionId, roomId, userId, displayName,
                PickColour(room), DateTimeOffset.UtcNow, role == SessionRole.Owner, role != SessionRole.Viewer, Guest: guest);
            var others = room.Participants.Values.ToList();

            room.Participants[connectionId] = me;
            _roomByConnection[connectionId] = roomId;

            // Turning up part way through still gets you an invite, unless
            // you can only view.
            if (me.CanEdit && room.Comparison is { Revealed: false } running)
            {
                room.Comparison = running with
                {
                    Counters = [.. running.Counters, new Counter(connectionId, me.DisplayName, me.Colour, CounterState.Invited)],
                };
            }
            if (me.CanEdit)
                room.SharedCount?.Contributors.Add(new Contributor(connectionId, me.UserId, me.DisplayName, me.Colour, ContributorState.Invited));
            return new JoinResult(me, others, room.Seq, room.Comparison?.Blind(), room.SharedCount?.Snapshot(), room.Navigation);
        }
    }

    public LeaveResult? Leave(string connectionId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.Remove(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            room.Participants.Remove(connectionId, out var participant);

            var openDocs = room.Docs
                .Where(d => d.Value.Editors.Contains(connectionId))
                .Select(d => d.Key)
                .ToList();
            var docs = openDocs.Select(docId => CloseDoc(room, roomId, docId, connectionId)).ToList();
            var comparison = RemoveCounter(room, connectionId) ? new ComparisonChange(roomId, room.Comparison) : null;
            var sharedCount = RemoveContributor(room, connectionId)
                ? new SharedCountChange(roomId, room.SharedCount?.Snapshot())
                : null;

            // A count someone's dropped out of is kept for them - see DropLeftCounts.
            if (room.Participants.Count == 0)
            {
                if (room.SharedCount is null) _rooms.Remove(roomId);
                else room.Navigation = NavigationMode.Free;
            }
            return new LeaveResult(participant!, docs, comparison, sharedCount);
        }
    }

    public Participant? Get(string connectionId)
    {
        lock (_lock)
        {
            return _roomByConnection.TryGetValue(connectionId, out var roomId)
                ? _rooms[roomId].Participants[connectionId]
                : null;
        }
    }

    // Kept so someone joining late can see where everyone already is.
    public Participant? SetViewport(string connectionId, Viewport viewport)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var participants = _rooms[roomId].Participants;
            var updated = participants[connectionId] with { Viewport = viewport };
            participants[connectionId] = updated;
            return updated;
        }
    }

    // Null clears that tool's.
    public Participant? SetSketch(string connectionId, string tool, Sketch? sketch)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var participants = _rooms[roomId].Participants;
            var current = participants[connectionId];
            var sketches = new Dictionary<string, Sketch>(current.Sketches ?? new Dictionary<string, Sketch>());
            if (sketch is null) sketches.Remove(tool);
            else
            {
                // Measuring changes nothing, so anyone can. The rest is for making something.
                if (!current.CanEdit && tool != "ruler") throw new CountException(ViewOnlyEdit);
                var length = sketch.Data.GetRawText().Length + sketches.Where(s => s.Key != tool).Sum(s => s.Value.Data.GetRawText().Length);
                if (length > (current.CanEdit ? SlideHub.MaxSketchLength : SlideHub.MaxViewOnlySketchLength))
                    throw new CountException("That's too big to show to everyone while it's drawn");
                if (!sketches.ContainsKey(tool) && sketches.Count >= SlideHub.MaxSketchTools)
                    throw new CountException($"More than {SlideHub.MaxSketchTools} tools sketching at once");
                sketches[tool] = sketch;
            }
            var updated = current with { Sketches = sketches.Count > 0 ? sketches : null };
            participants[connectionId] = updated;
            return updated;
        }
    }

    public Participant? SetScreen(string connectionId, JsonElement screen)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var participants = _rooms[roomId].Participants;
            var updated = participants[connectionId] with { Screen = screen };
            participants[connectionId] = updated;
            return updated;
        }
    }

    // Their role, checked again after the host changed it. Going view only
    // takes them out of any count. Null if they're not in a room, or it's the same.
    public RoleChange? SetRole(string connectionId, SessionRole role)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            var updated = room.Participants[connectionId] with { CanEdit = role != SessionRole.Viewer };
            if (updated.CanEdit == room.Participants[connectionId].CanEdit) return null;
            room.Participants[connectionId] = updated;
            var hosts = room.Participants.Values
                .Where(p => p.Host && p.ConnectionId != connectionId)
                .Select(p => p.ConnectionId)
                .ToList();
            if (updated.CanEdit) return new RoleChange(updated, hosts, null, null);

            var comparison = RemoveCounter(room, connectionId) ? new ComparisonChange(roomId, room.Comparison) : null;
            var sharedCount = RemoveContributor(room, connectionId)
                ? new SharedCountChange(roomId, room.SharedCount?.Snapshot())
                : null;
            return new RoleChange(updated, hosts, comparison, sharedCount);
        }
    }

    // Who a host's request goes to - everyone else in the room, or just the
    // ones named that are in it. Null if they're not in a room, or not its host.
    public IReadOnlyList<string>? RequestTargets(string connectionId, IReadOnlyList<string>? to)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var participants = _rooms[roomId].Participants;
            if (!participants[connectionId].Host) return null;
            return participants.Keys
                .Where(id => id != connectionId && (to is null || to.Contains(id)))
                .ToList();
        }
    }

    // Host only - null if they're not in a room, or not its host.
    public string? SetNavigation(string connectionId, NavigationMode mode)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (!room.Participants[connectionId].Host) return null;
            room.Navigation = mode;
            return roomId;
        }
    }

    // The seed only counts if this is the first editor to open it. Opening twice is
    // fine. Null if the connection isn't in that room any more, and no updates if
    // it's view only and there's nothing to watch yet.
    public DocState? OpenDoc(string connectionId, string roomId, string docId, byte[] seed)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var current) || current != roomId) return null;
            var room = _rooms[roomId];

            var me = room.Participants[connectionId];
            var mine = room.Docs.Count(d => d.Key != docId && d.Value.Editors.Any(e => room.Participants[e].UserId == me.UserId));
            if (mine >= SlideHub.MaxDocsEach) throw new CountException($"More than {SlideHub.MaxDocsEach} forms open at once");

            if (!room.Docs.TryGetValue(docId, out var doc)) room.Docs[docId] = doc = new SharedDoc();
            var seeded = doc.Updates.Count == 0 && me.CanEdit;
            if (seeded) doc.Updates.Add(seed);
            if (!doc.Editors.Contains(connectionId)) doc.Editors.Add(connectionId);

            return new DocState(docId, doc.InstanceId, seeded, doc.Updates.ToList(), doc.Editors.ToList());
        }
    }

    // False if the connection doesn't have this doc open. View only can
    // open a doc to see it change, but not change it.
    public bool AppendDocUpdate(string connectionId, string roomId, string docId, byte[] update)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var current) || current != roomId) return false;
            var room = _rooms[roomId];
            if (!room.Participants[connectionId].CanEdit) throw new CountException(ViewOnlyEdit);
            if (!room.Docs.TryGetValue(docId, out var doc) || !doc.Editors.Contains(connectionId) || doc.Updates.Count == 0) return false;
            if (doc.Updates.Sum(u => (long)u.Length) + update.Length > SlideHub.MaxDocBytes)
                throw new CountException("Too much has been typed in this form to share - close it and open it again");
            doc.Updates.Add(update);
            return true;
        }
    }

    // Null if it wasn't open.
    public ClosedDoc? CloseDoc(string connectionId, string docId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (!room.Docs.TryGetValue(docId, out var doc) || !doc.Editors.Contains(connectionId)) return null;
            return CloseDoc(room, roomId, docId, connectionId);
        }
    }

    public IReadOnlyList<DocSummary> DocsInRoom(string roomId)
    {
        lock (_lock)
        {
            return _rooms.TryGetValue(roomId, out var room)
                ? room.Docs.Select(d => new DocSummary(d.Key, d.Value.InstanceId, d.Value.Editors.Count,
                    d.Value.Updates.Count, d.Value.Updates.Sum(u => (long)u.Length))).ToList()
                : [];
        }
    }

    // Everyone else in the room who can edit is invited. A revealed one gets
    // replaced, one still going doesn't. Null if the connection isn't in a room.
    public ComparisonChange? StartComparison(string connectionId, ComparisonSettings settings)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (room.Comparison is { Revealed: false }) throw new CountException("A comparison is already running");
            if (!room.Participants[connectionId].CanEdit) throw new CountException(ViewOnly);

            var counters = room.Participants.Values
                .Where(p => p.CanEdit)
                .OrderBy(p => p.ConnectionId == connectionId ? 0 : 1)
                .Select(p => new Counter(p.ConnectionId, p.DisplayName, p.Colour,
                    p.ConnectionId == connectionId ? CounterState.Counting : CounterState.Invited))
                .ToList();
            room.Comparison = new Comparison(Guid.NewGuid(), connectionId, settings, DateTimeOffset.UtcNow, false, counters);
            return new ComparisonChange(roomId, room.Comparison);
        }
    }

    public ComparisonChange? JoinComparison(string connectionId, Guid comparisonId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            var comparison = Current(room, comparisonId);
            if (comparison.Revealed) throw new CountException("That comparison has finished");
            var me = comparison.Counters.FirstOrDefault(c => c.ConnectionId == connectionId);
            if (me?.State != CounterState.Invited) throw new CountException("You're not invited to that comparison");

            room.Comparison = WithCounter(comparison, me with { State = CounterState.Counting });
            return new ComparisonChange(roomId, room.Comparison);
        }
    }

    // Declining, giving up part way, or closing the results. Null if they
    // weren't in it, so there's nothing to tell anyone.
    public ComparisonChange? LeaveComparison(string connectionId, Guid comparisonId)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            if (room.Comparison?.Id != comparisonId) return null;
            return RemoveCounter(room, connectionId) ? new ComparisonChange(roomId, room.Comparison) : null;
        }
    }

    public ComparisonChange? SubmitComparison(string connectionId, Guid comparisonId, IReadOnlyList<ComparisonDot> dots)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            var comparison = Current(room, comparisonId);
            var me = comparison.Counters.FirstOrDefault(c => c.ConnectionId == connectionId);
            if (me?.State != CounterState.Counting) throw new CountException("You're not counting in that comparison");

            room.Comparison = Settle(WithCounter(comparison, me with { State = CounterState.Submitted, Dots = dots.ToList() }));
            return new ComparisonChange(roomId, room.Comparison);
        }
    }

    public Comparison? ComparisonInRoom(string roomId)
    {
        lock (_lock)
        {
            return _rooms.TryGetValue(roomId, out var room) ? room.Comparison?.Blind() : null;
        }
    }

    // Null if they're not in a room. View only can't send ops - before this
    // was checked, a viewer's op still went out to everyone else.
    public StampedOp? Stamp(string connectionId, AnnotationOp op)
    {
        lock (_lock)
        {
            if (!_roomByConnection.TryGetValue(connectionId, out var roomId)) return null;
            var room = _rooms[roomId];
            var sender = room.Participants[connectionId];
            if (!sender.CanEdit) throw new CountException(ViewOnlyEdit);
            return new StampedOp(++room.Seq, DateTimeOffset.UtcNow, connectionId, sender.UserId, op);
        }
    }

    public IReadOnlyList<Participant> InRoom(string roomId)
    {
        lock (_lock)
        {
            return _rooms.TryGetValue(roomId, out var room)
                ? room.Participants.Values.ToList()
                : [];
        }
    }

    public IReadOnlyDictionary<string, int> Summary()
    {
        lock (_lock)
        {
            return _rooms.ToDictionary(r => r.Key, r => r.Value.Participants.Count);
        }
    }

    // Caller holds the lock. Once the last editor goes the doc goes too, and
    // the next opener starts it again from their own seed.
    private static ClosedDoc CloseDoc(Room room, string roomId, string docId, string connectionId)
    {
        var doc = room.Docs[docId];
        doc.Editors.Remove(connectionId);
        if (doc.Editors.Count == 0) room.Docs.Remove(docId);
        return new ClosedDoc(roomId, docId, doc.Editors.ToList(), doc.Updates.Count);
    }

    private static Comparison Current(Room room, Guid comparisonId) =>
        room.Comparison?.Id == comparisonId
            ? room.Comparison
            : throw new CountException("That comparison isn't running any more");

    private static Comparison WithCounter(Comparison comparison, Counter counter) =>
        comparison with
        {
            Counters = comparison.Counters.Select(c => c.ConnectionId == counter.ConnectionId ? counter : c).ToList(),
        };

    // Caller holds the lock. False if they weren't in the comparison.
    private static bool RemoveCounter(Room room, string connectionId)
    {
        var comparison = room.Comparison;
        if (comparison is null || comparison.Counters.All(c => c.ConnectionId != connectionId)) return false;
        room.Comparison = Settle(comparison with
        {
            Counters = comparison.Counters.Where(c => c.ConnectionId != connectionId).ToList(),
        });
        return true;
    }

    // Reveals once nobody is still counting and at least two have handed in -
    // anyone still sitting on an invite misses out. Dropped once it can never
    // get to two, or once everyone has closed the results.
    private static Comparison? Settle(Comparison comparison)
    {
        if (comparison.Revealed) return comparison.Counters.Count > 0 ? comparison : null;

        var counting = comparison.Counters.Count(c => c.State == CounterState.Counting);
        var submitted = comparison.Counters.Count(c => c.State == CounterState.Submitted);
        var invited = comparison.Counters.Count(c => c.State == CounterState.Invited);

        if (counting == 0 && submitted >= 2)
        {
            return comparison with
            {
                Revealed = true,
                Counters = comparison.Counters.Where(c => c.State == CounterState.Submitted).ToList(),
            };
        }
        if (counting + submitted == 0 || (counting == 0 && invited == 0)) return null;
        return comparison;
    }

    // First colour nobody in the room has, or wrap round once they're all taken.
    private static string PickColour(Room room)
    {
        var used = room.Participants.Values.Select(p => p.Colour).ToHashSet();
        return Palette.FirstOrDefault(c => !used.Contains(c))
            ?? Palette[room.Participants.Count % Palette.Length];
    }
}
