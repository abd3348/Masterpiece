using System.Data;
using CampusMate.Infrastructure;
using CampusMate.Models;
using Microsoft.EntityFrameworkCore;
using Stripe.Checkout;

namespace CampusMate.Services;

public sealed partial class CampusService
{
    bool UseStripe => string.Equals(config["Payments:Provider"], "Stripe", StringComparison.OrdinalIgnoreCase);
    async Task<Microsoft.EntityFrameworkCore.Storage.IDbContextTransaction> BillingTransaction()
    {
        var transaction = await db.Database.BeginTransactionAsync(IsolationLevel.Serializable);
        try
        {
            await db.Database.ExecuteSqlRawAsync("DECLARE @r int; EXEC @r = sys.sp_getapplock @Resource=N'CampusMate:write', @LockMode='Exclusive', @LockOwner='Transaction', @LockTimeout=15000; IF @r < 0 THROW 51000, 'Could not acquire application lock', 1;");
            return transaction;
        }
        catch { await transaction.DisposeAsync(); throw; }
    }
    async Task RequireFeeTarget(ListingFee fee)
    {
        if (fee.PropertyId is int id)
        {
            var home = await Property(id);
            await db.Entry(home).ReloadAsync();
            Need(home.ReviewStatus != "owner-deleted" && home.Status is "awaiting-fee" or "pending",
                "This advertisement is not awaiting a publishing fee.");
        }
        else
        {
            var offer = await db.PartialOffers.SingleAsync(o => o.Id == fee.PartialOfferId);
            var rental = await db.Rentals.SingleAsync(r => r.Id == offer.RentalId);
            await db.Entry(offer).ReloadAsync();
            await db.Entry(rental).ReloadAsync();
            Need(offer.Status == "awaiting-fee" && rental.Status == "active" && rental.MoveInComplete,
                "This room offer is no longer awaiting a publishing fee.");
            Need(!await RoomOfferConflict(offer.Id, offer.RentalId, offer.RoomNumber, offer.StartDate, offer.EndDate),
                "This room already has an overlapping offer, including offers awaiting payment. Edit or delete the duplicate offer before paying.");
        }
    }
    async Task<object> StripeCheckout(string feeId, string? selectionId = null)
    {
        stripe.RequireConfigured();
        Need(!stripe.LiveMode, "Both payment methods must remain in test mode.", 503);
        stripe.PublishableKey();
        var origin = stripe.ReturnOrigin();
        var token = accessor.HttpContext!.RequestAborted;
        for (var retry = 0; retry < 2; retry++)
        {
            StripeCheckoutAttempt attempt;
            await using (var transaction = await BillingTransaction())
            {
                var user = await Me("landlord", "tenant");
                await db.Entry(user).ReloadAsync();
                Need(AccountActive(user), "Your account is restricted.", 403);
                var fee = await FeeFor(feeId);
                await db.Entry(fee).ReloadAsync();
                Need(fee.Status != "paid", "This publishing fee is already paid.");
                await RequireFeeTarget(fee);
                Need(!await db.JoPaccAttempts.AnyAsync(a => a.FeeId == feeId && a.IsOpen),
                    "A CliQ request is pending. Resolve it before starting a Stripe payment.", 409);
                var existing = await db.StripeCheckoutAttempts.Where(a => a.FeeId == feeId && (a.State == "creating" || a.State == "open" || a.Id == selectionId && a.State == "selection"))
                    .OrderByDescending(a => a.CreatedAt).FirstOrDefaultAsync();
                if (existing is not null)
                {
                    Need(existing.UserId == user.Id && existing.LiveMode == stripe.LiveMode,
                        "An earlier checkout needs reconciliation before creating another one.");
                    Need(existing.State == "selection" || existing.SessionId is not null || existing.CreatedAt > DateTimeOffset.UtcNow.AddHours(-23),
                        "An earlier payment attempt needs administrator reconciliation before retrying.");
                    attempt = existing;
                    if (attempt.State == "selection") attempt.State = "creating";
                }
                else
                {
                    await ApplyBestCampaign(fee, user, fee.PropertyId is not null ? "property" : "partial");
                    var price = stripe.Price(fee.Amount);
                    attempt = new StripeCheckoutAttempt
                    {
                        FeeId = fee.Id, UserId = user.Id, ReturnOrigin = origin, JodAmount = fee.Amount,
                        ChargeAmount = price.Amount, ChargeCurrency = price.Currency, ConversionRate = price.Rate, LiveMode = stripe.LiveMode
                    };
                    db.StripeCheckoutAttempts.Add(attempt);
                }
                await Save();
                await transaction.CommitAsync();
            }
            var session = attempt.SessionId is null ? await stripe.Create(attempt, token) : await stripe.Get(attempt.SessionId, token);
            // Close the old hosted checkout before issuing a replacement, preventing two payable sessions.
            if (session.Status == "open" && session.UiMode != "embedded_page")
            {
                ValidateStripeSession(attempt, session);
                session = await stripe.Expire(session.Id, token);
                Need(session.Status == "expired", "The previous checkout is still open. Try again.", 409);
            }
            await using (var transaction = await BillingTransaction())
            {
                await db.Entry(attempt).ReloadAsync();
                ValidateStripeSession(attempt, session);
                attempt.SessionId = session.Id;
                attempt.CheckoutUrl = session.Url;
                attempt.ExpiresAt = new DateTimeOffset(DateTime.SpecifyKind(session.ExpiresAt, DateTimeKind.Utc));
                if (attempt.State != "paid")
                    attempt.State = session.Status == "expired" ? "expired" : "open";
                await Save();
                await transaction.CommitAsync();
            }
            if (session.Status == "expired") continue;
            if (session.Status == "complete" || attempt.State == "paid")
                return new { checkoutUrl = origin + "/billing/stripe/return?attempt=" + attempt.Id + "&outcome=success" };
            Need(session.UiMode == "embedded_page" && !string.IsNullOrWhiteSpace(session.ClientSecret),
                "Stripe could not initialize embedded payment.", 502);
            return new { checkoutUrl = origin + "/billing/stripe/checkout/" + attempt.Id };
        }
        throw new DomainException(409, "Checkout expired. Please try again.");
    }
    static void ValidateStripeSession(StripeCheckoutAttempt attempt, Session session)
    {
        Need(session.Id?.StartsWith("cs_") == true && session.Mode == "payment"
            && session.ClientReferenceId == attempt.Id && session.Metadata?.GetValueOrDefault("attemptId") == attempt.Id
            && session.Metadata?.GetValueOrDefault("feeId") == attempt.FeeId && session.Metadata?.GetValueOrDefault("userId") == attempt.UserId
            && session.AmountTotal == attempt.ChargeAmount && session.Currency == attempt.ChargeCurrency
            && session.Livemode == attempt.LiveMode && (attempt.SessionId is null || attempt.SessionId == session.Id),
            "Stripe checkout does not match the recorded fee.", 400);
    }
    public async Task StripeWebhook(string body, string signature)
    {
        Need(UseStripe, "Stripe is not enabled.", 503);
        var notification = stripe.Verify(body, signature);
        if (notification.Type is not ("checkout.session.completed" or "checkout.session.async_payment_succeeded"
            or "checkout.session.async_payment_failed" or "checkout.session.expired")) return;
        Need(notification.Livemode == stripe.LiveMode, "Stripe event mode does not match this server.", 400);
        Need(notification.Data.Object is Session, "Invalid Stripe session.", 400);
        var session = (Session)notification.Data.Object;
        var attemptId = session.Metadata?.GetValueOrDefault("attemptId");
        await using var transaction = await BillingTransaction();
        if (await db.PaymentEvents.AnyAsync(e => e.Provider == "stripe" && e.EventId == notification.Id)) return;
        var attempt = await db.StripeCheckoutAttempts.SingleOrDefaultAsync(a => a.Id == attemptId);
        // Ignore sessions created by other applications on the same Stripe account.
        if (attempt is null) return;
        ValidateStripeSession(attempt, session);
        attempt.SessionId = session.Id;
        var fee = await db.ListingFees.SingleAsync(f => f.Id == attempt.FeeId);
        if (notification.Type is "checkout.session.completed" or "checkout.session.async_payment_succeeded")
        {
            if (session.PaymentStatus != "paid" && !(attempt.ChargeAmount == 0 && session.PaymentStatus == "no_payment_required"))
                return;
            if (attempt.State != "paid")
            {
                Need(fee.Status != "paid" || fee.Provider == "stripe" && fee.ProviderPaymentId == session.Id,
                    "This fee already has another payment; reconcile the additional charge.", 409);
                fee.Amount = attempt.JodAmount;
                fee.Status = "paid";
                fee.PaidAt ??= DateTimeOffset.UtcNow;
                fee.Provider = "stripe";
                fee.ProviderPaymentId = session.Id;
                fee.Simulated = !session.Livemode;
                attempt.State = "paid";
                await PublishAfterListingPayment(fee);
                db.Activity.Add(new ActivityEntry { ActorId = attempt.UserId, Text = "Stripe publishing fee confirmed: " + fee.Id });
            }
        }
        else if (attempt.State != "paid")
        {
            // A failed asynchronous payment keeps its session reserved until expiration.
            attempt.State = notification.Type == "checkout.session.expired" ? "expired" : "open";
        }
        db.PaymentEvents.Add(new PaymentEvent { Provider = "stripe", EventId = notification.Id, FeeId = fee.Id });
        await Save();
        await transaction.CommitAsync();
    }
    async Task PublishAfterListingPayment(ListingFee fee)
    {
        if (fee.PropertyId is int id)
        {
            var home = await Property(id);
            await db.Entry(home).ReloadAsync();
            UpdateListingVisibility(home, fee);
        }
        else
        {
            var offer = await db.PartialOffers.SingleAsync(o => o.Id == fee.PartialOfferId);
            var rental = await db.Rentals.SingleAsync(r => r.Id == offer.RentalId);
            await db.Entry(offer).ReloadAsync();
            await db.Entry(rental).ReloadAsync();
            var conflict = await RoomOfferConflict(offer.Id, offer.RentalId, offer.RoomNumber, offer.StartDate, offer.EndDate);
            if (offer.Status == "awaiting-fee" && rental.Status == "active" && rental.MoveInComplete && offer.EndDate > Today && !conflict)
                offer.Status = "published";
            // Record the payment even if the offer was deleted or its rental ended during Checkout.
            else Notify((await db.RentalRequests.SingleAsync(q => q.Id == rental.RequestId)).TenantId,
                "payment-review", "Your publishing payment was received, but the room offer could not be published. Contact support.",
                "tenant/sublets.html");
        }
    }
    public async Task<object> StripePaymentStatus(string id)
    {
        var attempt = await db.StripeCheckoutAttempts.AsNoTracking().SingleOrDefaultAsync(a => a.Id == id);
        Need(attempt is not null, "Payment attempt not found.", 404);
        var fee = await FeeFor(attempt!.FeeId);
        return new
        {
            status = attempt.State == "paid" && fee.Status == "paid" ? "paid" : attempt.State == "expired" ? "expired" : "pending",
            amount = attempt.ChargeAmount / 100m, currency = attempt.ChargeCurrency.ToUpperInvariant(), jodAmount = attempt.JodAmount,
            testMode = !attempt.LiveMode,
            route = fee.PropertyId is not null ? "landlord/dashboard.html" : "tenant/sublets.html"
        };
    }
    public async Task<object> StripeCheckoutSummary(string id)
    {
        var attempt = await db.StripeCheckoutAttempts.AsNoTracking().SingleOrDefaultAsync(a => a.Id == id);
        Need(attempt is not null, "Payment attempt not found.", 404);
        var fee = await FeeFor(attempt!.FeeId);
        return new
        {
            feeLabel = fee.PropertyId is not null ? "Property advertisement posting fee" : "Partial rental posting fee",
            originalAmount = fee.OriginalAmount, jodAmount = attempt.JodAmount,
            discount = fee.DiscountPercent, chargeAmount = attempt.ChargeAmount / 100m,
            chargeCurrency = attempt.ChargeCurrency.ToUpperInvariant(), rate = attempt.ConversionRate,
            testMode = !attempt.LiveMode,
            canPay = fee.Status == "unpaid" && attempt.State is "selection" or "open" or "expired" or "creating",
            attemptId = attempt.Id,
            returnUrl = "/#" + Uri.EscapeDataString(fee.PropertyId is not null ? "landlord/dashboard.html" : "tenant/sublets.html")
        };
    }
    public async Task<object> StripeEmbeddedSession(string id)
    {
        var original = await db.StripeCheckoutAttempts.AsNoTracking().SingleOrDefaultAsync(a => a.Id == id);
        Need(original is not null, "Payment attempt not found.", 404);
        var fee = await FeeFor(original!.FeeId);
        if (fee.Status == "paid")
            return new { completed = true, attemptId = original.Id };
        var next = System.Text.Json.JsonSerializer.SerializeToElement(await StripeCheckout(fee.Id, id));
        var nextUrl = next.GetProperty("checkoutUrl").GetString()!;
        var local = new Uri(nextUrl);
        if (local.AbsolutePath != "/billing/stripe/checkout/" + id)
            return new { checkoutUrl = local.PathAndQuery };
        var attempt = await db.StripeCheckoutAttempts.AsNoTracking().SingleAsync(a => a.Id == id);
        var session = await stripe.Get(attempt.SessionId!, accessor.HttpContext!.RequestAborted);
        ValidateStripeSession(attempt, session);
        Need(session.UiMode == "embedded_page" && session.Status == "open" && !string.IsNullOrWhiteSpace(session.ClientSecret),
            "This checkout is no longer available. Return to your advertisement.", 409);
        return new { clientSecret = session.ClientSecret, publishableKey = stripe.PublishableKey(), attemptId = id };
    }
}
