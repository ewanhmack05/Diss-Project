using System.Text.Json;
using System.Text.Json.Serialization;

namespace RealtimeHub.Slides;

// Everything that goes over the wire. Kept separate from annotation-store's
// models on purpose - the hub just relays, so op data is an opaque blob and
// this service doesn't break when that schema changes.

// One connection in a session's room. Keyed by connection, not user, so the same
// user in two tabs shows as two participants. Host is whether they own the
// session, CanEdit whether they're more than view only - only they get
// asked into counts. Screen is what's on their screen besides the map - open panels,
// which tab each is on, image adjustments - for Present. Opaque, like Sketch.
// Guest is someone from an invite link without an account - always view
// only, and DisplayName is whatever they typed, so it's never saved.
public record Participant(
    string ConnectionId,
    string RoomId,
    string UserId,
    string DisplayName,
    string Colour,
    DateTimeOffset Joined,
    bool Host = false,
    bool CanEdit = false,
    Viewport? Viewport = null,
    IReadOnlyDictionary<string, Sketch>? Sketches = null,
    JsonElement? Screen = null,
    bool Guest = false);

// How everyone moves round the slide. Follow keeps everyone on the host's
// view until they move away themselves, Present keeps them there and opens
// whatever the host opens.
public enum NavigationMode { Free, Follow, Present }

public record ScreenUpdate(string ConnectionId, JsonElement Screen);

// The host asking someone to do something - look where they are, open a
// panel. Kind says what, Data is opaque. It's only ever asked - they can say no.
public record HostRequest(string FromConnectionId, string FromName, string Kind, JsonElement? Data);

// OpenLayers view state. Extent is the view box before rotation, in map
// units - turn it by Rotation round Center to get what's actually on screen.
// Saves everyone else working it out from a screen size they don't know.
// Z is which slice they're on when the slide's a volume - null on a flat
// slide, and from a viewer from before slices were sent. Camera is where
// they're looking from in the 3D view, null in 2D.
public record Viewport(double[] Center, double Resolution, double Rotation, double[] Extent, int? Z = null, Camera? Camera = null);

// A 3D view's camera, in block units - each axis as a fraction of the block,
// its middle at 0 - so people who draw the block at different depths still
// see the same side of it. Fov is the vertical field of view in degrees.
public record Camera(double[] Position, double[] Target, double Fov);

public record ViewportUpdate(string ConnectionId, Viewport Viewport);

// Whatever someone is part way through drawing, so others see it take shape
// before it's saved. Tool is "annotation", "ruler" etc, and SketchChecks says
// what Data can be for each. One per tool, so measuring doesn't wipe out a count, say.
public record Sketch(string Tool, JsonElement Data);

// Sketch is null once they finish or give up with that tool.
public record SketchUpdate(string ConnectionId, string Tool, Sketch? Sketch);

public enum OpKind { Create, Update, Delete }

// Collection is a nudge that the session changed - someone's role, someone
// taken out, its shared adjustment presets, or it ended - so everyone fetches
// it again. AnnotationGroup is a group of
// annotations being made, renamed or deleted.
public enum OpEntity { Annotation, CellCount, Collection, AnnotationGroup, CellCountGroup }

public record AnnotationOp(OpKind Kind, OpEntity Entity, Guid Id, JsonElement? Data = null);

// Seq is per room and only ever goes up, so clients can spot a gap or
// order two edits to the same thing. Resets when the room empties.
public record StampedOp(long Seq, DateTimeOffset ServerTime, string ConnectionId, string UserId, AnnotationOp Op);

// Shared docs hold raw Yjs updates the hub never reads. byte[] goes over the
// wire as base64. Seeded is true for whoever created the doc with their seed;
// InstanceId changes each time a doc is dropped and recreated, so a client can
// tell whether the history it has matches the hub's.
public record DocState(string DocId, Guid InstanceId, bool Seeded, IReadOnlyList<byte[]> Updates, IReadOnlyList<string> Editors);

public record DocUpdate(string DocId, string ConnectionId, byte[] Update);

// Connection ids, in the order they opened the doc.
public record DocEditors(string DocId, IReadOnlyList<string> Editors);

// Comparison count - everyone counts the same ROI on their own, then the
// dots are compared. The hub holds back everyone's dots until they've all
// submitted, so nobody can copy.
public enum CounterState { Invited, Counting, Submitted }

public record ComparisonDot(double X, double Y);

public record Counter(
    string ConnectionId,
    string DisplayName,
    string Colour,
    CounterState State,
    IReadOnlyList<ComparisonDot>? Dots = null);

// What the host picks. MatchRadius is in map units - two dots closer than
// this count as the same cell. Worked out by the host so everyone uses one.
// Slice is the z-stack slice it's counted on, from 0 - null on a flat slide.
public record ComparisonSettings(string RoiGeoJson, int DotSize, double MatchRadius, int? Slice = null);

public record Comparison(
    Guid Id,
    string HostConnectionId,
    ComparisonSettings Settings,
    DateTimeOffset Started,
    bool Revealed,
    IReadOnlyList<Counter> Counters)
{
    // Dots stay on the hub until the reveal.
    public Comparison Blind() =>
        Revealed ? this : this with { Counters = Counters.Select(c => c with { Dots = null }).ToList() };
}

// Shared count - several people add to one count at once, usually each in
// their own part of the slide. Everyone sees every dot as it lands. Left
// is someone who joined and then went - kept so their dots still have a name.
public enum ContributorState { Invited, Joined, Left }

// UserId as well as the connection, so a saved count can say who placed
// each dot once the connection is long gone.
public record Contributor(string ConnectionId, string UserId, string DisplayName, string Colour, ContributorState State);

// Id is made by the client, so it can undo the dot later. ConnectionId is
// whoever placed it - the hub fills it in, whatever the client sends.
public record SharedDot(Guid Id, double X, double Y, string Colour, string ConnectionId = "");

// No ROI means the whole slide. MatchRadius is in map units, for spotting
// two people counting the same cell. Slice as in ComparisonSettings.
public record SharedCountSettings(string? RoiGeoJson, int DotSize, double MatchRadius, int? Slice = null);

public record SharedCount(
    Guid Id,
    string HostConnectionId,
    SharedCountSettings Settings,
    DateTimeOffset Started,
    IReadOnlyList<Contributor> Contributors,
    IReadOnlyList<SharedDot> Dots);

public record SharedDotAdded(Guid SharedCountId, SharedDot Dot);

public record SharedDotRemoved(Guid SharedCountId, Guid DotId);

public record JoinResult(
    Participant Me,
    IReadOnlyList<Participant> Others,
    long Seq,
    Comparison? Comparison = null,
    SharedCount? SharedCount = null,
    NavigationMode Navigation = NavigationMode.Free);

public static class HubJson
{
    // camelCase enums so the TS side can send "create" rather than 0.
    // Shared with the tests so both ends agree.
    public static void Configure(JsonSerializerOptions options) =>
        options.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase));
}
