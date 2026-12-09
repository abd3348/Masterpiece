using System.Text.Json.Nodes;
using CampusMate.Models;
using Microsoft.EntityFrameworkCore;

namespace CampusMate.Services;

public sealed partial class CampusService
{
    public async Task<object> StepBackRentalRequest(string id, JsonObject body)
    {
        var request = await Request(id, "tenant");
        Need(request.TenantId == CurrentId, "Only the lead tenant can move the request back.", 403);
        CheckTermsVersion(request, body);
        Need(body["status"]?.ToString() == request.Status, "The request stage changed. Refresh and try again.");

        var previous = request.Status switch
        {
            "confirmed" => "payment",
            "payment" => request.WorkflowVersion >= 2 ? "agreement" : "inspection",
            "agreement" => "inspection",
            "inspection" => request.WorkflowVersion >= 2 ? "submitted" : "approved",
            "approved" => "submitted",
            _ => null
        };
        Need(previous is not null, "This request cannot be moved back.");

        if (request.Status == "confirmed")
        {
            var rental = await db.Rentals.SingleOrDefaultAsync(r => r.RequestId == id);
            Need(rental is { Status: "upcoming", MoveInComplete: false }, "The rental is no longer awaiting key handover.");
            // Keep the row for amendment history while releasing the reservation.
            rental!.Status = "closed";
            rental.ClosedAt = DateTimeOffset.UtcNow;
            foreach (var amendment in await db.RentalAmendments.Where(a => a.RentalId == rental.Id && a.Status == "pending").ToListAsync())
                amendment.Status = "cancelled";
        }
        if (previous is "inspection" or "submitted" or "approved")
            db.Inspections.RemoveRange(await db.Inspections.Where(i => i.RequestId == id).ToListAsync());
        if (previous is "agreement" or "submitted" or "approved" || previous == "inspection" && request.WorkflowVersion >= 2)
        {
            request.TenantAccepted = request.RoommateAccepted = false;
            request.AgreementSnapshotJson = null;
        }
        if (previous == "submitted")
            request.LandlordAccepted = false;

        var oldStatus = request.Status;
        request.Status = previous!;
        request.TermsVersion++;
        await NotifyRentalProgressChange(request, "The lead tenant moved the rental request back one step.", true);
        Log($"Rental request {id} moved back from {oldStatus} to {previous}");
        await Save();
        return await RequestDto(request);
    }

    public async Task<object> CancelRentalRequest(string id, JsonObject body)
    {
        var request = await Request(id, "tenant");
        Need(request.TenantId == CurrentId, "Only the lead tenant can cancel the request.", 403);
        if (request.Status == "cancelled") return await RequestDto(request);
        CheckTermsVersion(request, body);
        Need(body["status"]?.ToString() == EffectiveRequestStatus(request), "The request stage changed. Refresh and try again.");
        Need(request.Status is "draft" or "waiting-roommate" or "submitted", "Go back to the first step before cancelling.");

        var sentToLandlord = request.Status == "submitted";
        if (request.RoommateUserId is string roommateId && request.InvitationStatus == "pending")
        {
            await ClearInvitationNotifications(request, roommateId);
            Notify(roommateId, "rental-update", "The lead tenant cancelled the rental request.", "tenant/requests.html");
            request.InvitationStatus = "cancelled";
        }
        foreach (var proposal in await db.RentNegotiations.Where(n => n.RequestId == id && n.Status == "pending").ToListAsync())
            proposal.Status = "declined";
        request.Status = "cancelled";
        request.TermsVersion++;
        await NotifyRentalProgressChange(request, "The lead tenant cancelled the rental request.", sentToLandlord);
        Log($"Rental request {id} cancelled");
        await Save();
        return await RequestDto(request);
    }

    async Task NotifyRentalProgressChange(RentalRequest request, string text, bool notifyLandlord)
    {
        NotifyTenants(request, text);
        if (!notifyLandlord) return;
        var home = await Property(request.PropertyId);
        Notify(home.OwnerId, "rental-update", text, "landlord/requests.html", home);
    }
}
