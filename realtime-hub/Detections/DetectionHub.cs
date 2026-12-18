using Microsoft.AspNetCore.SignalR;

namespace RealtimeHub.Detections;

public interface IDetectionClient
{
    Task RunStarted(DetectionRun run);
    Task BatchDetected(DetectionBatch batch);
    Task RunFinished(DetectionEnd end);
}

// Live cell detection, for anyone looking at a slide - see
// docs/live-detection.md. Batches come in over HTTP (DetectionEndpoints.cs);
// this only lets viewers watch. One group per slide.
public class DetectionHub(DetectionStore store) : Hub<IDetectionClient>
{
    public static string GroupName(string slideId) => $"detections:{slideId}";

    // Joins before taking the snapshot so nothing falls between them. A batch
    // can then show up in both, so the viewer keys batches by runId and index.
    public async Task<IReadOnlyList<DetectionSnapshot>> Watch(string slideId)
    {
        CheckSlideId(slideId);
        await Groups.AddToGroupAsync(Context.ConnectionId, GroupName(slideId));
        return store.Runs(slideId);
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
