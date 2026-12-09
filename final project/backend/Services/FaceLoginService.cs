using System.Collections.Concurrent;
using System.Security.Cryptography;
using System.Text.Json;
using CampusMate.Data;
using CampusMate.Infrastructure;
using CampusMate.Models;
using Microsoft.AspNetCore.DataProtection;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Identity;
using Microsoft.EntityFrameworkCore;

namespace CampusMate.Services;

public sealed class FaceChallenge
{
    public string Id { get; } = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
    public string Binding { get; init; } = "";
    public string? UserId { get; init; }
    public string? Stamp { get; init; }
    public bool Enrollment { get; init; }
    public DateTimeOffset Expires { get; } = DateTimeOffset.UtcNow.AddSeconds(100);
    public string[] Steps { get; } = ["center", RandomNumberGenerator.GetInt32(2) == 0 ? "turn-left" : "turn-right", "center", "closer"];
    public SemaphoreSlim Gate { get; } = new(1);
    public int Stage { get; set; }
    public int Hits { get; set; }
    public int Frames { get; set; }
    public double Width { get; set; }
    public double Yaw { get; set; }
    public long LastFrame { get; set; }
    public float[]? Baseline { get; set; }
    public bool Consumed { get; set; }
}

public sealed class FaceChallenges
{
    readonly ConcurrentDictionary<string, FaceChallenge> sessions = new();
    readonly ConcurrentDictionary<string, (DateTimeOffset Until, int Count)> attempts = new();
    readonly object attemptLock = new();
    public void Limit(string email)
    {
        var key = Convert.ToHexString(SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(email)));
        lock (attemptLock)
        {
            var now = DateTimeOffset.UtcNow;
            foreach (var expired in attempts.Where(p => p.Value.Until <= now).Select(p => p.Key).ToArray())
                attempts.TryRemove(expired, out _);
            var value = attempts.GetValueOrDefault(key, (now.AddMinutes(10), 0));
            if (value.Item2 >= 5) throw new DomainException(429, "Too many face attempts. Use your password or try again later.");
            attempts[key] = (value.Item1, value.Item2 + 1);
        }
    }
    public void Add(FaceChallenge session)
    {
        foreach (var old in sessions.Where(p => p.Value.Expires <= DateTimeOffset.UtcNow).Select(p => p.Key).ToArray())
            sessions.TryRemove(old, out _);
        if (sessions.Count >= 100) throw new DomainException(429, "Face service is busy. Try again later.");
        sessions[session.Id] = session;
    }
    public FaceChallenge Get(string id, string binding)
    {
        if (!sessions.TryGetValue(id, out var session) || session.Expires <= DateTimeOffset.UtcNow || session.Binding != binding)
            throw new DomainException(400, "Face session expired. Start again.");
        return session;
    }
    public void Remove(string id) => sessions.TryRemove(id, out _);
}

public sealed class FaceLoginService(AppDbContext db, FaceEngine engine, FaceChallenges challenges,
    IDataProtectionProvider protection, PasswordHasher<UserAccount> hasher, IHttpContextAccessor accessor,
    IWebHostEnvironment environment)
{
    readonly IDataProtector protector = protection.CreateProtector("CampusMate.FaceLogin.SFace.v1");
    HttpContext Context => accessor.HttpContext!;
    string? Actor => Context.User.FindFirst(System.Security.Claims.ClaimTypes.NameIdentifier)?.Value;
    // Motion-only verification is a local prototype; public deployment needs independently validated PAD.
    public bool Enabled => environment.IsDevelopment() && engine.Ready;
    void RequireEnabled()
    {
        if (!Enabled) throw new DomainException(503, "Local face login is unavailable. Use your password.");
    }
    async Task<UserAccount> Account()
    {
        var user = await db.Users.SingleOrDefaultAsync(u => u.Id == Actor);
        if (user is null) throw new DomainException(401, "Sign in to continue.");
        if (!CampusService.AccountActive(user)) throw new DomainException(403, "Your account is restricted.");
        return user;
    }
    static string Value(JsonElement body, string key, int max = 254)
    {
        if (!body.TryGetProperty(key, out var item) || item.ValueKind != JsonValueKind.String
            || item.GetString() is not string value || value.Length == 0 || value.Length > max)
            throw new DomainException(400, "Enter a valid " + key + ".");
        return value;
    }
    void Password(UserAccount user, string password)
    {
        if (hasher.VerifyHashedPassword(user, user.PasswordHash, password) == PasswordVerificationResult.Failed)
            throw new DomainException(401, "Your password is incorrect.");
    }
    public async Task<object> Status()
    {
        var user = await Account();
        var saved = await db.FaceCredentials.AsNoTracking().SingleOrDefaultAsync(f => f.UserId == user.Id);
        return new { available = Enabled, enrolled = saved is not null, enrolledAt = saved?.EnrolledAt };
    }
    public async Task<object> Start(JsonElement body, bool enrollment)
    {
        RequireEnabled();
        UserAccount? user;
        if (enrollment)
        {
            user = await Account();
            challenges.Limit("enroll:" + user.Id);
            if (!body.TryGetProperty("consent", out var consent) || consent.ValueKind != JsonValueKind.True)
                throw new DomainException(400, "Confirm consent to register your face.");
            Password(user, Value(body, "password", 128));
        }
        else
        {
            var email = Value(body, "email").Trim().ToUpperInvariant();
            challenges.Limit(email);
            user = await db.Users.SingleOrDefaultAsync(u => u.NormalizedEmail == email);
            // Identical challenge for missing, unenrolled and restricted accounts.
            if (user is not null && (!CampusService.AccountActive(user)
                || !await db.FaceCredentials.AnyAsync(f => f.UserId == user.Id))) user = null;
        }
        var binding = Convert.ToHexString(RandomNumberGenerator.GetBytes(32));
        Context.Response.Cookies.Append("CampusMate.FaceSession", binding, new CookieOptions
        {
            HttpOnly = true, SameSite = SameSiteMode.Strict, Secure = Context.Request.IsHttps,
            MaxAge = TimeSpan.FromSeconds(100), Path = "/api"
        });
        var session = new FaceChallenge { Binding = binding, UserId = user?.Id, Stamp = user?.SecurityStamp, Enrollment = enrollment };
        challenges.Add(session);
        return new { sessionId = session.Id, stage = session.Steps[0], expiresAt = session.Expires };
    }
    FaceChallenge Session(string id)
    {
        var binding = Context.Request.Cookies["CampusMate.FaceSession"] ?? "";
        var session = challenges.Get(id, binding);
        if (session.Enrollment && session.UserId != Actor) throw new DomainException(403, "This face session belongs to another account.");
        return session;
    }
    static double Similarity(float[] a, float[] b)
    {
        if (a.Length != 128 || b.Length != 128 || a.Any(v => !float.IsFinite(v)) || b.Any(v => !float.IsFinite(v)))
            return -1;
        return a.Zip(b, (x, y) => (double)x * y).Sum();
    }
    public async Task<object> Frame(string id, JsonElement body)
    {
        RequireEnabled();
        var session = Session(id);
        await session.Gate.WaitAsync(Context.RequestAborted);
        try
        {
            if (session.Consumed || session.Expires <= DateTimeOffset.UtcNow)
                throw new DomainException(400, "Face session expired. Start again.");
            if (session.Stage == 4) return new { complete = true, stage = "done", message = "" };
            if (++session.Frames > 65) { challenges.Remove(id); throw new DomainException(400, "Face check timed out. Start again."); }
            if (Environment.TickCount64 - session.LastFrame < 350) throw new DomainException(429, "Please wait before the next camera frame.");
            session.LastFrame = Environment.TickCount64;
            var observation = await engine.Analyze(Value(body, "image", 300_000), Context.RequestAborted);
            object Pending(string message) => new { complete = false, stage = session.Steps[session.Stage], message };
            if (observation.Embedding is not { Length: 128 } feature)
            {
                session.Hits = 0;
                return Pending(observation.Error ?? "Keep your face in the frame.");
            }
            if (session.Baseline is not null && Similarity(session.Baseline, feature) < .50)
            {
                challenges.Remove(id);
                throw new DomainException(401, "Face verification failed. Use your password or start again.");
            }
            var delta = observation.Yaw - session.Yaw;
            var correct = session.Stage switch
            {
                0 => Math.Abs(observation.Yaw) < .18,
                // Preview is mirrored; the displayed arrow is opposite the raw camera coordinates.
                1 => session.Steps[1] == "turn-left" ? delta > .16 : delta < -.16,
                2 => Math.Abs(delta) < .12 && observation.Width < session.Width * 1.15,
                3 => observation.Width > session.Width * 1.20 && Math.Abs(delta) < .16,
                _ => false
            };
            if (!correct) { session.Hits = 0; return Pending("Follow the instruction and hold still briefly."); }
            if (session.Stage == 0 && session.Baseline is null)
            {
                session.Baseline = feature;
                session.Width = observation.Width;
                session.Yaw = observation.Yaw;
            }
            if (++session.Hits >= 2)
            {
                session.Stage++;
                session.Hits = 0;
            }
            return new { complete = session.Stage == 4, stage = session.Stage == 4 ? "done" : session.Steps[session.Stage], message = "" };
        }
        finally { session.Gate.Release(); }
    }
    public async Task<UserAccount> Complete(string id, bool enrollment)
    {
        RequireEnabled();
        var session = Session(id);
        await session.Gate.WaitAsync(Context.RequestAborted);
        try
        {
            if (session.Consumed || session.Expires <= DateTimeOffset.UtcNow
                || session.Stage != 4 || session.Enrollment != enrollment || session.Baseline is null)
                throw new DomainException(400, "Complete the camera challenge first.");
            // Consumed before credential lookup or comparison, including failed attempts.
            challenges.Remove(id);
            session.Consumed = true;
            var user = await db.Users.SingleOrDefaultAsync(u => u.Id == session.UserId);
            if (user is null || user.SecurityStamp != session.Stamp || !CampusService.AccountActive(user))
                throw new DomainException(401, "Face verification failed. Use your password.");
            var saved = await db.FaceCredentials.SingleOrDefaultAsync(f => f.UserId == user.Id);
            if (enrollment)
            {
                if (saved is null) { saved = new FaceCredential { UserId = user.Id }; db.FaceCredentials.Add(saved); }
                saved.ProtectedTemplate = protector.Protect(JsonSerializer.Serialize(session.Baseline));
                saved.EnrolledAt = DateTimeOffset.UtcNow;
                db.Activity.Add(new ActivityEntry { ActorId = user.Id, Text = "Face login registered" });
                await db.SaveChangesAsync();
            }
            else
            {
                float[]? template = null;
                try { if (saved is not null) template = JsonSerializer.Deserialize<float[]>(protector.Unprotect(saved.ProtectedTemplate)); }
                catch (Exception error) when (error is CryptographicException or JsonException) { }
                if (template is null || Similarity(template, session.Baseline) < .55)
                    throw new DomainException(401, "Face verification failed. Use your password.");
            }
            return user;
        }
        finally { session.Gate.Release(); }
    }
    public async Task Remove(JsonElement body)
    {
        var user = await Account();
        challenges.Limit("remove:" + user.Id);
        Password(user, Value(body, "password", 128));
        var saved = await db.FaceCredentials.SingleOrDefaultAsync(f => f.UserId == user.Id);
        if (saved is not null) db.FaceCredentials.Remove(saved);
        user.SecurityStamp = CampusService.Id();
        db.Activity.Add(new ActivityEntry { ActorId = user.Id, Text = "Face login removed" });
        await db.SaveChangesAsync();
        await Context.SignOutAsync();
    }
}
