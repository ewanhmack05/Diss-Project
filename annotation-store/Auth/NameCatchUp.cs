using System.Collections.Concurrent;
using System.Security.Claims;
using AnnotationStore.Annotations;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.Auth;

// The name a person was last seen under here.
public class KnownName
{
    public string UserId { get; set; } = "";
    public string Name { get; set; } = "";
    public DateTimeOffset Seen { get; set; }
}

// Names are copied onto what people save - shapes, counts, memberships, the
// history - so the store never has to ask Keycloak. When someone turns up
// under a new name (changed in Keycloak), everything with
// their id is changed to it, once. Remembered in memory too, so most requests
// don't touch the database for this at all.
public class NameCatchUp(IServiceScopeFactory scopes, ILogger<NameCatchUp> logger)
{
    private readonly ConcurrentDictionary<string, string> _seen = new();

    public async Task SeenAsync(ClaimsPrincipal user, CancellationToken cancellationToken)
    {
        // A guest has no name to catch up with, and nothing of theirs is ever saved.
        if (user.IsGuest() || user.FindFirstValue("sub") is not { } userId) return;
        var name = user.DisplayName();
        if (_seen.TryGetValue(userId, out var last) && last == name) return;
        try
        {
            // Its own context, so a failure here can't leave anything half done
            // in the one the request goes on to save with.
            await using var scope = scopes.CreateAsyncScope();
            await CatchUpAsync(scope.ServiceProvider.GetRequiredService<AnnotationDbContext>(), userId, name, cancellationToken);
            _seen[userId] = name;
        }
        catch (Exception problem) when (problem is not OperationCanceledException)
        {
            // Not remembered, so the next request tries again. The request itself goes ahead.
            logger.LogWarning(problem, "Couldn't bring {UserId}'s name up to date", userId);
        }
    }

    // For SQL that puts an annotation back from its history entry `e` without
    // going through SaveChanges: merged last, it gives the row its creator's
    // name now, if they've been seen. Nothing to merge if they haven't.
    public const string KnownNameSql = """
        COALESCE((SELECT jsonb_build_object('CreatedByName', k."Name") FROM "KnownNames" k WHERE k."UserId" = e."Before" ->> 'CreatedById'), '{}')
        """;

    public static async Task CatchUpAsync(AnnotationDbContext db, string userId, string name, CancellationToken cancellationToken = default)
    {
        var known = await db.KnownNames.FindAsync([userId], cancellationToken);
        if (known?.Name == name) return;

        // Straight to the database: a name catching up isn't anyone's change,
        // so it doesn't go in the history.
        await db.Annotations.Where(a => a.CreatedById == userId && a.CreatedByName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(a => a.CreatedByName, name), cancellationToken);
        await db.CellCounts.Where(c => c.CreatedById == userId && c.CreatedByName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.CreatedByName, name), cancellationToken);
        await db.CollectionMembers.Where(m => m.UserId == userId && m.DisplayName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.DisplayName, name), cancellationToken);
        await db.ChangeSets.Where(c => c.UserId == userId && c.UserName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(c => c.UserName, name), cancellationToken);
        await db.SentVersions.Where(v => v.FromUserId == userId && v.FromName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(v => v.FromName, name), cancellationToken);

        if (known is null) db.KnownNames.Add(known = new KnownName { UserId = userId });
        known.Name = name;
        known.Seen = DateTimeOffset.UtcNow;
        try
        {
            await db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException) when (db.Entry(known).State == EntityState.Added)
        {
            // Two requests from someone new at once: the other one added them first, with the same name.
        }
    }
}

public static class NameCatchUpMiddleware
{
    // After authentication, so it knows who it is.
    public static void UseNameCatchUp(this WebApplication app) =>
        app.Use(async (context, next) =>
        {
            await context.RequestServices.GetRequiredService<NameCatchUp>().SeenAsync(context.User, context.RequestAborted);
            await next();
        });
}
