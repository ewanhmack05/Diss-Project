using SkiaSharp;

namespace Tiler.Slides;

/// <summary>
/// The colour behind a slide's scanned area. OpenSlide leaves the parts the
/// scanner skipped transparent, which JPEG would turn black.
/// </summary>
public static class SlideBackground
{
    /// <summary>The slide's own background colour, or white if it has none.</summary>
    public static SKColor Parse(string? colour) =>
        colour is not null && SKColor.TryParse(colour, out var parsed) ? parsed : SKColors.White;

    /// <summary>
    /// Fills in behind the pixels already in the bitmap. Opaque ones aren't
    /// changed and part transparent ones blend with the colour.
    /// </summary>
    public static void FillBehind(SKBitmap bitmap, string? colour)
    {
        using var canvas = new SKCanvas(bitmap);
        canvas.DrawColor(Parse(colour), SKBlendMode.DstOver);
    }
}
