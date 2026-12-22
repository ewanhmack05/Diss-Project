using SkiaSharp;
using Tiler.Slides;

namespace Tiler.Tests;

public class SlideBackgroundTests
{
    [Theory]
    [InlineData("#808080", 128, 128, 128)]
    [InlineData(null, 255, 255, 255)]
    [InlineData("not a colour", 255, 255, 255)]
    public void FillBehind_only_changes_what_wasnt_scanned(string? colour, byte red, byte green, byte blue)
    {
        using var bitmap = new SKBitmap(new SKImageInfo(3, 1, SKColorType.Bgra8888, SKAlphaType.Premul));
        // Scanned, half scanned and never scanned, as pre-multiplied B, G, R, A.
        byte[] bgra = [10, 20, 200, 255, 0, 0, 128, 128, 0, 0, 0, 0];
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, bitmap.GetPixels(), bgra.Length);

        SlideBackground.FillBehind(bitmap, colour);

        Assert.Equal(new SKColor(200, 20, 10), bitmap.GetPixel(0, 0));
        ThumbnailTests.AssertNear(bitmap.GetPixel(1, 0), (byte)(128 + red / 2), (byte)(green / 2), (byte)(blue / 2), tolerance: 1);
        Assert.Equal(255, bitmap.GetPixel(1, 0).Alpha);
        Assert.Equal(new SKColor(red, green, blue), bitmap.GetPixel(2, 0));
    }
}
