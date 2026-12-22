using OpenTelemetry.Logs;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Scalar.AspNetCore;
using SkiaSharp;
using Tiler.Slides;

// Before anything opens a slide - see the class for why.
OpenSlideNative.Register();

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddSingleton<SlideCatalog>();
builder.Services.AddHostedService<SlideInfoWarmup>();
// Any origin unless Cors:Origins lists some, so the viewer works from other
// devices on the network too. Deployed, it's the viewer's address (see infra/).
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        (origins is null ? policy.AllowAnyOrigin() : policy.WithOrigins(origins)).AllowAnyMethod().AllowAnyHeader());
});

builder.Services.AddOpenApi();

// Traces, metrics and logs go to Grafana (see dashboard/README.md) over
// OTLP on localhost:4317 - sent in the background in batches, so it
// adds nothing to a request, and nothing breaks if the dashboard isn't
// running. Telemetry__Console=true prints them to the terminal as well - off by
// default, since ~40 lines per tile request slows each pan by 30-60 ms.
var consoleTelemetry = builder.Configuration.GetValue<bool>("Telemetry:Console");
builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("tiler"))
    .WithTracing(tracing =>
    {
        tracing.AddAspNetCoreInstrumentation().AddOtlpExporter();
        if (consoleTelemetry) tracing.AddConsoleExporter();
    })
    .WithMetrics(metrics =>
    {
        // Every 5s rather than the default 60s, so the dashboard's charts
        // keep up while you're watching them.
        // System.Runtime is .NET's built-in meter - CPU, memory, GC and
        // thread pool, for the dashboard's machine row.
        metrics.AddAspNetCoreInstrumentation().AddMeter("System.Runtime").AddOtlpExporter((_, reader) =>
            reader.PeriodicExportingMetricReaderOptions.ExportIntervalMilliseconds = 5000);
        if (consoleTelemetry) metrics.AddConsoleExporter();
    })
    .WithLogging(logging => logging.AddOtlpExporter());

var app = builder.Build();
app.UseCors();

if (app.Environment.IsDevelopment())
{
    app.MapOpenApi();
    app.MapScalarApiReference();
}

app.MapGet("/slides", (SlideCatalog catalog) =>
{
    var slides = catalog.SlideIds
        .Select(catalog.GetInfo)
        .Where(info => info is not null);
    return Results.Ok(slides);
});

app.MapGet("/slides/{id}", (string id, SlideCatalog catalog) =>
{
    var info = catalog.GetInfo(id);
    return info is null ? Results.NotFound() : Results.Ok(info);
});

// The default slice - for a flat slide, its only one - so a viewer that
// doesn't know about slices still works. smooth rounds off the scan's blocky
// edge - see ScanEdge.
app.MapGet("/slides/{id}/TileGroup{group:int}/{z:int}-{x:int}-{y:int}.jpg", (string id, int z, int x, int y, bool? smooth, SlideCatalog catalog, HttpContext http) =>
    Tile(catalog, http, id, null, z, x, y, smooth == true));

// One slice of a volume. Every slice is on the same grid, so the same z-x-y
// is the same place on each.
app.MapGet("/slides/{id}/slice/{slice:int}/TileGroup{group:int}/{z:int}-{x:int}-{y:int}.jpg", (string id, int slice, int z, int x, int y, bool? smooth, SlideCatalog catalog, HttpContext http) =>
    Tile(catalog, http, id, slice, z, x, y, smooth == true));

static IResult Tile(SlideCatalog catalog, HttpContext http, string id, int? slice, int z, int x, int y, bool smooth)
{
    var pool = catalog.GetPool(id, slice);
    var info = catalog.GetInfo(id);
    if (pool is null || info is null) return Results.NotFound();

    // Borrows one of the slide's handles for just the native calls, so a pan's
    // burst of requests reads in parallel on separate handles.
    var read = pool.Use(slide =>
    {
        var resolved = ZoomifyTiling.Resolve(slide, info.Width, info.Height, z, x, y);
        if (resolved is null) return null;

        // OpenSlide returns pre-multiplied BGRA; Skia's Bgra8888/Premul matches that layout exactly.
        var region = slide.ReadRegion(resolved.SlideLevel, resolved.X0, resolved.Y0, resolved.ReadWidth, resolved.ReadHeight);
        return new { Request = resolved, Raw = region };
    });
    if (read is null) return Results.NotFound();
    var (request, raw) = (read.Request, read.Raw);

    var sourceInfo = new SKImageInfo((int)request.ReadWidth, (int)request.ReadHeight, SKColorType.Bgra8888, SKAlphaType.Premul);
    using var sourceBitmap = new SKBitmap(sourceInfo);
    System.Runtime.InteropServices.Marshal.Copy(raw, 0, sourceBitmap.GetPixels(), raw.Length);

    var needsResize = sourceBitmap.Width != request.TargetWidth || sourceBitmap.Height != request.TargetHeight;
    using var resizedBitmap = needsResize
        ? sourceBitmap.Resize(
            new SKImageInfo(request.TargetWidth, request.TargetHeight, SKColorType.Bgra8888, SKAlphaType.Premul),
            new SKSamplingOptions(SKFilterMode.Linear, SKMipmapMode.None))
        : null;
    var tileBitmap = resizedBitmap ?? sourceBitmap;
    // Whatever's still transparent after this comes out black, JPEG has no transparency.
    if (smooth) catalog.GetScanEdge(id)?.DrawBehind(tileBitmap, request.X0, request.Y0, Math.Pow(2, info.Levels - 1 - z));

    using var image = SKImage.FromBitmap(tileBitmap);
    using var data = image.Encode(SKEncodedImageFormat.Jpeg, 85);
    // Same as the thumbnail - a slide's pixels never change.
    http.Response.Headers.CacheControl = "public, max-age=86400";
    return Results.Bytes(data.ToArray(), "image/jpeg");
}

// A picture of the whole slide for the viewer's gallery, or with square=true
// the square in its middle. width is clamped rather than refused, so a card
// can ask for whatever its layout works out.
// slice picks one slice of a volume - the default slice if it's left out.
// The viewer's 3D view builds its block from one of these per slice.
app.MapGet("/slides/{id}/thumbnail.jpg", (string id, int? width, bool? square, int? slice, SlideCatalog catalog, HttpContext http) =>
{
    var pool = catalog.GetPool(id, slice);
    var info = catalog.GetInfo(id);
    if (pool is null || info is null) return Results.NotFound();

    var thumbnailWidth = Thumbnail.ClampWidth(width);
    var isSquare = square == true;
    var thumbnailHeight = isSquare ? thumbnailWidth : Thumbnail.HeightFor(info.Width, info.Height, thumbnailWidth);
    var centre = Thumbnail.CentreSquare(info.Width, info.Height);

    // The handle goes back before the resize and encode, which don't need it.
    var level = pool.Use(slide => isSquare
        ? Thumbnail.ReadSquare(slide, centre, thumbnailWidth)
        : Thumbnail.ReadLevel(slide, thumbnailWidth));
    var jpeg = Thumbnail.Encode(level, thumbnailWidth, thumbnailHeight, info.BackgroundColour);

    // A slide's pixels never change, so the browser can keep it for a day.
    http.Response.Headers.CacheControl = "public, max-age=86400";
    return Results.Bytes(jpeg, "image/jpeg");
});

app.Run();

// Lets the test project point WebApplicationFactory<Program> at this app.
public partial class Program;
