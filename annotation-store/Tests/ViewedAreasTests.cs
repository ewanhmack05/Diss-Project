using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using AnnotationStore.Annotations;
using AnnotationStore.Collections;
using AnnotationStore.ViewedAreas;
using Microsoft.Extensions.DependencyInjection;

namespace AnnotationStore.Tests;

// GET/POST /viewedareas - which parts of a slide someone's viewed. Each test
// has people of its own.
public class ViewedAreasTests : IClassFixture<CellCountApiFactory>
{
    private static readonly JsonSerializerOptions Json = TestJson.Options;
    private const string Slide = "003";
    private const string Rule = "x8 for 250ms";

    private readonly CellCountApiFactory _factory;

    public ViewedAreasTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private HttpClient As(string userId) => TestAuthHandler.As(_factory.CreateClient(), userId, $"User {userId}");

    private HttpClient Someone() => As($"ann-{Guid.NewGuid():N}");

    private static async Task<ViewedAreaView> GetAsync(HttpClient client, string slide = Slide, string rule = Rule, int slice = 0) =>
        (await client.GetFromJsonAsync<ViewedAreaView>($"/viewedareas?slideId={Uri.EscapeDataString(slide)}&rule={Uri.EscapeDataString(rule)}&slice={slice}", Json))!;

    // A 10 x 5 grid.
    private static Task<HttpResponseMessage> AddAsync(HttpClient client, int[] runs, string slide = Slide, string rule = Rule, int columns = 10, int rows = 5, int slice = 0) =>
        client.PostAsJsonAsync("/viewedareas", new ViewedAreaAdd(slide, rule, columns, rows, runs, slice), Json);

    [Fact]
    public async Task Nothing_viewed_comes_back_empty()
    {
        var view = await GetAsync(Someone());
        Assert.Empty(view.Runs);
        Assert.Null(view.Started);
        Assert.Null(view.Updated);
    }

    [Fact]
    public async Task Reads_back_what_was_added()
    {
        var ann = Someone();
        Assert.Equal(HttpStatusCode.NoContent, (await AddAsync(ann, [0, 1, 7, 3, 49, 1])).StatusCode);

        var view = await GetAsync(ann);
        Assert.Equal([0, 1, 7, 3, 49, 1], view.Runs);
        Assert.Equal((10, 5), (view.Columns, view.Rows));
        Assert.NotNull(view.Started);
    }

    [Fact]
    public async Task Adds_to_whats_there_and_takes_nothing_away()
    {
        var ann = Someone();
        (await AddAsync(ann, [2, 3])).EnsureSuccessStatusCode();
        var first = await GetAsync(ann);
        // One that overlaps, joins on, and then the first again as an old tab would.
        (await AddAsync(ann, [4, 6, 30, 2])).EnsureSuccessStatusCode();
        (await AddAsync(ann, [2, 3])).EnsureSuccessStatusCode();

        var view = await GetAsync(ann);
        Assert.Equal([2, 8, 30, 2], view.Runs);
        Assert.Equal(first.Started, view.Started);
        Assert.True(view.Updated >= first.Updated);
    }

    [Fact]
    public async Task Each_person_slide_and_rule_is_kept_apart()
    {
        var ann = Someone();
        (await AddAsync(ann, [0, 1])).EnsureSuccessStatusCode();
        (await AddAsync(ann, [1, 1], slide: "000")).EnsureSuccessStatusCode();
        (await AddAsync(ann, [2, 1], rule: "x10 for 500ms")).EnsureSuccessStatusCode();

        Assert.Equal([0, 1], (await GetAsync(ann)).Runs);
        Assert.Equal([1, 1], (await GetAsync(ann, slide: "000")).Runs);
        Assert.Equal([2, 1], (await GetAsync(ann, rule: "x10 for 500ms")).Runs);
        Assert.Empty((await GetAsync(Someone())).Runs);
    }

    [Fact]
    public async Task Each_slice_is_kept_apart()
    {
        var ann = Someone();
        (await AddAsync(ann, [0, 1])).EnsureSuccessStatusCode();
        (await AddAsync(ann, [5, 2], slice: 23)).EnsureSuccessStatusCode();
        (await AddAsync(ann, [7, 1], slice: 23)).EnsureSuccessStatusCode();

        Assert.Equal([0, 1], (await GetAsync(ann)).Runs);
        var deeper = await GetAsync(ann, slice: 23);
        Assert.Equal([5, 3], deeper.Runs);
        Assert.Equal(23, deeper.Slice);
        Assert.Empty((await GetAsync(ann, slice: 24)).Runs);
    }

    // What a viewer from before slices sends and asks for.
    [Fact]
    public async Task No_slice_is_the_first()
    {
        var ann = Someone();
        (await ann.PostAsJsonAsync("/viewedareas", new { slideId = Slide, rule = Rule, columns = 10, rows = 5, runs = new[] { 3, 1 } }, Json)).EnsureSuccessStatusCode();
        Assert.Equal([3, 1], (await GetAsync(ann, slice: 0)).Runs);
        var view = await ann.GetFromJsonAsync<ViewedAreaView>($"/viewedareas?slideId={Slide}&rule={Uri.EscapeDataString(Rule)}", Json);
        Assert.Equal([3, 1], view!.Runs);
    }

    [Theory]
    [InlineData(new int[0])]
    [InlineData(new[] { 1 })]
    [InlineData(new[] { -1, 2 })]
    [InlineData(new[] { 0, 0 })]
    [InlineData(new[] { 49, 2 })]
    [InlineData(new[] { 50, 1 })]
    [InlineData(new[] { 1, int.MaxValue })]
    public async Task Runs_that_arent_on_the_slide_are_refused(int[] runs)
    {
        var ann = Someone();
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, runs)).StatusCode);
        Assert.Empty((await GetAsync(ann)).Runs);
    }

    [Fact]
    public async Task Bad_grids_ids_and_rules_are_refused()
    {
        var ann = Someone();
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], columns: 0)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], rows: ViewedAreaEndpoints.MaxSide + 1)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], slice: -1)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], slice: ViewedAreaEndpoints.MaxSlice + 1)).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], slide: " ")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], slide: new string('s', ViewedAreaEndpoints.MaxSlideIdLength + 1))).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], rule: "")).StatusCode);
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [0, 1], rule: new string('r', ViewedAreaEndpoints.MaxRuleLength + 1))).StatusCode);
    }

    [Fact]
    public async Task A_different_grid_is_refused_and_leaves_whats_there()
    {
        var ann = Someone();
        (await AddAsync(ann, [0, 1])).EnsureSuccessStatusCode();
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(ann, [5, 1], columns: 5, rows: 10)).StatusCode);
        Assert.Equal([0, 1], (await GetAsync(ann)).Runs);
    }

    [Fact]
    public async Task Guests_are_turned_away()
    {
        var guest = GuestTokens.With(_factory.CreateClient(), GuestTokens.Make(GuestTokens.Key(_factory), Guid.NewGuid()));
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync($"/viewedareas?slideId={Slide}&rule=x")).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await AddAsync(guest, [0, 1])).StatusCode);
    }

    private async Task<CollectionView> SessionAsync(HttpClient host, string slide, bool hostSeesViewed = true)
    {
        var start = await host.PostAsJsonAsync("/sessions", new EnsureRequest(slide, HostSeesViewed: hostSeesViewed), Json);
        start.EnsureSuccessStatusCode();
        return (await start.Content.ReadFromJsonAsync<CollectionView>(Json))!;
    }

    private static async Task<string> InviteAsync(HttpClient host, Guid session)
    {
        var made = await host.PostAsJsonAsync($"/collections/{session}/invites", new InviteRequest(CollectionRole.Editor, 1), Json);
        made.EnsureSuccessStatusCode();
        return (await made.Content.ReadFromJsonAsync<InviteView>(Json))!.Code;
    }

    private static async Task JoinAsync(HttpClient who, string code) => (await who.PostAsync($"/invites/{code}/accept", null)).EnsureSuccessStatusCode();

    private static string ViewedUrl(Guid session, string rule = Rule) => $"/collections/{session}/viewedareas?rule={Uri.EscapeDataString(rule)}";

    private static async Task<List<MemberViewedArea>> ViewedAsync(HttpClient host, Guid session, string rule = Rule) =>
        (await host.GetFromJsonAsync<List<MemberViewedArea>>(ViewedUrl(session, rule), Json))!;

    private static string New(string what) => $"{what}-{Guid.NewGuid():N}";

    [Fact]
    public async Task The_host_sees_what_members_viewed_before_joining_too()
    {
        var (hostId, annId, slide) = (New("host"), New("ann"), New("slide"));
        var (host, ann, stranger) = (As(hostId), As(annId), Someone());
        (await AddAsync(ann, [0, 3], slide)).EnsureSuccessStatusCode();
        (await AddAsync(stranger, [9, 1], slide)).EnsureSuccessStatusCode();
        var session = await SessionAsync(host, slide);
        Assert.True(session.HostSeesViewed);
        Assert.Empty(await ViewedAsync(host, session.CollectionId));

        await JoinAsync(ann, await InviteAsync(host, session.CollectionId));
        (await AddAsync(ann, [20, 2], slide)).EnsureSuccessStatusCode();
        // Another slide, and another rule, aren't this session's.
        (await AddAsync(ann, [30, 1], New("slide"))).EnsureSuccessStatusCode();
        (await AddAsync(ann, [40, 1], slide, "x20 for 1s")).EnsureSuccessStatusCode();
        (await AddAsync(host, [5, 1], slide)).EnsureSuccessStatusCode();

        var viewed = await ViewedAsync(host, session.CollectionId);
        Assert.Equal(new[] { annId, hostId }.Order(), viewed.Select(v => v.UserId).Order());
        var hers = viewed.Single(v => v.UserId == annId);
        Assert.Equal([0, 3, 20, 2], hers.Runs);
        Assert.Equal((10, 5), (hers.Columns, hers.Rows));
        Assert.Equal([40, 1], Assert.Single(await ViewedAsync(host, session.CollectionId, "x20 for 1s")).Runs);
    }

    [Fact]
    public async Task The_host_sees_each_slice_someone_viewed()
    {
        var (annId, slide) = (New("ann"), New("slide"));
        var (host, ann) = (As(New("host")), As(annId));
        var session = await SessionAsync(host, slide);
        await JoinAsync(ann, await InviteAsync(host, session.CollectionId));
        (await AddAsync(ann, [4, 1], slide, slice: 12)).EnsureSuccessStatusCode();
        (await AddAsync(ann, [0, 3], slide, slice: 2)).EnsureSuccessStatusCode();

        var viewed = await ViewedAsync(host, session.CollectionId);
        Assert.All(viewed, v => Assert.Equal(annId, v.UserId));
        Assert.Equal([2, 12], viewed.Select(v => v.Slice));
        Assert.Equal([0, 3], viewed[0].Runs);
        Assert.Equal([4, 1], viewed[1].Runs);
    }

    [Fact]
    public async Task Only_the_host_can_see_it()
    {
        var (host, ann, slide) = (As(New("host")), Someone(), New("slide"));
        var session = await SessionAsync(host, slide);
        await JoinAsync(ann, await InviteAsync(host, session.CollectionId));
        var guest = GuestTokens.With(_factory.CreateClient(), GuestTokens.Make(GuestTokens.Key(_factory), session.CollectionId));

        Assert.Equal(HttpStatusCode.Forbidden, (await ann.GetAsync(ViewedUrl(session.CollectionId))).StatusCode);
        Assert.Equal(HttpStatusCode.NotFound, (await Someone().GetAsync(ViewedUrl(session.CollectionId))).StatusCode);
        Assert.Equal(HttpStatusCode.Unauthorized, (await guest.GetAsync(ViewedUrl(session.CollectionId))).StatusCode);
    }

    [Fact]
    public async Task Off_unless_it_was_started_that_way()
    {
        var host = As(New("host"));
        var session = await SessionAsync(host, New("slide"), hostSeesViewed: false);
        Assert.False(session.HostSeesViewed);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.GetAsync(ViewedUrl(session.CollectionId))).StatusCode);

        // A personal collection never can, asked for or not.
        var ensured = await host.PostAsJsonAsync("/collections/ensure", new EnsureRequest(New("slide"), HostSeesViewed: true), Json);
        var own = (await ensured.Content.ReadFromJsonAsync<CollectionView>(Json))!;
        Assert.False(own.HostSeesViewed);
        Assert.Equal(HttpStatusCode.Forbidden, (await host.GetAsync(ViewedUrl(own.CollectionId))).StatusCode);
    }

    [Theory]
    [InlineData(true)]
    [InlineData(false)]
    public async Task The_invite_says_so_before_joining(bool on)
    {
        var host = As(New("host"));
        var session = await SessionAsync(host, New("slide"), on);
        var code = await InviteAsync(host, session.CollectionId);
        var preview = await Someone().GetFromJsonAsync<InvitePreview>($"/invites/{code}", Json);
        Assert.Equal(on, preview!.HostSeesViewed);
    }

    [Fact]
    public async Task Still_there_once_ended_but_not_for_anyone_whos_left()
    {
        var (annId, benId, slide) = (New("ann"), New("ben"), New("slide"));
        var (host, ann, ben) = (As(New("host")), As(annId), As(benId));
        var session = await SessionAsync(host, slide);
        var code = await InviteAsync(host, session.CollectionId);
        foreach (var who in new[] { ann, ben })
        {
            await JoinAsync(who, code);
            (await AddAsync(who, [1, 1], slide)).EnsureSuccessStatusCode();
        }
        (await ben.DeleteAsync($"/collections/{session.CollectionId}/members/{benId}")).EnsureSuccessStatusCode();
        (await host.PostAsync($"/collections/{session.CollectionId}/end", null)).EnsureSuccessStatusCode();

        Assert.Equal(annId, Assert.Single(await ViewedAsync(host, session.CollectionId)).UserId);
    }

    // In-memory SQLite is one connection, which can't take requests at once.
    [PostgresFact]
    public async Task Saves_at_the_same_moment_all_land()
    {
        var me = $"ann-{Guid.NewGuid():N}";
        var results = await Task.WhenAll(Enumerable.Range(0, 6).Select(i => AddAsync(As(me), [i * 8, 2])));
        Assert.All(results, r => Assert.Equal(HttpStatusCode.NoContent, r.StatusCode));
        Assert.Equal([0, 2, 8, 2, 16, 2, 24, 2, 32, 2, 40, 2], (await GetAsync(As(me))).Runs);
    }

    // Each cell's only looked at once, so a request can't keep the store busy by
    // saying the same ones over and over.
    [Theory]
    [InlineData(new[] { 0, 5, 4, 2 })]
    [InlineData(new[] { 0, 5, 0, 5 })]
    [InlineData(new[] { 10, 2, 0, 2 })]
    public async Task RunsThatOverlapOrGoBack_AreABadRequest(int[] runs) =>
        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(Someone(), runs)).StatusCode);

    [Fact]
    public async Task OnePersonCantFillTheTable()
    {
        var me = $"ann-{Guid.NewGuid():N}";
        (await AddAsync(As(me), [0, 1])).EnsureSuccessStatusCode();
        using (var scope = _factory.Services.CreateScope())
        {
            var db = scope.ServiceProvider.GetRequiredService<AnnotationDbContext>();
            db.ViewedAreas.AddRange(Enumerable.Range(1, ViewedAreaEndpoints.MaxRowsEach - 1).Select(i => new ViewedArea { UserId = me, SlideId = $"s{i}", Rule = Rule, Columns = 10, Rows = 5, Cells = new byte[7] }));
            await db.SaveChangesAsync();
        }

        Assert.Equal(HttpStatusCode.BadRequest, (await AddAsync(As(me), [0, 1], slide: "one more")).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await AddAsync(As(me), [3, 1])).StatusCode);
        Assert.Equal(HttpStatusCode.NoContent, (await AddAsync(Someone(), [0, 1])).StatusCode);
    }
}
