using System.Diagnostics;
using System.Diagnostics.Metrics;
using System.Security.Claims;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.CellCounts;
using AnnotationStore.Collections;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.History;

// What a row's like: column to value. Only what can change.
using RowState = Dictionary<string, JsonElement>;

// A whole collection sent in a message: not a copy, but a point in its history
// and who may open it. Nothing done to the collection afterwards changes what's
// at that point, deleting it included. Id is the message's, which the viewer
// chose, so sending again after a dropped connection is the same one.
public class SentVersion
{
    public Guid Id { get; set; }
    public Guid CollectionId { get; set; }
    // The last history entry that's in it. 0 is before any, for a collection
    // with nothing in its history.
    public long UpToEntry { get; set; }
    // As they were then. A collection can be renamed.
    public string Name { get; set; } = "";
    public string SlideId { get; set; } = "";
    public string FromUserId { get; set; } = "";
    public string FromName { get; set; } = "";
    // One or the other: a person, or everyone in a session.
    public string? ToUserId { get; set; }
    public Guid? ToSessionId { get; set; }
    public DateTimeOffset Created { get; set; }
    public int Annotations { get; set; }
    public int CellCounts { get; set; }
    // About how much there is to open.
    public long Bytes { get; set; }
}

public record SendVersionRequest(Guid MessageId, string? ToUserId = null, Guid? ToSessionId = null);

public record SentVersionView(Guid Id, string Name, string SlideId, long UpToEntry, int Annotations, int CellCounts, long Bytes);

// Read a few at a time as they're sent, so it's never all in memory.
public record SentRowsView(IAsyncEnumerable<Annotation> Annotations, IAsyncEnumerable<CellCount> CellCounts);

public record AddSentRequest(Guid CollectionId);

public record SentAdded(int Annotations, int CellCounts);

public static class SentVersions
{
    private const int MaxUserIdLength = 128;
    // A count can be 80MB of dots, so those go one at a time.
    private const int AnnotationsAtOnce = 500;
    private const int CountsAtOnce = 1;

    private static readonly Meter Meter = new(Snapshots.MeterName);
    private static readonly Histogram<double> Durations = Meter.CreateHistogram<double>(
        "annotation_store.sent_version_duration", unit: "ms", description: "How long sending a collection, or adding one that was sent, took");

    private static SentVersionView View(SentVersion v) => new(v.Id, v.Name, v.SlideId, v.UpToEntry, v.Annotations, v.CellCounts, v.Bytes);

    private static Task<bool> InSessionAsync(AnnotationDbContext db, Guid sessionId, string userId) =>
        db.CollectionMembers.AnyAsync(m => m.CollectionId == sessionId && m.UserId == userId
            && db.Collections.Any(c => c.CollectionId == sessionId && c.Kind == CollectionKind.Session));

    // Whoever sent it and whoever it's to. It says nothing about the rest of the
    // collection, which they may have no way into.
    private static async Task<SentVersion?> OpenAsync(AnnotationDbContext db, Guid id, ClaimsPrincipal user)
    {
        var me = user.UserId();
        var version = await db.SentVersions.AsNoTracking().FirstOrDefaultAsync(v => v.Id == id);
        if (version is null) return null;
        if (version.FromUserId == me || version.ToUserId == me) return version;
        return version.ToSessionId is { } session && await InSessionAsync(db, session, me) ? version : null;
    }

    private static Dictionary<Guid, RowState> Of(Dictionary<(string Entity, Guid Id), RowState> state, string entity) =>
        state.Where(r => r.Key.Entity == entity).ToDictionary(r => r.Key.Id, r => r.Value);

    // The rows themselves as they were. Shapes and dots never change, so they come
    // from the row that's there now, or from its delete's copy if it's gone, with
    // what can change put on top.
    private static async IAsyncEnumerable<List<T>> RowsAsync<T>(
        AnnotationDbContext db, Guid collectionId, string entity, Dictionary<Guid, RowState> state, int atOnce, IQueryable<T> live, Func<T, Guid> idOf) where T : class, new()
    {
        var type = db.Model.FindEntityType(typeof(T))!;
        foreach (var ids in state.Keys.Chunk(atOnce))
        {
            var rows = (await live.AsNoTracking().Where(r => ids.Contains(EF.Property<Guid>(r, "Id"))).ToListAsync()).ToDictionary(idOf);
            var gone = ids.Where(id => !rows.ContainsKey(id)).ToList();
            if (gone.Count > 0)
            {
                var deletes = await db.HistoryEntries.AsNoTracking()
                    .Where(e => e.CollectionId == collectionId && e.Entity == entity && gone.Contains(e.EntityId) && e.Op == HistoryOp.Delete
                        && !db.HistoryEntries.Any(l => l.CollectionId == collectionId && l.Entity == entity && l.EntityId == e.EntityId
                            && l.Op == HistoryOp.Delete && l.Id > e.Id))
                    .ToListAsync();
                foreach (var delete in deletes)
                {
                    var row = HistoryLog.Rebuild<T>(db, delete.Before!);
                    if (row is CellCount count) count.RegionOfInterest = await RegionOfAsync(db, delete);
                    rows[delete.EntityId] = row;
                }
            }
            foreach (var (id, row) in rows)
                foreach (var (column, value) in state[id])
                    if (type.FindProperty(column) is { PropertyInfo: { } info } property) info.SetValue(row, HistoryLog.ValueOf(value, property.ClrType));
            yield return [.. rows.Values];
        }
    }

    // It went with its count, in the same change set.
    private static async Task<RegionOfInterest?> RegionOfAsync(AnnotationDbContext db, HistoryEntry countDeleted)
    {
        var regions = await db.HistoryEntries.AsNoTracking()
            .Where(e => e.ChangeSetId == countDeleted.ChangeSetId && e.Entity == HistoryLog.RegionOfInterest && e.Op == HistoryOp.Delete)
            .OrderByDescending(e => e.Id)
            .ToListAsync();
        return regions.Select(e => HistoryLog.Rebuild<RegionOfInterest>(db, e.Before!)).FirstOrDefault(r => r.CellCountId == countDeleted.EntityId);
    }

    private static IAsyncEnumerable<List<Annotation>> AnnotationsAsync(AnnotationDbContext db, SentVersion version, Dictionary<Guid, RowState> state) =>
        RowsAsync(db, version.CollectionId, HistoryLog.Annotation, state, AnnotationsAtOnce, db.Annotations, a => a.Id);

    private static IAsyncEnumerable<List<CellCount>> CellCountsAsync(AnnotationDbContext db, SentVersion version, Dictionary<Guid, RowState> state) =>
        RowsAsync(db, version.CollectionId, HistoryLog.CellCount, state, CountsAtOnce, db.CellCounts.Include(c => c.RegionOfInterest), c => c.Id);

    private static async IAsyncEnumerable<T> Flat<T>(IAsyncEnumerable<List<T>> pieces)
    {
        await foreach (var piece in pieces)
            foreach (var row in piece) yield return row;
    }

    public static void MapSentVersions(this WebApplication app)
    {
        // Anyone who can read it can send it, as it is now. The message itself is
        // messaging's - this is what it points at.
        app.MapPost("/collections/{id:guid}/send", async (Guid id, SendVersionRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var timer = Stopwatch.StartNew();
            if (request.MessageId == Guid.Empty) return Results.BadRequest("messageId is required");
            if ((request.ToUserId is null) == (request.ToSessionId is null)) return Results.BadRequest("Send to toUserId or toSessionId, not both or neither");
            if (request.ToUserId is { } to && (string.IsNullOrWhiteSpace(to) || to.Length > MaxUserIdLength || to.Contains('\0')))
                return Results.BadRequest("toUserId isn't a user id");
            if (await db.RequireAsync(id, user, CollectionRole.Viewer) is { } denied) return denied;
            var me = user.UserId();
            var collection = await db.Collections.AsNoTracking().FirstAsync(c => c.CollectionId == id);
            // A row's other columns come to about 400. Only for the card, so it needn't
            // be exact, and it's slow enough not to hold anyone up for.
            var bytes = await db.Annotations.Where(a => a.CollectionId == id).SumAsync(a => (long)a.GeoJson.Length + 400)
                + await db.CellCounts.Where(c => c.CollectionId == id).SumAsync(c => (long)c.Dots.Length + 400);
            if (request.ToSessionId is { } session && !await InSessionAsync(db, session, me)) return Results.NotFound();

            // Alone, so saves part way through are in it and everything after gets a
            // higher entry. Once this is saved nothing's folded into an entry before
            // it (HistoryLog.FoldRepeatsAsync), so there's no need to copy anything:
            // it can always be worked out from the history. People are editing, so
            // it's only held for as long as it takes to say where it's up to.
            await using var transaction = await HistoryLog.BeginAsync(db, id, alone: true);
            var point = await db.HistoryEntries.Where(e => e.CollectionId == id).MaxAsync(e => (long?)e.Id) ?? 0;
            if (await db.SentVersions.AsNoTracking().FirstOrDefaultAsync(v => v.Id == request.MessageId) is { } sent)
            {
                // Sent again because the answer never arrived. If the collection's changed
                // since, sending what it was then would be a surprise, so they're told.
                if (sent.FromUserId != me || sent.CollectionId != id || sent.ToUserId != request.ToUserId || sent.ToSessionId != request.ToSessionId)
                    return Results.Conflict("That message has already been sent as something else");
                return point > sent.UpToEntry
                    ? Results.Conflict("It's changed since you first tried to send it - send again to send it as it is now")
                    : Results.Ok(View(sent));
            }
            var annotations = await db.Annotations.CountAsync(a => a.CollectionId == id);
            var counts = await db.CellCounts.CountAsync(c => c.CollectionId == id);
            if (annotations + counts == 0) return Results.BadRequest("There's nothing in that to send");
            var version = new SentVersion
            {
                Id = request.MessageId,
                CollectionId = id,
                UpToEntry = point,
                Name = collection.CollectionName,
                SlideId = collection.SlideId,
                FromUserId = me,
                FromName = user.DisplayName(),
                ToUserId = request.ToUserId,
                ToSessionId = request.ToSessionId,
                Created = DateTimeOffset.UtcNow,
                Annotations = annotations,
                CellCounts = counts,
                Bytes = bytes,
            };
            db.SentVersions.Add(version);
            await db.SaveChangesAsync();
            await transaction!.CommitAsync();
            Durations.Record(timer.Elapsed.TotalMilliseconds, new KeyValuePair<string, object?>("step", "send"));
            return Results.Created($"/sent/{version.Id}", View(version));
        });

        app.MapGet("/sent/{id:guid}", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await OpenAsync(db, id, user) is not { } version) return Results.NotFound();
            var state = (await CollectionRollback.StateAtAsync(db, version.CollectionId, version.UpToEntry)).State;
            return Results.Ok(new SentRowsView(
                Flat(AnnotationsAsync(db, version, Of(state, HistoryLog.Annotation))),
                Flat(CellCountsAsync(db, version, Of(state, HistoryLog.CellCount)))));
        });

        // Copies it into a collection of theirs, as new rows of their own - the
        // same as importing it, without it going out to the browser and back.
        app.MapPost("/sent/{id:guid}/add", async (Guid id, AddSentRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var timer = Stopwatch.StartNew();
            var into = request.CollectionId;
            if (await OpenAsync(db, id, user) is not { } version) return Results.NotFound();
            if (await db.RequireAsync(into, user, CollectionRole.Editor) is { } denied) return denied;
            if (!await db.Collections.AnyAsync(c => c.CollectionId == into && c.SlideId == version.SlideId))
                return Results.BadRequest("That's for a different slide");
            await using var transaction = await HistoryLog.BeginAsync(db, into);
            var (changeSet, problem) = await db.ChangeSetAsync(http, into, user, CollectionEndpoints.AddFromMessage);
            if (problem is not null) return problem;
            // Asked again because the answer never arrived.
            if (db.JoinedChangeSet)
                return changeSet!.Source is { } did && JsonSerializer.Deserialize<ChangeSetSource>(did) is { } before && before.MessageId == id
                    ? Results.Ok(new SentAdded(before.Annotations, before.CellCounts))
                    : Results.BadRequest($"That {ChangeSetEndpoints.Header} is already used for something else");

            var state = (await CollectionRollback.StateAtAsync(db, version.CollectionId, version.UpToEntry)).State;
            var (annotations, counts) = (Of(state, HistoryLog.Annotation), Of(state, HistoryLog.CellCount));
            var now = DateTimeOffset.UtcNow;
            var newIds = annotations.Keys.Concat(counts.Keys).ToDictionary(from => from, _ => Guid.NewGuid());
            changeSet!.Source = JsonSerializer.Serialize(new ChangeSetSource(version.Id, version.FromUserId, version.FromName, "collection", version.Name,
                version.CollectionId, version.SlideId, annotations.Count, counts.Count));
            changeSet.SourceRows = JsonSerializer.Serialize(
                annotations.Keys.Select(from => new SourceRow(HistoryLog.Annotation, from, newIds[from]))
                    .Concat(counts.Keys.Select(from => new SourceRow(HistoryLog.CellCount, from, newIds[from]))));

            // Into their groups of the same names. Only ones with something in.
            static Guid? GroupOf(RowState row) => row.TryGetValue(nameof(Annotation.GroupId), out var group) && group.ValueKind == JsonValueKind.String ? group.GetGuid() : null;
            static string Text(RowState row, string column) => row[column].GetString() ?? "";
            var groups = new Dictionary<Guid, Guid?>();
            var used = new List<AnnotationGroup>();
            foreach (var from in annotations.Values.Select(GroupOf).OfType<Guid>().Distinct())
                groups[from] = (await CollectionEndpoints.GroupNamedAsync(db, into, Text(state[(HistoryLog.Group, from)], "Name"), Text(state[(HistoryLog.Group, from)], "Notes"), used, now))?.Id;
            var usedCountGroups = new List<CellCountGroup>();
            foreach (var from in counts.Values.Select(GroupOf).OfType<Guid>().Distinct())
                groups[from] = (await CollectionEndpoints.CellCountGroupNamedAsync(db, into, Text(state[(HistoryLog.CellCountGroup, from)], "Name"), Text(state[(HistoryLog.CellCountGroup, from)], "Notes"), usedCountGroups, now))?.Id;
            await db.SaveChangesAsync();

            var added = (Annotations: 0, CellCounts: 0);
            await foreach (var rows in AnnotationsAsync(db, version, annotations))
            {
                foreach (var row in rows)
                {
                    (row.Id, row.CollectionId, row.Created) = (newIds[row.Id], into, now);
                    (row.CreatedById, row.CreatedByName) = (user.UserId(), user.DisplayName());
                    row.GroupId = row.GroupId is { } group ? groups[group] : null;
                }
                db.Annotations.AddRange(rows);
                await db.SaveChangesAsync();
                db.ChangeTracker.Clear();
                added.Annotations += rows.Count;
            }
            await foreach (var rows in CellCountsAsync(db, version, counts))
            {
                foreach (var row in rows)
                {
                    (row.Id, row.CollectionId, row.Created) = (newIds[row.Id], into, now);
                    (row.CreatedById, row.CreatedByName) = (user.UserId(), user.DisplayName());
                    row.GroupId = row.GroupId is { } group ? groups[group] : null;
                    if (row.RegionOfInterest is { } region) (region.Id, region.CellCountId, region.Created) = (Guid.NewGuid(), row.Id, now);
                }
                db.CellCounts.AddRange(rows);
                await db.SaveChangesAsync();
                db.ChangeTracker.Clear();
                added.CellCounts += rows.Count;
            }
            // All of it or none: every row in the version is there now or in the history.
            if (added != (annotations.Count, counts.Count))
                throw new InvalidOperationException($"{version.Id} should have {annotations.Count} annotations and {counts.Count} counts, but {added} were found");
            await transaction!.CommitAsync();
            Durations.Record(timer.Elapsed.TotalMilliseconds, new KeyValuePair<string, object?>("step", "add"));
            return Results.Ok(new SentAdded(added.Annotations, added.CellCounts));
        });
    }
}
