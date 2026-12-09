using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CampusMate.Migrations
{
    /// <inheritdoc />
    public partial class AddFeeCampaigns : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK__ListingFees__55F4C372",
                table: "ListingFees");

            migrationBuilder.AddColumn<string>(
                name: "CampaignId",
                table: "ListingFees",
                type: "nvarchar(64)",
                nullable: true);

            migrationBuilder.AddColumn<byte>(
                name: "DiscountPercent",
                table: "ListingFees",
                type: "tinyint",
                nullable: true);

            migrationBuilder.AddColumn<decimal>(
                name: "OriginalAmount",
                table: "ListingFees",
                type: "decimal(12,3)",
                nullable: false,
                defaultValue: 0m);

            migrationBuilder.Sql("UPDATE [ListingFees] SET [OriginalAmount] = CASE WHEN [PropertyId] IS NOT NULL THEN 20 ELSE 5 END");

            migrationBuilder.CreateTable(
                name: "FeeCampaigns",
                columns: table => new
                {
                    Id = table.Column<string>(type: "nvarchar(64)", nullable: false),
                    FeeType = table.Column<string>(type: "varchar(16)", nullable: false),
                    DiscountPercent = table.Column<byte>(type: "tinyint", nullable: false),
                    Audience = table.Column<string>(type: "varchar(12)", nullable: false),
                    StartsAt = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", nullable: false),
                    EndsAt = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", nullable: false),
                    RegisteredFrom = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", nullable: true),
                    RegisteredTo = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", nullable: true),
                    CreatedBy = table.Column<string>(type: "nvarchar(64)", nullable: false),
                    CreatedAt = table.Column<DateTimeOffset>(type: "datetimeoffset(0)", nullable: false)
                },
                constraints: table =>
                {
                    table.PrimaryKey("PK_FeeCampaigns", x => x.Id);
                    table.CheckConstraint("CK_FeeCampaign_Audience", "[Audience] IN ('all','new')");
                    table.CheckConstraint("CK_FeeCampaign_Dates", "[EndsAt]>[StartsAt]");
                    table.CheckConstraint("CK_FeeCampaign_Discount", "[DiscountPercent] BETWEEN 1 AND 100");
                    table.CheckConstraint("CK_FeeCampaign_Type", "[FeeType] IN ('property','partial')");
                    table.ForeignKey(
                        name: "FK_FeeCampaigns_Users_CreatedBy",
                        column: x => x.CreatedBy,
                        principalTable: "Users",
                        principalColumn: "Id");
                });

            migrationBuilder.AddCheckConstraint(
                name: "CK__ListingFees__55F4C372",
                table: "ListingFees",
                sql: "([PropertyId] IS NOT NULL AND [PartialOfferId] IS NULL AND [OriginalAmount]=(20) OR [PropertyId] IS NULL AND [PartialOfferId] IS NOT NULL AND [OriginalAmount]=(5)) AND [Amount]>=(0) AND [Amount]<=[OriginalAmount]");

            migrationBuilder.CreateIndex(
                name: "IX_FeeCampaigns_FeeType_StartsAt_EndsAt",
                table: "FeeCampaigns",
                columns: new[] { "FeeType", "StartsAt", "EndsAt" });

            migrationBuilder.AddForeignKey(
                name: "FK_ListingFees_FeeCampaigns_CampaignId",
                table: "ListingFees",
                column: "CampaignId",
                principalTable: "FeeCampaigns",
                principalColumn: "Id");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropForeignKey(
                name: "FK_ListingFees_FeeCampaigns_CampaignId",
                table: "ListingFees");

            migrationBuilder.DropTable(
                name: "FeeCampaigns");

            migrationBuilder.DropCheckConstraint(
                name: "CK__ListingFees__55F4C372",
                table: "ListingFees");

            migrationBuilder.DropColumn(
                name: "CampaignId",
                table: "ListingFees");

            migrationBuilder.DropColumn(
                name: "DiscountPercent",
                table: "ListingFees");

            migrationBuilder.DropColumn(
                name: "OriginalAmount",
                table: "ListingFees");

            migrationBuilder.AddCheckConstraint(
                name: "CK__ListingFees__55F4C372",
                table: "ListingFees",
                sql: "([PropertyId] IS NOT NULL AND [PartialOfferId] IS NULL AND [Amount]=(20) OR [PropertyId] IS NULL AND [PartialOfferId] IS NOT NULL AND [Amount]=(5))");
        }
    }
}
