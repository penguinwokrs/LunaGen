<#
LunaGen を最新リリースに上書き更新する（Windows の Chrome で「パッケージ化されていない拡張機能」として読み込んでいる場合）。

使い方:
  # 1回だけ更新する
  powershell -ExecutionPolicy Bypass -File update-lunagen.ps1 -InstallDir "C:\Users\you\LunaGen"

  # 1時間ごとに自動で更新するタスクを登録する（登録は1回だけでよい）
  powershell -ExecutionPolicy Bypass -File update-lunagen.ps1 -InstallDir "C:\Users\you\LunaGen" -Register

更新後の読み込み直しは拡張が自分で行う（30分ごとに manifest.json の版を見る。utils/self-reload.ts）。
そのため manifest.json は最後に書き換える。途中まで上書きした状態で読み込み直さないようにするため。
#>
param(
  [Parameter(Mandatory = $true)][string]$InstallDir,
  [switch]$Register,
  [string]$Repo = "penguinwokrs/LunaGen"
)
$ErrorActionPreference = "Stop"

if ($Register) {
  $script = $MyInvocation.MyCommand.Path
  $action = New-ScheduledTaskAction -Execute "powershell.exe" `
    -Argument "-NoProfile -WindowStyle Hidden -ExecutionPolicy Bypass -File `"$script`" -InstallDir `"$InstallDir`""
  $trigger = New-ScheduledTaskTrigger -Once -At (Get-Date) -RepetitionInterval (New-TimeSpan -Hours 1)
  Register-ScheduledTask -TaskName "LunaGen Update" -Action $action -Trigger $trigger -Force | Out-Null
  Write-Output "registered: LunaGen Update (hourly) -> $InstallDir"
  exit 0
}

$manifestPath = Join-Path $InstallDir "manifest.json"
if (-not (Test-Path $manifestPath)) { throw "manifest.json が見つかりません: $InstallDir" }
$installed = Get-Content $manifestPath -Raw | ConvertFrom-Json
# /MIR は対象フォルダの余分なファイルを消すので、LunaGen のフォルダ以外を指定していたら止める
if ($installed.name -ne "LunaGen") { throw "LunaGen のフォルダではありません（manifest の name: $($installed.name)）: $InstallDir" }
$current = $installed.version

$release = Invoke-RestMethod "https://api.github.com/repos/$Repo/releases/latest" -Headers @{ "User-Agent" = "lunagen-updater" }
$latest = $release.tag_name.TrimStart("v")
if ([version]$latest -le [version]$current) {
  Write-Output "up to date ($current)"
  exit 0
}

$asset = $release.assets | Where-Object { $_.name -eq "chrome-mv3-prod.zip" }
if (-not $asset) { throw "リリース $latest に chrome-mv3-prod.zip がありません" }

$tmp = Join-Path $env:TEMP "lunagen-update-$latest"
Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
New-Item -ItemType Directory $tmp | Out-Null
try {
  $zip = Join-Path $tmp "ext.zip"
  Invoke-WebRequest $asset.browser_download_url -OutFile $zip -UseBasicParsing
  $src = Join-Path $tmp "ext"
  Expand-Archive $zip -DestinationPath $src -Force
  if (-not (Test-Path (Join-Path $src "manifest.json"))) { throw "zip に manifest.json がありません" }
  if ((Get-Content (Join-Path $src "manifest.json") -Raw | ConvertFrom-Json).name -ne "LunaGen") { throw "zip の中身が LunaGen ではありません" }

  # 古いビルドのファイル（名前にハッシュが付く）も消すため /MIR。manifest.json だけは除いて最後に置く
  robocopy $src $InstallDir /MIR /XF manifest.json /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy failed: $LASTEXITCODE" }
  Copy-Item (Join-Path $src "manifest.json") $manifestPath -Force
  Write-Output "updated $current -> $latest"
} finally {
  Remove-Item $tmp -Recurse -Force -ErrorAction SilentlyContinue
}
