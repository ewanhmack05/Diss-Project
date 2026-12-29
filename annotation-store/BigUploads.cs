using System.Text.Json;
using System.Threading.RateLimiting;
using Microsoft.AspNetCore.Http.Features;
using Microsoft.Extensions.Options;

namespace AnnotationStore;

// One big upload at a time, as each is held in memory several times over while
// it's saved. Others wait their turn, and anything ordinary goes straight through.
// shortcut: someone on a slow line holds the others up until theirs is in, read
// them to disk first if that's ever noticed.
public static class BigUploads
{
    public const long Over = 8L * 1024 * 1024;
    private const int Waiting = 10;

    public static void AddBigUploadLimit(this IServiceCollection services) => services.AddRateLimiter(options =>
    {
        options.GlobalLimiter = PartitionedRateLimiter.Create<HttpContext, bool>(http => IsBig(http)
            ? RateLimitPartition.GetConcurrencyLimiter(true, _ => new ConcurrencyLimiterOptions { PermitLimit = 1, QueueLimit = Waiting })
            : RateLimitPartition.GetNoLimiter(false));
        options.OnRejected = async (context, cancellationToken) =>
        {
            context.HttpContext.Response.StatusCode = StatusCodes.Status503ServiceUnavailable;
            await context.HttpContext.Response.WriteAsJsonAsync("Too many big things are being sent at once - try again in a minute", cancellationToken);
        };
    });

    // The body, or what to answer instead. Left to ASP.NET, a big one is read into
    // arrays from .NET's shared pool, which then keeps them: a few in a row ran a
    // small container out of memory, even one at a time.
    public static async Task<(T? Body, IResult? Problem)> ReadBodyAsync<T>(HttpContext http) where T : class
    {
        if (!http.Request.HasJsonContentType()) return (null, Results.StatusCode(StatusCodes.Status415UnsupportedMediaType));
        try
        {
            using var whole = new MemoryStream((int)Math.Min(http.Request.ContentLength ?? 0, int.MaxValue / 2));
            await http.Request.Body.CopyToAsync(whole, http.RequestAborted);
            var options = http.RequestServices.GetRequiredService<IOptions<Microsoft.AspNetCore.Http.Json.JsonOptions>>().Value.SerializerOptions;
            var body = JsonSerializer.Deserialize<T>(whole.GetBuffer().AsSpan(0, (int)whole.Length), options);
            return body is null ? (null, Results.BadRequest("There's no body")) : (body, null);
        }
        catch (JsonException problem)
        {
            return (null, Results.BadRequest($"That isn't what was expected at {problem.Path}"));
        }
        catch (BadHttpRequestException problem)
        {
            var most = http.Features.Get<IHttpMaxRequestBodySizeFeature>()?.MaxRequestBodySize / 1024 / 1024;
            return (null, problem.StatusCode == StatusCodes.Status413PayloadTooLarge
                ? Results.Json($"That's more than the {most}MB that can be sent in one go - send it in parts", statusCode: problem.StatusCode)
                : Results.StatusCode(problem.StatusCode));
        }
    }

    // One that doesn't say how long it is could be any size.
    public static bool IsBig(HttpContext http) =>
        http.Request.ContentLength is { } length ? length > Over : http.Features.Get<IHttpRequestBodyDetectionFeature>()?.CanHaveBody == true;
}
