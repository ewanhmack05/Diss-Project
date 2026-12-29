using System.Threading.RateLimiting;
using Microsoft.AspNetCore.SignalR;

namespace RealtimeHub.Slides;

// How often one connection can call a hub. The viewer sends where you're
// looking, your screen and each tool 10 times a second at most, and a message a
// letter while you type. SendAnnotationOp isn't counted, since a bulk change
// sends one for each annotation all at once, and only editors can call it.
public class CallLimit : IHubFilter
{
    public const int Burst = 300;
    public const int PerSecond = 100;

    public async ValueTask<object?> InvokeMethodAsync(HubInvocationContext call, Func<HubInvocationContext, ValueTask<object?>> next)
    {
        if (call.HubMethodName != nameof(SlideHub.SendAnnotationOp)
            && call.Context.Items.TryGetValue(typeof(CallLimit), out var limiter) && !((RateLimiter)limiter!).AttemptAcquire().IsAcquired)
            throw new HubException("That's too much at once - slow down");
        return await next(call);
    }

    public Task OnConnectedAsync(HubLifetimeContext context, Func<HubLifetimeContext, Task> next)
    {
        context.Context.Items[typeof(CallLimit)] = new TokenBucketRateLimiter(new TokenBucketRateLimiterOptions
        {
            TokenLimit = Burst,
            TokensPerPeriod = PerSecond / 10,
            ReplenishmentPeriod = TimeSpan.FromMilliseconds(100),
            QueueLimit = 0,
        });
        return next(context);
    }

    public async Task OnDisconnectedAsync(HubLifetimeContext context, Exception? exception, Func<HubLifetimeContext, Exception?, Task> next)
    {
        if (context.Context.Items.TryGetValue(typeof(CallLimit), out var limiter)) ((RateLimiter)limiter!).Dispose();
        await next(context, exception);
    }
}
