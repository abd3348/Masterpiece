using CampusMate.Services;
using Microsoft.AspNetCore.Mvc;
using System.Text.Json;
namespace CampusMate.Controllers;

public sealed class BillingController(CampusService s) : Controller
{
    [HttpPost("api/billing/stripe/webhook")]
    [IgnoreAntiforgeryToken]
    [RequestSizeLimit(262144)]
    public async Task<IActionResult> StripeWebhook()
    {
        using var reader = new StreamReader(Request.Body);
        await s.StripeWebhook(await reader.ReadToEndAsync(), Request.Headers["Stripe-Signature"].ToString());
        return Ok();
    }
    [HttpGet("api/billing/stripe/status/{id}")]
    public async Task<IActionResult> StripeStatus(string id) => Ok(await s.StripePaymentStatus(id));
    [HttpPost("api/billing/stripe/embedded/{id}")]
    public async Task<IActionResult> EmbeddedSession(string id) => Ok(await s.StripeEmbeddedSession(id));
    [HttpGet("api/billing/methods/{id}")]
    public async Task<IActionResult> Methods(string id) => Ok(await s.CheckoutMethods(id));
    [HttpPost("api/billing/cliq/start/{id}")]
    public async Task<IActionResult> StartCliq(string id) => Ok(await s.StartCliq(id));
    [HttpPost("api/billing/cliq/status/{id}")]
    public async Task<IActionResult> CliqStatus(string id) => Ok(await s.CliqStatus(id));
    [HttpPost("api/billing/cliq/complete-test/{id}")]
    public async Task<IActionResult> CompleteCliqTest(string id) => Ok(await s.CompleteCliqTest(id));
    [HttpGet("billing/stripe/return")]
    public IActionResult StripeReturn() => View("StripeReturn");
    [HttpGet("billing/stripe/checkout/{id}")]
    public async Task<IActionResult> StripeCheckout(string id)
    {
        Response.Headers.CacheControl = "no-store";
        ViewData["Checkout"] = JsonSerializer.SerializeToElement(await s.StripeCheckoutSummary(id), new JsonSerializerOptions(JsonSerializerDefaults.Web));
        return View("StripeCheckout");
    }
    [HttpGet("api/posting-fees/quote")] public async Task<IActionResult> Quote([FromQuery] string feeType) => Ok(await s.FeeQuote(feeType));
    [HttpPost("api/properties/{id:int}/listing-fee/checkout")] public async Task<IActionResult> PropertyCheckout(int id) => Ok(await s.CheckoutProperty(id));
    [HttpPost("api/partial-offers/{id}/listing-fee/checkout")] public async Task<IActionResult> OfferCheckout(string id) => Ok(await s.CheckoutOffer(id));
    [HttpGet("billing/development/{id}")] public async Task<IActionResult> Development(string id) { var fee = await s.DevelopmentFee(id); ViewData["Fee"] = JsonSerializer.SerializeToElement(fee, new JsonSerializerOptions(JsonSerializerDefaults.Web)); return View(); }
    [HttpPost("billing/development/{id}")] public async Task<IActionResult> Confirm(string id) { var route = await s.ConfirmDevelopmentFee(id); return Redirect(route.StartsWith("landlord/") ? "/Landlord/Dashboard" : "/Tenant/Sublets"); }
}
