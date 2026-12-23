using System.Net;
using System.Net.Http.Json;
using AnnotationStore.ImageAdjustments;

namespace AnnotationStore.Tests;

public class UserPresetsTests(CellCountApiFactory factory) : IClassFixture<CellCountApiFactory>
{
    private const string Sliders = """{"brightness":0.2,"contrast":-0.1,"gamma":1.4,"red":1.1,"green":0.9,"blue":1}""";

    // Someone new each time, as presets aren't tied to anything else.
    private HttpClient Someone() => TestAuthHandler.As(factory.CreateClient(), Guid.NewGuid().ToString());

    private static async Task<UserPreset> SaveAsync(HttpClient client, string name = "Darker", Guid? id = null)
    {
        var response = await client.PostAsJsonAsync("/userpresets", new UserPresetRequest(name, Sliders, id));
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
        return (await response.Content.ReadFromJsonAsync<UserPreset>())!;
    }

    private static async Task<List<UserPreset>> ListAsync(HttpClient client) => (await client.GetFromJsonAsync<List<UserPreset>>("/userpresets"))!;

    [Fact]
    public async Task ThereAreNone_ToStartWith() => Assert.Empty(await ListAsync(Someone()));

    [Fact]
    public async Task Saved_ComeBackByName_ExactlyAsTheyWere()
    {
        var alice = Someone();
        var id = Guid.NewGuid();
        await SaveAsync(alice, "b");
        await SaveAsync(alice, " a ", id);

        var saved = await ListAsync(alice);

        Assert.Equal(["a", "b"], saved.Select(p => p.AdjustmentName));
        Assert.Equal((id, Sliders), (saved[0].ImageAdjustmentId, saved[0].Adjustments));
        Assert.NotEqual(default, saved[0].Created);
    }

    [Fact]
    public async Task SomeoneElses_CantBeSeen_Changed_Deleted_OrSavedOver()
    {
        var alice = Someone();
        var bob = Someone();
        var preset = await SaveAsync(alice);
        var change = new UserPresetRequest("mine now", "{}", preset.ImageAdjustmentId);

        Assert.Empty(await ListAsync(bob));
        Assert.Equal(HttpStatusCode.NotFound, (await bob.PutAsJsonAsync($"/userpresets/{preset.ImageAdjustmentId}", change)).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.DeleteAsync($"/userpresets/{preset.ImageAdjustmentId}")).StatusCode);
        Assert.Equal(HttpStatusCode.Conflict, (await bob.PostAsJsonAsync("/userpresets", change)).StatusCode);
        Assert.Equal("Darker", Assert.Single(await ListAsync(alice)).AdjustmentName);
    }

    [Fact]
    public async Task Put_ChangesNameAndSliders()
    {
        var alice = Someone();
        var preset = await SaveAsync(alice);

        (await alice.PutAsJsonAsync($"/userpresets/{preset.ImageAdjustmentId}", new UserPresetRequest("Lighter", "{}"))).EnsureSuccessStatusCode();

        var saved = Assert.Single(await ListAsync(alice));
        Assert.Equal(("Lighter", "{}", preset.ImageAdjustmentId), (saved.AdjustmentName, saved.Adjustments, saved.ImageAdjustmentId));
    }

    [Fact]
    public async Task ADelete_CanBeUndone_BySavingItAgain()
    {
        var alice = Someone();
        var preset = await SaveAsync(alice);

        Assert.Equal(HttpStatusCode.NoContent, (await alice.DeleteAsync($"/userpresets/{preset.ImageAdjustmentId}")).StatusCode);
        Assert.Empty(await ListAsync(alice));
        Assert.Equal(HttpStatusCode.NotFound, (await alice.DeleteAsync($"/userpresets/{preset.ImageAdjustmentId}")).StatusCode);

        await SaveAsync(alice, preset.AdjustmentName, preset.ImageAdjustmentId);
        Assert.Equal(preset.ImageAdjustmentId, Assert.Single(await ListAsync(alice)).ImageAdjustmentId);
    }

    [Fact]
    public async Task SavedToAnImage_IsForAnyoneOnIt_ButOnlyItsOwnersToChange()
    {
        var (alice, bob, slide) = (Someone(), Someone(), Guid.NewGuid().ToString());
        var post = await alice.PostAsJsonAsync("/userpresets", new UserPresetRequest("Darker", Sliders, SlideId: slide));
        var preset = (await post.Content.ReadFromJsonAsync<UserPreset>())!;
        Task<List<UserPreset>?> OnAsync(HttpClient client, string id) => client.GetFromJsonAsync<List<UserPreset>>($"/slidepresets?slideId={id}");

        var theirs = Assert.Single((await OnAsync(bob, slide))!);
        Assert.Equal((preset.ImageAdjustmentId, "Darker", Sliders, ""), (theirs.ImageAdjustmentId, theirs.AdjustmentName, theirs.Adjustments, theirs.UserId));
        Assert.Equal(preset.UserId, Assert.Single((await OnAsync(alice, slide))!).UserId);
        Assert.Empty((await OnAsync(bob, "another"))!);
        // Not in anyone's own list, the owner's included.
        Assert.Empty(await ListAsync(alice));

        var url = $"/userpresets/{preset.ImageAdjustmentId}";
        Assert.Equal(HttpStatusCode.NotFound, (await bob.PutAsJsonAsync(url, new UserPresetRequest("mine", "{}"))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await bob.DeleteAsync(url)).StatusCode);
        (await alice.PutAsJsonAsync(url, new UserPresetRequest("Lighter", "{}"))).EnsureSuccessStatusCode();
        Assert.Equal("Lighter", Assert.Single((await OnAsync(bob, slide))!).AdjustmentName);
        (await alice.DeleteAsync(url)).EnsureSuccessStatusCode();
        Assert.Empty((await OnAsync(bob, slide))!);
    }

    [Theory]
    [InlineData("")]
    [InlineData(" ")]
    public async Task SavedToNoImageInParticular_IsTurnedDown(string slide) =>
        Assert.Equal(HttpStatusCode.BadRequest, (await Someone().PostAsJsonAsync("/userpresets", new UserPresetRequest("p", "{}", SlideId: slide))).StatusCode);

    [Theory]
    [InlineData("", "{}")]
    [InlineData("  ", "{}")]
    [InlineData(null, "{}")]
    [InlineData("p", null)]
    [InlineData("p", "")]
    [InlineData("p", "not json")]
    [InlineData("p", "[1]")]
    public async Task WhatIsntAPreset_IsTurnedDown(string? name, string? adjustments)
    {
        var alice = Someone();
        var preset = await SaveAsync(alice);
        var bad = new UserPresetRequest(name, adjustments);

        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/userpresets", bad)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PutAsJsonAsync($"/userpresets/{preset.ImageAdjustmentId}", bad)).StatusCode);
    }

    [Fact]
    public async Task TooLong_IsTurnedDown()
    {
        var alice = Someone();
        var name = new string('n', UserPresetEndpoints.MaxNameLength + 1);
        var sliders = $$"""{"x":"{{new string('x', UserPresetEndpoints.MaxAdjustmentsLength)}}"}""";

        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/userpresets", new UserPresetRequest(name, "{}"))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await alice.PostAsJsonAsync("/userpresets", new UserPresetRequest("p", sliders))).StatusCode);
    }
}
