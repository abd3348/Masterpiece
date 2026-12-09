using System.Net;
using System.Security.Claims;
using System.Security.Cryptography;
using System.Text;
using System.Text.Json.Nodes;
using CampusMate.Data;
using CampusMate.Infrastructure;
using CampusMate.Models;
using CampusMate.Services;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Identity;
using Microsoft.AspNetCore.WebUtilities;
using Microsoft.Data.SqlClient;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging.Abstractions;

var connection = Environment.GetEnvironmentVariable("CAMPUS_STRIPE_TEST_CONNECTION")
    ?? throw new Exception("Set CAMPUS_STRIPE_TEST_CONNECTION to a disposable SQL Server database.");
var connectionInfo = new SqlConnectionStringBuilder(connection);
if (!connectionInfo.InitialCatalog.StartsWith("CampusMateStripeTest_", StringComparison.Ordinal))
    throw new Exception("Use a new database whose name starts with CampusMateStripeTest_.");
var options = new DbContextOptionsBuilder<AppDbContext>().UseSqlServer(connection).Options;
await using var seed = new AppDbContext(options);
if (await seed.Database.CanConnectAsync()) throw new Exception("The test database already exists. Choose a new name.");
var created = false;
try
{
    await seed.Database.EnsureCreatedAsync();
    created = true;
    var owner = new UserAccount { Role = "landlord", Email = "stripe.owner@test.example", NormalizedEmail = "STRIPE.OWNER@TEST.EXAMPLE", FirstName = "Stripe", LastName = "Owner", Phone = "0791234567", City = "Amman", SecurityStamp = "test" };
    var stranger = new UserAccount { Role = "landlord", Email = "stripe.other@test.example", NormalizedEmail = "STRIPE.OTHER@TEST.EXAMPLE", FirstName = "Other", LastName = "Owner", Phone = "0791234567", City = "Amman", SecurityStamp = "other" };
    seed.Users.AddRange(owner, stranger);
    await seed.SaveChangesAsync();
    var home = new PropertyListing { OwnerId = owner.Id, Title = "Stripe test listing", City = "Amman", Area = "Test", Price = 200, Period = "Monthly", Type = "Apartment", Furnished = "Furnished", Beds = 2, Baths = 1, Size = 80, AvailableFrom = new DateOnly(2026, 1, 1), AvailableTo = new DateOnly(2030, 12, 31), Description = "Independent Stripe test home" };
    seed.Properties.Add(home);
    await seed.SaveChangesAsync();
    var fee = new ListingFee { PropertyId = home.Id, OriginalAmount = 20, Amount = 20 };
    seed.ListingFees.Add(fee);
    await seed.SaveChangesAsync();
    var environment = new TestEnvironment();
    var configuration = new ConfigurationBuilder().AddInMemoryCollection(new Dictionary<string, string?>
    {
        ["Payments:Provider"] = "Stripe", ["Stripe:Mode"] = "Test", ["Stripe:SecretKey"] = "sk_test_fixture",
        ["Stripe:PublishableKey"] = "pk_test_fixture",
        ["Stripe:WebhookSecret"] = "whsec_fixture", ["Stripe:ChargeCurrency"] = "usd",
        ["Stripe:JodToChargeRate"] = "1.41043724", ["Campus:PublicOrigin"] = "http://localhost:5080"
    }).Build();
    var network = new StripeNetwork();
    var gateway = new StripeGateway(new HttpClient(network), configuration, environment, NullLogger<StripeGateway>.Instance);
    async Task<T> Run<T>(string? actor, Func<CampusService, Task<T>> action)
    {
        await using var db = new AppDbContext(options);
        var context = new DefaultHttpContext();
        if (actor is not null)
            context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, actor)], "test"));
        var service = new CampusService(db, new PasswordHasher<UserAccount>(), new HttpContextAccessor { HttpContext = context },
            configuration, environment, new OllamaAiService(new HttpClient(), configuration, NullLogger<OllamaAiService>.Instance), gateway);
        return await action(service);
    }
    async Task Webhook(JsonObject session, string type, string eventId)
    {
        var body = new JsonObject { ["id"] = eventId, ["object"] = "event", ["api_version"] = Stripe.StripeConfiguration.ApiVersion,
            ["type"] = type, ["livemode"] = false, ["data"] = new JsonObject { ["object"] = session.DeepClone() } }.ToJsonString();
        var timestamp = DateTimeOffset.UtcNow.ToUnixTimeSeconds();
        var digest = Convert.ToHexString(HMACSHA256.HashData(Encoding.UTF8.GetBytes("whsec_fixture"), Encoding.UTF8.GetBytes(timestamp + "." + body))).ToLowerInvariant();
        await Run<object?>(null, async s => { await s.StripeWebhook(body, $"t={timestamp},v1={digest}"); return null; });
    }
    async Task Denied(Func<Task> action, int status)
    {
        try { await action(); throw new Exception("Expected rejection"); }
        catch (DomainException error) when (error.Status == status) { }
    }
    await Denied(async () => { await Run(stranger.Id, s => s.CheckoutProperty(home.Id)); }, 403);
    network.CreationFailures = 2;
    await Denied(async () => { await Run(owner.Id, s => s.CheckoutProperty(home.Id)); }, 502);
    await Run(owner.Id, s => s.CheckoutProperty(home.Id));
    await Run(owner.Id, s => s.CheckoutProperty(home.Id));
    Check(network.Created == 1, "Retry reuses one Stripe session");
    await using var read = new AppDbContext(options);
    var attempt = await read.StripeCheckoutAttempts.AsNoTracking().SingleAsync();
    Check(attempt.ChargeAmount == 2821 && attempt.JodAmount == 20, "Currency conversion snapshot");
    var summary = System.Text.Json.JsonSerializer.SerializeToElement(await Run(owner.Id, s => s.StripeCheckoutSummary(attempt.Id)));
    Check(summary.GetProperty("jodAmount").GetDecimal() == 20 && summary.GetProperty("chargeAmount").GetDecimal() == 28.21m
        && summary.GetProperty("chargeCurrency").GetString() == "USD" && summary.GetProperty("canPay").GetBoolean(),
        "Checkout review shows JOD price and USD charge before payment");
    await Denied(async () => { await Run(stranger.Id, s => s.StripeCheckoutSummary(attempt.Id)); }, 403);
    Check(System.Text.Json.JsonSerializer.Serialize(await Run(owner.Id, s => s.StripePaymentStatus(attempt.Id))).Contains("pending"),
        "Checkout creation does not mark a fee paid");
    await Denied(async () => { await Run(stranger.Id, s => s.StripePaymentStatus(attempt.Id)); }, 403);
    await Denied(async () => { await Run(stranger.Id, s => s.StripeEmbeddedSession(attempt.Id)); }, 403);
    var embedded = System.Text.Json.JsonSerializer.SerializeToElement(await Run(owner.Id, s => s.StripeEmbeddedSession(attempt.Id)));
    Check(embedded.GetProperty("clientSecret").GetString()!.StartsWith(attempt.SessionId!)
        && embedded.GetProperty("publishableKey").GetString() == "pk_test_fixture", "Only the owner receives the embedded session credentials");
    await Denied(async () => { await Run<object?>(null, async s => { await s.StripeWebhook("{}", "t=1,v1=bad"); return null; }); }, 400);
    var paid = network.Sessions[attempt.SessionId!];
    paid["status"] = "complete"; paid["payment_status"] = "paid"; paid["payment_intent"] = "pi_test_fixture";
    var tampered = (JsonObject)paid.DeepClone();
    tampered["amount_total"] = 1;
    await Denied(() => Webhook(tampered, "checkout.session.completed", "evt_wrong_amount"), 400);
    await Webhook(paid, "checkout.session.completed", "evt_paid");
    await Webhook(paid, "checkout.session.completed", "evt_paid");
    await Webhook(paid, "checkout.session.completed", "evt_duplicate_session");
    Check((await read.ListingFees.AsNoTracking().SingleAsync()).Status == "paid", "Payment recorded");
    Check((await read.Properties.AsNoTracking().SingleAsync()).Status == "published", "Approved property published");
    Check(await read.PaymentEvents.CountAsync() == 2, "Webhook retry is idempotent");
    await Webhook(paid, "checkout.session.expired", "evt_late_expiration");
    Check((await read.StripeCheckoutAttempts.AsNoTracking().SingleAsync()).State == "paid", "Late expiration cannot undo payment");
    await Denied(async () => { await Run(owner.Id, s => s.CheckoutProperty(home.Id)); }, 409);
    await Denied(async () => { await Run(owner.Id, s => s.ConfirmDevelopmentFee(fee.Id)); }, 404);
    var deleted = new PropertyListing { OwnerId = owner.Id, Title = "Deleted during checkout", City = "Amman", Area = "Test", Price = 200, Period = "Monthly", Type = "Apartment", Furnished = "Furnished", Beds = 2, Baths = 1, Size = 80, AvailableFrom = new DateOnly(2026, 1, 1), AvailableTo = new DateOnly(2030, 12, 31), Description = "Deleted advertisement test" };
    seed.Properties.Add(deleted);
    await seed.SaveChangesAsync();
    var deletedFee = new ListingFee { PropertyId = deleted.Id, OriginalAmount = 20, Amount = 20 };
    seed.ListingFees.Add(deletedFee);
    await seed.SaveChangesAsync();
    await Run(owner.Id, s => s.CheckoutProperty(deleted.Id));
    var deletedAttempt = await read.StripeCheckoutAttempts.AsNoTracking().SingleAsync(a => a.FeeId == deletedFee.Id);
    deleted.Status = "deleted"; deleted.ReviewStatus = "owner-deleted"; deleted.OwnerWantsPublished = false;
    await seed.SaveChangesAsync();
    var deletedSession = network.Sessions[deletedAttempt.SessionId!];
    deletedSession["status"] = "complete"; deletedSession["payment_status"] = "paid";
    await Webhook(deletedSession, "checkout.session.completed", "evt_deleted_paid");
    Check((await read.Properties.AsNoTracking().SingleAsync(p => p.Id == deleted.Id)).Status == "deleted",
        "Payment cannot republish an owner-deleted advertisement");
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == deletedFee.Id)).Status == "paid",
        "Payment remains recorded after listing deletion");
    Console.WriteLine("Stripe checks passed using an in-memory Stripe HTTP stub and an isolated SQL database. No real Stripe payment was attempted.");
    Console.WriteLine("Webhook API version: " + Stripe.StripeConfiguration.ApiVersion);
}
finally
{
    if (created) await seed.Database.EnsureDeletedAsync();
}

static void Check(bool passed, string message)
{
    if (!passed) throw new Exception(message);
    Console.WriteLine("PASS " + message);
}
sealed class TestEnvironment : IWebHostEnvironment
{
    public string ApplicationName { get; set; } = "CampusMate";
    public string EnvironmentName { get; set; } = "Development";
    public string ContentRootPath { get; set; } = Directory.GetCurrentDirectory();
    public string WebRootPath { get; set; } = "";
    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
    public IFileProvider WebRootFileProvider { get; set; } = new NullFileProvider();
}
sealed class StripeNetwork : HttpMessageHandler
{
    public Dictionary<string, JsonObject> Sessions { get; } = new();
    readonly Dictionary<string, string> keys = new();
    public int Created { get; private set; }
    public int CreationFailures { get; set; }
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
    {
        JsonObject session;
        if (request.Method == HttpMethod.Post && request.RequestUri!.AbsolutePath.EndsWith("/expire"))
        {
            session = Sessions[request.RequestUri.Segments[^2].TrimEnd('/')];
            session["status"] = "expired";
        }
        else if (request.Method == HttpMethod.Post)
        {
            var form = QueryHelpers.ParseQuery(await request.Content!.ReadAsStringAsync(token));
            CheckOptions(form);
            var key = request.Headers.GetValues("Idempotency-Key").Single();
            if (keys.TryGetValue(key, out var existing)) session = Sessions[existing];
            else
            {
                Created++;
                var id = "cs_test_" + Guid.NewGuid().ToString("N");
                session = new JsonObject
                {
                    ["id"] = id, ["object"] = "checkout.session", ["mode"] = "payment", ["status"] = "open",
                    ["ui_mode"] = form["ui_mode"].ToString(), ["client_secret"] = id + "_secret_fixture",
                    ["payment_status"] = "unpaid", ["client_reference_id"] = form["client_reference_id"].ToString(),
                    ["amount_total"] = long.Parse(form["line_items[0][price_data][unit_amount]"].ToString()),
                    ["currency"] = form["line_items[0][price_data][currency]"].ToString(), ["livemode"] = false,
                    ["expires_at"] = DateTimeOffset.UtcNow.AddMinutes(30).ToUnixTimeSeconds(), ["url"] = "https://checkout.stripe.com/c/pay/" + id,
                    ["metadata"] = new JsonObject { ["attemptId"] = form["metadata[attemptId]"].ToString(), ["feeId"] = form["metadata[feeId]"].ToString(), ["userId"] = form["metadata[userId]"].ToString() }
                };
                Sessions[id] = session; keys[key] = id;
            }
        }
        else session = Sessions[request.RequestUri!.Segments.Last()];
        if (request.Method == HttpMethod.Post && CreationFailures > 0)
        {
            CreationFailures--;
            return new HttpResponseMessage(HttpStatusCode.ServiceUnavailable)
            {
                Content = new StringContent("{\"error\":{\"type\":\"api_error\",\"message\":\"Test response lost after creation\"}}", Encoding.UTF8, "application/json")
            };
        }
        return new HttpResponseMessage(HttpStatusCode.OK) { Content = new StringContent(session.ToJsonString(), Encoding.UTF8, "application/json") };
    }
    static void CheckOptions(Dictionary<string, Microsoft.Extensions.Primitives.StringValues> form)
    {
        if (form["ui_mode"] != "embedded_page" || form["redirect_on_completion"] != "never"
            || form.ContainsKey("success_url") || form.ContainsKey("cancel_url"))
            throw new Exception("Checkout must embed the payment form without hosted redirects.");
    }
}
