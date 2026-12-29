using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace AnnotationStore.Migrations
{
    /// <inheritdoc />
    public partial class ViewedAreaSlice : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_ViewedAreas",
                table: "ViewedAreas");

            migrationBuilder.AddColumn<int>(
                name: "Slice",
                table: "ViewedAreas",
                type: "integer",
                nullable: false,
                defaultValue: 0);

            migrationBuilder.AddPrimaryKey(
                name: "PK_ViewedAreas",
                table: "ViewedAreas",
                columns: new[] { "UserId", "SlideId", "Rule", "Slice" });
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropPrimaryKey(
                name: "PK_ViewedAreas",
                table: "ViewedAreas");

            migrationBuilder.DropColumn(
                name: "Slice",
                table: "ViewedAreas");

            migrationBuilder.AddPrimaryKey(
                name: "PK_ViewedAreas",
                table: "ViewedAreas",
                columns: new[] { "UserId", "SlideId", "Rule" });
        }
    }
}
