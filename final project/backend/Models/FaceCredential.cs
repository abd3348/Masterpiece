namespace CampusMate.Models;

public sealed class FaceCredential
{
    public string UserId { get; set; } = "";
    public string ProtectedTemplate { get; set; } = "";
    public DateTimeOffset EnrolledAt { get; set; } = DateTimeOffset.UtcNow;
}
