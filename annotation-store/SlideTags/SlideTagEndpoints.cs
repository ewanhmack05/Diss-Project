using System.Security.Claims;
using System.Text.Json;
using System.Text.RegularExpressions;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.History;
using AnnotationStore.Paging;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.SlideTags;

// A tag and every slide that has it, slides in order.
public record TagView(string Tag, List<string> SlideIds);

// Each tag goes on each slide - or comes off it.
public record SlideTagsRequest(List<string> SlideIds, List<string> Tags);

// To one that's there already (in any case) merges them.
public record RenameTagRequest(string Tag, string To);

public record DeleteTagRequest(string Tag);

// One change to tags, for the gallery's tag history: which tags and slides
// it touched. CanPutBack is whether it took anything off or renamed - tagging
// is never undone by a put back, the same as adding anywhere else.
public record SlideTagChange(
    Guid Id, string UserId, string UserName, string What, DateTimeOffset Created,
    List<string> Tags, List<string> SlideIds, bool CanPutBack);

// Slide tags for the gallery. Signed in only - guests are in one session on
// one slide, and never see the gallery's tags. Every write answers with every
// tag, so the viewer just takes the list. Every change is in a change set
// under Library, so it's in the history log and can be put back with
// POST /slidetags/history/{id}/restore. Two people changing tags at once:
// the last save wins, and the history has both.
public static partial class SlideTagEndpoints
{
    // The collection slide tags' change sets are under - seeded by the
    // SlideTags migration. Change sets need a collection, and tags aren't in one.
    public static readonly Guid Library = new("00000000-0000-0000-0000-000000000001");

    public const int MaxTagLength = 64;
    public const int MaxSlideIdLength = 200;
    public const int MaxSlidesAtOnce = 1_000;
    public const int MaxTagsAtOnce = 20;

    [GeneratedRegex(@"\s+")]
    private static partial Regex Spaces();

    public static void MapSlideTagEndpoints(this WebApplication app)
    {
        app.MapGet("/slidetags", async (AnnotationDbContext db) => Results.Ok(await ViewsAsync(db)));

        // Ones a slide has already are skipped. Nothing new is no change set.
        app.MapPost("/slidetags/add", async (SlideTagsRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (Invalid(request) is { } invalid) return invalid;
            var slides = Distinct(request.SlideIds);
            var adding = new List<SlideTag>();
            foreach (var tag in DistinctTags(request.Tags))
            {
                var spelling = await SpellingAsync(db, tag);
                var has = await db.SlideTags.Where(t => t.Tag == spelling && slides.Contains(t.SlideId)).Select(t => t.SlideId).ToListAsync();
                adding.AddRange(slides.Where(s => !has.Contains(s)).Select(s => new SlideTag
                {
                    Id = Guid.NewGuid(),
                    SlideId = s,
                    Tag = spelling,
                    AddedById = user.UserId(),
                    AddedByName = user.DisplayName(),
                    Added = DateTimeOffset.UtcNow,
                }));
            }
            if (adding.Count == 0) return Results.Ok(await ViewsAsync(db));
            if ((await db.ChangeSetAsync(http, Library, user, "add tags")).Problem is { } problem) return problem;
            db.SlideTags.AddRange(adding);
            return await SaveAsync(db) ?? Results.Ok(await ViewsAsync(db));
        });

        // Ones a slide doesn't have are ignored. Case doesn't matter.
        app.MapPost("/slidetags/remove", async (SlideTagsRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (Invalid(request) is { } invalid) return invalid;
            var slides = Distinct(request.SlideIds);
            var tags = DistinctTags(request.Tags).Select(t => t.ToLower()).ToList();
            var going = await db.SlideTags.Where(t => slides.Contains(t.SlideId) && tags.Contains(t.Tag.ToLower())).ToListAsync();
            if (going.Count == 0) return Results.Ok(await ViewsAsync(db));
            if ((await db.ChangeSetAsync(http, Library, user, "take tags off")).Problem is { } problem) return problem;
            db.SlideTags.RemoveRange(going);
            await db.SaveChangesAsync();
            return Results.Ok(await ViewsAsync(db));
        });

        // On every slide. To a tag that's there already merges them - a slide
        // with both just keeps the one. Only changing its case is a rename.
        app.MapPost("/slidetags/rename", async (RenameTagRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (InvalidTag(request.To) is { } invalid) return invalid;
            var from = Tidy(request.Tag ?? "");
            var rows = await db.SlideTags.Where(t => t.Tag == from).ToListAsync();
            if (rows.Count == 0) return Results.NotFound();
            var asked = Tidy(request.To);
            var to = string.Equals(asked, from, StringComparison.OrdinalIgnoreCase) ? asked : await SpellingAsync(db, asked);
            if (to == from) return Results.Ok(await ViewsAsync(db));
            var merging = to.ToLower() != from.ToLower();
            if ((await db.ChangeSetAsync(http, Library, user, merging && await db.SlideTags.AnyAsync(t => t.Tag == to) ? "merge tags" : "rename tag")).Problem is { } problem)
                return problem;

            var slides = rows.Select(r => r.SlideId).ToList();
            var hasTo = await db.SlideTags.Where(t => t.Tag == to && slides.Contains(t.SlideId)).Select(t => t.SlideId).ToListAsync();
            foreach (var row in rows)
            {
                if (hasTo.Contains(row.SlideId)) db.SlideTags.Remove(row);
                else row.Tag = to;
            }
            return await SaveAsync(db) ?? Results.Ok(await ViewsAsync(db));
        });

        // Off every slide.
        app.MapPost("/slidetags/delete", async (DeleteTagRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var tag = Tidy(request.Tag ?? "");
            var rows = await db.SlideTags.Where(t => t.Tag == tag).ToListAsync();
            if (rows.Count == 0) return Results.NotFound();
            if ((await db.ChangeSetAsync(http, Library, user, "delete tag")).Problem is { } problem) return problem;
            db.SlideTags.RemoveRange(rows);
            await db.SaveChangesAsync();
            return Results.Ok(await ViewsAsync(db));
        });

        // Newest first.
        app.MapGet("/slidetags/history", async (int? skip, int? take, AnnotationDbContext db) =>
        {
            if (SavedPaging.Invalid(skip, take) is { } invalid) return invalid;
            var sets = await db.ChangeSets.AsNoTracking()
                .Where(c => c.CollectionId == Library)
                .OrderByDescending(c => c.Created).ThenByDescending(c => c.Id)
                .Page(skip, take ?? 50)
                .ToListAsync();
            var setIds = sets.Select(c => c.Id).ToList();
            var entries = await db.HistoryEntries.AsNoTracking().Where(e => setIds.Contains(e.ChangeSetId)).ToListAsync();
            var rows = await RowsAsync(db, entries);

            return Results.Ok(sets.Select(c =>
            {
                var mine = entries.Where(e => e.ChangeSetId == c.Id).ToList();
                var tags = mine.SelectMany(e => TagsOf(e, rows)).Distinct().Order(StringComparer.OrdinalIgnoreCase).ToList();
                var slides = mine.Select(e => rows.GetValueOrDefault(e.EntityId).SlideId).OfType<string>().Distinct().Order(StringComparer.Ordinal).ToList();
                return new SlideTagChange(c.Id, c.UserId, c.UserName, c.What, c.Created, tags, slides,
                    mine.Any(e => e.Op is HistoryOp.Delete or HistoryOp.Update));
            }).ToList());
        });

        app.MapGet("/slidetags/history/total", async (AnnotationDbContext db) =>
            Results.Ok(await db.ChangeSets.CountAsync(c => c.CollectionId == Library)));

        // Puts tags back how they were before the change: a tag it took off
        // goes back on, and a rename goes back - unless the slide has that
        // tag again by now, or the row's been renamed again since, which is
        // never undone. Itself a change, in a change set of its own. A 409 if
        // there's nothing left to put back.
        app.MapPost("/slidetags/history/{id:guid}/restore", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (!await db.ChangeSets.AnyAsync(c => c.Id == id && c.CollectionId == Library)) return Results.NotFound();
            var entries = await db.HistoryEntries.AsNoTracking()
                .Where(e => e.ChangeSetId == id && e.Entity == HistoryLog.SlideTag)
                .OrderByDescending(e => e.Id)
                .ToListAsync();

            await using var transaction = await HistoryLog.BeginAsync(db, Library);
            if ((await db.ChangeSetAsync(http, Library, user, "restore")).Problem is { } problem) return problem;
            if (!await PutBackAsync(db, entries))
            {
                await transaction!.RollbackAsync();
                http.Response.Headers.Remove(ChangeSetEndpoints.Header);
                return Results.Conflict("There's nothing in this change to put back");
            }
            if (await SaveAsync(db) is { } clash) return clash;
            await transaction!.CommitAsync();
            return Results.Ok(await ViewsAsync(db));
        });
    }

    // Newest entry first. Whether anything changed.
    private static async Task<bool> PutBackAsync(AnnotationDbContext db, List<HistoryEntry> entries)
    {
        var changed = false;
        foreach (var entry in entries.Where(e => e.Op == HistoryOp.Update))
        {
            var row = await db.SlideTags.FindAsync(entry.EntityId);
            if (row is null) continue;
            var back = HistoryLog.Reverted(entry, c => db.Entry(row).Property(c).CurrentValue, c => db.Entry(row).Property(c).Metadata.ClrType);
            if (back.GetValueOrDefault(nameof(SlideTag.Tag)) is not string was || await HasAsync(db, row.SlideId, was)) continue;
            row.Tag = was;
            changed = true;
        }

        // A row put back and deleted again since belongs to that later delete.
        var deleteIds = entries.Where(e => e.Op == HistoryOp.Delete).Select(e => e.Id).ToList();
        var later = (await db.HistoryEntries
            .Where(e => deleteIds.Contains(e.Id) && db.HistoryEntries.Any(l =>
                l.CollectionId == e.CollectionId && l.Entity == e.Entity && l.EntityId == e.EntityId && l.Id > e.Id && l.Op != HistoryOp.Update))
            .Select(e => e.Id)
            .ToListAsync()).ToHashSet();
        foreach (var entry in entries.Where(e => e.Op == HistoryOp.Delete && e.Before is not null && !later.Contains(e.Id)))
        {
            if (await db.SlideTags.FindAsync(entry.EntityId) is not null) continue;
            var row = HistoryLog.Rebuild<SlideTag>(db, entry.Before!);
            if (await HasAsync(db, row.SlideId, row.Tag)) continue;
            db.SlideTags.Add(row);
            changed = true;
        }
        return changed;
    }

    // Whether the slide has the tag, saved or about to be.
    private static async Task<bool> HasAsync(AnnotationDbContext db, string slideId, string tag) =>
        db.SlideTags.Local.Any(t => t.SlideId == slideId && t.Tag == tag && db.Entry(t).State != EntityState.Deleted)
        || await db.SlideTags.AnyAsync(t => t.SlideId == slideId && t.Tag == tag);

    // A tag is spelt one way everywhere: the way it was first typed. "h&e"
    // on a new slide becomes the "H&E" the others have.
    private static async Task<string> SpellingAsync(AnnotationDbContext db, string tag)
    {
        var lower = tag.ToLower();
        return await db.SlideTags.Where(t => t.Tag.ToLower() == lower).Select(t => t.Tag).FirstOrDefaultAsync() ?? tag;
    }

    // Two people tagging the same slide at once both get past the check, and
    // the second trips the unique index.
    private static async Task<IResult?> SaveAsync(AnnotationDbContext db)
    {
        try
        {
            await db.SaveChangesAsync();
            return null;
        }
        catch (DbUpdateException)
        {
            return Results.Conflict("Someone changed these tags at the same moment - try again");
        }
    }

    // By tag whatever the case, each with its slides in order.
    private static async Task<List<TagView>> ViewsAsync(AnnotationDbContext db)
    {
        var rows = await db.SlideTags.AsNoTracking().Select(t => new { t.Tag, t.SlideId }).ToListAsync();
        return rows
            .GroupBy(t => t.Tag)
            .OrderBy(g => g.Key, StringComparer.OrdinalIgnoreCase).ThenBy(g => g.Key, StringComparer.Ordinal)
            .Select(g => new TagView(g.Key, g.Select(t => t.SlideId).Order(StringComparer.Ordinal).ToList()))
            .ToList();
    }

    // Which slide and tag each row in these entries is - from the row if it's
    // still there, otherwise from what was deleted.
    private static async Task<Dictionary<Guid, (string? SlideId, string? Tag)>> RowsAsync(AnnotationDbContext db, List<HistoryEntry> entries)
    {
        var ids = entries.Select(e => e.EntityId).Distinct().ToList();
        var rows = await db.SlideTags.AsNoTracking().Where(t => ids.Contains(t.Id))
            .ToDictionaryAsync(t => t.Id, t => ((string?)t.SlideId, (string?)t.Tag));
        var missing = ids.Where(i => !rows.ContainsKey(i)).ToList();
        var deletes = await db.HistoryEntries.AsNoTracking()
            .Where(e => e.Entity == HistoryLog.SlideTag && e.Op == HistoryOp.Delete && missing.Contains(e.EntityId))
            .ToListAsync();
        foreach (var entry in deletes)
            rows.TryAdd(entry.EntityId, (Column(entry.Before, nameof(SlideTag.SlideId)), Column(entry.Before, nameof(SlideTag.Tag))));
        return rows;
    }

    // A rename's entry names the tag it was and the one it became.
    private static IEnumerable<string> TagsOf(HistoryEntry entry, Dictionary<Guid, (string? SlideId, string? Tag)> rows)
    {
        if (entry.Op == HistoryOp.Update)
            return new[] { Column(entry.Before, nameof(SlideTag.Tag)), Column(entry.After, nameof(SlideTag.Tag)) }.OfType<string>();
        return rows.GetValueOrDefault(entry.EntityId).Tag is { } tag ? [tag] : [];
    }

    private static string? Column(string? json, string name)
    {
        if (json is null) return null;
        using var document = JsonDocument.Parse(json);
        return document.RootElement.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;
    }

    private static string Tidy(string tag) => Spaces().Replace(tag.Trim(), " ");

    private static List<string> Distinct(List<string> slideIds) => slideIds.Select(s => s.Trim()).Distinct().ToList();

    // Each once, whatever the case - the first spelling given.
    private static List<string> DistinctTags(List<string> tags) => tags.Select(Tidy).DistinctBy(t => t.ToLower()).ToList();

    private static IResult? InvalidTag(string? tag) =>
        string.IsNullOrWhiteSpace(tag) ? Results.BadRequest("A tag can't be blank")
        : Tidy(tag).Length > MaxTagLength ? Results.BadRequest($"Tags are up to {MaxTagLength} characters")
        : null;

    private static IResult? Invalid(SlideTagsRequest request)
    {
        if (request.SlideIds is null or { Count: 0 }) return Results.BadRequest("No slides given");
        if (request.Tags is null or { Count: 0 }) return Results.BadRequest("No tags given");
        if (request.SlideIds.Count > MaxSlidesAtOnce) return Results.BadRequest($"At most {MaxSlidesAtOnce} slides at a time");
        if (request.Tags.Count > MaxTagsAtOnce) return Results.BadRequest($"At most {MaxTagsAtOnce} tags at a time");
        if (request.SlideIds.Any(s => string.IsNullOrWhiteSpace(s) || s.Trim().Length > MaxSlideIdLength))
            return Results.BadRequest($"A slide id is 1 to {MaxSlideIdLength} characters");
        return request.Tags.Select(InvalidTag).FirstOrDefault(r => r is not null);
    }
}
