using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Rubbish.Client;
using System.Text.Json.Nodes;

namespace Rubbish.Desktop;

internal sealed class ReviewPage : DeskPage
{
  private readonly Grid split = new() { ColumnSpacing = 16, RowSpacing = 10 };
  private readonly StackPanel manuscript = Ui.Column(12), editor = Ui.Column(12);
  private readonly ComboBox tasks = new() { HorizontalAlignment = HorizontalAlignment.Stretch, PlaceholderText = "选择审稿任务" };
  private readonly TextBlock status = Ui.Text(""), saved = Ui.Text("", 12);
  private readonly ScrollViewer paperScroll, formScroll;
  private readonly Button previous, next;
  private readonly SemaphoreSlim saving = new(1);
  private CancellationTokenSource? debounce;
  private JsonObject? draft, paper;
  private long assignment;
  private int page = 1, revision, savedRevision;
  private bool loadingControls, changing, accepted;
  private string taskTitle = "";
  internal bool HasPending => accepted && revision != savedRevision;

  internal ReviewPage(MainWindow shell) : base(shell)
  {
    var outer = new Grid { RowSpacing = 10 };
    outer.RowDefinitions.Add(new() { Height = GridLength.Auto }); outer.RowDefinitions.Add(new());
    var top = Ui.Column(8); top.Children.Add(Ui.Text("审稿工作台", 29, true));
    Ui.Name(tasks, "审稿任务"); top.Children.Add(tasks);
    var bar = Ui.Row(); bar.Children.Add(Action("刷新任务", ListTasks));
    previous = Action("上一页", async () => { page--; await ListTasks(); });
    next = Action("下一页", async () => { page++; await ListTasks(); });
    bar.Children.Add(previous); bar.Children.Add(next); top.Children.Add(bar); top.Children.Add(status); outer.Children.Add(top);
    split.ColumnDefinitions.Add(new()); split.ColumnDefinitions.Add(new()); split.RowDefinitions.Add(new()); split.RowDefinitions.Add(new() { Height = new(0) });
    paperScroll = Ui.Scroll(manuscript); formScroll = Ui.Scroll(editor);
    split.Children.Add(paperScroll); split.Children.Add(formScroll);
    Grid.SetRow(split, 1); outer.Children.Add(split); Content = outer;
    SizeChanged += (_, _) => Fit();
    tasks.SelectionChanged += async (_, _) => { if (!changing && tasks.SelectedItem is Choice item) await Run(() => Select(long.Parse(item.Key))); };
    _ = Run(ListTasks);
  }

  private void Fit()
  {
    bool wide = ActualWidth >= 710;
    split.ColumnDefinitions[1].Width = wide ? new(1, GridUnitType.Star) : new(0);
    split.RowDefinitions[0].Height = wide ? new(1, GridUnitType.Star) : new(.85, GridUnitType.Star);
    split.RowDefinitions[1].Height = wide ? new(0) : new(1, GridUnitType.Star);
    Grid.SetColumn(formScroll, wide ? 1 : 0); Grid.SetRow(formScroll, wide ? 0 : 1);
  }
  private async Task ListTasks()
  {
    await Flush();
    var data = await Api.Get($"review/assignments/me?page={page}&page_size=30", Ct, Owner);
    var choices = data.Rows("data").Select(t => new Choice(t.Id().ToString(), t.Text("submission_title") + "  ·  " + Ui.State(t.Text("status")))).ToArray();
    changing = true;
    try
    {
      tasks.ItemsSource = choices; tasks.SelectedItem = choices.FirstOrDefault(c => c.Key == assignment.ToString()) ?? choices.FirstOrDefault();
      previous.IsEnabled = page > 1; next.IsEnabled = page < data["meta"].Id("total_pages");
    }
    finally { changing = false; }
    if (tasks.SelectedItem is Choice item) await Select(long.Parse(item.Key));
    else
    {
      assignment = 0; accepted = false; draft = null; paper = null; manuscript.Children.Clear(); editor.Children.Clear();
      status.Text = "当前没有分配给你的审稿任务。";
    }
  }
  private async Task Select(long id)
  {
    tasks.IsEnabled = formScroll.IsEnabled = false;
    try
    {
      await Flush();
      var task = await Api.Get($"review/assignments/{id}", Ct, Owner);
      if (task.Id("reviewer_id") != Owner) throw new InvalidDataException("此任务属于其他账号。");
      string state = task.Text("status");
      var source = state is "accepted" or "pending" or "completed" ? await Api.Get($"review/assignments/{id}/submission", Ct, Owner) : null;
      var cloud = state == "accepted" ? (await Api.Get($"review/assignments/{id}/draft", Ct, Owner))["payload"] as JsonObject : null;
      assignment = id; taskTitle = task.Text("submission_title"); accepted = state == "accepted"; paper = source;
      revision = savedRevision = 0; draft = accepted ? cloud ?? new JsonObject
      {
        ["track"] = source.Text("track") == "absurd" ? "absurd" : "academic",
        ["dimensions"] = new JsonObject(),
        ["is_anonymous"] = true
      } : null;
      status.Text = $"任务 #{id} · {Ui.State(state)}";
      manuscript.Children.Clear(); editor.Children.Clear();
      if (paper != null)
      {
        manuscript.Children.Add(Ui.Text(taskTitle, 22, true));
        manuscript.Children.Add(Action("在独立窗口阅读", () => { var box = Ui.Column(12); FillManuscript(box); Shell.NewDocument(taskTitle, box); return Task.CompletedTask; }));
        FillManuscript(manuscript);
      }
      if (state == "pending")
      {
        editor.Children.Add(Action("接受邀请", () => Decision("accept", "接受邀请"), true));
        editor.Children.Add(Action("婉拒邀请", () => Decision("decline", "婉拒邀请")));
      }
      else if (accepted) PaintForm();
      else editor.Children.Add(Ui.Text(Ui.State(state), 18, true));
    }
    catch
    {
      changing = true; try { Ui.Select(tasks, assignment.ToString()); } finally { changing = false; }
      throw;
    }
    finally { tasks.IsEnabled = formScroll.IsEnabled = true; }
  }
  private void FillManuscript(StackPanel panel)
  {
    if (paper == null) return;
    foreach (var section in new[] { ("abstract", "摘要"), ("manuscript_body", "正文") })
    {
      if (paper.Text(section.Item1).Length == 0) continue;
      panel.Children.Add(Ui.Text(section.Item2, 17, true)); panel.Children.Add(DocumentText.Render(paper.Text(section.Item1)));
    }
    string supplied = paper.Text("anonymized_file_url");
    if (supplied.Length == 0) supplied = paper.Text("download_url");
    if (Uri.TryCreate(supplied, UriKind.Absolute, out var link) && link.Scheme == Uri.UriSchemeHttps && link.UserInfo.Length == 0)
      panel.Children.Add(new HyperlinkButton { Content = "打开评审稿件附件", NavigateUri = link });
    else if (paper.Text("manuscript_body").Length == 0)
      panel.Children.Add(Ui.Text("当前任务还没有可供阅读的正文或附件，请联系负责编辑。"));
  }
  private async Task Decision(string verb, string label)
  {
    if (!await Shell.Confirm(label + "？", taskTitle, label)) return;
    await Api.Write(HttpMethod.Post, $"review/assignments/{assignment}/{verb}", Owner, ct: Ct);
    await ListTasks();
  }
  private void PaintForm()
  {
    if (draft == null) return;
    loadingControls = true;
    try
    {
      editor.Children.Clear(); editor.Children.Add(Ui.Text("评审意见", 22, true)); editor.Children.Add(saved);
      saved.Text = "草稿随输入保存到你的期刊账号。";
      var track = Ui.Choices("评分标准", [new("academic", "研究长文"), new("absurd", "荒诞写作")]);
      Ui.Select(track, draft.Text("track")); editor.Children.Add(track);
      track.SelectionChanged += (_, _) => { if (!loadingControls) { draft["track"] = Ui.Key(track); PaintForm(); Changed(); } };
      if (draft["dimensions"] is not JsonObject) draft["dimensions"] = new JsonObject();
      var dims = (JsonObject)draft["dimensions"]!;
      foreach (var criterion in ReviewRubric.Criteria(draft.Text("track")))
      {
        if (dims[criterion.Key] is not JsonObject) dims[criterion.Key] = new JsonObject();
        var dimension = (JsonObject)dims[criterion.Key]!;
        var score = Ui.Field($"{criterion.Label} · {criterion.Weight}%（0–100）");
        score.Text = dimension.Text("score"); score.MaxLength = 3;
        score.TextChanged += (_, _) => { dimension["score"] = score.Text; Changed(); };
        editor.Children.Add(score);
        var notes = Ui.Column(8);
        foreach (var field in new[] { ("reason", "评分理由"), ("evidence", "正文证据"), ("suggestion", "修改建议") })
          notes.Children.Add(BindText(dimension, field.Item1, field.Item2));
        editor.Children.Add(new Expander { Header = "逐项说明", Content = notes, HorizontalAlignment = HorizontalAlignment.Stretch });
      }
      var rec = Ui.Choices("评审建议", ReviewRubric.Recommendations); Ui.Select(rec, draft.Text("recommendation"));
      rec.SelectionChanged += (_, _) => { draft["recommendation"] = Ui.Key(rec); Changed(); }; editor.Children.Add(rec);
      editor.Children.Add(BindText(draft, "comments_to_author", "给作者的意见"));
      editor.Children.Add(BindText(draft, "comments_to_editor", "仅编辑可见的意见"));
      var anon = new CheckBox { Content = "匿名公开评审", IsChecked = draft["is_anonymous"]?.GetValue<bool>() ?? true };
      anon.Checked += (_, _) => { draft["is_anonymous"] = true; Changed(); }; anon.Unchecked += (_, _) => { draft["is_anonymous"] = false; Changed(); };
      editor.Children.Add(anon);
      var special = new CheckBox { Content = "建议列为特别篇", IsChecked = draft["special_issue"]?.GetValue<bool>() ?? false };
      var reason = BindText(draft, "special_issue_reason", "特别篇理由（10–500 字）");
      reason.Visibility = special.IsChecked == true ? Visibility.Visible : Visibility.Collapsed;
      special.Checked += (_, _) => { draft["special_issue"] = true; reason.Visibility = Visibility.Visible; Changed(); };
      special.Unchecked += (_, _) => { draft["special_issue"] = false; reason.Visibility = Visibility.Collapsed; Changed(); };
      editor.Children.Add(special); editor.Children.Add(reason);
      editor.Children.Add(Action("保存评审草稿", async () => { await Flush(); Message("评审草稿已保存。"); }));
      editor.Children.Add(Action("正式提交评审", Submit, true));
    }
    finally { loadingControls = false; }
  }
  private TextBox BindText(JsonObject record, string key, string label)
  {
    var input = Ui.Field(label, true, 58); input.Text = record.Text(key); input.MaxLength = 20000;
    input.TextChanged += (_, _) => { record[key] = input.Text; Changed(); };
    return input;
  }
  private async void Changed()
  {
    if (loadingControls || !accepted || Lifetime.IsCancellationRequested) return;
    revision++; saved.Text = "正在等待保存…"; debounce?.Cancel();
    using var wait = CancellationTokenSource.CreateLinkedTokenSource(Ct); debounce = wait;
    try { await Task.Delay(900, wait.Token); await Flush(); }
    catch (OperationCanceledException) when (wait.IsCancellationRequested) { }
    catch (Exception ex) { if (!Ct.IsCancellationRequested) saved.Text = "草稿待保存 · " + Ui.Error(ex); }
    finally { if (debounce == wait) debounce = null; }
  }
  internal async Task Flush()
  {
    await saving.WaitAsync(Ct);
    try
    {
      while (accepted && draft != null && revision != savedRevision)
      {
        int snapshot = revision;
        await Api.Write(HttpMethod.Put, $"review/assignments/{assignment}/draft", Owner, new JsonObject { ["payload"] = draft.DeepClone() }, Ct);
        savedRevision = snapshot; saved.Text = "云草稿已保存 · " + DateTime.Now.ToString("HH:mm:ss");
      }
    }
    finally { saving.Release(); }
  }
  private async Task Submit()
  {
    if (draft == null) return;
    var report = ReviewRubric.Report(draft);
    if (!await Shell.Confirm("正式提交评审？", $"{taskTitle}\n评审分数 {report["scores"].Text("score")} · {report["scores"].Text("grade")}", "提交评审")) return;
    IsEnabled = false;
    try
    {
      await Flush();
      var receipt = await Api.Write(HttpMethod.Post, $"review/assignments/{assignment}/submit", Owner, report, Ct);
      accepted = false; await ListTasks();
      Message(receipt.Id("xp_awarded") > 0 ? $"评审已提交。+{receipt.Id("xp_awarded")} 经验，感谢你认真审阅。" : "评审已提交。");
    }
    finally { IsEnabled = true; }
  }
}
