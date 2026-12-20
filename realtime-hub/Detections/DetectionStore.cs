using System.Collections;
using System.IO.Compression;
using System.Text.Json;
using System.Text.RegularExpressions;

namespace RealtimeHub.Detections;

public enum IngestOutcome { Ok, Invalid, UnknownRun, Conflict }

public record RunStarted(IngestOutcome Outcome, string? Error = null);

public record BatchAdded(IngestOutcome Outcome, string? Error = null, string? SlideId = null, DetectionBatch? Batch = null);

// Batches is how many arrived, MedianLatencyMs the median detect to hub time
// over them (null with none).
public record RunEnded(IngestOutcome Outcome, string? SlideId = null, DetectionEnd? End = null,
    int Batches = 0, int TotalBatches = 0, double? MedianLatencyMs = null);

// The last few runs per slide, in memory only. Each run keeps its batches for
// anyone who joins late or loses their connection, up to maxBacklogPoints
// coordinates; past that it stops keeping any (truncated), though they're still
// pushed. Kept gzipped, about 2.3 bytes a coordinate rather than 8. A slide
// keeps maxRunsPerSlide runs, or fewer if they add up to more than FullRuns
// that are each at that cap. Run ids are unique across the hub while the run
// is kept.
public partial class DetectionStore(TimeProvider time, long maxBacklogPoints = DetectionStore.DefaultMaxBacklogPoints,
    int maxRunsPerSlide = DetectionStore.DefaultMaxRunsPerSlide)
{
    public const long DefaultMaxBacklogPoints = 100_000_000;
    public const int DefaultMaxRunsPerSlide = 50;
    private const int FullRuns = 5;
    public const int MaxIdLength = 128;
    public const int MaxNameLength = 128;
    public const int MaxTotalBatches = 1_000_000;
    public const int MaxClasses = 64;
    public const int MaxAreaPoints = 500;
    public const int MaxSlices = 10_000;

    [GeneratedRegex("^#[0-9A-Fa-f]{6}$")]
    private static partial Regex ColourShape();

    private readonly Lock _lock = new();
    // Oldest first.
    private readonly Dictionary<string, List<Run>> _bySlide = [];
    private readonly Dictionary<string, Run> _byRun = [];

    private sealed class Run(DetectionRun start)
    {
        public readonly DetectionRun Start = start;
        public readonly BitArray Seen = new(start.TotalBatches);
        public readonly List<(int Index, byte[] Zipped)> Kept = [];
        public readonly List<long> Latencies = [];
        public long KeptPoints;
        public bool Truncated;
        public DetectionEnd? Finished;
    }

    public RunStarted Start(DetectionRun run)
    {
        if (InvalidRun(run) is { } error) return new RunStarted(IngestOutcome.Invalid, error);
        lock (_lock)
        {
            if (_byRun.ContainsKey(run.RunId!)) return new RunStarted(IngestOutcome.Conflict, "runId already exists");
            var runs = _bySlide.TryGetValue(run.SlideId!, out var existing) ? existing : _bySlide[run.SlideId!] = [];
            var added = new Run(run);
            runs.Add(added);
            _byRun[run.RunId!] = added;
            // Leaves room for this one to fill up too.
            while (runs.Count > 1 && (runs.Count > maxRunsPerSlide || runs.Sum(r => r.KeptPoints) > (FullRuns - 1) * maxBacklogPoints))
            {
                _byRun.Remove(runs[0].Start.RunId!);
                runs.RemoveAt(0);
            }
        }
        return new RunStarted(IngestOutcome.Ok);
    }

    public BatchAdded Add(string runId, DetectionBatchIn batch)
    {
        var receivedAt = time.GetUtcNow().ToUnixTimeMilliseconds();
        lock (_lock)
        {
            if (!_byRun.TryGetValue(runId, out var run)) return new BatchAdded(IngestOutcome.UnknownRun);
            if (run.Finished is not null) return new BatchAdded(IngestOutcome.Conflict, "the run has finished");
            if (InvalidBatch(run.Start, batch) is { } error) return new BatchAdded(IngestOutcome.Invalid, error);
            if (run.Seen[batch.Index]) return new BatchAdded(IngestOutcome.Invalid, $"batch {batch.Index} was already sent");

            run.Seen[batch.Index] = true;
            run.Latencies.Add(receivedAt - batch.DetectedAt);
            var stamped = new DetectionBatch(runId, batch.Index, batch.Cells!, batch.DetectedAt, batch.SentAt,
                run.Latencies.Count, receivedAt, batch.Slice);
            long points = batch.Cells!.Sum(cell => (long)cell.Length - 1);
            if (!run.Truncated && run.KeptPoints + points <= maxBacklogPoints)
            {
                run.Kept.Add((stamped.Index, Zip(stamped)));
                run.KeptPoints += points;
            }
            else run.Truncated = true;
            return new BatchAdded(IngestOutcome.Ok, SlideId: run.Start.SlideId, Batch: stamped);
        }
    }

    public RunEnded Finish(string runId, DetectionFinishIn finish)
    {
        lock (_lock)
        {
            if (!_byRun.TryGetValue(runId, out var run)) return new RunEnded(IngestOutcome.UnknownRun);
            if (run.Finished is not null) return new RunEnded(IngestOutcome.Conflict);
            run.Finished = new DetectionEnd(runId, finish.FinishedAt, finish.Failed, finish.Cells);
            return new RunEnded(IngestOutcome.Ok, run.Start.SlideId, run.Finished, run.Latencies.Count,
                run.Start.TotalBatches, Median(run.Latencies));
        }
    }

    // Newest first, empty if the slide has none.
    public IReadOnlyList<DetectionSnapshot> Runs(string slideId)
    {
        lock (_lock)
        {
            if (!_bySlide.TryGetValue(slideId, out var runs)) return [];
            return runs.AsEnumerable().Reverse()
                .Select(run => new DetectionSnapshot(run.Start, run.Latencies.Count, run.Finished, run.Truncated))
                .ToList();
        }
    }

    // The run's kept batches except the ones in have, in the order they came.
    // Unzipped one at a time as they're read: a whole slide is ~400 MB.
    public IEnumerable<DetectionBatch> Backlog(string runId, IReadOnlySet<int> have)
    {
        List<byte[]> missing;
        lock (_lock)
        {
            if (!_byRun.TryGetValue(runId, out var run)) return [];
            missing = run.Kept.Where(kept => !have.Contains(kept.Index)).Select(kept => kept.Zipped).ToList();
        }
        return missing.Select(Unzip);
    }

    private static byte[] Zip(DetectionBatch batch)
    {
        using var zipped = new MemoryStream();
        using (var gzip = new GZipStream(zipped, CompressionLevel.Fastest)) JsonSerializer.Serialize(gzip, batch);
        return zipped.ToArray();
    }

    private static DetectionBatch Unzip(byte[] zipped)
    {
        using var gzip = new GZipStream(new MemoryStream(zipped), CompressionMode.Decompress);
        return JsonSerializer.Deserialize<DetectionBatch>(gzip)!;
    }

    public static double? Median(IReadOnlyList<long> values)
    {
        if (values.Count == 0) return null;
        var sorted = values.Order().ToList();
        var mid = sorted.Count / 2;
        return sorted.Count % 2 == 1 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2.0;
    }

    public static string? InvalidRun(DetectionRun run)
    {
        if (string.IsNullOrWhiteSpace(run.RunId) || run.RunId.Length > MaxIdLength)
            return $"runId is 1 to {MaxIdLength} characters";
        if (string.IsNullOrWhiteSpace(run.SlideId) || run.SlideId.Length > MaxIdLength)
            return $"slideId is 1 to {MaxIdLength} characters";
        if (string.IsNullOrWhiteSpace(run.Model) || run.Model.Length > MaxNameLength)
            return $"model is 1 to {MaxNameLength} characters";
        if (string.IsNullOrWhiteSpace(run.Classifier) || run.Classifier.Length > MaxNameLength)
            return $"classifier is 1 to {MaxNameLength} characters";
        if (run.TotalBatches is < 1 or > MaxTotalBatches) return $"totalBatches is 1 to {MaxTotalBatches}";
        if (run.Classes is not { Count: >= 1 and <= MaxClasses }) return $"classes has 1 to {MaxClasses} entries";
        if (run.Area is not null && InvalidArea(run.Area) is { } badArea) return badArea;
        if (run.Slices is < 1 or > MaxSlices) return $"slices is 1 to {MaxSlices}";
        foreach (var c in run.Classes)
        {
            if (c is null || string.IsNullOrWhiteSpace(c.Name)) return "every class needs a name";
            if (c.Colour is null || !ColourShape().IsMatch(c.Colour)) return $"class {c.Name} needs a #RRGGBB colour";
        }
        return null;
    }

    public static string? InvalidArea(double[] area)
    {
        if (area.Length < 6 || area.Length % 2 != 0 || area.Length > MaxAreaPoints * 2)
            return $"area is 3 to {MaxAreaPoints} points, as [x0, y0, ...]";
        if (!area.All(double.IsFinite)) return "coordinates are finite numbers";
        var xs = area.Where((_, i) => i % 2 == 0);
        var ys = area.Where((_, i) => i % 2 == 1);
        return xs.Max() - xs.Min() < 1 || ys.Max() - ys.Min() < 1 ? "area is too small" : null;
    }

    public static string? InvalidBatch(DetectionRun run, DetectionBatchIn batch)
    {
        if (batch.Index < 0 || batch.Index >= run.TotalBatches) return $"index is 0 to {run.TotalBatches - 1}";
        if (batch.Cells is null) return "cells is required";
        if (run.Slices is { } slices ? batch.Slice is null || batch.Slice < 0 || batch.Slice >= slices : batch.Slice is not null)
            return run.Slices is null ? "this run has no slices" : $"slice is 0 to {run.Slices - 1}";
        var classes = run.Classes!.Count;
        foreach (var cell in batch.Cells)
        {
            if (cell is null || cell.Length == 0) return "a cell is [classIndex, x0, y0, ...]";
            var classIndex = cell[0];
            if (classIndex != Math.Floor(classIndex) || classIndex < 0 || classIndex >= classes)
                return $"classIndex is a whole number 0 to {classes - 1}";
            var coordinates = cell.Length - 1;
            if (coordinates < 6 || coordinates % 2 != 0) return "a cell has an even number of coordinates, at least 6";
            for (var i = 1; i < cell.Length; i++)
                if (!double.IsFinite(cell[i])) return "coordinates are finite numbers";
        }
        return null;
    }
}
