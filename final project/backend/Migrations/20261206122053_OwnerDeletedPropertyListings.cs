using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace CampusMate.Migrations
{
    /// <inheritdoc />
    public partial class OwnerDeletedPropertyListings : Migration
    {
        /// <inheritdoc />
        protected override void Up(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_Properties_ReviewStatus",
                table: "Properties");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Properties_ReviewStatus",
                table: "Properties",
                sql: "[ReviewStatus] IN ('approved','pending','changes-requested','suspended','owner-deleted')");
        }

        /// <inheritdoc />
        protected override void Down(MigrationBuilder migrationBuilder)
        {
            migrationBuilder.DropCheckConstraint(
                name: "CK_Properties_ReviewStatus",
                table: "Properties");

            migrationBuilder.AddCheckConstraint(
                name: "CK_Properties_ReviewStatus",
                table: "Properties",
                sql: "[ReviewStatus] IN ('approved','pending','changes-requested','suspended')");
        }
    }
}
