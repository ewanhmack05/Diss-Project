using Microsoft.AspNetCore.Hosting;

namespace Messaging.Tests;

// Cors:Origins - unset is any origin, for dev. Set, it's only the ones listed.
public class CorsTests(MessagingApiFactory factory) : IClassFixture<MessagingApiFactory>
{
    [Theory]
    [InlineData("https://viewer.test", null, true)]
    [InlineData("https://viewer.test", "https://viewer.test", true)]
    [InlineData("https://other.test", "https://viewer.test", false)]
    public async Task OnlyListedOrigins_OnceThereAreSome(string origin, string? listed, bool allowed)
    {
        using var app = factory.WithWebHostBuilder(builder =>
        {
            if (listed is not null) builder.UseSetting("Cors:Origins:0", listed);
        });
        var request = new HttpRequestMessage(HttpMethod.Options, "/messages");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "GET");

        var response = await app.CreateClient().SendAsync(request);

        Assert.Equal(allowed, response.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
