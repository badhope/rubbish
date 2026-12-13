using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.Windows.Storage.Pickers;
using Rubbish.Client;
using System.Text.Json.Nodes;
using Windows.ApplicationModel.DataTransfer;
using Windows.Storage;

namespace Rubbish.Desktop;

internal sealed class AuthorPage : DeskPage
{
  private readonly StackPanel frame = Ui.Column(12), form = Ui.Column(12), records = Ui.Column(8);
  private readonly TextBox title = Ui.Field("题名"), authors = Ui.Field("作者署名（多人用顿号分隔）"),
      discipline = Ui.Field("学科"), year = Ui.Field("年份"), summary = Ui.Field("作者摘要", true, 90), body = Ui.Field("正文", true, 185);
  private readonly ComboBox type = Ui.Choices("作品类型", [new("paper", "论文"), new("book", "书籍"), new("dataset", "数据集"), new("tutorial", "教程")]);
  private readonly ComboBox track = Ui.Choices("论文类别", [new("serious", "实证研究"), new("absurd", "荒诞写作")]);
  private readonly TextBlock fileName = Ui.Text("拖入一份稿件，或选择本地文件。"), recordTitle = Ui.Text("新投稿", 22, true);
  private readonly ProgressBar transfer = new() { Minimum = 0, Maximum = 100, Visibility = Visibility.Collapsed };
  private readonly CheckBox[] confirmations = AuthorDraft.Declarations.Select(x => new CheckBox { Content = Ui.Text(x), HorizontalAlignment = HorizontalAlignment.Stretch }).ToArray();
  private AuthorDraft draft = new();
  private SubmissionProgress progress = new();
  private FileInfo? attachment;
  private FilePolicy? policy;
  private string recordStatus = "";
  private int recordsPage = 1;
  private readonly TextBox revisionNote = Ui.Field("修改说明", true, 58);
  private readonly StackPanel revision = Ui.Column(8);
  private bool dirty;

  internal AuthorPage(MainWindow shell) : base(shell)
  {
    frame.MaxWidth = 850; frame.HorizontalAlignment = HorizontalAlignment.Left;
    frame.Children.Add(Ui.Text("投稿工作台", 29, true));
    var tabs = Ui.Row();
    tabs.Children.Add(Action("撰写", () => { ShowForm(true); return Task.CompletedTask; }));
    tabs.Children.Add(Action("我的投稿", Records));
    frame.Children.Add(tabs); frame.Children.Add(records); frame.Children.Add(form);
    form.Children.Add(recordTitle);
    foreach (var item in new UIElement[] { title, authors, discipline, year, type, track, summary }) form.Children.Add(item);
    var drop = Ui.Column(6); drop.Padding = new Thickness(14); drop.Children.Add(fileName);
    var files = Ui.Row();
    files.Children.Add(Action("选择文件", Pick));
    files.Children.Add(Action("移除所选文件", () => { attachment = null; fileName.Text = "拖入一份稿件，或选择本地文件。"; return Task.CompletedTask; }));
    drop.Children.Add(files);
    var target = new Border { BorderThickness = new Thickness(1), CornerRadius = new CornerRadius(6), Child = drop, AllowDrop = true };
    target.SetValue(Border.BorderBrushProperty, Application.Current.Resources["JournalRule"]);
    target.DragOver += (_, e) => { e.AcceptedOperation = e.DataView.Contains(StandardDataFormats.StorageItems) ? DataPackageOperation.Copy : DataPackageOperation.None; };
    target.Drop += async (_, e) =>
    {
      var deferral = e.GetDeferral();
      try
      {
        await Run(async () =>
        {
          if (!e.DataView.Contains(StandardDataFormats.StorageItems)) return;
          var items = await e.DataView.GetStorageItemsAsync();
          if (items.Count != 1 || items[0] is not StorageFile f || string.IsNullOrWhiteSpace(f.Path)) throw new InvalidDataException("请一次拖入一份本地稿件。");
          await SelectFile(f.Path);
        });
      }
      finally { deferral.Complete(); }
    };
    form.Children.Add(target); form.Children.Add(transfer);
    form.Children.Add(Action("从所选文件识别正文", async () =>
    {
      if (attachment == null) throw new InvalidDataException("请先选择文件。");
      if (body.Text.Length > 0 && !await Shell.Confirm("替换正文？", "识别结果将覆盖当前正文。", "替换")) return;
      var converted = await WithProgress(pr => Api.Upload("submissions/convert-preview", Owner, attachment, policy!, pr, ct: Ct));
      var markdown = converted.Text("markdown");
      if (string.IsNullOrWhiteSpace(markdown)) throw new InvalidDataException("未能从文件识别出正文，可直接粘贴正文。");
      body.Text = markdown;
    }));
    form.Children.Add(body);
    form.Children.Add(new HyperlinkButton { Content = "阅读写作与发布规范", NavigateUri = new("https://rubbish.argjiemi.cn/guide") });
    foreach (var check in confirmations) form.Children.Add(check);
    var drafts = Ui.Row(); drafts.Children.Add(Action("保存云草稿", SaveDraft)); drafts.Children.Add(Action("读取云草稿", RestoreDraft)); form.Children.Add(drafts);
    form.Children.Add(Action("提交稿件", Send, true));
    revision.Children.Add(revisionNote);
    revision.Children.Add(Action("正式提交修改稿", SubmitRevision));
    form.Children.Add(revision);
    foreach (var field in new[] { title, authors, discipline, year, summary, body }) field.TextChanged += (_, _) => dirty = true;
    type.SelectionChanged += (_, _) => dirty = true; track.SelectionChanged += (_, _) => dirty = true;
    foreach (var c in confirmations) { c.Checked += (_, _) => dirty = true; c.Unchecked += (_, _) => dirty = true; }
    form.Children.Add(Action("另写一篇", async () =>
    {
      if (dirty && !await Shell.Confirm("开始新稿？", "当前未保存的编辑将被替换。", "开始新稿")) return;
      Fill(new AuthorDraft(), null, "");
    }));
    Content = Ui.Scroll(frame);
    Fill(draft, null, ""); ShowForm(true);
  }

  private async Task<FilePolicy> Policy() => policy ??= FilePolicy.From(await Api.Get("capabilities", Ct, Owner));

  private void ShowForm(bool show)
  {
    form.Visibility = show ? Visibility.Visible : Visibility.Collapsed;
    records.Visibility = show ? Visibility.Collapsed : Visibility.Visible;
  }
  private void Collect()
  {
    draft.Title = title.Text; draft.Authors = authors.Text; draft.Abstract = summary.Text; draft.Discipline = discipline.Text;
    draft.Year = year.Text; draft.Manuscript = body.Text; draft.Type = Ui.Key(type); draft.Track = Ui.Key(track);
    for (int i = 0; i < confirmations.Length; i++) draft.Agreements[i] = confirmations[i].IsChecked == true;
  }
  private void Fill(AuthorDraft data, long? id, string status)
  {
    draft = data; progress = new() { Id = id }; recordStatus = status; attachment = null;
    title.Text = draft.Title; authors.Text = draft.Authors; summary.Text = draft.Abstract; discipline.Text = draft.Discipline;
    year.Text = draft.Year; body.Text = draft.Manuscript; Ui.Select(type, draft.Type); Ui.Select(track, draft.Track);
    for (int i = 0; i < confirmations.Length; i++) confirmations[i].IsChecked = draft.Agreements[i];
    recordTitle.Text = id.HasValue ? $"编辑稿件 #{id}" : "新投稿";
    revision.Visibility = status is "minor_revision" or "major_revision" or "rework_requested" ? Visibility.Visible : Visibility.Collapsed;
    revisionNote.Text = ""; fileName.Text = "拖入一份稿件，或选择本地文件。"; dirty = false;
  }
  private async Task Pick()
  {
    var picker = new FileOpenPicker(Shell.AppWindow.Id);
    foreach (var ext in (await Policy()).Extensions) picker.FileTypeFilter.Add("." + ext.TrimStart('.'));
    var chosen = await picker.PickSingleFileAsync();
    if (chosen != null) await SelectFile(chosen.Path);
  }
  private async Task SelectFile(string path)
  {
    var file = new FileInfo(path);
    (await Policy()).Check(file);
    attachment = file; fileName.Text = $"{file.Name}  ·  {file.Length / 1024.0:N0} KiB"; dirty = true;
  }
  private async Task<T> WithProgress<T>(Func<IProgress<int>, Task<T>> work)
  {
    transfer.Value = 0; transfer.Visibility = Visibility.Visible;
    try { return await work(new Progress<int>(pct => transfer.Value = pct)); }
    finally { transfer.Visibility = Visibility.Collapsed; }
  }
  private async Task SaveDraft()
  {
    Collect();
    await Api.Write(HttpMethod.Put, "submissions/draft", Owner, draft.ToCloud(), Ct);
    dirty = false; Message("云草稿已保存。");
  }
  private async Task RestoreDraft()
  {
    var data = (await Api.Get("submissions/draft", Ct, Owner))["draft"] as JsonObject;
    if (data == null) { Message("没有已保存的云草稿。"); return; }
    if ((dirty || progress.Id.HasValue) && !await Shell.Confirm("打开云草稿？", "当前编辑内容将替换为云端版本。", "打开")) return;
    Fill(AuthorDraft.FromCloud(data), null, "");
  }
  private async Task Send()
  {
    Collect(); draft.Metadata(); var rules = await Policy();
    if (!await Shell.Confirm(progress.Id == null ? "提交新稿件？" : $"保存到稿件 #{progress.Id}？", draft.Title, "确认提交")) return;
    IsEnabled = false;
    try
    {
      var id = await WithProgress(pr => progress.Send(Api, Owner, draft, attachment, rules, pr, Ct));
      dirty = false; recordTitle.Text = $"编辑稿件 #{id}"; Message(progress.AwardedXp > 0
        ? $"已保存稿件 #{id}。+{progress.AwardedXp} 经验，感谢你分享作品。"
        : $"稿件 #{id} 已保存。");
    }
    finally
    {
      if (progress.Id != null) recordTitle.Text = $"编辑稿件 #{progress.Id}";
      IsEnabled = true;
    }
  }
  private async Task SubmitRevision()
  {
    if (progress.Id is not long id || recordStatus is not ("minor_revision" or "major_revision" or "rework_requested")) return;
    if (dirty) { Message("请先用「提交稿件」保存当前正文，再正式提交修改稿。"); return; }
    if (!await Shell.Confirm("正式提交修改稿？", title.Text, "提交修改稿")) return;
    await Api.Write(HttpMethod.Post, $"submissions/{id}/resubmit", Owner, new JsonObject { ["note"] = revisionNote.Text.Trim() }, Ct);
    revision.Visibility = Visibility.Collapsed; await Records(); Message("修改稿已提交。");
  }
  private async Task Records()
  {
    var data = await Api.Get($"submissions/me?page={recordsPage}&page_size=25", Ct, Owner);
    records.Children.Clear(); ShowForm(false);
    foreach (var row in data.Rows("data"))
    {
      long id = row.Id(); var status = row.Text("status");
      records.Children.Add(Ui.Text(row.Text("title"), 18, true)); records.Children.Add(Ui.Text($"#{id} · {Ui.State(status)}"));
      if (status is "pending" or "minor_revision" or "major_revision" or "rework_requested")
        records.Children.Add(Action("打开稿件", async () =>
        {
          if (dirty && !await Shell.Confirm("切换稿件？", "当前未保存的编辑将被替换。", "打开")) return;
          var details = await Api.Get($"submissions/{id}", Ct, Owner);
          var md = await Api.Get($"submissions/{id}/markdown", Ct, Owner);
          Fill(AuthorDraft.FromRecord(details, md.Text("content")), id, status); ShowForm(true);
        }));
    }
    if (!data.Rows("data").Any()) records.Children.Add(Ui.Text("当前账号还没有投稿。"));
    var nav = Ui.Row();
    if (recordsPage > 1) nav.Children.Add(Action("上一页", async () => { recordsPage--; await Records(); }));
    if (recordsPage < data["meta"].Id("total_pages")) nav.Children.Add(Action("下一页", async () => { recordsPage++; await Records(); }));
    records.Children.Add(nav);
  }
}
