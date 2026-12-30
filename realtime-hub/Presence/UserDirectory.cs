using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text.Json.Serialization;

namespace RealtimeHub.Presence;

// Everyone with an account, for the viewer's Users tab - online or not.
public interface IUserDirectory
{
    // Throws if there's no list to give - nothing fetched yet and Keycloak
    // can't be reached.
    Task<IReadOnlyList<DirectoryUser>> AllAsync(CancellationToken cancellationToken);

    // Accounts turned off in Keycloak. They can't sign in, but what they made
    // and sent is all still there under their id, so the viewer marks them as
    // deactivated wherever they turn up. Same rules for failing as AllAsync.
    Task<IReadOnlyList<DirectoryUser>> DeactivatedAsync(CancellationToken cancellationToken);
}

// Reads the realm's users from Keycloak's admin API, signed in as the
// realtime-hub client's service account, which can only view users and events
// (see auth/README.md). Kept for a minute - accounts don't change often, and
// every viewer asks when it connects. If Keycloak goes away, the last list
// is used until it's back.
public class KeycloakUserDirectory(IHttpClientFactory httpClients, IConfiguration config, TimeProvider clock, ILogger<KeycloakUserDirectory> logger)
    : IUserDirectory
{
    public const string HttpClientName = "keycloak-admin";
    public static readonly TimeSpan CacheFor = TimeSpan.FromMinutes(1);
    public const int PageSize = 500;

    private readonly SemaphoreSlim _refreshing = new(1, 1);
    private Lists? _users;
    private DateTimeOffset _usersExpire;
    private Dictionary<string, DateTimeOffset>? _lastOnline;
    private string? _token;
    private DateTimeOffset _tokenExpires;

    public async Task<IReadOnlyList<DirectoryUser>> AllAsync(CancellationToken cancellationToken) =>
        (await ListsAsync(cancellationToken)).Enabled;

    public async Task<IReadOnlyList<DirectoryUser>> DeactivatedAsync(CancellationToken cancellationToken) =>
        (await ListsAsync(cancellationToken)).Disabled;

    private async Task<Lists> ListsAsync(CancellationToken cancellationToken)
    {
        if (_users is not null && clock.GetUtcNow() < _usersExpire) return _users;

        await _refreshing.WaitAsync(cancellationToken);
        try
        {
            // Someone else may have just fetched it while this waited.
            if (_users is not null && clock.GetUtcNow() < _usersExpire) return _users;
            try
            {
                _users = await FetchAsync(cancellationToken);
                _usersExpire = clock.GetUtcNow() + CacheFor;
            }
            catch (Exception e) when (_users is not null && e is not OperationCanceledException)
            {
                logger.LogWarning(e, "Couldn't refresh the user list from Keycloak - using the last one");
            }
            return _users;
        }
        finally
        {
            _refreshing.Release();
        }
    }

    private async Task<Lists> FetchAsync(CancellationToken cancellationToken)
    {
        var (baseUrl, realm) = KeycloakAddress(config);
        var http = httpClients.CreateClient(HttpClientName);
        var token = await TokenAsync(http, baseUrl, realm, cancellationToken);

        var users = new List<KeycloakUser>();
        for (var first = 0; ; first += PageSize)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get,
                $"{baseUrl}/admin/realms/{Uri.EscapeDataString(realm)}/users?briefRepresentation=true&first={first}&max={PageSize}");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await http.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
                throw new HttpRequestException($"Keycloak said {(int)response.StatusCode} to the user list - does the realtime-hub client have view-users?");
            var page = await response.Content.ReadFromJsonAsync<List<KeycloakUser>>(cancellationToken) ?? [];
            users.AddRange(page.Where(u => !string.IsNullOrEmpty(u.Id)));
            if (page.Count < PageSize) break;
        }

        // Once is enough - after this OnlineUsers sees everyone come and go.
        try
        {
            _lastOnline ??= await LastOnlineAsync(http, $"{baseUrl}/admin/realms/{Uri.EscapeDataString(realm)}", token, users, cancellationToken);
        }
        catch (Exception e) when (!cancellationToken.IsCancellationRequested)
        {
            logger.LogWarning(e, "Couldn't get when people were last online from Keycloak");
        }

        IReadOnlyList<DirectoryUser> Sorted(bool enabled) =>
            [.. users.Where(u => u.Enabled == enabled)
                .Select(u => ToDirectoryUser(u) with { LastOnline = _lastOnline is not null && _lastOnline.TryGetValue(u.Id, out var at) ? at : null })
                .OrderBy(u => u.DisplayName, StringComparer.OrdinalIgnoreCase)];
        var lists = new Lists(Sorted(true), Sorted(false));
        logger.LogInformation("Loaded {Count} users from Keycloak, {Disabled} of them deactivated", users.Count, lists.Disabled.Count);
        return lists;
    }

    // Each account's newest sign-in, sign-out or token renewal. Keycloak doesn't
    // keep a last online time, and drops a session once it ends, so its events
    // are the only record.
    // shortcut: a request per account, page through all the events instead if there are thousands of accounts
    private static async Task<Dictionary<string, DateTimeOffset>> LastOnlineAsync(
        HttpClient http, string realmUrl, string token, List<KeycloakUser> users, CancellationToken cancellationToken)
    {
        var lastOnline = new Dictionary<string, DateTimeOffset>();
        foreach (var user in users)
        {
            using var request = new HttpRequestMessage(HttpMethod.Get,
                $"{realmUrl}/events?type=LOGIN&type=LOGOUT&type=REFRESH_TOKEN&user={Uri.EscapeDataString(user.Id)}&max=1");
            request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", token);
            using var response = await http.SendAsync(request, cancellationToken);
            if (!response.IsSuccessStatusCode)
                throw new HttpRequestException($"Keycloak said {(int)response.StatusCode} to its events - does the realtime-hub client have view-events?");
            var events = await response.Content.ReadFromJsonAsync<List<KeycloakEvent>>(cancellationToken);
            if (events is [var newest, ..]) lastOnline[user.Id] = DateTimeOffset.FromUnixTimeMilliseconds(newest.Time);
        }
        return lastOnline;
    }

    private record KeycloakEvent(long Time);

    private record Lists(IReadOnlyList<DirectoryUser> Enabled, IReadOnlyList<DirectoryUser> Disabled);

    private async Task<string> TokenAsync(HttpClient http, string baseUrl, string realm, CancellationToken cancellationToken)
    {
        if (_token is not null && clock.GetUtcNow() < _tokenExpires) return _token;

        var clientId = config["Auth:AdminClientId"] ?? "realtime-hub";
        var secret = config["Auth:AdminClientSecret"];
        if (string.IsNullOrEmpty(secret)) throw new InvalidOperationException("Auth:AdminClientSecret isn't set");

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

        _token = token.AccessToken;
        // A little early, so it never runs out part way through a fetch.
        _tokenExpires = clock.GetUtcNow() + TimeSpan.FromSeconds(Math.Max(0, token.ExpiresIn - 30));
        return _token;
    }

    // Keycloak's address and realm, from the sign-in metadata address the
    // hub already has - everything before /realms/.
    public static (string BaseUrl, string Realm) KeycloakAddress(IConfiguration config)
    {
        var metadata = config["Auth:MetadataAddress"] ?? "";
        var at = metadata.IndexOf("/realms/", StringComparison.Ordinal);
        if (at < 0) throw new InvalidOperationException("Auth:MetadataAddress isn't a Keycloak realm address");
        return (metadata[..at], config["Auth:Realm"] ?? "diss");
    }

    // Same as Keycloak's name claim: first and last name, or the username
    // if there's neither.
    public static DirectoryUser ToDirectoryUser(KeycloakUser user)
    {
        var name = $"{user.FirstName} {user.LastName}".Trim();
        return new DirectoryUser(user.Id, user.Username ?? "", name.Length > 0 ? name : user.Username ?? user.Id);
    }

    public record KeycloakUser(string Id, string? Username, string? FirstName, string? LastName, bool Enabled);

    private record TokenResponse(
        [property: JsonPropertyName("access_token")] string AccessToken,
        [property: JsonPropertyName("expires_in")] int ExpiresIn);
}
