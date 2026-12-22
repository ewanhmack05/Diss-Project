using System.Security.Claims;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.Preferences;

// One of a person's own viewer settings - the shortcut wheel's slots, say -
// kept here so it follows them to any browser. Nobody else can read it, and
// it isn't part of any collection, so it has no history.
public class UserPreference
{
    public string UserId { get; set; } = "";
    public string Key { get; set; } = "";
    // JSON, as the viewer sent it. What's in it is the viewer's business.
    public string Value { get; set; } = "";
    public DateTimeOffset Updated { get; set; }
}

public record PreferenceUpdate(JsonElement Value);

// Value is null when they've never set it - the viewer uses its defaults.
public record PreferenceView(string Key, JsonElement? Value, DateTimeOffset? Updated);

public static class PreferenceEndpoints
{
    // Only these, so it can't be used as somewhere to keep anything at all.
    public static readonly HashSet<string> Keys = ["shortcut-wheel", "galleryView", "messagesView", "theme", "smoothEdges"];

    // Characters of JSON. The wheel's 8 slots are about 150.
    public const int MaxValueLength = 4096;

    public static void MapPreferenceEndpoints(this WebApplication app)
    {
        // Keycloak only, like every endpoint that doesn't say AllowGuests - a
        // guest has no account to keep it on, so the viewer keeps theirs in the tab.
        app.MapGet("/preferences/{key}", async (string key, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (!Keys.Contains(key)) return Results.NotFound();
            var me = user.UserId();
            var saved = await db.UserPreferences.AsNoTracking().FirstOrDefaultAsync(p => p.UserId == me && p.Key == key);
            return Results.Ok(saved is null ? new PreferenceView(key, null, null) : View(saved));
        });

        app.MapPut("/preferences/{key}", [RequestSizeLimit(MaxValueLength * 4)] async (string key, PreferenceUpdate update, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (!Keys.Contains(key)) return Results.NotFound();
            if (update.Value.ValueKind is JsonValueKind.Undefined or JsonValueKind.Null)
                return Results.BadRequest("Send a value - DELETE puts it back to the defaults");
            var value = update.Value.GetRawText();
            if (value.Length > MaxValueLength) return Results.BadRequest($"Longer than {MaxValueLength} characters");

            var me = user.UserId();
            var saved = await SaveAsync(db, me, key, value);
            return Results.Ok(View(saved));
        });

        app.MapDelete("/preferences/{key}", async (string key, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (!Keys.Contains(key)) return Results.NotFound();
            var me = user.UserId();
            await db.UserPreferences.Where(p => p.UserId == me && p.Key == key).ExecuteDeleteAsync();
            return Results.NoContent();
        });
    }

    // Two tabs saving their first one at once both try to add it - the one
    // that loses changes the row the other added instead.
    private static async Task<UserPreference> SaveAsync(AnnotationDbContext db, string userId, string key, string value)
    {
        for (var attempt = 0; ; attempt++)
        {
            var saved = await db.UserPreferences.FirstOrDefaultAsync(p => p.UserId == userId && p.Key == key);
            if (saved is null)
            {
                saved = new UserPreference { UserId = userId, Key = key };
                db.UserPreferences.Add(saved);
            }
            saved.Value = value;
            saved.Updated = DateTimeOffset.UtcNow;
            try
            {
                await db.SaveChangesAsync();
                return saved;
            }
            catch (DbUpdateException) when (attempt == 0)
            {
                db.Entry(saved).State = EntityState.Detached;
            }
        }
    }

    private static PreferenceView View(UserPreference saved)
    {
        using var document = JsonDocument.Parse(saved.Value);
        return new PreferenceView(saved.Key, document.RootElement.Clone(), saved.Updated);
    }
}
