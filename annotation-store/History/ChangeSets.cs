using System.Security.Claims;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.CellCounts;
using AnnotationStore.Collections;
using AnnotationStore.Conflicts;
using AnnotationStore.ImageAdjustments;
using AnnotationStore.Paging;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using NpgsqlTypes;

namespace AnnotationStore.History;

public record ChangeSetView(Guid Id, Guid CollectionId, string UserId, string UserName, string What, DateTimeOffset Created, int Deleted, ChangeSetSource? Source, DateTimeOffset? LastAdded = null);

// Where a change came from, when it's adding something sent in a message.
// annotation-store can't check it, since messages are another service's - it's
// what the viewer read from the message, with the adder's own token. Name is
// what the sender called it, and Counts how many of each the change added.
public record ChangeSetSource(
    Guid MessageId,
    string FromUserId,
    string FromName,
    string Kind,
    string Name,
    Guid? CollectionId,
    string? SlideId,
    int Annotations = 0,
    int CellCounts = 0);

// One new row and the one it was copied from. Entity is annotation or cellCount.
public record SourceRow(string Entity, Guid From, Guid To);

// How many of each came back. Collection is true when the change deleted
// the collection itself.
public record RestoreResult(int Annotations, int Groups, int CellCounts, int ImageAdjustments, bool Collection, int CellCountGroups = 0);

// What a restore answers - the counts, and the rows themselves as the reads
// give them (counts as the Saved list has them, without dots), so the viewer
// can show them and tell everyone else without loading them again.
// ChangedAnnotations were already there and went back how they were - put
// back in the group a delete or merge took them out of. ChangedCellCounts are
// the same for counts, and ChangedGroups and ChangedCellCountGroups are groups
// whose name or notes went back. TextWas is what the text it put back over
// said, so the viewer can put it in a form that's open without taking out what
// someone's typing there.
public record RestoredView(
    RestoreResult Counts,
    List<Annotation> Annotations,
    List<GroupView> Groups,
    List<CellCountListItem> CellCounts,
    List<ImageAdjustments.ImageAdjustments> ImageAdjustments,
    List<Annotation> ChangedAnnotations,
    List<CellCountListItem> ChangedCellCounts,
    List<CountGroupView> CellCountGroups,
    List<GroupView> ChangedGroups,
    List<CountGroupView> ChangedCellCountGroups,
    List<TextWas> TextWas);

// Null is a label or notes that wasn't changed.
public record TextWas(Guid Id, string? Label, string? Notes);

public static class ChangeSetEndpoints
{
    // Sent with a write to put it in a change set the client chose - the
    // viewer sends one id with every batch of a bulk delete. Left out, the
    // write gets a change set of its own. Either way the response has it.
    public const string Header = "Change-Set-Id";

    // The change set this write goes in - made now if it's new. Called after
    // the access check and validation, and before anything changes, so a
    // turned-down write doesn't leave one behind. A change set is one person
    // in one collection, so an id already used for someone else or another
    // collection is a 400.
    public static async Task<(ChangeSet? ChangeSet, IResult? Problem)> ChangeSetAsync(
        this AnnotationDbContext db, HttpContext http, Guid collectionId, ClaimsPrincipal user, string what)
    {
        var sent = http.Request.Headers[Header].ToString();
        var id = Guid.NewGuid();
        if (sent != "" && (!Guid.TryParse(sent, out id) || id == Guid.Empty))
            return (null, Results.BadRequest($"{Header} has to be a GUID"));

        var changeSet = await db.ChangeSets.FirstOrDefaultAsync(c => c.Id == id);
        var joined = changeSet is not null;
        if (changeSet is null)
        {
            changeSet = new ChangeSet
            {
                Id = id,
                CollectionId = collectionId,
                UserId = user.UserId(),
                UserName = user.DisplayName(),
                What = what,
                Created = DateTimeOffset.UtcNow,
            };
            db.ChangeSets.Add(changeSet);
            try
            {
                await db.SaveChangesAsync();
            }
            catch (DbUpdateException)
            {
                // Batches of one change go out together, so another may have
                // made it a moment ago. Inside a transaction (a checked save -
                // see Conflicts/) a failed insert would spoil the rest of it on
                // Postgres, but EF saves inside a savepoint of its own there and
                // goes back to it, so the transaction carries on.
                db.Entry(changeSet).State = EntityState.Detached;
                changeSet = await db.ChangeSets.FirstOrDefaultAsync(c => c.Id == id);
                if (changeSet is null) throw;
                joined = true;
            }
        }

        if (changeSet.CollectionId != collectionId || changeSet.UserId != user.UserId())
            return (null, Results.BadRequest($"That {Header} is already used for something else"));
        http.Response.Headers[Header] = id.ToString();
        db.CurrentChangeSet = changeSet;
        db.JoinedChangeSet = joined;
        return (changeSet, null);
    }

    public static void MapChangeSetEndpoints(this WebApplication app)
    {
        // A collection's change sets, newest first, with how many rows each
        // one deleted that still aren't back - and haven't been put back and
        // deleted again by something later, which makes them that one's. A
        // region of interest goes with its count, so isn't counted on its own.
        // Anyone in it can read.
        // Narrowed by createdBy, kind, from and to (see ChangeSetFilter), and
        // oldest first with order=oldest.
        app.MapGet("/changesets", async (Guid collectionId, int? skip, int? take, string? order, [AsParameters] ChangeSetFilter filter,
            ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if ((SavedPaging.Invalid(skip, take) ?? ChangeKinds.Invalid(filter)) is { } invalid) return invalid;
            if (order is not (null or "newest" or "oldest")) return Results.BadRequest("order is newest or oldest");
            if (await db.RequireAsync(collectionId, user, CollectionRole.Viewer) is { } denied) return denied;
            var matching = db.ChangeSets.Where(c => c.CollectionId == collectionId).Filtered(filter);
            var ordered = order == "oldest"
                ? matching.OrderBy(c => c.Created).ThenBy(c => c.Id)
                : matching.OrderByDescending(c => c.Created).ThenByDescending(c => c.Id);
            var rows = await ordered
                .Skip(skip ?? 0)
                .Take(take ?? SavedPaging.MaxTake)
                .Select(c => new
                {
                    c.Id,
                    c.CollectionId,
                    c.UserId,
                    c.UserName,
                    c.What,
                    c.Created,
                    c.LastAdded,
                    c.Source,
                    Deleted =
                    db.HistoryEntries.Count(e => e.ChangeSetId == c.Id && e.Op == HistoryOp.Delete
                        // Not if it's been put back or deleted again since - then
                        // it's that later change's.
                        && !db.HistoryEntries.Any(l => l.CollectionId == e.CollectionId && l.Entity == e.Entity
                            && l.EntityId == e.EntityId && l.Id > e.Id && l.Op != HistoryOp.Update) && (
                        (e.Entity == HistoryLog.Annotation && !db.Annotations.Any(x => x.Id == e.EntityId))
                        || (e.Entity == HistoryLog.Group && !db.AnnotationGroups.Any(x => x.Id == e.EntityId))
                        || (e.Entity == HistoryLog.CellCountGroup && !db.CellCountGroups.Any(x => x.Id == e.EntityId))
                        || (e.Entity == HistoryLog.CellCount && !db.CellCounts.Any(x => x.Id == e.EntityId))
                        || (e.Entity == HistoryLog.ImageAdjustment && !db.ImageAdjustments.Any(x => x.ImageAdjustmentId == e.EntityId)
                            && !db.UserPresets.Any(x => x.ImageAdjustmentId == e.EntityId))
                        || (e.Entity == HistoryLog.Collection && db.Collections.IgnoreQueryFilters()
                            .Any(x => x.CollectionId == e.EntityId && x.Deleted != null))))
                })
                .ToListAsync();
            return Results.Ok(rows.Select(c => new ChangeSetView(c.Id, c.CollectionId, c.UserId, c.UserName, c.What, c.Created, c.Deleted,
                c.Source is null ? null : JsonSerializer.Deserialize<ChangeSetSource>(c.Source), c.LastAdded)));
        }).AllowGuests();

        app.MapChangeSetChanges();
        app.MapItemHistory();
        app.MapCollectionRollback();

        // How many there are, for the History list's pager - with the same
        // filters as the list.
        app.MapGet("/changesets/total", async (Guid collectionId, [AsParameters] ChangeSetFilter filter, ClaimsPrincipal user, AnnotationDbContext db) =>
            ChangeKinds.Invalid(filter)
            ?? await db.RequireAsync(collectionId, user, CollectionRole.Viewer)
            ?? Results.Ok(await db.ChangeSets.Where(c => c.CollectionId == collectionId).Filtered(filter).CountAsync())).AllowGuests();

        // Who's made changes and how many of each kind, for the History
        // list's filter popout.
        app.MapGet("/changesets/facets", async (Guid collectionId, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(collectionId, user, CollectionRole.Viewer) is { } denied) return denied;
            var inCollection = db.ChangeSets.Where(c => c.CollectionId == collectionId);
            var authors = await inCollection
                .GroupBy(c => new { c.UserId, c.UserName })
                .Select(g => new SavedAuthor(g.Key.UserId, g.Key.UserName, g.Count()))
                .ToListAsync();
            var whats = await inCollection.GroupBy(c => c.What).Select(g => new { What = g.Key, Count = g.Count() }).ToListAsync();
            var kinds = whats
                .GroupBy(w => ChangeKinds.Of(w.What))
                .Select(g => new KindCount(g.Key, g.Sum(w => w.Count)))
                .OrderBy(k => Array.IndexOf(ChangeKinds.All, k.Kind))
                .ToList();
            return Results.Ok(new ChangeSetFacets(SavedPaging.Authors(authors), kinds));
        }).AllowGuests();

        // Puts it back how it was before the change: every row it deleted
        // comes back, and every column it changed on a row that's still here
        // goes back - but only where nobody's changed it again since. So a
        // deleted group comes back with what was in it, and a later edit is
        // never undone. Anyone's change, so it's rollback rather than undo,
        // and any editor can do it (the viewer's canRestore in
        // collections/history/history.ts matches). Itself a change, in a
        // change set of its own. One transaction, so it all comes back or
        // none of it does.
        app.MapPost("/changesets/{id:guid}/restore", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var undoing = await db.ChangeSets.FirstOrDefaultAsync(c => c.Id == id);
            if (undoing is null) return Results.NotFound();
            var collectionId = undoing.CollectionId;
            // On its own from here, so a save can't go into this change, or land on a
            // row it's putting back, after it's been read.
            await using var transaction = await HistoryLog.BeginAsync(db, collectionId, alone: true);
            var collection = await db.Collections.IgnoreQueryFilters().FirstAsync(c => c.CollectionId == collectionId);
            // On Postgres a deleted annotation is rebuilt in the database, so its
            // copy - 20,000 of them can be 60MB of GeoJSON - isn't read here.
            var rebuiltThere = HistoryLog.IsPostgres(db);
            var entries = await db.HistoryEntries.AsNoTracking()
                .Where(e => e.ChangeSetId == id)
                .OrderByDescending(e => e.Id)
                .Select(e => new HistoryEntry
                {
                    Id = e.Id,
                    ChangeSetId = e.ChangeSetId,
                    CollectionId = e.CollectionId,
                    Entity = e.Entity,
                    EntityId = e.EntityId,
                    Op = e.Op,
                    Before = rebuiltThere && e.Entity == HistoryLog.Annotation && e.Op == HistoryOp.Delete ? null : e.Before,
                    After = e.After,
                })
                .ToListAsync();

            // Only what's called what, or who's in it. Never put back - that
            // would be a way to let someone in again.
            var onlySettings = entries.Count > 0 && entries.All(e => HistoryLog.IsSetting(e.Entity, e.Op));
            var restoresCollection = collection.Deleted is not null
                && entries.Any(e => e.Entity == HistoryLog.Collection && e.Op == HistoryOp.Delete);
            if (restoresCollection)
            {
                // Nobody's role counts in a deleted collection, so it's the owner
                // or nobody - and a 404 for anyone else, same as any collection
                // they can't see.
                if (user.IsGuest() || collection.UserId != user.UserId()) return Results.NotFound();
                if (collection.Kind == CollectionKind.Personal && await db.Collections.AnyAsync(c =>
                        c.SlideId == collection.SlideId && c.UserId == collection.UserId && c.Kind == CollectionKind.Personal))
                    return Results.Conflict("You've a newer collection for this slide, so this one can't come back");
            }
            else if (await db.RequireAsync(collectionId, user, CollectionRole.Editor) is { } denied) return denied;
            if (onlySettings) return Results.Conflict("There's nothing in this change to put back");

            var (restore, problem) = await db.ChangeSetAsync(http, collectionId, user, "restore");
            if (problem is not null) return problem;
            var history = new List<HistoryEntry>();
            if (restoresCollection)
            {
                collection.Deleted = null;
                history.Add(HistoryLog.CollectionRestored(db, collectionId));
            }
            var back = await PutBackAsync(db, id, entries, history);
            await db.SaveChangesAsync();
            await HistoryLog.WriteAsync(db, history);
            EditConflicts.StampText(http);
            await transaction!.CommitAsync();

            var annotations = await db.Annotations.AsNoTracking().Where(a => back.Annotations.Contains(a.Id)).ToListAsync();
            var changed = await db.Annotations.AsNoTracking().Where(a => back.ChangedAnnotations.Contains(a.Id)).ToListAsync();
            var groups = await AnnotationGroupEndpoints.GroupViews(db, collectionId, ids: back.Groups).ToListAsync();
            var cellCounts = await db.CellCounts
                .Where(c => back.CellCounts.Contains(c.Id))
                .NewestFirst()
                .ListItemsAsync(db);
            var changedCounts = await db.CellCounts
                .Where(c => back.ChangedCellCounts.Contains(c.Id))
                .NewestFirst()
                .ListItemsAsync(db);
            var countGroups = await CellCountGroupEndpoints.Views(db, collectionId, ids: back.CellCountGroups).ToListAsync();
            var counts = new RestoreResult(annotations.Count, back.Groups.Count, back.CellCounts.Count, back.ImageAdjustments.Count, restoresCollection, back.CellCountGroups.Count);
            var changedGroups = await AnnotationGroupEndpoints.GroupViews(db, collectionId, ids: back.ChangedGroups).ToListAsync();
            var changedCountGroups = await CellCountGroupEndpoints.Views(db, collectionId, ids: back.ChangedCellCountGroups).ToListAsync();
            return Results.Ok(new RestoredView(counts, annotations, groups, cellCounts, back.ImageAdjustments, changed, changedCounts, countGroups, changedGroups, changedCountGroups,
                await TextWasAsync(db, restore!.Id)));
        });
    }

    public static async Task<List<TextWas>> TextWasAsync(AnnotationDbContext db, Guid changeSetId)
    {
        var updates = await db.HistoryEntries.AsNoTracking()
            .Where(e => e.ChangeSetId == changeSetId && e.Op == HistoryOp.Update
                && (e.Entity == HistoryLog.Annotation || e.Entity == HistoryLog.CellCount))
            .OrderBy(e => e.Id)
            .Select(e => new { e.EntityId, e.Before })
            .ToListAsync();
        return updates
            .GroupBy(e => e.EntityId)
            .Select(row => new TextWas(row.Key, Was(row.Select(e => e.Before), nameof(Annotation.Label)), Was(row.Select(e => e.Before), nameof(Annotation.Notes))))
            .Where(row => row.Label is not null || row.Notes is not null)
            .ToList();

        // What it was before the first of them to change it.
        static string? Was(IEnumerable<string?> befores, string column)
        {
            foreach (var before in befores)
            {
                if (before is null) continue;
                using var columns = JsonDocument.Parse(before);
                if (columns.RootElement.TryGetProperty(column, out var value)) return value.GetString() ?? "";
            }
            return null;
        }
    }

    private record PutBack(
        List<Guid> Annotations,
        List<Guid> Groups,
        List<Guid> CellCounts,
        List<ImageAdjustments.ImageAdjustments> ImageAdjustments,
        List<Guid> ChangedAnnotations,
        List<Guid> ChangedCellCounts,
        List<Guid> CellCountGroups,
        List<Guid> ChangedGroups,
        List<Guid> ChangedCellCountGroups);

    // Newest entry first, so a row changed twice in one change goes back to
    // how it was before the first. Annotations - which can be 20,000 - go
    // back in bulk, with their history added to history; everything else is
    // added to the context, and the caller's save writes its history.
    private static async Task<PutBack> PutBackAsync(AnnotationDbContext db, Guid changeSetId, List<HistoryEntry> entries, List<HistoryEntry> history)
    {
        var back = new PutBack([], [], [], [], [], [], [], [], []);
        // A row put back and deleted again since belongs to that later delete -
        // bringing it back here would undo it.
        var later = (await db.HistoryEntries
            .Where(e => e.ChangeSetId == changeSetId && e.Op == HistoryOp.Delete && db.HistoryEntries.Any(l =>
                l.CollectionId == e.CollectionId && l.Entity == e.Entity && l.EntityId == e.EntityId && l.Id > e.Id && l.Op != HistoryOp.Update))
            .Select(e => e.Id)
            .ToListAsync()).ToHashSet();
        var deletes = entries
            .Where(e => !later.Contains(e.Id))
            .Where(e => e.Op == HistoryOp.Delete && (e.Before is not null || e.Entity == HistoryLog.Annotation))
            .GroupBy(e => (e.Entity, e.EntityId)).Select(g => g.First())
            .ToList();
        List<HistoryEntry> Deleted(string entity) => deletes.Where(e => e.Entity == entity).ToList();

        // Groups first, and saved, so annotations coming back can go in them.
        var groups = Deleted(HistoryLog.Group);
        var groupIds = groups.Select(e => e.EntityId).ToList();
        var liveGroups = await db.AnnotationGroups.Where(g => groupIds.Contains(g.Id)).Select(g => g.Id).ToListAsync();
        foreach (var entry in groups.Where(e => !liveGroups.Contains(e.EntityId)))
        {
            db.AnnotationGroups.Add(HistoryLog.Rebuild<AnnotationGroup>(db, entry.Before!));
            back.Groups.Add(entry.EntityId);
        }
        var countGroups = Deleted(HistoryLog.CellCountGroup);
        var countGroupIds = countGroups.Select(e => e.EntityId).ToList();
        var liveCountGroups = await db.CellCountGroups.Where(g => countGroupIds.Contains(g.Id)).Select(g => g.Id).ToListAsync();
        foreach (var entry in countGroups.Where(e => !liveCountGroups.Contains(e.EntityId)))
        {
            db.CellCountGroups.Add(HistoryLog.Rebuild<CellCountGroup>(db, entry.Before!));
            back.CellCountGroups.Add(entry.EntityId);
        }
        await db.SaveChangesAsync();

        await PutBackAnnotationsAsync(db, changeSetId, Deleted(HistoryLog.Annotation), back, history);

        var counts = Deleted(HistoryLog.CellCount);
        var countIds = counts.Select(e => e.EntityId).ToList();
        var liveCounts = await db.CellCounts.Where(c => countIds.Contains(c.Id)).Select(c => c.Id).ToListAsync();
        foreach (var entry in counts.Where(e => !liveCounts.Contains(e.EntityId)))
        {
            var count = HistoryLog.Rebuild<CellCount>(db, entry.Before!);
            count.GroupId = await CellCountGroupNowAsync(db, count.GroupId);
            db.CellCounts.Add(count);
            back.CellCounts.Add(entry.EntityId);
        }
        // Only with its count - one that's still gone has nothing to go on.
        foreach (var entry in Deleted(HistoryLog.RegionOfInterest))
        {
            var region = HistoryLog.Rebuild<RegionOfInterest>(db, entry.Before!);
            if (back.CellCounts.Contains(region.CellCountId) && await db.RegionsOfInterest.FindAsync(entry.EntityId) is null)
                db.RegionsOfInterest.Add(region);
        }
        var adjustments = Deleted(HistoryLog.ImageAdjustment);
        var adjustmentIds = adjustments.Select(e => e.EntityId).ToList();
        var liveAdjustments = await db.ImageAdjustments.Where(a => adjustmentIds.Contains(a.ImageAdjustmentId)).Select(a => a.ImageAdjustmentId)
            .Concat(db.UserPresets.Where(p => adjustmentIds.Contains(p.ImageAdjustmentId)).Select(p => p.ImageAdjustmentId))
            .ToListAsync();
        // Deleted when people's own presets were in their collections - it goes
        // back with the rest of theirs, on every slide.
        var ownerId = adjustments.Count == 0 ? null : await db.Collections.IgnoreQueryFilters()
            .Where(c => c.CollectionId == adjustments[0].CollectionId && c.Kind == CollectionKind.Personal)
            .Select(c => c.UserId)
            .FirstOrDefaultAsync();
        foreach (var entry in adjustments.Where(e => !liveAdjustments.Contains(e.EntityId)))
        {
            var adjustment = HistoryLog.Rebuild<ImageAdjustments.ImageAdjustments>(db, entry.Before!);
            if (ownerId is null) db.ImageAdjustments.Add(adjustment);
            else
                db.UserPresets.Add(new UserPreset
                {
                    ImageAdjustmentId = adjustment.ImageAdjustmentId,
                    UserId = ownerId,
                    AdjustmentName = adjustment.AdjustmentName,
                    Adjustments = adjustment.Adjustments,
                    Created = adjustment.Created,
                });
            back.ImageAdjustments.Add(adjustment);
        }

        await RevertAnnotationsAsync(db, entries.Where(e => e.Op == HistoryOp.Update && e.Entity == HistoryLog.Annotation).ToList(), back, history);

        // Anything else it changed - names, notes, a count's details - is a
        // handful of rows, so through the tracker.
        foreach (var entry in entries.Where(e => e.Op == HistoryOp.Update && e.Entity != HistoryLog.Annotation))
        {
            object? live = entry.Entity switch
            {
                HistoryLog.Group => await db.AnnotationGroups.FindAsync(entry.EntityId),
                HistoryLog.CellCountGroup => await db.CellCountGroups.FindAsync(entry.EntityId),
                HistoryLog.CellCount => await db.CellCounts.FindAsync(entry.EntityId),
                HistoryLog.ImageAdjustment => await db.ImageAdjustments.FindAsync(entry.EntityId),
                _ => null,
            };
            // One with the same id in another collection isn't the row this changed.
            if (live is null || (Guid)db.Entry(live).Property(nameof(HistoryEntry.CollectionId)).CurrentValue! != entry.CollectionId) continue;
            // A group a count went back to may have gone since.
            Dictionary<Guid, Guid?> groupsNow = [];
            if (live is CellCount && HistoryLog.Reverted(entry, c => db.Entry(live).Property(c).CurrentValue, c => db.Entry(live).Property(c).Metadata.ClrType)
                    .GetValueOrDefault(nameof(CellCount.GroupId)) is Guid wanted)
                groupsNow[wanted] = await CellCountGroupNowAsync(db, wanted);
            object? Adjust(string column, object? was) =>
                column == nameof(CellCount.GroupId) && was is Guid group && groupsNow.TryGetValue(group, out var now) ? now : was;
            if (!HistoryLog.Revert(db.Entry(live), entry, Adjust)) continue;
            var (came, went) = live switch
            {
                CellCount => (back.CellCounts, back.ChangedCellCounts),
                AnnotationGroup => (back.Groups, back.ChangedGroups),
                CellCountGroup => (back.CellCountGroups, back.ChangedCellCountGroups),
                _ => ([], []),
            };
            if (!came.Contains(entry.EntityId)) went.Add(entry.EntityId);
        }
        return back;
    }

    // Deleted annotations that aren't back yet, back in the group they were
    // in - or where that group went.
    private static async Task PutBackAnnotationsAsync(AnnotationDbContext db, Guid changeSetId, List<HistoryEntry> deletes, PutBack back, List<HistoryEntry> history)
    {
        if (deletes.Count == 0) return;
        if (HistoryLog.IsPostgres(db))
        {
            var groupNow = new Dictionary<Guid, Guid?>();
            var wasIn = await db.Database.SqlQueryRaw<Guid>("""
                SELECT DISTINCT ("Before" ->> 'GroupId')::uuid AS "Value" FROM history."Entries"
                WHERE "ChangeSetId" = {0} AND "Entity" = 'annotation' AND "Op" = 'Delete' AND "Before" ->> 'GroupId' IS NOT NULL
                """, changeSetId).ToListAsync();
            foreach (var group in wasIn) groupNow[group] = await GroupNowAsync(db, group);

            // Straight from the entries, in the database - no 20,000 rows of
            // GeoJSON through here and back.
            var connection = (NpgsqlConnection)db.Database.GetDbConnection();
            await using var command = connection.CreateCommand();
            command.Transaction = (NpgsqlTransaction)db.Database.CurrentTransaction!.GetDbTransaction();
            // Only the ones that aren't back already. A change deletes a row
            // once, so there's one entry for each. Two people putting the same
            // change back at once both get past NOT EXISTS - ON CONFLICT lets
            // the second find nothing left to add.
            command.CommandText = $$"""
                INSERT INTO "Annotations"
                SELECT (jsonb_populate_record(NULL::"Annotations", e."Before" || jsonb_build_object('GroupId', g.now) || {{NameCatchUp.KnownNameSql}})).*
                FROM history."Entries" e
                LEFT JOIN unnest(@was, @now) AS g(was, now) ON g.was = (e."Before" ->> 'GroupId')::uuid
                WHERE e."ChangeSetId" = @changeSet AND e."Entity" = 'annotation' AND e."Op" = 'Delete'
                  AND NOT EXISTS (SELECT 1 FROM "Annotations" a WHERE a."Id" = e."EntityId")
                  AND NOT EXISTS (SELECT 1 FROM history."Entries" l
                      WHERE l."CollectionId" = e."CollectionId" AND l."Entity" = e."Entity" AND l."EntityId" = e."EntityId"
                        AND l."Id" > e."Id" AND l."Op" <> 'Update')
                ON CONFLICT ("Id") DO NOTHING
                RETURNING "Id"
                """;
            command.Parameters.Add(new NpgsqlParameter("changeSet", NpgsqlDbType.Uuid) { Value = changeSetId });
            command.Parameters.Add(new NpgsqlParameter("was", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = groupNow.Keys.ToArray() });
            command.Parameters.Add(new NpgsqlParameter("now", NpgsqlDbType.Array | NpgsqlDbType.Uuid) { Value = groupNow.Values.Select(v => v is { } g ? (object)g : DBNull.Value).ToArray() });
            await using var reader = await command.ExecuteReaderAsync();
            while (await reader.ReadAsync()) back.Annotations.Add(reader.GetGuid(0));
            history.AddRange(back.Annotations.Select(a => HistoryLog.Created(db, HistoryLog.Annotation, a)));
            return;
        }

        var ids = deletes.Select(e => e.EntityId).ToList();
        var live = (await db.Annotations.Where(a => ids.Contains(a.Id)).Select(a => a.Id).ToListAsync()).ToHashSet();
        foreach (var entry in deletes.Where(e => !live.Contains(e.EntityId)))
        {
            var annotation = HistoryLog.Rebuild<Annotation>(db, entry.Before!);
            annotation.GroupId = await GroupNowAsync(db, annotation.GroupId);
            db.Annotations.Add(annotation);
            back.Annotations.Add(annotation.Id);
        }
        await db.SaveChangesAsync();
    }

    // Columns a change took annotations off, put back - in a few statements,
    // one for each set of values going back, rather than one per row.
    private static async Task RevertAnnotationsAsync(AnnotationDbContext db, List<HistoryEntry> updates, PutBack back, List<HistoryEntry> history)
    {
        if (updates.Count == 0) return;
        var ids = updates.Select(e => e.EntityId).Distinct().ToList();
        var collectionId = updates[0].CollectionId;
        var now = (await AnnotationState.ReadAsync(db.Annotations.Where(a => a.CollectionId == collectionId && ids.Contains(a.Id)))).ToDictionary(a => a.Id, a => a.Columns());
        var was = now.ToDictionary(a => a.Key, a => new Dictionary<string, object?>(a.Value));
        // Slices are put back together, below.
        Type? TypeOf(string column) => EditConflicts.AnnotationSlices.Contains(column) ? null : AnnotationState.TypeOf(db, column);

        foreach (var entry in updates)
        {
            if (!now.TryGetValue(entry.EntityId, out var columns)) continue;
            foreach (var (column, value) in HistoryLog.Reverted(entry, c => columns[c], TypeOf))
                columns[column] = column == nameof(Annotation.GroupId) && value is Guid group ? await GroupNowAsync(db, group) : value;
        }
        foreach (var moved in updates.Where(MovesSlices).GroupBy(e => e.EntityId))
        {
            if (!now.TryGetValue(moved.Key, out var columns)) continue;
            var here = new SliceRange((int?)columns[nameof(Annotation.SliceFrom)], (int?)columns[nameof(Annotation.SliceTo)]);
            if (await SlicesBeforeAsync(db, moved.ToList(), here) is not { } before) continue;
            columns[nameof(Annotation.SliceFrom)] = before.SliceFrom;
            columns[nameof(Annotation.SliceTo)] = before.SliceTo;
        }

        var changes = now
            .Select(a => (Id: a.Key, Changes: a.Value.Where(c => !Equals(c.Value, was[a.Key][c.Key])).ToDictionary(c => c.Key, c => c.Value)))
            .Where(a => a.Changes.Count > 0)
            .ToList();
        foreach (var batch in changes.GroupBy(a => JsonSerializer.Serialize(a.Changes.OrderBy(c => c.Key))))
        {
            var rows = batch.Select(a => a.Id).ToList();
            var set = batch.First().Changes;
            await db.Annotations.Where(a => rows.Contains(a.Id)).ExecuteUpdateAsync(s =>
            {
                foreach (var (column, value) in set) AnnotationState.Set(s, column, value);
            });
        }
        foreach (var (id, set) in changes)
        {
            history.Add(HistoryLog.Updated(db, HistoryLog.Annotation, id,
                set.ToDictionary(c => c.Key, c => (was[id][c.Key], c.Value)))!);
            if (!back.Annotations.Contains(id)) back.ChangedAnnotations.Add(id);
        }
    }

    private static bool MovesSlices(HistoryEntry update)
    {
        if (update.After is null) return false;
        using var after = JsonDocument.Parse(update.After);
        return after.RootElement.EnumerateObject().Any(c => EditConflicts.AnnotationSlices.Contains(c.Name));
    }

    // The slices an annotation was on before a change moved it - or null if it's
    // moved again since, so stays where it is. The two ends are one value: an
    // entry only has the end that changed, and undoing that on its own once the
    // other has moved could leave slices 4 to 2, or a first with no last. So what
    // the whole range was, either side of the change, comes from walking back.
    private static async Task<SliceRange?> SlicesBeforeAsync(AnnotationDbContext db, List<HistoryEntry> moves, SliceRange here)
    {
        var (first, last) = (moves.Min(e => e.Id), moves.Max(e => e.Id));
        var (collectionId, id) = (moves[0].CollectionId, moves[0].EntityId);
        var since = await db.HistoryEntries.AsNoTracking()
            .Where(e => e.CollectionId == collectionId && e.Entity == HistoryLog.Annotation && e.EntityId == id && e.Id >= first)
            .OrderByDescending(e => e.Id)
            .ToListAsync();

        SliceRange? At(IEnumerable<HistoryEntry> undoing)
        {
            var walked = ItemHistory.WalkBack(undoing);
            if (walked.Absent) return null;
            int? End(string column, int? now) =>
                walked.Columns.TryGetValue(column, out var value) ? (int?)HistoryLog.ValueOf(value, typeof(int?)) : walked.Whole ? null : now;
            return new SliceRange(End(nameof(Annotation.SliceFrom), here.SliceFrom), End(nameof(Annotation.SliceTo), here.SliceTo));
        }
        return At(since.Where(e => e.Id > last)) == here ? At(since) : null;
    }

    // The same as GroupNowAsync, for cell counts.
    public static async Task<Guid?> CellCountGroupNowAsync(AnnotationDbContext db, Guid? groupId)
    {
        for (var hops = 0; groupId is { } id && hops < 20; hops++)
        {
            if (db.CellCountGroups.Local.Any(g => g.Id == id) || await db.CellCountGroups.AnyAsync(g => g.Id == id)) return id;
            var deleted = await db.HistoryEntries
                .Where(e => e.Entity == HistoryLog.CellCountGroup && e.EntityId == id && e.Op == HistoryOp.Delete)
                .OrderByDescending(e => e.Id)
                .FirstOrDefaultAsync();
            groupId = deleted is null ? null : HistoryLog.MergedInto(deleted);
        }
        return null;
    }

    // Where an annotation's group is now: the same one if it's still here,
    // the one it was merged into if it was merged (and so on, if that was
    // merged too), otherwise none.
    public static async Task<Guid?> GroupNowAsync(AnnotationDbContext db, Guid? groupId)
    {
        for (var hops = 0; groupId is { } id && hops < 20; hops++)
        {
            if (db.AnnotationGroups.Local.Any(g => g.Id == id) || await db.AnnotationGroups.AnyAsync(g => g.Id == id)) return id;
            var deleted = await db.HistoryEntries
                .Where(e => e.Entity == HistoryLog.Group && e.EntityId == id && e.Op == HistoryOp.Delete)
                .OrderByDescending(e => e.Id)
                .FirstOrDefaultAsync();
            groupId = deleted is null ? null : HistoryLog.MergedInto(deleted);
        }
        return null;
    }
}
