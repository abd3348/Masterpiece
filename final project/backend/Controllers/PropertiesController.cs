using CampusMate.Models;
using System.Text.Json.Nodes;
using CampusMate.Services;
using Microsoft.AspNetCore.Mvc;
namespace CampusMate.Controllers;

[ApiController]
[Route("api")]
public sealed class PropertiesController(CampusService s) : ControllerBase
{
    [HttpGet("properties")] public async Task<IActionResult> List() => Ok(await s.Properties());
    [HttpGet("properties/{id:int}")] public async Task<IActionResult> Get(int id) => Ok(await s.PublicProperty(id));
    [HttpPost("properties")] public async Task<IActionResult> Create(JsonObject b) => Ok(await s.CreateProperty(b));
    [HttpPut("properties/{id:int}")] public async Task<IActionResult> Edit(int id, JsonObject b) => Ok(await s.EditProperty(id, b));
    [HttpDelete("properties/{id:int}")] public async Task<IActionResult> Delete(int id) { await s.DeleteProperty(id); return NoContent(); }
    [HttpPut("properties/{id:int}/status")] public async Task<IActionResult> Status(int id, JsonObject b) => Ok(await s.SetPropertyStatus(id, b));
    [HttpPut("me/favorites/{id:int}")] public async Task<IActionResult> Favorite(int id) { await s.Favorite(id, true); return NoContent(); }
    [HttpDelete("me/favorites/{id:int}")] public async Task<IActionResult> Unfavorite(int id) { await s.Favorite(id, false); return NoContent(); }
    [HttpPost("properties/{id:int}/reviews")] public async Task<IActionResult> Review(int id, JsonObject b) => Ok(await s.AddReview(id, b));
    [HttpPost("properties/{id:int}/reports")] public async Task<IActionResult> Report(int id, JsonObject b) => Ok(await s.ReportProperty(id, b));
    [HttpPost("admin/properties/{id:int}/analysis")] public async Task<IActionResult> Analyze(int id) => Ok(await s.AnalyzeListing(id));
    [HttpPost("admin/properties/{id:int}/review")] public async Task<IActionResult> Moderate(int id, JsonObject b) => Ok(await s.Moderate(id, b));
    [HttpPost("admin/reports/{id}/resolve")] public async Task<IActionResult> Resolve(string id, JsonObject b) => Ok(await s.ResolveReport(id, b));
    [HttpPut("admin/users/{id}/status")] public async Task<IActionResult> UserStatus(string id, JsonObject b) => Ok(await s.SetUserStatus(id, b));
    [HttpGet("admin/fee-campaigns")] public async Task<IActionResult> FeeCampaigns() => Ok(await s.FeeCampaignList());
    [HttpPost("admin/fee-campaigns")] public async Task<IActionResult> CreateFeeCampaign(JsonObject b) => Ok(await s.CreateFeeCampaign(b));
    [HttpPut("admin/fee-campaigns/{id}")] public async Task<IActionResult> EditFeeCampaign(string id, JsonObject b) => Ok(await s.EditFeeCampaign(id, b));
    [HttpPost("properties/{id:int}/video-analysis")] public async Task<IActionResult> Video(int id) => Ok(await s.AnalyzePropertyVideo(id));
    [HttpPost("properties/{id:int}/market-advice")] public async Task<IActionResult> MarketAdvice(int id) => Ok(await s.MarketAdvice(id));
    [HttpPost("me/landlord-ai-advice")] public async Task<IActionResult> PortfolioAdvice() => Ok(await s.LandlordPortfolioAdvice());
    [HttpPost("admin/market-summary")] public async Task<IActionResult> AdminMarketSummary() => Ok(await s.AdminMarketSummary());
    [HttpPost("admin/fee-campaign-suggestion")] public async Task<IActionResult> FeeCampaignSuggestion() => Ok(await s.AiFeeCampaignSuggestion());
    [HttpPost("me/ai-recommendations")] public async Task<IActionResult> Recommendations() => Ok(await s.AiRecommendations());
    [HttpPost("properties/{id:int}/ai-match")] public async Task<IActionResult> AiMatch(int id) => Ok(await s.AiPropertyMatch(id));
}
