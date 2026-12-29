using System.Security.Claims;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.Collections;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.ViewedAreas;

// Which parts of a slide a person has viewed, for the shroud on the viewer's
// overview - see docs/viewed-areas.md. The slide is a grid of cells, row by row
// from the top. Not in any collection and has no history: it only ever grows,
// and it changes every few seconds while someone's looking round.
public class ViewedArea
{
    public string UserId { get; set; } = "";
    public string SlideId { get; set; } = "";
    // Which slice of a z-stack, from 0. A flat slide only has 0.
    public int Slice { get; set; }
    // What the viewer counted as viewed, "x8 for 250ms, 1024 cells" say. Part of the key, as
    // records made under different rules can't be added together or compared.
    public string Rule { get; set; } = "";
    public int Columns { get; set; }
    public int Rows { get; set; }
    // A bit per cell, 1 once it's been viewed. Lowest bit of each byte first.
    public byte[] Cells { get; set; } = [];
    public DateTimeOffset Started { get; set; }
    public DateTimeOffset Updated { get; set; }
}

// Runs is start, length, start, length... of the cells newly viewed, in order.
public record ViewedAreaAdd(string SlideId, string Rule, int Columns, int Rows, int[] Runs, int Slice = 0);

// Started and Updated are null when there's nothing saved.
public record ViewedAreaView(string SlideId, string Rule, int Columns, int Rows, IReadOnlyList<int> Runs, DateTimeOffset? Started, DateTimeOffset? Updated, int Slice = 0);

public record MemberViewedArea(string UserId, int Columns, int Rows, IReadOnlyList<int> Runs, DateTimeOffset Started, DateTimeOffset Updated, int Slice = 0);

public static class ViewedAreaEndpoints
{
    public const int MaxSlideIdLength = 200;
    public const int MaxRuleLength = 64;
    // Cells along a side. The viewer uses 1024 on the longer one.
    public const int MaxSide = 4096;
    // Far more slices than any z-stack has.
    public const int MaxSlice = 9999;
    public const int MaxBodyBytes = 4 * 1024 * 1024;
    // A row for each slice of each slide, under each rule. The biggest block here has 260 slices.
    public const int MaxRowsEach = 5000;

    // Two tabs saving at once is normal, more than a few isn't.
    private const int Attempts = 10;

    public static void MapViewedAreaEndpoints(this WebApplication app)
    {
        // What everyone in a session has viewed on its slide, before they joined
        // it too, a row for each slice. The host's only, and only if it was started that way. Anyone
        // who's viewed nothing isn't in it, nor is anyone who's left.
        app.MapGet("/collections/{id:guid}/viewedareas", async (Guid id, string rule, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Viewer) is { } hidden) return hidden;
            if (await db.RoleAsync(id, user) != CollectionRole.Owner) return Results.Forbid();
            var session = await db.Collections.AsNoTracking().Where(c => c.CollectionId == id)
                .Select(c => new { c.SlideId, c.HostSeesViewed, People = c.Members.Select(m => m.UserId).ToList() })
                .FirstAsync();
            if (!session.HostSeesViewed) return Results.Forbid();
            var viewed = await db.ViewedAreas.AsNoTracking()
                .Where(v => v.SlideId == session.SlideId && v.Rule == rule && session.People.Contains(v.UserId))
                .OrderBy(v => v.UserId).ThenBy(v => v.Slice)
                .ToListAsync();
            return Results.Ok(viewed.Select(v => new MemberViewedArea(v.UserId, v.Columns, v.Rows, RunsOf(v.Cells, v.Columns * v.Rows), v.Started, v.Updated, v.Slice)));
        });

        // Yours only. Keycloak only too - a guest has no account to keep it on.
        app.MapGet("/viewedareas", async (string slideId, string rule, ClaimsPrincipal user, AnnotationDbContext db, int slice = 0) =>
        {
            var me = user.UserId();
            var saved = await db.ViewedAreas.AsNoTracking().FirstOrDefaultAsync(v => v.UserId == me && v.SlideId == slideId && v.Slice == slice && v.Rule == rule);
            return Results.Ok(saved is null
                ? new ViewedAreaView(slideId, rule, 0, 0, [], null, null, slice)
                : new ViewedAreaView(slideId, rule, saved.Columns, saved.Rows, RunsOf(saved.Cells, saved.Columns * saved.Rows), saved.Started, saved.Updated, slice));
        });

        // Adds to what's there and never takes anything away, so an old tab
        // can't undo a newer one and sending the same thing twice is fine.
        app.MapPost("/viewedareas", [RequestSizeLimit(MaxBodyBytes)] async (ViewedAreaAdd add, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (Problem(add) is { } problem) return Results.BadRequest(problem);
            var me = user.UserId();
            for (var attempt = 1; ; attempt++)
            {
                var saved = await db.ViewedAreas.FirstOrDefaultAsync(v => v.UserId == me && v.SlideId == add.SlideId && v.Slice == add.Slice && v.Rule == add.Rule);
                var now = DateTimeOffset.UtcNow;
                if (saved is null)
                {
                    if (await db.ViewedAreas.CountAsync(v => v.UserId == me) >= MaxRowsEach) return Results.BadRequest($"That's {MaxRowsEach} slices viewed, the most that are kept");
                    saved = new ViewedArea
                    {
                        UserId = me,
                        SlideId = add.SlideId,
                        Slice = add.Slice,
                        Rule = add.Rule,
                        Columns = add.Columns,
                        Rows = add.Rows,
                        Cells = new byte[(add.Columns * add.Rows + 7) / 8],
                        Started = now,
                    };
                    db.ViewedAreas.Add(saved);
                }
                else if (saved.Columns != add.Columns || saved.Rows != add.Rows)
                {
                    return Results.BadRequest($"This slide's grid is {saved.Columns} x {saved.Rows}");
                }
                saved.Cells = With(saved.Cells, add.Runs);
                saved.Updated = now;
                try
                {
                    await db.SaveChangesAsync();
                    return Results.NoContent();
                }
                // Another save got in between - Cells is a concurrency token - so
                // this one's added to that.
                catch (DbUpdateException) when (attempt < Attempts)
                {
                    db.Entry(saved).State = EntityState.Detached;
                }
            }
        });
    }

    private static string? Problem(ViewedAreaAdd add)
    {
        if (string.IsNullOrWhiteSpace(add.SlideId) || add.SlideId.Length > MaxSlideIdLength) return $"slideId is needed, up to {MaxSlideIdLength} characters";
        if (string.IsNullOrWhiteSpace(add.Rule) || add.Rule.Length > MaxRuleLength) return $"rule is needed, up to {MaxRuleLength} characters";
        if (add.Slice is < 0 or > MaxSlice) return $"slice is 0 to {MaxSlice}";
        if (add.Columns is < 1 or > MaxSide || add.Rows is < 1 or > MaxSide) return $"columns and rows are 1 to {MaxSide}";
        if (add.Runs is null || add.Runs.Length == 0 || add.Runs.Length % 2 != 0) return "runs is start, length pairs";
        var cells = add.Columns * add.Rows;
        var end = 0;
        for (var i = 0; i < add.Runs.Length; i += 2)
        {
            var (start, length) = (add.Runs[i], add.Runs[i + 1]);
            if (start < 0 || length < 1 || start >= cells || length > cells - start) return "a run is outside the slide";
            // So each cell's only set once, however many runs there are.
            if (start < end) return "runs go in order and don't overlap";
            end = start + length;
        }
        return null;
    }

    // A new array, so EF sees it's changed.
    private static byte[] With(byte[] cells, int[] runs)
    {
        var added = (byte[])cells.Clone();
        for (var i = 0; i < runs.Length; i += 2)
            for (var cell = runs[i]; cell < runs[i] + runs[i + 1]; cell++)
                added[cell / 8] |= (byte)(1 << (cell % 8));
        return added;
    }

    private static List<int> RunsOf(byte[] cells, int count)
    {
        var runs = new List<int>();
        var start = -1;
        for (var cell = 0; cell <= count; cell++)
        {
            var viewed = cell < count && (cells[cell / 8] & (1 << (cell % 8))) != 0;
            if (viewed && start < 0) start = cell;
            if (viewed || start < 0) continue;
            runs.Add(start);
            runs.Add(cell - start);
            start = -1;
        }
        return runs;
    }
}
