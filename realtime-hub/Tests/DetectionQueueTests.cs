using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using RealtimeHub.Auth;
using RealtimeHub.Detections;
using RealtimeHub.Slides;

namespace RealtimeHub.Tests;

public class DetectionQueueStoreTests
{
    private static readonly double[] Square = [10, 10, 20, 10, 20, 20, 10, 20];
    private static readonly DetectionClassifier Lizard = new("lizard", ["Neutrophil", "Epithelial"]);

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = DateTimeOffset.FromUnixTimeMilliseconds(1_797_600_100_000);
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private readonly Clock _clock = new();
    private readonly DetectionQueue _queue;

    public DetectionQueueStoreTests() => _queue = new DetectionQueue(_clock);

    private (RunnerReply Reply, bool Changed) Report(string? running = null) => _queue.Report(new RunnerReport([Lizard], running));

    private DetectionJob Ask(string user = "alice") => _queue.Ask(new DetectionJobIn("003", "lizard", Square), user).Job!;

    [Fact]
    public void Jobs_RunOneAtATime_InOrder()
    {
        Report();
        var first = Ask();
        var second = Ask("bob");

        Assert.Equal(first.Id, Report().Reply.Start!.Id);
        Assert.Null(Report(first.Id).Reply.Start);
        Assert.Equal([JobStatus.Running, JobStatus.Queued], _queue.State().Jobs.Select(j => j.Status));
        Assert.True(_queue.Finish(first.Id, null));
        Assert.Equal(second.Id, Report().Reply.Start!.Id);
        Assert.Equal([second.Id], _queue.State().Jobs.Select(j => j.Id));
    }

    [Fact]
    public void WithoutTheRunner_NothingCanBeAskedFor()
    {
        Assert.Equal("The detection PC isn't connected", _queue.Ask(new DetectionJobIn("003", "lizard", Square), "alice").Error);

        Report();
        Assert.Single(_queue.State().Classifiers);
        _clock.Now += DetectionQueue.RunnerTimeout;
        Assert.Empty(_queue.State().Classifiers);
        Assert.Null(_queue.Ask(new DetectionJobIn("003", "lizard", Square), "alice").Job);
        Assert.True(Report().Changed);
        Assert.False(Report().Changed);
    }

    [Fact]
    public void ABadRequest_IsRefused()
    {
        Report();
        string? Refused(DetectionJobIn asked) => _queue.Ask(asked, "alice").Error;

        Assert.NotNull(Refused(new DetectionJobIn("", "lizard", Square)));
        Assert.NotNull(Refused(new DetectionJobIn("003", "nucls_main", Square)));
        Assert.NotNull(Refused(new DetectionJobIn("003", "lizard", null)));
        Assert.NotNull(Refused(new DetectionJobIn("003", "lizard", [1, 2, 3, 4])));
        Assert.NotNull(Refused(new DetectionJobIn("003", "lizard", [1, 2, 3, 4, 5, double.NaN])));
        Assert.NotNull(Refused(new DetectionJobIn("003", "lizard", [5, 1, 5, 9, 5, 20])));
        Assert.NotNull(Refused(new DetectionJobIn("003", "lizard", new double[DetectionStore.MaxAreaPoints * 2 + 2])));
        Assert.Empty(_queue.State().Jobs);
    }

    [Fact]
    public void OnePerson_CantFillTheQueue()
    {
        Report();
        for (var i = 0; i < DetectionQueue.MaxWaitingEach; i++) Assert.NotNull(Ask());
        Assert.Null(Ask());
        Assert.NotNull(Ask("bob"));
    }

    [Fact]
    public void Cancel_DropsAWaitingOne_StopsARunningOne_AndIsOnlyForYourOwn()
    {
        Report();
        var running = Ask();
        var waiting = Ask();
        Report();

        Assert.False(_queue.Cancel(running.Id, "bob"));
        Assert.False(_queue.Cancel("nope", "alice"));
        Assert.True(_queue.Cancel(waiting.Id, "alice"));
        Assert.False(Report(running.Id).Reply.Cancel);
        Assert.True(_queue.Cancel(running.Id, "alice"));
        Assert.Equal(JobStatus.Stopping, _queue.State().Jobs.Single().Status);
        Assert.True(Report(running.Id).Reply.Cancel);
        // It was asked to stop, so stopping isn't a failure.
        Assert.True(_queue.Finish(running.Id, "Detection failed"));
        Assert.Empty(_queue.State().Jobs);
    }

    [Fact]
    public void AFailedOne_SaysWhy_UntilItsDismissed()
    {
        Report();
        var job = Ask();
        Report();

        Assert.True(_queue.Finish(job.Id, "There's no tissue in that area"));
        Assert.False(_queue.Finish(job.Id, null));
        var failed = Assert.Single(_queue.State().Jobs);
        Assert.Equal((JobStatus.Failed, "There's no tissue in that area"), (failed.Status, failed.Error));
        Assert.Null(Report().Reply.Start);
        Assert.True(_queue.Cancel(job.Id, "alice"));
        Assert.Empty(_queue.State().Jobs);
    }

    [Fact]
    public void ARunnerThatCameBackWithoutItsJob_FailsIt()
    {
        Report();
        var lost = Ask();
        var next = Ask();
        Report();

        var (reply, changed) = Report();

        Assert.True(changed);
        Assert.Equal(next.Id, reply.Start!.Id);
        Assert.Equal(JobStatus.Failed, _queue.State().Jobs.Single(j => j.Id == lost.Id).Status);
    }

    [Fact]
    public void AJobFromBeforeAHubRestart_CarriesOn()
    {
        var (reply, _) = Report("from-before");

        Assert.Null(reply.Start);
        Assert.False(reply.Cancel);
        Assert.False(_queue.Finish("from-before", null));
    }
}

// The same over the hub and the runner's endpoints. The queue is shared by
// every test here, so there's one at a time and each leaves it empty.
public class DetectionQueueHubTests(DetectionFactory factory, UnkeyedDetectionFactory unkeyed)
    : IClassFixture<DetectionFactory>, IClassFixture<UnkeyedDetectionFactory>
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);
    private static readonly double[] Square = [10, 10, 20, 10, 20, 20, 10, 20];

    private async Task<HubConnection> Connect(string query)
    {
        var server = factory.Server;
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(server.BaseAddress, $"/hubs/detections?{query}"), options =>
            {
                options.Transports = HttpTransportType.WebSockets;
                options.SkipNegotiation = true;
                options.WebSocketFactory = async (context, ct) =>
                    await server.CreateWebSocketClient().ConnectAsync(context.Uri, ct);
            })
            .AddJsonProtocol(options => HubJson.Configure(options.PayloadSerializerOptions))
            .Build();
        await connection.StartAsync();
        return connection;
    }

    private static async Task<HttpResponseMessage> Post(HubFactory app, string path, object body, string? key = DetectionFactory.Key)
    {
        using var client = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        if (key is not null) request.Headers.Add(DetectionEndpoints.KeyHeader, key);
        return await client.SendAsync(request);
    }

    private static object Report(string? running = null) =>
        new { classifiers = new[] { new { name = "lizard", classes = new[] { "Neutrophil" } } }, running };

    [Fact]
    public async Task AnAskedForRun_ReachesTheRunner_AndEveryoneSeesIt()
    {
        await Post(factory, "/detections/runner", Report());
        await using var alice = await Connect("test-user=alice");
        await using var bob = await Connect("test-user=bob");
        var seen = new TaskCompletionSource<DetectionQueueState>(TaskCreationOptions.RunContinuationsAsynchronously);
        bob.On<DetectionQueueState>(nameof(IDetectionClient.QueueChanged), state => seen.TrySetResult(state));

        var job = await alice.InvokeAsync<DetectionJob>("RequestRun", new DetectionJobIn("003", "lizard", Square));

        Assert.Equal(job.Id, (await seen.Task.WaitAsync(Timeout)).Jobs.Single().Id);
        Assert.Equal("alice", job.RequestedBy);
        // As the runner reads it.
        var reply = await (await Post(factory, "/detections/runner", Report())).Content.ReadFromJsonAsync<JsonElement>();
        var start = reply.GetProperty("start");
        Assert.Equal(job.Id, start.GetProperty("id").GetString());
        Assert.Equal("003", start.GetProperty("slideId").GetString());
        Assert.Equal("lizard", start.GetProperty("classifier").GetString());
        Assert.Equal(Square, start.GetProperty("area").EnumerateArray().Select(v => v.GetDouble()));
        Assert.False(reply.GetProperty("cancel").GetBoolean());

        await bob.InvokeAsync("CancelRun", job.Id);
        Assert.Equal(JobStatus.Running, (await bob.InvokeAsync<DetectionQueueState>("Queue")).Jobs.Single().Status);
        await alice.InvokeAsync("CancelRun", job.Id);
        Assert.Equal(JobStatus.Stopping, (await bob.InvokeAsync<DetectionQueueState>("Queue")).Jobs.Single().Status);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(factory, $"/detections/jobs/{job.Id}/finish", new { error = "stopped" })).StatusCode);
        Assert.Empty((await bob.InvokeAsync<DetectionQueueState>("Queue")).Jobs);
        Assert.Equal(HttpStatusCode.NotFound, (await Post(factory, $"/detections/jobs/{job.Id}/finish", new { error = (string?)null })).StatusCode);
    }

    [Fact]
    public async Task AGuest_CanSeeTheQueue_ButNotAddToIt()
    {
        await Post(factory, "/detections/runner", Report());
        var token = factory.Services.GetRequiredService<GuestTokenIssuer>().Mint(Guid.NewGuid(), DateTimeOffset.UtcNow.AddHours(1))!.Token;
        await using var guest = await Connect($"access_token={token}");

        Assert.Single((await guest.InvokeAsync<DetectionQueueState>("Queue")).Classifiers);
        var refused = await Assert.ThrowsAsync<HubException>(() =>
            guest.InvokeAsync<DetectionJob>("RequestRun", new DetectionJobIn("003", "lizard", Square)));
        Assert.Contains("Sign in", refused.Message);
        await Assert.ThrowsAsync<HubException>(() => guest.InvokeAsync("CancelRun", "any"));
    }

    [Theory]
    [InlineData("/detections/runner")]
    [InlineData("/detections/jobs/any/finish")]
    public async Task TheRunnersEndpoints_WantTheKey(string path)
    {
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(factory, path, Report(), key: null)).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await Post(factory, path, Report(), key: "wrong")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Post(unkeyed, path, Report())).StatusCode);
    }

    [Fact]
    public async Task ARunsArea_IsCheckedAndPassedOn()
    {
        var slideId = $"slide-{Guid.NewGuid():N}";
        Dictionary<string, object?> Start(double[] area) => new()
        {
            ["runId"] = Guid.NewGuid().ToString(), ["slideId"] = slideId, ["totalBatches"] = 3, ["model"] = "m", ["classifier"] = "lizard",
            ["classes"] = new[] { new { name = "Neutrophil", colour = "#5C14BA" } }, ["startedAt"] = 1, ["area"] = area,
        };
        Assert.Equal(HttpStatusCode.BadRequest, (await Post(factory, "/detections/runs", Start([1, 2, 3]))).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await Post(factory, "/detections/runs", Start(Square))).StatusCode);
        await using var alice = await Connect("test-user=alice");

        Assert.Equal(Square, Assert.Single(await alice.InvokeAsync<List<DetectionSnapshot>>("Watch", slideId)).Run.Area);
    }
}
