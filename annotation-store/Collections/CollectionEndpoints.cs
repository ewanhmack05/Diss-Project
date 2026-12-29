using System.Text.Json;
using System.Security.Claims;
using System.Security.Cryptography;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.CellCounts;
using AnnotationStore.Conflicts;
using AnnotationStore.History;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.Collections;

public record MemberView(string UserId, string DisplayName, CollectionRole Role);

// A collection as the signed-in user sees it - their own role, and who else
// is in it. The counts and LastAdded are only filled in by GET /collections,
// for the viewer's Collections tab.
public record CollectionView(
    Guid CollectionId,
    string SlideId,
    string CollectionName,
    DateTimeOffset Created,
    string OwnerId,
    CollectionKind Kind,
    DateTimeOffset? Ended,
    bool Shared,
    CollectionRole MyRole,
    IReadOnlyList<MemberView> Members,
    int AnnotationCount = 0,
    int CellCountCount = 0,
    DateTimeOffset? LastAdded = null,
    // How many editors an edit link lets in before others join view only - see SessionSize.
    int MaxEditors = SessionSize.DefaultMaxEditors,
    // What happens when two people change the same thing - see Conflicts/EditConflicts.cs.
    EditPolicy EditPolicy = EditPolicy.LastWriteWins,
    // The host can see what everyone in it has viewed - see ViewedAreas/ViewedAreas.cs.
    bool HostSeesViewed = false);

// MaxEditors, EditPolicy and HostSeesViewed are for POST /sessions only - see
// SessionSize, Conflicts/EditConflicts.cs and ViewedAreas/ViewedAreas.cs. Null
// is the default.
public record EnsureRequest(string SlideId, string? CollectionName = null, int? MaxEditors = null, EditPolicy? EditPolicy = null, bool HostSeesViewed = false);

public record RenameRequest(string CollectionName);

public record SharingRequest(bool Shared);

// A GeoJSON import, already turned into rows by the viewer. Saved together,
// so it all goes in or none of it does.
public record ImportRequest(
    List<Annotation> Annotations,
    List<CellCount> CellCounts,
    List<ImportGroup>? Groups = null,
    ImportSource? Source = null,
    List<ImportCellCountGroup>? CellCountGroups = null);

// The same as ImportGroup, for cell counts.
public record ImportCellCountGroup(string Name, List<Guid> CellCountIds, string? Notes = null);

// Set when this is something sent in a message rather than a file - the change
// set then says where it came from. Rows says which row each new one was copied
// from, so its ids have to be ones in this request.
public record ImportSource(
    Guid MessageId,
    string FromUserId,
    string FromName,
    string Kind,
    string Name,
    Guid? CollectionId,
    string? SlideId,
    List<SourceRow>? Rows = null);

// Annotations from the file that were in a group, by its name. Goes into
// the collection's group of that name, made if there isn't one. Notes are
// added to the group's own.
public record ImportGroup(string Name, List<Guid> AnnotationIds, string? Notes = null);

// Groups is every group the import put something in, new or not.
public record ImportResult(List<Annotation> Annotations, List<CellCount> CellCounts, List<AnnotationGroup> Groups, List<CellCountGroup>? CellCountGroups = null);

public record ExportView(
    Guid CollectionId, string SlideId, string CollectionName, List<Annotation> Annotations, List<CellCount> CellCounts, List<AnnotationGroup> Groups, List<CellCountGroup> CellCountGroups);

public record MemberRequest(string DisplayName, CollectionRole Role);

public record InviteRequest(CollectionRole Role, int Hours);

public record InviteView(string Code, CollectionRole Role, DateTimeOffset Created, DateTimeOffset Expires);

// What someone who's been sent a link sees before joining. Status is
// "open", "expired", "stopped" (the host stopped the link) or "ended" (the
// session is over).
public record InvitePreview(
    string Code,
    Guid CollectionId,
    string SlideId,
    string CollectionName,
    string HostName,
    CollectionRole Role,
    DateTimeOffset Expires,
    string Status,
    bool AlreadyMember,
    IReadOnlyList<string> People,
    // What accepting would give you now - Viewer on an edit link once the
    // session's editors are full (see SessionSize).
    CollectionRole JoinsAs,
    // Joining lets the host see which parts of the slide you've viewed.
    bool HostSeesViewed);

// GET /invites/{code}/guest - see docs/guests.md. Status is the same as
// InvitePreview's.
public record GuestInvitePreview(
    Guid CollectionId, string SlideId, string CollectionName, string HostName, string Status, DateTimeOffset Expires);

// Just enough for the realtime hub to decide whether someone can join a
// session's room - see realtime-hub's SessionAccess.
public record MembershipView(Guid CollectionId, string SlideId, CollectionKind Kind, CollectionRole Role, DateTimeOffset? Ended);

// Every Annotation/CellCount/ImageAdjustments row belongs to exactly one
// collection. Everyone has their own per slide (personal), and can start
// sessions to work with others, who join through invite links. The user
// always comes from the token, never from the request.
public static class CollectionEndpoints
{
    // What a change set's What is when it's something sent in a message.
    public const string AddFromMessage = "add from message";

    private const int MaxSourceText = 300;

    // Null when it's fine. What's in it can't be checked against the message,
    // but it can be held to what this import is actually adding.
    private static string? SourceProblem(ImportSource source, ImportRequest request)
    {
        if (source.MessageId == Guid.Empty) return "source.messageId is required";
        if (string.IsNullOrWhiteSpace(source.FromUserId) || string.IsNullOrWhiteSpace(source.FromName)) return "source says who it's from";
        if (string.IsNullOrWhiteSpace(source.Kind) || string.IsNullOrWhiteSpace(source.Name)) return "source says what it is";
        if (new[] { source.FromUserId, source.FromName, source.Kind, source.Name, source.SlideId ?? "" }.Any(s => s.Length > MaxSourceText))
            return $"source's values are at most {MaxSourceText} characters";
        var annotations = request.Annotations.Select(a => a.Id).ToHashSet();
        var cellCounts = request.CellCounts.Select(c => c.Id).ToHashSet();
        foreach (var row in source.Rows ?? [])
        {
            var here = row.Entity switch
            {
                HistoryLog.Annotation => annotations.Contains(row.To),
                HistoryLog.CellCount => cellCounts.Contains(row.To),
                _ => false,
            };
            if (!here || row.From == Guid.Empty || row.To == Guid.Empty) return "source.rows has to be rows in this import";
        }
        return null;
    }

    // Null when they're all there, with nothing in them twice.
    private static string? ListsProblem(ImportRequest request)
    {
        if (request.Annotations is null || request.CellCounts is null) return "annotations and cellCounts have to be lists, and can be empty";
        if (request.Annotations.Any(a => a is null) || request.CellCounts.Any(c => c is null)
            || request.Groups?.Any(g => g?.Name is null || g.AnnotationIds is null) == true
            || request.CellCountGroups?.Any(g => g?.Name is null || g.CellCountIds is null) == true) return "something in one of the lists is missing";
        static bool Twice(IEnumerable<Guid> ids) => ids.Where(i => i != Guid.Empty).GroupBy(i => i).Any(g => g.Count() > 1);
        return Twice(request.Annotations.Select(a => a.Id)) || Twice(request.CellCounts.Select(c => c.Id))
            || Twice(request.CellCounts.Select(c => c.RegionOfInterest?.Id ?? Guid.Empty)) ? "two of these have the same id" : null;
    }

    // What an import already did, as it is now, or null if it did nothing.
    private static async Task<ImportResult?> ImportedAsync(AnnotationDbContext db, Guid changeSetId)
    {
        var did = await db.HistoryEntries.AsNoTracking().Where(e => e.ChangeSetId == changeSetId && e.Op != HistoryOp.Delete)
            .Select(e => new { e.Entity, e.EntityId }).ToListAsync();
        if (did.Count == 0) return null;
        List<Guid> Of(string entity) => did.Where(e => e.Entity == entity).Select(e => e.EntityId).ToList();
        var (annotations, counts, groups, countGroups) = (Of(HistoryLog.Annotation), Of(HistoryLog.CellCount), Of(HistoryLog.Group), Of(HistoryLog.CellCountGroup));
        return new ImportResult(
            await db.Annotations.AsNoTracking().Where(a => annotations.Contains(a.Id)).ToListAsync(),
            await db.CellCounts.AsNoTracking().Include(c => c.RegionOfInterest).Where(c => counts.Contains(c.Id)).ToListAsync(),
            // One it only put annotations in, without changing it, has no entry of its own.
            await db.AnnotationGroups.AsNoTracking().Where(g => groups.Contains(g.Id) || db.Annotations.Any(a => a.GroupId == g.Id && annotations.Contains(a.Id))).ToListAsync(),
            await db.CellCountGroups.AsNoTracking().Where(g => countGroups.Contains(g.Id) || db.CellCounts.Any(c => c.GroupId == g.Id && counts.Contains(c.Id))).ToListAsync());
    }

    // The collection's group of that name, made if there isn't one, for something
    // being added to it. Its notes get these the first time it's used. Null if it
    // can't be a name.
    public static async Task<AnnotationGroup?> GroupNamedAsync(AnnotationDbContext db, Guid collectionId, string name, string? notes, List<AnnotationGroup> used, DateTimeOffset now)
    {
        name = name.Trim();
        if (name.Length is 0 or > AnnotationGroupEndpoints.MaxNameLength) return null;
        var group = db.AnnotationGroups.Local.FirstOrDefault(g => g.CollectionId == collectionId && g.Name == name)
            ?? await db.AnnotationGroups.FirstOrDefaultAsync(g => g.CollectionId == collectionId && g.Name == name);
        if (group is null)
        {
            group = new AnnotationGroup { Id = Guid.NewGuid(), CollectionId = collectionId, Name = name, Created = now };
            db.AnnotationGroups.Add(group);
        }
        if (used.Contains(group)) return group;
        used.Add(group);
        if (notes is not null && !group.Notes.Contains(notes.Trim())) group.Notes = AnnotationGroupEndpoints.JoinNotes(group.Notes, notes);
        return group;
    }

    public static async Task<CellCountGroup?> CellCountGroupNamedAsync(AnnotationDbContext db, Guid collectionId, string name, string? notes, List<CellCountGroup> used, DateTimeOffset now)
    {
        name = name.Trim();
        if (name.Length is 0 or > AnnotationGroupEndpoints.MaxNameLength) return null;
        var group = db.CellCountGroups.Local.FirstOrDefault(g => g.CollectionId == collectionId && g.Name == name)
            ?? await db.CellCountGroups.FirstOrDefaultAsync(g => g.CollectionId == collectionId && g.Name == name);
        if (group is null)
        {
            group = new CellCountGroup { Id = Guid.NewGuid(), CollectionId = collectionId, Name = name, Created = now };
            db.CellCountGroups.Add(group);
        }
        if (used.Contains(group)) return group;
        used.Add(group);
        if (notes is not null && !group.Notes.Contains(notes.Trim())) group.Notes = AnnotationGroupEndpoints.JoinNotes(group.Notes, notes);
        return group;
    }

    // As much as messaging takes in one message, so whatever's sent can be added.
    // It takes about 12 times its size in memory while it's saved.
    public const long MaxImportBytes = 512L * 1024 * 1024;
    public const int MaxInviteHours = 24 * 7;

    public static void MapCollectionEndpoints(this WebApplication app)
    {
        // Every collection on this slide the user is in - their own first,
        // then sessions still going, newest first, then ended ones - and
        // last, anyone else's they've shared, by owner. Each with how many
        // annotations and cell counts it has, and when the last was added.
        // A guest only ever gets their own session, if it's on this slide.
        app.MapGet("/collections", async (string slideId, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            var guestSession = user.GuestSessionId();
            var onSlide = db.Collections.Where(c => c.SlideId == slideId);
            var collections = await (user.IsGuest()
                    ? onSlide.Where(c => c.CollectionId == guestSession && c.Kind == CollectionKind.Session)
                    : onSlide.VisibleTo(me))
                .Include(c => c.Members)
                .ToListAsync();

            var ids = collections.Select(c => c.CollectionId).ToList();
            var annotations = await db.Annotations
                .Where(a => ids.Contains(a.CollectionId))
                .GroupBy(a => a.CollectionId)
                .Select(g => new { Id = g.Key, Count = g.Count(), Last = g.Max(a => a.Created) })
                .ToDictionaryAsync(g => g.Id);
            var cellCounts = await db.CellCounts
                .Where(c => ids.Contains(c.CollectionId))
                .GroupBy(c => c.CollectionId)
                .Select(g => new { Id = g.Key, Count = g.Count(), Last = g.Max(c => c.Created) })
                .ToDictionaryAsync(g => g.Id);

            return Results.Ok(collections
                .OrderBy(c => c.Members.All(m => m.UserId != me) ? 3
                    : c.Kind == CollectionKind.Personal ? 0 : c.Ended is null ? 1 : 2)
                .ThenBy(c => c.Members.All(m => m.UserId != me) ? OwnerName(c) : "")
                .ThenByDescending(c => c.Created)
                .Select(c =>
                {
                    var a = annotations.GetValueOrDefault(c.CollectionId);
                    var cc = cellCounts.GetValueOrDefault(c.CollectionId);
                    DateTimeOffset? last = a is null ? cc?.Last : cc is null || a.Last > cc.Last ? a.Last : cc.Last;
                    return View(c, me) with
                    {
                        AnnotationCount = a?.Count ?? 0,
                        CellCountCount = cc?.Count ?? 0,
                        LastAdded = last,
                    };
                }));
        }).AllowGuests();

        // Everything in one collection in one go - for Scalar, curl or an
        // export. The viewer reads and writes through the flat endpoints.
        app.MapGet("/collections/{id:guid}", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Viewer) is { } denied) return denied;
            // Split - as one query it's a row for every member x annotation x
            // count x preset, each carrying the GeoJson and dots again.
            return Results.Ok(await db.Collections
                .AsNoTracking()
                .AsSplitQuery()
                .Include(c => c.Members)
                .Include(c => c.Annotations)
                .Include(c => c.CellCounts).ThenInclude(cc => cc.RegionOfInterest)
                .Include(c => c.ImageAdjustments)
                .FirstAsync(c => c.CollectionId == id));
        });

        // Just what a GeoJSON export needs - annotations, and counts with
        // their dots and ROI box - each its own query.
        app.MapGet("/collections/{id:guid}/export", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Viewer) is { } denied) return denied;
            var collection = await db.Collections.AsNoTracking().FirstAsync(c => c.CollectionId == id);
            var annotations = await db.Annotations.AsNoTracking()
                .Where(a => a.CollectionId == id)
                .OrderBy(a => a.Created)
                .ToListAsync();
            var cellCounts = await db.CellCounts.AsNoTracking()
                .Where(c => c.CollectionId == id)
                .Include(c => c.RegionOfInterest)
                .OrderBy(c => c.Created)
                .ToListAsync();
            var groups = await db.AnnotationGroups.AsNoTracking().Where(g => g.CollectionId == id).ToListAsync();
            var countGroups = await db.CellCountGroups.AsNoTracking().Where(g => g.CollectionId == id).ToListAsync();
            return Results.Ok(new ExportView(collection.CollectionId, collection.SlideId, collection.CollectionName, annotations, cellCounts, groups, countGroups));
        });

        // For the realtime hub, checking someone's allowed in a session's room.
        // A guest is a viewer of their own session, without being a member.
        app.MapGet("/collections/{id:guid}/membership", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (user.IsGuest())
            {
                if (await db.RoleAsync(id, user) is not { } guestRole) return Results.NotFound();
                var session = await db.Collections.FirstAsync(c => c.CollectionId == id);
                return Results.Ok(new MembershipView(session.CollectionId, session.SlideId, session.Kind, guestRole, session.Ended));
            }

            var me = user.UserId();
            var collection = await db.Collections.Include(c => c.Members).FirstOrDefaultAsync(c => c.CollectionId == id);
            var member = collection?.Members.FirstOrDefault(m => m.UserId == me);
            if (collection is null || member is null) return Results.NotFound();
            return Results.Ok(new MembershipView(collection.CollectionId, collection.SlideId, collection.Kind, member.Role, collection.Ended));
        }).AllowGuests();

        // Get-or-create the user's own collection for a slide - what the
        // viewer calls on load. Keeps their name up to date while it's there.
        app.MapPost("/collections/ensure", async (EnsureRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            Task<Collections?> Existing() => db.Collections
                .Include(c => c.Members)
                .FirstOrDefaultAsync(c => c.SlideId == request.SlideId && c.UserId == me && c.Kind == CollectionKind.Personal);
            var existing = await Existing();
            if (existing is not null)
            {
                var owner = existing.Members.FirstOrDefault(m => m.UserId == me);
                if (owner is not null && owner.DisplayName != user.DisplayName())
                {
                    owner.DisplayName = user.DisplayName();
                    await db.SaveChangesAsync();
                }
                return Results.Ok(View(existing, me));
            }

            try
            {
                var collection = await CreateAsync(db, user, request.SlideId, CollectionKind.Personal,
                    string.IsNullOrWhiteSpace(request.CollectionName) ? $"{user.DisplayName()}'s collection" : request.CollectionName);
                return Results.Created($"/collections/{collection.CollectionId}", View(collection, me));
            }
            catch (DbUpdateException)
            {
                // The viewer can ensure twice at once on its first load, and
                // the other one made it a moment ago - the unique index
                // turned this one down. Hand back theirs.
                db.ChangeTracker.Clear();
                if (await Existing() is not { } made) throw;
                return Results.Ok(View(made, me));
            }
        });

        // Plain create of a personal collection, for completeness - ensure is
        // the one the viewer uses.
        app.MapPost("/collections", async (EnsureRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            // Checked up front rather than caught off the unique index, so
            // this doesn't depend on Postgres' or SQLite's error shape.
            if (await db.Collections.AnyAsync(c => c.SlideId == request.SlideId && c.UserId == me && c.Kind == CollectionKind.Personal))
                return Results.Conflict("You already have a collection for this slide - use POST /collections/ensure instead.");

            var collection = await CreateAsync(db, user, request.SlideId, CollectionKind.Personal,
                string.IsNullOrWhiteSpace(request.CollectionName) ? $"{user.DisplayName()}'s collection" : request.CollectionName);
            return Results.Created($"/collections/{collection.CollectionId}", View(collection, me));
        });

        // Starts a session on a slide, hosted by the caller. Nobody else is in
        // it until they open an invite link.
        // One at a time per slide - a host who already has one that hasn't
        // ended gets a 409 with it, to go back into instead.
        app.MapPost("/sessions", async (EnsureRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            // Two at once would both find there isn't one. A lock rather than a
            // unique index, as older data can have more than one going.
            await using var transaction = await db.Database.BeginTransactionAsync();
            if (HistoryLog.IsPostgres(db))
                await db.Database.ExecuteSqlAsync($"SELECT pg_advisory_xact_lock(hashtextextended({$"session {me} {request.SlideId}"}, 0))");
            var existing = await db.Collections
                .Include(c => c.Members)
                .Where(c => c.SlideId == request.SlideId && c.UserId == me && c.Kind == CollectionKind.Session && c.Ended == null)
                .OrderByDescending(c => c.Created)
                .FirstOrDefaultAsync();
            if (existing is not null) return Results.Conflict(View(existing, me));
            var maxEditors = request.MaxEditors ?? SessionSize.DefaultMaxEditors;
            if (!SessionSize.IsValidMax(maxEditors))
                return Results.BadRequest($"MaxEditors has to be between {SessionSize.LeastMaxEditors} and {SessionSize.MostMaxEditors}");

            var collection = await CreateAsync(db, user, request.SlideId, CollectionKind.Session,
                string.IsNullOrWhiteSpace(request.CollectionName) ? $"{user.DisplayName()}'s session" : request.CollectionName, maxEditors,
                request.EditPolicy ?? EditPolicy.LastWriteWins, request.HostSeesViewed);
            await transaction.CommitAsync();
            return Results.Created($"/collections/{collection.CollectionId}", View(collection, user.UserId()));
        });

        app.MapPut("/collections/{id:guid}", async (Guid id, RenameRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            if (string.IsNullOrWhiteSpace(request.CollectionName)) return Results.BadRequest("A name is needed");
            var collection = await db.Collections.Include(c => c.Members).FirstAsync(c => c.CollectionId == id);
            var name = request.CollectionName.Trim();
            // Saving what's already there isn't a change, here or below.
            if (name == collection.CollectionName) return Results.Ok(View(collection, user.UserId()));
            if ((await db.ChangeSetAsync(http, id, user, "rename collection")).Problem is { } problem) return problem;
            collection.CollectionName = name;
            await db.SaveChangesAsync();
            return Results.Ok(View(collection, user.UserId()));
        });

        // Owner only, personal only. Lets anyone signed in look at it,
        // read-only, or stops them. A session has invite links for that.
        app.MapPut("/collections/{id:guid}/sharing", async (Guid id, SharingRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            var collection = await db.Collections.Include(c => c.Members).FirstAsync(c => c.CollectionId == id);
            if (collection.Kind != CollectionKind.Personal) return Results.BadRequest("Only a personal collection can be shared this way");
            if (collection.Shared == request.Shared) return Results.Ok(View(collection, user.UserId()));
            var what = request.Shared ? PeopleChanges.Share : PeopleChanges.StopSharing;
            if ((await db.ChangeSetAsync(http, id, user, what)).Problem is { } problem) return problem;
            collection.Shared = request.Shared;
            await db.SaveChangesAsync();
            return Results.Ok(View(collection, user.UserId()));
        });

        // Editors and the owner. Saves everything from a GeoJSON import in
        // one go, stamped the same way POST /annotations and /cellcounts are.
        app.MapPost("/collections/{id:guid}/import", [RequestSizeLimit(MaxImportBytes)] async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var (request, unread) = await BigUploads.ReadBodyAsync<ImportRequest>(http);
            if (request is null) return unread!;
            if (await db.RequireAsync(id, user, CollectionRole.Editor) is { } denied) return denied;
            if (ListsProblem(request) is { } lists) return Results.BadRequest(lists);
            if (request.Source is { } source && SourceProblem(source, request) is { } invalid) return Results.BadRequest(invalid);
            if ((request.Annotations.Select(SaveChecks.Problem).FirstOrDefault(p => p is not null)
                ?? request.CellCounts.Select(SaveChecks.Problem).FirstOrDefault(p => p is not null)) is { } bad) return Results.BadRequest(bad);
            if (await db.IdsTakenAsync(id, [.. request.Annotations.Select(a => a.Id), .. request.CellCounts.Select(c => c.Id),
                .. request.CellCounts.Select(c => c.RegionOfInterest?.Id ?? Guid.Empty)]) is { } taken) return taken;
            // With the change set, so an import that fails doesn't leave an empty one.
            await using var transaction = await HistoryLog.BeginAsync(db, id);
            var (changeSet, problem) = await db.ChangeSetAsync(http, id, user, request.Source is null ? "import" : AddFromMessage);
            if (problem is not null) return problem;
            // Sent again because the answer never arrived - so here it is.
            if (db.JoinedChangeSet && await ImportedAsync(db, changeSet!.Id) is { } done) return Results.Ok(done);
            var (annotationIds, countIds) = (request.Annotations.Select(a => a.Id).ToList(), request.CellCounts.Select(c => c.Id).ToList());
            if (await db.Annotations.AnyAsync(a => annotationIds.Contains(a.Id)) || await db.CellCounts.AnyAsync(c => countIds.Contains(c.Id)))
                return Results.Conflict("Some of these are in the collection already");
            if (request.Source is { } sent)
            {
                changeSet!.Source = JsonSerializer.Serialize(new ChangeSetSource(sent.MessageId, sent.FromUserId, sent.FromName, sent.Kind, sent.Name,
                    sent.CollectionId, sent.SlideId, request.Annotations.Count, request.CellCounts.Count));
                changeSet.SourceRows = sent.Rows is { Count: > 0 } ? JsonSerializer.Serialize(sent.Rows) : null;
            }
            var collection = await db.Collections.FirstAsync(c => c.CollectionId == id);
            var now = DateTimeOffset.UtcNow;

            foreach (var annotation in request.Annotations)
            {
                if (annotation.Id == Guid.Empty) annotation.Id = Guid.NewGuid();
                annotation.CollectionId = id;
                annotation.SlideId = collection.SlideId;
                annotation.Created = now;
                annotation.CreatedById = user.UserId();
                annotation.CreatedByName = user.DisplayName();
                annotation.GroupId = null;
            }
            foreach (var cellCount in request.CellCounts)
            {
                if (cellCount.Id == Guid.Empty) cellCount.Id = Guid.NewGuid();
                cellCount.CollectionId = id;
                cellCount.SlideId = collection.SlideId;
                cellCount.Created = now;
                cellCount.GroupId = null;
                CellCountSummary.Stamp(cellCount);
                cellCount.CreatedById = user.UserId();
                cellCount.CreatedByName = user.DisplayName();
                if (cellCount.RegionOfInterest is not null)
                {
                    if (cellCount.RegionOfInterest.Id == Guid.Empty) cellCount.RegionOfInterest.Id = Guid.NewGuid();
                    cellCount.RegionOfInterest.CellCountId = cellCount.Id;
                    cellCount.RegionOfInterest.Created = now;
                }
            }

            // Matched by name, so an export from one collection lands in the
            // same groups in another.
            var byId = request.Annotations.ToDictionary(a => a.Id);
            var used = new List<AnnotationGroup>();
            foreach (var wanted in request.Groups ?? [])
            {
                if (await GroupNamedAsync(db, id, wanted.Name, wanted.Notes, used, now) is not { } group) continue;
                foreach (var annotationId in wanted.AnnotationIds)
                    if (byId.TryGetValue(annotationId, out var annotation)) annotation.GroupId = group.Id;
            }

            var countsById = request.CellCounts.ToDictionary(c => c.Id);
            var usedCountGroups = new List<CellCountGroup>();
            foreach (var wanted in request.CellCountGroups ?? [])
            {
                if (await CellCountGroupNamedAsync(db, id, wanted.Name, wanted.Notes, usedCountGroups, now) is not { } group) continue;
                foreach (var countId in wanted.CellCountIds)
                    if (countsById.TryGetValue(countId, out var count)) count.GroupId = group.Id;
            }

            db.Annotations.AddRange(request.Annotations);
            db.CellCounts.AddRange(request.CellCounts);
            await db.SaveChangesAsync();
            await transaction!.CommitAsync();
            return Results.Ok(new ImportResult(request.Annotations, request.CellCounts, used, usedCountGroups));
        });

        // Owner only. Hides it and everything in it from everyone - what's
        // in it is left as it is, so restoring the change set brings the lot
        // back, people included. Its links stop and stay stopped. The one
        // thing that's hidden rather than removed - see Collections.Deleted.
        app.MapDelete("/collections/{id:guid}", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var role = await db.RoleAsync(id, user);
            if (role is null) return Results.NotFound();
            if (role != CollectionRole.Owner) return Results.Forbid();
            if ((await db.ChangeSetAsync(http, id, user, "delete collection")).Problem is { } problem) return problem;

            var collection = await db.Collections.Include(c => c.Invites).FirstAsync(c => c.CollectionId == id);
            await using var transaction = await HistoryLog.BeginAsync(db, id);
            collection.Deleted = DateTimeOffset.UtcNow;
            foreach (var invite in collection.Invites.Where(i => i.Stopped is null)) invite.Stopped = collection.Deleted;
            await db.SaveChangesAsync();
            await HistoryLog.CollectionDeletedAsync(db, id);
            await transaction!.CommitAsync();
            return Results.NoContent();
        });

        // Host only. Stops its links and makes it read-only for everyone - it
        // stays so people can look back at it.
        app.MapPost("/collections/{id:guid}/end", async (Guid id, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            var collection = await db.Collections.Include(c => c.Members).Include(c => c.Invites).FirstAsync(c => c.CollectionId == id);
            if (collection.Kind != CollectionKind.Session) return Results.BadRequest("Only a session can be ended");

            if ((await db.ChangeSetAsync(http, id, user, PeopleChanges.EndSession)).Problem is { } problem) return problem;

            var now = DateTimeOffset.UtcNow;
            collection.Ended = now;
            foreach (var invite in collection.Invites.Where(i => i.Stopped is null)) invite.Stopped = now;
            await db.SaveChangesAsync();
            return Results.Ok(View(collection, user.UserId()));
        });

        // Host only, sessions only. Changes someone's role - never to Owner,
        // and never the host's own. People are added through invite links.
        app.MapPut("/collections/{id:guid}/members/{userId}",
            async (Guid id, string userId, MemberRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
            {
                if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
                if (request.Role == CollectionRole.Owner) return Results.BadRequest("A collection has one owner");
                if (userId == user.UserId()) return Results.BadRequest("You're the owner already");
                if (!await IsSessionAsync(db, id)) return Results.BadRequest("Only a session can have other people in it");

                // Not limited by MaxEditors - that's only how many an edit
                // link lets in. The host can make anyone an editor.
                var member = await db.CollectionMembers.FindAsync(id, userId);
                if (member is null) return Results.NotFound();
                if (member.Role != request.Role
                    && (await db.ChangeSetAsync(http, id, user, PeopleChanges.ChangeRole)).Problem is { } problem) return problem;
                member.Role = request.Role;
                if (!string.IsNullOrWhiteSpace(request.DisplayName)) member.DisplayName = request.DisplayName;
                await db.SaveChangesAsync();

                var collection = await db.Collections.Include(c => c.Members).FirstAsync(c => c.CollectionId == id);
                return Results.Ok(View(collection, user.UserId()));
            });

        // The host taking someone out, or someone leaving. The host can't leave.
        // Whoever's taken out can come straight back with the link they joined by,
        // unless stopLink stops that as well.
        app.MapDelete("/collections/{id:guid}/members/{userId}",
            async (Guid id, string userId, bool? stopLink, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
            {
                var me = user.UserId();
                var myRole = await db.RoleAsync(id, user);
                if (myRole is null) return Results.NotFound();
                if (myRole != CollectionRole.Owner && (userId != me || stopLink == true)) return Results.Forbid();

                var member = await db.CollectionMembers.FindAsync(id, userId);
                if (member is null) return Results.NotFound();
                if (member.Role == CollectionRole.Owner) return Results.BadRequest("The owner can't be taken out");

                var what = userId == me ? PeopleChanges.Leave : PeopleChanges.Remove;
                if ((await db.ChangeSetAsync(http, id, user, what)).Problem is { } problem) return problem;
                db.CollectionMembers.Remove(member);
                if (stopLink == true)
                    foreach (var invite in await db.CollectionInvites.Where(i => i.CollectionId == id && i.Stopped == null).ToListAsync())
                        invite.Stopped = DateTimeOffset.UtcNow;
                await db.SaveChangesAsync();
                return Results.NoContent();
            });

        // Host only. Makes a new link - any earlier one stops, so there's only
        // ever one working link per session.
        app.MapPost("/collections/{id:guid}/invites", async (Guid id, InviteRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            if (!await IsSessionAsync(db, id)) return Results.BadRequest("Only a session can be joined");
            if (request.Role == CollectionRole.Owner) return Results.BadRequest("An invite can't make someone the host");
            if (request.Hours < 1 || request.Hours > MaxInviteHours)
                return Results.BadRequest($"Hours has to be between 1 and {MaxInviteHours}");

            if ((await db.ChangeSetAsync(http, id, user, PeopleChanges.MakeInvite)).Problem is { } problem) return problem;

            var now = DateTimeOffset.UtcNow;
            foreach (var old in await db.CollectionInvites.Where(i => i.CollectionId == id && i.Stopped == null).ToListAsync())
                old.Stopped = now;

            var invite = new CollectionInvite
            {
                Code = NewCode(),
                CollectionId = id,
                Role = request.Role,
                CreatedById = user.UserId(),
                Created = now,
                Expires = now.AddHours(request.Hours),
            };
            db.CollectionInvites.Add(invite);
            await db.SaveChangesAsync();
            return Results.Created($"/invites/{invite.Code}", InviteViewOf(invite));
        });

        // Host only. The session's working links, newest first.
        app.MapGet("/collections/{id:guid}/invites", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            var now = DateTimeOffset.UtcNow;
            var invites = await db.CollectionInvites.Where(i => i.CollectionId == id && i.Stopped == null).ToListAsync();
            return Results.Ok(invites.Where(i => i.Expires > now).OrderByDescending(i => i.Created).Select(InviteViewOf));
        });

        // Host only. Changes a working link in place - who it lets in as, and
        // how long from now it lasts. Same code, so it can still be shared as is.
        app.MapPut("/collections/{id:guid}/invites/{code}", async (Guid id, string code, InviteRequest request, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            if (request.Role == CollectionRole.Owner) return Results.BadRequest("An invite can't make someone the host");
            if (request.Hours < 1 || request.Hours > MaxInviteHours)
                return Results.BadRequest($"Hours has to be between 1 and {MaxInviteHours}");
            var invite = await db.CollectionInvites.FirstOrDefaultAsync(i => i.Code == code && i.CollectionId == id);
            if (invite is null) return Results.NotFound();
            var now = DateTimeOffset.UtcNow;
            if (invite.Stopped is not null || invite.Expires <= now)
                return Results.Problem("This link has stopped working - make a new one", statusCode: StatusCodes.Status410Gone);

            if ((await db.ChangeSetAsync(http, id, user, PeopleChanges.ChangeInvite)).Problem is { } problem) return problem;
            invite.Role = request.Role;
            invite.Expires = now.AddHours(request.Hours);
            await db.SaveChangesAsync();
            return Results.Ok(InviteViewOf(invite));
        });

        app.MapDelete("/collections/{id:guid}/invites/{code}", async (Guid id, string code, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (await db.RequireAsync(id, user, CollectionRole.Owner) is { } denied) return denied;
            var invite = await db.CollectionInvites.FirstOrDefaultAsync(i => i.Code == code && i.CollectionId == id);
            if (invite is null) return Results.NotFound();
            if (invite.Stopped is not null) return Results.NoContent();
            if ((await db.ChangeSetAsync(http, id, user, PeopleChanges.StopInvite)).Problem is { } problem) return problem;
            invite.Stopped = DateTimeOffset.UtcNow;
            await db.SaveChangesAsync();
            return Results.NoContent();
        });

        // Anyone signed in with the code can see what it's for before joining.
        app.MapGet("/invites/{code}", async (string code, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var found = await FindInviteAsync(db, code);
            if (found is null) return Results.NotFound();
            var (invite, collection) = found.Value;
            var me = user.UserId();
            var host = collection.Members.FirstOrDefault(m => m.Role == CollectionRole.Owner);
            var current = collection.Members.FirstOrDefault(m => m.UserId == me)?.Role;
            return Results.Ok(new InvitePreview(
                invite.Code,
                collection.CollectionId,
                collection.SlideId,
                collection.CollectionName,
                host?.DisplayName ?? "",
                invite.Role,
                invite.Expires,
                StatusOf(invite, collection),
                collection.Members.Any(m => m.UserId == me),
                collection.Members.Where(m => m.UserId != me).Select(m => m.DisplayName).ToList(),
                SessionSize.RoleOnJoin(invite.Role, current, SessionSize.Editors(collection.Members), collection.MaxEditors),
                collection.HostSeesViewed));
        });

        // What someone without an account sees before joining as a guest, and
        // what realtime-hub asks before making them a guest token. No sign-in,
        // so no more than the code already gets you - no role, no people.
        app.MapGet("/invites/{code}/guest", async (string code, AnnotationDbContext db) =>
        {
            var found = await FindInviteAsync(db, code);
            if (found is null) return Results.NotFound();
            var (invite, collection) = found.Value;
            return Results.Ok(new GuestInvitePreview(
                collection.CollectionId,
                collection.SlideId,
                collection.CollectionName,
                OwnerName(collection),
                StatusOf(invite, collection),
                invite.Expires));
        }).AllowAnonymous();

        // Joins the session with the invite's role, or view only once its
        // editors are full (see SessionSize). Someone already in it keeps
        // whichever role is higher.
        app.MapPost("/invites/{code}/accept", async (string code, HttpContext http, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var invite = await db.CollectionInvites.FirstOrDefaultAsync(i => i.Code == code);
            if (invite is null) return Results.NotFound();
            // Two people taking the last editor place at once would both see
            // room for one - so the members are read under a lock.
            await using var transaction = await HistoryLog.BeginAsync(db, invite.CollectionId, alone: true);
            var collection = await db.Collections.Include(c => c.Members).FirstOrDefaultAsync(c => c.CollectionId == invite.CollectionId);
            if (collection is null) return Results.NotFound();
            var status = StatusOf(invite, collection);
            if (status != "open") return Results.Problem($"This invite has {status}", statusCode: StatusCodes.Status410Gone);

            var me = user.UserId();
            var member = collection.Members.FirstOrDefault(m => m.UserId == me);
            var role = SessionSize.RoleOnJoin(invite.Role, member?.Role, SessionSize.Editors(collection.Members), collection.MaxEditors);
            // Opening a link again to what you already are isn't a change.
            if (member?.Role == role) return Results.Ok(View(collection, me));
            var what = member is null ? PeopleChanges.Join : PeopleChanges.ChangeRole;
            if ((await db.ChangeSetAsync(http, collection.CollectionId, user, what)).Problem is { } problem) return problem;
            if (member is null)
            {
                collection.Members.Add(new CollectionMember
                {
                    CollectionId = collection.CollectionId,
                    UserId = me,
                    DisplayName = user.DisplayName(),
                    Role = role,
                    Added = DateTimeOffset.UtcNow,
                });
            }
            else
            {
                member.Role = role;
            }
            await db.SaveChangesAsync();
            await transaction!.CommitAsync();
            return Results.Ok(View(collection, me));
        });
    }

    // Null for a link to a deleted collection too.
    private static async Task<(CollectionInvite Invite, Collections Collection)?> FindInviteAsync(AnnotationDbContext db, string code)
    {
        var invite = await db.CollectionInvites.FirstOrDefaultAsync(i => i.Code == code);
        if (invite is null) return null;
        var collection = await db.Collections.Include(c => c.Members).FirstOrDefaultAsync(c => c.CollectionId == invite.CollectionId);
        return collection is null ? null : (invite, collection);
    }

    private static string StatusOf(CollectionInvite invite, Collections collection) =>
        collection.Ended is not null ? "ended"
        : invite.Stopped is not null ? "stopped"
        : invite.Expires <= DateTimeOffset.UtcNow ? "expired"
        : "open";

    private static string OwnerName(Collections collection) =>
        collection.Members.FirstOrDefault(m => m.Role == CollectionRole.Owner)?.DisplayName ?? "";

    private static Task<bool> IsSessionAsync(AnnotationDbContext db, Guid id) =>
        db.Collections.AnyAsync(c => c.CollectionId == id && c.Kind == CollectionKind.Session);

    // 12 url-safe characters, 72 random bits - the code is the only thing
    // standing between a link and the session, so it can't be guessable.
    private static string NewCode() =>
        Convert.ToBase64String(RandomNumberGenerator.GetBytes(9)).Replace('+', '-').Replace('/', '_');

    private static InviteView InviteViewOf(CollectionInvite invite) =>
        new(invite.Code, invite.Role, invite.Created, invite.Expires);

    private static async Task<Collections> CreateAsync(
        AnnotationDbContext db, ClaimsPrincipal user, string slideId, CollectionKind kind, string name,
        int maxEditors = SessionSize.DefaultMaxEditors, EditPolicy editPolicy = EditPolicy.LastWriteWins,
        bool hostSeesViewed = false)
    {
        var now = DateTimeOffset.UtcNow;
        var collection = new Collections
        {
            CollectionId = Guid.NewGuid(),
            SlideId = slideId,
            UserId = user.UserId(),
            Kind = kind,
            CollectionName = name,
            Created = now,
            MaxEditors = maxEditors,
            EditPolicy = editPolicy,
            HostSeesViewed = hostSeesViewed,
        };
        collection.Members.Add(new CollectionMember
        {
            CollectionId = collection.CollectionId,
            UserId = collection.UserId,
            DisplayName = user.DisplayName(),
            Role = CollectionRole.Owner,
            Added = now,
        });
        db.Collections.Add(collection);
        await db.SaveChangesAsync();
        return collection;
    }

    private static CollectionView View(Collections collection, string me) => new(
        collection.CollectionId,
        collection.SlideId,
        collection.CollectionName,
        collection.Created,
        collection.UserId,
        collection.Kind,
        collection.Ended,
        collection.Shared,
        // Not a member - someone else's they've shared.
        collection.Members.FirstOrDefault(m => m.UserId == me)?.Role ?? CollectionRole.Viewer,
        collection.Members
            .OrderByDescending(m => m.Role)
            .ThenBy(m => m.DisplayName)
            .Select(m => new MemberView(m.UserId, m.DisplayName, m.Role))
            .ToList(),
        MaxEditors: collection.MaxEditors,
        EditPolicy: collection.EditPolicy,
        HostSeesViewed: collection.HostSeesViewed);
}
