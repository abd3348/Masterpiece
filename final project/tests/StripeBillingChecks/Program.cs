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
        ["Stripe:JodToChargeRate"] = "1.41043724", ["Campus:PublicOrigin"] = "http://localhost:5080",
        ["JoPacc:SimulateSuccessfulPayment"] = "true", ["JoPacc:Environment"] = "Sandbox", ["JoPacc:BaseUrl"] = "https://jpcjofsdev.apigw-az-eu.webmethods.io"
    }).Build();
    var network = new StripeNetwork();
    var cliqNetwork = new CliqNetwork();
    var cliqGateway = new JoPaccGateway(new HttpClient(cliqNetwork), configuration, environment);
    var gateway = new StripeGateway(new HttpClient(network), configuration, environment, NullLogger<StripeGateway>.Instance);
    async Task<T> Run<T>(string? actor, Func<CampusService, Task<T>> action)
    {
        await using var db = new AppDbContext(options);
        var context = new DefaultHttpContext();
        if (actor is not null)
            context.User = new ClaimsPrincipal(new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, actor)], "test"));
        var service = new CampusService(db, new PasswordHasher<UserAccount>(), new HttpContextAccessor { HttpContext = context },
            configuration, environment, new OllamaAiService(new HttpClient(), configuration, NullLogger<OllamaAiService>.Instance), gateway, cliqGateway);
        return await action(service);
    }
    async Task<string> SelectPayment(int propertyId)
    {
        var result = System.Text.Json.JsonSerializer.SerializeToElement(await Run(owner.Id, s => s.CheckoutProperty(propertyId)));
        return result.GetProperty("checkoutUrl").GetString()!.Split('/').Last();
    }
    async Task OpenStripe(int propertyId)
    {
        var id = await SelectPayment(propertyId);
        await Run(owner.Id, s => s.StripeEmbeddedSession(id));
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
    await SelectPayment(home.Id);
    Check(network.Created == 0 && cliqNetwork.Posts == 0, "Opening the payment page does not contact either gateway");
    network.CreationFailures = 2;
    await Denied(async () => { await OpenStripe(home.Id); }, 502);
    await OpenStripe(home.Id);
    await OpenStripe(home.Id);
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
    await OpenStripe(deleted.Id);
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
    var cliqHome = new PropertyListing { OwnerId = owner.Id, Title = "CliQ Sandbox test listing", City = "Amman", Area = "Test", Price = 200, Period = "Monthly", Type = "Apartment", Furnished = "Furnished", Beds = 2, Baths = 1, Size = 80, AvailableFrom = new DateOnly(2026, 1, 1), AvailableTo = new DateOnly(2030, 12, 31), Description = "CliQ test home" };
    seed.Properties.Add(cliqHome);
    seed.FeeCampaigns.Add(new FeeCampaign { FeeType = "property", DiscountPercent = 50, StartsAt = DateTimeOffset.UtcNow.AddDays(-1), EndsAt = DateTimeOffset.UtcNow.AddDays(1), CreatedBy = owner.Id });
    await seed.SaveChangesAsync();
    var cliqFee = new ListingFee { PropertyId = cliqHome.Id, OriginalAmount = 20, Amount = 20 };
    seed.ListingFees.Add(cliqFee); await seed.SaveChangesAsync();
    var quoteId = await SelectPayment(cliqHome.Id);
    await Denied(async () => { await Run(stranger.Id, s => s.CheckoutMethods(quoteId)); }, 403);
    await Denied(async () => { await Run(stranger.Id, s => s.StartCliq(quoteId)); }, 403);
    cliqNetwork.RejectNext = true;
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(quoteId)); }, 502);
    Check(!(await read.JoPaccAttempts.AsNoTracking().SingleAsync()).IsOpen, "Rejected CliQ request releases the payment method");
    await OpenStripe(cliqHome.Id);
    var card = await read.StripeCheckoutAttempts.AsNoTracking().SingleAsync(a => a.FeeId == cliqFee.Id);
    cliqNetwork.LoseNext = true;
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(quoteId)); }, 502);
    var uncertain = await read.JoPaccAttempts.AsNoTracking().SingleAsync(a => a.FeeId == cliqFee.Id && a.IsOpen);
    Check(network.Sessions[card.SessionId!]["status"]!.GetValue<string>() == "expired", "Switching to CliQ expires the old payable Stripe session");
    await Denied(async () => { await Run(owner.Id, s => s.StripeEmbeddedSession(quoteId)); }, 409);
    var beforeUncertainRetry = cliqNetwork.Posts;
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(quoteId)); }, 409);
    Check(cliqNetwork.Posts == beforeUncertainRetry && cliqNetwork.Keys[^1] == uncertain.Id, "Uncertain CliQ request is never resubmitted to the non-idempotent Sandbox");
    await Denied(async () => { await Run(stranger.Id, s => s.CliqStatus(uncertain.Id)); }, 403);
    Check(cliqNetwork.LastAmount == 10, "CliQ uses the discounted server-side JOD amount");
    var tenant = new UserAccount { Role = "tenant", Email = "cliq.tenant@test.example", NormalizedEmail = "CLIQ.TENANT@TEST.EXAMPLE", FirstName = "CliQ", LastName = "Tenant", Phone = "0791234567", City = "Amman", SecurityStamp = "tenant" };
    seed.Users.Add(tenant); await seed.SaveChangesAsync();
    var request = new RentalRequest { PropertyId = home.Id, TenantId = tenant.Id, Status = "active", PropertySnapshotJson = "{\"beds\":2}", Period = "Monthly", Duration = 6, AgreedPrice = 200, Deposit = 200, Total = 1200, StartDate = new DateOnly(2026, 1, 1), EndDate = new DateOnly(2030, 12, 31) };
    seed.RentalRequests.Add(request); await seed.SaveChangesAsync();
    var rental = new Rental { RequestId = request.Id, Status = "active", MoveInComplete = true, EndDate = request.EndDate };
    seed.Rentals.Add(rental); await seed.SaveChangesAsync();
    var offer = new PartialOffer { RentalId = rental.Id, RoomNumber = 1, Occupancy = "private", StartDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(1), EndDate = DateOnly.FromDateTime(DateTime.UtcNow).AddDays(8), Price = 100 };
    seed.PartialOffers.Add(offer); await seed.SaveChangesAsync();
    var partialFee = new ListingFee { PartialOfferId = offer.Id, OriginalAmount = 5, Amount = 5 };
    seed.ListingFees.Add(partialFee);
    seed.FeeCampaigns.Add(new FeeCampaign { FeeType = "partial", DiscountPercent = 50, StartsAt = DateTimeOffset.UtcNow.AddDays(-1), EndsAt = DateTimeOffset.UtcNow.AddDays(1), CreatedBy = owner.Id });
    await seed.SaveChangesAsync();
    JsonObject OfferBody(int room, DateOnly start, DateOnly end) => new() { ["rentalId"] = rental.Id, ["roomNumber"] = room, ["occupancy"] = "private", ["price"] = 12, ["startDate"] = start.ToString("yyyy-MM-dd"), ["endDate"] = end.ToString("yyyy-MM-dd"), ["notes"] = "Isolated room availability check" };
    await Denied(async () => { await Run(tenant.Id, s => s.CreateOffer(OfferBody(1, offer.StartDate.AddDays(1), offer.EndDate.AddDays(-1)))); }, 409);
    await Denied(async () => { await Run(tenant.Id, s => s.CreateOffer(OfferBody(3, offer.StartDate, offer.EndDate))); }, 400);
    var roomTwoJson = System.Text.Json.JsonSerializer.SerializeToElement(await Run(tenant.Id, s => s.CreateOffer(OfferBody(2, offer.StartDate, offer.EndDate))));
    var roomTwo = roomTwoJson.GetProperty("id").GetString()!;
    Check((await read.PartialOffers.AsNoTracking().SingleAsync(o => o.Id == roomTwo)).RoomNumber == 2, "Same dates are allowed in a different room; unavailable room numbers are rejected");
    var adjacentJson = System.Text.Json.JsonSerializer.SerializeToElement(await Run(tenant.Id, s => s.CreateOffer(OfferBody(1, offer.EndDate, offer.EndDate.AddDays(2)))));
    var adjacent = adjacentJson.GetProperty("id").GetString()!;
    await Denied(async () => { await Run(tenant.Id, s => s.EditOffer(adjacent, OfferBody(1, offer.EndDate.AddDays(-1), offer.EndDate.AddDays(2)))); }, 409);
    await Run(tenant.Id, s => s.EditOffer(offer.Id, OfferBody(1, offer.StartDate, offer.EndDate)));
    await Run(tenant.Id, s => s.DeleteOffer(roomTwo));
    await Run(tenant.Id, s => s.DeleteOffer(adjacent));
    Check(true, "Awaiting-fee overlaps are blocked on create/edit, adjacent dates and editing the same offer are allowed");
    var partialResult = System.Text.Json.JsonSerializer.SerializeToElement(await Run(tenant.Id, s => s.CheckoutOffer(offer.Id)));
    var partialQuote = partialResult.GetProperty("checkoutUrl").GetString()!.Split('/').Last();
    var legacyDuplicate = new PartialOffer { RentalId = rental.Id, RoomNumber = 1, Occupancy = "private", StartDate = offer.StartDate, EndDate = offer.EndDate, Price = 12 };
    seed.PartialOffers.Add(legacyDuplicate); await seed.SaveChangesAsync();
    seed.ListingFees.Add(new ListingFee { PartialOfferId = legacyDuplicate.Id, OriginalAmount = 5, Amount = 5 }); await seed.SaveChangesAsync();
    await Denied(async () => { await Run(tenant.Id, s => s.CheckoutOffer(offer.Id)); }, 409);
    await Denied(async () => { await Run(tenant.Id, s => s.StripeEmbeddedSession(partialQuote)); }, 409);
    await Denied(async () => { await Run(tenant.Id, s => s.StartCliq(partialQuote)); }, 409);
    await Run(tenant.Id, s => s.DeleteOffer(legacyDuplicate.Id));
    Check(true, "Legacy overlapping unpaid offers block both payment methods until the duplicate is removed");
    cliqNetwork.RejectConfirmation = true;
    await Denied(async () => { await Run(tenant.Id, s => s.StartCliq(partialQuote)); }, 502);
    var partialAttempt = (await read.JoPaccAttempts.AsNoTracking().SingleAsync(a => a.FeeId == partialFee.Id)).Id;
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == partialFee.Id)).Status == "unpaid"
        && (await read.PartialOffers.AsNoTracking().SingleAsync(p => p.Id == offer.Id)).Status == "awaiting-fee",
        "Accepted initiation plus rejected confirmation never marks a fee paid");
    await Denied(async () => { await Run(stranger.Id, s => s.CompleteCliqTest(partialAttempt)); }, 403);
    var submitted = System.Text.Json.JsonSerializer.SerializeToElement(await Run(tenant.Id, s => s.CompleteCliqTest(partialAttempt)));
    var paidPartial = await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == partialFee.Id);
    Check(submitted.GetProperty("amount").GetDecimal() == 2.5m && cliqNetwork.LastAmount == 2.5m, "Partial offer JOD 5 becomes JOD 2.5 after the 50% campaign");
    Check(paidPartial.Status == "paid" && paidPartial.PaidAt is not null && paidPartial.Simulated
        && paidPartial.Provider == "cliq-sandbox" && paidPartial.ProviderPaymentId == submitted.GetProperty("confirmationId").GetString()
        && submitted.GetProperty("testPaymentConfirmed").GetBoolean() && !submitted.GetProperty("settlementVerified").GetBoolean(),
        "Sandbox confirmation records a simulated paid fee with its provider reference");
    Check((await read.PartialOffers.AsNoTracking().SingleAsync(o => o.Id == offer.Id)).Status == "published", "Successful CliQ test publishes an eligible partial offer");
    var beforeConfirmations = cliqNetwork.Confirmations;
    await Run(tenant.Id, s => s.CompleteCliqTest(partialAttempt));
    await Run(tenant.Id, s => s.CliqStatus(partialAttempt));
    Check(cliqNetwork.Confirmations == beforeConfirmations && await read.PaymentEvents.CountAsync(e => e.FeeId == partialFee.Id) == 1,
        "Repeated completion and refresh never duplicate confirmation or payment records");
    await Denied(async () => { await Run(tenant.Id, s => s.CheckoutOffer(offer.Id)); }, 409);
    async Task<(PropertyListing Home, ListingFee Fee, string Quote)> CliqFixture(string review = "approved")
    {
        var property = new PropertyListing { OwnerId = owner.Id, Title = "CliQ confirmation test " + Guid.NewGuid().ToString("N"), City = "Amman", Area = "Test", Price = 200, Period = "Monthly", Type = "Apartment", Furnished = "Furnished", Beds = 2, Baths = 1, Size = 80, AvailableFrom = new DateOnly(2026, 1, 1), AvailableTo = new DateOnly(2030, 12, 31), Description = "Isolated test listing", ReviewStatus = review };
        seed.Properties.Add(property); await seed.SaveChangesAsync();
        var postingFee = new ListingFee { PropertyId = property.Id, OriginalAmount = 20, Amount = 20 };
        seed.ListingFees.Add(postingFee); await seed.SaveChangesAsync();
        return (property, postingFee, await SelectPayment(property.Id));
    }
    var approvedCliq = await CliqFixture();
    await OpenStripe(approvedCliq.Home.Id);
    await Run(owner.Id, s => s.StartCliq(approvedCliq.Quote));
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == approvedCliq.Fee.Id)).Status == "paid"
        && (await read.Properties.AsNoTracking().SingleAsync(p => p.Id == approvedCliq.Home.Id)).Status == "published",
        "CliQ initiation and test confirmation automatically record payment and publish approved property");
    var reviewCliq = await CliqFixture("pending");
    await Run(owner.Id, s => s.StartCliq(reviewCliq.Quote));
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == reviewCliq.Fee.Id)).Status == "paid"
        && (await read.Properties.AsNoTracking().SingleAsync(p => p.Id == reviewCliq.Home.Id)).Status == "pending",
        "CliQ payment preserves required admin review");
    var deletedCliq = await CliqFixture();
    cliqNetwork.BeforeConfirmation = async () => await read.Properties.Where(p => p.Id == deletedCliq.Home.Id)
        .ExecuteUpdateAsync(set => set.SetProperty(p => p.Status, "deleted").SetProperty(p => p.ReviewStatus, "owner-deleted").SetProperty(p => p.OwnerWantsPublished, false));
    await Run(owner.Id, s => s.StartCliq(deletedCliq.Quote));
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == deletedCliq.Fee.Id)).Status == "paid"
        && (await read.Properties.AsNoTracking().SingleAsync(p => p.Id == deletedCliq.Home.Id)).Status == "deleted",
        "CliQ payment records fees without republishing a listing deleted during confirmation");
    var lostCliq = await CliqFixture();
    cliqNetwork.LoseConfirmation = true;
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(lostCliq.Quote)); }, 502);
    var lostAttempt = await read.JoPaccAttempts.AsNoTracking().SingleAsync(a => a.FeeId == lostCliq.Fee.Id);
    var beforeLostRetry = cliqNetwork.Confirmations;
    await Denied(async () => { await Run(owner.Id, s => s.CompleteCliqTest(lostAttempt.Id)); }, 409);
    Check(lostAttempt.State == "confirm-unknown" && cliqNetwork.Confirmations == beforeLostRetry
        && (await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == lostCliq.Fee.Id)).Status == "unpaid",
        "Lost confirmation remains unpaid and is never resubmitted");
    var tamperedCliq = await CliqFixture();
    cliqNetwork.TamperConfirmationAmount = true;
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(tamperedCliq.Quote)); }, 502);
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == tamperedCliq.Fee.Id)).Status == "unpaid",
        "Confirmation with the wrong amount cannot mark the fee paid");
    var concurrentCliq = await CliqFixture();
    var confirmationStarted = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    var releaseConfirmation = new TaskCompletionSource(TaskCreationOptions.RunContinuationsAsynchronously);
    cliqNetwork.BeforeConfirmation = async () => { confirmationStarted.SetResult(); await releaseConfirmation.Task; };
    var firstCompletion = Run(owner.Id, s => s.StartCliq(concurrentCliq.Quote));
    try
    {
        await confirmationStarted.Task.WaitAsync(TimeSpan.FromSeconds(15));
        var reserved = await read.JoPaccAttempts.AsNoTracking().SingleAsync(a => a.FeeId == concurrentCliq.Fee.Id);
        var beforeConcurrent = cliqNetwork.Confirmations;
        await Denied(async () => { await Run(owner.Id, s => s.CompleteCliqTest(reserved.Id)); }, 409);
        Check(cliqNetwork.Confirmations == beforeConcurrent, "Concurrent confirmation is blocked before another provider request");
    }
    finally { releaseConfirmation.TrySetResult(); }
    await firstCompletion;
    var closedOffer = new PartialOffer { RentalId = rental.Id, RoomNumber = 2, Occupancy = "private", StartDate = offer.StartDate, EndDate = offer.EndDate, Price = 100 };
    seed.PartialOffers.Add(closedOffer); await seed.SaveChangesAsync();
    var closedFee = new ListingFee { PartialOfferId = closedOffer.Id, OriginalAmount = 5, Amount = 5 };
    seed.ListingFees.Add(closedFee); await seed.SaveChangesAsync();
    var closedQuoteResult = System.Text.Json.JsonSerializer.SerializeToElement(await Run(tenant.Id, s => s.CheckoutOffer(closedOffer.Id)));
    var closedQuote = closedQuoteResult.GetProperty("checkoutUrl").GetString()!.Split('/').Last();
    cliqNetwork.BeforeConfirmation = async () => await read.Rentals.Where(r => r.Id == rental.Id).ExecuteUpdateAsync(set => set.SetProperty(r => r.Status, "closed"));
    await Run(tenant.Id, s => s.StartCliq(closedQuote));
    Check((await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == closedFee.Id)).Status == "paid"
        && (await read.PartialOffers.AsNoTracking().SingleAsync(o => o.Id == closedOffer.Id)).Status == "awaiting-fee"
        && await read.Notifications.AnyAsync(n => n.RecipientId == tenant.Id && n.Type == "payment-review"),
        "Rental closure during confirmation records payment but withholds publication and notifies the tenant");
    configuration["JoPacc:SimulateSuccessfulPayment"] = "false";
    await Denied(async () => { await Run(tenant.Id, s => s.CompleteCliqTest(partialAttempt)); }, 503);
    configuration["JoPacc:SimulateSuccessfulPayment"] = "true";
    environment.EnvironmentName = "Production";
    await Denied(async () => { await Run(tenant.Id, s => s.CompleteCliqTest(partialAttempt)); }, 503);
    environment.EnvironmentName = "Development";
    configuration["JoPacc:Environment"] = "Live";
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(quoteId)); }, 503);
    configuration["JoPacc:Environment"] = "Sandbox";
    configuration["JoPacc:BaseUrl"] = "https://example.com";
    await Denied(async () => { await Run(owner.Id, s => s.StartCliq(quoteId)); }, 503);
    configuration["JoPacc:BaseUrl"] = "https://jpcjofsdev.apigw-az-eu.webmethods.io";
    Check(true, "CliQ live mode and unapproved hosts are blocked");
    if (Environment.GetEnvironmentVariable("CAMPUS_CLIQ_SANDBOX_SMOKE") == "1")
    {
        cliqGateway = new JoPaccGateway(new HttpClient { Timeout = TimeSpan.FromSeconds(20) }, configuration, environment);
        var remoteCliq = await CliqFixture();
        await Run(owner.Id, s => s.StartCliq(remoteCliq.Quote));
        var remoteFee = await read.ListingFees.AsNoTracking().SingleAsync(f => f.Id == remoteCliq.Fee.Id);
        Check(remoteFee.Status == "paid" && remoteFee.Simulated && remoteFee.Provider == "cliq-sandbox"
            && (await read.Properties.AsNoTracking().SingleAsync(p => p.Id == remoteCliq.Home.Id)).Status == "published",
            "Real JoPACC Sandbox initiation and confirmation record a simulated fee and publish the isolated test property");
    }
    Console.WriteLine("Stripe and CliQ checks passed using HTTP stubs and an isolated SQL database. No real money was transferred.");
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
sealed class CliqNetwork : HttpMessageHandler
{
    public int Posts { get; private set; }
    public int Gets { get; private set; }
    public int Confirmations { get; private set; }
    public decimal LastAmount { get; private set; }
    public bool RejectNext { get; set; }
    public bool LoseNext { get; set; }
    public bool RejectConfirmation { get; set; }
    public bool LoseConfirmation { get; set; }
    public bool TamperConfirmationAmount { get; set; }
    public Func<Task>? BeforeConfirmation { get; set; }
    public List<string> Keys { get; } = new();
    readonly Dictionary<string, JsonObject> requests = new();
    static HttpResponseMessage Json(JsonObject body) => new(HttpStatusCode.OK) { Content = new StringContent(body.ToJsonString(), Encoding.UTF8, "application/json") };
    protected override async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken token)
    {
        if (request.Method == HttpMethod.Post)
        {
            var body = JsonNode.Parse(await request.Content!.ReadAsStringAsync(token))!;
            LastAmount = body["groupHeader"]!["totalTrxAmount"]!["amount"]!.GetValue<decimal>();
            if (body["groupHeader"]!["paymentMethod"]!.GetValue<string>() != "DOMESTIC.CLIQ") throw new Exception("Invalid CliQ payment method");
            if (request.RequestUri!.AbsolutePath.EndsWith("/confirmation"))
            {
                Confirmations++;
                if (BeforeConfirmation is { } before) { BeforeConfirmation = null; await before(); }
                if (RejectConfirmation) { RejectConfirmation = false; return new HttpResponseMessage(HttpStatusCode.BadRequest); }
                if (LoseConfirmation) { LoseConfirmation = false; throw new HttpRequestException("Test confirmation response lost"); }
                if (TamperConfirmationAmount) { TamperConfirmationAmount = false; body["groupHeader"]!["totalTrxAmount"]!["amount"] = 0.01m; }
                return Json(new JsonObject { ["confirmationId"] = "conf_fixture_" + Confirmations,
                    ["totalResult"] = "Accepted", ["groupHeader"] = body["groupHeader"]!.DeepClone() });
            }
            Posts++;
            var key = request.Headers.GetValues("x-idempotency-key").Single(); Keys.Add(key);
            if (RejectNext) { RejectNext = false; return new HttpResponseMessage(HttpStatusCode.BadRequest); }
            if (LoseNext) { LoseNext = false; throw new HttpRequestException("Test response lost"); }
            var id = "msg_fixture_" + key;
            var result = new JsonObject { ["messageId"] = id, ["totalResult"] = "Accepted",
                ["instructionsInfo"] = new JsonArray(new JsonObject { ["instructionId"] = "ins_fixture_" + key }) };
            requests[id] = result;
            return Json(result);
        }
        Gets++;
        return Json(requests[request.RequestUri!.Segments.Last()]);
    }
}
