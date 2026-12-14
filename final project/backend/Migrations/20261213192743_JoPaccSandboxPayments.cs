using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CampusMate.Migrations
{
    /// <inheritdoc />
    public partial class JoPaccSandboxPayments : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "JoPaccAttempts",
                columns: table => new
                {
                    Id = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    FeeId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    UserId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    CheckoutAttemptId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    JodAmount = table.Column<decimal>(type: "decimal(12,3)", precision: 12, scale: 3, nullable: false),
                    State = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    IsOpen = table.Column<bool>(type: "bit", nullable: false),
                    MessageId = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    InstructionId = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    ProviderStatus = table.Column<string>(type: "nvarchar(100)", maxLength: 100, nullable: true),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    CheckedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_JoPaccAttempts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_JoPaccAttempts_ListingFees_FeeId",
                        column: x => x.FeeId,
                        principalTable: "ListingFees",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_JoPaccAttempts_StripeCheckoutAttempts_CheckoutAttemptId",
                        column: x => x.CheckoutAttemptId,
                        principalTable: "StripeCheckoutAttempts",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_JoPaccAttempts_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_JoPaccAttempts_FeeId",
                table: "JoPaccAttempts",
                column: "FeeId",
                unique: true,
                filter: "[IsOpen] = 1");

            migrationBuilder.CreateIndex(
                name: "IX_JoPaccAttempts_MessageId",
                table: "JoPaccAttempts",
                column: "MessageId",
                unique: true,
                filter: "[MessageId] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "JoPaccAttempts");
        }
    }
}
