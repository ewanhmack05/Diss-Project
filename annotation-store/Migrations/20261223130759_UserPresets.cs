using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AnnotationStore.Migrations
{
    /// <inheritdoc />
    public partial class UserPresets : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "UserPresets",
                columns: table => new
                {
                    ImageAdjustmentId = table.Column<Guid>(type: "uuid", nullable: false),
                    UserId = table.Column<string>(type: "text", nullable: false),
                    AdjustmentName = table.Column<string>(type: "text", nullable: false),
                    Adjustments = table.Column<string>(type: "text", nullable: false),
                    Created = table.Column<DateTimeOffset>(type: "timestamp with time zone", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_UserPresets", x => x.ImageAdjustmentId);
                });

            migrationBuilder.CreateIndex(
                name: "IX_UserPresets_UserId",
                table: "UserPresets",
                column: "UserId");

            // People's own were kept in their collection for whichever slide they
            // saved them on. From deleted collections too, so none are lost.
            migrationBuilder.Sql("""
                INSERT INTO "UserPresets" ("ImageAdjustmentId", "UserId", "AdjustmentName", "Adjustments", "Created")
                SELECT a."ImageAdjustmentId", c."UserId", a."AdjustmentName", a."Adjustments", a."Created"
                FROM "ImageAdjustments" a JOIN "Collections" c ON c."CollectionId" = a."CollectionId"
                WHERE c."Kind" = 'Personal';
                DELETE FROM "ImageAdjustments" a USING "Collections" c
                WHERE c."CollectionId" = a."CollectionId" AND c."Kind" = 'Personal';
                """);
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            // Which slide each was saved on isn't kept, so they all go in the
            // person's first collection that isn't deleted.
            migrationBuilder.Sql("""
                INSERT INTO "ImageAdjustments" ("ImageAdjustmentId", "CollectionId", "SlideId", "AdjustmentName", "Adjustments", "Created", "UserId")
                SELECT p."ImageAdjustmentId", c."CollectionId", c."SlideId", p."AdjustmentName", p."Adjustments", p."Created", p."UserId"
                FROM "UserPresets" p JOIN (
                    SELECT DISTINCT ON ("UserId") "UserId", "CollectionId", "SlideId" FROM "Collections"
                    WHERE "Kind" = 'Personal' ORDER BY "UserId", "Deleted" NULLS FIRST, "Created"
                ) c ON c."UserId" = p."UserId";
                """);

            migrationBuilder.DropTable(
                name: "UserPresets");
        }
    }
}
