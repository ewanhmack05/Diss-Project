using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AnnotationStore.Migrations
{
    /// <inheritdoc />
    public partial class SlideTags : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "SlideTags",
                columns: table => new
                {
                    Id = table.Column<Guid>(type: "uuid", nullable: false),
                    SlideId = table.Column<string>(type: "text", nullable: false),
                    Tag = table.Column<string>(type: "text", nullable: false),
                    AddedById = table.Column<string>(type: "text", nullable: false),
                    AddedByName = table.Column<string>(type: "text", nullable: false),
                    Added = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_SlideTags", x => x.Id);
                });

            migrationBuilder.InsertData(
                table: "Collections",
                columns: new[] { "CollectionId", "CollectionName", "Created", "Deleted", "EditPolicy", "Ended", "Kind", "MaxEditors", "Shared", "SlideId", "UserId" },
                values: new object[] { new Guid("00000000-0000-0000-0000-000000000001"), "Slide tags", new DateTimeOffset(new DateTime(2026, 12, 13, 0, 0, 0, 0, DateTimeKind.Unspecified), new TimeSpan(0, 0, 0, 0, 0)), null, "LastWriteWins", null, "Library", 6, false, "", "" });

            migrationBuilder.CreateIndex(
                name: "IX_SlideTags_SlideId_Tag",
                table: "SlideTags",
                columns: new[] { "SlideId", "Tag" },
                unique: true);

            migrationBuilder.CreateIndex(
                name: "IX_SlideTags_Tag",
                table: "SlideTags",
                column: "Tag");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "SlideTags");

            migrationBuilder.DeleteData(
                table: "Collections",
                keyColumn: "CollectionId",
                keyValue: new Guid("00000000-0000-0000-0000-000000000001"));
        }
    }
}
