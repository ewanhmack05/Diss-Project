using System.Collections.Concurrent;
using System.Security.Claims;
using Messaging.Conversations;
using Microsoft.EntityFrameworkCore;

namespace Messaging.Auth;

// The name a person was last seen under here.
public class KnownName
{
    public string UserId { get; set; } = "";
    public string Name { get; set; } = "";
    public DateTimeOffset Seen { get; set; }
}

// A message keeps its sender's name, so the inbox never has to ask Keycloak.
// When someone turns up under a new name (changed in Keycloak), their messages
// are changed to it, once. Same as annotation-store's NameCatchUp.
public class NameCatchUp(IServiceScopeFactory scopes, ILogger<NameCatchUp> logger)
{
    private readonly ConcurrentDictionary<string, string> _seen = new();

    public async Task SeenAsync(ClaimsPrincipal user, CancellationToken cancellationToken)
    {
        if (user.FindFirstValue("sub") is not { } userId) return;
        var name = user.DisplayName();
        if (_seen.TryGetValue(userId, out var last) && last == name) return;
        try
        {
            // Its own context, so a failure here can't leave anything half done
            // in the one the request goes on to save with.
            await using var scope = scopes.CreateAsyncScope();
            await CatchUpAsync(scope.ServiceProvider.GetRequiredService<MessagingDbContext>(), userId, name, cancellationToken);
            _seen[userId] = name;
        }
        catch (Exception problem) when (problem is not OperationCanceledException)
        {
            // Not remembered, so the next request tries again. The request itself goes ahead.
            logger.LogWarning(problem, "Couldn't bring {UserId}'s name up to date", userId);
        }
    }

    public static async Task CatchUpAsync(MessagingDbContext db, string userId, string name, CancellationToken cancellationToken = default)
    {
        var known = await db.KnownNames.FindAsync([userId], cancellationToken);
        if (known?.Name == name) return;

        await db.Messages.Where(m => m.FromUserId == userId && m.FromName != name)
            .ExecuteUpdateAsync(s => s.SetProperty(m => m.FromName, name), cancellationToken);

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
