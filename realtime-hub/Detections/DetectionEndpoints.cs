using System.Diagnostics.Metrics;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.SignalR;

namespace RealtimeHub.Detections;

// Where the relay posts a run's batches - see docs/live-detection.md. No
// sign-in, just X-Detection-Key matching Detections:IngestKey, and the
// endpoints aren't there at all without that setting.
public static class DetectionEndpoints
{
    public const string KeyHeader = "X-Detection-Key";
    public const string MeterName = "RealtimeHub.Detections";
    public const string LatencyHistogram = "detections.batch.latency";
    // A batch is a few hundred KB.
    public const long MaxBatchBytes = 8 * 1024 * 1024;

    private static readonly Meter Meter = new(MeterName);
    private static readonly Histogram<double> Latency =
        Meter.CreateHistogram<double>(LatencyHistogram, "ms", "Time from a batch being detected to reaching the hub");

    public static void MapDetections(this WebApplication app)
    {
        var group = app.MapGroup("/detections").AllowAnonymous();

        MapRunner(group);

        group.MapPost("/runs", async (HttpContext http, DetectionStore store,
            IHubContext<DetectionHub, IDetectionClient> hub, ILoggerFactory loggers) =>
        {
            if (Refused(http) is { } refused) return refused;
            if (await Read<DetectionRun>(http) is not { } run) return Results.BadRequest(new { error = "a body is required" });
            var started = store.Start(run);
            if (started.Outcome == IngestOutcome.Invalid) return Results.BadRequest(new { error = started.Error });
            if (started.Outcome == IngestOutcome.Conflict) return Results.Conflict(new { error = started.Error });

            loggers.CreateLogger(typeof(DetectionEndpoints)).LogInformation(
                "Detection run {RunId} started on slide {SlideId} ({Model}, {Classifier}), {TotalBatches} batches",
                run.RunId, run.SlideId, run.Model, run.Classifier, run.TotalBatches);
            await hub.Clients.Group(DetectionHub.GroupName(run.SlideId!)).RunStarted(run);
            return Results.NoContent();
        });

        group.MapPost("/runs/{runId}/batches", async (string runId, HttpContext http, DetectionStore store,
            IHubContext<DetectionHub, IDetectionClient> hub) =>
        {
            if (Refused(http) is { } refused) return refused;
            if (await Read<DetectionBatchIn>(http) is not { } batch) return Results.BadRequest(new { error = "a body is required" });
            var added = store.Add(runId, batch);
            switch (added.Outcome)
            {
                case IngestOutcome.UnknownRun: return Results.NotFound();
                case IngestOutcome.Conflict: return Results.Conflict(new { error = added.Error });
                case IngestOutcome.Invalid: return Results.BadRequest(new { error = added.Error });
            }

            var stamped = added.Batch!;
            Latency.Record(stamped.ReceivedAt - stamped.DetectedAt);
            await hub.Clients.Group(DetectionHub.GroupName(added.SlideId!)).BatchDetected(stamped);
            return Results.NoContent();
        }).WithMetadata(new RequestSizeLimitAttribute(MaxBatchBytes));

        group.MapPost("/runs/{runId}/finish", async (string runId, HttpContext http, DetectionStore store,
            IHubContext<DetectionHub, IDetectionClient> hub, ILoggerFactory loggers) =>
        {
            if (Refused(http) is { } refused) return refused;
            if (await Read<DetectionFinishIn>(http) is not { } finish) return Results.BadRequest(new { error = "a body is required" });
            var ended = store.Finish(runId, finish);
            if (ended.Outcome == IngestOutcome.UnknownRun) return Results.NotFound();
            if (ended.Outcome == IngestOutcome.Conflict) return Results.Conflict(new { error = "the run has already finished" });

            loggers.CreateLogger(typeof(DetectionEndpoints)).LogInformation(
                "Detection run {RunId} on slide {SlideId} {Outcome} with {Batches} of {TotalBatches} batches, median detect to hub {MedianLatencyMs} ms",
                runId, ended.SlideId, finish.Failed ? "failed" : "finished", ended.Batches, ended.TotalBatches, ended.MedianLatencyMs);
            await hub.Clients.Group(DetectionHub.GroupName(ended.SlideId!)).RunFinished(ended.End!);
            return Results.NoContent();
        });
    }

    // The detection PC's runner - see scripts/cellvit/runner.py.
    private static void MapRunner(RouteGroupBuilder group)
    {
        group.MapPost("/runner", async (HttpContext http, DetectionQueue queue, IHubContext<DetectionHub, IDetectionClient> hub) =>
        {
            if (Refused(http) is { } refused) return refused;
            if (await Read<RunnerReport>(http) is not { } report) return Results.BadRequest(new { error = "a body is required" });
            var (reply, changed) = queue.Report(report);
            if (changed) await hub.Clients.All.QueueChanged(queue.State());
            return Results.Ok(reply);
        });

        group.MapPost("/jobs/{jobId}/finish", async (string jobId, HttpContext http, DetectionQueue queue,
            IHubContext<DetectionHub, IDetectionClient> hub, ILoggerFactory loggers) =>
        {
            if (Refused(http) is { } refused) return refused;
            if (await Read<JobFinishIn>(http) is not { } finish) return Results.BadRequest(new { error = "a body is required" });
            if (!queue.Finish(jobId, finish.Error)) return Results.NotFound();
            loggers.CreateLogger(typeof(DetectionEndpoints)).LogInformation(
                "Detection job {RunId} ended: {Error}", jobId, finish.Error ?? "done");
            await hub.Clients.All.QueueChanged(queue.State());
            return Results.NoContent();
        });
    }

    // Checked before the body is read, so a missing setting or wrong key
    // answers the same whatever was sent. Hashed first so the compare doesn't
    // give away the key's length either.
    private static IResult? Refused(HttpContext http)
    {
        var key = http.RequestServices.GetRequiredService<IConfiguration>()["Detections:IngestKey"];
        if (string.IsNullOrEmpty(key)) return Results.NotFound();
        var sent = http.Request.Headers[KeyHeader].ToString();
        return CryptographicOperations.FixedTimeEquals(
            SHA256.HashData(Encoding.UTF8.GetBytes(sent)), SHA256.HashData(Encoding.UTF8.GetBytes(key)))
            ? null : Results.Unauthorized();
    }

    // Null for a body that isn't JSON of the right shape.
    private static async Task<T?> Read<T>(HttpContext http) where T : class
    {
        try
        {
            return await http.Request.ReadFromJsonAsync<T>(http.RequestAborted);
        }
        catch (Exception e) when (e is JsonException or InvalidOperationException)
        {
            return null;
        }
    }
}
