using CampusMate.Data.Configurations;
using CampusMate.Models;
using Microsoft.EntityFrameworkCore;
namespace CampusMate.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    protected override void ConfigureConventions(ModelConfigurationBuilder configurationBuilder)
    {
        configurationBuilder.Conventions.Remove(typeof(Microsoft.EntityFrameworkCore.Metadata.Conventions.ForeignKeyIndexConvention));
    }
    public DbSet<UserAccount> Users => Set<UserAccount>();
    public DbSet<FaceCredential> FaceCredentials => Set<FaceCredential>();
    public DbSet<HousingPreference> Preferences => Set<HousingPreference>();
    public DbSet<RoommateProfile> RoommateProfiles => Set<RoommateProfile>();
    public DbSet<MediaFile> Media => Set<MediaFile>();
    public DbSet<PropertyListing> Properties => Set<PropertyListing>();
    public DbSet<PropertyMedia> PropertyMedia => Set<PropertyMedia>();
    public DbSet<Favorite> Favorites => Set<Favorite>();
    public DbSet<RoommateFavorite> RoommateFavorites => Set<RoommateFavorite>();
    public DbSet<Review> Reviews => Set<Review>();
    public DbSet<RentalRequest> RentalRequests => Set<RentalRequest>();
    public DbSet<RentNegotiation> RentNegotiations => Set<RentNegotiation>();
    public DbSet<Inspection> Inspections => Set<Inspection>();
    public DbSet<Rental> Rentals => Set<Rental>();
    public DbSet<RentalAmendment> RentalAmendments => Set<RentalAmendment>();
    public DbSet<ConditionReport> ConditionReports => Set<ConditionReport>();
    public DbSet<PartialOffer> PartialOffers => Set<PartialOffer>();
    public DbSet<PartialRequest> PartialRequests => Set<PartialRequest>();
    public DbSet<ListingFee> ListingFees => Set<ListingFee>();
    public DbSet<FeeCampaign> FeeCampaigns => Set<FeeCampaign>();
    public DbSet<PaymentEvent> PaymentEvents => Set<PaymentEvent>();
    public DbSet<StripeCheckoutAttempt> StripeCheckoutAttempts => Set<StripeCheckoutAttempt>();
    public DbSet<Meeting> Meetings => Set<Meeting>();
    public DbSet<RoommateContact> RoommateContacts => Set<RoommateContact>();
    public DbSet<Report> Reports => Set<Report>();
    public DbSet<ModerationDecision> ModerationHistory => Set<ModerationDecision>();
    public DbSet<Notification> Notifications => Set<Notification>();
    public DbSet<ActivityEntry> Activity => Set<ActivityEntry>();
    protected override void OnModelCreating(ModelBuilder model)
    {
        model.Entity<StripeCheckoutAttempt>(e =>
        {
            e.ToTable("StripeCheckoutAttempts");
            e.HasKey(x => x.Id);
            e.Property(x => x.Id).HasMaxLength(64);
            e.Property(x => x.FeeId).HasMaxLength(64);
            e.Property(x => x.UserId).HasMaxLength(64);
            e.Property(x => x.State).HasMaxLength(20);
            e.Property(x => x.SessionId).HasMaxLength(200);
            e.Property(x => x.CheckoutUrl).HasMaxLength(2048);
            e.Property(x => x.ReturnOrigin).HasMaxLength(500);
            e.Property(x => x.ChargeCurrency).HasMaxLength(3);
            e.Property(x => x.JodAmount).HasPrecision(12, 3);
            e.Property(x => x.ConversionRate).HasPrecision(18, 8);
            e.HasIndex(x => x.SessionId).IsUnique().HasFilter("[SessionId] IS NOT NULL");
            e.HasIndex(x => new { x.FeeId, x.CreatedAt });
            e.HasOne<ListingFee>().WithMany().HasForeignKey(x => x.FeeId).OnDelete(DeleteBehavior.NoAction);
            e.HasOne<UserAccount>().WithMany().HasForeignKey(x => x.UserId).OnDelete(DeleteBehavior.NoAction);
        });
        model.Entity<FaceCredential>(e =>
        {
            e.ToTable("FaceCredentials");
            e.HasKey(x => x.UserId);
            e.Property(x => x.UserId).HasMaxLength(64);
            e.Property(x => x.ProtectedTemplate).IsRequired();
            e.HasOne<UserAccount>().WithOne().HasForeignKey<FaceCredential>(x => x.UserId).OnDelete(DeleteBehavior.Cascade);
        });
        model.ConfigureEntities();
        model.ConfigureSchema();
        model.ConfigureWorkflows();
        // SQL defaults belong to the schema; explicit false values must still be saved.
        foreach (var property in model.Model.GetEntityTypes().SelectMany(entity => entity.GetProperties()))
            if (property.ClrType == typeof(bool) && property.GetDefaultValueSql() is not null)
                property.ValueGenerated = Microsoft.EntityFrameworkCore.Metadata.ValueGenerated.Never;
    }
}
