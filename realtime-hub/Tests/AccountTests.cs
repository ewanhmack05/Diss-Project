using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using Microsoft.Extensions.DependencyInjection;
using RealtimeHub.Auth;

namespace RealtimeHub.Tests;

// POST /me/deactivate - turning your own account off from the User panel.
// Each test has a user of its own, since the fake remembers everyone.
public class AccountTests(HubFactory factory) : IClassFixture<HubFactory>
{
    private TestAccountDeactivation Keycloak => factory.Services.GetRequiredService<TestAccountDeactivation>();

    private static string NewUser(string name) => $"{name}-{Guid.NewGuid():N}";

    private async Task<HttpResponseMessage> Deactivate(string? query, object? body = null, string? bearer = null)
    {
        using var client = factory.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/me/deactivate{query}");
        if (body is not null) request.Content = JsonContent.Create(body);
        if (bearer is not null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", bearer);
        return await client.SendAsync(request);
    }

    [Fact]
    public async Task TurnsOffYourOwnAccount()
    {
        var ann = NewUser("ann");

        using var response = await Deactivate($"?test-user={ann}");

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(ann, Keycloak.TurnedOff);
    }

    [Fact]
    public async Task NothingInTheRequestCanNameSomeoneElse()
    {
        var ann = NewUser("ann");
        var bob = NewUser("bob");

        using var response = await Deactivate($"?test-user={ann}&userId={bob}", new { userId = bob, id = bob, sub = bob });

        Assert.Equal(HttpStatusCode.NoContent, response.StatusCode);
        Assert.Contains(ann, Keycloak.TurnedOff);
        Assert.DoesNotContain(bob, Keycloak.TurnedOff);
    }

    [Fact]
    public async Task NotSignedIn_IsTurnedAway()
    {
        var before = Keycloak.TurnedOff.Count;

        using var response = await Deactivate(null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(before, Keycloak.TurnedOff.Count);
    }

    [Fact]
    public async Task AGuestToken_IsTurnedAway()
    {
        // A real guest pass, from an invite - see GuestTests.
        using var client = factory.CreateClient();
        using var mint = new HttpRequestMessage(HttpMethod.Post, "/guests")
        {
            Content = JsonContent.Create(new { inviteCode = TestGuestInvites.Code("open", Guid.NewGuid()) }),
        };
        mint.Headers.Add(TestRemoteAddress.Header, TestRemoteAddress.NewAddress());
        using var minted = await client.SendAsync(mint);
        var guest = (await minted.Content.ReadFromJsonAsync<GuestResponse>())!;
        var before = Keycloak.TurnedOff.Count;

        using var response = await Deactivate(null, bearer: guest.Token);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
        Assert.Equal(before, Keycloak.TurnedOff.Count);
    }

    [Fact]
    public async Task NoSuchAccount_IsNotFound()
    {
        using var response = await Deactivate($"?test-user={NewUser("missing-ann")}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task KeycloakDown_SaysSoRatherThanPretending()
    {
        var ann = NewUser("ann");
        Keycloak.Down = true;
        try
        {
            using var response = await Deactivate($"?test-user={ann}");

            Assert.Equal(HttpStatusCode.ServiceUnavailable, response.StatusCode);
            Assert.DoesNotContain(ann, Keycloak.TurnedOff);
        }
        finally
        {
            Keycloak.Down = false;
        }
    }
}
