using SkiaSharp;
using Tiler.Slides;

namespace Tiler.Tests;

public class SlideBackgroundTests
{
    [Theory]
    [InlineData("#808080", 128, 128, 128)]
    [InlineData(null, 255, 255, 255)]
    [InlineData("not a colour", 255, 255, 255)]
    public void Parse_falls_back_on_white(string? colour, byte red, byte green, byte blue) =>
        Assert.Equal(new SKColor(red, green, blue), SlideBackground.Parse(colour));
}
