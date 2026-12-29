using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AnnotationStore.Migrations
{
    /// <inheritdoc />
    public partial class ChangeSetLastAdded : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<DateTimeOffset>(
                name: "LastAdded",
                schema: "history",
                table: "ChangeSets",
                type: "timestamp with time zone",
                nullable: true);

            // Guests used to leave a row here, though they've no name to keep.
            migrationBuilder.Sql("""DELETE FROM "KnownNames" WHERE "UserId" LIKE 'guest-%'""");

            // Saves could go into an entry a snapshot had already counted, so any of
            // these might have half-typed text in it. They're only a shortcut: going
            // back works without them, and new ones are taken as they're due.
            migrationBuilder.Sql("""DELETE FROM history."Snapshots" """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropColumn(
                name: "LastAdded",
                schema: "history",
                table: "ChangeSets");
        }
    }
}
