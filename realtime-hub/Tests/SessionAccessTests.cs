using System.Net;
using System.Net.Http.Json;
using System.Security.Claims;
using Microsoft.IdentityModel.JsonWebTokens;
using Microsoft.IdentityModel.Tokens;
using RealtimeHub.Slides;

namespace RealtimeHub.Tests;

public class SessionAccessTests
{
    private static readonly string SessionId = Guid.NewGuid().ToString();

    private static string TokenFor(string userId) =>
        new JsonWebTokenHandler().CreateToken(new SecurityTokenDescriptor { Subject = new ClaimsIdentity([new Claim("sub", userId)]) });

    // annotation-store, saying whoever asks is an editor.
    private class Store(HttpStatusCode status = HttpStatusCode.OK) : HttpMessageHandler
    {
        public List<string?> Tokens { get; } = [];

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            Tokens.Add(request.Headers.Authorization?.Parameter);
            return Task.FromResult(new HttpResponseMessage(status) { Content = JsonContent.Create(new { kind = "session", role = "editor" }) });
        }
    }

    private static Task<SessionRole?> RoleOf(Store store, string userId, string token) =>
        new AnnotationStoreSessionAccess(new HttpClient(store) { BaseAddress = new Uri("http://store/") })
            .RoleInAsync(SessionId, userId, token, CancellationToken.None);

    [Fact]
    public async Task TheirOwnToken_GetsTheirRole()
    {
        var store = new Store();
        var token = TokenFor("alice");
        Assert.Equal(SessionRole.Editor, await RoleOf(store, "alice", token));
        Assert.Equal([token], store.Tokens);
    }

    // RefreshRole takes a token from the caller, so an editor's could be passed by someone else.
    [Fact]
    public async Task SomeoneElsesToken_GetsNothing_AndIsntSentOn()
    {
        var store = new Store();
        Assert.Null(await RoleOf(store, "bob", TokenFor("alice")));
        Assert.Null(await RoleOf(store, "bob", "not a token"));
        Assert.Empty(store.Tokens);
    }

    [Theory]
    [InlineData(HttpStatusCode.Unauthorized)]
    [InlineData(HttpStatusCode.Forbidden)]
    [InlineData(HttpStatusCode.NotFound)]
    public async Task ANo_GetsNothing(HttpStatusCode status) =>
        Assert.Null(await RoleOf(new Store(status), "alice", TokenFor("alice")));

    [Theory]
    [InlineData(HttpStatusCode.InternalServerError)]
    [InlineData(HttpStatusCode.ServiceUnavailable)]
    [InlineData(HttpStatusCode.TooManyRequests)]
    public async Task NotBeingAbleToAnswer_IsntANo(HttpStatusCode status) =>
        await Assert.ThrowsAsync<HttpRequestException>(() => RoleOf(new Store(status), "alice", TokenFor("alice")));
}
