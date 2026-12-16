using Microsoft.AspNetCore.Hosting;

namespace AnnotationStore.Tests;

// Cors:Origins - unset is any origin, for dev. Set, it's only the ones listed.
public class CorsTests(CellCountApiFactory factory) : IClassFixture<CellCountApiFactory>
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
        var request = new HttpRequestMessage(HttpMethod.Options, "/collections");
        request.Headers.Add("Origin", origin);
        request.Headers.Add("Access-Control-Request-Method", "GET");

        var response = await app.CreateClient().SendAsync(request);

        Assert.Equal(allowed, response.Headers.Contains("Access-Control-Allow-Origin"));
    }
}
