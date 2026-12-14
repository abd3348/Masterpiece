using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CampusMate.Migrations
{
    /// <inheritdoc />
    public partial class CliqSandboxConfirmation : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.AddColumn<string>(
                name: "ConfirmationId",
                table: "JoPaccAttempts",
                type: "nvarchar(200)",
                maxLength: 200,
                nullable: true);

            migrationBuilder.CreateIndex(
                name: "IX_JoPaccAttempts_ConfirmationId",
                table: "JoPaccAttempts",
                column: "ConfirmationId",
                unique: true,
                filter: "[ConfirmationId] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropIndex(
                name: "IX_JoPaccAttempts_ConfirmationId",
                table: "JoPaccAttempts");

            migrationBuilder.DropColumn(
                name: "ConfirmationId",
                table: "JoPaccAttempts");
        }
    }
}
