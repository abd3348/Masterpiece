using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CampusMate.Migrations
{
    /// <inheritdoc />
    public partial class StripePostingFeeCheckout : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.CreateTable(
                name: "StripeCheckoutAttempts",
                columns: table => new
                {
                    Id = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    FeeId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    UserId = table.Column<string>(type: "nvarchar(64)", maxLength: 64, nullable: false),
                    State = table.Column<string>(type: "nvarchar(20)", maxLength: 20, nullable: false),
                    SessionId = table.Column<string>(type: "nvarchar(200)", maxLength: 200, nullable: true),
                    CheckoutUrl = table.Column<string>(type: "nvarchar(2048)", maxLength: 2048, nullable: true),
                    ReturnOrigin = table.Column<string>(type: "nvarchar(500)", maxLength: 500, nullable: false),
                    JodAmount = table.Column<decimal>(type: "decimal(12,3)", precision: 12, scale: 3, nullable: false),
                    ChargeAmount = table.Column<long>(type: "bigint", nullable: false),
                    ChargeCurrency = table.Column<string>(type: "nvarchar(3)", maxLength: 3, nullable: false),
                    ConversionRate = table.Column<decimal>(type: "decimal(18,8)", precision: 18, scale: 8, nullable: false),
                    LiveMode = table.Column<bool>(type: "bit", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: false),
                    ExpiresAt = table.Column<DateTimeOffset>(type: "datetimeoffset", nullable: true)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_StripeCheckoutAttempts", x => x.Id);
                    table.ForeignKey(
                        name: "FK_StripeCheckoutAttempts_ListingFees_FeeId",
                        column: x => x.FeeId,
                        principalTable: "ListingFees",
                        principalColumn: "Id");
                    table.ForeignKey(
                        name: "FK_StripeCheckoutAttempts_Users_UserId",
                        column: x => x.UserId,
                        principalTable: "Users",
                        principalColumn: "Id");
                });

            migrationBuilder.CreateIndex(
                name: "IX_StripeCheckoutAttempts_FeeId_CreatedAt",
                table: "StripeCheckoutAttempts",
                columns: new[] { "FeeId", "CreatedAt" });

            migrationBuilder.CreateIndex(
                name: "IX_StripeCheckoutAttempts_SessionId",
                table: "StripeCheckoutAttempts",
                column: "SessionId",
                unique: true,
                filter: "[SessionId] IS NOT NULL");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropTable(
                name: "StripeCheckoutAttempts");
        }
    }
}
