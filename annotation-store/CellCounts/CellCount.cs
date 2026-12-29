using System.Buffers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace AnnotationStore.CellCounts;

// A user-placed dot marker for manually counting cells (e.g. mitotic
// figures) within a region on a slide - optionally tied to a specific
// drawn annotation, or to a broader region of interest.
public class CellCount
{
    public Guid Id { get; set; }
    public Guid CollectionId { get; set; }
    // Denormalized from the owning Collection, set server-side on POST - see
    // Program.cs and Annotation's own copy of this same field/comment.
    public string SlideId { get; set; } = "";
    public string Label { get; set; } = "";
    public string Notes { get; set; } = "";
    // The CellCountGroup it's in, if any - always one in the same collection.
    // Changed through PUT /cellcounts/group, not saving the count.
    public Guid? GroupId { get; set; }
    // Every dot placed during the session, as JSON text
    // (`[{"x":123,"y":456,"colour":"#fff614"}, ...]`) - same
    // plain-text-not-a-real-column convention as GeoJson below, in the same
    // slide pixel coordinates as GeoJson/Location. Lets "View" redraw the
    // actual tally rather than just zoom to it, and a colour breakdown for
    // the saved list's swatch is derived from this rather than stored
    // separately, since a session can use more than one colour (colour is
    // changeable live while counting). Empty for a click made with
    // withAnnotation off - it still tallies, but there's no dot to record.
    // Dots from a shared count also carry `"placedBy":{"userId","name"}` -
    // who put each one there. Never read here, so it needed no migration.
    // Fixed at creation - not updatable via PUT, same as GeoJson/Location.
    [JsonConverter(typeof(LongText))]
    public string Dots { get; set; } = "[]";
    public bool WithAnnotation { get; set; }
    public bool WithRoi { get; set; }
    public int Count { get; set; }
    public int DotSize { get; set; }
    // Where the count was taken - the view/ROI-box center at the moment
    // counting stopped, in the slide's own pixel coordinates (same space
    // Annotation's GeoJson is in). Null for a count with no recorded
    // location (e.g. saved before this field existed). Fixed at creation,
    // same convention as Annotation's GeoJson not being updatable via PUT.
    public double? LocationX { get; set; }
    public double? LocationY { get; set; }
    // The slice of a volume it was counted on, from 0. Null on a flat slide,
    // and on every count from before volumes. Fixed at creation, like Dots -
    // a count belongs to the one slice its dots were placed on.
    public int? Slice { get; set; }
    public DateTimeOffset Created { get; set; }
    // Who saved it (the host, for a shared count - each dot says who placed
    // it) - their Keycloak id and name, set server-side on POST from
    // the token, like SlideId. Empty for rows from before sign-in.
    public string CreatedById { get; set; } = "";
    public string CreatedByName { get; set; } = "";
    // Null unless WithRoi was on. No reverse nav on RegionOfInterest -
    // keeps JSON from looping back through this property.
    public RegionOfInterest? RegionOfInterest { get; set; }
    // The dots' colour and placed-by counts, as JSON, set from Dots on POST -
    // see CellCountSummary. What the Saved list sends instead of the dots.
    // Null on rows saved before these existed, until they're first listed.
    // Not sent as they are; the list sends them parsed.
    [JsonIgnore] public string? ColourCountsJson { get; set; }
    [JsonIgnore] public string? PlacedByCountsJson { get; set; }
}

// What PUT /cellcounts/{id} takes - everything else is fixed once saved. WasLabel
// and WasNotes are the text the save started from - see AnnotationUpdate.
public class CellCountUpdate
{
    public string Label { get; set; } = "";
    public string Notes { get; set; } = "";
    public bool WithAnnotation { get; set; }
    public bool WithRoi { get; set; }
    public int Count { get; set; }
    public int DotSize { get; set; }
    public string? WasLabel { get; set; }
    public string? WasNotes { get; set; }
}

public static class CellCountSlices
{
    // Why a slice can't be saved, or null if it can. No upper bound, as for
    // Annotation.SliceRangeProblem - the store doesn't know the slide's slices.
    public static string? Problem(CellCount count) => count.Slice is < 0 ? "slice can't be below 0" : null;
}

// The same JSON as any string, for one that can be tens of megabytes. Written
// whole, room's made for every character needing six, and read the usual way it
// goes through .NET's shared pool, which keeps the memory afterwards. Between
// them a few million-dot counts were more than the container has.
public class LongText : JsonConverter<string>
{
    private const int Piece = 32 * 1024;

    public override string? Read(ref Utf8JsonReader reader, Type type, JsonSerializerOptions options)
    {
        var text = new byte[reader.HasValueSequence ? checked((int)reader.ValueSequence.Length) : reader.ValueSpan.Length];
        return Encoding.UTF8.GetString(text, 0, reader.CopyString(text));
    }

    public override void Write(Utf8JsonWriter writer, string value, JsonSerializerOptions options)
    {
        for (var at = 0; at < value.Length - Piece; at += Piece) writer.WriteStringValueSegment(value.AsSpan(at, Piece), false);
        writer.WriteStringValueSegment(value.AsSpan(value.Length == 0 ? 0 : (value.Length - 1) / Piece * Piece), true);
    }
}

public static class CellCountLimits
{
    // POST /cellcounts' body limit - room for a million dots.
    public const long MaxRequestBytes = 80L * 1024 * 1024;
}
