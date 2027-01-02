using System.Text.Json.Nodes;
using Rubbish.Client;

namespace Rubbish.Checks;

internal static class Site
{
  internal static async Task Run(Uri root)
  {
    if (root.Scheme != "http" || root.Host != "127.0.0.1" || root.AbsolutePath != "/api/")
      throw new ArgumentException("A private loopback test fixture is required.");
    string password = Environment.GetEnvironmentVariable("RUBBISH_DESKTOP_FIXTURE_PASSWORD") ?? throw new ArgumentException("Missing fixture");
    using var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false }) { BaseAddress = root };
    var author = new JournalClient(http, root, new MemorySession());
    const string email = "desktop-author@example.com";
    string code = Environment.GetEnvironmentVariable("RUBBISH_DESKTOP_FIXTURE_CODE") ?? throw new ArgumentException("Missing email fixture");
    await author.RequestEmailLoginCode(email);
    try { await author.RequestEmailLoginCode(email); throw new InvalidOperationException("Expected a resend limit"); }
    catch (JournalException ex) when (ex.Status == System.Net.HttpStatusCode.TooManyRequests) { }
    try { await author.LoginWithEmailCode(email, "999999"); throw new InvalidOperationException("Expected a rejected code"); }
    catch (JournalException ex) when (ex.Status == System.Net.HttpStatusCode.Unauthorized) { }
    Program.Check(author.Account == null, "rejected code created a session");
    var pending = await author.LoginWithEmailCode(email, code);
    var factor = Environment.GetEnvironmentVariable("RUBBISH_DESKTOP_FIXTURE_FACTOR");
    if (!string.IsNullOrEmpty(factor))
    {
      Program.Check(!string.IsNullOrEmpty(pending) && author.Account == null, "second factor is required before opening a session");
      await author.VerifyFactor(pending!, factor);
    }
    else Program.Check(pending == null, "unexpected second factor challenge");
    Program.Check(author.Account?.Username == "desktop_author", "passwordless email sign-in");
    async Task<JournalClient> Connect(string identifier)
    {
      var api = new JournalClient(http, root, new MemorySession());
      Program.Check(await api.Login(identifier, password) is null && api.Account != null, "password sign-in");
      return api;
    }
    var reviewer = await Connect("desktop-reviewer@example.com");
    var editor = await Connect("desktop_editor");
    var au = author.Account!.UserId;
    var rv = reviewer.Account!.UserId;
    var ed = editor.Account!.UserId;
    Program.Check((await author.Profile()).Text("username") == "desktop_author", "shared profile");
    var catalog = await author.Catalog("观测", "", 1);
    var paper = catalog.Papers.Single(p => p.Title == "桌面端观测样本");
    var list = await author.Write(HttpMethod.Post, "reading-lists", au, new JsonObject { ["name"] = "采样记录", ["visibility"] = "private" });
    var listPath = "reading-lists/" + list.Id();
    await author.Write(HttpMethod.Post, listPath + "/items", au, new JsonObject { ["resource_id"] = paper.Id });
        var savedList = await author.Get(listPath, owner: au);
        Program.Check(savedList.Rows("items").Any(item => item["resource"].Id() == paper.Id), "cloud reading list");
    await author.Write(HttpMethod.Delete, $"{listPath}/items/{paper.Id}", au);
        var emptyList = await author.Get(listPath, owner: au);
        Program.Check(!emptyList.Rows("items").Any(), "removing a paper from its cloud list");
    var draft = Program.Draft();
    await author.Write(HttpMethod.Put, "submissions/draft", au, draft.ToCloud());
    var restored = AuthorDraft.FromCloud((await author.Get("submissions/draft", owner: au))["draft"]!.AsObject());
    Program.Check(restored.Manuscript == draft.Manuscript && restored.Metadata().Strings("keywords").Length == 2, "author draft round trip");
    var policy = FilePolicy.From(await author.Get("capabilities", owner: au));
    var file = new FileInfo(Path.Combine(Path.GetTempPath(), Guid.NewGuid() + ".md"));
    const string source = "原文件与作者定稿不同。";
    long id;
    try
    {
      await File.WriteAllTextAsync(file.FullName, source);
      var upload = new SubmissionProgress();
      id = await upload.Send(author, au, restored, file, policy, null, default);
      Program.Check(id > 0 && id == await upload.Send(author, au, restored, file, policy, null, default), "same draft and attachment");
    }
    finally { file.Delete(); }
    var entry = await editor.Get($"submissions/{id}", owner: ed);
    Program.Check(entry.Text("title") == draft.Title && entry.Strings("keywords").Length == 2, "received manuscript");
    Program.Check(entry.Text("status") == "under_review", "automatic assignment");
    // The background Word rebuild can add a title, abstract and declarations to
    // the reading copy. Compare the exact author text to the immutable v1 snapshot.
    var snapshot = await author.Get($"submissions/{id}/versions/1/diff", owner: au);
    var additions = snapshot.Strings("body_diff").Where(line => line.StartsWith('+') && !line.StartsWith("+++ "));
    Program.Check(additions.SequenceEqual(new[] { "+" + draft.Manuscript }), "exact submitted text in v1");
    var reading = (await author.Get($"submissions/{id}/markdown", owner: au)).Text("content");
    Program.Check(reading.Split('\n').Count(line => line.Trim() == draft.Manuscript) == 1 &&
      !reading.Contains(source), "reading copy keeps the final paragraph once");
    using var original = new MemoryStream();
    await author.Download($"submissions/{id}/versions/1/file", original, default, au);
    Program.Check(original.ToArray().SequenceEqual(System.Text.Encoding.UTF8.GetBytes(source)), "unaltered original file");
    var invitations = await reviewer.Get("review/assignments/me", owner: rv);
    var invite = invitations.Rows("data").Single(item => item.Id("submission_id") == id);
    Program.Check(invite.Text("status") == "pending" && invite.Id("reviewer_id") == rv, "one automatic invitation");
    var path = "review/assignments/" + invite.Id();
    var blind = await reviewer.Get(path + "/submission", owner: rv);
    Program.Check(blind.Text("manuscript_body").Contains(draft.Manuscript) && !blind.Text("manuscript_body").Contains(source) && !blind.Strings("authors").Contains("测试作者"), "blind manuscript");
    await reviewer.Write(HttpMethod.Post, path + "/accept", rv);
    var rating = Program.ReportDraft();
    await reviewer.Write(HttpMethod.Put, path + "/draft", rv, new JsonObject { ["payload"] = rating.DeepClone() });
    var loaded = (await reviewer.Get(path + "/draft", owner: rv))["payload"]!.AsObject();
    Program.Check(loaded.Text("comments_to_author") == rating.Text("comments_to_author"), "review draft");
    await reviewer.Write(HttpMethod.Post, path + "/submit", rv, ReviewRubric.Report(loaded));
    Program.Check((await reviewer.Get(path, owner: rv)).Text("status") == "completed", "review submission");
    await reviewer.Logout();
    Program.Check(reviewer.Account == null, "sign-out");
    Console.WriteLine("PASS real backend: email send, resend limit, wrong and valid codes, password with email or username, catalog, cloud list, draft, manuscript upload, blind review and report");
  }
}
