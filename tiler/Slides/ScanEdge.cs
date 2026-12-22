using OpenSlideSharp;
using SkiaSharp;

namespace Tiler.Slides;

/// <summary>
/// A soft, rounded rim round the scanned area. The scanner works in blocks,
/// so against black the scan ends in steps. The rim is the slide's background
/// colour, faded to black just outside them, and only ever goes behind the
/// scanned pixels, so none of those are changed or hidden.
/// </summary>
public sealed class ScanEdge
{
    // The rim is worked out on a copy of the slide about this many pixels
    // along its longer side. A scanner block is about 6 of them on slide 003.
    private const int LongSide = 860;
    private const double Blur = 7;

    // How much of the blurred scan counts as nothing and as solid rim. Both are
    // well under a corner's quarter, so the steps end up inside the rim.
    private const double Outer = 0.03;
    private const double Inner = 0.10;

    // Fluorescence files say mid grey, which would be a grey frame round a dark scan.
    private const byte LightFrom = 200;

    private readonly SKImage _rim;
    private readonly SKColor _colour;
    private readonly long _width;
    private readonly long _height;

    private ScanEdge(SKImage rim, SKColor colour, long width, long height)
    {
        (_rim, _colour, _width, _height) = (rim, colour, width, height);
    }

    /// <summary>Whether a slide gets a rim: its file has to give a light background colour.</summary>
    public static bool Wanted(string? backgroundColour) =>
        SKColor.TryParse(backgroundColour, out var colour) && Math.Min(colour.Red, Math.Min(colour.Green, colour.Blue)) >= LightFrom;

    public static ScanEdge Read(OpenSlideImage slide, string? backgroundColour)
    {
        var size = slide.Dimensions;
        var width = (int)Math.Max(1, Math.Round((double)LongSide * size.Width / Math.Max(size.Width, size.Height)));
        return From(Thumbnail.ReadLevel(slide, width), width, backgroundColour, size.Width, size.Height);
    }

    /// <summary>The rim for a slide of slideWidth x slideHeight, from a small copy of all of it.</summary>
    public static ScanEdge From(Thumbnail.LevelPixels level, int width, string? backgroundColour, long slideWidth, long slideHeight)
    {
        var height = Thumbnail.HeightFor(slideWidth, slideHeight, width);
        using var levelImage = SKImage.FromPixelCopy(new SKImageInfo(level.Width, level.Height, SKColorType.Bgra8888, SKAlphaType.Premul), level.Bgra);
        using var small = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Premul));
        using (var canvas = new SKCanvas(small))
        {
            canvas.Clear(SKColors.Transparent);
            canvas.DrawImage(levelImage, SKRect.Create(width, height), new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.Linear));
        }

        var bgra = small.GetPixelSpan();
        var scanned = new float[width * height];
        for (var i = 0; i < scanned.Length; i++) scanned[i] = bgra[i * 4 + 3] / 255f;

        var blurred = BlurAlong(BlurAlong(scanned, width, height, 1, width), height, width, width, 1);
        var rim = new byte[blurred.Length];
        for (var i = 0; i < rim.Length; i++) rim[i] = (byte)Math.Round(255 * Math.Clamp((blurred[i] - Outer) / (Inner - Outer), 0, 1));
        var image = SKImage.FromPixelCopy(new SKImageInfo(width, height, SKColorType.Alpha8, SKAlphaType.Premul), rim);
        return new ScanEdge(image, SlideBackground.Parse(backgroundColour), slideWidth, slideHeight);
    }

    /// <summary>
    /// Draws the rim behind what's in a tile whose top left is x0, y0 on the
    /// slide, with downsample slide pixels to each of the tile's.
    /// </summary>
    public void DrawBehind(SKBitmap tile, long x0, long y0, double downsample)
    {
        // Most tiles are all scan, and drawing behind one costs about 7 ms for nothing.
        if (!HasGaps(tile)) return;

        using var canvas = new SKCanvas(tile);
        using var paint = new SKPaint { Color = _colour, BlendMode = SKBlendMode.DstOver };
        var slide = SKRect.Create((float)(-x0 / downsample), (float)(-y0 / downsample), (float)(_width / downsample), (float)(_height / downsample));
        // Cubic, or the rim shows the small copy's own pixels when zoomed in.
        canvas.DrawImage(_rim, slide, new SKSamplingOptions(SKCubicResampler.Mitchell), paint);
    }

    private static bool HasGaps(SKBitmap tile)
    {
        var bgra = tile.GetPixelSpan();
        for (var i = 3; i < bgra.Length; i += 4)
        {
            if (bgra[i] != 255) return true;
        }
        return false;
    }

    // One direction of a Gaussian blur. The slide's own edge repeats outwards,
    // so a scan that runs off the slide doesn't fade there.
    private static float[] BlurAlong(float[] from, int length, int lines, int step, int lineStep)
    {
        var reach = (int)Math.Ceiling(Blur * 3);
        var weights = Enumerable.Range(-reach, 2 * reach + 1).Select(d => (float)Math.Exp(-d * d / (2 * Blur * Blur))).ToArray();
        var total = weights.Sum();
        var to = new float[from.Length];
        for (var line = 0; line < lines; line++)
        {
            for (var i = 0; i < length; i++)
            {
                var sum = 0f;
                for (var d = -reach; d <= reach; d++) sum += weights[d + reach] * from[line * lineStep + Math.Clamp(i + d, 0, length - 1) * step];
                to[line * lineStep + i * step] = sum / total;
            }
        }
        return to;
    }
}
