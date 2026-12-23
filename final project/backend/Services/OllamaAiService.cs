using System.Diagnostics;
using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace CampusMate.Services;

public sealed class OllamaAiService(HttpClient http, IConfiguration configuration, ILogger<OllamaAiService> logger, IHttpContextAccessor accessor)
{
    readonly string textModel = configuration["Ollama:TextModel"] ?? "gemma3:4b";
    readonly string visionModel = configuration["Ollama:VisionModel"] ?? "gemma3:4b";
    readonly string? ffmpeg = configuration["Ollama:FfmpegPath"];

    // The browser sends X-Campus-Lang; Arabic UI gets Arabic prose (JSON keys and numbers stay unchanged).
    string ReplyLanguage() => accessor.HttpContext?.Request.Headers["X-Campus-Lang"].ToString() == "ar"
        ? " Write every human-readable string value in clear Modern Standard Arabic. Keep JSON field names, fixed choice values (such as property, partial, all, new) and numbers exactly as specified, in English digits."
        : "";

    public async Task<bool> Available(CancellationToken cancellationToken = default)
    {
        try { using var response = await http.GetAsync("api/tags", cancellationToken); return response.IsSuccessStatusCode; }
        catch { return false; }
    }

    public async Task<JsonObject?> Json(string system, string prompt, IEnumerable<string>? imagePaths = null, string? videoPath = null, CancellationToken cancellationToken = default)
    {
        var images = new List<string>();
        foreach (var path in imagePaths ?? [])
            if (File.Exists(path)) images.Add(Convert.ToBase64String(await File.ReadAllBytesAsync(path, cancellationToken)));
        var temporary = new List<string>();
        try
        {
            if (!string.IsNullOrWhiteSpace(videoPath) && File.Exists(videoPath))
            {
                temporary.AddRange(await VideoFrames(videoPath, cancellationToken));
                foreach (var frame in temporary) images.Add(Convert.ToBase64String(await File.ReadAllBytesAsync(frame, cancellationToken)));
            }
            var model = images.Count > 0 ? visionModel : textModel;
            var request = new
            {
                model,
                stream = false,
                format = "json",
                options = new { temperature = .1, num_ctx = 8192 },
                messages = new object[]
                {
                    new { role = "system", content = system + ReplyLanguage() },
                    new { role = "user", content = prompt, images = images.Count == 0 ? null : images }
                }
            };
            using var response = await http.PostAsJsonAsync("api/chat", request, cancellationToken);
            if (!response.IsSuccessStatusCode)
            {
                logger.LogWarning("Ollama returned {Status}: {Body}", response.StatusCode, await response.Content.ReadAsStringAsync(cancellationToken));
                return null;
            }
            var body = await response.Content.ReadFromJsonAsync<JsonObject>(cancellationToken: cancellationToken);
            var content = body?["message"]?["content"]?.ToString();
            return string.IsNullOrWhiteSpace(content) ? null : JsonNode.Parse(content) as JsonObject;
        }
        catch (Exception error) when (error is HttpRequestException or TaskCanceledException or JsonException or InvalidOperationException)
        {
            logger.LogWarning(error, "Local Ollama analysis was unavailable.");
            return null;
        }
        finally { foreach (var file in temporary) try { File.Delete(file); } catch { } }
    }

    async Task<List<string>> VideoFrames(string videoPath, CancellationToken cancellationToken)
    {
        var executable = !string.IsNullOrWhiteSpace(ffmpeg) ? ffmpeg : "ffmpeg";
        var folder = Path.Combine(Path.GetTempPath(), "campusmate-ai-" + Guid.NewGuid().ToString("N"));
        Directory.CreateDirectory(folder);
        var pattern = Path.Combine(folder, "frame-%02d.jpg");
        try
        {
            var start = new ProcessStartInfo(executable!, $"-hide_banner -loglevel error -i \"{videoPath}\" -vf \"fps=1/5,scale='min(1024,iw)':-2\" -frames:v 6 -q:v 3 \"{pattern}\"")
            { UseShellExecute = false, CreateNoWindow = true, RedirectStandardError = true };
            using var process = Process.Start(start); if (process is null) return [];
            await process.WaitForExitAsync(cancellationToken);
            return process.ExitCode == 0 ? Directory.GetFiles(folder, "frame-*.jpg").OrderBy(x => x).ToList() : [];
        }
        catch (Exception error) when (error is System.ComponentModel.Win32Exception or InvalidOperationException)
        {
            logger.LogWarning(error, "FFmpeg is unavailable; video frames were not analyzed.");
            return [];
        }
    }
}
