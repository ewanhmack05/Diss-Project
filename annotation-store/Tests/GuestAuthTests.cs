using Microsoft.AspNetCore.Builder;
using Microsoft.Extensions.Configuration;
using System.Security.Claims;
using AnnotationStore.Auth;

namespace AnnotationStore.Tests;

public class GuestAuthTests
{
    [Fact]
    public void SigningKey_TakesThirtyTwoBytesOfBase64() =>
        Assert.Equal(32, GuestAuth.SigningKey(Convert.ToBase64String(new byte[32])).Key.Length);

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("not base64!")]
    [InlineData("AAAA")]
    public void SigningKey_TurnsDownAnythingElse(string? key) =>
        Assert.Throws<InvalidOperationException>(() => GuestAuth.SigningKey(key));

    private static ClaimsPrincipal With(params (string Type, string Value)[] claims) =>
        new(new ClaimsIdentity(claims.Select(c => new Claim(c.Type, c.Value)), GuestAuth.Scheme));

    [Fact]
    public void IsGuestShaped_WantsAGuestIdAndASession()
    {
        var session = Guid.NewGuid().ToString();
        Assert.True(GuestAuth.IsGuestShaped(With(("sub", "guest-abc"), (GuestAuth.SessionClaim, session))));
        Assert.False(GuestAuth.IsGuestShaped(With(("sub", "alice"), (GuestAuth.SessionClaim, session))));
        Assert.False(GuestAuth.IsGuestShaped(With(("sub", "guest-abc"))));
        Assert.False(GuestAuth.IsGuestShaped(With(("sub", "guest-abc"), (GuestAuth.SessionClaim, "nope"))));
        Assert.False(GuestAuth.IsGuestShaped(With(("sub", "guest-abc"), (GuestAuth.SessionClaim, session), ("name", "Someone"))));
    }

    [Fact]
    public void GuestSessionId_IsOnlyForGuests()
    {
        var session = Guid.NewGuid();
        var guest = With(("sub", "guest-abc"), (GuestAuth.SessionClaim, session.ToString()));
        var keycloak = new ClaimsPrincipal(new ClaimsIdentity(
            [new Claim("sub", "guest-abc"), new Claim(GuestAuth.SessionClaim, session.ToString())], "Bearer"));

        Assert.True(guest.IsGuest());
        Assert.Equal(session, guest.GuestSessionId());
        Assert.False(keycloak.IsGuest());
        Assert.Null(keycloak.GuestSessionId());
    }

    // The committed key makes a pass to any session, so only a dev machine takes it.
    [Theory]
    [InlineData("Development", null, true)]
    [InlineData("Production", null, false)]
    [InlineData("Staging", null, false)]
    [InlineData("Production", "true", true)]
    public void TheDevKey_OnlyStartsInDevelopment_OrWhenToldTo(string environment, string? allowed, bool starts)
    {
        // The one in the file, so this fails if it's changed and the check isn't.
        var committed = new ConfigurationBuilder().AddJsonFile(Path.Combine(SourceDirectory(), "..", "appsettings.Development.json")).Build();
        var builder = WebApplication.CreateBuilder(new WebApplicationOptions { EnvironmentName = environment, ContentRootPath = Path.GetTempPath() });
        builder.Configuration["GuestTokens:SigningKey"] = committed["GuestTokens:SigningKey"];
        builder.Configuration["AllowDevSecrets"] = allowed;

        var error = Record.Exception(() => { builder.AddGuestAuth(); });

        if (starts) Assert.Null(error);
        else Assert.Contains("dev one", Assert.IsType<InvalidOperationException>(error).Message);
        Assert.Null(new ConfigurationBuilder().AddJsonFile(Path.Combine(SourceDirectory(), "..", "appsettings.json")).Build()["GuestTokens:SigningKey"]);
    }

    private static string SourceDirectory([System.Runtime.CompilerServices.CallerFilePath] string path = "") => Path.GetDirectoryName(path)!;
}
