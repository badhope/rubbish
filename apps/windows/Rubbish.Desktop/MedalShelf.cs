using System.Net.Http;
using System.Text.Json.Nodes;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Rubbish.Client;

namespace Rubbish.Desktop;

internal sealed partial class AccountPage
{
  private void AddMedalShelf()
  {
    var shelf = Ui.Column();
    var panel = new Expander { Header = "成长记录与勋章展示", Content = shelf,
      HorizontalAlignment = HorizontalAlignment.Stretch, HorizontalContentAlignment = HorizontalAlignment.Stretch };
    page.Children.Add(panel);
    var loaded = false;
    panel.Expanding += async (_, _) =>
    {
      if (loaded) return;
      panel.IsEnabled = false;
      try
      {
        var profile = await Api.Get("gamification/me?full=1", Ct, Owner);
        if (Ct.IsCancellationRequested) return;
        shelf.Children.Clear();
        var activity = profile["level"]?["activity"];
        var next = activity.Id("to_next");
        shelf.Children.Add(Ui.Text($"Lv.{activity.Id("level")}   累计经验 {profile.Id("xp")}   " +
          (next > 0 ? $"升级还差 {next}" : "已达最高等级"), 16, true));
        shelf.Children.Add(new ProgressBar { Minimum = 0, Maximum = 1,
          Value = Math.Clamp(activity?["progress"]?.GetValue<double>() ?? 0, 0, 1) });
        var medals = profile.Rows("badges").Where(m => m["unlocked"]?.GetValue<bool>() == true).ToArray();
        shelf.Children.Add(Ui.Text($"已获得 {medals.Length} 枚勋章。精选最多 5 枚，主勋章随署名发言展示。"));
        if (profile["showcase"] is not JsonObject settings)
        {
          shelf.Children.Add(Ui.Text("当前服务器尚未开启勋章展示设置。"));
          return;
        }
        var featured = settings.Strings("featured").ToList();
        var hidden = settings.Strings("hidden").ToHashSet();
        var primary = settings.Text("primary");
        var visible = new CheckBox { Content = "公开勋章（遵循主页隐私设置）", IsChecked = settings["visible"]?.GetValue<bool>() == true };
        var list = Ui.Column(14);
        var status = Ui.Text("");
        shelf.Children.Add(visible);
        shelf.Children.Add(list);
        shelf.Children.Add(status);
        void Render()
        {
          status.Text = "";
          list.Children.Clear();
          foreach (var m in medals.OrderBy(m => featured.Contains(m.Text("key")) ? featured.IndexOf(m.Text("key")) : 6))
          {
            var key = m.Text("key");
            int index = featured.IndexOf(key);
            var card = Ui.Column(4);
            var title = m.Text("name");
            card.Children.Add(Ui.Text((index < 0 ? "" : (index + 1) + ". ") + title +
              (key == primary ? "  ★ 主勋章" : "") + (hidden.Contains(key) ? "  仅自己可见" : ""), 15, true));
            card.Children.Add(Ui.Text(m.Text("description") + "  " + m.Text("unlocked_at").Split('T')[0], 12));
            list.Children.Add(card);
            if (m["secret"]?.GetValue<bool>() == true) continue;
            var row = Ui.Row(4);
            void Choice(string label, Action change)
            {
              var button = Ui.Button(label, (_, _) => { change(); Render(); });
              Ui.Name(button, title + " " + label);
              row.Children.Add(button);
            }
            void Remove() { featured.Remove(key); if (key == primary) primary = ""; }
            if (index >= 0)
            {
              Choice(key == primary ? "摘下" : "佩戴", () => primary = key == primary ? "" : key);
              if (index > 0) Choice("前移", () => { featured.RemoveAt(index); featured.Insert(index - 1, key); });
              if (index + 1 < featured.Count) Choice("后移", () => { featured.RemoveAt(index); featured.Insert(index + 1, key); });
              Choice("移出", Remove);
            }
            else if (hidden.Contains(key)) Choice("取消隐藏", () => hidden.Remove(key));
            else
            {
              if (featured.Count < 5) Choice("精选", () => featured.Add(key));
              Choice("隐藏", () => hidden.Add(key));
            }
            card.Children.Add(row);
          }
        }
        visible.Click += (_, _) => status.Text = "";
        Render();
        shelf.Children.Add(Action("保存展示", async () =>
        {
          panel.IsEnabled = false;
          try
          {
            var data = new JsonObject {
              ["visible"] = visible.IsChecked == true, ["featured"] = JsonFields.ArrayOf(featured),
              ["primary"] = primary.Length == 0 ? null : primary, ["hidden"] = JsonFields.ArrayOf(hidden)
            };
            await Api.Write(HttpMethod.Put, "gamification/showcase", Owner, data, Ct);
            status.Text = "勋章展示已同步。";
          }
          finally { panel.IsEnabled = true; }
        }, true));
        loaded = true;
      }
      catch (OperationCanceledException) when (Ct.IsCancellationRequested) { }
      catch (Exception error) { shelf.Children.Clear(); shelf.Children.Add(Ui.Text(Ui.Error(error) + " 收起后重新展开可重试。")); }
      finally { panel.IsEnabled = true; }
    };
  }
}
