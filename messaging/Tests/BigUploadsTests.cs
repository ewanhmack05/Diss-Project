using System.Net;
using Microsoft.AspNetCore.Http;

namespace Messaging.Tests;

public class BigUploadsTests(MessagingApiFactory factory) : IClassFixture<MessagingApiFactory>
{
    // Says it's big, and sends nothing until it's let go.
    private class Held(long length) : HttpContent
    {
        private readonly TaskCompletionSource _go = new();

        public void LetGo() => _go.TrySetResult();

        protected override async Task SerializeToStreamAsync(Stream stream, TransportContext? context)
        {
            await _go.Task;
            await stream.WriteAsync("{}"u8.ToArray());
        }

        protected override bool TryComputeLength(out long size)
        {
            size = length;
            return true;
        }
    }

    [Fact]
    public async Task BigOnes_GoOneAtATime_AndOrdinaryOnesDontWait()
    {
        // Following redirects, the client would read the whole body before sending any.
        var client = factory.CreateClient(new() { AllowAutoRedirect = false });
        client.DefaultRequestHeaders.Add("X-Test-User", "alice");
        Held[] big = [new(BigUploads.Over + 1), new(BigUploads.Over + 1)];
        foreach (var one in big) one.Headers.ContentType = new("application/json");
        var first = client.PostAsync("/messages", big[0]);
        await Task.Delay(200);
        big[1].LetGo();
        var second = client.PostAsync("/messages", big[1]);

        var ordinary = await client.PostAsync("/messages", new StringContent("{}", System.Text.Encoding.UTF8, "application/json")).WaitAsync(TimeSpan.FromSeconds(10));
        Assert.Equal(HttpStatusCode.BadRequest, ordinary.StatusCode);
        await Task.Delay(200);
        Assert.False(second.IsCompleted);

        big[0].LetGo();
        Assert.Equal(HttpStatusCode.BadRequest, (await first.WaitAsync(TimeSpan.FromSeconds(10))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await second.WaitAsync(TimeSpan.FromSeconds(10))).StatusCode);
    }

    [Theory]
    [InlineData(100L, false)]
    [InlineData(BigUploads.Over, false)]
    [InlineData(BigUploads.Over + 1, true)]
    public void Big_IsByItsLength(long length, bool big) =>
        Assert.Equal(big, BigUploads.IsBig(new DefaultHttpContext { Request = { ContentLength = length } }));
}
