using System.Net;
using System.Net.Http.Headers;
using System.Text.Json.Nodes;

namespace Rubbish.Client;

public sealed partial class JournalClient
{
  public async Task<JsonObject> Upload(string path, long owner, FileInfo file, FilePolicy policy,
      IProgress<int>? progress = null, string? note = null, CancellationToken ct = default, HttpMethod? method = null)
  {
    policy.Check(file);
    using var data = new MultipartFormDataContent();
    var stream = file.OpenRead();
    var fileContent = new UploadContent(stream, progress);
    fileContent.Headers.ContentType = new MediaTypeHeaderValue("application/octet-stream");
    data.Add(fileContent, "file", file.Name);
    if (!string.IsNullOrWhiteSpace(note)) data.Add(new StringContent(note.Trim()), "note");
    return Decode(await SendWrite(method ?? HttpMethod.Post, path, owner, data, 180, ct));
  }

  private sealed class UploadContent(FileStream stream, IProgress<int>? progress) : HttpContent
  {
    protected override bool TryComputeLength(out long length) { length = stream.Length; return true; }
    protected override Task SerializeToStreamAsync(Stream target, TransportContext? context) =>
        SerializeToStreamAsync(target, context, CancellationToken.None);
    protected override async Task SerializeToStreamAsync(Stream target, TransportContext? context, CancellationToken ct)
    {
      var buffer = new byte[64 * 1024];
      long total = 0;
      int reported = -1, count;
      while ((count = await stream.ReadAsync(buffer, ct)) != 0)
      {
        await target.WriteAsync(buffer.AsMemory(0, count), ct);
        total += count;
        int pct = (int)(100 * total / stream.Length);
        if (pct != reported) { progress?.Report(pct); reported = pct; }
      }
    }
    protected override void Dispose(bool disposing) { if (disposing) stream.Dispose(); base.Dispose(disposing); }
  }

  // The caller owns the destination stream. Auth is attached only to the journal's API.
  public async Task<string> Download(string path, Stream destination, CancellationToken ct, long? owner = null)
  {
    var epoch = Volatile.Read(ref generation);
    var prior = session;
    EnsureOwner(epoch, owner);
    using var budget = CancellationTokenSource.CreateLinkedTokenSource(ct);
    budget.CancelAfter(TimeSpan.FromMinutes(3));
    Uri address = Address(path);
    bool redirected = false, refreshed = false;
    while (true)
    {
      using var request = new HttpRequestMessage(HttpMethod.Get, address);
      if (!redirected && prior != null) request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", prior.Access);
      using var res = await http.SendAsync(request, HttpCompletionOption.ResponseHeadersRead, budget.Token);
      if (!redirected && !refreshed && res.StatusCode == HttpStatusCode.Unauthorized && prior != null)
      {
        refreshed = true;
        await Refresh(prior, epoch, budget.Token);
        prior = session;
        continue;
      }
      if ((int)res.StatusCode is 301 or 302 or 303 or 307 or 308)
      {
        var location = res.Headers.Location;
        if (redirected || location == null || !Uri.TryCreate(address, location, out var next) ||
            next.Scheme != Uri.UriSchemeHttps || next.UserInfo.Length != 0)
          throw new InvalidDataException("文件下载地址无效，请重新打开。");
        address = next;
        redirected = true;
        continue;
      }
      await CheckAsync(res, budget.Token);
      EnsureOwner(epoch, owner);
      await res.Content.CopyToAsync(destination, budget.Token);
      EnsureOwner(epoch, owner);
      string? name = res.Content.Headers.ContentDisposition?.FileNameStar ?? res.Content.Headers.ContentDisposition?.FileName;
      return string.IsNullOrWhiteSpace(name) ? res.Content.Headers.ContentType?.MediaType switch
      {
        "application/pdf" => "稿件.pdf",
        "application/vnd.openxmlformats-officedocument.wordprocessingml.document" => "稿件.docx",
        "text/markdown" => "稿件.md",
        _ => "稿件.bin"
      } : Path.GetFileName(name.Trim('"'));
    }
  }
}
