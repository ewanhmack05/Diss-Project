using System.Net;
using System.Text;
using System.Text.Json;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging.Abstractions;
using RealtimeHub.Auth;

namespace RealtimeHub.Tests;

// KeycloakAccountDeactivation against a pretend Keycloak - which client it
// signs in as, what it sends, and what it does when Keycloak says no.
public class AccountDeactivationTests
{
    private const string Metadata = "http://kc:8080/auth/realms/diss/.well-known/openid-configuration";

    private sealed class FakeKeycloak : HttpMessageHandler
    {
        public List<(HttpMethod Method, string Path, string Body, string? Bearer)> Requests { get; } = [];
        public HttpStatusCode TokenStatus { get; set; } = HttpStatusCode.OK;
        public HttpStatusCode UpdateStatus { get; set; } = HttpStatusCode.NoContent;
        public HttpStatusCode LogoutStatus { get; set; } = HttpStatusCode.NoContent;

        protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            var path = request.RequestUri!.AbsolutePath;
            var body = request.Content is null ? "" : await request.Content.ReadAsStringAsync(cancellationToken);
            Requests.Add((request.Method, path, body, request.Headers.Authorization?.Parameter));
            if (path == "/auth/realms/diss/protocol/openid-connect/token")
                return new(TokenStatus) { Content = new StringContent("""{"access_token":"admin-token","expires_in":60}""", Encoding.UTF8, "application/json") };
            if (path.EndsWith("/logout")) return new(LogoutStatus);
            if (request.Method == HttpMethod.Put) return new(UpdateStatus);
            return new(HttpStatusCode.NotFound);
        }
    }

    private sealed class Clients(HttpMessageHandler handler) : IHttpClientFactory
    {
        public HttpClient CreateClient(string name) => new(handler, disposeHandler: false);
    }

    private static KeycloakAccountDeactivation Accounts(FakeKeycloak keycloak, string? secret = "shh") =>
        new(new Clients(keycloak),
            new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Auth:MetadataAddress"] = Metadata,
                ["Auth:Realm"] = "diss",
                // The view-only client's settings are there too, and must not be used.
                ["Auth:AdminClientId"] = "realtime-hub",
                ["Auth:AdminClientSecret"] = "view-only",
                ["Auth:DeactivationClientId"] = "account-deactivation",
                ["Auth:DeactivationClientSecret"] = secret,
            }).Build(),
            NullLogger<KeycloakAccountDeactivation>.Instance);

    [Fact]
    public async Task SignsInAsTheDeactivationClient_TurnsOnlyEnabledOff_ThenEndsTheirSessions()
    {
        var keycloak = new FakeKeycloak();

        Assert.True(await Accounts(keycloak).DeactivateAsync("u-123", CancellationToken.None));

        var token = keycloak.Requests[0];
        Assert.Contains("client_id=account-deactivation", token.Body);
        Assert.Contains("client_secret=shh", token.Body);
        Assert.DoesNotContain("realtime-hub", token.Body);

        var update = keycloak.Requests[1];
        Assert.Equal(HttpMethod.Put, update.Method);
        Assert.Equal("/auth/admin/realms/diss/users/u-123", update.Path);
        Assert.Equal("admin-token", update.Bearer);
        // Only enabled, so nothing else about the account changes.
        using var sent = JsonDocument.Parse(update.Body);
        Assert.Equal(["enabled"], sent.RootElement.EnumerateObject().Select(p => p.Name));
        Assert.False(sent.RootElement.GetProperty("enabled").GetBoolean());

        Assert.Equal((HttpMethod.Post, "/auth/admin/realms/diss/users/u-123/logout"), (keycloak.Requests[2].Method, keycloak.Requests[2].Path));
    }

    [Fact]
    public async Task AnIdThatsAPath_IsEscaped_NotFollowed()
    {
        var keycloak = new FakeKeycloak();

        await Accounts(keycloak).DeactivateAsync("../../clients/x", CancellationToken.None);

        Assert.Equal("/auth/admin/realms/diss/users/..%2F..%2Fclients%2Fx", keycloak.Requests[1].Path);
    }

    [Fact]
    public async Task NoSuchAccount_IsFalse_AndNothingElseIsSent()
    {
        var keycloak = new FakeKeycloak { UpdateStatus = HttpStatusCode.NotFound };

        Assert.False(await Accounts(keycloak).DeactivateAsync("u-gone", CancellationToken.None));
        Assert.DoesNotContain(keycloak.Requests, r => r.Path.EndsWith("/logout"));
    }

    [Fact]
    public async Task Throws_WhenKeycloakSaysNo()
    {
        await Assert.ThrowsAsync<HttpRequestException>(() =>
            Accounts(new FakeKeycloak { TokenStatus = HttpStatusCode.Unauthorized }).DeactivateAsync("u", CancellationToken.None));
        // Signed in, but the client hasn't been given manage-users.
        var forbidden = await Assert.ThrowsAsync<HttpRequestException>(() =>
            Accounts(new FakeKeycloak { UpdateStatus = HttpStatusCode.Forbidden }).DeactivateAsync("u", CancellationToken.None));
        Assert.Contains("manage-users", forbidden.Message);
        await Assert.ThrowsAsync<InvalidOperationException>(() =>
            Accounts(new FakeKeycloak(), secret: null).DeactivateAsync("u", CancellationToken.None));
    }

    [Fact]
    public async Task EndingTheirSessionsFailing_StillCountsAsDone()
    {
        // The account's already off by then, which is what matters.
        Assert.True(await Accounts(new FakeKeycloak { LogoutStatus = HttpStatusCode.InternalServerError })
            .DeactivateAsync("u-123", CancellationToken.None));
    }
}
