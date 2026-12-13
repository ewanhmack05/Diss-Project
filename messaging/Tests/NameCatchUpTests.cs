using System.Net;
using System.Net.Http.Json;
using Messaging.Conversations;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.DependencyInjection;

namespace Messaging.Tests;

// Someone changing their name in Keycloak: the next request they make under
// it changes the name on every message they've sent.
public class NameCatchUpTests(MessagingApiFactory factory) : IClassFixture<MessagingApiFactory>
{
    private static string NewUser(string name) => $"{name}-{Guid.NewGuid():N}";

    private HttpClient As(string userId, string name)
    {
        var client = factory.As(userId);
        client.DefaultRequestHeaders.Add("X-Test-Name", name);
        return client;
    }

    private static async Task SendAsync(HttpClient client, string to)
    {
        var response = await client.PostAsJsonAsync("/messages", new { id = Guid.NewGuid(), toUserId = to, body = "hello" }, TestClient.Json);
        Assert.Equal(HttpStatusCode.Created, response.StatusCode);
    }

    private async Task<List<string>> NamesOnAsync(string userId)
    {
        using var scope = factory.Services.CreateScope();
        var db = scope.ServiceProvider.GetRequiredService<MessagingDbContext>();
        return await db.Messages.Where(m => m.FromUserId == userId).Select(m => m.FromName).ToListAsync();
    }

    [Fact]
    public async Task The_next_request_under_a_new_name_renames_their_messages()
    {
        var ann = NewUser("ann");
        var bob = NewUser("bob");
        var old = As(ann, "Ann Old");
        await SendAsync(old, bob);
        await SendAsync(old, NewUser("carol"));
        await SendAsync(As(bob, "Bob"), ann);

        await As(ann, "Ann New").GetAsync("/conversations");

        Assert.Equal(["Ann New", "Ann New"], await NamesOnAsync(ann));
        Assert.Equal(["Bob"], await NamesOnAsync(bob));
    }

    [Fact]
    public async Task A_message_sent_after_is_under_the_new_name_too()
    {
        var ann = NewUser("ann");
        await SendAsync(As(ann, "Ann Old"), NewUser("bob"));
        await SendAsync(As(ann, "Ann New"), NewUser("carol"));

        Assert.Equal(["Ann New", "Ann New"], await NamesOnAsync(ann));
    }

    [Fact]
    public async Task Changing_back_renames_them_back()
    {
        var ann = NewUser("ann");
        await SendAsync(As(ann, "Ann Old"), NewUser("bob"));
        await As(ann, "Ann New").GetAsync("/conversations");
        await As(ann, "Ann Old").GetAsync("/conversations");

        Assert.Equal(["Ann Old"], await NamesOnAsync(ann));
    }
}
