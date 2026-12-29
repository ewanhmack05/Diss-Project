using System.Net.Http.Json;
using AnnotationStore.Annotations;
using AnnotationStore.History;
using AnnotationStore.CellCounts;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace AnnotationStore.Tests;

// Someone changing their name in Keycloak: the next request they make under
// it brings everything they've saved round to the new name. Each test has
// people of its own.
public class NameCatchUpTests : IClassFixture<CellCountApiFactory>
{
    private readonly CellCountApiFactory _factory;

    public NameCatchUpTests(CellCountApiFactory factory)
    {
        _factory = factory;
    }

    private HttpClient As(string userId, string name) => TestAuthHandler.As(_factory.CreateClient(), userId, name);

    private static string NewUser(string name) => $"{name}-{Guid.NewGuid():N}";

    private static Annotation NewAnnotation(Guid collectionId) => new()
    {
        CollectionId = collectionId,
        Label = "shape",
        Notes = "",
        Colour = "#ff0000",
        Shape = "polygon",
        LineStyle = "solid",
        LineThickness = 2,
        GeoJson = """{"type":"Feature","geometry":{"type":"Polygon","coordinates":[[[0,0]]]},"properties":{}}""",
    };

    private static CellCount NewCellCount(Guid collectionId) => new()
    {
        CollectionId = collectionId,
        Label = "count",
        Dots = "[]",
        WithAnnotation = false,
        Count = 0,
        DotSize = 6,
    };

    // A collection with an annotation and a count in it, all saved under name.
    private async Task<Guid> SaveThingsAsync(string userId, string name)
    {
        var client = As(userId, name);
        var collectionId = await TestJson.EnsureCollectionAsync(client, Guid.NewGuid().ToString());
        (await client.PostAsJsonAsync("/annotations", NewAnnotation(collectionId))).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync("/cellcounts", NewCellCount(collectionId))).EnsureSuccessStatusCode();
        (await client.PostAsJsonAsync($"/collections/{collectionId}/send", new SendVersionRequest(Guid.NewGuid(), NewUser("someone")))).EnsureSuccessStatusCode();
        return collectionId;
    }

    private async Task<T> WithDbAsync<T>(Func<AnnotationDbContext, Task<T>> read)
    {
        using var scope = _factory.Services.CreateScope();
        return await read(scope.ServiceProvider.GetRequiredService<AnnotationDbContext>());
    }

    private Task<List<string>> NamesOnAsync(string userId) => WithDbAsync(async db =>
    {
        var names = new List<string>();
        names.AddRange(await db.Annotations.Where(a => a.CreatedById == userId).Select(a => a.CreatedByName).ToListAsync());
        names.AddRange(await db.CellCounts.Where(c => c.CreatedById == userId).Select(c => c.CreatedByName).ToListAsync());
        names.AddRange(await db.CollectionMembers.Where(m => m.UserId == userId).Select(m => m.DisplayName).ToListAsync());
        names.AddRange(await db.ChangeSets.Where(c => c.UserId == userId).Select(c => c.UserName).ToListAsync());
        names.AddRange(await db.SentVersions.Where(v => v.FromUserId == userId).Select(v => v.FromName).ToListAsync());
        return names;
    });

    [Fact]
    public async Task The_next_request_under_a_new_name_renames_everything_they_saved()
    {
        var ann = NewUser("ann");
        await SaveThingsAsync(ann, "Ann Old");
        var before = await NamesOnAsync(ann);
        // An annotation, a count, a membership, and the change sets for them.
        Assert.True(before.Count >= 5);
        Assert.All(before, n => Assert.Equal("Ann Old", n));

        // Any request at all.
        await As(ann, "Ann New").GetAsync("/preferences/shortcut-wheel");

        var after = await NamesOnAsync(ann);
        Assert.Equal(before.Count, after.Count);
        Assert.All(after, n => Assert.Equal("Ann New", n));
        Assert.Equal("Ann New", await WithDbAsync(db => db.KnownNames.Where(k => k.UserId == ann).Select(k => k.Name).SingleAsync()));
    }

    [Fact]
    public async Task Nobody_else_is_touched()
    {
        var ann = NewUser("ann");
        var bob = NewUser("bob");
        await SaveThingsAsync(ann, "Ann Old");
        await SaveThingsAsync(bob, "Bob");

        await As(ann, "Ann New").GetAsync("/preferences/shortcut-wheel");

        Assert.All(await NamesOnAsync(bob), n => Assert.Equal("Bob", n));
    }

    [Fact]
    public async Task Renaming_isnt_a_change_in_the_history()
    {
        var ann = NewUser("ann");
        await SaveThingsAsync(ann, "Ann Old");
        var changeSets = await WithDbAsync(db => db.ChangeSets.CountAsync(c => c.UserId == ann));

        await As(ann, "Ann New").GetAsync("/preferences/shortcut-wheel");

        Assert.Equal(changeSets, await WithDbAsync(db => db.ChangeSets.CountAsync(c => c.UserId == ann)));
    }

    [Fact]
    public async Task Changing_back_renames_them_back()
    {
        var ann = NewUser("ann");
        await SaveThingsAsync(ann, "Ann Old");
        await As(ann, "Ann New").GetAsync("/preferences/shortcut-wheel");
        await As(ann, "Ann Old").GetAsync("/preferences/shortcut-wheel");

        Assert.All(await NamesOnAsync(ann), n => Assert.Equal("Ann Old", n));
    }

    [Fact]
    public async Task A_shape_put_back_from_history_gets_their_name_now()
    {
        var ann = NewUser("ann");
        var old = As(ann, "Ann Old");
        var collectionId = await TestJson.EnsureCollectionAsync(old, Guid.NewGuid().ToString());
        var shape = (await (await old.PostAsJsonAsync("/annotations", NewAnnotation(collectionId))).Content.ReadFromJsonAsync<Annotation>())!;
        var delete = await old.DeleteAsync($"/annotations/{shape.Id}");
        var deleteChangeSet = Guid.Parse(delete.Headers.GetValues(ChangeSetEndpoints.Header).Single());

        // Renamed after the delete, so the history has the row under the old name.
        var renamed = As(ann, "Ann New");
        (await renamed.PostAsync($"/changesets/{deleteChangeSet}/restore", null)).EnsureSuccessStatusCode();

        Assert.Equal("Ann New", await WithDbAsync(db => db.Annotations.Where(a => a.Id == shape.Id).Select(a => a.CreatedByName).SingleAsync()));
    }

    [Fact]
    public async Task A_shape_rolled_back_to_gets_their_name_now()
    {
        var ann = NewUser("ann");
        var old = As(ann, "Ann Old");
        var collectionId = await TestJson.EnsureCollectionAsync(old, Guid.NewGuid().ToString());
        var added = await old.PostAsJsonAsync("/annotations", NewAnnotation(collectionId));
        var shape = (await added.Content.ReadFromJsonAsync<Annotation>())!;
        var addChangeSet = Guid.Parse(added.Headers.GetValues(ChangeSetEndpoints.Header).Single());
        (await old.DeleteAsync($"/annotations/{shape.Id}")).EnsureSuccessStatusCode();

        (await As(ann, "Ann New").PostAsync($"/changesets/{addChangeSet}/rollback", null)).EnsureSuccessStatusCode();

        Assert.Equal("Ann New", await WithDbAsync(db => db.Annotations.Where(a => a.Id == shape.Id).Select(a => a.CreatedByName).SingleAsync()));
    }

    // Real Postgres - SQLite's one in-memory connection can't take writes at once.
    [PostgresFact]
    public async Task Two_first_requests_at_once_both_go_through()
    {
        var ann = NewUser("ann");
        await SaveThingsAsync(ann, "Ann Old");

        var responses = await Task.WhenAll(Enumerable.Range(0, 6).Select(_ => As(ann, "Ann New").GetAsync("/preferences/shortcut-wheel")));

        Assert.All(responses, r => Assert.True(r.IsSuccessStatusCode));
        Assert.All(await NamesOnAsync(ann), n => Assert.Equal("Ann New", n));
    }
}
