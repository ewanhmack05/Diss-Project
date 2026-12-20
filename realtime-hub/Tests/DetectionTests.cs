using System.Diagnostics.Metrics;
using System.Net;
using System.Net.Http.Json;
using System.Text;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Http.Metadata;
using Microsoft.AspNetCore.Routing;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.AspNetCore.SignalR;
using Microsoft.AspNetCore.SignalR.Client;
using Microsoft.Extensions.DependencyInjection;
using RealtimeHub.Detections;
using RealtimeHub.Slides;

namespace RealtimeHub.Tests;

// DetectionStore on its own, with a clock that only moves when told to.
public class DetectionStoreTests
{
    private static readonly DateTimeOffset Now = DateTimeOffset.FromUnixTimeMilliseconds(1_797_600_100_000);

    private sealed class Clock : TimeProvider
    {
        public DateTimeOffset Now = DetectionStoreTests.Now;
        public override DateTimeOffset GetUtcNow() => Now;
    }

    private static DetectionRun Run(string runId, string slideId = "003", int totalBatches = 10) => new(
        runId, slideId, totalBatches, "CellViT++ SAM-H x40", "midog",
        [new DetectionClass("Mitotic", "#5C14BA"), new DetectionClass("Hard-Negative", "#FF0000")], 1);

    private static double[] Cell(int classIndex = 0, int points = 3) =>
        [classIndex, .. Enumerable.Range(0, points * 2).Select(i => (double)i)];

    private static DetectionBatchIn Batch(int index, long detectedAt, params double[][] cells) =>
        new(index, cells.Length == 0 ? [Cell()] : cells, detectedAt, detectedAt + 1);

    [Fact]
    public void Batches_AreStampedWithTheClock_AndCounted()
    {
        var clock = new Clock();
        var store = new DetectionStore(clock);
        store.Start(Run("r1"));

        var first = store.Add("r1", Batch(4, Now.ToUnixTimeMilliseconds() - 30));
        clock.Now = Now.AddMilliseconds(5);
        var second = store.Add("r1", Batch(0, Now.ToUnixTimeMilliseconds() - 10));

        Assert.Equal(IngestOutcome.Ok, first.Outcome);
        Assert.Equal("003", first.SlideId);
        Assert.Equal(Now.ToUnixTimeMilliseconds(), first.Batch!.ReceivedAt);
        Assert.Equal(1, first.Batch.Done);
        Assert.Equal("r1", first.Batch.RunId);
        Assert.Equal(Now.ToUnixTimeMilliseconds() + 5, second.Batch!.ReceivedAt);
        Assert.Equal(2, second.Batch.Done);
    }

    [Fact]
    public void Finish_GivesTheBatchCount_AndMedianLatency()
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));
        var now = Now.ToUnixTimeMilliseconds();
        store.Add("r1", Batch(0, now - 10));
        store.Add("r1", Batch(1, now - 40));
        store.Add("r1", Batch(2, now - 20));

        var ended = store.Finish("r1", new DetectionFinishIn(now, false, 412003));

        Assert.Equal(IngestOutcome.Ok, ended.Outcome);
        Assert.Equal(3, ended.Batches);
        Assert.Equal(10, ended.TotalBatches);
        Assert.Equal(20, ended.MedianLatencyMs);
        Assert.Equal(new DetectionEnd("r1", now, false, 412003), ended.End);
        Assert.Equal(IngestOutcome.Conflict, store.Finish("r1", new DetectionFinishIn(now, false, null)).Outcome);
        Assert.Equal(IngestOutcome.Conflict, store.Add("r1", Batch(3, now)).Outcome);
    }

    [Fact]
    public void Median_HandlesOddEvenAndEmpty()
    {
        Assert.Null(DetectionStore.Median([]));
        Assert.Equal(7, DetectionStore.Median([7]));
        Assert.Equal(2.5, DetectionStore.Median([4, 1, 3, 2]));
        Assert.Equal(3, DetectionStore.Median([5, 1, 3]));
    }

    [Fact]
    public void Runs_AreNewestFirst_AndTheOldestGoesPastTheCap()
    {
        var store = new DetectionStore(new Clock(), maxRunsPerSlide: 2);
        store.Start(Run("a"));
        store.Start(Run("b"));
        store.Start(Run("other", slideId: "004"));
        store.Start(Run("c"));

        Assert.Equal(["c", "b"], store.Runs("003").Select(r => r.Run.RunId));
        Assert.Equal(["other"], store.Runs("004").Select(r => r.Run.RunId));
        Assert.Empty(store.Runs("nope"));
        // Dropped, so it's not a run the hub has any more - and its id is free.
        Assert.Equal(IngestOutcome.UnknownRun, store.Add("a", Batch(0, 0)).Outcome);
        Assert.Equal(IngestOutcome.Ok, store.Start(Run("a")).Outcome);
    }

    [Fact]
    public void SmallRunsDontPushOutABigOne_ButTheirTotalIsCapped()
    {
        // Each batch here is 12 coordinates, so a run with one is as big as a run gets.
        var store = new DetectionStore(new Clock(), maxBacklogPoints: 12);
        store.Start(Run("big"));
        Assert.Equal(IngestOutcome.Ok, store.Add("big", Batch(0, 0, Cell(), Cell())).Outcome);
        for (var i = 0; i < 20; i++) store.Start(Run($"small{i}"));
        Assert.Contains("big", store.Runs("003").Select(r => r.Run.RunId));

        foreach (var id in new[] { "b", "c", "d", "e" })
        {
            store.Start(Run(id));
            Assert.Equal(IngestOutcome.Ok, store.Add(id, Batch(0, 0, Cell(), Cell())).Outcome);
        }
        Assert.Contains("big", store.Runs("003").Select(r => r.Run.RunId));
        store.Start(Run("f"));
        Assert.DoesNotContain("big", store.Runs("003").Select(r => r.Run.RunId));
        Assert.Contains("b", store.Runs("003").Select(r => r.Run.RunId));
    }

    [Fact]
    public void ARunIdItAlreadyHas_IsAConflict_OnAnySlide()
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));

        Assert.Equal(IngestOutcome.Conflict, store.Start(Run("r1")).Outcome);
        Assert.Equal(IngestOutcome.Conflict, store.Start(Run("r1", slideId: "004")).Outcome);
        Assert.Single(store.Runs("003"));
        Assert.Empty(store.Runs("004"));
    }

    [Fact]
    public void PastTheCap_BatchesAreStillAdded_ButNoMoreAreKept()
    {
        var store = new DetectionStore(new Clock(), maxBacklogPoints: 12);
        store.Start(Run("r1"));

        Assert.Equal(IngestOutcome.Ok, store.Add("r1", Batch(0, 0, Cell())).Outcome);
        Assert.False(store.Runs("003")[0].Truncated);
        // 6 + 12 is over 12.
        var over = store.Add("r1", Batch(1, 0, Cell(), Cell()));
        // Would fit on its own, but keeping stopped.
        var after = store.Add("r1", Batch(2, 0, Cell()));

        Assert.Equal(IngestOutcome.Ok, over.Outcome);
        Assert.Equal(3, after.Batch!.Done);
        var snapshot = store.Runs("003")[0];
        Assert.True(snapshot.Truncated);
        Assert.Equal(3, snapshot.Done);
        Assert.Equal([0], store.Backlog("r1", new HashSet<int>()).Select(b => b.Index));
        // Still sent once each, kept or not.
        Assert.Equal(IngestOutcome.Invalid, store.Add("r1", Batch(1, 0)).Outcome);
    }

    [Fact]
    public void ExactlyAtTheCap_IsKept()
    {
        var store = new DetectionStore(new Clock(), maxBacklogPoints: 12);
        store.Start(Run("r1"));
        store.Add("r1", Batch(0, 0, Cell(), Cell()));

        Assert.False(store.Runs("003")[0].Truncated);
        Assert.Single(store.Backlog("r1", new HashSet<int>()));
    }

    [Fact]
    public void Backlog_GivesTheMissingBatches_AsTheyWereSent()
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));
        store.Add("r1", Batch(4, 10));
        var sent = store.Add("r1", Batch(0, 20, [1, 1.5, -2.25, 3, 4, 5, 6], Cell(points: 5))).Batch!;
        store.Add("r1", Batch(7, 30));

        var got = Assert.Single(store.Backlog("r1", new HashSet<int> { 4, 7, 9 }));

        Assert.Equal(sent.Cells, got.Cells);
        Assert.Equal(sent, got with { Cells = sent.Cells });
        Assert.Equal([4, 0, 7], store.Backlog("r1", new HashSet<int>()).Select(b => b.Index));
        Assert.Empty(store.Backlog("nope", new HashSet<int>()));
    }

    [Fact]
    public void AStackRun_KeepsWhichSliceEachBatchIsOn()
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("stack", "liver") with { Slices = 15 });

        Assert.Equal(14, store.Add("stack", Batch(0, 0) with { Slice = 14 }).Batch!.Slice);
        Assert.Equal(14, Assert.Single(store.Backlog("stack", new HashSet<int>())).Slice);
        Assert.Equal(15, Assert.Single(store.Runs("liver")).Run.Slices);
    }

    [Theory]
    [InlineData(15, null)]
    [InlineData(15, 15)]
    [InlineData(15, -1)]
    [InlineData(null, 0)]
    public void ASliceTheRunDoesntHave_IsRefused(int? slices, int? slice)
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1") with { Slices = slices });

        Assert.Equal(IngestOutcome.Invalid, store.Add("r1", Batch(0, 0) with { Slice = slice }).Outcome);
    }

    [Theory]
    [InlineData(0)]
    [InlineData(DetectionStore.MaxSlices + 1)]
    public void ARunWithASillyNumberOfSlices_IsRefused(int slices) =>
        Assert.Equal(IngestOutcome.Invalid, new DetectionStore(new Clock()).Start(Run("r1") with { Slices = slices }).Outcome);

    // A whole slide is about 60 million coordinates, so the default has to hold one.
    [Fact]
    public void TheDefaultCap_HoldsAWholeSlide() =>
        Assert.True(DetectionStore.DefaultMaxBacklogPoints >= 60_000_000);

    [Theory]
    [InlineData(double.PositiveInfinity)]
    [InlineData(double.NegativeInfinity)]
    [InlineData(double.NaN)]
    public void NonFiniteCoordinates_AreRejected(double bad)
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));

        var added = store.Add("r1", Batch(0, 0, [0, 1, 2, 3, bad, 5, 6]));

        Assert.Equal(IngestOutcome.Invalid, added.Outcome);
        Assert.Empty(store.Backlog("r1", new HashSet<int>()));
    }

    [Theory]
    [InlineData(double.NaN)]
    [InlineData(double.PositiveInfinity)]
    [InlineData(-1)]
    [InlineData(0.5)]
    [InlineData(2)]
    public void BadClassIndexes_AreRejected(double classIndex)
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));

        Assert.Equal(IngestOutcome.Invalid, store.Add("r1", Batch(0, 0, [classIndex, 0, 0, 1, 1, 2, 2])).Outcome);
    }

    [Fact]
    public void FractionalCoordinates_AndEmptyBatches_Pass()
    {
        var store = new DetectionStore(new Clock());
        store.Start(Run("r1"));

        Assert.Equal(IngestOutcome.Ok, store.Add("r1", Batch(0, 0, [1, 0.5, 0.25, 10.75, 3, 7.125, 9.5])).Outcome);
        Assert.Equal(IngestOutcome.Ok, store.Add("r1", new DetectionBatchIn(1, [], 0, 0)).Outcome);
    }

    [Fact]
    public void AnInvalidRun_IsNotKept()
    {
        var store = new DetectionStore(new Clock());

        var started = store.Start(Run("r1") with { Model = " " });

        Assert.Equal(IngestOutcome.Invalid, started.Outcome);
        Assert.Contains("model", started.Error);
        Assert.Empty(store.Runs("003"));
    }
}

// No key, whatever this machine's user secrets say - the hub runs as
// Development in tests, which reads them.
public class UnkeyedDetectionFactory : HubFactory
{
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("Detections:IngestKey", "");
    }
}

public class DetectionFactory : HubFactory
{
    public const string Key = "test-detection-key";

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.UseSetting("Detections:IngestKey", Key);
    }
}

// The ingest endpoints and /hubs/detections end to end. The store is shared
// by every test on a factory, so each test makes its own slide and run ids.
public class DetectionTests(DetectionFactory factory, UnkeyedDetectionFactory unkeyed)
    : IClassFixture<DetectionFactory>, IClassFixture<UnkeyedDetectionFactory>
{
    private static readonly TimeSpan Timeout = TimeSpan.FromSeconds(5);

    private static string NewId(string name) => $"{name}-{Guid.NewGuid():N}";

    private static long Now() => DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

    private static Dictionary<string, object?> StartBody(string runId, string slideId, int totalBatches = 3) => new()
    {
        ["runId"] = runId,
        ["slideId"] = slideId,
        ["totalBatches"] = totalBatches,
        ["model"] = "CellViT++ SAM-H x40",
        ["classifier"] = "midog",
        ["classes"] = new object[]
        {
            new { name = "Mitotic", colour = "#5C14BA" },
            new { name = "Hard-Negative", colour = "#FF0000" },
        },
        ["startedAt"] = Now(),
    };

    private static object BatchBody(int index, long? detectedAt = null, object[]? cells = null) => new
    {
        index,
        cells = cells ?? [new[] { 1, 1200, 340, 1204, 338, 1209, 345 }],
        detectedAt = detectedAt ?? Now(),
        sentAt = Now(),
    };

    private static object FinishBody(bool failed = false) => new { finishedAt = Now(), failed, cells = 412003 };

    private static async Task<HttpStatusCode> Post(WebApplicationFactory<Program> app, string path, object body,
        string? key = DetectionFactory.Key)
    {
        using var client = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, path) { Content = JsonContent.Create(body) };
        if (key is not null) request.Headers.Add(DetectionEndpoints.KeyHeader, key);
        using var response = await client.SendAsync(request);
        return response.StatusCode;
    }

    private static async Task<HttpStatusCode> PostRaw(WebApplicationFactory<Program> app, string path, string json,
        string? key = DetectionFactory.Key)
    {
        using var client = app.CreateClient();
        using var request = new HttpRequestMessage(HttpMethod.Post, path)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
        if (key is not null) request.Headers.Add(DetectionEndpoints.KeyHeader, key);
        using var response = await client.SendAsync(request);
        return response.StatusCode;
    }

    private Task<HttpStatusCode> Start(string runId, string slideId, int totalBatches = 3) =>
        Post(factory, "/detections/runs", StartBody(runId, slideId, totalBatches));

    private Task<HttpStatusCode> AddBatch(string runId, object body) =>
        Post(factory, $"/detections/runs/{runId}/batches", body);

    private Task<HttpStatusCode> Finish(string runId, bool failed = false) =>
        Post(factory, $"/detections/runs/{runId}/finish", FinishBody(failed));

    private static async Task<HubConnection> Watcher(WebApplicationFactory<Program> app, string userId = "alice")
    {
        var server = app.Server;
        var connection = new HubConnectionBuilder()
            .WithUrl(new Uri(server.BaseAddress, $"/hubs/detections?test-user={userId}"), options =>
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

    private static Task<List<DetectionSnapshot>> Watch(HubConnection c, string slideId) =>
        c.InvokeAsync<List<DetectionSnapshot>>("Watch", slideId);

    private static async Task<List<DetectionBatch>> Backlog(HubConnection c, string runId, params int[] have)
    {
        var batches = new List<DetectionBatch>();
        await foreach (var batch in c.StreamAsync<DetectionBatch>("Backlog", runId, have)) batches.Add(batch);
        return batches;
    }

    private static TaskCompletionSource<T> Listen<T>(HubConnection c, string method, Func<T, bool>? match = null)
    {
        var tcs = new TaskCompletionSource<T>(TaskCreationOptions.RunContinuationsAsynchronously);
        c.On<T>(method, value =>
        {
            if (match?.Invoke(value) ?? true) tcs.TrySetResult(value);
        });
        return tcs;
    }

    private static async Task AssertNothing<T>(params TaskCompletionSource<T>[] listeners)
    {
        await Task.Delay(200);
        foreach (var l in listeners) Assert.False(l.Task.IsCompleted);
    }

    [Fact]
    public async Task WithoutAKeyConfigured_TheEndpointsArentThere()
    {
        var runId = NewId("run");

        Assert.Equal(HttpStatusCode.NotFound, await Post(unkeyed, "/detections/runs", StartBody(runId, NewId("slide"))));
        Assert.Equal(HttpStatusCode.NotFound, await Post(unkeyed, $"/detections/runs/{runId}/batches", BatchBody(0)));
        Assert.Equal(HttpStatusCode.NotFound, await Post(unkeyed, $"/detections/runs/{runId}/finish", FinishBody()));
        // Same answer whatever the body.
        Assert.Equal(HttpStatusCode.NotFound, await PostRaw(unkeyed, "/detections/runs", "{not json"));
    }

    [Theory]
    [InlineData(null)]
    [InlineData("")]
    [InlineData("wrong")]
    [InlineData(DetectionFactory.Key + "x")]
    public async Task AWrongKey_Is401(string? key)
    {
        var runId = NewId("run");

        Assert.Equal(HttpStatusCode.Unauthorized, await Post(factory, "/detections/runs", StartBody(runId, NewId("slide")), key));
        Assert.Equal(HttpStatusCode.Unauthorized, await PostRaw(factory, "/detections/runs", "{not json", key));
        Assert.Equal(HttpStatusCode.Unauthorized, await Post(factory, $"/detections/runs/{runId}/batches", BatchBody(0), key));
        Assert.Equal(HttpStatusCode.Unauthorized, await Post(factory, $"/detections/runs/{runId}/finish", FinishBody(), key));
    }

    [Theory]
    [InlineData("colour", "red")]
    [InlineData("colour", "#5C14B")]
    [InlineData("colour", "#5C14BAA")]
    [InlineData("colour", "#GGGGGG")]
    [InlineData("colour", null)]
    [InlineData("className", "")]
    [InlineData("noClasses", null)]
    [InlineData("tooManyClasses", null)]
    [InlineData("slideId", "")]
    [InlineData("slideId", "long")]
    [InlineData("runId", "")]
    [InlineData("model", "")]
    [InlineData("model", "long")]
    [InlineData("model", null)]
    [InlineData("classifier", " ")]
    [InlineData("classifier", "long")]
    [InlineData("classifier", null)]
    [InlineData("totalBatches", "0")]
    [InlineData("totalBatches", "1000001")]
    public async Task ARunBreakingTheRules_Is400(string field, string? value)
    {
        var body = StartBody(NewId("run"), NewId("slide"));
        var colour = field == "colour" ? value : "#5C14BA";
        var className = field == "className" ? value : "Mitotic";
        switch (field)
        {
            case "colour" or "className":
                body["classes"] = new object[] { new { name = className, colour } };
                break;
            case "noClasses":
                body["classes"] = Array.Empty<object>();
                break;
            case "tooManyClasses":
                body["classes"] = Enumerable.Range(0, 65).Select(i => new { name = $"c{i}", colour = "#000000" }).ToArray();
                break;
            case "totalBatches":
                body["totalBatches"] = int.Parse(value!);
                break;
            default:
                body[field] = value == "long" ? new string('x', 129) : value;
                break;
        }

        Assert.Equal(HttpStatusCode.BadRequest, await Post(factory, "/detections/runs", body));
    }

    [Fact]
    public async Task TheLimits_ThemselvesPass()
    {
        var body = StartBody(new string('r', 128), new string('s', 128), totalBatches: 1_000_000);
        body["model"] = new string('m', 128);
        body["classifier"] = new string('c', 128);
        body["classes"] = Enumerable.Range(0, 64).Select(i => new { name = $"c{i}", colour = "#abcdef" }).ToArray();

        Assert.Equal(HttpStatusCode.NoContent, await Post(factory, "/detections/runs", body));
    }

    [Fact]
    public async Task ARunIdTheHubHas_Is409()
    {
        var runId = NewId("run");
        Assert.Equal(HttpStatusCode.NoContent, await Start(runId, NewId("slide")));

        Assert.Equal(HttpStatusCode.Conflict, await Start(runId, NewId("slide")));
    }

    public static TheoryData<string, object[]?, int> BadBatches => new()
    {
        { "classIndex past the classes", [new[] { 2, 0, 0, 1, 1, 2, 2 }], 0 },
        { "negative classIndex", [new[] { -1, 0, 0, 1, 1, 2, 2 }], 0 },
        { "fractional classIndex", [new[] { 0.5, 0, 0, 1, 1, 2, 2 }], 0 },
        { "odd coordinate count", [new[] { 0, 0, 0, 1, 1, 2, 2, 3 }], 0 },
        { "too few points", [new[] { 0, 0, 0, 1, 1 }], 0 },
        { "just a classIndex", [new[] { 0 }], 0 },
        { "an empty cell", [Array.Empty<int>()], 0 },
        { "index past the end", null, 3 },
        { "negative index", null, -1 },
    };

    [Theory]
    [MemberData(nameof(BadBatches))]
    public async Task ABatchBreakingTheRules_Is400(string why, object[]? cells, int index)
    {
        var runId = NewId("run");
        await Start(runId, NewId("slide"), totalBatches: 3);

        Assert.True(HttpStatusCode.BadRequest == await AddBatch(runId, BatchBody(index, cells: cells)), why);
    }

    [Theory]
    [InlineData("""{ "index": 0, "cells": [[0, 1e999, 0, 1, 1, 2, 2]], "detectedAt": 0, "sentAt": 0 }""")]
    [InlineData("""{ "index": 0, "cells": [[0, "a", 0, 1, 1, 2, 2]], "detectedAt": 0, "sentAt": 0 }""")]
    [InlineData("""{ "index": 0, "detectedAt": 0, "sentAt": 0 }""")]
    [InlineData("""{ "index": 0, "cells": [null], "detectedAt": 0, "sentAt": 0 }""")]
    [InlineData("null")]
    [InlineData("{not json")]
    public async Task ABatchThatIsntNumbers_Is400(string json)
    {
        var runId = NewId("run");
        await Start(runId, NewId("slide"));

        Assert.Equal(HttpStatusCode.BadRequest, await PostRaw(factory, $"/detections/runs/{runId}/batches", json));
    }

    [Fact]
    public async Task TheSameIndexTwice_Is400()
    {
        var runId = NewId("run");
        await Start(runId, NewId("slide"));

        Assert.Equal(HttpStatusCode.NoContent, await AddBatch(runId, BatchBody(1)));
        Assert.Equal(HttpStatusCode.BadRequest, await AddBatch(runId, BatchBody(1)));
        Assert.Equal(HttpStatusCode.NoContent, await AddBatch(runId, BatchBody(0)));
    }

    [Fact]
    public async Task ARunTheHubDoesntHave_Is404()
    {
        var runId = NewId("run");

        Assert.Equal(HttpStatusCode.NotFound, await AddBatch(runId, BatchBody(0)));
        Assert.Equal(HttpStatusCode.NotFound, await Finish(runId));
    }

    [Fact]
    public async Task AfterTheFinish_BatchesAndFinishesAre409()
    {
        var runId = NewId("run");
        await Start(runId, NewId("slide"));
        Assert.Equal(HttpStatusCode.NoContent, await Finish(runId));

        Assert.Equal(HttpStatusCode.Conflict, await AddBatch(runId, BatchBody(0)));
        Assert.Equal(HttpStatusCode.Conflict, await Finish(runId));
    }

    [Fact]
    public async Task ABatchUnderTheSizeCap_IsAccepted()
    {
        var runId = NewId("run");
        await Start(runId, NewId("slide"), totalBatches: 1);
        // About 2 MB of JSON - bigger than a real batch, under the 8 MB cap.
        var cells = Enumerable.Range(0, 20_000)
            .Select(i => (object)new double[] { 0, i + 0.5, i, i + 1, i, i + 1, i + 1, i, i + 1, i + 0.25, i + 0.75, i, i })
            .ToArray();

        Assert.Equal(HttpStatusCode.NoContent, await AddBatch(runId, BatchBody(0, cells: cells)));
    }

    // Kestrel enforces it, the test server doesn't, so this checks it's asked for.
    [Fact]
    public void OnlyTheBatchEndpoint_HasThe8MBCap()
    {
        var endpoints = factory.Services.GetRequiredService<EndpointDataSource>().Endpoints
            .OfType<RouteEndpoint>()
            .Where(e => e.RoutePattern.RawText?.StartsWith("/detections") == true)
            .ToDictionary(e => e.RoutePattern.RawText!, e => e.Metadata.GetMetadata<IRequestSizeLimitMetadata>()?.MaxRequestBodySize);

        Assert.Equal(8 * 1024 * 1024, endpoints["/detections/runs/{runId}/batches"]);
        Assert.Null(endpoints["/detections/runs"]);
        Assert.Null(endpoints["/detections/runs/{runId}/finish"]);
    }

    [Fact]
    public async Task AWatcher_GetsTheRunAsItHappens()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        await using var watcher = await Watcher(factory);
        Assert.Empty(await Watch(watcher, slideId));
        var started = Listen<DetectionRun>(watcher, nameof(IDetectionClient.RunStarted));
        var batches = new List<DetectionBatch>();
        var twoBatches = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
        watcher.On<DetectionBatch>(nameof(IDetectionClient.BatchDetected), b =>
        {
            lock (batches)
            {
                batches.Add(b);
                if (batches.Count == 2) twoBatches.TrySetResult();
            }
        });
        var finished = Listen<DetectionEnd>(watcher, nameof(IDetectionClient.RunFinished));

        await Start(runId, slideId);
        var run = await started.Task.WaitAsync(Timeout);
        var before = Now();
        await AddBatch(runId, BatchBody(2, detectedAt: before - 50));
        await AddBatch(runId, BatchBody(0, detectedAt: before - 20));
        var after = Now();
        await twoBatches.Task.WaitAsync(Timeout);
        await Finish(runId, failed: true);
        var end = await finished.Task.WaitAsync(Timeout);

        Assert.Equal(runId, run.RunId);
        Assert.Equal(slideId, run.SlideId);
        Assert.Equal("CellViT++ SAM-H x40", run.Model);
        Assert.Equal("midog", run.Classifier);
        Assert.Equal(["Mitotic", "Hard-Negative"], run.Classes!.Select(c => c.Name));
        Assert.Equal([2, 0], batches.Select(b => b.Index));
        Assert.Equal([1, 2], batches.Select(b => b.Done));
        Assert.All(batches, b =>
        {
            Assert.Equal(runId, b.RunId);
            Assert.InRange(b.ReceivedAt, before, after);
            Assert.Equal([1, 1200, 340, 1204, 338, 1209, 345], b.Cells.Single());
        });
        Assert.Equal(before - 50, batches[0].DetectedAt);
        Assert.Equal(runId, end.RunId);
        Assert.True(end.Failed);
        Assert.Equal(412003, end.Cells);
    }

    [Fact]
    public async Task WatchingLate_GetsWhatsThereAlready()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        await Start(runId, slideId);
        await AddBatch(runId, BatchBody(1, cells: [new[] { 0, 1.5, 2.5, 3, 4, 5, 6 }]));
        await AddBatch(runId, BatchBody(0));
        await using var watcher = await Watcher(factory);

        var snapshot = Assert.Single(await Watch(watcher, slideId));

        Assert.Equal(runId, snapshot.Run.RunId);
        Assert.Equal("midog", snapshot.Run.Classifier);
        Assert.Equal(2, snapshot.Done);
        var batches = await Backlog(watcher, runId);
        Assert.Equal([1, 0], batches.Select(b => b.Index));
        Assert.Equal([1, 2], batches.Select(b => b.Done));
        Assert.Equal([0, 1.5, 2.5, 3, 4, 5, 6], batches[0].Cells.Single());
        Assert.Null(snapshot.Finished);
        Assert.False(snapshot.Truncated);

        await Finish(runId);
        var done = Assert.Single(await Watch(watcher, slideId));
        Assert.Equal(412003, done.Finished!.Cells);
    }

    [Fact]
    public async Task ComingBackAfterALostConnection_FetchesOnlyTheGap()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        await Start(runId, slideId, totalBatches: 5);
        await using (var before = await Watcher(factory))
        {
            await Watch(before, slideId);
            var first = Listen<DetectionBatch>(before, nameof(IDetectionClient.BatchDetected));
            await AddBatch(runId, BatchBody(0));
            await first.Task.WaitAsync(Timeout);
        }
        await AddBatch(runId, BatchBody(1));
        await AddBatch(runId, BatchBody(2));

        await using var back = await Watcher(factory);
        Assert.Equal(3, Assert.Single(await Watch(back, slideId)).Done);
        Assert.Equal([1, 2], (await Backlog(back, runId, 0)).Select(b => b.Index));
    }

    [Fact]
    public async Task Clock_IsTheHubsTime()
    {
        await using var watcher = await Watcher(factory);
        var before = Now();
        Assert.InRange(await watcher.InvokeAsync<long>("Clock"), before, Now());
    }

    [Fact]
    public async Task RunsAccumulate_UpToTheCap_OldestDropped()
    {
        var slideId = NewId("slide");
        var runIds = Enumerable.Range(0, DetectionStore.DefaultMaxRunsPerSlide + 1).Select(i => NewId($"run{i}")).ToList();
        foreach (var runId in runIds) Assert.Equal(HttpStatusCode.NoContent, await Start(runId, slideId));
        await using var watcher = await Watcher(factory);

        var runs = await Watch(watcher, slideId);

        Assert.Equal(runIds.Skip(1).Reverse(), runs.Select(r => r.Run.RunId));
        Assert.Equal(HttpStatusCode.NotFound, await AddBatch(runIds[0], BatchBody(0)));
        Assert.Equal(HttpStatusCode.NoContent, await AddBatch(runIds[1], BatchBody(0)));
    }

    [Fact]
    public async Task PastTheBacklogCap_BatchesArePushedButNotKept()
    {
        using var small = factory.WithWebHostBuilder(builder => builder.UseSetting("Detections:MaxBacklogPoints", "12"));
        var slideId = NewId("slide");
        var runId = NewId("run");
        Assert.Equal(HttpStatusCode.NoContent, await Post(small, "/detections/runs", StartBody(runId, slideId)));
        await using var watcher = await Watcher(small);
        await Watch(watcher, slideId);
        var third = Listen<DetectionBatch>(watcher, nameof(IDetectionClient.BatchDetected), b => b.Index == 2);

        // Each default cell is 6 coordinates, so two fit.
        foreach (var index in new[] { 0, 1, 2 })
            Assert.Equal(HttpStatusCode.NoContent, await Post(small, $"/detections/runs/{runId}/batches", BatchBody(index)));

        Assert.Equal(3, (await third.Task.WaitAsync(Timeout)).Done);
        var snapshot = Assert.Single(await Watch(watcher, slideId));
        Assert.True(snapshot.Truncated);
        Assert.Equal(3, snapshot.Done);
        Assert.Equal([0, 1], (await Backlog(watcher, runId)).Select(b => b.Index));
    }

    [Fact]
    public async Task WatchersOfAnotherSlide_GetNothing()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        await using var watcher = await Watcher(factory);
        await Watch(watcher, NewId("slide"));
        var started = Listen<DetectionRun>(watcher, nameof(IDetectionClient.RunStarted));
        var batch = Listen<DetectionBatch>(watcher, nameof(IDetectionClient.BatchDetected));
        var finished = Listen<DetectionEnd>(watcher, nameof(IDetectionClient.RunFinished));

        await Start(runId, slideId);
        await AddBatch(runId, BatchBody(0));
        await Finish(runId);

        await AssertNothing(started);
        await AssertNothing(batch);
        await AssertNothing(finished);
    }

    [Fact]
    public async Task Unwatch_StopsThePushes()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        await using var watcher = await Watcher(factory);
        await Watch(watcher, slideId);
        var first = Listen<DetectionBatch>(watcher, nameof(IDetectionClient.BatchDetected), b => b.Index == 0);
        var second = Listen<DetectionBatch>(watcher, nameof(IDetectionClient.BatchDetected), b => b.Index == 1);
        await Start(runId, slideId);
        await AddBatch(runId, BatchBody(0));
        await first.Task.WaitAsync(Timeout);

        await watcher.InvokeAsync("Unwatch", slideId);
        await AddBatch(runId, BatchBody(1));

        await AssertNothing(second);
    }

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    [InlineData("long")]
    public async Task Watch_WantsASlideId(string slideId)
    {
        await using var watcher = await Watcher(factory);

        await Assert.ThrowsAsync<HubException>(() => Watch(watcher, slideId == "long" ? new string('x', 129) : slideId));
    }

    [Fact]
    public async Task TheHub_NeedsASignIn()
    {
        using var client = factory.CreateClient();

        using var response = await client.PostAsync("/hubs/detections/negotiate?negotiateVersion=1", null);

        Assert.Equal(HttpStatusCode.Unauthorized, response.StatusCode);
    }

    [Fact]
    public async Task ARun_IsLoggedWhenItStartsAndFinishes_NotPerBatch()
    {
        var slideId = NewId("slide");
        var runId = NewId("run");
        var now = Now();
        await Start(runId, slideId);
        await AddBatch(runId, BatchBody(0, detectedAt: now - 100));
        await AddBatch(runId, BatchBody(1, detectedAt: now - 300));
        await Finish(runId);

        var lines = factory.Logs.Lines.Where(l => l.Contains(runId) && l.StartsWith("Information")).ToList();
        Assert.Equal(2, lines.Count);
        Assert.Contains("started on slide", lines[0]);
        Assert.Contains("CellViT++ SAM-H x40", lines[0]);
        Assert.Contains("finished with 2 of 3 batches", lines[1]);
        // The median of two batches ~100 and ~300 ms old is ~200 ms.
        var median = double.Parse(lines[1].Split("MedianLatencyMs=")[1].Split(']')[0].Split(", ")[0]);
        Assert.InRange(median, 200, 2_000);
    }

    [Fact]
    public async Task EveryBatch_IsRecordedInTheLatencyHistogram()
    {
        var seen = new System.Collections.Concurrent.ConcurrentBag<double>();
        using var listener = new MeterListener();
        listener.InstrumentPublished = (instrument, l) =>
        {
            if (instrument.Meter.Name == DetectionEndpoints.MeterName && instrument.Name == DetectionEndpoints.LatencyHistogram)
                l.EnableMeasurementEvents(instrument);
        };
        listener.SetMeasurementEventCallback<double>((_, value, _, _) => seen.Add(value));
        listener.Start();
        var runId = NewId("run");
        await Start(runId, NewId("slide"));

        // An hour old, so it can't be mistaken for another test's batch.
        await AddBatch(runId, BatchBody(0, detectedAt: Now() - 3_600_000));

        Assert.Contains(seen, v => v is >= 3_600_000 and < 3_660_000);
    }
}
