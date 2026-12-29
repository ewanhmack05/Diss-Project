using System.Text.Json;
using System.Text.RegularExpressions;
using AnnotationStore.CellCounts;

namespace AnnotationStore.Annotations;

// Why a row can't be saved, or null if it can. Anyone who can edit can post
// whatever they like, and what's saved is drawn by everyone who opens the
// collection, so it has to be something a viewer can draw. A colour, shape or
// geometry left empty is let through - there's nothing in it to go wrong.
public static partial class SaveChecks
{
    // The viewer's import cuts labels to this too (collectionGeoJson.ts).
    public const int MaxLabelLength = 200;
    public const int MaxNotesLength = AnnotationGroupEndpoints.MaxNotesLength;

    // image-viewer's ShapeTool.
    private static readonly HashSet<string> Shapes = ["line", "freehand", "polygon", "arrow", "rectangle", "circle"];

    [GeneratedRegex("^#([0-9a-fA-F]{3}|[0-9a-fA-F]{4}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})\\z")]
    private static partial Regex Hex();

    public static string? Problem(Annotation annotation) =>
        Annotation.SliceRangeProblem(annotation)
        ?? Text(annotation.Label, annotation.Notes)
        ?? Missing(annotation.Colour, "colour")
        ?? Missing(annotation.Shape, "shape")
        ?? Missing(annotation.LineStyle, "lineStyle")
        ?? Missing(annotation.GeoJson, "geoJson")
        ?? Colour(annotation.Colour)
        ?? (string.IsNullOrEmpty(annotation.Shape) || Shapes.Contains(annotation.Shape) ? null : $"shape has to be one of {string.Join(", ", Shapes)}")
        ?? Geometry(annotation.GeoJson, "geoJson", "Polygon", "LineString");

    public static string? Problem(CellCount count) =>
        CellCountSlices.Problem(count)
        ?? Text(count.Label, count.Notes)
        ?? Missing(count.Dots, "dots")
        ?? Dots(count.Dots)
        ?? (count.RegionOfInterest is { } region ? Missing(region.GeoJson, "regionOfInterest.geoJson") ?? Geometry(region.GeoJson, "regionOfInterest.geoJson", "Polygon") : null);

    // An edit can leave text that's over the limit alone, or make it shorter -
    // some was saved before there was one.
    public static string? Edit(string label, string notes, string wasLabel, string wasNotes) =>
        Text(label, Math.Max(MaxLabelLength, wasLabel.Length), "label") ?? Text(notes, Math.Max(MaxNotesLength, wasNotes.Length), "notes");

    public static string? Colour(string? colour) =>
        string.IsNullOrEmpty(colour) || Hex().IsMatch(colour) ? null : "colour has to be a hex colour, like #F9E006";

    private static string? Text(string? label, string? notes) =>
        Text(label, MaxLabelLength, "label") ?? Text(notes, MaxNotesLength, "notes");

    // Postgres can't hold a null character in text.
    private static string? Text(string? text, int most, string name) =>
        Missing(text, name)
        ?? (text!.Length > most ? $"{name} can be up to {most} characters" : null)
        ?? (text.Contains('\0') ? $"{name} can't have a null character in it" : null);

    // Left out is fine, and is empty. Sent as null isn't, as no column takes one.
    private static string? Missing(string? value, string name) => value is null ? $"{name} can't be null" : null;

    // A feature or just its geometry, as the viewer reads either.
    private static string? Geometry(string? geoJson, string name, params string[] types)
    {
        if (string.IsNullOrEmpty(geoJson)) return null;
        var problem = $"{name} has to be GeoJSON for a {string.Join(" or ", types)}";
        try
        {
            using var document = JsonDocument.Parse(geoJson);
            var geometry = document.RootElement;
            if (TypeOf(geometry) == "Feature" && !geometry.TryGetProperty("geometry", out geometry)) return problem;
            if (TypeOf(geometry) is not { } type || !types.Contains(type)) return problem;
            if (!geometry.TryGetProperty("coordinates", out var coordinates)) return problem;
            var fine = type == "Polygon" ? ListOf(coordinates, ring => ListOf(ring, IsPoint)) : ListOf(coordinates, IsPoint);
            return fine ? null : problem;
        }
        catch (JsonException)
        {
            return problem;
        }
    }

    private static string? TypeOf(JsonElement element) =>
        element.ValueKind == JsonValueKind.Object && element.TryGetProperty("type", out var type) && type.ValueKind == JsonValueKind.String
            ? type.GetString()
            : null;

    private static bool ListOf(JsonElement element, Func<JsonElement, bool> fine) =>
        element.ValueKind == JsonValueKind.Array && element.GetArrayLength() > 0 && element.EnumerateArray().All(fine);

    private static bool IsPoint(JsonElement point) =>
        point.ValueKind == JsonValueKind.Array && point.GetArrayLength() >= 2 && point.EnumerateArray().All(IsNumber);

    // 1e999 is a number in JSON, and infinity once it's read.
    private static bool IsNumber(JsonElement value) =>
        value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) && double.IsFinite(number);

    private static string? Dots(string? dots)
    {
        if (string.IsNullOrEmpty(dots)) return null;
        const string problem = "dots has to be a list, each with an x, a y and a hex colour";
        try
        {
            return CellCountSummary.EachDot(dots, IsDot) ? null : problem;
        }
        catch (JsonException)
        {
            return problem;
        }
    }

    private static bool IsDot(JsonElement dot) =>
        dot.ValueKind == JsonValueKind.Object
        && dot.TryGetProperty("x", out var x) && IsNumber(x)
        && dot.TryGetProperty("y", out var y) && IsNumber(y)
        && (!dot.TryGetProperty("colour", out var colour) || (colour.ValueKind == JsonValueKind.String && Colour(colour.GetString()) is null));
}
