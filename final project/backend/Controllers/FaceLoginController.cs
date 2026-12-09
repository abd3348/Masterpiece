using System.Security.Claims;
using System.Text.Json;
using CampusMate.Services;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authentication.Cookies;
using Microsoft.AspNetCore.Mvc;
using Microsoft.AspNetCore.RateLimiting;

namespace CampusMate.Controllers;

[ApiController]
[Route("api")]
[EnableRateLimiting("face")]
public sealed class FaceLoginController(FaceLoginService service) : ControllerBase
{
    [HttpGet("me/face")] public async Task<IActionResult> Status() => Ok(await service.Status());
    [HttpPost("me/face/challenge")] public async Task<IActionResult> Enroll(JsonElement body) => Ok(await service.Start(body, true));
    [HttpPost("auth/face/challenge")] public async Task<IActionResult> Challenge(JsonElement body) => Ok(await service.Start(body, false));
    [HttpPost("face/{id}/frame")]
    [RequestSizeLimit(310_000)]
    public async Task<IActionResult> Frame(string id, JsonElement body) => Ok(await service.Frame(id, body));
    [HttpPost("me/face/{id}/complete")] public async Task<IActionResult> Register(string id)
    {
        await service.Complete(id, true);
        return Ok(new { enrolled = true });
    }
    [HttpPost("auth/face/{id}/complete")] public async Task<IActionResult> Login(string id)
    {
        var user = await service.Complete(id, false);
        var identity = new ClaimsIdentity(new[]
        {
            new Claim(ClaimTypes.NameIdentifier, user.Id), new Claim(ClaimTypes.Role, user.Role),
            new Claim(ClaimTypes.Name, user.FirstName), new Claim("security_stamp", user.SecurityStamp)
        }, CookieAuthenticationDefaults.AuthenticationScheme);
        await HttpContext.SignInAsync(CookieAuthenticationDefaults.AuthenticationScheme, new ClaimsPrincipal(identity));
        return Ok(CampusService.PublicUser(user));
    }
    [HttpDelete("me/face")] public async Task<IActionResult> Remove(JsonElement body)
    {
        await service.Remove(body);
        return NoContent();
    }
}
