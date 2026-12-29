using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using AnnotationStore.Annotations;
using AnnotationStore.CellCounts;
using AnnotationStore.Collections;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.ChangeTracking;
using Microsoft.EntityFrameworkCore.Storage;
using Npgsql;
using NpgsqlTypes;

namespace AnnotationStore.History;

// Writes the history for every save, from what EF is about to change, so no
// endpoint has to remember to. Bulk changes to annotations - up to 20,000 at
// a time - go through AnnotationBulk instead, which writes its own. The only
// code that touches the history tables, along with the rest of History/.
public static class HistoryLog
{
    public const string Annotation = "annotation";
    public const string Group = "group";
    public const string CellCountGroup = "cellCountGroup";
    public const string CellCount = "cellCount";
    public const string RegionOfInterest = "regionOfInterest";
    public const string ImageAdjustment = "imageAdjustment";
    public const string Collection = "collection";
    public const string Member = "member";
    public const string Invite = "invite";
    public const string SlideTag = "slideTag";

    // The rows that are versioned. Collections aren't on the list - deleting
    // one hides it (Collections.Deleted) and is logged by hand, see
    // CollectionDeletedAsync - but their settings are logged, see Settings.
    public static readonly IReadOnlyDictionary<Type, string> Entities = new Dictionary<Type, string>
    {
        [typeof(Annotation)] = Annotation,
        [typeof(AnnotationGroup)] = Group,
        [typeof(CellCounts.CellCountGroup)] = CellCountGroup,
        [typeof(CellCount)] = CellCount,
        [typeof(RegionOfInterest)] = RegionOfInterest,
        [typeof(ImageAdjustments.ImageAdjustments)] = ImageAdjustment,
        [typeof(SlideTags.SlideTag)] = SlideTag,
    };

    // What a collection's called and who can see or change it, and which of
    // its columns are logged. Only ever a record of who did what: none of it
    // is put back, or rolled back with the rest, since putting back an old
    // change must never let someone in again. A link's code isn't a column
    // here - it's the only secret there is, and anyone who can look at the
    // collection can read its history.
    private static readonly IReadOnlyDictionary<Type, (string Entity, string[] Columns)> Settings = new Dictionary<Type, (string, string[])>
    {
        [typeof(Collections.Collections)] = (Collection,
            [nameof(Collections.Collections.CollectionName), nameof(Collections.Collections.Shared), nameof(Collections.Collections.Ended)]),
        [typeof(CollectionMember)] = (Member, [nameof(CollectionMember.Role)]),
        [typeof(CollectionInvite)] = (Invite, [nameof(CollectionInvite.Role), nameof(CollectionInvite.Expires), nameof(CollectionInvite.Stopped)]),
    };

    // Who a membership is, kept with it joining or going, as its row won't be
    // there to say.
    private static readonly string[] MemberNamed = [nameof(CollectionMember.UserId), nameof(CollectionMember.DisplayName)];

    // Only what's in an entry about settings, rather than the work.
    public static bool IsSetting(string entity, HistoryOp op) =>
        entity is Member or Invite || (entity == Collection && op == HistoryOp.Update);

    // The same, for a query.
    public static IQueryable<HistoryEntry> WithoutSettings(this IQueryable<HistoryEntry> entries) =>
        entries.Where(e => e.Entity != Member && e.Entity != Invite && !(e.Entity == Collection && e.Op == HistoryOp.Update));

    // Members and invites aren't keyed by a guid, and an invite's key is its
    // code, so what they're logged under is made from it and can't be turned
    // back into it.
    public static Guid SettingId(Guid collectionId, string key) =>
        new(SHA256.HashData(Encoding.UTF8.GetBytes($"{collectionId}:{key}")).AsSpan(0, 16));

    // Worked out from other columns and stamped when a list first needs them
    // (CellCountSummary) - not a change anyone made.
    private static readonly HashSet<string> Derived = ["ColourCountsJson", "PlacedByCountsJson"];

    // Column names as they are, so a row's JSON matches Postgres' to_jsonb
    // of it - the migration that moved soft-deleted rows here used that.
    private static readonly JsonSerializerOptions Json = new();

    private const string Postgres = "Npgsql.EntityFrameworkCore.PostgreSQL";

    // What this save is about to do to versioned rows, as history - called
    // by AnnotationDbContext before every save, which writes them after.
    // Anything versioned changing without a change set is a bug, so it
    // throws rather than saving a change nobody can see or put back.
    public static List<HistoryEntry> Capture(AnnotationDbContext db)
    {
        var captured = new List<HistoryEntry>();
        db.ChangeTracker.DetectChanges();
        foreach (var entry in db.ChangeTracker.Entries().ToList())
        {
            if (Settings.TryGetValue(entry.Entity.GetType(), out var setting))
            {
                if (SettingChanged(db, entry, setting.Columns) is { } change)
                    captured.Add(InChangeSet(db, change, setting.Entity, SettingIdOf(entry)));
                continue;
            }
            if (!Entities.TryGetValue(entry.Entity.GetType(), out var entity)) continue;
            var logged = entry.State switch
            {
                EntityState.Added => new HistoryEntry { Op = HistoryOp.Create },
                EntityState.Modified => Changed(entry),
                EntityState.Deleted => new HistoryEntry
                {
                    Op = HistoryOp.Delete,
                    Before = Columns(entry.Properties.Select(p => (p.Metadata.Name, p.OriginalValue))),
                    After = db.DeleteNotes.TryGetValue(entry.Entity, out var note) ? JsonSerializer.Serialize(note, Json) : null,
                },
                _ => null,
            };
            if (logged is null) continue;
            var key = entry.Metadata.FindPrimaryKey()!.Properties[0].Name;
            captured.Add(InChangeSet(db, logged, entity, (Guid)entry.Property(key).CurrentValue!));
        }
        return captured;
    }

    // Made with its collection isn't a change to it, so a new collection and
    // the owner in it aren't logged.
    private static HistoryEntry? SettingChanged(AnnotationDbContext db, EntityEntry entry, string[] columns)
    {
        IEnumerable<(string, object?)> Values(IEnumerable<string> names, Func<PropertyEntry, object?> value) =>
            names.Select(n => (n, Plain(value(entry.Property(n)))));
        var named = entry.Entity is CollectionMember ? columns.Concat(MemberNamed) : columns;
        switch (entry.State)
        {
            case EntityState.Added when entry.Entity is not Collections.Collections && !IsNew(db, CollectionOf(entry)):
                return new HistoryEntry { Op = HistoryOp.Create, After = Columns(Values(named, p => p.CurrentValue)) };
            case EntityState.Deleted when entry.Entity is not Collections.Collections:
                return new HistoryEntry { Op = HistoryOp.Delete, Before = Columns(Values(named, p => p.OriginalValue)) };
            case EntityState.Modified:
                var changed = columns.Where(c => !Equals(entry.Property(c).OriginalValue, entry.Property(c).CurrentValue)).ToList();
                if (changed.Count == 0) return null;
                return new HistoryEntry
                {
                    Op = HistoryOp.Update,
                    Before = Columns(Values(changed, p => p.OriginalValue)),
                    After = Columns(Values(changed, p => p.CurrentValue)),
                };
            default:
                return null;
        }
    }

    // A role by name, so an entry reads the same if one's ever added.
    private static object? Plain(object? value) => value is Enum named ? named.ToString() : value;

    private static Guid CollectionOf(EntityEntry entry) => (Guid)entry.Property(nameof(CollectionMember.CollectionId)).CurrentValue!;

    private static bool IsNew(AnnotationDbContext db, Guid collectionId) =>
        db.ChangeTracker.Entries<Collections.Collections>().Any(c => c.State == EntityState.Added && c.Entity.CollectionId == collectionId);

    private static Guid SettingIdOf(EntityEntry entry) => entry.Entity switch
    {
        CollectionMember member => SettingId(member.CollectionId, member.UserId),
        CollectionInvite invite => SettingId(invite.CollectionId, invite.Code),
        _ => CollectionOf(entry),
    };

    // Straight into the table - on Postgres with COPY, since a bulk change can
    // be 20,000 rows of whole annotations. Same connection and transaction as
    // the change itself, so they can't end up apart.
    public static async Task WriteAsync(AnnotationDbContext db, IReadOnlyList<HistoryEntry> entries, CancellationToken cancellationToken = default)
    {
        if (entries.Count == 0) return;
        // Made a while ago, so this is a form that's still saving, say.
        if (db.JoinedChangeSet)
        {
            var (id, now) = (entries[0].ChangeSetId, DateTimeOffset.UtcNow);
            await db.ChangeSets.Where(c => c.Id == id).ExecuteUpdateAsync(s => s.SetProperty(c => c.LastAdded, now), cancellationToken);
        }
        entries = await FoldRepeatsAsync(db, entries, cancellationToken);
        if (entries.Count == 0) return;
        if (db.Database.ProviderName != Postgres)
        {
            db.HistoryEntries.AddRange(entries);
            await db.SaveWithoutHistoryAsync(cancellationToken);
            return;
        }
        var connection = (NpgsqlConnection)db.Database.GetDbConnection();
        await using var copy = await connection.BeginBinaryImportAsync(
            """COPY history."Entries" ("ChangeSetId", "CollectionId", "Entity", "EntityId", "Op", "Before", "After") FROM STDIN (FORMAT BINARY)""",
            cancellationToken);
        // Npgsql's 30s otherwise, whatever the context was given.
        if (db.Database.GetCommandTimeout() is { } seconds) copy.Timeout = TimeSpan.FromSeconds(seconds);
        foreach (var entry in entries)
        {
            await copy.StartRowAsync(cancellationToken);
            await copy.WriteAsync(entry.ChangeSetId, NpgsqlDbType.Uuid, cancellationToken);
            await copy.WriteAsync(entry.CollectionId, NpgsqlDbType.Uuid, cancellationToken);
            await copy.WriteAsync(entry.Entity, NpgsqlDbType.Text, cancellationToken);
            await copy.WriteAsync(entry.EntityId, NpgsqlDbType.Uuid, cancellationToken);
            await copy.WriteAsync(entry.Op.ToString(), NpgsqlDbType.Text, cancellationToken);
            await WriteJsonAsync(copy, entry.Before, cancellationToken);
            await WriteJsonAsync(copy, entry.After, cancellationToken);
        }
        await copy.CompleteAsync(cancellationToken);
    }

    // An edit form saves on every pause, all in one change set, so a second
    // update to a row in the same change set folds into the entry already
    // there rather than adding one: its before stays, the latest after wins.
    // A column that's ended up back where it started drops out, and an entry
    // left with none goes. One edit is one entry, however often it saved.
    // Only into the row's latest entry from anyone, and only if that's an
    // update. Nothing folds across a create or delete, or across someone
    // else's change - the entry would span it, and say you'd made it.
    // Nor into one a snapshot was taken after: the snapshot has the row as that
    // entry left it, and going back from it undoes the entries that follow. Nor
    // one that's in a version someone was sent, which can't change.
    // Two saves of the same row can't fold at once: each has already updated
    // the live row in this transaction, and Postgres holds that row until
    // the first commits.
    private static async Task<IReadOnlyList<HistoryEntry>> FoldRepeatsAsync(
        AnnotationDbContext db, IReadOnlyList<HistoryEntry> entries, CancellationToken cancellationToken)
    {
        var updates = entries.Where(e => e.Op == HistoryOp.Update).ToList();
        if (updates.Count == 0) return entries;
        // What writing them takes anyway, but before looking for a snapshot, so one
        // can't be taken in between (see Snapshots.TakeAsync).
        if (IsPostgres(db)) await db.Database.ExecuteSqlRawAsync("""LOCK TABLE history."Entries" IN ROW EXCLUSIVE MODE""", cancellationToken);
        var changeSetId = updates[0].ChangeSetId;
        var ids = updates.Select(e => e.EntityId).Distinct().ToList();
        var earlier = (await db.HistoryEntries
                .Where(e => e.ChangeSetId == changeSetId && ids.Contains(e.EntityId) && e.Op == HistoryOp.Update
                    && !db.HistoryEntries.Any(l => l.CollectionId == e.CollectionId && l.Entity == e.Entity
                        && l.EntityId == e.EntityId && l.Id > e.Id)
                    && !db.Snapshots.Any(s => s.CollectionId == e.CollectionId && s.UpToEntry >= e.Id)
                    && !db.SentVersions.Any(v => v.CollectionId == e.CollectionId && v.UpToEntry >= e.Id))
                .ToListAsync(cancellationToken))
            .ToDictionary(e => (e.Entity, e.EntityId));
        if (earlier.Count == 0) return entries;

        var fresh = new List<HistoryEntry>();
        foreach (var entry in entries)
        {
            if (entry.Op != HistoryOp.Update || !earlier.TryGetValue((entry.Entity, entry.EntityId), out var first))
            {
                fresh.Add(entry);
                continue;
            }
            var (before, after) = Fold(first.Before!, first.After!, entry.Before!, entry.After!);
            if (before is null) db.HistoryEntries.Remove(first);
            else (first.Before, first.After) = (before, after);
        }
        await db.SaveWithoutHistoryAsync(cancellationToken);
        return fresh;
    }

    // Two updates' columns as one, or nulls if it all ended where it began.
    public static (string? Before, string? After) Fold(string firstBefore, string firstAfter, string nextBefore, string nextAfter)
    {
        var before = JsonNode.Parse(firstBefore)!.AsObject();
        var after = JsonNode.Parse(firstAfter)!.AsObject();
        foreach (var (name, value) in JsonNode.Parse(nextBefore)!.AsObject())
            if (!before.ContainsKey(name)) before[name] = value?.DeepClone();
        foreach (var (name, value) in JsonNode.Parse(nextAfter)!.AsObject())
            after[name] = value?.DeepClone();
        foreach (var name in before.Select(c => c.Key).ToList())
        {
            if (!JsonNode.DeepEquals(before[name], after[name])) continue;
            before.Remove(name);
            after.Remove(name);
        }
        return before.Count == 0 ? (null, null) : (before.ToJsonString(Json), after.ToJsonString(Json));
    }

    // A transaction for a change to a collection - or none, if the caller already
    // has one going. Every write starts by holding the collection's row, before
    // any row in it, so no two of them can each be waiting for the other. Most
    // share it. Alone waits for every write that's part way through and holds up
    // new ones until it's done - for a rollback, which reads the whole collection
    // before it changes any of it, and anything else that can't have a row come
    // or go under it. Postgres only: SQLite in the tests runs one write at a time.
    public static async Task<IDbContextTransaction?> BeginAsync(
        AnnotationDbContext db, Guid collectionId, bool alone = false, CancellationToken cancellationToken = default)
    {
        if (db.Database.CurrentTransaction is not null) return null;
        var transaction = await db.Database.BeginTransactionAsync(cancellationToken);
        if (!IsPostgres(db)) return transaction;
        if (alone) await db.Database.ExecuteSqlAsync($"""SELECT 1 FROM "Collections" WHERE "CollectionId" = {collectionId} FOR UPDATE""", cancellationToken);
        else await db.Database.ExecuteSqlAsync($"""SELECT 1 FROM "Collections" WHERE "CollectionId" = {collectionId} FOR KEY SHARE""", cancellationToken);
        return transaction;
    }

    public static bool IsPostgres(AnnotationDbContext db) => db.Database.ProviderName == Postgres;

    public static HistoryEntry Created(AnnotationDbContext db, string entity, Guid id) =>
        InChangeSet(db, new HistoryEntry { Op = HistoryOp.Create }, entity, id);

    // Every column of a row that's going, from the row itself.
    public static HistoryEntry Deleted<T>(AnnotationDbContext db, T row, Guid id) where T : class
    {
        var type = db.Model.FindEntityType(typeof(T))!;
        var before = Columns(type.GetProperties().Where(p => p.PropertyInfo is not null).Select(p => (p.Name, p.PropertyInfo!.GetValue(row))));
        return InChangeSet(db, new HistoryEntry { Op = HistoryOp.Delete, Before = before }, Entities[typeof(T)], id);
    }

    // Just what changed - nothing if nothing did.
    public static HistoryEntry? Updated(AnnotationDbContext db, string entity, Guid id, IReadOnlyDictionary<string, (object? Before, object? After)> columns)
    {
        var changed = columns.Where(c => !Equals(c.Value.Before, c.Value.After)).ToList();
        if (changed.Count == 0) return null;
        return InChangeSet(db, new HistoryEntry
        {
            Op = HistoryOp.Update,
            Before = Columns(changed.Select(c => (c.Key, c.Value.Before))),
            After = Columns(changed.Select(c => (c.Key, c.Value.After))),
        }, entity, id);
    }

    // A deleted collection stays in its table, hidden, so the tracker never
    // sees a delete for it.
    public static Task CollectionDeletedAsync(AnnotationDbContext db, Guid collectionId) =>
        WriteAsync(db, [InChangeSet(db, new HistoryEntry { Op = HistoryOp.Delete }, Collection, collectionId)]);

    public static HistoryEntry CollectionRestored(AnnotationDbContext db, Guid collectionId) =>
        Created(db, Collection, collectionId);

    // The row a delete took, as it was - every column, ready to add back.
    public static T Rebuild<T>(AnnotationDbContext db, string before) where T : class, new()
    {
        var type = db.Model.FindEntityType(typeof(T))!;
        var row = new T();
        using var document = JsonDocument.Parse(before);
        foreach (var property in type.GetProperties())
            if (property.PropertyInfo is { } info && document.RootElement.TryGetProperty(property.Name, out var value))
                info.SetValue(row, value.Deserialize(property.ClrType, Json));
        return row;
    }

    public static object? ValueOf(JsonElement value, Type type) => value.Deserialize(type, Json);

    // What an update would go back to: for each column it changed that's
    // still what it changed it to, the value from before. A column changed
    // again since is left out, so a later edit is never undone. now gives
    // a column's value now; types its type, or null for one to leave alone.
    public static Dictionary<string, object?> Reverted(HistoryEntry update, Func<string, object?> now, Func<string, Type?> types)
    {
        var back = new Dictionary<string, object?>();
        if (update.Before is null || update.After is null) return back;
        using var before = JsonDocument.Parse(update.Before);
        using var after = JsonDocument.Parse(update.After);
        foreach (var column in after.RootElement.EnumerateObject())
        {
            if (types(column.Name) is not { } type) continue;
            if (!Equals(now(column.Name), column.Value.Deserialize(type, Json))) continue;
            if (before.RootElement.TryGetProperty(column.Name, out var was)) back[column.Name] = was.Deserialize(type, Json);
        }
        return back;
    }

    // The same, onto a tracked row - the save then logs it.
    public static bool Revert(EntityEntry live, HistoryEntry update, Func<string, object?, object?>? adjust = null)
    {
        var back = Reverted(update, name => live.Property(name).CurrentValue, name => live.Property(name).Metadata.ClrType);
        var changed = false;
        foreach (var (name, was) in back)
        {
            var value = adjust is null ? was : adjust(name, was);
            if (Equals(value, live.Property(name).CurrentValue)) continue;
            live.Property(name).CurrentValue = value;
            changed = true;
        }
        return changed;
    }

    public static Guid? MergedInto(HistoryEntry delete)
    {
        if (delete.After is null) return null;
        using var after = JsonDocument.Parse(delete.After);
        return after.RootElement.TryGetProperty(nameof(MergedInto), out var into) ? into.GetGuid() : null;
    }

    private static HistoryEntry? Changed(EntityEntry entry)
    {
        var changed = entry.Properties
            .Where(p => p.IsModified && !Derived.Contains(p.Metadata.Name) && !Equals(p.OriginalValue, p.CurrentValue))
            .ToList();
        if (changed.Count == 0) return null;
        return new HistoryEntry
        {
            Op = HistoryOp.Update,
            Before = Columns(changed.Select(p => (p.Metadata.Name, p.OriginalValue))),
            After = Columns(changed.Select(p => (p.Metadata.Name, p.CurrentValue))),
        };
    }

    private static HistoryEntry InChangeSet(AnnotationDbContext db, HistoryEntry entry, string entity, Guid id)
    {
        var changeSet = db.CurrentChangeSet
            ?? throw new InvalidOperationException($"A {entity} changed outside a change set - call ChangeSetAsync first");
        entry.ChangeSetId = changeSet.Id;
        entry.CollectionId = changeSet.CollectionId;
        entry.Entity = entity;
        entry.EntityId = id;
        return entry;
    }

    private static string Columns(IEnumerable<(string Name, object? Value)> columns) =>
        JsonSerializer.Serialize(columns.ToDictionary(c => c.Name, c => c.Value), Json);

    private static async Task WriteJsonAsync(NpgsqlBinaryImporter copy, string? json, CancellationToken cancellationToken)
    {
        if (json is null) await copy.WriteNullAsync(cancellationToken);
        else await copy.WriteAsync(json, NpgsqlDbType.Jsonb, cancellationToken);
    }
}
