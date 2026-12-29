[CmdletBinding()]
param(
    [Parameter(Mandatory)] [string]$Setup,
    [string]$LegacyMsi,
    [string]$PreviousSetup,
    [switch]$CheckNativeWindow
)
$ErrorActionPreference = 'Stop'
$Setup = (Get-Item -LiteralPath $Setup).FullName
$app = Join-Path ([Environment]::GetFolderPath('LocalApplicationData')) 'Programs/SI6 Desktop/Rubbish.exe'
$shortcut = Join-Path ([Environment]::GetFolderPath('Programs')) 'Rubbish.lnk'
$logDir = Join-Path ([IO.Path]::GetTempPath()) ('rubbish-install-test-' + [guid]::NewGuid())
$version = ([xml](Get-Content -Raw -LiteralPath "$PSScriptRoot/../Rubbish.Desktop/Rubbish.Desktop.csproj")).Project.PropertyGroup.Version

function Get-VisibleEntry {
    foreach ($key in @('HKCU:/Software/Microsoft/Windows/CurrentVersion/Uninstall',
                        'HKCU:/Software/WOW6432Node/Microsoft/Windows/CurrentVersion/Uninstall')) {
        Get-ItemProperty "$key/*" -ErrorAction SilentlyContinue |
            Where-Object { $_.DisplayName -eq 'SI6 Desktop' -and $_.SystemComponent -ne 1 }
    }
}
function Run-Installer([string]$program, [string]$arguments) {
    $process = Start-Process -WindowStyle Hidden -FilePath $program -ArgumentList $arguments -Wait -PassThru
    if ($process.ExitCode -ne 0) {
        throw "Installer exited with $($process.ExitCode). Logs: $logDir"
    }
}
function Verify-Setup([string]$scenario) {
    try {
        Run-Installer $Setup "/install /quiet /norestart /log `"$logDir/$scenario-install.log`""
        $entries = @(Get-VisibleEntry)
        if ($entries.Count -ne 1 -or $entries[0].DisplayVersion -ne $version) {
            throw "Expected one visible uninstall entry for $version after $scenario."
        }
        foreach ($path in @($app, $shortcut, (Join-Path (Split-Path $app) 'MainWindow.xbf'))) {
            if (!(Test-Path -LiteralPath $path -PathType Leaf)) { throw "Missing $path after $scenario." }
        }
        Run-Installer $Setup "/repair /quiet /norestart /log `"$logDir/$scenario-repair.log`""
        if ($CheckNativeWindow) { & "$PSScriptRoot/installed_smoke.ps1" -Executable $app }
    } finally {
        Run-Installer $Setup "/uninstall /quiet /norestart /log `"$logDir/$scenario-uninstall.log`""
    }
    if ((Test-Path -LiteralPath $app) -or (Test-Path -LiteralPath $shortcut) -or @(Get-VisibleEntry).Count) {
        throw "Uninstall left the app, shortcut or registration behind after $scenario."
    }
    Write-Output "Passed $scenario installation, repair and uninstall."
}

if ((Test-Path -LiteralPath $app) -or (Test-Path -LiteralPath $shortcut) -or @(Get-VisibleEntry).Count) {
    throw 'The current account already has SI6 Desktop. Use a clean test account.'
}
[IO.Directory]::CreateDirectory($logDir) | Out-Null
Verify-Setup 'clean'
if ($LegacyMsi) {
    $LegacyMsi = (Get-Item -LiteralPath $LegacyMsi).FullName
    if ((Get-FileHash -LiteralPath $LegacyMsi).Hash -ne '5ade6102594b6ff8d10b60e577118a13b94b70e13af81262932dbcb1b7196de7') {
        throw 'Expected the published Windows 0.1.0 package.'
    }
    $msiexec = Join-Path $env:WINDIR 'System32/msiexec.exe'
    Run-Installer $msiexec "/i `"$LegacyMsi`" /qn /norestart /l*v `"$logDir/legacy.log`""
    try {
        Verify-Setup 'upgrade'
    } finally {
        if (@(Get-VisibleEntry | Where-Object DisplayVersion -eq '0.1.0').Count) {
            Run-Installer $msiexec "/x `"$LegacyMsi`" /qn /norestart /l*v `"$logDir/remove-legacy.log`""
        }
    }
}
if ($PreviousSetup) {
    $PreviousSetup = (Get-Item -LiteralPath $PreviousSetup).FullName
    Run-Installer $PreviousSetup "/install /quiet /norestart /log `"$logDir/previous-install.log`""
    try {
        $previous = @(Get-VisibleEntry)
        if ($previous.Count -ne 1 -or [version]$previous[0].DisplayVersion -ge [version]$version) {
            throw 'Expected one earlier desktop version before testing the upgrade.'
        }
        Verify-Setup 'previous-exe-upgrade'
    } finally {
        if (@(Get-VisibleEntry).Count) {
            Run-Installer $PreviousSetup "/uninstall /quiet /norestart /log `"$logDir/remove-previous.log`""
        }
    }
}
Write-Output "Installer logs: $logDir"
