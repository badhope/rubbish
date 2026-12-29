using Microsoft.UI.Xaml;
using Rubbish.Client;

namespace Rubbish.Desktop;

public partial class App : Application
{
  private MainWindow? main;

  public App() => InitializeComponent();

  protected override void OnLaunched(LaunchActivatedEventArgs args)
  {
    var api = JournalClient.OfficialApi;
#if DEBUG
    if (Uri.TryCreate(Environment.GetEnvironmentVariable("RUBBISH_WINDOWS_TEST_API"), UriKind.Absolute, out var local) &&
        local.IsLoopback && local.Scheme == "http" && local.AbsolutePath == "/api/") api = local;
#endif
    var http = new HttpClient(new HttpClientHandler { AllowAutoRedirect = false, UseCookies = false })
    { Timeout = Timeout.InfiniteTimeSpan };
    var version = typeof(App).Assembly.GetName().Version!.ToString(3);
    http.DefaultRequestHeaders.UserAgent.ParseAdd($"SI6-Windows/{version}");
    main = new MainWindow(new JournalClient(http, api, new WindowsVault(api)));
    main.Activate();
  }
}
