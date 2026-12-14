namespace CampusMate.Models;

public sealed class JoPaccAttempt
{
    public string Id { get; set; } = Guid.NewGuid().ToString("N");
    public string FeeId { get; set; } = "";
    public string UserId { get; set; } = "";
    public string CheckoutAttemptId { get; set; } = "";
    public decimal JodAmount { get; set; }
    public string State { get; set; } = "creating";
    public bool IsOpen { get; set; } = true;
    public string? MessageId { get; set; }
    public string? InstructionId { get; set; }
    public string? ConfirmationId { get; set; }
    public string? ProviderStatus { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset? CheckedAt { get; set; }
}
