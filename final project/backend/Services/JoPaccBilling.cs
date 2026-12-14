using CampusMate.Infrastructure;
using CampusMate.Models;
using Microsoft.EntityFrameworkCore;

namespace CampusMate.Services;

public sealed partial class CampusService
{
    // A selection row snapshots the quote without making a Stripe or CliQ network request.
    async Task<object> PaymentCheckout(string feeId)
    {
        Need(!stripe.LiveMode, "Both payment methods must remain in test mode.", 503);
        var origin = stripe.ReturnOrigin();
        await using var tx = await BillingTransaction();
        var user = await Me("landlord", "tenant");
        await db.Entry(user).ReloadAsync();
        Need(AccountActive(user), "Your account is restricted.", 403);
        var fee = await FeeFor(feeId); await db.Entry(fee).ReloadAsync();
        Need(fee.Status != "paid", "This publishing fee is already paid.");
        await RequireFeeTarget(fee);
        var jo = await db.JoPaccAttempts.AsNoTracking().SingleOrDefaultAsync(a => a.FeeId == feeId && a.IsOpen);
        var quote = jo is null
            ? await db.StripeCheckoutAttempts.Where(a => a.FeeId == feeId && (a.State == "selection" || a.State == "creating" || a.State == "open"))
                .OrderByDescending(a => a.CreatedAt).FirstOrDefaultAsync()
            : await db.StripeCheckoutAttempts.SingleAsync(a => a.Id == jo.CheckoutAttemptId);
        if (quote is null)
        {
            await ApplyBestCampaign(fee, user, fee.PropertyId is not null ? "property" : "partial");
            var price = stripe.Price(fee.Amount);
            quote = new StripeCheckoutAttempt { FeeId = fee.Id, UserId = user.Id, State = "selection", ReturnOrigin = origin,
                JodAmount = fee.Amount, ChargeAmount = price.Amount, ChargeCurrency = price.Currency, ConversionRate = price.Rate, LiveMode = false };
            db.StripeCheckoutAttempts.Add(quote);
        }
        Need(quote.UserId == user.Id && !quote.LiveMode, "The earlier checkout needs reconciliation.", 409);
        await Save(); await tx.CommitAsync();
        return new { checkoutUrl = origin + "/billing/stripe/checkout/" + quote.Id };
    }
    public async Task<object> StartCliq(string checkoutId)
    {
        jopacc.RequireSandbox();
        Need(!stripe.LiveMode, "Both payment methods must remain in test mode.", 503);
        JoPaccAttempt attempt;
        bool created;
        List<StripeCheckoutAttempt> cards;
        await using (var tx = await BillingTransaction())
        {
            var quote = await db.StripeCheckoutAttempts.SingleOrDefaultAsync(a => a.Id == checkoutId);
            Need(quote is not null, "Checkout not found.", 404);
            var fee = await FeeFor(quote!.FeeId); await db.Entry(fee).ReloadAsync();
            var user = await Me("landlord", "tenant"); await db.Entry(user).ReloadAsync();
            Need(AccountActive(user), "Your account is restricted.", 403);
            Need(fee.Status != "paid", "This publishing fee is already paid.");
            Need(!quote.LiveMode && quote.UserId == user.Id, "This checkout cannot use CliQ Sandbox.", 403);
            await RequireFeeTarget(fee);
            cards = await db.StripeCheckoutAttempts.Where(a => a.FeeId == fee.Id && (a.State == "creating" || a.State == "open")).ToListAsync();
            Need(!cards.Any(a => a.SessionId is null), "Stripe is opening a payment. Wait briefly before choosing CliQ.", 409);
            var existing = await db.JoPaccAttempts.SingleOrDefaultAsync(a => a.FeeId == fee.Id && a.IsOpen);
            if (existing is not null)
            {
                Need(existing.UserId == user.Id, "This payment belongs to another account.", 403);
                attempt = existing;
                created = false;
            }
            else
            {
                attempt = new JoPaccAttempt { FeeId = fee.Id, UserId = user.Id, CheckoutAttemptId = quote.Id, JodAmount = quote.JodAmount };
                db.JoPaccAttempts.Add(attempt);
                created = true;
            }
            await Save(); await tx.CommitAsync();
        }
        if (attempt.MessageId is not null) return await CompleteCliqTest(attempt.Id);
        // This Sandbox does not deduplicate POSTs, even with the same idempotency key.
        // Only the request that inserted the reservation may initiate a transfer.
        Need(created, "This CliQ request is pending or uncertain. Contact support before another payment attempt.", 409);
        var token = accessor.HttpContext!.RequestAborted;
        // Reserve CliQ first, blocking concurrent Stripe starts; then expire the old payable sessions.
        foreach (var card in cards)
        {
            var session = await stripe.Get(card.SessionId!, token);
            ValidateStripeSession(card, session);
            if (session.Status == "open") session = await stripe.Expire(session.Id, token);
            await using var tx = await BillingTransaction();
            await db.Entry(card).ReloadAsync();
            await db.Entry(attempt).ReloadAsync();
            var fee = await db.ListingFees.SingleAsync(f => f.Id == attempt.FeeId);
            if (session.Status != "expired" || fee.Status == "paid")
            {
                attempt.State = "failed"; attempt.IsOpen = false;
                await Save(); await tx.CommitAsync();
                return new { stripePending = true, attemptId = checkoutId };
            }
            if (card.State != "paid") card.State = "expired";
            await Save(); await tx.CommitAsync();
        }
        try
        {
            var result = await jopacc.Start(attempt, token);
            await using (var tx = await BillingTransaction())
            {
                await db.Entry(attempt).ReloadAsync();
                Need(attempt.MessageId is null || attempt.MessageId == result.MessageId,
                    "CliQ returned conflicting references. Contact support.", 409);
                attempt.MessageId = result.MessageId; attempt.InstructionId = result.InstructionId;
                attempt.ProviderStatus = result.Status; attempt.State = "submitted"; attempt.CheckedAt = DateTimeOffset.UtcNow;
                await Save(); await tx.CommitAsync();
            }
            if (attempt.ProviderStatus == "Accepted" && attempt.InstructionId is not null)
                return await CompleteCliqTest(attempt.Id);
            return CliqDto(attempt);
        }
        catch (JoPaccFailure error)
        {
            await using var tx = await BillingTransaction();
            await db.Entry(attempt).ReloadAsync();
            // A concurrent successful retry always wins over an earlier network error.
            if (attempt.MessageId is null)
            {
                attempt.State = error.Rejected ? "failed" : "unknown";
                attempt.IsOpen = !error.Rejected;
            }
            await Save(); await tx.CommitAsync();
            throw new DomainException(502, error.Rejected
                ? "CliQ Sandbox rejected the request. No payment was recorded. You can choose Stripe or retry CliQ."
                : "CliQ did not confirm the result. Contact support; another request and switching methods are blocked to prevent duplicates.");
        }
    }
    public async Task<object> CliqStatus(string id)
    {
        jopacc.RequireSandbox();
        var attempt = await db.JoPaccAttempts.SingleOrDefaultAsync(a => a.Id == id);
        Need(attempt is not null, "CliQ attempt not found.", 404);
        await FeeFor(attempt!.FeeId);
        if (attempt.State == "paid") return CliqDto(attempt);
        if (attempt.MessageId is not null)
        {
            JoPaccResult result;
            try { result = await jopacc.Status(attempt.MessageId, accessor.HttpContext!.RequestAborted); }
            catch (JoPaccFailure) { throw new DomainException(502, "CliQ Sandbox status is unavailable. The request remains saved; no payment has been recorded."); }
            await using var tx = await BillingTransaction();
            await db.Entry(attempt).ReloadAsync();
            if (attempt.State != "paid") attempt.ProviderStatus = result.Status;
            attempt.CheckedAt = DateTimeOffset.UtcNow;
            await Save(); await tx.CommitAsync();
        }
        return CliqDto(attempt);
    }
    static object CliqDto(JoPaccAttempt attempt) => new
    {
        attemptId = attempt.Id, messageId = attempt.MessageId, instructionId = attempt.InstructionId,
        providerStatus = attempt.ProviderStatus, state = attempt.State, amount = attempt.JodAmount, currency = "JOD",
        confirmationId = attempt.ConfirmationId,
        testMode = true, simulated = true, settlementVerified = false,
        testPaymentConfirmed = attempt.State == "paid",
        canCompleteTest = attempt.State == "submitted" && attempt.ProviderStatus == "Accepted" && attempt.InstructionId is not null,
        message = attempt.State == "paid" ? "CliQ test payment successful. Your posting fee is recorded. No real money was transferred."
            : attempt.State is "confirming" or "confirm-unknown" ? "CliQ test confirmation is pending or uncertain. Contact support before another payment attempt."
            : "Your CliQ Sandbox request is saved. Complete the test confirmation to record the posting fee."
    };
    public async Task<object> CompleteCliqTest(string id)
    {
        jopacc.RequireTestCompletion();
        Need(!stripe.LiveMode, "Both payment methods must remain in test mode.", 503);
        JoPaccAttempt attempt;
        await using (var tx = await BillingTransaction())
        {
            attempt = (await db.JoPaccAttempts.SingleOrDefaultAsync(a => a.Id == id))!;
            Need(attempt is not null, "CliQ attempt not found.", 404);
            var fee = await FeeFor(attempt!.FeeId); await db.Entry(fee).ReloadAsync();
            var user = await Me("landlord", "tenant"); await db.Entry(user).ReloadAsync();
            Need(attempt.UserId == user.Id && AccountActive(user), "Your account cannot complete this payment.", 403);
            if (attempt.State == "paid")
            {
                Need(fee.Status == "paid" && fee.Provider == "cliq-sandbox" && fee.ProviderPaymentId == attempt.ConfirmationId,
                    "The payment record needs support review.", 409);
                return CliqDto(attempt);
            }
            Need(fee.Status != "paid", "This publishing fee already has a payment.", 409);
            Need(attempt.IsOpen && attempt.State == "submitted" && attempt.ProviderStatus == "Accepted"
                && !string.IsNullOrWhiteSpace(attempt.MessageId) && !string.IsNullOrWhiteSpace(attempt.InstructionId),
                "CliQ confirmation is unavailable or uncertain. Check the saved request before retrying.", 409);
            Need(!await db.StripeCheckoutAttempts.AnyAsync(a => a.FeeId == fee.Id && (a.State == "creating" || a.State == "open")),
                "A Stripe payment still needs reconciliation.", 409);
            // Reserve before calling a Sandbox that does not deduplicate confirmation requests.
            attempt.State = "confirming";
            await Save(); await tx.CommitAsync();
        }
        JoPaccConfirmation result;
        try { result = await jopacc.ConfirmTest(attempt, accessor.HttpContext!.RequestAborted); }
        catch (JoPaccFailure error)
        {
            await using var tx = await BillingTransaction();
            await db.Entry(attempt).ReloadAsync();
            if (attempt.State != "paid") attempt.State = error.Rejected ? "submitted" : "confirm-unknown";
            await Save(); await tx.CommitAsync();
            throw new DomainException(502, error.Rejected
                ? "CliQ Sandbox rejected test confirmation. No payment was recorded. You can retry confirmation."
                : "CliQ test confirmation is uncertain. Do not pay again; contact support to reconcile this attempt.");
        }
        await using (var tx = await BillingTransaction())
        {
            await db.Entry(attempt).ReloadAsync();
            var fee = await db.ListingFees.SingleAsync(f => f.Id == attempt.FeeId); await db.Entry(fee).ReloadAsync();
            Need(fee.Status != "paid" || fee.Provider == "cliq-sandbox" && fee.ProviderPaymentId == result.Id,
                "This fee has another payment. Contact support to reconcile it.", 409);
            if (attempt.State != "paid")
            {
                fee.Amount = attempt.JodAmount; fee.Status = "paid"; fee.PaidAt ??= DateTimeOffset.UtcNow;
                fee.Provider = "cliq-sandbox"; fee.ProviderPaymentId = result.Id; fee.Simulated = true;
                attempt.ConfirmationId = result.Id; attempt.ProviderStatus = result.Status;
                attempt.State = "paid"; attempt.IsOpen = false; attempt.CheckedAt = DateTimeOffset.UtcNow;
                await PublishAfterListingPayment(fee);
                db.PaymentEvents.Add(new PaymentEvent { Provider = "cliq-sandbox", EventId = result.Id, FeeId = fee.Id });
                db.Activity.Add(new ActivityEntry { ActorId = attempt.UserId, Text = "CliQ Sandbox publishing fee confirmed: " + fee.Id });
            }
            await Save(); await tx.CommitAsync();
        }
        return CliqDto(attempt);
    }
    public async Task<object> CheckoutMethods(string id)
    {
        var quote = await db.StripeCheckoutAttempts.AsNoTracking().SingleOrDefaultAsync(a => a.Id == id);
        Need(quote is not null, "Checkout not found.", 404);
        var fee = await FeeFor(quote!.FeeId);
        var jo = await db.JoPaccAttempts.AsNoTracking().Where(a => a.FeeId == fee.Id && (a.IsOpen || a.State == "paid"))
            .OrderByDescending(a => a.CreatedAt).FirstOrDefaultAsync();
        return new { feeStatus = fee.Status, cliq = jo is null ? null : CliqDto(jo) };
    }
}
