using Microsoft.AspNetCore.SignalR;
using RealtimeHub.Auth;

namespace RealtimeHub.Detections;

public interface IDetectionClient
{
    Task RunStarted(DetectionRun run);
    Task BatchDetected(DetectionBatch batch);
    Task RunFinished(DetectionEnd end);
    Task QueueChanged(DetectionQueueState state);
}

// Live cell detection, for anyone looking at a slide - see
// docs/live-detection.md. Batches come in over HTTP (DetectionEndpoints.cs);
// viewers watch here, and ask for runs on an area. One group per slide.
public class DetectionHub(DetectionStore store, DetectionQueue queue, TimeProvider time, ILogger<DetectionHub> logger) : Hub<IDetectionClient>
{
    public static string GroupName(string slideId) => $"detections:{slideId}";

    // Joins before taking the snapshot so nothing falls between them. A batch
    // can then be both pushed and in the Backlog, so the viewer keys batches by
    // runId and index.
    public async Task<IReadOnlyList<DetectionSnapshot>> Watch(string slideId)
    {
        CheckSlideId(slideId);
        await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(slideId));
        return store.Runs(slideId);
    }

    // The batches this viewer doesn't have, after Watch. have is the indexes it
    // does, so coming back from a lost connection only fetches the gap.
    public IAsyncEnumerable<DetectionBatch> Backlog(string runId, int[] have) =>
        store.Backlog(runId, have.ToHashSet()).ToAsyncEnumerable();

    // The hub's time, for a viewer to work out how far off its own clock is.
    public long Clock() => time.GetUtcNow().ToUnixTimeMilliseconds();

    // Runs waiting and running, on every slide since they share one PC.
    // Changes are pushed to everyone.
    public DetectionQueueState Queue() => queue.State();

    // Runs the detector on part of a slide. Not for guests: a run takes the
    // detection PC over until it's done.
    public async Task<DetectionJob> RequestRun(DetectionJobIn asked)
    {
        var userId = SignedInUserId();
        var (job, error) = queue.Ask(asked, userId);
        if (job is null) throw new HubException(error);
        logger.LogInformation("{UserId} asked for detection run {RunId} on an area of slide {SlideId} ({Classifier})",
            userId, job.Id, job.SlideId, job.Classifier);
        await Clients.All.QueueChanged(queue.State());
        return job;
    }

    // Only your own.
    public async Task CancelRun(string jobId)
    {
        if (queue.Cancel(jobId, SignedInUserId())) await Clients.All.QueueChanged(queue.State());
    }

    private string SignedInUserId()
    {
        var user = Context.User ?? throw new HubException("Sign in first");
        if (user.IsGuest()) throw new HubException("Sign in to run detection");
        return user.UserId();
    }

    public Task Unwatch(string slideId)
    {
        CheckSlideId(slideId);
        return Groups.RemoveFromGroupAsync(Context.ConnectionId, GroupName(slideId));
    }

    private static void CheckSlideId(string slideId)
    {
        if (string.IsNullOrWhiteSpace(slideId) || slideId.Length > DetectionStore.MaxIdLength)
            throw new HubException($"slideId is 1 to {DetectionStore.MaxIdLength} characters");
    }
}
