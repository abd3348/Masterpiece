namespace CampusMate.Models;

public sealed class StripeCheckoutAttempt
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string FeeId { get; set; } = "";
    public string UserId { get; set; } = "";
    public string State { get; set; } = "creating";
    public string? SessionId { get; set; }
    public string? CheckoutUrl { get; set; }
    public string ReturnOrigin { get; set; } = "";
    public decimal JodAmount { get; set; }
    public long ChargeAmount { get; set; }
    public string ChargeCurrency { get; set; } = "";
    public decimal ConversionRate { get; set; }
    public bool LiveMode { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? ExpiresAt { get; set; }
}
