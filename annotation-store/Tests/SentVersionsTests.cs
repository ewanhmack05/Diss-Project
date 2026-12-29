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

// A collection sent as a point in its history. What matters is that it opens as
// it was sent whatever's done to the collection after. See History/SentVersions.cs.
public class SentVersionsTests(CellCountApiFactory factory) : IClassFixture<CellCountApiFactory>
{
    private static readonly JsonSerializerOptions Json = TestJson.Options;
    private const string Header = ChangeSetEndpoints.Header;

    private record Rows(List<Annotation> Annotations, List<CellCount> CellCounts);

    private HttpClient As(string userId) => TestAuthHandler.As(factory.CreateClient(), userId, $"User {userId}");

    private static string NewUser(string name) => $"{name}-{Guid.NewGuid():N}";

    private async Task<T> WithDbAsync<T>(Func<AnnotationDbContext, Task<T>> read)
    {
        using var scope = factory.Services.CreateScope();
        return await read(scope.ServiceProvider.GetRequiredService<AnnotationDbContext>());
    }

    private static Guid ChangeSetOf(HttpResponseMessage response)
    {
        response.EnsureSuccessStatusCode();
        return Guid.Parse(response.Headers.GetValues(Header).Single());
    }

    private static async Task<Annotation> AddAsync(HttpClient client, Guid collectionId, string label, Guid? groupId = null)
    {
        var response = await client.PostAsJsonAsync("/annotations", new Annotation
        {
            CollectionId = collectionId,
            Label = label,
            Colour = "#FF0000",
            Shape = "rectangle",
            GroupId = groupId,
            SliceFrom = 1,
            SliceTo = 4,
            GeoJson = $"{{\"type\":\"Polygon\",\"coordinates\":[[[0,0]]],\"of\":\"{label}\"}}",
        });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<Annotation>(Json))!;
    }

    private static async Task<HttpResponseMessage> TypeAsync(HttpClient client, Guid id, string label, Guid? changeSet = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Put, $"/annotations/{id}") { Content = JsonContent.Create(new AnnotationUpdate { Label = label, Colour = "#FF0000" }) };
        if (changeSet is { } form) request.Headers.Add(Header, form.ToString());
        return await client.SendAsync(request);
    }

    private static async Task<CellCount> CountAsync(HttpClient client, Guid collectionId, string label)
    {
        var response = await client.PostAsJsonAsync("/cellcounts", new CellCount
        {
            CollectionId = collectionId,
            Label = label,
            Dots = "[{\"x\":1,\"y\":2,\"colour\":\"#ff0000\"}]",
            Count = 1,
            DotSize = 6,
            WithRoi = true,
            RegionOfInterest = new RegionOfInterest { GeoJson = "{\"type\":\"Polygon\",\"coordinates\":[[[0,0]]]}" },
        });
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CellCount>(Json))!;
    }

    private static Task<HttpResponseMessage> SendAsync(HttpClient client, Guid collectionId, Guid message, string? to = null, Guid? session = null) =>
        client.PostAsJsonAsync($"/collections/{collectionId}/send", new SendVersionRequest(message, to, session), Json);

    private static async Task<SentVersionView> SentAsync(HttpClient client, Guid collectionId, string to)
    {
        var response = await SendAsync(client, collectionId, Guid.NewGuid(), to);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<SentVersionView>(Json))!;
    }

    private static async Task<HttpResponseMessage> AddSentAsync(HttpClient client, Guid message, Guid into, Guid? changeSet = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, $"/sent/{message}/add") { Content = JsonContent.Create(new AddSentRequest(into)) };
        if (changeSet is { } id) request.Headers.Add(Header, id.ToString());
        return await client.SendAsync(request);
    }

    // Everything in it, in an order that doesn't depend on where it came from.
    private static string Text(Rows rows) => JsonSerializer.Serialize(new
    {
        annotations = rows.Annotations.OrderBy(a => a.Id).Select(a => new { a.Id, a.Label, a.Notes, a.Colour, a.GroupId, a.SliceFrom, a.SliceTo, a.Shape, a.GeoJson, a.CreatedById, a.Created }),
        counts = rows.CellCounts.OrderBy(c => c.Id).Select(c => new { c.Id, c.Label, c.Notes, c.GroupId, c.Count, c.DotSize, c.Dots, Region = c.RegionOfInterest?.GeoJson }),
    });

    private static async Task<string> OpenedAsync(HttpClient client, Guid message) => Text((await client.GetFromJsonAsync<Rows>($"/sent/{message}", Json))!);

    private static async Task<string> NowAsync(HttpClient client, Guid collectionId) => Text((await client.GetFromJsonAsync<Rows>($"/collections/{collectionId}/export", Json))!);

    [Fact]
    public async Task ItOpensAsItWasSent_WhateversDoneAfter_EvenDeletingTheCollection()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var bob = As(bobId);
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        var group = (await (await alice.PostAsJsonAsync("/annotationgroups", new NewGroupRequest(id, "Tumour", []), Json)).Content.ReadFromJsonAsync<GroupView>(Json))!;
        var (a, b) = (await AddAsync(alice, id, "a", group.Id), await AddAsync(alice, id, "b"));
        var count = await CountAsync(alice, id, "c");
        // One that's gone by the time it's sent isn't in it.
        ChangeSetOf(await alice.DeleteAsync($"/annotations/{(await AddAsync(alice, id, "gone")).Id}"));
        var then = await NowAsync(alice, id);

        var sent = await SentAsync(alice, id, bobId);
        Assert.Equal((2, 1), (sent.Annotations, sent.CellCounts));
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));

        var first = ChangeSetOf(await TypeAsync(alice, a.Id, "a2"));
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));
        await AddAsync(alice, id, "later");
        // From a snapshot, which it'll now be worked out from.
        Assert.NotNull(await WithDbAsync(db => Snapshots.TakeAsync(db, id)));
        ChangeSetOf(await alice.DeleteAsync($"/annotations/{b.Id}"));
        ChangeSetOf(await alice.DeleteAsync($"/cellcounts/{count.Id}"));
        ChangeSetOf(await alice.DeleteAsync($"/annotationgroups/{group.Id}"));
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));
        (await alice.PostAsync($"/changesets/{first}/rollback", null)).EnsureSuccessStatusCode();
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));
        ChangeSetOf(await alice.DeleteAsync($"/collections/{id}"));
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));

        // And without the snapshot, which is only there to make it quicker.
        await WithDbAsync(db => db.Snapshots.Where(s => s.CollectionId == id).ExecuteDeleteAsync());
        Assert.Equal(then, await OpenedAsync(bob, sent.Id));
    }

    // A form that's still open saves into the same history entry. Sent halfway,
    // that entry's in it, so the rest of the typing has to be another one.
    [Theory]
    [InlineData(false)]
    [InlineData(true)]
    public async Task SentHalfwayThroughTyping_ItStaysHalfway(bool snapshot)
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        var a = await AddAsync(alice, id, "a");
        var form = Guid.NewGuid();
        (await TypeAsync(alice, a.Id, "tum", form)).EnsureSuccessStatusCode();
        var sent = await SentAsync(alice, id, bobId);
        (await TypeAsync(alice, a.Id, "tumo", form)).EnsureSuccessStatusCode();
        if (snapshot) Assert.NotNull(await WithDbAsync(db => Snapshots.TakeAsync(db, id)));
        (await TypeAsync(alice, a.Id, "tumour", form)).EnsureSuccessStatusCode();

        var opened = (await As(bobId).GetFromJsonAsync<Rows>($"/sent/{sent.Id}", Json))!;
        Assert.Equal("tum", Assert.Single(opened.Annotations).Label);
    }

    [Fact]
    public async Task OnlyWhoeverSentItAndWhoeverItsTo_CanOpenIt_AndNothingElseInTheCollection()
    {
        var (aliceId, bobId) = (NewUser("alice"), NewUser("bob"));
        var (alice, bob, carol) = (As(aliceId), As(bobId), As(NewUser("carol")));
        var slide = NewUser("slide");
        var id = await TestJson.EnsureCollectionAsync(alice, slide);
        await AddAsync(alice, id, "a");
        var sent = await SentAsync(alice, id, bobId);

        Assert.Equal(HttpStatusCode.OK, (await alice.GetAsync($"/sent/{sent.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await bob.GetAsync($"/sent/{sent.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await carol.GetAsync($"/sent/{sent.Id}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await AddSentAsync(carol, sent.Id, await TestJson.EnsureCollectionAsync(carol, slide))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/collections/{id}/export")).StatusCode);
        // And someone who can't read it can't send it.
        Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(carol, id, Guid.NewGuid(), bobId)).StatusCode);
    }

    [Fact]
    public async Task SentToASession_ItsForWhoeversInIt_UntilTheyreTakenOut()
    {
        var bobId = NewUser("bob");
        var (alice, bob, carol) = (As(NewUser("alice")), As(bobId), As(NewUser("carol")));
        var slide = NewUser("slide");
        var id = await TestJson.EnsureCollectionAsync(alice, slide);
        await AddAsync(alice, id, "a");
        var session = (await (await alice.PostAsJsonAsync("/sessions", new EnsureRequest(slide), Json)).Content.ReadFromJsonAsync<CollectionView>(Json))!.CollectionId;
        var invite = (await (await alice.PostAsJsonAsync($"/collections/{session}/invites", new InviteRequest(CollectionRole.Viewer, 1), Json)).Content.ReadFromJsonAsync<InviteView>(Json))!;
        (await bob.PostAsync($"/invites/{invite.Code}/accept", null)).EnsureSuccessStatusCode();

        var message = Guid.NewGuid();
        Assert.Equal(HttpStatusCode.Created, (await SendAsync(alice, id, message, session: session)).StatusCode);
        Assert.Equal(HttpStatusCode.OK, (await bob.GetAsync($"/sent/{message}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await carol.GetAsync($"/sent/{message}")).StatusCode);
        (await alice.DeleteAsync($"/collections/{session}/members/{bobId}")).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.NotFound, (await bob.GetAsync($"/sent/{message}")).StatusCode);

        // Not to one you're not in, or to something that isn't a session.
        var carols = await TestJson.EnsureCollectionAsync(carol, slide);
        await AddAsync(carol, carols, "c");
        Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(carol, carols, Guid.NewGuid(), session: session)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await SendAsync(carol, carols, Guid.NewGuid(), session: carols)).StatusCode);
    }

    [Fact]
    public async Task Added_ItsTheirOwnRows_InTheirGroups_AsItWasSent()
    {
        var (aliceId, bobId) = (NewUser("alice"), NewUser("bob"));
        var (alice, bob) = (As(aliceId), As(bobId));
        var slide = NewUser("slide");
        var (id, bobs) = (await TestJson.EnsureCollectionAsync(alice, slide), await TestJson.EnsureCollectionAsync(bob, slide));
        var group = (await (await alice.PostAsJsonAsync("/annotationgroups", new NewGroupRequest(id, "Tumour", []), Json)).Content.ReadFromJsonAsync<GroupView>(Json))!;
        (await alice.PutAsJsonAsync($"/annotationgroups/{group.Id}", new GroupUpdateRequest("Tumour", "from alice"), Json)).EnsureSuccessStatusCode();
        var theirs = (await (await bob.PostAsJsonAsync("/annotationgroups", new NewGroupRequest(bobs, "Tumour", []), Json)).Content.ReadFromJsonAsync<GroupView>(Json))!;
        (await alice.PostAsJsonAsync("/annotationgroups", new NewGroupRequest(id, "Nothing in it", []), Json)).EnsureSuccessStatusCode();
        var (a, b) = (await AddAsync(alice, id, "a", group.Id), await AddAsync(alice, id, "b"));
        var count = await CountAsync(alice, id, "c");
        var sent = await SentAsync(alice, id, bobId);
        // One changed and two deleted before it's added.
        ChangeSetOf(await TypeAsync(alice, a.Id, "changed since"));
        ChangeSetOf(await alice.DeleteAsync($"/annotations/{b.Id}"));
        ChangeSetOf(await alice.DeleteAsync($"/cellcounts/{count.Id}"));

        var changeSet = Guid.NewGuid();
        var added = (await (await AddSentAsync(bob, sent.Id, bobs, changeSet)).Content.ReadFromJsonAsync<SentAdded>(Json))!;

        Assert.Equal(new SentAdded(2, 1), added);
        var has = (await bob.GetFromJsonAsync<Rows>($"/collections/{bobs}/export", Json))!;
        Assert.Equal(["a", "b"], has.Annotations.Select(x => x.Label).Order());
        Assert.All(has.Annotations, x => Assert.Equal((bobId, bobs, slide), (x.CreatedById, x.CollectionId, x.SlideId)));
        Assert.DoesNotContain(has.Annotations, x => x.Id == a.Id || x.Id == b.Id);
        Assert.Equal((a.GeoJson, 1, 4, theirs.Id), has.Annotations.Where(x => x.Label == "a").Select(x => (x.GeoJson, x.SliceFrom!.Value, x.SliceTo!.Value, x.GroupId!.Value)).Single());
        Assert.Null(has.Annotations.Single(x => x.Label == "b").GroupId);
        var copied = Assert.Single(has.CellCounts);
        Assert.Equal((count.Dots, count.RegionOfInterest!.GeoJson, bobId), (copied.Dots, copied.RegionOfInterest!.GeoJson, copied.CreatedById));
        var only = Assert.Single(await WithDbAsync(db => db.AnnotationGroups.Where(g => g.CollectionId == bobs).ToListAsync()));
        Assert.Equal((theirs.Id, "from alice"), (only.Id, only.Notes));

        // One change in the history, saying where it came from and which row's which.
        var change = await WithDbAsync(db => db.ChangeSets.SingleAsync(c => c.Id == changeSet));
        var source = JsonSerializer.Deserialize<ChangeSetSource>(change.Source!)!;
        Assert.Equal(("add from message", sent.Id, aliceId, id, 2, 1), (change.What, source.MessageId, source.FromUserId, source.CollectionId!.Value, source.Annotations, source.CellCounts));
        var pairs = JsonSerializer.Deserialize<List<SourceRow>>(change.SourceRows!)!;
        Assert.Contains(new SourceRow(HistoryLog.Annotation, a.Id, has.Annotations.Single(x => x.Label == "a").Id), pairs);
        Assert.Contains(new SourceRow(HistoryLog.CellCount, count.Id, copied.Id), pairs);
        // The three rows, the count's box, and the notes on the group.
        Assert.Equal(5, await WithDbAsync(db => db.HistoryEntries.CountAsync(e => e.ChangeSetId == changeSet)));

        // The same request again adds nothing. Asking again does.
        Assert.Equal(added, await (await AddSentAsync(bob, sent.Id, bobs, changeSet)).Content.ReadFromJsonAsync<SentAdded>(Json));
        Assert.Equal(2, (await bob.GetFromJsonAsync<Rows>($"/collections/{bobs}/export", Json))!.Annotations.Count);
        (await AddSentAsync(bob, sent.Id, bobs)).EnsureSuccessStatusCode();
        Assert.Equal(4, (await bob.GetFromJsonAsync<Rows>($"/collections/{bobs}/export", Json))!.Annotations.Count);

        // And it can be gone back on like anything else.
        var before = await WithDbAsync(db => db.ChangeSets.Where(c => c.CollectionId == bobs && c.Id != changeSet).OrderBy(c => c.Created).Select(c => c.Id).FirstAsync());
        (await bob.PostAsync($"/changesets/{before}/rollback", null)).EnsureSuccessStatusCode();
        Assert.Empty((await bob.GetFromJsonAsync<Rows>($"/collections/{bobs}/export", Json))!.Annotations);
    }

    // More than are read at once, some still there and some not.
    [Fact]
    public async Task ABigOne_IsAddedWhole()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var bob = As(bobId);
        var slide = NewUser("slide");
        var (id, bobs) = (await TestJson.EnsureCollectionAsync(alice, slide), await TestJson.EnsureCollectionAsync(bob, slide));
        var rows = Enumerable.Range(0, 1203).Select(i => new Annotation { Id = Guid.NewGuid(), Label = $"{i}", Colour = "#FF0000", Shape = "rectangle", GeoJson = $"{{\"type\":\"LineString\",\"coordinates\":[[{i},0],[{i},9]]}}" }).ToList();
        (await alice.PostAsJsonAsync($"/collections/{id}/import", new ImportRequest(rows, []), Json)).EnsureSuccessStatusCode();
        var sent = await SentAsync(alice, id, bobId);
        (await alice.PostAsJsonAsync("/annotations/bulk-delete", new BulkDeleteRequest(id, [.. rows.Where((_, i) => i % 2 == 0).Select(r => r.Id)]), Json)).EnsureSuccessStatusCode();

        (await AddSentAsync(bob, sent.Id, bobs)).EnsureSuccessStatusCode();

        var has = (await bob.GetFromJsonAsync<Rows>($"/collections/{bobs}/export", Json))!.Annotations;
        Assert.Equal(rows.Select(r => (r.Label, r.GeoJson)).Order(), has.Select(r => (r.Label, r.GeoJson)).Order());
    }

    [Fact]
    public async Task ItCanOnlyBeAdded_ToSomethingTheyCanChange_OnTheSameSlide()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var bob = As(bobId);
        var slide = NewUser("slide");
        var id = await TestJson.EnsureCollectionAsync(alice, slide);
        await AddAsync(alice, id, "a");
        var sent = await SentAsync(alice, id, bobId);

        Assert.Equal(HttpStatusCode.NotFound, (await AddSentAsync(bob, sent.Id, id)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddSentAsync(bob, sent.Id, await TestJson.EnsureCollectionAsync(bob, NewUser("slide")))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await AddSentAsync(bob, Guid.NewGuid(), await TestJson.EnsureCollectionAsync(bob, slide))).StatusCode);
    }

    [Fact]
    public async Task SentAgain_ItsTheSameOne_UnlessItsChangedSince()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        await AddAsync(alice, id, "a");
        var first = await SentAsync(alice, id, bobId);

        var again = await SendAsync(alice, id, first.Id, bobId);
        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.Equal(first, await again.Content.ReadFromJsonAsync<SentVersionView>(Json));
        Assert.Equal(HttpStatusCode.Conflict, (await SendAsync(alice, id, first.Id, NewUser("carol"))).StatusCode);

        await AddAsync(alice, id, "b");
        Assert.Equal(HttpStatusCode.Conflict, (await SendAsync(alice, id, first.Id, bobId)).StatusCode);
        Assert.Equal("a", Assert.Single((await As(bobId).GetFromJsonAsync<Rows>($"/sent/{first.Id}", Json))!.Annotations).Label);
    }

    [Fact]
    public async Task ABadRequest_OrNothingToSend_IsTurnedDown()
    {
        var alice = As(NewUser("alice"));
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid(), "bob")).StatusCode);
        await AddAsync(alice, id, "a");
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.Empty, "bob")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid(), "bob", Guid.NewGuid())).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid(), " ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid(), new string('a', 129))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await SendAsync(alice, id, Guid.NewGuid(), "a\0b")).StatusCode);
    }

    // Rows from before there was a history have no entries, so there's no number to
    // point at, but what's been done since can still be undone.
    [Fact]
    public async Task OneFromBeforeThereWasAHistory_CanStillBeSent()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        var a = await AddAsync(alice, id, "a");
        await WithDbAsync(db => db.ChangeSets.Where(c => c.CollectionId == id).ExecuteDeleteAsync());

        var sent = await SentAsync(alice, id, bobId);
        Assert.Equal(0, sent.UpToEntry);
        ChangeSetOf(await TypeAsync(alice, a.Id, "a2"));
        await AddAsync(alice, id, "b");

        Assert.Equal("a", Assert.Single((await As(bobId).GetFromJsonAsync<Rows>($"/sent/{sent.Id}", Json))!.Annotations).Label);
    }

    // The point of it: sent again and again while three people are typing, adding
    // and deleting. Every one opens the same straight away and once they've all
    // finished, and the same as undoing everything since from what's there now.
    [PostgresFact]
    public async Task SentWhileOthersAreEditing_EveryOneIsExactlyOneMoment()
    {
        var bobId = NewUser("bob");
        var (alice, bob) = (As(NewUser("alice")), As(bobId));
        var id = await TestJson.EnsureCollectionAsync(alice, NewUser("slide"));
        var shapes = new List<Annotation>();
        for (var i = 0; i < 9; i++) shapes.Add(await AddAsync(alice, id, $"r{i}"));

        var editing = Task.WhenAll(Enumerable.Range(0, 3).Select(async person =>
        {
            var client = As(alice.DefaultRequestHeaders.GetValues("X-Test-User").Single());
            for (var turn = 0; turn < 12; turn++)
            {
                var form = Guid.NewGuid();
                foreach (var typed in new[] { "t", "tu", "tumour" })
                    (await TypeAsync(client, shapes[person * 3 + turn % 3].Id, $"{typed} {person}.{turn}", form)).EnsureSuccessStatusCode();
                var extra = await AddAsync(client, id, $"extra {person}.{turn}");
                if (turn % 2 == 0) ChangeSetOf(await client.DeleteAsync($"/annotations/{extra.Id}"));
            }
        }));
        var sent = new List<(SentVersionView Version, string Opened)>();
        while (!editing.IsCompleted)
        {
            var version = await SentAsync(alice, id, bobId);
            sent.Add((version, await OpenedAsync(bob, version.Id)));
        }
        await editing;

        Assert.True(sent.Select(s => s.Version.UpToEntry).Distinct().Count() > 3, "it was all over before anything was sent");
        foreach (var (version, opened) in sent)
        {
            Assert.Equal(opened, await OpenedAsync(bob, version.Id));
            var walked = await WithDbAsync(db => CollectionRollback.StateAtAsync(db, id, version.UpToEntry, useSnapshots: false));
            var rows = JsonSerializer.Deserialize<JsonElement>(opened).GetProperty("annotations").EnumerateArray();
            Assert.Equal(
                walked.State.Where(r => r.Key.Entity == HistoryLog.Annotation).Select(r => (r.Key.Id, r.Value["Label"].GetString())).Order(),
                rows.Select(r => (r.GetProperty("Id").GetGuid(), r.GetProperty("Label").GetString())).Order());
        }
    }

    // A save that's part way through has its entry's number already, so sending
    // has to wait for it. One somewhere else doesn't matter.
    [PostgresFact]
    public async Task ASavePartWayThrough_IsWaitedFor_ButNotOneSomewhereElse()
    {
        var (alice, bobId) = (As(NewUser("alice")), NewUser("bob"));
        var slide = NewUser("slide");
        var (id, other) = (await TestJson.EnsureCollectionAsync(alice, slide), await TestJson.EnsureCollectionAsync(As(NewUser("carol")), slide));
        var a = await AddAsync(alice, id, "a");

        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AnnotationDbContext>();
        await using (await HistoryLog.BeginAsync(db, other)) await SentAsync(alice, id, bobId);

        await using var transaction = await HistoryLog.BeginAsync(db, id);
        await db.Database.ExecuteSqlAsync($"""UPDATE "Annotations" SET "Label" = 'a2' WHERE "Id" = {a.Id}""");
        var sending = SentAsync(alice, id, bobId);
        await Task.Delay(500);
        Assert.False(sending.IsCompleted);
        await transaction!.CommitAsync();
        Assert.Equal("a2", Assert.Single((await As(bobId).GetFromJsonAsync<Rows>($"/sent/{(await sending).Id}", Json))!.Annotations).Label);
    }
}
