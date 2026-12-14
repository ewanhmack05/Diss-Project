using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Serialization;
using RealtimeHub.Presence;

namespace RealtimeHub.Auth;

// Turns an account off in Keycloak. It can't sign in after, but everything it
// made - annotations, counts, history, messages, its place in sessions - stays
// under its id, and Keycloak can turn it back on.
public interface IAccountDeactivation
{
    // Throws if Keycloak can't be reached or says no. False if there's no such
    // account.
    Task<bool> DeactivateAsync(string userId, CancellationToken cancellationToken);
}

// Signs in as the account-deactivation client, whose service account has
// manage-users - kept apart from the realtime-hub client, which can only view
// users, so the Users tab never holds a token that can change anyone. The only
// way in is POST /me/deactivate, which only ever passes the caller's own id.
public class KeycloakAccountDeactivation(IHttpClientFactory httpClients, IConfiguration config, ILogger<KeycloakAccountDeactivation> logger)
    : IAccountDeactivation
{
    public async Task<bool> DeactivateAsync(string userId, CancellationToken cancellationToken)
    {
        var (baseUrl, realm) = KeycloakUserDirectory.KeycloakAddress(config);
        var http = httpClients.CreateClient(KeycloakUserDirectory.HttpClientName);
        var token = await TokenAsync(http, baseUrl, realm, cancellationToken);
        var user = $"{baseUrl}/admin/realms/{Uri.EscapeDataString(realm)}/users/{Uri.EscapeDataString(userId)}";

        // Only enabled - Keycloak leaves every other field as it is.
        using (var disable = new HttpRequestMessage(HttpMethod.Put, user) { Content = JsonContent.Create(new { enabled = false }) })
        {
            disable.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await http.SendAsync(disable, cancellationToken);
            if (response.StatusCode == System.Net.HttpStatusCode.NotFound) return false;
            if (!response.IsSuccessStatusCode)
                throw new HttpRequestException($"Keycloak said {(int)response.StatusCode} to turning an account off - does the account-deactivation client have manage-users?");
        }

        // Ends their sessions, so a refresh token they still hold is no use.
        // The account's already off, so this failing isn't worth failing for.
        using (var logout = new HttpRequestMessage(HttpMethod.Post, $"{user}/logout"))
        {
            logout.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await http.SendAsync(logout, cancellationToken);
            if (!response.IsSuccessStatusCode)
                logger.LogWarning("Turned {UserId} off, but Keycloak said {Status} to ending their sessions", userId, (int)response.StatusCode);
        }

        logger.LogInformation("Turned off account {UserId} at their own request", userId);
        return true;
    }

    // A new token each time - this happens rarely enough not to keep one.
    private async Task<string> TokenAsync(HttpClient http, string baseUrl, string realm, CancellationToken cancellationToken)
    {
        var clientId = config["Auth:DeactivationClientId"] ?? "account-deactivation";
        var secret = config["Auth:DeactivationClientSecret"];
        if (string.IsNullOrEmpty(secret)) throw new InvalidOperationException("Auth:DeactivationClientSecret isn't set");

        using var response = await http.PostAsync(
            $"{baseUrl}/realms/{Uri.EscapeDataString(realm)}/protocol/openid-connect/token",
            new FormUrlEncodedContent(new Dictionary<string, string>
            {
                ["grant_type"] = "client_credentials",
                ["client_id"] = clientId,
                ["client_secret"] = secret,
            }),
            cancellationToken);
        if (!response.IsSuccessStatusCode)
            throw new HttpRequestException($"Keycloak said {(int)response.StatusCode} to the {clientId} client signing in - see auth/README.md");
        var token = await response.Content.ReadFromJsonAsync<TokenResponse>(cancellationToken)
            ?? throw new HttpRequestException("Keycloak sent back no token");
        return token.AccessToken;
    }

    private record TokenResponse([property: JsonPropertyName("access_token")] string AccessToken);
}

public static class AccountEndpoints
{
    public static void MapAccountEndpoints(this WebApplication app)
    {
        // Your own account, never anyone else's: the id comes from your token,
        // and nothing in the request can name another. Guests are turned away
        // by the fallback policy - they have no account. Then the viewer signs
        // you out.
        app.MapPost("/me/deactivate", async (HttpContext http, IAccountDeactivation accounts, ILogger<IAccountDeactivation> logger) =>
        {
            var userId = http.User.UserId();
            try
            {
                return await accounts.DeactivateAsync(userId, http.RequestAborted) ? Results.NoContent() : Results.NotFound();
            }
            catch (Exception e) when (e is HttpRequestException or InvalidOperationException or TaskCanceledException && !http.RequestAborted.IsCancellationRequested)
            {
                logger.LogWarning(e, "Couldn't turn off {UserId}", userId);
                return Results.Problem("Couldn't reach Keycloak to deactivate your account - try again", statusCode: StatusCodes.Status503ServiceUnavailable);
            }
        });
    }
}
