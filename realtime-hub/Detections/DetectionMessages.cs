namespace RealtimeHub.Detections;

// Shapes for live cell detection - see docs/live-detection.md. Times are Unix
// milliseconds. A cell is [classIndex, x0, y0, x1, y1, ...], kept as doubles
// so fractional coordinates pass.

public record DetectionClass(string? Name, string? Colour);

// The start body, as the relay sent it.
public record DetectionRun(
    string? RunId,
    string? SlideId,
    int TotalBatches,
    string? Model,
    string? Classifier,
    IReadOnlyList<DetectionClass>? Classes,
    long StartedAt);

public record DetectionBatchIn(int Index, double[][]? Cells, long DetectedAt, long SentAt);

// The batch body plus what the hub adds.
public record DetectionBatch(
    string RunId,
    int Index,
    double[][] Cells,
    long DetectedAt,
    long SentAt,
    int Done,
    long ReceivedAt);

// Cells is the count after doubles were removed, when it got that far.
public record DetectionFinishIn(long FinishedAt, bool Failed, long? Cells);

public record DetectionEnd(string RunId, long FinishedAt, bool Failed, long? Cells);

public record DetectionSnapshot(
    DetectionRun Run,
    IReadOnlyList<DetectionBatch> Batches,
    DetectionEnd? Finished,
    bool Truncated);
