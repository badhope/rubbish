using System.Text.Json.Nodes;
using System.Text.RegularExpressions;

namespace Rubbish.Client;

public sealed class AuthorDraft
{
  public string Title { get; set; } = "";
  public string Abstract { get; set; } = "";
  public string Authors { get; set; } = "";
  public string Discipline { get; set; } = "";
  public string Year { get; set; } = DateTime.Today.Year.ToString();
  public string Type { get; set; } = "paper";
  public string Track { get; set; } = "serious";
  public string Manuscript { get; set; } = "";
  public bool[] Agreements { get; } = new bool[4];
  public static readonly string[] DeclarationKeys = ["declOriginal", "declConfidential", "declCopyright", "declRules"];
  public static readonly string[] Declarations =
  [
      "本作品由我独立完成，引用他人内容已标注来源。", "作品不涉及未公开的涉密数据、他人隐私数据或侵权内容。",
        "同意本站按所选许可协议公开展示作品，并做基础校对与导出。", "我已阅读并同意《写作与发布规范》。"
  ];
  private JsonObject cloudExtra = new();
  private static readonly (string Cloud, string Api, bool List)[] OptionalFields =
  [
      ("subdiscipline","subdiscipline",false), ("articleSection","article_section",false),
        ("issuePart","issue_part",false), ("preview","preview",false), ("keywords","keywords",true),
        ("clc","jel_codes",true), ("affiliations","author_affiliations",true),
        ("correspondingAuthorEmail","corresponding_author_email",false), ("venue","venue",false),
        ("doi","doi",false), ("downloadUrl","download_url",false), ("externalUrl","external_url",false),
        ("license","license",false), ("funding","funding",false), ("authorContributions","author_contributions",false),
        ("coiStatement","coi_statement",false), ("dataAvailability","data_availability",false),
        ("publishAt","publish_at",false)
  ];
  public JsonObject Metadata()
  {
    var authors = Regex.Split(Authors, @"[,，;；、\n]+").Select(s => s.Trim()).Where(s => s.Length != 0).ToArray();
    if (string.IsNullOrWhiteSpace(Title) || authors.Length == 0 || string.IsNullOrWhiteSpace(Discipline) ||
        string.IsNullOrWhiteSpace(Abstract) || string.IsNullOrWhiteSpace(Manuscript))
      throw new InvalidDataException("请补全题名、署名、学科、摘要和正文。");
    if (!int.TryParse(Year, out var year) || year is < -3000 or > 2100) throw new InvalidDataException("年份无效。");
    if (Agreements.Any(yes => !yes)) throw new InvalidDataException("请逐项阅读并确认投稿声明。");
    if (Regex.IsMatch(Manuscript, @"TODO|TBD|待补|待填|XXX|Lorem ipsum|占位", RegexOptions.IgnoreCase))
      throw new InvalidDataException("正文还有未完成标记，请检查后再提交。");
    var result = new JsonObject
    {
      ["title"] = Title.Trim(),
      ["type"] = Type,
      ["track"] = Track,
      ["authors"] = JsonFields.ArrayOf(authors),
      ["year"] = year,
      ["discipline"] = Discipline.Trim(),
      ["abstract"] = Abstract.Trim()
    };
    foreach (var (cloud, api, list) in OptionalFields)
    {
      if (cloudExtra[cloud] is not { } field) continue;
      if (field is JsonArray array && list) result[api] = array.DeepClone();
      else if (field is JsonValue scalar && scalar.TryGetValue<string>(out var text) && !string.IsNullOrWhiteSpace(text))
        result[api] = list ? JsonFields.ArrayOf(Regex.Split(text, @"[,，;；、\n]+").Select(s => s.Trim()).Where(s => s.Length != 0)) : text.Trim();
    }
    return result;
  }

  public JsonObject ToCloud()
  {
    var value = (JsonObject)cloudExtra.DeepClone();
    value["title"] = Title; value["authors"] = Authors; value["discipline"] = Discipline;
    value["abstract"] = Abstract; value["year"] = Year; value["type"] = Type; value["paperKind"] = Track;
    for (int i = 0; i < Agreements.Length; i++) value[DeclarationKeys[i]] = Agreements[i];
    return new() { ["payload"] = value, ["body"] = Manuscript };
  }

  public static AuthorDraft FromCloud(JsonObject record)
  {
    var data = record["payload"] as JsonObject ?? new();
    var draft = FromRecord(data, record.Text("body"));
    draft.cloudExtra = (JsonObject)data.DeepClone();
    if (data.Text("paperKind") != "") draft.Track = data.Text("paperKind");
    for (int i = 0; i < DeclarationKeys.Length; i++) draft.Agreements[i] = data[DeclarationKeys[i]]?.ToString().Equals("true", StringComparison.OrdinalIgnoreCase) == true;
    return draft;
  }
  public static AuthorDraft FromRecord(JsonObject row, string manuscript) => new()
  {
    Title = row.Text("title"),
    Authors = row["authors"] is JsonArray ? string.Join("、", row.Strings("authors")) : row.Text("authors"),
    Discipline = row.Text("discipline"),
    Abstract = row.Text("abstract"),
    Year = row.Text("year") is { Length: > 0 } year ? year : DateTime.Today.Year.ToString(),
    Type = row.Text("type") is { Length: > 0 } type ? type : "paper",
    Track = row.Text("track") is { Length: > 0 } track ? track : "serious",
    Manuscript = manuscript
  };
}

public sealed class SubmissionProgress
{
  public long? Id { get; set; }
  public bool Uncertain { get; private set; }
  public long AwardedXp { get; private set; }
  private string? metadata, attachment, body;
  private bool initialOriginal;

  public async Task<long> Send(JournalClient api, long owner, AuthorDraft draft, FileInfo? file,
      FilePolicy policy, IProgress<int>? report, CancellationToken ct)
  {
    AwardedXp = 0;
    var meta = draft.Metadata();
    if (file != null) policy.Check(file);
    if (Uncertain) throw new InvalidOperationException("创建请求的结果待确认。请在「我的投稿」核对后，打开已有稿件继续。");
    if (Id == null)
    {
      await api.Write(HttpMethod.Post, "gamification/rules/ack", owner, ct: ct);
      try
      {
        // Automatic review may lock the manuscript before the POST returns.
        var payload = (JsonObject)meta.DeepClone();
        payload["body_markdown"] = draft.Manuscript;
        var created = await api.Write(HttpMethod.Post, "submissions", owner, payload, ct);
        AwardedXp = created.Id("xp_awarded");
        Id = created.Id() > 0 ? created.Id() : throw new InvalidDataException("服务没有返回稿件编号。");
      }
      catch (Exception ex) when (ex is not JournalException err || (int)err.Status >= 500)
      {
        Uncertain = true;
        throw;
      }
      metadata = meta.ToJsonString();
      body = draft.Manuscript;
      initialOriginal = true;
    }
    else if (metadata != meta.ToJsonString())
    {
      await api.Write(HttpMethod.Patch, $"submissions/{Id}", owner, meta, ct);
      metadata = meta.ToJsonString();
    }
    if (file != null)
    {
      string stamp = $"{file.FullName}|{file.Length}|{file.LastWriteTimeUtc.Ticks}";
      if (attachment != stamp)
      {
        if (initialOriginal)
        {
          if (body != draft.Manuscript)
            throw new InvalidOperationException("正文已提交，请在「我的投稿」核对原稿后再补传原文件。");
          await api.Upload($"submissions/{Id}/versions/1/file", owner, file, policy, report, ct: ct, method: HttpMethod.Put);
        }
        else
        {
          await api.Upload($"submissions/{Id}/files", owner, file, policy, report, ct: ct);
          body = null;
        }
        attachment = stamp;
      }
    }
    if (body != draft.Manuscript)
    {
      await api.Write(HttpMethod.Put, $"submissions/{Id}/markdown", owner, new JsonObject { ["content"] = draft.Manuscript }, ct);
      body = draft.Manuscript;
    }
    return Id.Value;
  }
}
