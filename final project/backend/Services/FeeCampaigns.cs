using CampusMate.Models;
using Microsoft.EntityFrameworkCore;
using System.Globalization;
using System.Text.Json.Nodes;

namespace CampusMate.Services;

public sealed partial class CampusService
{
    static DateTimeOffset Moment(JsonObject body, string key)
    {
        Need(DateTimeOffset.TryParse(body[key]?.ToString(), CultureInfo.InvariantCulture,
            DateTimeStyles.AssumeLocal, out var value), $"Enter a valid {key}.", 400);
        return value;
    }

    static object CampaignDto(FeeCampaign campaign) => new
    {
        campaign.Id,
        campaign.FeeType,
        discount = campaign.DiscountPercent,
        campaign.Audience,
        startDate = campaign.StartsAt,
        endDate = campaign.EndsAt,
        registeredFrom = campaign.RegisteredFrom,
        registeredTo = campaign.RegisteredTo,
        campaign.CreatedAt
    };

    public async Task<object[]> FeeCampaignList()
    {
        await Me("admin");
        return (await db.FeeCampaigns.OrderByDescending(x => x.CreatedAt).ToListAsync())
            .Select(CampaignDto).ToArray();
    }

    public async Task<object> CreateFeeCampaign(JsonObject body)
    {
        var admin = await Me("admin");
        var campaign = new FeeCampaign
        {
            FeeType = Choice(body, "feeType", "property", "partial"),
            StartsAt = Moment(body, "startDate"),
            CreatedBy = admin.Id
        };
        SetCampaignTerms(campaign, body);
        db.FeeCampaigns.Add(campaign);
        Log($"Posting-fee campaign created: {campaign.FeeType}, {campaign.DiscountPercent}% off");
        await Save();
        return CampaignDto(campaign);
    }

    public async Task<object> EditFeeCampaign(string id, JsonObject body)
    {
        await Me("admin");
        var campaign = await db.FeeCampaigns.SingleOrDefaultAsync(x => x.Id == id);
        Need(campaign is not null, "Posting-fee offer not found.", 404);
        SetCampaignTerms(campaign!, body);
        Log($"Posting-fee campaign {id} updated: {campaign!.FeeType}, {campaign.DiscountPercent}% off");
        await Save();
        return CampaignDto(campaign);
    }

    static void SetCampaignTerms(FeeCampaign campaign, JsonObject body)
    {
        campaign.DiscountPercent = (byte)Integer(body, "discount", 1, 100);
        campaign.Audience = Choice(body, "audience", "all", "new");
        campaign.EndsAt = Moment(body, "endDate");
        Need(campaign.EndsAt > campaign.StartsAt, "The offer end must follow its start.", 400);
        campaign.RegisteredFrom = campaign.Audience == "new" ? Moment(body, "registeredFrom") : null;
        campaign.RegisteredTo = campaign.Audience == "new" ? Moment(body, "registeredTo") : null;
        Need(campaign.Audience == "all" || campaign.RegisteredTo >= campaign.RegisteredFrom,
            "The registration eligibility dates are not valid.", 400);
    }

    public async Task<object> FeeQuote(string feeType)
    {
        var user = await Me("landlord", "tenant");
        Need(feeType is "property" or "partial", "Choose a valid fee type.", 400);
        Need(feeType != "property" || user.Role == "landlord", "Only landlords publish property advertisements.", 403);
        Need(feeType != "partial" || user.Role == "tenant", "Only tenants publish partial rentals.", 403);
        var quote = new ListingFee();
        await ApplyBestCampaign(quote, user, feeType);
        return new { originalAmount = quote.OriginalAmount, amount = quote.Amount, discount = quote.DiscountPercent, campaignId = quote.CampaignId, currency = "JOD" };
    }

    async Task ApplyBestCampaign(ListingFee fee, UserAccount user, string feeType)
    {
        var now = DateTimeOffset.UtcNow;
        var campaign = await db.FeeCampaigns
            .Where(x => x.FeeType == feeType && x.StartsAt <= now && x.EndsAt >= now
                && (x.Audience == "all" || x.Audience == "new"
                    && x.RegisteredFrom <= user.CreatedAt && x.RegisteredTo >= user.CreatedAt))
            .OrderByDescending(x => x.DiscountPercent)
            .ThenBy(x => x.EndsAt)
            .FirstOrDefaultAsync();
        fee.OriginalAmount = feeType == "property" ? 20m : 5m;
        fee.CampaignId = campaign?.Id;
        fee.DiscountPercent = campaign?.DiscountPercent;
        fee.Amount = campaign is null
            ? fee.OriginalAmount
            : decimal.Round(fee.OriginalAmount * (100 - campaign.DiscountPercent) / 100m, 3);
    }
}
