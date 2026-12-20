using Microsoft.AspNetCore.SignalR;

namespace RealtimeHub.Detections;

public record JobAsked(DetectionJob? Job, string? Error = null);

// Area runs waiting for the detection PC, in memory only - see
// docs/live-detection.md. The runner there (scripts/cellvit/runner.py) reports
// in every couple of seconds and is handed the next one when it's free, so
// nothing has to be able to reach that PC. A job's id becomes its run's id.
public class DetectionQueue(TimeProvider time)
{
    public const int MaxWaiting = 20;
    public const int MaxWaitingEach = 5;
    public const int MaxFailedKept = 20;
    public static readonly TimeSpan RunnerTimeout = TimeSpan.FromSeconds(15);

    private readonly Lock _lock = new();
    // Oldest first, which is the order they run in.
    private readonly List<DetectionJob> _jobs = [];
    private IReadOnlyList<DetectionClassifier> _classifiers = [];
    private DateTimeOffset _runnerSeen = DateTimeOffset.MinValue;

    public DetectionQueueState State()
    {
        lock (_lock) return new DetectionQueueState(Online() ? _classifiers : [], _jobs.ToList());
    }

    public JobAsked Ask(DetectionJobIn asked, string userId)
    {
        if (string.IsNullOrWhiteSpace(asked.SlideId) || asked.SlideId.Length > DetectionStore.MaxIdLength)
            return new JobAsked(null, $"slideId is 1 to {DetectionStore.MaxIdLength} characters");
        if (asked.Area is null) return new JobAsked(null, "Draw an area first");
        if (DetectionStore.InvalidArea(asked.Area) is { } error) return new JobAsked(null, error);
        lock (_lock)
        {
            if (!Online()) return new JobAsked(null, "The detection PC isn't connected");
            if (_classifiers.All(c => c.Name != asked.Classifier)) return new JobAsked(null, "The detection PC doesn't have that model");
            var waiting = _jobs.Where(j => j.Status == JobStatus.Queued).ToList();
            if (waiting.Count >= MaxWaiting) return new JobAsked(null, "Too many runs are waiting already");
            if (waiting.Count(j => j.RequestedBy == userId) >= MaxWaitingEach)
                return new JobAsked(null, $"You already have {MaxWaitingEach} runs waiting");
            var job = new DetectionJob(Guid.NewGuid().ToString("D"), asked.SlideId, asked.Classifier!, asked.Area, userId,
                time.GetUtcNow().ToUnixTimeMilliseconds(), JobStatus.Queued);
            _jobs.Add(job);
            return new JobAsked(job);
        }
    }

    // Takes a waiting or failed one off the list, or asks the runner to stop a
    // running one. Only whoever asked for it can. False if there's nothing to do.
    public bool Cancel(string jobId, string userId)
    {
        lock (_lock)
        {
            var i = _jobs.FindIndex(j => j.Id == jobId && j.RequestedBy == userId);
            if (i < 0 || _jobs[i].Status == JobStatus.Stopping) return false;
            if (_jobs[i].Status == JobStatus.Running) _jobs[i] = _jobs[i] with { Status = JobStatus.Stopping };
            else _jobs.RemoveAt(i);
            return true;
        }
    }

    // The runner saying it's there, and what it's running. Changed is whether
    // anyone watching needs telling.
    public (RunnerReply Reply, bool Changed) Report(RunnerReport report)
    {
        lock (_lock)
        {
            var changed = !Online();
            _runnerSeen = time.GetUtcNow();
            _classifiers = report.Classifiers ?? [];
            // It was restarted during these, so they're not coming back.
            foreach (var lost in _jobs.Where(j => j.Status is (JobStatus.Running or JobStatus.Stopping) && j.Id != report.Running).ToList())
            {
                End(lost, "The detection PC stopped during this run");
                changed = true;
            }
            // Not one of ours: the hub restarted during it. It carries on.
            if (report.Running is not null)
                return (new RunnerReply(null, _jobs.Any(j => j.Id == report.Running && j.Status == JobStatus.Stopping)), changed);

            var next = _jobs.FindIndex(j => j.Status == JobStatus.Queued);
            if (next < 0) return (new RunnerReply(null, false), changed);
            _jobs[next] = _jobs[next] with { Status = JobStatus.Running };
            return (new RunnerReply(_jobs[next], false), true);
        }
    }

    // False for a job the hub doesn't have.
    public bool Finish(string jobId, string? error)
    {
        lock (_lock)
        {
            if (_jobs.Find(j => j.Id == jobId && j.Status is (JobStatus.Running or JobStatus.Stopping)) is not { } job) return false;
            End(job, error);
            return true;
        }
    }

    private void End(DetectionJob job, string? error)
    {
        // A finished one is its run now, and a stopped one was asked to stop.
        if (error is null || job.Status == JobStatus.Stopping)
        {
            _jobs.Remove(job);
            return;
        }
        _jobs[_jobs.IndexOf(job)] = job with { Status = JobStatus.Failed, Error = error };
        while (_jobs.Count(j => j.Status == JobStatus.Failed) > MaxFailedKept)
            _jobs.Remove(_jobs.First(j => j.Status == JobStatus.Failed));
    }

    private bool Online() => time.GetUtcNow() - _runnerSeen < RunnerTimeout;
}

// Tells viewers when the runner goes quiet - it can't say so itself.
public class RunnerWatch(DetectionQueue queue, IHubContext<DetectionHub, IDetectionClient> hub) : BackgroundService
{
    protected override async Task ExecuteAsync(CancellationToken stopping)
    {
        using var timer = new PeriodicTimer(TimeSpan.FromSeconds(5));
        var was = false;
        while (await timer.WaitForNextTickAsync(stopping))
        {
            var state = queue.State();
            var online = state.Classifiers.Count > 0;
            if (was && !online) await hub.Clients.All.QueueChanged(state);
            was = online;
        }
    }
}
