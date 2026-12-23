using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AnnotationStore.Migrations
{
    /// <inheritdoc />
    public partial class PresetsOnAnImage : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "SlideId",
                table: "UserPresets",
                type: "text",
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_UserPresets_SlideId",
                table: "UserPresets",
                column: "SlideId");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_UserPresets_SlideId",
                table: "UserPresets");

            migrationBuilder.DropColumn(
                name: "SlideId",
                table: "UserPresets");
        }
    }
}
