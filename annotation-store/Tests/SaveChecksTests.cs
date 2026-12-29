using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.CellCounts;
using AnnotationStore.Collections;
using AnnotationStore.History;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace AnnotationStore.Tests;

// What can't be saved, however it's sent, since everyone who opens the
// collection has to draw it. See Annotations/SaveChecks.cs.
public class SaveChecksTests : IClassFixture<CellCountApiFactory>
{
    private const string Box = """{"type":"Polygon","coordinates":[[[0,0],[4,0],[4,4],[0,0]]]}""";
    private static readonly JsonSerializerOptions Json = TestJson.Options;

    private readonly CellCountApiFactory _factory;

    public SaveChecksTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private HttpClient As(string userId) => TestAuthHandler.As(_factory.CreateClient(), userId, $"User {userId}");

    private static Task<Guid> OwnAsync(HttpClient client) => TestJson.EnsureCollectionAsync(client, Guid.NewGuid().ToString());

    private static Annotation Shape(string geoJson = Box, string colour = "#F9E006", string shape = "polygon", string label = "a", string notes = "") =>
        new() { GeoJson = geoJson, Colour = colour, Shape = shape, Label = label, Notes = notes };

    private static CellCount Count(string dots, string? region = null) =>
        new() { Label = "c", Dots = dots, RegionOfInterest = region is null ? null : new RegionOfInterest { GeoJson = region } };

    public static TheoryData<string> BadGeoJson => new()
    {
        "not json",
        "{}",
        "null",
        "[]",
        """{"type":"Feature","geometry":null}""",
        """{"type":"Feature","properties":{}}""",
        """{"type":"Nonsense","coordinates":[[0,0]]}""",
        """{"type":"Point","coordinates":[0,0]}""",
        """{"type":"Polygon"}""",
        """{"type":"Polygon","coordinates":[]}""",
        """{"type":"Polygon","coordinates":[[]]}""",
        """{"type":"Polygon","coordinates":[[0,0],[1,1]]}""",
        """{"type":"Polygon","coordinates":[[[0,null],[1,1]]]}""",
        """{"type":"Polygon","coordinates":[[["0","0"]]]}""",
        """{"type":"LineString","coordinates":[[0]]}""",
        """{"type":"LineString","coordinates":[[0,1e999],[1,1]]}""",
    };

    [Theory]
    [MemberData(nameof(BadGeoJson))]
    public void AShapeNothingCanDraw_IsAProblem_ForAnAnnotationAndARegion(string geoJson)
    {
        Assert.NotNull(SaveChecks.Problem(Shape(geoJson)));
        Assert.NotNull(SaveChecks.Problem(Count("[]", geoJson)));
    }

    [Theory]
    [InlineData(Box, "polygon", "#F9E006")]
    [InlineData("""{"type":"LineString","coordinates":[[0,0],[1.5,-2e3]]}""", "arrow", "#abc")]
    [InlineData("""{"type":"Feature","geometry":{"type":"LineString","coordinates":[[0,0,5],[1,1,5]]},"properties":null}""", "line", "#abcd")]
    [InlineData("", "", "")]
    public void WhatTheViewerSends_IsFine(string geoJson, string shape, string colour) =>
        Assert.Null(SaveChecks.Problem(Shape(geoJson, colour, shape)));

    [Theory]
    [InlineData("red")]
    [InlineData("#ff00")]
    [InlineData("#12345678")]
    [InlineData("#12345")]
    [InlineData("#ff0000\n")]
    [InlineData("url(https://example.test)")]
    public void OnlyHexColours_AreFine(string colour) =>
        Assert.Equal(colour is "#ff00" or "#12345678", SaveChecks.Problem(Shape(colour: colour)) is null);

    [Theory]
    [InlineData("nope")]
    [InlineData("{}")]
    [InlineData("[null]")]
    [InlineData("[1]")]
    [InlineData("""[{"x":1}]""")]
    [InlineData("""[{"x":"1","y":2}]""")]
    [InlineData("""[{"x":1e999,"y":2}]""")]
    [InlineData("""[{"x":1,"y":2,"colour":"red"}]""")]
    [InlineData("""[{"x":1,"y":2,"colour":null}]""")]
    public void DotsNothingCanDraw_AreAProblem(string dots) => Assert.NotNull(SaveChecks.Problem(Count(dots)));

    [Fact]
    public void AnUnknownShape_AndTextOverTheLimit_AreProblems()
    {
        Assert.NotNull(SaveChecks.Problem(Shape(shape: "blob")));
        Assert.NotNull(SaveChecks.Problem(Shape(label: new string('a', SaveChecks.MaxLabelLength + 1))));
        Assert.NotNull(SaveChecks.Problem(Shape(notes: new string('a', SaveChecks.MaxNotesLength + 1))));
        Assert.Null(SaveChecks.Problem(Shape(label: new string('a', SaveChecks.MaxLabelLength), notes: new string('a', SaveChecks.MaxNotesLength))));
    }

    // Text saved before there was a limit can stay, or get shorter, but not grow.
    [Fact]
    public void AnEdit_LeavesTextAlreadyOverTheLimitAlone()
    {
        var old = new string('n', SaveChecks.MaxNotesLength + 50);
        Assert.Null(SaveChecks.Edit("a", old, "a", old));
        Assert.Null(SaveChecks.Edit("a", old[..^10], "a", old));
        Assert.NotNull(SaveChecks.Edit("a", old + "n", "a", old));
        Assert.NotNull(SaveChecks.Edit(new string('a', SaveChecks.MaxLabelLength + 1), "", "a", ""));
    }

    [Fact]
    public async Task EveryWayIn_TurnsThemDown_AndSavesNothing()
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var bad = Shape("""{"type":"Nonsense"}""");
        var badCount = Count("[null]");
        (bad.CollectionId, badCount.CollectionId) = (id, id);

        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/annotations", bad, Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/cellcounts", badCount, Json)).StatusCode);
        // One bad row in an import, and none of it goes in.
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync($"/collections/{id}/import", new ImportRequest([Shape(), bad], []), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync($"/collections/{id}/import", new ImportRequest([Shape()], [badCount]), Json)).StatusCode);

        Assert.Empty((await alice.GetFromJsonAsync<List<Annotation>>($"/annotations?collectionId={id}", Json))!);
    }

    [Fact]
    public async Task AnEdit_CantSetAColourNothingCanDraw()
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var annotation = Shape();
        annotation.CollectionId = id;
        var saved = (await (await alice.PostAsJsonAsync("/annotations", annotation, Json)).Content.ReadFromJsonAsync<Annotation>(Json))!;

        var edit = await alice.PutAsJsonAsync($"/annotations/{saved.Id}", new Annotation { Label = "a", Notes = "", Colour = "nope" }, Json);

        Assert.Equal(HttpStatusCode.BadRequest, edit.StatusCode);
    }

    // Bob takes the id of something alice deleted. She couldn't put hers back
    // after, and going back on it would have changed his.
    [Fact]
    public async Task AnIdUsedInAnotherCollection_CantBeSavedHere()
    {
        var (alice, bob) = (As("alice"), As("bob"));
        var (hers, his) = (await OwnAsync(alice), await OwnAsync(bob));
        var annotation = Shape();
        annotation.CollectionId = hers;
        var saved = (await (await alice.PostAsJsonAsync("/annotations", annotation, Json)).Content.ReadFromJsonAsync<Annotation>(Json))!;
        var count = Count("[]", Box);
        count.CollectionId = hers;
        var savedCount = (await (await alice.PostAsJsonAsync("/cellcounts", count, Json)).Content.ReadFromJsonAsync<CellCount>(Json))!;
        var delete = await alice.DeleteAsync($"/annotations/{saved.Id}");
        (await alice.DeleteAsync($"/cellcounts/{savedCount.Id}")).EnsureSuccessStatusCode();

        Annotation Taken() { var a = Shape(); (a.Id, a.CollectionId) = (saved.Id, his); return a; }
        CellCount TakenRegion() { var c = Count("[]", Box); c.CollectionId = his; c.RegionOfInterest!.Id = savedCount.RegionOfInterest!.Id; return c; }
        Assert.Equal(HttpStatusCode.Conflict, (await bob.PostAsJsonAsync("/annotations", Taken(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await bob.PostAsJsonAsync("/cellcounts", TakenRegion(), Json)).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await bob.PostAsJsonAsync($"/collections/{his}/import", new ImportRequest([Taken()], []), Json)).StatusCode);

        var changeSet = delete.Headers.GetValues(ChangeSetEndpoints.Header).Single();
        (await alice.PostAsync($"/changesets/{changeSet}/restore", null)).EnsureSuccessStatusCode();
        Assert.Single((await alice.GetFromJsonAsync<List<Annotation>>($"/annotations?collectionId={hers}", Json))!);
    }

    // The same, for a row that got there before ids were checked. Alice has lost
    // access to the session it's in now, but still has history with its id.
    [Fact]
    public async Task HistoryInOneCollection_NeverChangesARowInAnother()
    {
        var (alice, bob) = (As("alice"), As("bob"));
        var (hers, his) = (await OwnAsync(alice), await OwnAsync(bob));
        var annotation = Shape();
        annotation.CollectionId = hers;
        var add = await alice.PostAsJsonAsync("/annotations", annotation, Json);
        var saved = (await add.Content.ReadFromJsonAsync<Annotation>(Json))!;
        var edit = await alice.PutAsJsonAsync($"/annotations/{saved.Id}", new Annotation { Label = "b", Notes = "", Colour = "#000000" }, Json);
        var timeline = (await alice.GetFromJsonAsync<ItemTimeline>($"/annotations/{saved.Id}/history?collectionId={hers}", Json))!;
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AnnotationDbContext>();
            await db.Annotations.Where(a => a.Id == saved.Id).ExecuteUpdateAsync(a => a.SetProperty(x => x.CollectionId, his));
        }

        var restore = await alice.PostAsync($"/annotations/{saved.Id}/history/{timeline.Versions[^1].Id}/restore", null);
        Assert.Equal(HttpStatusCode.Conflict, restore.StatusCode);
        await alice.PostAsync($"/changesets/{edit.Headers.GetValues(ChangeSetEndpoints.Header).Single()}/restore", null);

        var still = Assert.Single((await bob.GetFromJsonAsync<List<Annotation>>($"/annotations?collectionId={his}", Json))!);
        Assert.Equal(("b", "#000000"), (still.Label, still.Colour));
    }

    [Fact]
    public void NothingCanBeNull_OrHaveANullCharacterInItsText()
    {
        Assert.NotNull(SaveChecks.Problem(Shape(label: null!)));
        Assert.NotNull(SaveChecks.Problem(Shape(notes: null!)));
        Assert.NotNull(SaveChecks.Problem(Shape(colour: null!)));
        Assert.NotNull(SaveChecks.Problem(Shape(shape: null!)));
        Assert.NotNull(SaveChecks.Problem(Shape(geoJson: null!)));
        Assert.NotNull(SaveChecks.Problem(new Annotation { LineStyle = null! }));
        Assert.NotNull(SaveChecks.Problem(Count(null!)));
        Assert.NotNull(SaveChecks.Problem(Shape(label: "a\0b")));
        Assert.NotNull(SaveChecks.Edit(null!, "", "", ""));
        Assert.NotNull(SaveChecks.Edit("", "a\0b", "", ""));
    }

    // The answer can be lost on the way back, and whoever sent it sends it again.
    [Fact]
    public async Task SendingTheSameOneAgain_GetsTheOneThatsSaved_AndADifferentOneIsAConflict()
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var row = Shape("""{"type":"Polygon","coordinates":[[[0.123456,0],[4,0],[4,4],[0.123456,0]]]}""");
        (row.Id, row.CollectionId) = (Guid.NewGuid(), id);
        Assert.Equal(HttpStatusCode.Created, (await alice.PostAsJsonAsync("/annotations", row)).StatusCode);

        var again = await alice.PostAsJsonAsync("/annotations", row);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(row.Id, (await again.Content.ReadFromJsonAsync<Annotation>(Json))!.Id);
        row.GeoJson = Box;
        Assert.Equal(HttpStatusCode.Conflict, (await alice.PostAsJsonAsync("/annotations", row)).StatusCode);
        Assert.Single((await alice.GetFromJsonAsync<List<Annotation>>($"/annotations?collectionId={id}", Json))!);

        var count = Count("[]", Box);
        (count.Id, count.CollectionId, count.RegionOfInterest!.Id) = (Guid.NewGuid(), id, Guid.NewGuid());
        Assert.Equal(HttpStatusCode.Created, (await alice.PostAsJsonAsync("/cellcounts", count)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await alice.PostAsJsonAsync("/cellcounts", count)).StatusCode);
        count.Id = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Conflict, (await alice.PostAsJsonAsync("/cellcounts", count)).StatusCode);
    }

    [PostgresFact]
    public async Task TheSameOneTwiceAtTheSameMoment_IsSavedOnce_AndNeitherFails()
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var row = Shape();
        (row.Id, row.CollectionId) = (Guid.NewGuid(), id);

        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => alice.PostAsJsonAsync("/annotations", row)));

        Assert.All(responses, r => Assert.True(r.IsSuccessStatusCode));
        Assert.Single((await alice.GetFromJsonAsync<List<ChangeSetView>>($"/changesets?collectionId={id}", Json))!);
    }

    [Theory]
    [InlineData("{}")]
    [InlineData("""{"annotations":[]}""")]
    [InlineData("""{"annotations":[null],"cellCounts":[]}""")]
    [InlineData("""{"annotations":[],"cellCounts":[],"groups":[{"name":null,"annotationIds":[]}]}""")]
    [InlineData("""{"annotations":[],"cellCounts":[],"groups":[{"name":"a"}]}""")]
    [InlineData("""{"annotations":[{"id":"7d3f7b1c-0000-4000-8000-000000000001"},{"id":"7d3f7b1c-0000-4000-8000-000000000001"}],"cellCounts":[]}""")]
    public async Task AnImportWithSomethingMissingOrTwice_IsABadRequest_AndLeavesNoChange(string body)
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var response = await alice.PostAsync($"/collections/{id}/import", new StringContent(body, System.Text.Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
        Assert.Empty((await alice.GetFromJsonAsync<List<ChangeSetView>>($"/changesets?collectionId={id}", Json))!);
    }

    [Fact]
    public async Task AnImportSentAgain_GetsWhatTheFirstDid_AndADifferentOneWithItsRowsIsAConflict()
    {
        var alice = As("alice");
        var id = await OwnAsync(alice);
        var row = Shape();
        row.Id = Guid.NewGuid();
        var count = Count("[]", Box);
        count.Id = Guid.NewGuid();
        var request = new ImportRequest([row], [count], [new ImportGroup("Tumour", [row.Id])]);
        Task<HttpResponseMessage> SendAsync(Guid changeSet) => alice.SendAsync(new HttpRequestMessage(HttpMethod.Post, $"/collections/{id}/import")
        {
            Content = JsonContent.Create(request, options: Json),
            Headers = { { ChangeSetEndpoints.Header, changeSet.ToString() } },
        });

        var once = Guid.NewGuid();
        (await SendAsync(once)).EnsureSuccessStatusCode();
        var again = await SendAsync(once);
        again.EnsureSuccessStatusCode();
        var result = (await again.Content.ReadFromJsonAsync<ImportResult>(Json))!;
        Assert.Equal((row.Id, count.Id, "Tumour"), (result.Annotations.Single().Id, result.CellCounts.Single().Id, result.Groups.Single().Name));

        Assert.Equal(HttpStatusCode.Conflict, (await SendAsync(Guid.NewGuid())).StatusCode);
        Assert.Single((await alice.GetFromJsonAsync<List<ChangeSetView>>($"/changesets?collectionId={id}", Json))!);
    }
}
