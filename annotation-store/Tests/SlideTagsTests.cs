using System.Net;
using System.Net.Http.Json;
using AnnotationStore.History;
using AnnotationStore.SlideTags;

namespace AnnotationStore.Tests;

// Slide tags for the gallery - see docs/slide-tags.md. Every test uses its
// own tags and slides, since the class shares one database.
public class SlideTagsTests : IClassFixture<CellCountApiFactory>
{
    private static readonly System.Text.Json.JsonSerializerOptions Json = TestJson.Options;

    private readonly CellCountApiFactory _factory;

    public SlideTagsTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private HttpClient As(string userId, string? name = null) => TestAuthHandler.As(_factory.CreateClient(), userId, name);

    private static string Unique(string name) => $"{name} {Guid.NewGuid():N}"[..Math.Min(name.Length + 13, SlideTagEndpoints.MaxTagLength)];

    private static string[] Slides(int count)
    {
        var batch = Guid.NewGuid().ToString("N")[..8];
        return Enumerable.Range(1, count).Select(i => $"{batch}-{i:000}").ToArray();
    }

    private static Task<HttpResponseMessage> AddAsync(HttpClient client, string[] slides, params string[] tags) =>
        client.PostAsJsonAsync("/slidetags/add", new SlideTagsRequest([.. slides], [.. tags]), Json);

    private static Task<HttpResponseMessage> RemoveAsync(HttpClient client, string[] slides, params string[] tags) =>
        client.PostAsJsonAsync("/slidetags/remove", new SlideTagsRequest([.. slides], [.. tags]), Json);

    private static Task<HttpResponseMessage> RenameAsync(HttpClient client, string tag, string to) =>
        client.PostAsJsonAsync("/slidetags/rename", new RenameTagRequest(tag, to), Json);

    private static Task<HttpResponseMessage> DeleteAsync(HttpClient client, string tag) =>
        client.PostAsJsonAsync("/slidetags/delete", new DeleteTagRequest(tag), Json);

    private static Task<HttpResponseMessage> RestoreAsync(HttpClient client, Guid changeSet) =>
        client.PostAsync($"/slidetags/history/{changeSet}/restore", null);

    private static async Task<List<TagView>> TagsAsync(HttpClient client) =>
        (await client.GetFromJsonAsync<List<TagView>>("/slidetags", Json))!;

    // The slides with the tag, or null if no slide has it.
    private static async Task<List<string>?> SlidesWithAsync(HttpClient client, string tag) =>
        (await TagsAsync(client)).SingleOrDefault(t => t.Tag == tag)?.SlideIds;

    private static Guid ChangeSetOf(HttpResponseMessage response) =>
        Guid.Parse(response.Headers.GetValues(ChangeSetEndpoints.Header).Single());

    [Fact]
    public async Task Adding_PutsEachTagOnEachSlide_AndAnswersWithEveryTag()
    {
        var alice = As("alice");
        var slides = Slides(2);
        var (patient, stain) = (Unique("Patient 12"), Unique("H&E"));

        var response = await AddAsync(alice, slides, patient, $"  {stain}  ");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        var tags = (await response.Content.ReadFromJsonAsync<List<TagView>>(Json))!;
        Assert.Equal(slides, tags.Single(t => t.Tag == patient).SlideIds);
        Assert.Equal(slides, tags.Single(t => t.Tag == stain).SlideIds);
    }

    [Fact]
    public async Task ATag_IsSpeltOneWay_WhateverCaseItsTypedIn()
    {
        var alice = As("alice");
        var tag = Unique("Adenoma");
        var slides = Slides(2);
        await AddAsync(alice, [slides[0]], tag);

        await AddAsync(alice, [slides[1]], tag.ToUpperInvariant());

        Assert.Equal(slides, await SlidesWithAsync(alice, tag));
        Assert.Null(await SlidesWithAsync(alice, tag.ToUpperInvariant()));
    }

    [Fact]
    public async Task Adding_SquashesSpaces_AndTakesEachTagOnce()
    {
        var alice = As("alice");
        var slides = Slides(1);
        var tag = Unique("Serial  sections");
        var tidy = string.Join(' ', tag.Split(' ', StringSplitOptions.RemoveEmptyEntries));

        await AddAsync(alice, slides, tag, tag.ToLowerInvariant());

        Assert.Equal(slides, await SlidesWithAsync(alice, tidy));
    }

    [Fact]
    public async Task AddingWhatsThereAlready_MakesNoChangeSet()
    {
        var alice = As("alice");
        var slides = Slides(1);
        var tag = Unique("Again");
        await AddAsync(alice, slides, tag);

        var again = await AddAsync(alice, slides, tag);

        Assert.Equal(HttpStatusCode.OK, again.StatusCode);
        Assert.False(again.Headers.Contains(ChangeSetEndpoints.Header));
    }

    [Theory]
    [InlineData(" ")]
    [InlineData("")]
    public async Task Adding_TurnsDownABlankTag(string tag)
    {
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(As("alice"), Slides(1), tag)).StatusCode);
    }

    [Fact]
    public async Task Adding_TurnsDownTooMuch_AndNothing()
    {
        var alice = As("alice");
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, Slides(1), new string('a', SlideTagEndpoints.MaxTagLength + 1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, Slides(SlideTagEndpoints.MaxSlidesAtOnce + 1), "x")).StatusCode);
        var many = Enumerable.Range(0, SlideTagEndpoints.MaxTagsAtOnce + 1).Select(i => $"t{i}").ToArray();
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, Slides(1), many)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, [], "x")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, Slides(1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(alice, [" "], "x")).StatusCode);
    }

    [Fact]
    public async Task Removing_TakesTheTagOffThoseSlides_InAnyCase()
    {
        var alice = As("alice");
        var slides = Slides(3);
        var tag = Unique("Off");
        await AddAsync(alice, slides, tag);

        var response = await RemoveAsync(alice, [slides[0], slides[2], "not tagged"], tag.ToUpperInvariant());

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal([slides[1]], await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task Removing_TheLastOne_MeansTheTagsGone()
    {
        var alice = As("alice");
        var slides = Slides(1);
        var tag = Unique("Last");
        await AddAsync(alice, slides, tag);

        await RemoveAsync(alice, slides, tag);

        Assert.Null(await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task AnyoneSignedIn_ChangesAnyonesTags()
    {
        var slides = Slides(1);
        var tag = Unique("Shared");
        await AddAsync(As("alice"), slides, tag);

        Assert.Equal(HttpStatusCode.OK, (await RemoveAsync(As("bob"), slides, tag)).StatusCode);
        Assert.Null(await SlidesWithAsync(As("alice"), tag));
    }

    [Fact]
    public async Task Guests_GetNothing()
    {
        var guest = GuestTokens.With(_factory.CreateClient(), GuestTokens.Make(GuestTokens.Key(_factory), Guid.NewGuid()));
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync("/slidetags")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await AddAsync(guest, Slides(1), "x")).StatusCode);
    }

    [Fact]
    public async Task Rename_ChangesItOnEverySlide()
    {
        var alice = As("alice");
        var slides = Slides(2);
        var (from, to) = (Unique("Old name"), Unique("New name"));
        await AddAsync(alice, slides, from);

        var response = await RenameAsync(alice, from, to);

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Null(await SlidesWithAsync(alice, from));
        Assert.Equal(slides, await SlidesWithAsync(alice, to));
    }

    [Fact]
    public async Task Rename_CanJustChangeTheCase()
    {
        var alice = As("alice");
        var slides = Slides(1);
        var tag = Unique("lower");
        await AddAsync(alice, slides, tag);

        await RenameAsync(alice, tag, tag.ToUpperInvariant());

        Assert.Equal(slides, await SlidesWithAsync(alice, tag.ToUpperInvariant()));
        Assert.Null(await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task RenamingIntoATagThatsThere_MergesThem()
    {
        var alice = As("alice");
        var slides = Slides(3);
        var (from, into) = (Unique("From"), Unique("Into"));
        await AddAsync(alice, [slides[0], slides[1]], from);
        await AddAsync(alice, [slides[1], slides[2]], into);

        await RenameAsync(alice, from, into.ToLowerInvariant());

        Assert.Null(await SlidesWithAsync(alice, from));
        Assert.Equal(slides, await SlidesWithAsync(alice, into));
    }

    [Fact]
    public async Task RenameAndDelete_AreA404_ForATagNobodyHas()
    {
        var alice = As("alice");
        Assert.Equal(HttpStatusCode.NotFound, (await RenameAsync(alice, Unique("Nobody"), "x")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await DeleteAsync(alice, Unique("Nobody"))).StatusCode);
    }

    [Fact]
    public async Task Delete_TakesItOffEverySlide()
    {
        var alice = As("alice");
        var tag = Unique("Gone");
        var other = Unique("Stays");
        var slides = Slides(2);
        await AddAsync(alice, slides, tag, other);

        Assert.Equal(HttpStatusCode.OK, (await DeleteAsync(alice, tag)).StatusCode);

        Assert.Null(await SlidesWithAsync(alice, tag));
        Assert.Equal(slides, await SlidesWithAsync(alice, other));
    }

    [Fact]
    public async Task PuttingBackADelete_PutsItBackOnEverySlide()
    {
        var alice = As("alice");
        var slides = Slides(3);
        var tag = Unique("Back");
        await AddAsync(alice, slides, tag);
        var deleted = await DeleteAsync(alice, tag);

        var restored = await RestoreAsync(As("bob"), ChangeSetOf(deleted));

        Assert.Equal(HttpStatusCode.OK, restored.StatusCode);
        Assert.Equal(slides, await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task PuttingBackARemove_SkipsASlideTaggedAgainSince()
    {
        var alice = As("alice");
        var slides = Slides(2);
        var tag = Unique("Skip");
        await AddAsync(alice, slides, tag);
        var removed = await RemoveAsync(alice, slides, tag);
        await AddAsync(alice, [slides[0]], tag);

        Assert.Equal(HttpStatusCode.OK, (await RestoreAsync(alice, ChangeSetOf(removed))).StatusCode);

        Assert.Equal(slides, await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task PuttingBackARename_GoesBack_UnlessItsBeenRenamedAgain()
    {
        var alice = As("alice");
        var slides = Slides(2);
        var (a, b, c) = (Unique("A"), Unique("B"), Unique("C"));
        await AddAsync(alice, slides, a);
        var renamed = await RenameAsync(alice, a, b);
        await AddAsync(alice, Slides(1), c);

        await RestoreAsync(alice, ChangeSetOf(renamed));
        Assert.Equal(slides, await SlidesWithAsync(alice, a));

        var again = await RenameAsync(alice, a, b);
        await RenameAsync(alice, b, c);
        Assert.Equal(HttpStatusCode.Conflict, (await RestoreAsync(alice, ChangeSetOf(again))).StatusCode);
    }

    [Fact]
    public async Task PuttingBackAMerge_SplitsThemAgain()
    {
        var alice = As("alice");
        var slides = Slides(3);
        var (from, into) = (Unique("Split from"), Unique("Split into"));
        await AddAsync(alice, [slides[0], slides[1]], from);
        await AddAsync(alice, [slides[1], slides[2]], into);
        var merged = await RenameAsync(alice, from, into);

        await RestoreAsync(alice, ChangeSetOf(merged));

        Assert.Equal([slides[0], slides[1]], await SlidesWithAsync(alice, from));
        Assert.Equal([slides[1], slides[2]], await SlidesWithAsync(alice, into));
    }

    [Fact]
    public async Task PuttingBackTwice_IsAConflict_TheSecondTime()
    {
        var alice = As("alice");
        var tag = Unique("Twice");
        await AddAsync(alice, Slides(1), tag);
        var deleted = await DeleteAsync(alice, tag);

        Assert.Equal(HttpStatusCode.OK, (await RestoreAsync(alice, ChangeSetOf(deleted))).StatusCode);
        var again = await RestoreAsync(alice, ChangeSetOf(deleted));

        Assert.Equal(HttpStatusCode.Conflict, again.StatusCode);
        Assert.False(again.Headers.Contains(ChangeSetEndpoints.Header));
    }

    [Fact]
    public async Task PuttingBackAnAdd_HasNothingToDo()
    {
        var alice = As("alice");
        var added = await AddAsync(alice, Slides(1), Unique("Added"));
        Assert.Equal(HttpStatusCode.Conflict, (await RestoreAsync(alice, ChangeSetOf(added))).StatusCode);
    }

    [Fact]
    public async Task History_SaysWhoDidWhatToWhich_NewestFirst_EvenOnceTheTagsGone()
    {
        var alice = As("alice", "Alice");
        var tag = Unique("Logged");
        var slides = Slides(2);
        await AddAsync(alice, [slides[0]], tag);
        await AddAsync(alice, [slides[1]], tag);
        await DeleteAsync(As("bob", "Bob"), tag);

        var history = (await alice.GetFromJsonAsync<List<SlideTagChange>>("/slidetags/history?take=500", Json))!
            .Where(c => c.Tags.Contains(tag)).ToList();

        Assert.Equal(["delete tag", "add tags", "add tags"], history.Select(c => c.What));
        Assert.Equal(["Bob", "Alice", "Alice"], history.Select(c => c.UserName));
        Assert.Equal(slides, history[0].SlideIds);
        Assert.Equal([slides[1]], history[1].SlideIds);
        Assert.Equal([true, false, false], history.Select(c => c.CanPutBack));
        Assert.True(await alice.GetFromJsonAsync<int>("/slidetags/history/total", Json) >= 3);
    }

    [Fact]
    public async Task History_NamesBothTags_InARename()
    {
        var alice = As("alice");
        var (from, to) = (Unique("Was"), Unique("Now"));
        await AddAsync(alice, Slides(1), from);
        var renamed = await RenameAsync(alice, from, to);

        var history = (await alice.GetFromJsonAsync<List<SlideTagChange>>("/slidetags/history?take=500", Json))!;
        var change = history.Single(c => c.Id == ChangeSetOf(renamed));

        Assert.Equal("rename tag", change.What);
        Assert.Equal(new[] { from, to }.Order(StringComparer.OrdinalIgnoreCase), change.Tags);
    }

    // Tags' change sets hang off a collection nobody's in - none of the
    // collection endpoints let anyone at it.
    [Fact]
    public async Task TheLibraryCollection_IsNeverReachable_AsACollection()
    {
        var alice = As("alice");
        var tag = Unique("Hidden");
        await AddAsync(alice, Slides(1), tag);
        var deleted = await DeleteAsync(alice, tag);
        var library = SlideTagEndpoints.Library;

        Assert.Equal(HttpStatusCode.NotFound, (await alice.GetAsync($"/changesets?collectionId={library}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await alice.GetAsync($"/collections/{library}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await alice.PostAsync($"/changesets/{ChangeSetOf(deleted)}/restore", null)).StatusCode);
        Assert.Null(await SlidesWithAsync(alice, tag));
    }

    [Fact]
    public async Task ACollectionsChangeSet_CantBePutBack_AsTags()
    {
        var alice = As("alice");
        var collection = await TestJson.EnsureCollectionAsync(alice, Guid.NewGuid().ToString());
        var response = await alice.PostAsJsonAsync("/annotationgroups", new Annotations.NewGroupRequest(collection, "g"), Json);

        Assert.Equal(HttpStatusCode.NotFound, (await RestoreAsync(alice, ChangeSetOf(response))).StatusCode);
    }
}
