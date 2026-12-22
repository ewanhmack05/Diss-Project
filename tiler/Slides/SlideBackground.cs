using SkiaSharp;

namespace Tiler.Slides;

/// <summary>
/// The colour behind a slide's scanned area - all of the gap on a thumbnail,
/// and just a rim round the scan on a smooth tile (see ScanEdge).
/// </summary>
public static class SlideBackground
{
    /// <summary>The slide's own background colour, or white if it has none.</summary>
    public static SKColor Parse(string? colour) =>
        colour is not null && SKColor.TryParse(colour, out var parsed) ? parsed : SKColors.White;
}
