namespace RealtimeHub.Detections;

// Shapes for live cell detection - see docs/live-detection.md. Times are Unix
// milliseconds. A cell is [classIndex, x0, y0, x1, y1, ...], kept as doubles
// so fractional coordinates pass.

public record DetectionClass(string? Name, string? Colour);

// The start body, as the relay sent it. Area is [x0, y0, x1, y1, ...], null
// for a whole slide. Slices is how many sections a run on a z-stack covers,
// null for a flat slide, and each of its batches says which Slice it's on.
public record DetectionRun(
    string? RunId,
    string? SlideId,
    int TotalBatches,
    string? Model,
    string? Classifier,
    IReadOnlyList<DetectionClass>? Classes,
    long StartedAt,
    double[]? Area = null,
    int? Slices = null);

public record DetectionBatchIn(int Index, double[][]? Cells, long DetectedAt, long SentAt, int? Slice = null);

// The batch body plus what the hub adds.
public record DetectionBatch(
    string RunId,
    int Index,
    double[][] Cells,
    long DetectedAt,
    long SentAt,
    int Done,
    long ReceivedAt,
    int? Slice = null);

// Cells is the count after doubles were removed, when it got that far.
public record DetectionFinishIn(long FinishedAt, bool Failed, long? Cells);

public record DetectionEnd(string RunId, long FinishedAt, bool Failed, long? Cells);

// Done is how many batches have come in. The batches themselves come from
// DetectionHub.Backlog.
public record DetectionSnapshot(
    DetectionRun Run,
    int Done,
    DetectionEnd? Finished,
    bool Truncated);

// A model the detection PC can run, and what it tells apart.
public record DetectionClassifier(string Name, IReadOnlyList<string> Classes);

public record DetectionJobIn(string? SlideId, string? Classifier, double[]? Area);

public enum JobStatus { Queued, Running, Stopping, Failed }

// Error is why it failed, only set on a failed one.
public record DetectionJob(
    string Id,
    string SlideId,
    string Classifier,
    double[] Area,
    string RequestedBy,
    long RequestedAt,
    JobStatus Status,
    string? Error = null);

// No classifiers means the detection PC isn't connected.
public record DetectionQueueState(IReadOnlyList<DetectionClassifier> Classifiers, IReadOnlyList<DetectionJob> Jobs);

// Running is the job the runner's on, or null when it's free.
public record RunnerReport(IReadOnlyList<DetectionClassifier>? Classifiers, string? Running);

public record RunnerReply(DetectionJob? Start, bool Cancel);

public record JobFinishIn(string? Error);
