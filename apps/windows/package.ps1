[CmdletBinding()]
param([string]$OutputDirectory = (Join-Path $PSScriptRoot 'artifacts'), [string]$WixExe)
$ErrorActionPreference = 'Stop'
$project = Join-Path $PSScriptRoot 'Rubbish.Desktop/Rubbish.Desktop.csproj'
$version = ([xml](Get-Content -Raw -LiteralPath $project)).Project.PropertyGroup.Version
if ($version -notmatch '^\d+\.\d+\.\d+$') { throw 'Invalid product version.' }
$out = [IO.Path]::GetFullPath($OutputDirectory)
$build = Join-Path $out ("build-" + [guid]::NewGuid().ToString("N"))
$payload = Join-Path $build 'payload'
[IO.Directory]::CreateDirectory($payload) | Out-Null
& dotnet publish $project -c Release -r win-x64 --self-contained true --artifacts-path (Join-Path $build 'dotnet') -p:DebugType=None -p:DebugSymbols=false -o $payload
if ($LASTEXITCODE -ne 0) { throw 'Desktop publish failed.' }
if (!(Test-Path -LiteralPath (Join-Path $payload 'Rubbish.exe'))) { throw 'Missing executable.' }

function Get-StableId([string]$prefix, [string]$relative) {
    $text = $relative.ToLowerInvariant().Replace('\','/')
    $hash = [Security.Cryptography.SHA256]::HashData([Text.Encoding]::UTF8.GetBytes($text))
    $prefix + [Convert]::ToHexString($hash).Substring(0, 28)
}
function Escape([string]$v) { [Security.SecurityElement]::Escape($v) }
$source = [Text.StringBuilder]::new()
function Line([string]$s) { [void]$source.AppendLine($s) }
Line '<Wix xmlns="http://wixtoolset.org/schemas/v4/wxs">'
Line ('<Package Name="SI6 Desktop" Manufacturer="SI6" Version="{0}" UpgradeCode="EEF29AF0-7837-46BB-AE8D-110B05485832" Scope="perUser" InstallerVersion="500" Compressed="yes">' -f $version)
Line '<MajorUpgrade Schedule="afterInstallInitialize" DowngradeErrorMessage="A newer version of SI6 Desktop is already installed."/>'
Line '<MediaTemplate EmbedCab="yes" CompressionLevel="high"/>'
Line '<Property Id="ARPPRODUCTICON" Value="RubbishIcon"/>'
Line ('<Icon Id="RubbishIcon" SourceFile="{0}"/>' -f (Escape (Join-Path $payload 'Assets/Rubbish.ico')))
Line '<StandardDirectory Id="LocalAppDataFolder"><Directory Id="AppsFolder" Name="Programs"><Directory Id="INSTALLFOLDER" Name="SI6 Desktop">'
$components = [Collections.Generic.List[string]]::new()
function Write-Directory([IO.DirectoryInfo]$directory) {
    $relative = [IO.Path]::GetRelativePath($payload,$directory.FullName)
    $files = @(Get-ChildItem -File -LiteralPath $directory.FullName | Where-Object Extension -ne '.pdb' | Sort-Object Name)
    foreach ($file in $files) {
        $name = [IO.Path]::GetRelativePath($payload,$file.FullName)
        $component = Get-StableId 'C' $name
        $fileId = Get-StableId 'F' $name
        $components.Add($component)
        # MSI needs a stable explicit GUID for a file with a per-user registry key path.
        $identity = [Text.Encoding]::UTF8.GetBytes("Rubbish Desktop x64/" + $component)
        $digest = [Security.Cryptography.SHA256]::HashData($identity)
        $guid = [guid]::new([byte[]]$digest[0..15])
        Line ('<Component Id="{0}" Guid="{1}">' -f $component,$guid)
        Line ('<RegistryValue Root="HKCU" Key="Software\Rubbish\Desktop\Files" Name="{0}" Type="integer" Value="1" KeyPath="yes"/>' -f $component)
        Line ('<File Id="{0}" Source="{1}"/>' -f $fileId,(Escape $file.FullName))
        Line '</Component>'
    }
    $dirId = Get-StableId 'D' $relative
    $cleanup = Get-StableId 'R' $relative
    $components.Add($cleanup)
    Line ('<Component Id="{0}" Guid="*"><RegistryValue Root="HKCU" Key="Software\Rubbish\Desktop\Folders" Name="{0}" Type="integer" Value="1" KeyPath="yes"/><RemoveFolder Id="Remove{1}" On="uninstall"/></Component>' -f $cleanup,$dirId)
    foreach ($child in (Get-ChildItem -Directory -LiteralPath $directory.FullName | Sort-Object Name)) {
        $childName = [IO.Path]::GetRelativePath($payload,$child.FullName)
        Line ('<Directory Id="{0}" Name="{1}">' -f (Get-StableId 'D' $childName),(Escape $child.Name))
        Write-Directory $child
        Line '</Directory>'
    }
}
Write-Directory (Get-Item -LiteralPath $payload)
Line '</Directory></Directory></StandardDirectory>'
Line '<StandardDirectory Id="ProgramMenuFolder"><Component Id="StartMenu" Guid="*">'
Line '<RegistryValue Root="HKCU" Key="Software\Rubbish\Desktop" Name="StartMenu" Type="integer" Value="1" KeyPath="yes"/>'
Line ('<Shortcut Id="RubbishStart" Name="Rubbish" Target="[#{0}]" WorkingDirectory="INSTALLFOLDER" Icon="RubbishIcon"/></Component></StandardDirectory>' -f (Get-StableId 'F' 'Rubbish.exe'))
Line '<Feature Id="Desktop" Title="SI6 Desktop" Level="1"><ComponentRef Id="StartMenu"/>'
foreach ($component in $components) { Line ('<ComponentRef Id="{0}"/>' -f $component) }
Line '</Feature></Package></Wix>'
$wxs = Join-Path $build 'Desktop.wxs'
[IO.File]::WriteAllText($wxs,$source.ToString(),[Text.UTF8Encoding]::new($false))
$msi = Join-Path $build 'Desktop.msi'
$setup = Join-Path $out 'set.exe'
$env:DOTNET_ROLL_FORWARD='Major'
Push-Location $PSScriptRoot
try {
    if (!$WixExe) {
        & dotnet tool restore
        if ($LASTEXITCODE -ne 0) { throw 'WiX restore failed.' }
    }
    function Invoke-Wix([string[]]$Arguments) {
        if ($WixExe) { & $WixExe @Arguments }
        else { & dotnet tool run wix -- @Arguments }
        if ($LASTEXITCODE -ne 0) { throw ("WiX failed: " + $Arguments[0]) }
    }
    $tools = Get-Content -Raw -LiteralPath '.config/dotnet-tools.json' | ConvertFrom-Json
    $bal = 'WixToolset.Bal.wixext/' + $tools.tools.wix.version
    Invoke-Wix @('extension', 'add', $bal)
    Invoke-Wix @('build', '-arch', 'x64', '-intermediateFolder', (Join-Path $build 'wix'), '-out', $msi, $wxs)
    # Use a 32-bit bootstrapper so unsupported machines can also read its diagnostic.
    Invoke-Wix @('build', '-arch', 'x86', '-ext', $bal, '-d', "DesktopVersion=$version",
        '-d', "DesktopPackage=$msi", '-intermediateFolder', (Join-Path $build 'bundle'),
        '-pdbtype', 'none', '-out', $setup, 'Setup.wxs')
} finally { Pop-Location }
$sum = (Get-FileHash -Algorithm SHA256 -LiteralPath $setup).Hash.ToLowerInvariant()
$line = $sum + '  ' + [IO.Path]::GetFileName($setup) + [char]10
[IO.File]::WriteAllText((Join-Path $out 'SHA256SUMS.txt'),$line,[Text.UTF8Encoding]::new($false))
Write-Output $setup
Write-Output $line
