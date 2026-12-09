namespace CampusMate.Models;

public sealed class FeeCampaign
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string FeeType { get; set; } = "";
    public byte DiscountPercent { get; set; }
    public string Audience { get; set; } = "all";
    public DateTimeOffset StartsAt { get; set; }
    public DateTimeOffset EndsAt { get; set; }
    public DateTimeOffset? RegisteredFrom { get; set; }
    public DateTimeOffset? RegisteredTo { get; set; }
    public string CreatedBy { get; set; } = "";
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
}
