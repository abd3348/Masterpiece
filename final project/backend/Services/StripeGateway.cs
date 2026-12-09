using CampusMate.Infrastructure;
using CampusMate.Models;
using Stripe;
using Stripe.Checkout;

namespace CampusMate.Services;

public sealed class StripeGateway(HttpClient http, IConfiguration config, IWebHostEnvironment environment, ILogger<StripeGateway> logger)
{
    public bool LiveMode => string.Equals(config["Stripe:Mode"], "Live", StringComparison.OrdinalIgnoreCase);
    public string PublishableKey()
    {
        var key = config["Stripe:PublishableKey"] ?? "";
        if (!key.StartsWith(LiveMode ? "pk_live_" : "pk_test_", StringComparison.Ordinal))
            throw new DomainException(503, "Configure the Stripe publishable key for embedded payment.");
        return key;
    }
    public void RequireConfigured()
    {
        var key = config["Stripe:SecretKey"] ?? "";
        if (!key.StartsWith(LiveMode ? "sk_live_" : "sk_test_", StringComparison.Ordinal)
            || config["Stripe:WebhookSecret"]?.StartsWith("whsec_", StringComparison.Ordinal) != true)
            throw new DomainException(503, "Stripe is not configured. Add the server secret key and webhook signing secret.");
        if (environment.IsDevelopment() && LiveMode)
            throw new DomainException(503, "Use Stripe test mode for local development.");
    }
    SessionService Sessions()
    {
        RequireConfigured();
        return new SessionService(new StripeClient(config["Stripe:SecretKey"],
            httpClient: new SystemNetHttpClient(http, maxNetworkRetries: 1)));
    }
    public string ReturnOrigin()
    {
        var origin = config["Campus:PublicOrigin"]?.TrimEnd('/');
        if (!Uri.TryCreate(origin, UriKind.Absolute, out var uri) || uri.Query.Length > 0 || uri.Fragment.Length > 0
            || uri.AbsolutePath != "/" || (!uri.IsLoopback && uri.Scheme != "https") || LiveMode && uri.Scheme != "https")
            throw new DomainException(503, "Configure Campus:PublicOrigin as the site's HTTPS origin (localhost HTTP is allowed for tests).");
        return origin!;
    }
    public (string Currency, decimal Rate, long Amount) Price(decimal jod)
    {
        var currency = config["Stripe:ChargeCurrency"]?.ToLowerInvariant();
        var rate = decimal.Round(config.GetValue<decimal>("Stripe:JodToChargeRate"), 8);
        // Explicit conversion only. Never relabel a JOD amount as another currency.
        if (currency is not ("usd" or "eur" or "gbp" or "aed") || rate <= 0 || rate > 1000)
            throw new DomainException(503, "Configure a supported Stripe charge currency and an explicit JOD conversion rate.");
        var amount = checked((long)decimal.Round(jod * rate * 100m, 0, MidpointRounding.AwayFromZero));
        var minimum = currency switch { "gbp" => 30, "aed" => 200, _ => 50 };
        if (jod > 0 && amount < minimum)
            throw new DomainException(400, "This discounted fee is below Stripe's minimum charge. Contact support.");
        return (currency, rate, amount);
    }
    public async Task<Session> Create(StripeCheckoutAttempt attempt, CancellationToken cancellationToken)
    {
        var data = new SessionCreateOptions
        {
            Mode = "payment",
            AllowedPaymentMethodTypes = ["card"],
            ClientReferenceId = attempt.Id,
            UiMode = "embedded_page",
            RedirectOnCompletion = "never",
            Metadata = new() { ["feeId"] = attempt.FeeId, ["attemptId"] = attempt.Id, ["userId"] = attempt.UserId },
            LineItems = [new SessionLineItemOptions
            {
                Quantity = 1,
                PriceData = new SessionLineItemPriceDataOptions
                {
                    Currency = attempt.ChargeCurrency, UnitAmount = attempt.ChargeAmount,
                    ProductData = new SessionLineItemPriceDataProductDataOptions
                    {
                        Name = "Campus Mate posting fee",
                        Description = $"Posting fee {attempt.JodAmount:0.###} JOD, converted at {attempt.ConversionRate:0.########} {attempt.ChargeCurrency.ToUpperInvariant()} per JOD. Paid posting fees are not automatically refunded when a listing is deleted."
                    }
                }
            }]
        };
        try
        {
            return await Sessions().CreateAsync(data, new RequestOptions { IdempotencyKey = "campus-fee-" + attempt.Id }, cancellationToken);
        }
        catch (StripeException error)
        {
            logger.LogWarning("Stripe checkout request failed ({Status})", error.HttpStatusCode);
            throw new DomainException(502, "Stripe could not open checkout. Retry to resume the same payment attempt.");
        }
    }
    public async Task<Session> Get(string id, CancellationToken cancellationToken)
    {
        try { return await Sessions().GetAsync(id, cancellationToken: cancellationToken); }
        catch (StripeException error)
        {
            logger.LogWarning("Stripe session lookup failed ({Status})", error.HttpStatusCode);
            throw new DomainException(502, "Stripe payment status is temporarily unavailable. Try again.");
        }
    }
    public async Task<Session> Expire(string id, CancellationToken cancellationToken)
    {
        try { return await Sessions().ExpireAsync(id, cancellationToken: cancellationToken); }
        catch (StripeException)
        {
            throw new DomainException(502, "The previous checkout could not be closed. Retry to check its payment status safely.");
        }
    }
    public Event Verify(string body, string signature)
    {
        RequireConfigured();
        try
        {
            return EventUtility.ConstructEvent(body, signature, config["Stripe:WebhookSecret"], throwOnApiVersionMismatch: true);
        }
        catch (StripeException) { throw new DomainException(400, "Invalid Stripe webhook signature or API version."); }
    }
}
