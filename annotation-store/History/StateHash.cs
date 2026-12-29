using System.Security.Cryptography;
using System.Text;
using System.Text.Json;

namespace AnnotationStore.History;

// What was there when someone looked at going back, short enough to send with
// the request, so it's turned down if any of it has changed since. The newest
// entry's id isn't enough: an open form's autosaves all go into one entry
// (HistoryLog.FoldRepeatsAsync), and it isn't always the newest one.
public static class StateHash
{
    // One row's changeable columns, or null if it's deleted.
    public static string Of(Dictionary<string, object?>? row) =>
        row is null ? "gone" : Hash(JsonSerializer.Serialize(row.OrderBy(c => c.Key, StringComparer.Ordinal)));

    // A whole collection's. In order, as the database can give the same rows in
    // another one the next time it's asked.
    public static string Of(Dictionary<(string Entity, Guid Id), Dictionary<string, JsonElement>> state)
    {
        using var hash = IncrementalHash.CreateHash(HashAlgorithmName.SHA256);
        foreach (var ((entity, id), row) in state.OrderBy(r => r.Key.Entity, StringComparer.Ordinal).ThenBy(r => r.Key.Id))
        {
            hash.AppendData(Encoding.UTF8.GetBytes($"{entity} {id} "));
            hash.AppendData(JsonSerializer.SerializeToUtf8Bytes(row.OrderBy(c => c.Key, StringComparer.Ordinal)));
        }
        return Convert.ToHexString(hash.GetHashAndReset());
    }

    private static string Hash(string text) => Convert.ToHexString(SHA256.HashData(Encoding.UTF8.GetBytes(text)));
}
