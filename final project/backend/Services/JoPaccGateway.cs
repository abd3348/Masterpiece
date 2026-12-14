using System.Net;
using System.Net.Http.Json;
using System.Text.Json;
using CampusMate.Infrastructure;
using CampusMate.Models;

namespace CampusMate.Services;

public sealed record JoPaccResult(string MessageId, string? InstructionId, string? Status);
public sealed record JoPaccConfirmation(string Id, string Status);
public sealed class JoPaccFailure(bool rejected) : Exception("CliQ Sandbox could not confirm this request. Retry the same attempt.")
{
    public bool Rejected { get; } = rejected;
}

public sealed class JoPaccGateway(HttpClient http, IConfiguration config, IWebHostEnvironment environment)
{
    const string SandboxHost = "jpcjofsdev.apigw-az-eu.webmethods.io";
    const string Initiation = "/gateway/RFC%20-%20Payment%20Initiation%20Services%20%28PIS%29/v0.4.3/PIS/initiation";
    const string Confirmation = "/gateway/RFC%20-%20Payment%20Initiation%20Services%20%28PIS%29/v0.4.3/PIS/instruction/confirmation";
    public void RequireTestCompletion()
    {
        RequireSandbox();
        if (!config.GetValue<bool>("JoPacc:SimulateSuccessfulPayment"))
            throw new DomainException(503, "CliQ test payment completion is disabled.");
    }
    public async Task<JoPaccConfirmation> ConfirmTest(JoPaccAttempt attempt, CancellationToken token)
    {
        RequireTestCompletion();
        var body = new
        {
            groupHeader = new
            {
                numberOfTrx = "1", batchBooking = "true", paymentMethod = "DOMESTIC.CLIQ",
                totalTrxAmount = new { amount = attempt.JodAmount, currency = "JOD" },
                batchPurpose = "PIS.IPS.Initiation.ecom"
            },
            confirmationInfo = new[] { new { instructionId = attempt.InstructionId,
                trxAmount = new { amount = attempt.JodAmount, currency = "JOD" } } }
        };
        using var request = new HttpRequestMessage(HttpMethod.Post, new Uri(new Uri(config["JoPacc:BaseUrl"]!), Confirmation));
        request.Headers.Add("x-interactions-id", Guid.NewGuid().ToString());
        request.Headers.Add("x-idempotency-key", "confirm-" + attempt.Id);
        request.Content = JsonContent.Create(body);
        try
        {
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (!response.IsSuccessStatusCode)
                throw new JoPaccFailure((int)response.StatusCode is 400 or 401 or 403 or 404 or 405 or 422);
            await response.Content.LoadIntoBufferAsync(262144, token);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
            var root = json.RootElement;
            var id = root.GetProperty("confirmationId").GetString();
            var status = root.GetProperty("totalResult").GetString();
            if (string.IsNullOrWhiteSpace(id) || id.Length > 200 || string.IsNullOrWhiteSpace(status)) throw new JoPaccFailure(false);
            if (status is "Rejected" or "Failed") throw new JoPaccFailure(true);
            if (status != "Accepted") throw new JoPaccFailure(false);
            var header = root.GetProperty("groupHeader");
            var amount = header.GetProperty("totalTrxAmount");
            if (header.GetProperty("paymentMethod").GetString() != "DOMESTIC.CLIQ"
                || header.GetProperty("numberOfTrx").GetString() != "1"
                || amount.GetProperty("currency").GetString() != "JOD"
                || amount.GetProperty("amount").GetDecimal() != attempt.JodAmount) throw new JoPaccFailure(false);
            return new(id, status);
        }
        catch (JoPaccFailure) { throw; }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException or KeyNotFoundException or FormatException)
        { throw new JoPaccFailure(false); }
    }
    public void RequireSandbox()
    {
        if (!environment.IsDevelopment() || config["JoPacc:Environment"] != "Sandbox"
            || !Uri.TryCreate(config["JoPacc:BaseUrl"], UriKind.Absolute, out var uri)
            || uri.Scheme != "https" || uri.Host != SandboxHost || !uri.IsDefaultPort
            || uri.AbsolutePath != "/" || uri.Query != "" || uri.Fragment != "" || uri.UserInfo != "")
            throw new DomainException(503, "CliQ is available only with the approved local Sandbox configuration.");
    }
    public Task<JoPaccResult> Start(JoPaccAttempt attempt, CancellationToken token)
    {
        var payload = new
        {
            groupHeader = new
            {
                batchBooking = "true", numberOfTrx = "1", paymentMethod = "DOMESTIC.CLIQ",
                totalTrxAmount = new { amount = attempt.JodAmount, currency = "JOD" },
                batchPurpose = "PIS.IPS.Initiation.ecom"
            },
            instructionsInfo = new[] { new
            {
                trxAmount = new { amount = attempt.JodAmount, currency = "JOD" },
                identifications = new { endToEnd = "CM-" + attempt.Id },
                remittanceInformation = new { unstructured = new[] { "Campus Mate posting fee - Sandbox test" } }
            }}
        };
        return Send(HttpMethod.Post, Initiation, payload, attempt.Id, null, token);
    }
    public Task<JoPaccResult> Status(string messageId, CancellationToken token) =>
        Send(HttpMethod.Get, Initiation + "/" + Uri.EscapeDataString(messageId), null, null, messageId, token);
    async Task<JoPaccResult> Send(HttpMethod method, string path, object? body, string? key, string? expectedId, CancellationToken token)
    {
        RequireSandbox();
        using var request = new HttpRequestMessage(method, new Uri(new Uri(config["JoPacc:BaseUrl"]!), path));
        request.Headers.Add("x-interactions-id", Guid.NewGuid().ToString());
        if (key is not null) request.Headers.Add("x-idempotency-key", key);
        if (body is not null) request.Content = JsonContent.Create(body);
        try
        {
            using var response = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, token);
            if (!response.IsSuccessStatusCode)
            {
                var code = (int)response.StatusCode;
                // Authentication/validation failures cannot be mistaken for a settled transfer.
                throw new JoPaccFailure(method == HttpMethod.Post && code is 400 or 401 or 403 or 404 or 405 or 422);
            }
            await response.Content.LoadIntoBufferAsync(262144, token);
            using var json = JsonDocument.Parse(await response.Content.ReadAsStringAsync(token));
            var root = json.RootElement;
            string? Read(JsonElement node, string name) => node.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String
                ? value.GetString() : null;
            var id = Read(root, "messageId");
            if (string.IsNullOrWhiteSpace(id) || id.Length > 200 || expectedId is not null && id != expectedId)
                throw new JoPaccFailure(false);
            var status = Read(root, "totalResult");
            string? instruction = null;
            if (root.TryGetProperty("instructionsInfo", out var list) && list.ValueKind == JsonValueKind.Array && list.GetArrayLength() > 0)
                instruction = Read(list[0], "instructionId");
            if (status?.Length > 100 || instruction?.Length > 200) throw new JoPaccFailure(false);
            return new(id, instruction, status);
        }
        catch (JoPaccFailure) { throw; }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
        { throw new JoPaccFailure(false); }
    }
}
