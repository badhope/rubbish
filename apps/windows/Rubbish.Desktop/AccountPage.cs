using System.Net;
using System.Net.Mail;
using Microsoft.UI.Xaml;
using Microsoft.UI.Xaml.Controls;
using Microsoft.UI.Xaml.Input;
using Rubbish.Client;

namespace Rubbish.Desktop;

internal sealed partial class AccountPage : DeskPage
{
  private readonly StackPanel page = Ui.Column(15);
  private readonly DispatcherTimer resendTimer = new() { Interval = TimeSpan.FromSeconds(1) };
  internal AccountPage(MainWindow shell) : base(shell)
  {
    page.MaxWidth = 520; page.HorizontalAlignment = HorizontalAlignment.Left;
    Content = Ui.Scroll(page);
    page.Children.Add(Ui.Text("账号", 29, true));
    if (Api.Account != null)
    {
      page.Children.Add(Ui.Text(Api.Account.Username, 22, true));
      var details = Ui.Text(""); page.Children.Add(details);
      _ = Run(async () =>
      {
        var profile = await Api.Profile(Ct);
        details.Text = string.Join(" · ", new[] { profile.Text("display_name"), profile.Text("permission_role_label") }.Where(t => t.Length > 0));
      });
      AddMedalShelf();
      page.Children.Add(Action("退出登录", async () =>
      {
        if (await Shell.Confirm("退出当前账号？", "本机将清除登录凭据并关闭已打开的稿件。", "退出登录"))
        {
          await Shell.SavePendingReview();
          await Api.Logout(Ct);
        }
      }));
      return;
    }
    AddSignIn();
    page.Children.Add(new HyperlinkButton { Content = "忘记密码", NavigateUri = new("https://rubbish.argjiemi.cn/forgot-password") });
    page.Children.Add(new HyperlinkButton { Content = "恢复已注销的账号", NavigateUri = new("https://rubbish.argjiemi.cn/restore-account") });
    page.Children.Add(new HyperlinkButton { Content = "注册期刊账号", NavigateUri = new("https://rubbish.argjiemi.cn/register") });
  }

  private void AddSignIn()
  {
    page.Children.Add(Ui.Text("使用期刊账号登录", 20, true));
    var first = Ui.Column();
    var methods = new RadioButtons { Header = "登录方式", MaxColumns = 2 };
    methods.Items.Add("密码登录");
    methods.Items.Add("邮箱验证码登录");
    methods.SelectedIndex = 0;
    first.Children.Add(methods);
    var passwordFields = Ui.Column();
    var user = Ui.Field("用户名或邮箱");
    var password = new PasswordBox { Header = "密码" };
    passwordFields.Children.Add(user);
    passwordFields.Children.Add(password);
    first.Children.Add(passwordFields);

    var emailFields = Ui.Column();
    emailFields.Visibility = Visibility.Collapsed;
    var email = Ui.Field("注册邮箱");
    email.InputScope = new InputScope { Names = { new InputScopeName(InputScopeNameValue.EmailSmtpAddress) } };
    var emailCode = Ui.Field("6 位邮箱验证码");
    emailCode.InputScope = new InputScope { Names = { new InputScopeName(InputScopeNameValue.Digits) } };
    emailCode.MaxLength = 6;
    var resendAt = new Dictionary<string, DateTimeOffset>(StringComparer.OrdinalIgnoreCase);
    var send = new Button { Content = "获取邮箱验证码", MinHeight = 36 };
    var delivery = Ui.Text("");
    delivery.Visibility = Visibility.Collapsed;
    emailFields.Children.Add(email);
    emailFields.Children.Add(send);
    emailFields.Children.Add(delivery);
    emailFields.Children.Add(emailCode);
    first.Children.Add(emailFields);
    var second = Ui.Column();
    var factor = Ui.Field("两步验证码或恢复码");
    string? pending = null;
    send.Click += async (_, _) => await Run(SendCode);
    first.Children.Add(Action("登录", SignIn, true));
    page.Children.Add(first);
    second.Children.Add(factor);
    second.Children.Add(Action("验证并登录", VerifyFactor, true));
    second.Children.Add(Action("返回登录", () => { ShowChallenge(null); return Task.CompletedTask; }));
    second.Visibility = Visibility.Collapsed;
    page.Children.Add(second);

    void RefreshSend()
    {
      var address = email.Text.Trim();
      var remaining = resendAt.TryGetValue(address, out var until) ? Math.Ceiling((until - DateTimeOffset.UtcNow).TotalSeconds) : 0;
      send.IsEnabled = ValidEmail(address) && remaining <= 0;
      send.Content = remaining > 0 ? $"{remaining} 秒后可重发" : "获取邮箱验证码";
      if (remaining > 0 && methods.SelectedIndex == 1 && pending == null) resendTimer.Start();
      else resendTimer.Stop();
    }

    async Task SendCode()
    {
      var address = email.Text.Trim();
      IsEnabled = false;
      try { await Api.RequestEmailLoginCode(address, Ct); }
      finally { IsEnabled = true; }
      resendAt[address] = DateTimeOffset.UtcNow.AddSeconds(60);
      Shell.DismissNotice();
      RefreshSend();
      delivery.Text = "若该邮箱已注册，请在收件箱或垃圾邮件中查找验证码，10 分钟内有效。";
      delivery.Visibility = Visibility.Visible;
      emailCode.Focus(FocusState.Programmatic);
    }

    void ShowChallenge(string? token)
    {
      Shell.DismissNotice();
      pending = token;
      password.Password = emailCode.Text = factor.Text = "";
      first.Visibility = token == null ? Visibility.Visible : Visibility.Collapsed;
      second.Visibility = token == null ? Visibility.Collapsed : Visibility.Visible;
      RefreshSend();
      if (token != null) factor.Focus(FocusState.Programmatic);
      else (methods.SelectedIndex == 1 ? email : user).Focus(FocusState.Programmatic);
    }

    async Task SignIn()
    {
      bool byEmail = methods.SelectedIndex == 1;
      if (byEmail)
      {
        var address = email.Text.Trim();
        if (!ValidEmail(address))
          throw new InvalidDataException("请填写有效的注册邮箱。");
        var code = emailCode.Text.Trim();
        if (code.Length != 6 || !code.All(char.IsAsciiDigit)) throw new InvalidDataException("请输入邮件中的 6 位数字。");
      }
      else if (string.IsNullOrWhiteSpace(user.Text) || password.Password.Length == 0)
        throw new InvalidDataException("请填写用户名或邮箱，以及密码。");
      string? token;
      IsEnabled = false;
      try
      {
        token = byEmail ? await Api.LoginWithEmailCode(email.Text, emailCode.Text, Ct)
                        : await Api.Login(user.Text, password.Password, Ct);
      }
      catch (JournalException ex) when (byEmail && ex.Status == HttpStatusCode.Unauthorized)
      {
        throw new InvalidDataException("邮箱验证码无效或已过期，请检查后重试或重新获取。", ex);
      }
      finally { IsEnabled = true; }
      if (token != null) ShowChallenge(token);
    }

    async Task VerifyFactor()
    {
      if (pending == null || string.IsNullOrWhiteSpace(factor.Text)) throw new InvalidDataException("请填写两步验证码或恢复码。");
      IsEnabled = false;
      try { await Api.VerifyFactor(pending, factor.Text, Ct); }
      finally { IsEnabled = true; }
    }

    async void Enter(object sender, KeyRoutedEventArgs e)
    {
      if (e.Key != Windows.System.VirtualKey.Enter) return;
      e.Handled = true;
      await Run(pending == null ? SignIn : VerifyFactor);
    }
    password.KeyDown += Enter;
    emailCode.KeyDown += Enter;
    factor.KeyDown += Enter;
    email.TextChanged += (_, _) => { emailCode.Text = ""; delivery.Visibility = Visibility.Collapsed; RefreshSend(); };
    methods.SelectionChanged += (_, _) =>
    {
      bool byEmail = methods.SelectedIndex == 1;
      passwordFields.Visibility = byEmail ? Visibility.Collapsed : Visibility.Visible;
      emailFields.Visibility = byEmail ? Visibility.Visible : Visibility.Collapsed;
      password.Password = emailCode.Text = "";
      RefreshSend();
    };
    resendTimer.Tick += (_, _) => RefreshSend();
    RefreshSend();
  }

  private static bool ValidEmail(string address) =>
      MailAddress.TryCreate(address, out var parsed) && string.Equals(parsed.Address, address, StringComparison.OrdinalIgnoreCase);

  public override void Dispose()
  {
    resendTimer.Stop();
    base.Dispose();
  }
}
