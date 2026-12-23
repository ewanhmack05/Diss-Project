using AnnotationStore.Annotations;
using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Infrastructure;
using Microsoft.EntityFrameworkCore.Migrations;
using Npgsql;

namespace AnnotationStore.Tests;

// UserPresets moves everyone's own presets out of their collections. On a
// database of its own, up and back down.
public class UserPresetsMigrationTests : IAsyncLifetime
{
    private readonly string _database = $"annotationstore_migration_{Guid.NewGuid():N}";
    private AnnotationDbContext? _db;

    public Task InitializeAsync()
    {
        if (CellCountApiFactory.Postgres is null) return Task.CompletedTask;
        var connection = new NpgsqlConnectionStringBuilder(CellCountApiFactory.Postgres) { Database = _database, MaxPoolSize = 2 }.ConnectionString;
        _db = new AnnotationDbContext(new DbContextOptionsBuilder<AnnotationDbContext>().UseNpgsql(connection).Options);
        return Task.CompletedTask;
    }

    public async Task DisposeAsync()
    {
        if (_db is null) return;
        await _db.Database.EnsureDeletedAsync();
        await _db.DisposeAsync();
    }

    private Task MigrateToAsync(string migration) => _db!.GetService<IMigrator>().MigrateAsync(migration);

    private async Task<List<string>> RowsAsync(string sql) => await _db!.Database.SqlQueryRaw<string>(sql).ToListAsync();

    [PostgresFact]
    public async Task PersonalPresets_BecomeTheirOwners_AndASessionsStay_ThenGoBack()
    {
        var (first, second, deleted, session) = (Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid(), Guid.NewGuid());
        await MigrateToAsync("20261223112551_SessionHostSeesViewed");
        await _db!.Database.ExecuteSqlRawAsync($"""
            INSERT INTO "Collections" ("CollectionId", "CollectionName", "Created", "Kind", "MaxEditors", "EditPolicy", "Shared", "HostSeesViewed", "SlideId", "UserId", "Deleted")
            VALUES ('{first}', 'c', '2026-01-01Z', 'Personal', 6, 'LastWriteWins', false, false, '000', 'alice', NULL),
                   ('{second}', 'c', '2026-01-02Z', 'Personal', 6, 'LastWriteWins', false, false, '003', 'alice', NULL),
                   ('{deleted}', 'c', '2025-01-01Z', 'Personal', 6, 'LastWriteWins', false, false, '004', 'alice', now()),
                   ('{session}', 's', '2026-01-03Z', 'Session', 6, 'LastWriteWins', false, false, '000', 'bob', NULL);
            INSERT INTO "ImageAdjustments" ("ImageAdjustmentId", "AdjustmentName", "Adjustments", "CollectionId", "Created", "SlideId", "UserId")
            VALUES (gen_random_uuid(), 'one', 'x', '{first}', now(), '000', 'alice'),
                   (gen_random_uuid(), 'two', 'x', '{second}', now(), '003', 'alice'),
                   (gen_random_uuid(), 'three', 'x', '{deleted}', now(), '004', 'alice'),
                   (gen_random_uuid(), 'shared', 'x', '{session}', now(), '000', 'bob');
            """);
        var before = await RowsAsync("""SELECT "ImageAdjustmentId" || "Adjustments" || "Created" AS "Value" FROM "ImageAdjustments" WHERE "UserId" = 'alice' ORDER BY 1""");

        await MigrateToAsync("20261223130759_UserPresets");

        Assert.Equal(["alice one", "alice three", "alice two"],
            await RowsAsync("""SELECT "UserId" || ' ' || "AdjustmentName" AS "Value" FROM "UserPresets" ORDER BY 1"""));
        Assert.Equal(before, await RowsAsync("""SELECT "ImageAdjustmentId" || "Adjustments" || "Created" AS "Value" FROM "UserPresets" ORDER BY 1"""));
        Assert.Equal(["shared"], await RowsAsync("""SELECT "AdjustmentName" AS "Value" FROM "ImageAdjustments" """));

        await MigrateToAsync("20261223112551_SessionHostSeesViewed");

        Assert.Equal([$"one {first} 000", $"shared {session} 000", $"three {first} 000", $"two {first} 000"],
            await RowsAsync("""SELECT "AdjustmentName" || ' ' || "CollectionId" || ' ' || "SlideId" AS "Value" FROM "ImageAdjustments" ORDER BY 1"""));
    }
}
