using System.Security.Claims;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Auth;
using AnnotationStore.Collections;
using Microsoft.AspNetCore.Mvc;
using Microsoft.EntityFrameworkCore;

namespace AnnotationStore.ImageAdjustments;

// One of a person's own adjustment presets, on every slide. Nobody else can
// read it, unless it's saved to an image (SlideId) - then it's only on that
// one, for anyone who opens it, and still only its owner's to change. Not in
// any collection, so it has no history. One shared with a session is a copy,
// in ImageAdjustments - the same names, so the viewer reads both the same way.
public class UserPreset
{
    public Guid ImageAdjustmentId { get; set; }
    public string UserId { get; set; } = "";
    public string AdjustmentName { get; set; } = "";
    // JSON, as the viewer sent it.
    public string Adjustments { get; set; } = "";
    public DateTimeOffset Created { get; set; }
    // The image it's saved to. Null for one that's just theirs.
    public string? SlideId { get; set; }
}

public record UserPresetRequest(string? AdjustmentName, string? Adjustments, Guid? ImageAdjustmentId = null, string? SlideId = null);

public static class UserPresetEndpoints
{
    // The viewer's box stops at 64.
    public const int MaxNameLength = 200;
    // The six sliders are about 100.
    public const int MaxAdjustmentsLength = 4096;
    public const int MaxSlideIdLength = 200;

    // Only the image's are for guests - they've no account to keep any on.
    public static void MapUserPresetEndpoints(this WebApplication app)
    {
        app.MapGet("/userpresets", async (ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            return Results.Ok(await db.UserPresets.AsNoTracking().Where(p => p.UserId == me && p.SlideId == null).OrderBy(p => p.AdjustmentName).ToListAsync());
        });

        // Everyone's that are saved to this image. UserId is only filled in on
        // your own, as the rest are nobody's business. A guest only gets their
        // own session's slide.
        app.MapGet("/slidepresets", async (string slideId, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var guestSession = user.GuestSessionId();
            if (user.IsGuest() && !await db.Collections.AnyAsync(c => c.CollectionId == guestSession && c.Kind == CollectionKind.Session && c.SlideId == slideId))
                return Results.NotFound();
            var me = user.UserId();
            var presets = await db.UserPresets.AsNoTracking().Where(p => p.SlideId == slideId).OrderBy(p => p.AdjustmentName).ToListAsync();
            foreach (var preset in presets.Where(p => p.UserId != me)) preset.UserId = "";
            return Results.Ok(presets);
        }).AllowGuests();

        // Undoing a delete is this again, with the same id.
        app.MapPost("/userpresets", [RequestSizeLimit(MaxAdjustmentsLength * 8)] async (UserPresetRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (Problem(request) is { } problem) return Results.BadRequest(problem);
            var id = request.ImageAdjustmentId is { } sent && sent != Guid.Empty ? sent : Guid.NewGuid();
            if (await db.UserPresets.AnyAsync(p => p.ImageAdjustmentId == id)) return Results.Conflict("There's already a preset with that id");
            var preset = new UserPreset
            {
                ImageAdjustmentId = id,
                UserId = user.UserId(),
                AdjustmentName = request.AdjustmentName!.Trim(),
                Adjustments = request.Adjustments!,
                Created = DateTimeOffset.UtcNow,
                SlideId = request.SlideId,
            };
            db.UserPresets.Add(preset);
            await db.SaveChangesAsync();
            return Results.Created($"/userpresets/{id}", preset);
        });

        // Someone else's is a 404, the same as one that isn't there. It stays on
        // the image it's on.
        app.MapPut("/userpresets/{id:guid}", [RequestSizeLimit(MaxAdjustmentsLength * 8)] async (Guid id, UserPresetRequest request, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            if (Problem(request) is { } problem) return Results.BadRequest(problem);
            var me = user.UserId();
            var preset = await db.UserPresets.FirstOrDefaultAsync(p => p.ImageAdjustmentId == id && p.UserId == me);
            if (preset is null) return Results.NotFound();
            preset.AdjustmentName = request.AdjustmentName!.Trim();
            preset.Adjustments = request.Adjustments!;
            await db.SaveChangesAsync();
            return Results.Ok(preset);
        });

        app.MapDelete("/userpresets/{id:guid}", async (Guid id, ClaimsPrincipal user, AnnotationDbContext db) =>
        {
            var me = user.UserId();
            var gone = await db.UserPresets.Where(p => p.ImageAdjustmentId == id && p.UserId == me).ExecuteDeleteAsync();
            return gone == 0 ? Results.NotFound() : Results.NoContent();
        });
    }

    private static string? Problem(UserPresetRequest request) =>
        Problem(request.AdjustmentName, request.Adjustments)
        ?? (request.SlideId is { } slide && (string.IsNullOrWhiteSpace(slide) || slide.Length > MaxSlideIdLength)
            ? $"slideId is at most {MaxSlideIdLength} characters, or left out"
            : null);

    // The same for one shared with a session.
    public static string? Problem(string? name, string? adjustments)
    {
        if (string.IsNullOrWhiteSpace(name)) return "adjustmentName is required";
        if (name.Length > MaxNameLength) return $"adjustmentName is at most {MaxNameLength} characters";
        if (adjustments is null || adjustments.Length > MaxAdjustmentsLength)
            return $"adjustments is required, at most {MaxAdjustmentsLength} characters";
        try
        {
            using var json = JsonDocument.Parse(adjustments);
            return json.RootElement.ValueKind == JsonValueKind.Object ? null : "adjustments has to be a JSON object";
        }
        catch (JsonException)
        {
            return "adjustments has to be JSON";
        }
    }
}
