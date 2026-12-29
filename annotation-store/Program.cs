using System.Security.Claims;
using System.Text.Json;
using System.Text.Json.Serialization;
using AnnotationStore;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.CellCounts;
using AnnotationStore.Collections;
using AnnotationStore.Conflicts;
using AnnotationStore.History;
using AnnotationStore.ImageAdjustments;
using AnnotationStore.Paging;
using AnnotationStore.Preferences;
using AnnotationStore.SlideTags;
using AnnotationStore.ViewedAreas;
using DotNetEnv;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.ResponseCompression;
using Microsoft.EntityFrameworkCore;
using OpenTelemetry.Logs;
using OpenTelemetry.Metrics;
using OpenTelemetry.Resources;
using OpenTelemetry.Trace;
using Scalar.AspNetCore;

// Loads .env (if present - it's gitignored, so it won't exist on a fresh
// clone or in a hosted environment) into process environment variables,
// before CreateBuilder's own environment-variables config source reads
// them. Same ConnectionStrings__AnnotationStore key either way - locally
// it comes from .env, in a real hosting environment it'd be a real env var
// set by whatever's hosting this, no code change needed.
Env.Load();

var builder = WebApplication.CreateBuilder(args);

builder.Services.AddDbContext<AnnotationDbContext>(options =>
    options.UseNpgsql(builder.Configuration.GetConnectionString("AnnotationStore")));

// Any origin unless Cors:Origins lists some, so the viewer works from other
// devices on the network too. Deployed, it's the viewer's address (see infra/).
// Change-Set-Id is let through so the viewer can read which change set a write
// went in.
var origins = builder.Configuration.GetSection("Cors:Origins").Get<string[]>();
builder.Services.AddCors(options =>
{
    options.AddDefaultPolicy(policy =>
        (origins is null ? policy.AllowAnyOrigin() : policy.WithOrigins(origins)).AllowAnyMethod().AllowAnyHeader().WithExposedHeaders(ChangeSetEndpoints.Header, EditConflicts.TextAtHeader));
});

// A big collection's annotations are many megabytes of very repetitive JSON.
// gzip only, at its fastest - Brotli costs more time than it saves here.
builder.Services.AddResponseCompression(options => options.Providers.Add<GzipCompressionProvider>());

builder.Services.AddOpenApi();
builder.Services.AddBigUploadLimit();

// Sign-in via Keycloak on every endpoint - see Auth/KeycloakAuth.cs.
builder.AddKeycloakAuth();

// Guest tokens from realtime-hub, view only on a few reads - see Auth/GuestAuth.cs.
builder.AddGuestAuth();

// Roles go over the wire as "owner" rather than 2.
builder.Services.ConfigureHttpJsonOptions(options =>
    options.SerializerOptions.Converters.Add(new JsonStringEnumConverter(JsonNamingPolicy.CamelCase)));

// Traces, metrics and logs go to Grafana (see dashboard/README.md) over
// OTLP on localhost:4317 - sent in the background in batches, so it
// adds nothing to a request, and nothing breaks if the dashboard isn't
// running. Telemetry__Console=true prints them to the terminal as well (off by
// default, same as the tiler).
var consoleTelemetry = builder.Configuration.GetValue<bool>("Telemetry:Console");
builder.Services.AddOpenTelemetry()
    .ConfigureResource(resource => resource.AddService("annotation-store"))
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
        metrics.AddAspNetCoreInstrumentation().AddMeter("System.Runtime").AddMeter(EditConflicts.MeterName).AddMeter(Snapshots.MeterName).AddOtlpExporter((_, reader) =>
            reader.PeriodicExportingMetricReaderOptions.ExportIntervalMilliseconds = 5000);
        if (consoleTelemetry) metrics.AddConsoleExporter();
    })
    .WithLogging(logging => logging.AddOtlpExporter());

builder.Services.AddSingleton<NameCatchUp>();

// The tests take snapshots when they want them.
if (!builder.Environment.IsEnvironment("Testing")) builder.Services.AddHostedService<SnapshotService>();

var app = builder.Build();
app.UseResponseCompression();
app.UseCors();
// Rather than a bare 500 - nothing was saved, and going again is all there is to do.
app.Use(async (context, next) =>
{
    try
    {
        await next();
    }
    catch (Exception problem) when (EditConflicts.GaveUp(problem) && !context.Response.HasStarted)
    {
        app.Logger.LogWarning(problem, "Gave up on {Method} {Path}", context.Request.Method, context.Request.Path);
        await Results.Problem("Someone else was changing this at the same time, so nothing's been saved - try again", statusCode: StatusCodes.Status503ServiceUnavailable)
            .ExecuteAsync(context);
    }
});
app.UseAuthentication();
app.UseAuthorization();
app.UseRateLimiter();
app.UseNameCatchUp();

// The API reference stays open - it's only the data that needs signing in.
if (app.Environment.IsDevelopment())
{
    app.MapOpenApi().AllowAnonymous();
    app.MapScalarApiReference().AllowAnonymous();
}

// Dev convenience so a fresh checkout (or a pulled schema change) doesn't
// need a manual `dotnet ef database update` first - creates the database
// and applies any pending migrations on startup. Database:MigrateOnStartup
// does the same outside Development, for the container (see Dockerfile).
if (app.Environment.IsDevelopment() || app.Configuration.GetValue<bool>("Database:MigrateOnStartup"))
{
    using var scope = app.Services.CreateScope();
    scope.ServiceProvider.GetRequiredService<AnnotationDbContext>().Database.Migrate();
}

// One-off jobs, then exit rather than serve.
if (args.Contains("round-geojson"))
{
    using var scope = app.Services.CreateScope();
    var (annotations, regions) = await GeoJsonBackfill.RunAsync(scope.ServiceProvider.GetRequiredService<AnnotationDbContext>());
    Console.WriteLine($"Rounded {annotations} annotations and {regions} regions of interest");
    return;
}

app.MapCollectionEndpoints();
app.MapSlideSummaryEndpoints();
app.MapAnnotationGroupEndpoints();
app.MapCellCountGroupEndpoints();
app.MapSlideTagEndpoints();
app.MapChangeSetEndpoints();
app.MapSentVersions();
app.MapPreferenceEndpoints();
app.MapViewedAreaEndpoints();
app.MapUserPresetEndpoints();

// Annotation endpoints

// Newest first. Without skip/take/search/filters it's every annotation in
// the collection - what the map loads. The Saved list asks for a page at a
// time (see Paging/Paging.cs), with /total giving the count for the same
// search and filters, and /facets the people and colours to filter by.
// Anyone in the collection can read. Adding, changing and deleting need
// editor or owner - see Collections/CollectionAccess.cs. Every write goes
// in a change set, and what it did is kept in the history - see History/.
app.MapGet("/annotations", async (Guid collectionId, int? skip, int? take, string? search, [AsParameters] SavedFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
    SavedPaging.Invalid(skip, take)
    ?? await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(await db.Annotations
        .Where(a => a.CollectionId == collectionId)
        .Matching(search)
        .Filtered(filter)
        .NewestFirst()
        .Page(skip, take)
        .ToListAsync())).AllowGuests();

app.MapGet("/annotations/total", async (Guid collectionId, string? search, [AsParameters] SavedFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
    await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(await db.Annotations
        .Where(a => a.CollectionId == collectionId)
        .Matching(search)
        .Filtered(filter)
        .CountAsync())).AllowGuests();

app.MapGet("/annotations/facets", async (Guid collectionId, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    if (await db.RequireAsync(collectionId, user, CollectionRole.Viewer) is { } denied) return denied;
    var inCollection = db.Annotations.Where(a => a.CollectionId == collectionId);
    var authors = await inCollection
        .Where(a => a.CreatedById != "")
        .GroupBy(a => new { a.CreatedById, a.CreatedByName })
        .Select(g => new SavedAuthor(g.Key.CreatedById, g.Key.CreatedByName, g.Count()))
        .ToListAsync();
    var colours = await inCollection
        .GroupBy(a => a.Colour)
        .Select(g => new SavedColour(g.Key, g.Count()))
        .ToListAsync();
    return Results.Ok(new SavedFacets(SavedPaging.Authors(authors), SavedPaging.Colours(colours)));
}).AllowGuests();

app.MapPost("/annotations", async (Annotation annotation, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    if (await db.RequireAsync(annotation.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    if (SaveChecks.Problem(annotation) is { } bad) return Results.BadRequest(bad);
    if (await db.IdsTakenAsync(annotation.CollectionId, [annotation.Id]) is { } taken) return taken;
    if (await SavedAlreadyAsync() is { } already) return already;
    if (!await db.GroupIsInAsync(annotation.GroupId, annotation.CollectionId)) return Results.BadRequest("That group isn't in this collection");
    await using var transaction = await HistoryLog.BeginAsync(db, annotation.CollectionId);
    if ((await db.ChangeSetAsync(http, annotation.CollectionId, user, "add annotation")).Problem is { } problem) return problem;
    var collection = await db.Collections.FirstAsync(c => c.CollectionId == annotation.CollectionId);

    if (annotation.Id == Guid.Empty) annotation.Id = Guid.NewGuid();
    // Derived from the collection, not trusted from the client - keeps this
    // denormalized copy from ever drifting away from the real relationship.
    annotation.SlideId = collection.SlideId;
    annotation.Created = DateTimeOffset.UtcNow;
    annotation.CreatedById = user.UserId();
    annotation.CreatedByName = user.DisplayName();
    db.Annotations.Add(annotation);
    try
    {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException)
    {
        // The same one sent twice at the same moment.
        db.ChangeTracker.Clear();
        if (await SavedAlreadyAsync() is { } first) return first;
        throw;
    }
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Created($"/annotations/{annotation.Id}", annotation);

    // Sent again because the answer to the first never arrived, so it gets that
    // answer. Anything else with the id is a different annotation.
    async Task<IResult?> SavedAlreadyAsync()
    {
        if (await db.Annotations.AsNoTracking().FirstOrDefaultAsync(a => a.Id == annotation.Id) is not { } saved) return null;
        return saved.CollectionId == annotation.CollectionId && saved.CreatedById == user.UserId()
            && saved.Shape == annotation.Shape && saved.GeoJson == GeoJsonRounding.Round(annotation.GeoJson)
            ? Results.Ok(saved)
            : Results.Conflict("There's already an annotation with that id");
    }
});

// A colour from an old copy - changed by someone else since WasColour - is a
// 409 in a FirstComeWins session (see Conflicts/EditConflicts.cs). A colour
// the same as WasColour isn't being changed, so whatever's there now stays -
// a label edit from an old copy never puts back an old colour. Label and
// notes are merged live, so a stale one is a 409 in any session, for the
// viewer to work its own typing out again from what's there now.
app.MapPut("/annotations/{id:guid}", async (Guid id, AnnotationUpdate update, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var existing = await db.Annotations.FirstOrDefaultAsync(r => r.Id == id);
    if (existing is null) return Results.NotFound();
    if (await db.RequireAsync(existing.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;

    await using var transaction = await HistoryLog.BeginAsync(db, existing.CollectionId);
    await EditConflicts.LockAnnotationsAsync(db, [id]);
    await db.Entry(existing).ReloadAsync();
    if (db.Entry(existing).State == EntityState.Detached) return Results.NotFound();
    EditConflicts.StampText(http);
    if (EditConflicts.StaleText(update.WasLabel, existing.Label, update.Label) || EditConflicts.StaleText(update.WasNotes, existing.Notes, update.Notes))
        return await EditConflicts.StaleTextAsync(db, HistoryLog.Annotation, id, existing.Label, existing.Notes);
    if ((SaveChecks.Edit(update.Label, update.Notes, existing.Label, existing.Notes) ?? SaveChecks.Colour(update.Colour)) is { } bad) return Results.BadRequest(bad);
    var changingColour = update.WasColour is not null && update.Colour != update.WasColour;
    if (EditConflicts.InWay(changingColour, update.WasColour, existing.Colour, update.Colour))
    {
        var policy = await EditConflicts.PolicyAsync(db, existing.CollectionId);
        EditConflicts.Count(policy, HistoryLog.Annotation);
        if (policy == EditPolicy.FirstComeWins)
            return await EditConflicts.ConflictAsync(db, HistoryLog.Annotation, id, existing, EditConflicts.AnnotationColour);
        http.Response.Headers[EditConflicts.OverwroteHeader] = "1";
    }
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "change annotation")).Problem is { } problem) return problem;
    existing.Label = EditConflicts.TextToStore(update.WasLabel, existing.Label, update.Label);
    existing.Notes = EditConflicts.TextToStore(update.WasNotes, existing.Notes, update.Notes);
    if (update.WasColour is null || changingColour) existing.Colour = update.Colour;
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Ok(existing);
});

// Moving an annotation to other slices of a volume, or onto every slice - a
// 3D marker made deeper, or a 2D shape put on all of them. Its own endpoint,
// as PUT /annotations/{id} saves label, notes and colour as they're typed.
app.MapPut("/annotations/{id:guid}/slices", async (Guid id, SliceRangeUpdate update, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var existing = await db.Annotations.FirstOrDefaultAsync(r => r.Id == id);
    if (existing is null) return Results.NotFound();
    if (await db.RequireAsync(existing.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    var wanted = new Annotation { SliceFrom = update.SliceFrom, SliceTo = update.SliceTo };
    if (Annotation.SliceRangeProblem(wanted) is { } badRange) return Results.BadRequest(badRange);

    await using var transaction = await HistoryLog.BeginAsync(db, existing.CollectionId);
    await EditConflicts.LockAnnotationsAsync(db, [id]);
    await db.Entry(existing).ReloadAsync();
    if (db.Entry(existing).State == EntityState.Detached) return Results.NotFound();
    var now = new SliceRange(existing.SliceFrom, existing.SliceTo);
    if (EditConflicts.InWay(update.Was is not null, update.Was, now, new SliceRange(update.SliceFrom, update.SliceTo)))
    {
        var policy = await EditConflicts.PolicyAsync(db, existing.CollectionId);
        EditConflicts.Count(policy, HistoryLog.Annotation);
        if (policy == EditPolicy.FirstComeWins)
            return await EditConflicts.ConflictAsync(db, HistoryLog.Annotation, id, existing, EditConflicts.AnnotationSlices);
        http.Response.Headers[EditConflicts.OverwroteHeader] = "1";
    }
    if (now == new SliceRange(update.SliceFrom, update.SliceTo)) return Results.Ok(existing);
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "change annotation slices")).Problem is { } problem) return problem;
    existing.SliceFrom = update.SliceFrom;
    existing.SliceTo = update.SliceTo;
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Ok(existing);
});

app.MapDelete("/annotations/{id:guid}", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var existing = await db.Annotations.FirstOrDefaultAsync(r => r.Id == id);
    if (existing is null) return Results.NotFound();
    if (await db.RequireAsync(existing.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    await using var transaction = await HistoryLog.BeginAsync(db, existing.CollectionId);
    await EditConflicts.LockAnnotationsAsync(db, [id]);
    await db.Entry(existing).ReloadAsync();
    if (db.Entry(existing).State == EntityState.Detached) return Results.NotFound();
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "delete annotation")).Problem is { } problem) return problem;
    db.Annotations.Remove(existing);
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.NoContent();
});

// Cell count endpoints

// Newest first, paged, searched and filtered the same way as annotations. Without
// the dots - each list item has their colour and placed-by counts instead
// (CellCounts/CellCountSummary.cs), and GET /cellcounts/{id} has the dots
// for the one the viewer actually draws.
app.MapGet("/cellcounts", async (Guid collectionId, int? skip, int? take, string? search, [AsParameters] SavedFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    if (SavedPaging.Invalid(skip, take) is { } invalid) return invalid;
    if (await db.RequireAsync(collectionId, user, CollectionRole.Viewer) is { } denied) return denied;

    return Results.Ok(await db.CellCounts
        .Where(c => c.CollectionId == collectionId)
        .Matching(search)
        .Filtered(filter)
        .NewestFirst()
        .Page(skip, take)
        .ListItemsAsync(db));
}).AllowGuests();

app.MapGet("/cellcounts/total", async (Guid collectionId, string? search, [AsParameters] SavedFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
    await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(await db.CellCounts
        .Where(c => c.CollectionId == collectionId)
        .Matching(search)
        .Filtered(filter)
        .CountAsync())).AllowGuests();

// How many are in each group, with the same search and filters - the viewer
// lists every group with a match, then pages through the ones that are opened.
app.MapGet("/cellcounts/groups", async (Guid collectionId, string? search, [AsParameters] SavedFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
    await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(await db.CellCounts
        .Where(c => c.CollectionId == collectionId)
        .Matching(search)
        .Filtered(filter)
        .GroupBy(c => c.GroupId)
        .Select(g => new SavedGroupCount(g.Key, g.Count()))
        .ToListAsync())).AllowGuests();

app.MapGet("/cellcounts/facets", async (Guid collectionId, ClaimsPrincipal user, AnnotationDbContext db) =>
    await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(new SavedFacets(
        SavedPaging.Authors(await db.CellCounts
            .Where(c => c.CollectionId == collectionId && c.CreatedById != "")
            .GroupBy(c => new { c.CreatedById, c.CreatedByName })
            .Select(g => new SavedAuthor(g.Key.CreatedById, g.Key.CreatedByName, g.Count()))
            .ToListAsync()),
        []))).AllowGuests();

// One count on its own - for when the viewer needs a count that isn't on
// the page it has loaded, e.g. the one a session's host is editing.
app.MapGet("/cellcounts/{id:guid}", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var cellCount = await db.CellCounts.Include(c => c.RegionOfInterest).FirstOrDefaultAsync(c => c.Id == id);
    if (cellCount is null) return Results.NotFound();
    return await db.RequireAsync(cellCount.CollectionId, user, CollectionRole.Viewer) ?? Results.Ok(cellCount);
}).AllowGuests();

// Every dot goes in the one request, at about 60 bytes a dot, so the 30 MB
// default only took counts up to ~495k. This takes a million with room spare.
app.MapPost("/cellcounts", [RequestSizeLimit(CellCountLimits.MaxRequestBytes)] async (HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var (cellCount, unread) = await BigUploads.ReadBodyAsync<CellCount>(http);
    if (cellCount is null) return unread!;
    if (await db.RequireAsync(cellCount.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    if (SaveChecks.Problem(cellCount) is { } bad) return Results.BadRequest(bad);
    if (await db.IdsTakenAsync(cellCount.CollectionId, [cellCount.Id, cellCount.RegionOfInterest?.Id ?? Guid.Empty]) is { } taken) return taken;
    if (await SavedAlreadyAsync() is { } already) return already;
    await using var transaction = await HistoryLog.BeginAsync(db, cellCount.CollectionId);
    if ((await db.ChangeSetAsync(http, cellCount.CollectionId, user, "add cell count")).Problem is { } problem) return problem;
    var collection = await db.Collections.FirstAsync(c => c.CollectionId == cellCount.CollectionId);

    if (cellCount.Id == Guid.Empty) cellCount.Id = Guid.NewGuid();
    cellCount.SlideId = collection.SlideId;
    cellCount.Created = DateTimeOffset.UtcNow;
    cellCount.GroupId = null;
    CellCountSummary.Stamp(cellCount);
    cellCount.CreatedById = user.UserId();
    cellCount.CreatedByName = user.DisplayName();
    if (cellCount.RegionOfInterest is not null)
    {
        if (cellCount.RegionOfInterest.Id == Guid.Empty) cellCount.RegionOfInterest.Id = Guid.NewGuid();
        cellCount.RegionOfInterest.CellCountId = cellCount.Id;
        cellCount.RegionOfInterest.Created = cellCount.Created;
    }
    db.CellCounts.Add(cellCount);
    try
    {
        await db.SaveChangesAsync();
    }
    catch (DbUpdateException)
    {
        db.ChangeTracker.Clear();
        if (await SavedAlreadyAsync() is { } first) return first;
        throw;
    }
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Created($"/cellcounts/{cellCount.Id}", cellCount);

    // The same as for an annotation, above.
    async Task<IResult?> SavedAlreadyAsync()
    {
        if (await db.CellCounts.AsNoTracking().Include(c => c.RegionOfInterest).FirstOrDefaultAsync(c => c.Id == cellCount.Id) is { } saved)
            return saved.CollectionId == cellCount.CollectionId && saved.CreatedById == user.UserId() && saved.Dots == cellCount.Dots
                ? Results.Ok(saved)
                : Results.Conflict("There's already a cell count with that id");
        return cellCount.RegionOfInterest is { } region && await db.RegionsOfInterest.AnyAsync(r => r.Id == region.Id)
            ? Results.Conflict("There's already a region of interest with that id")
            : null;
    }
});

// Label and notes are checked the way an annotation's are.
app.MapPut("/cellcounts/{id:guid}", async (Guid id, CellCountUpdate update, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var collectionId = await db.CellCounts.Where(c => c.Id == id).Select(c => (Guid?)c.CollectionId).FirstOrDefaultAsync();
    if (collectionId is null) return Results.NotFound();
    if (await db.RequireAsync(collectionId.Value, user, CollectionRole.Editor) is { } denied) return denied;

    await using var transaction = await HistoryLog.BeginAsync(db, collectionId.Value);
    await EditConflicts.LockCellCountAsync(db, id);
    var existing = await db.CellCounts.FirstOrDefaultAsync(r => r.Id == id);
    if (existing is null) return Results.NotFound();
    EditConflicts.StampText(http);
    if (EditConflicts.StaleText(update.WasLabel, existing.Label, update.Label) || EditConflicts.StaleText(update.WasNotes, existing.Notes, update.Notes))
        return await EditConflicts.StaleTextAsync(db, HistoryLog.CellCount, id, existing.Label, existing.Notes);
    if (SaveChecks.Edit(update.Label, update.Notes, existing.Label, existing.Notes) is { } bad) return Results.BadRequest(bad);
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "change cell count")).Problem is { } problem) return problem;
    existing.Label = EditConflicts.TextToStore(update.WasLabel, existing.Label, update.Label);
    existing.Notes = EditConflicts.TextToStore(update.WasNotes, existing.Notes, update.Notes);
    existing.WithAnnotation = update.WithAnnotation;
    existing.WithRoi = update.WithRoi;
    existing.Count = update.Count;
    existing.DotSize = update.DotSize;
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Ok(existing);
});

// Its region of interest goes with it, and comes back with it.
app.MapDelete("/cellcounts/{id:guid}", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var collectionId = await db.CellCounts.Where(c => c.Id == id).Select(c => (Guid?)c.CollectionId).FirstOrDefaultAsync();
    if (collectionId is null) return Results.NotFound();
    if (await db.RequireAsync(collectionId.Value, user, CollectionRole.Editor) is { } denied) return denied;

    await using var transaction = await HistoryLog.BeginAsync(db, collectionId.Value);
    await EditConflicts.LockCellCountAsync(db, id);
    var existing = await db.CellCounts.Include(c => c.RegionOfInterest).FirstOrDefaultAsync(r => r.Id == id);
    if (existing is null) return Results.NotFound();
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "delete cell count")).Problem is { } problem) return problem;
    db.CellCounts.Remove(existing);
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.NoContent();
});

// Image adjustment endpoints

// Presets shared with a session. Your own are /userpresets.
app.MapGet("/imageadjustments", async (Guid collectionId, ClaimsPrincipal user, AnnotationDbContext db) =>
    await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
    ?? Results.Ok(await db.ImageAdjustments.Where(a => a.CollectionId == collectionId).OrderBy(a => a.AdjustmentName).ToListAsync())).AllowGuests();

app.MapPost("/imageadjustments", async (AnnotationStore.ImageAdjustments.ImageAdjustments adjustment, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    if (await db.RequireAsync(adjustment.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    var collection = await db.Collections.FirstAsync(c => c.CollectionId == adjustment.CollectionId);
    // Nothing would show one in a personal collection.
    if (collection.Kind != CollectionKind.Session) return Results.BadRequest("Only a session has shared presets - your own go to POST /userpresets");
    if (UserPresetEndpoints.Problem(adjustment.AdjustmentName, adjustment.Adjustments) is { } bad) return Results.BadRequest(bad);
    if (await db.IdsTakenAsync(adjustment.CollectionId, [adjustment.ImageAdjustmentId]) is { } taken) return taken;
    if (await db.ImageAdjustments.AnyAsync(a => a.ImageAdjustmentId == adjustment.ImageAdjustmentId)) return Results.Conflict("There's already a preset with that id");
    if ((await db.ChangeSetAsync(http, adjustment.CollectionId, user, "add image adjustment")).Problem is { } problem) return problem;
    adjustment.UserId = user.UserId();

    if (adjustment.ImageAdjustmentId == Guid.Empty) adjustment.ImageAdjustmentId = Guid.NewGuid();
    adjustment.SlideId = collection.SlideId;
    adjustment.Created = DateTimeOffset.UtcNow;
    db.ImageAdjustments.Add(adjustment);
    await db.SaveChangesAsync();
    return Results.Created($"/imageadjustments/{adjustment.ImageAdjustmentId}", adjustment);
});

app.MapPut("/imageadjustments/{id:guid}", async (Guid id, AnnotationStore.ImageAdjustments.ImageAdjustments update, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var existing = await db.ImageAdjustments.FirstOrDefaultAsync(r => r.ImageAdjustmentId == id);
    if (existing is null) return Results.NotFound();
    if (await db.RequireAsync(existing.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    if (UserPresetEndpoints.Problem(update.AdjustmentName, update.Adjustments) is { } bad) return Results.BadRequest(bad);
    await using var transaction = await HistoryLog.BeginAsync(db, existing.CollectionId, alone: true);
    await db.Entry(existing).ReloadAsync();
    if (db.Entry(existing).State == EntityState.Detached) return Results.NotFound();
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "change image adjustment")).Problem is { } problem) return problem;
    existing.AdjustmentName = update.AdjustmentName;
    existing.Adjustments = update.Adjustments;
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.Ok(existing);
});

app.MapDelete("/imageadjustments/{id:guid}", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
{
    var existing = await db.ImageAdjustments.FirstOrDefaultAsync(r => r.ImageAdjustmentId == id);
    if (existing is null) return Results.NotFound();
    if (await db.RequireAsync(existing.CollectionId, user, CollectionRole.Editor) is { } denied) return denied;
    await using var transaction = await HistoryLog.BeginAsync(db, existing.CollectionId, alone: true);
    await db.Entry(existing).ReloadAsync();
    if (db.Entry(existing).State == EntityState.Detached) return Results.NotFound();
    if ((await db.ChangeSetAsync(http, existing.CollectionId, user, "delete image adjustment")).Problem is { } problem) return problem;
    db.ImageAdjustments.Remove(existing);
    await db.SaveChangesAsync();
    if (transaction is not null) await transaction.CommitAsync();
    return Results.NoContent();
});

app.Run();

// Lets the test project point WebApplicationFactory<Program> at this app.
public partial class Program;
