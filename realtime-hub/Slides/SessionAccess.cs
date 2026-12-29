using System.Net;
using System.Net.Http.Headers;
using System.Text.Json;
using System.Text.Json.Serialization;
using Microsoft.IdentityModel.JsonWebTokens;

namespace RealtimeHub.Slides;

public enum SessionRole { Viewer, Editor, Owner }

// Whether someone can join a session's room, and as what. annotation-store
// owns who's in which session (see its Collections/CollectionEndpoints.cs),
// so the hub asks it rather than keeping its own list.
public interface ISessionAccess
{
    // Null if they can't join, or the token isn't userId's. Throws an
    // HttpRequestException if annotation-store couldn't say.
    Task<SessionRole?> RoleInAsync(string sessionId, string userId, string accessToken, CancellationToken cancellationToken);
}

// Asks annotation-store with the user's own token, so it answers for them.
// Only a session that hasn't ended has a room - a personal collection never does.
public class AnnotationStoreSessionAccess(HttpClient http) : ISessionAccess
{
    private static readonly JsonSerializerOptions Json = new(JsonSerializerDefaults.Web)
    {
        Converters = { new JsonStringEnumConverter(JsonNamingPolicy.CamelCase) },
    };

    private enum Kind { Personal, Session }

    private record Membership(Kind Kind, SessionRole Role, DateTimeOffset? Ended);

    public async Task<SessionRole?> RoleInAsync(string sessionId, string userId, string accessToken, CancellationToken cancellationToken)
    {
        if (!Guid.TryParse(sessionId, out var id) || string.IsNullOrEmpty(accessToken)) return null;

        if (!BelongsTo(accessToken, userId)) return null;

        using var request = new HttpRequestMessage(HttpMethod.Get, $"collections/{id}/membership");
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken);
        using var response = await http.SendAsync(request, cancellationToken);
        // It answered, and the answer's no. Anything else is it not being able to.
        if (response.StatusCode is HttpStatusCode.NotFound or HttpStatusCode.Forbidden or HttpStatusCode.Unauthorized) return null;
        response.EnsureSuccessStatusCode();

        var membership = await response.Content.ReadFromJsonAsync<Membership>(Json, cancellationToken);
        return membership is { Kind: Kind.Session, Ended: null } ? membership.Role : null;
    }

    // Only reads it - annotation-store checks the signature when it's asked.
    private static bool BelongsTo(string accessToken, string userId)
    {
        try
        {
            return new JsonWebToken(accessToken).Subject == userId;
        }
        catch (ArgumentException)
        {
            return false;
        }
    }
}
