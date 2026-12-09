using System.Diagnostics;
using System.Text.Json;
using CampusMate.Infrastructure;

namespace CampusMate.Services;

public sealed record FaceObservation(float[]? Embedding, double Yaw, double Width, string? Error);

public sealed class FaceEngine(IWebHostEnvironment environment, IConfiguration configuration)
{
    static readonly SemaphoreSlim Workers = new(2);
    string Python => configuration["FaceLogin:PythonPath"] ?? "python";
    string Script => Path.Combine(environment.ContentRootPath, "Infrastructure", "face_worker.py");
    public bool Ready => File.Exists(Python) && File.Exists(Script)
        && Directory.Exists(Path.Combine(environment.ContentRootPath, "App_Data", "face-python", "cv2"))
        && File.Exists(Path.Combine(environment.ContentRootPath, "App_Data", "face-models", "sface.onnx"))
        && File.Exists(Path.Combine(environment.ContentRootPath, "App_Data", "face-models", "yunet.onnx"));

    public async Task<FaceObservation> Analyze(string image, CancellationToken cancellationToken)
    {
        if (!Ready) throw new DomainException(503, "Face login is not configured on this server.");
        if (image.Length is < 100 or > 300_000) throw new DomainException(400, "Invalid camera frame.");
        await Workers.WaitAsync(cancellationToken);
        try
        {
            var start = new ProcessStartInfo(Python)
            {
                RedirectStandardInput = true, RedirectStandardOutput = true, RedirectStandardError = true,
                UseShellExecute = false, CreateNoWindow = true
            };
            start.ArgumentList.Add(Script);
            start.Environment["PYTHONPATH"] = Path.Combine(environment.ContentRootPath, "App_Data", "face-python");
            start.Environment["OPENCV_IO_MAX_IMAGE_PIXELS"] = "1000000";
            using var process = Process.Start(start) ?? throw new DomainException(503, "Face service is unavailable.");
            using var timeout = CancellationTokenSource.CreateLinkedTokenSource(cancellationToken);
            timeout.CancelAfter(TimeSpan.FromSeconds(15));
            try
            {
                var output = process.StandardOutput.ReadToEndAsync(timeout.Token);
                var errors = process.StandardError.ReadToEndAsync(timeout.Token);
                await process.StandardInput.WriteAsync(JsonSerializer.Serialize(new { image }));
                process.StandardInput.Close();
                await process.WaitForExitAsync(timeout.Token);
                await errors;
                if (process.ExitCode != 0) throw new DomainException(503, "Face service is unavailable.");
                return JsonSerializer.Deserialize<FaceObservation>(await output, new JsonSerializerOptions { PropertyNameCaseInsensitive = true })
                    ?? throw new DomainException(503, "Face service is unavailable.");
            }
            catch
            {
                if (!process.HasExited) process.Kill(entireProcessTree: true);
                throw;
            }
        }
        finally { Workers.Release(); }
    }
}
