using SkiaSharp;
using Tiler.Slides;

namespace Tiler.Tests;

public class ScanEdgeTests
{
    // A 200 x 200 slide scanned in 10 px blocks: a staircase down to the right.
    private const int Size = 200;
    private const int Block = 10;

    private static bool Scanned(int x, int y) => y / Block > x / Block + 4;

    private static byte[] Staircase()
    {
        var bgra = new byte[Size * Size * 4];
        for (var y = 0; y < Size; y++)
        {
            for (var x = 0; x < Size; x++)
            {
                if (Scanned(x, y)) new byte[] { 10, 20, 200, 255 }.CopyTo(bgra, (y * Size + x) * 4);
            }
        }
        return bgra;
    }

    private static SKBitmap Bitmap(byte[] bgra, int width, int height)
    {
        var bitmap = new SKBitmap(new SKImageInfo(width, height, SKColorType.Bgra8888, SKAlphaType.Premul));
        System.Runtime.InteropServices.Marshal.Copy(bgra, 0, bitmap.GetPixels(), bgra.Length);
        return bitmap;
    }

    private static ScanEdge Edge() => ScanEdge.From(new Thumbnail.LevelPixels(Staircase(), Size, Size), Size, "#ffffff", Size, Size);

    [Theory]
    [InlineData("#ffffff", true)]
    [InlineData("#f8f4f0", true)]
    [InlineData("#808080", false)]
    [InlineData("#ffff00", false)]
    [InlineData(null, false)]
    [InlineData("not a colour", false)]
    public void Only_a_light_background_gets_a_rim(string? colour, bool wanted) => Assert.Equal(wanted, ScanEdge.Wanted(colour));

    [Fact]
    public void The_scan_is_unchanged_with_a_rim_round_it_and_nothing_further_out()
    {
        using var tile = Bitmap(Staircase(), Size, Size);

        Edge().DrawBehind(tile, 0, 0, 1);

        for (var y = 0; y < Size; y++)
        {
            for (var x = 0; x < Size; x++)
            {
                if (Scanned(x, y)) Assert.Equal(new SKColor(200, 20, 10), tile.GetPixel(x, y));
            }
        }
        // Just inside a step's corner, then well away from the scan.
        Assert.Equal(SKColors.White, tile.GetPixel(100, 148));
        Assert.Equal(0, tile.GetPixel(Size - 1, 0).Alpha);
    }

    // Following the steps down, the scan's top edge jumps a whole block at a
    // time. The rim's shouldn't move more than a couple of pixels.
    [Fact]
    public void The_rim_is_smooth_where_the_scan_has_steps()
    {
        using var tile = Bitmap(Staircase(), Size, Size);
        Edge().DrawBehind(tile, 0, 0, 1);

        var tops = Enumerable.Range(30, 100).Select(x => Enumerable.Range(0, Size).First(y => tile.GetPixel(x, y).Alpha > 127)).ToList();

        Assert.All(tops.Zip(tops.Skip(1)), pair => Assert.InRange(pair.Second - pair.First, 0, 2));
    }

    [Fact]
    public void Neighbouring_tiles_line_up()
    {
        var edge = Edge();
        using var whole = Bitmap(new byte[Size * Size * 4], Size, Size);
        using var right = Bitmap(new byte[Size / 2 * Size * 4], Size / 2, Size);

        edge.DrawBehind(whole, 0, 0, 1);
        edge.DrawBehind(right, Size / 2, 0, 1);

        for (var y = 0; y < Size; y++) Assert.InRange(whole.GetPixel(Size / 2, y).Alpha - right.GetPixel(0, y).Alpha, -1, 1);
    }

    [Fact]
    public void A_scan_that_runs_off_the_slide_doesnt_fade_at_its_edge()
    {
        using var tile = Bitmap(new byte[Size * Size * 4], Size, Size);

        Edge().DrawBehind(tile, 0, 0, 1);

        Assert.Equal(255, tile.GetPixel(0, Size - 1).Alpha);
        Assert.Equal(255, tile.GetPixel(0, 100).Alpha);
    }
}
