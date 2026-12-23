using System.Security.Claims;
using CampusMate.ViewModels;
using Microsoft.AspNetCore.Mvc;
using System.Text.RegularExpressions;
namespace CampusMate.Controllers;

public sealed class ScreensController : Controller
{
    static readonly Dictionary<string, string> Sections = new(StringComparer.OrdinalIgnoreCase)
    { ["Home"] = "public", ["Account"] = "auth", ["Tenant"] = "tenant", ["Landlord"] = "landlord", ["Admin"] = "admin" };

    // /Account/Login, /Home/Properties, /Tenant/Rentals, /Landlord/AddProperty ...
    [HttpGet("/{ctl:regex(^(Home|Account|Tenant|Landlord|Admin)$)}/{act:alpha}")]
    public IActionResult ByPath(string ctl, string act) =>
        Screen(Sections[ctl], Regex.Replace(act, "([a-z])([A-Z])", "$1-$2").ToLowerInvariant());

    [HttpGet("/html/{section}/{page}.html")]
    public IActionResult Screen(string section, string page)
    {
        if (!ScreenCatalog.Screens.TryGetValue(section + "/" + page, out var screen)) return NotFound();
        if (section is "tenant" or "landlord" or "admin")
        {
            if (User.Identity?.IsAuthenticated != true) return Redirect("/Account/Login");
            if (User.FindFirstValue(ClaimTypes.Role) != section) return Forbid();
        }
        Response.Headers.CacheControl = "no-store";
        return View("~/Views/" + screen.View + ".cshtml", screen);
    }
}
