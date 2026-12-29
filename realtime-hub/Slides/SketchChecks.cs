using System.Text.Json;
using System.Text.RegularExpressions;

namespace RealtimeHub.Slides;

// Why a viewport or sketch can't be passed on, or null if it can. Everyone
// else's viewer draws it straight away, and gets it again when they rejoin, so
// one nothing can draw would break the slide for the whole room.
public static partial class SketchChecks
{
    [GeneratedRegex("^#[0-9a-fA-F]{3,8}\\z")]
    private static partial Regex Hex();

    public static string? Problem(Viewport viewport)
    {
        if (!Finite(viewport.Center, 2)) return "viewport.center has to be two numbers";
        if (!double.IsFinite(viewport.Resolution) || viewport.Resolution <= 0) return "viewport.resolution has to be above 0";
        if (!double.IsFinite(viewport.Rotation)) return "viewport.rotation has to be a number";
        if (!Finite(viewport.Extent, 4) || viewport.Extent[0] > viewport.Extent[2] || viewport.Extent[1] > viewport.Extent[3])
            return "viewport.extent has to be four numbers, the smallest corner first";
        if (viewport.Z is < 0) return "viewport.z can't be negative";
        if (viewport.Camera is not { } camera) return null;
        // A field of view a camera could have, or it would draw nonsense in
        // everyone else's block.
        if (!Finite(camera.Position, 3)) return "viewport.camera.position has to be three numbers";
        if (!Finite(camera.Target, 3)) return "viewport.camera.target has to be three numbers";
        if (!double.IsFinite(camera.Fov) || camera.Fov <= 0 || camera.Fov >= 180) return "viewport.camera.fov has to be between 0 and 180";
        return null;
    }

    // The shapes in image-viewer's realtime.ts. A tool the hub doesn't know is
    // passed on as it is - a viewer that doesn't know it either ignores it.
    public static string? Problem(Sketch sketch)
    {
        var data = sketch.Data;
        var fine = sketch.Tool switch
        {
            "annotation" => IsColour(data, "colour") && IsNumber(data, "lineThickness") && IsShape(data, "geoJson", "Polygon", "LineString"),
            "ruler" => IsPoint(Get(data, "from")) && IsPoint(Get(data, "to")),
            "cellCount" => IsNumber(data, "dotSize") && IsNumber(data, "count") && AreDots(Get(data, "dots"))
                && (IsNothing(data, "roiGeoJson") || IsShape(data, "roiGeoJson", "Polygon"))
                && (IsNothing(data, "slice") || IsNumber(data, "slice")),
            "marker3d" => IsColour(data, "colour") && Get(data, "box") is { } box
                && new[] { "minX", "minY", "maxX", "maxY", "sliceFrom", "sliceTo" }.All(side => IsNumber(box, side)),
            _ => true,
        };
        return fine ? null : $"sketch.data isn't something {sketch.Tool} can draw";
    }

    private static bool Finite(double[]? numbers, int length) => numbers?.Length == length && numbers.All(double.IsFinite);

    private static JsonElement? Get(JsonElement from, string name) =>
        from.ValueKind == JsonValueKind.Object && from.TryGetProperty(name, out var value) ? value : null;

    private static bool IsNothing(JsonElement from, string name) => Get(from, name) is null or { ValueKind: JsonValueKind.Null };

    private static bool IsNumber(JsonElement from, string name) => Get(from, name) is { } value && IsNumber(value);

    // 1e999 is a number in JSON, and infinity once it's read.
    private static bool IsNumber(JsonElement value) =>
        value.ValueKind == JsonValueKind.Number && value.TryGetDouble(out var number) && double.IsFinite(number);

    private static bool IsColour(JsonElement from, string name) =>
        Get(from, name) is { ValueKind: JsonValueKind.String } colour && Hex().IsMatch(colour.GetString()!);

    private static bool IsPoint(JsonElement? point) =>
        point is { ValueKind: JsonValueKind.Array } p && p.GetArrayLength() >= 2 && p.EnumerateArray().All(IsNumber);

    private static bool AreDots(JsonElement? dots) =>
        dots is { ValueKind: JsonValueKind.Array } list
        && list.EnumerateArray().All(dot => IsNumber(dot, "x") && IsNumber(dot, "y") && IsColour(dot, "colour"));

    // GeoJSON as text, for a feature or just its geometry.
    private static bool IsShape(JsonElement from, string name, params string[] types)
    {
        if (Get(from, name) is not { ValueKind: JsonValueKind.String } text) return false;
        try
        {
            using var document = JsonDocument.Parse(text.GetString()!);
            var geometry = Get(document.RootElement, "geometry") ?? document.RootElement;
            if (Get(geometry, "type") is not { ValueKind: JsonValueKind.String } type || !types.Contains(type.GetString())) return false;
            if (Get(geometry, "coordinates") is not { ValueKind: JsonValueKind.Array } coordinates || coordinates.GetArrayLength() == 0) return false;
            return type.GetString() == "LineString"
                ? coordinates.EnumerateArray().All(p => IsPoint(p))
                : coordinates.EnumerateArray().All(ring => ring.ValueKind == JsonValueKind.Array && ring.GetArrayLength() > 0 && ring.EnumerateArray().All(p => IsPoint(p)));
        }
        catch (JsonException)
        {
            return false;
        }
    }
}
