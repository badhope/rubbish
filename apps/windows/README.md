# Rubbish for Windows

原生 C#、WinUI 3 和 XAML 客户端。正式版连接 https://rubbish.argjiemi.cn/api/ 。网站、Windows 版与安卓版共用账号、云书单、稿件、审稿任务和服务器权限。注册在官网完成。

## 在电脑上使用

在 x64 版 Windows 10（内部版本 19041 或以上）或 Windows 11 上，从[官网工具库](https://rubbish.argjiemi.cn/toolbox/rubbish-windows)下载 `set.exe`，双击后按向导安装。0.1.0 和 0.1.1 均可直接升级。安装完成后在开始菜单打开 Rubbish，在系统「已安装的应用」中可以卸载。

遇到安装错误，可从向导的失败页面打开日志，或在 `%TEMP%` 查找 `Rubbish-Setup*.log`。0.1.2 的安装包未作 Authenticode 签名，其 SHA-256 可与[官方 Release](https://github.com/badhope/si6/releases/tag/windows-v0.1.2) 中的校验文件比对。

在「账号」可以选择「密码登录」或「邮箱验证码登录」。选择后者，填写注册邮箱，点击「获取邮箱验证码」，再输入邮件中的六位数字。验证码十分钟内有效，同一邮箱一分钟后可重发。启用了两步验证的账号还需填写验证器代码或恢复码。注册、找回密码和恢复已注销账号的链接会打开官网。

- 按 Ctrl+K 检索文库，向下键进入结果。宽窗口并排显示列表和论文，窄窗口点作品进入阅读。Ctrl+Enter 单独打开当前论文，原件可以保存到本机。
- 用网站账号登录后，可创建云书单，将论文加入或移出书单。
- 投稿页面支持选择或拖入一个稿件文件、显示上传进度、保存及恢复网站草稿、提交与改稿。稿件已经创建时，重传附件继续使用原编号。创建结果不明确时，先到「我的投稿」核对。
- 审稿工作台从任务读取允许查看的稿件。宽窗口左侧看正文，右侧评分和写意见。待提交的评审自动保存为云草稿，也可以手动保存。桌面版目前覆盖查阅、书单、投稿和审稿；编辑配置和站点管理在网页版使用。

## 本地构建

在 Windows x64 上安装 .NET 10 SDK、Visual Studio 的 Windows SDK 10.0.26100 及 PowerShell 7。从本目录运行以下命令。

~~~powershell
dotnet run --project Rubbish.Desktop
dotnet run --project Rubbish.Checks
pwsh -File ./package.ps1
~~~

发布文件为 `artifacts/set.exe` 和 `artifacts/SHA256SUMS.txt`，版本号来自 Rubbish.Desktop.csproj。同一份 `set.exe` 上传到对应 Windows Release，并放入前端构建的 `dist/assets/windows/<版本>/`，再走仓库正常发布流程。

## 与网站后端联调

先用 Debug 配置构建 Rubbish.Checks。在仓库的 apps/backend 目录、已安装网站开发依赖的 Python 环境下运行以下命令。夹具启动回环测试服务，使用临时数据库和测试收件箱，验证验证码、两步验证、云书单、投稿与双盲审稿。

~~~powershell
$env:PYTHONPATH = (Get-Location).Path + ';' + (Join-Path (Get-Location) 'tests')
python -m pytest -q -p conftest ../windows/tests/desktop_site_test.py
~~~

在有桌面会话的 Windows 电脑上，将环境变量 `RUBBISH_GUI_EXE` 设为 Debug 构建的 `Rubbish.exe` 完整路径，再运行相同命令，可自动操作登录窗口并验证重启后仍保持登录。夹具通过 `RUBBISH_WINDOWS_TEST_API` 指向本机服务。正式安装包使用官网地址。
