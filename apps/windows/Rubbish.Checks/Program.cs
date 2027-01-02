using System.Net;
using System.Text;
using System.Text.Json.Nodes;
using Rubbish.Client;

namespace Rubbish.Checks;

internal sealed class MemorySession : ISessionStore
{
  internal Session? Current { get; set; }
  public Task<Session?> LoadAsync() => Task.FromResult(Current);
  public Task SaveAsync(Session? value) { Current = value; return Task.CompletedTask; }
}

internal sealed class RecordingHandler(Func<HttpRequestMessage, HttpResponseMessage> send) : HttpMessageHandler
{
  protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage msg, CancellationToken ct) =>
      Task.FromResult(send(msg));
}

internal static class Program
{
  internal static void Check(bool ok, string message)
  {
    if (!ok) throw new InvalidOperationException(message);
  }

  internal static AuthorDraft Draft()
  {
    var draft = AuthorDraft.FromCloud(new JsonObject
    {
      ["payload"] = new JsonObject
      {
        ["title"] = "测站观测研究",
        ["authors"] = "测试作者",
        ["discipline"] = "地理",
        ["abstract"] = "一份测站观测记录的摘要。",
        ["keywords"] = "观测、测站",
        ["authorContributions"] = "收集测站数据",
        ["license"] = "CC BY 4.0",
        ["paperKind"] = "serious"
      },
      ["body"] = "各测站的读数记录在同一张观测表中。"
    });
    Array.Fill(draft.Agreements, true);
    return draft;
  }

  internal static JsonObject ReportDraft()
  {
    var dims = new JsonObject();
    foreach (var criterion in ReviewRubric.Academic)
      dims[criterion.Key] = new JsonObject { ["score"] = 93, ["reason"] = "材料充分" };
    return new()
    {
      ["dimensions"] = dims,
      ["track"] = "academic",
      ["recommendation"] = "accept",
      ["comments_to_author"] = "描述与测站记录一致。",
      ["is_anonymous"] = true
    };
  }

  private static HttpResponseMessage Response(HttpStatusCode status, string body = "{}") =>
      new(status) { Content = new StringContent(body, Encoding.UTF8, "application/json") };

  private static async Task Main(string[] args)
  {
    if (args is [var uri]) { await Site.Run(new Uri(uri)); return; }
    var draft = Draft();
    Check(draft.Metadata().Strings("keywords").Length == 2 && draft.Metadata().Text("author_contributions") == "收集测站数据", "rich web draft fields");
    var report = ReportDraft();
    Check(ReviewRubric.Report(report)["scores"].Text("grade") == "T1", "normal rubric");
    report["dimensions"]!["integrity"]!["score"] = 0;
    Check(ReviewRubric.Report(report)["scores"].Id("score") == 0, "integrity limit");
    var store = new MemorySession { Current = new Session { UserId = 7, Username = "fixture", Access = "local", Refresh = "local" } };
    int created = 0, uploads = 0, bodies = 0, profiles = 0;
    using var handler = new RecordingHandler(req =>
    {
      var path = req.RequestUri!.AbsolutePath;
      if (path == "/api/me/profile") return Response(++profiles < 3 ? HttpStatusCode.GatewayTimeout : HttpStatusCode.OK);
      if (path == "/api/submissions")
      {
        created++;
        var payload = JsonNode.Parse(req.Content!.ReadAsStringAsync().GetAwaiter().GetResult());
        Check(payload.Text("body_markdown") == draft.Manuscript, "missing text before automatic review");
        return Response(HttpStatusCode.Created, "{\"id\":49,\"status\":\"under_review\"}");
      }
      if (path == "/api/submissions/49/versions/1/file")
      {
        Check(req.Method == HttpMethod.Put, "original must be attached to the first version");
        return Response(++uploads == 1 ? HttpStatusCode.ServiceUnavailable : HttpStatusCode.OK);
      }
      if (path == "/api/submissions/49/markdown") bodies++;
      return Response(HttpStatusCode.OK);
    });
    using var http = new HttpClient(handler);
    var api = new JournalClient(http, new Uri("http://localhost/api/"), store);
    await api.InitializeAsync();
    await api.Profile();
    Check(profiles == 3, "profile retries");
    var file = new FileInfo(Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".md"));
    try
    {
      await File.WriteAllTextAsync(file.FullName, draft.Manuscript);
      var rules = new FilePolicy(2048, [".md"]);
      var progress = new SubmissionProgress();
      try { await progress.Send(api, 7, draft, file, rules, null, default); throw new Exception("Expected rejected attachment"); }
      catch (JournalException ex) when (ex.Status == HttpStatusCode.ServiceUnavailable) { }
      var result = await progress.Send(api, 7, draft, file, rules, null, default);
      Check(result == 49 && created == 1 && uploads == 2 && bodies == 0, "retry uploaded to the same submission");
      try { await api.Write(HttpMethod.Post, "submissions", 17); throw new Exception("Expected account mismatch"); }
      catch (JournalException ex) when (ex.Status == HttpStatusCode.Unauthorized) { }
      Check(created == 1, "account mismatch sent a write");
      int attempts = 0;
      using var uncertainHttp = new HttpClient(new RecordingHandler(req =>
      {
        if (req.RequestUri!.AbsolutePath == "/api/submissions") { attempts++; return Response(HttpStatusCode.BadGateway); }
        return Response(HttpStatusCode.OK);
      }));
      var other = new JournalClient(uncertainHttp, new("http://localhost/api/"), store);
      await other.InitializeAsync();
      var pending = new SubmissionProgress();
      try { await pending.Send(other, 7, draft, null, rules, null, default); } catch (JournalException) { }
      try { await pending.Send(other, 7, draft, null, rules, null, default); } catch (InvalidOperationException) { }
      Check(pending.Uncertain && attempts == 1, "uncertain create was replayed");
    }
    finally { file.Delete(); }
    Console.WriteLine("PASS metadata, review rubric, profile retry, upload resume, account isolation and ambiguous create");
  }
}
