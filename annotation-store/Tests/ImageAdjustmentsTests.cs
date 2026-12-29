using System.Net;
using System.Net.Http.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Collections;
using AnnotationStore.ImageAdjustments;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace AnnotationStore.Tests;

public class ImageAdjustmentsTests : IClassFixture<CellCountApiFactory>
{
    private const string SampleAdjustments =
        """{"brightness":0.2,"contrast":-0.1,"gamma":1.4,"red":1.1,"green":0.9,"blue":1.0}""";

    private readonly CellCountApiFactory _factory;

    public ImageAdjustmentsTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private static async Task<Guid> CreateCollectionAsync(HttpClient client, string slideId)
    {
        var response = await client.PostAsJsonAsync("/sessions", new EnsureRequest(slideId));
        response.EnsureSuccessStatusCode();
        return (await response.Content.ReadFromJsonAsync<CollectionView>(TestJson.Options))!.CollectionId;
    }

    private static ImageAdjustments.ImageAdjustments NewImageAdjustment(Guid collectionId, string name = "preset") => new()
    {
        CollectionId = collectionId,
        AdjustmentName = name,
        Adjustments = SampleAdjustments,
    };

    [Fact]
    public async Task Post_PersistsAndReturnsGeneratedIdAndCreated()
    {
        var client = _factory.CreateClient();
        var slideId = Guid.NewGuid().ToString();
        var collectionId = await CreateCollectionAsync(client, slideId);
        var payload = NewImageAdjustment(collectionId);

        var response = await client.PostAsJsonAsync("/imageadjustments", payload);
        response.EnsureSuccessStatusCode();

        var created = await response.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();
        Assert.NotNull(created);
        Assert.NotEqual(Guid.Empty, created!.ImageAdjustmentId);
        Assert.NotEqual(default, created.Created);
        Assert.Equal(slideId, created.SlideId);
        Assert.Equal(collectionId, created.CollectionId);
        Assert.Equal("preset", created.AdjustmentName);
        Assert.Equal(SampleAdjustments, created.Adjustments);
    }

    [Fact]
    public async Task Post_DerivesSlideIdFromCollection_IgnoringAnyClientValue()
    {
        var client = _factory.CreateClient();
        var slideId = Guid.NewGuid().ToString();
        var collectionId = await CreateCollectionAsync(client, slideId);
        var payload = NewImageAdjustment(collectionId);
        payload.SlideId = "not-the-real-slide";

        var response = await client.PostAsJsonAsync("/imageadjustments", payload);
        response.EnsureSuccessStatusCode();

        var created = await response.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();
        Assert.Equal(slideId, created!.SlideId);
    }

    [Fact]
    public async Task Post_WithUnknownCollectionId_ReturnsNotFound()
    {
        var client = _factory.CreateClient();
        var payload = NewImageAdjustment(Guid.NewGuid());

        var response = await client.PostAsJsonAsync("/imageadjustments", payload);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Post_IntoAPersonalCollection_IsTurnedDown()
    {
        var client = _factory.CreateClient();
        var own = await TestJson.EnsureCollectionAsync(client, Guid.NewGuid().ToString());

        var response = await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(own));

        Assert.Equal(HttpStatusCode.BadRequest, response.StatusCode);
    }

    [Fact]
    public async Task ViewOnlyPeople_AndGuests_CanReadThem_ButNotChangeThem()
    {
        var alice = TestAuthHandler.As(_factory.CreateClient(), "alice");
        var bob = TestAuthHandler.As(_factory.CreateClient(), "bob");
        var id = await CreateCollectionAsync(alice, Guid.NewGuid().ToString());
        var invite = await alice.PostAsJsonAsync($"/collections/{id}/invites", new InviteRequest(CollectionRole.Viewer, 24), TestJson.Options);
        var code = (await invite.Content.ReadFromJsonAsync<InviteView>(TestJson.Options))!.Code;
        (await bob.PostAsync($"/invites/{code}/accept", null)).EnsureSuccessStatusCode();
        var post = await alice.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(id));
        var preset = (await post.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>())!;

        Assert.Single((await bob.GetFromJsonAsync<List<ImageAdjustments.ImageAdjustments>>($"/imageadjustments?collectionId={id}"))!);
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(id))).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.PutAsJsonAsync($"/imageadjustments/{preset.ImageAdjustmentId}", preset)).StatusCode);
        Assert.Equal(HttpStatusCode.Forbidden, (await bob.DeleteAsync($"/imageadjustments/{preset.ImageAdjustmentId}")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound,
            (await TestAuthHandler.As(_factory.CreateClient(), "carol").GetAsync($"/imageadjustments?collectionId={id}")).StatusCode);
    }

    [Fact]
    public async Task Get_FiltersByCollectionId()
    {
        var client = _factory.CreateClient();
        var collectionIdA = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        var collectionIdB = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(collectionIdA, "a-preset"));
        await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(collectionIdB, "b-preset"));

        var response = await client.GetAsync($"/imageadjustments?collectionId={collectionIdA}");
        response.EnsureSuccessStatusCode();

        var adjustments = await response.Content.ReadFromJsonAsync<List<ImageAdjustments.ImageAdjustments>>();
        Assert.NotNull(adjustments);
        var onlyResult = Assert.Single(adjustments!);
        Assert.Equal("a-preset", onlyResult.AdjustmentName);
    }

    [Fact]
    public async Task Put_UpdatesNameAndAdjustments_LeavesCollectionIdSlideIdAndCreatedFixed()
    {
        var client = _factory.CreateClient();
        var slideId = Guid.NewGuid().ToString();
        var collectionId = await CreateCollectionAsync(client, slideId);
        var postResponse = await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(collectionId));
        var created = await postResponse.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();

        const string updatedAdjustments = """{"brightness":0.5,"contrast":0.3,"gamma":1.0,"red":1.0,"green":1.0,"blue":1.0}""";
        var update = NewImageAdjustment(Guid.NewGuid(), "renamed");
        update.Adjustments = updatedAdjustments;

        var putResponse = await client.PutAsJsonAsync($"/imageadjustments/{created!.ImageAdjustmentId}", update);
        putResponse.EnsureSuccessStatusCode();

        var updated = await putResponse.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();
        Assert.NotNull(updated);
        Assert.Equal("renamed", updated!.AdjustmentName);
        Assert.Equal(updatedAdjustments, updated.Adjustments);
        Assert.Equal(created.ImageAdjustmentId, updated.ImageAdjustmentId);
        Assert.Equal(collectionId, updated.CollectionId);
        Assert.Equal(slideId, updated.SlideId);
        // To the microsecond - all Postgres keeps of the POST's time.
        Assert.Equal(created.Created, updated.Created, TimeSpan.FromMicroseconds(1));
    }

    [Fact]
    public async Task Put_OnNonexistentId_ReturnsNotFound()
    {
        var client = _factory.CreateClient();
        var update = NewImageAdjustment(Guid.NewGuid());

        var response = await client.PutAsJsonAsync($"/imageadjustments/{Guid.NewGuid()}", update);

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Delete_RemovesIt_AndSubsequentGetNoLongerReturnsIt()
    {
        var client = _factory.CreateClient();
        var collectionId = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        var postResponse = await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(collectionId));
        var created = await postResponse.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();

        var deleteResponse = await client.DeleteAsync($"/imageadjustments/{created!.ImageAdjustmentId}");
        Assert.Equal(HttpStatusCode.NoContent, deleteResponse.StatusCode);

        var getResponse = await client.GetAsync($"/imageadjustments?collectionId={collectionId}");
        var remaining = await getResponse.Content.ReadFromJsonAsync<List<ImageAdjustments.ImageAdjustments>>();
        Assert.Empty(remaining!);

        using var scope = _factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<AnnotationDbContext>();
        Assert.False(await db.ImageAdjustments.AnyAsync(a => a.ImageAdjustmentId == created.ImageAdjustmentId));
    }

    [Fact]
    public async Task Delete_OnNonexistentId_ReturnsNotFound()
    {
        var client = _factory.CreateClient();

        var response = await client.DeleteAsync($"/imageadjustments/{Guid.NewGuid()}");

        Assert.Equal(HttpStatusCode.NotFound, response.StatusCode);
    }

    [Fact]
    public async Task Post_SetsUserIdToWhoeverIsSignedIn_IgnoringTheBody()
    {
        var client = TestAuthHandler.As(_factory.CreateClient(), "alice");
        var collectionId = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        var payload = NewImageAdjustment(collectionId);
        payload.UserId = "someone-else";

        var response = await client.PostAsJsonAsync("/imageadjustments", payload);
        response.EnsureSuccessStatusCode();

        var created = await response.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>();
        Assert.Equal("alice", created!.UserId);
    }

    [Fact]
    public async Task Adjustments_RoundTripsExactJsonTextUnmodified()
    {
        var client = _factory.CreateClient();
        var collectionId = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        var payload = NewImageAdjustment(collectionId);
        payload.Adjustments = SampleAdjustments;

        await client.PostAsJsonAsync("/imageadjustments", payload);

        var response = await client.GetAsync($"/imageadjustments?collectionId={collectionId}");
        var adjustments = await response.Content.ReadFromJsonAsync<List<ImageAdjustments.ImageAdjustments>>();
        var onlyResult = Assert.Single(adjustments!);
        Assert.Equal(SampleAdjustments, onlyResult.Adjustments);
    }

    // The same limits as a preset of your own.
    [Fact]
    public async Task ANameOrSettingsTooLong_OrNotSettings_IsABadRequest_NewOrChanged()
    {
        var client = _factory.CreateClient();
        var collectionId = await CreateCollectionAsync(client, Guid.NewGuid().ToString());
        var saved = await client.PostAsJsonAsync("/imageadjustments", NewImageAdjustment(collectionId));
        saved.EnsureSuccessStatusCode();
        var id = (await saved.Content.ReadFromJsonAsync<ImageAdjustments.ImageAdjustments>())!.ImageAdjustmentId;

        foreach (var (name, adjustments) in new[]
        {
            (new string('a', UserPresetEndpoints.MaxNameLength + 1), SampleAdjustments),
            ("", SampleAdjustments),
            ("a", $$"""{"a":"{{new string('a', UserPresetEndpoints.MaxAdjustmentsLength)}}"}"""),
            ("a", "not json"),
        })
        {
            var bad = NewImageAdjustment(collectionId, name);
            bad.Adjustments = adjustments;
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PostAsJsonAsync("/imageadjustments", bad)).StatusCode);
            Assert.Equal(HttpStatusCode.BadRequest, (await client.PutAsJsonAsync($"/imageadjustments/{id}", bad)).StatusCode);
        }
        var again = NewImageAdjustment(collectionId);
        again.ImageAdjustmentId = id;
        Assert.Equal(HttpStatusCode.Conflict, (await client.PostAsJsonAsync("/imageadjustments", again)).StatusCode);
    }
}
