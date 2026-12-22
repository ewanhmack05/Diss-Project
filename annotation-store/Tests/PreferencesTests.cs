using System.Net;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using AnnotationStore.Preferences;

namespace AnnotationStore.Tests;

// GET/PUT/DELETE /preferences/{key} - a person's own viewer settings, like the
// shortcut wheel. Each test has people of its own.
public class PreferencesTests : IClassFixture<CellCountApiFactory>
{
    private static readonly JsonSerializerOptions Json = TestJson.Options;
    private const string Wheel = "/preferences/shortcut-wheel";

    private readonly CellCountApiFactory _factory;

    public PreferencesTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private HttpClient As(string userId) => TestAuthHandler.As(_factory.CreateClient(), userId, $"User {userId}");

    private static string NewUser(string name) => $"{name}-{Guid.NewGuid():N}";

    private static async Task<PreferenceView> GetAsync(HttpClient client, string url = Wheel) =>
        (await client.GetFromJsonAsync<PreferenceView>(url, Json))!;

    private static Task<HttpResponseMessage> PutAsync(HttpClient client, object value, string url = Wheel) =>
        client.PutAsJsonAsync(url, new { value }, Json);

    private static readonly string?[] Slots = ["shape:polygon", "panel:gallery", null, null, null, null, null, "panel:ruler"];

    [Fact]
    public async Task Nothing_saved_comes_back_as_no_value()
    {
        var view = await GetAsync(As(NewUser("ann")));
        Assert.Equal("shortcut-wheel", view.Key);
        Assert.Null(view.Value);
        Assert.Null(view.Updated);
    }

    [Fact]
    public async Task Saves_and_reads_back_what_was_sent()
    {
        var ann = As(NewUser("ann"));
        var put = await PutAsync(ann, Slots);
        Assert.Equal(HttpStatusCode.OK, put.StatusCode);

        var view = await GetAsync(ann);
        Assert.NotNull(view.Updated);
        Assert.Equal(Slots, view.Value!.Value.Deserialize<string?[]>());
    }

    [Fact]
    public async Task Gallery_view_is_kept_apart_from_the_wheel()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, Slots)).EnsureSuccessStatusCode();
        (await PutAsync(ann, "filmstrip", "/preferences/galleryView")).EnsureSuccessStatusCode();

        Assert.Equal("filmstrip", (await GetAsync(ann, "/preferences/galleryView")).Value!.Value.GetString());
        Assert.Equal(Slots, (await GetAsync(ann)).Value!.Value.Deserialize<string?[]>());
    }

    [Fact]
    public async Task Messages_view_is_a_key_of_its_own()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, "filmstrip", "/preferences/galleryView")).EnsureSuccessStatusCode();
        (await PutAsync(ann, "expanded", "/preferences/messagesView")).EnsureSuccessStatusCode();

        Assert.Equal("expanded", (await GetAsync(ann, "/preferences/messagesView")).Value!.Value.GetString());
        Assert.Equal("filmstrip", (await GetAsync(ann, "/preferences/galleryView")).Value!.Value.GetString());
    }

    [Fact]
    public async Task Smooth_edges_is_kept()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, "on", "/preferences/smoothEdges")).EnsureSuccessStatusCode();

        Assert.Equal("on", (await GetAsync(ann, "/preferences/smoothEdges")).Value!.Value.GetString());
    }

    [Fact]
    public async Task Theme_is_kept()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, "light", "/preferences/theme")).EnsureSuccessStatusCode();
        Assert.Equal("light", (await GetAsync(ann, "/preferences/theme")).Value!.Value.GetString());
    }

    [Fact]
    public async Task Saving_again_replaces_it()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, Slots)).EnsureSuccessStatusCode();
        var first = (await GetAsync(ann)).Updated;
        (await PutAsync(ann, new[] { "shape:line" })).EnsureSuccessStatusCode();

        var view = await GetAsync(ann);
        Assert.Equal(new string?[] { "shape:line" }, view.Value!.Value.Deserialize<string?[]>());
        Assert.True(view.Updated >= first);
    }

    [Fact]
    public async Task Each_person_only_sees_their_own()
    {
        var ann = As(NewUser("ann"));
        var bob = As(NewUser("bob"));
        (await PutAsync(ann, Slots)).EnsureSuccessStatusCode();

        Assert.Null((await GetAsync(bob)).Value);
        (await PutAsync(bob, new[] { "panel:messages" })).EnsureSuccessStatusCode();
        Assert.Equal(Slots, (await GetAsync(ann)).Value!.Value.Deserialize<string?[]>());
    }

    [Fact]
    public async Task Delete_goes_back_to_nothing_saved_and_only_for_them()
    {
        var ann = As(NewUser("ann"));
        var bob = As(NewUser("bob"));
        (await PutAsync(ann, Slots)).EnsureSuccessStatusCode();
        (await PutAsync(bob, Slots)).EnsureSuccessStatusCode();

        Assert.Equal(HttpStatusCode.NoContent, (await ann.DeleteAsync(Wheel)).StatusCode);
        Assert.Null((await GetAsync(ann)).Value);
        Assert.NotNull((await GetAsync(bob)).Value);
        // Nothing there is fine too.
        Assert.Equal(HttpStatusCode.NoContent, (await ann.DeleteAsync(Wheel)).StatusCode);
    }

    [Fact]
    public async Task Unknown_keys_are_refused()
    {
        var ann = As(NewUser("ann"));
        Assert.Equal(HttpStatusCode.NotFound, (await ann.GetAsync("/preferences/anything")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await PutAsync(ann, Slots, "/preferences/anything")).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await ann.DeleteAsync("/preferences/anything")).StatusCode);
    }

    [Fact]
    public async Task A_missing_or_null_value_is_refused()
    {
        var ann = As(NewUser("ann"));
        var empty = await ann.PutAsync(Wheel, new StringContent("{}", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, empty.StatusCode);
        var nothing = await ann.PutAsync(Wheel, new StringContent("""{"value":null}""", Encoding.UTF8, "application/json"));
        Assert.Equal(HttpStatusCode.BadRequest, nothing.StatusCode);
        Assert.Null((await GetAsync(ann)).Value);
    }

    [Fact]
    public async Task Too_long_is_refused_and_keeps_what_was_there()
    {
        var ann = As(NewUser("ann"));
        (await PutAsync(ann, Slots)).EnsureSuccessStatusCode();
        var tooLong = new string('x', PreferenceEndpoints.MaxValueLength);
        Assert.Equal(HttpStatusCode.BadRequest, (await PutAsync(ann, tooLong)).StatusCode);
        Assert.Equal(Slots, (await GetAsync(ann)).Value!.Value.Deserialize<string?[]>());
    }

    [Fact]
    public async Task Up_to_the_limit_is_kept()
    {
        var ann = As(NewUser("ann"));
        // Quotes count, so this is exactly the limit.
        var justFits = new string('x', PreferenceEndpoints.MaxValueLength - 2);
        Assert.Equal(HttpStatusCode.OK, (await PutAsync(ann, justFits)).StatusCode);
        Assert.Equal(justFits, (await GetAsync(ann)).Value!.Value.GetString());
    }

    // In-memory SQLite is one connection, which can't take requests at once.
    [PostgresFact]
    public async Task Two_first_saves_at_once_both_land()
    {
        var me = NewUser("ann");
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => PutAsync(As(me), new[] { $"shape:{i}" })));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.OK, r.StatusCode));
        Assert.Single((await GetAsync(As(me))).Value!.Value.Deserialize<string?[]>()!);
    }
}
