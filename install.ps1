# Mailspring Catppuccin Mocha 暗黑磨砂 + 极简增强套件 一键安装/恢复脚本 (Windows)
$ErrorActionPreference = "Stop"

Write-Host "=== Mailspring 暗黑磨砂极简增强套件 一键安装 ===" -ForegroundColor Cyan

$msData = "$env:APPDATA\Mailspring"
$pkgsDir = "$msData\packages"
$repoDir = Split-Path -Parent $MyInvocation.MyCommand.Path

if (-not (Test-Path $msData)) {
    Write-Host "未检测到 Mailspring 数据目录 ($msData)，请先安装并打开一次 Mailspring。" -ForegroundColor Yellow
    exit 1
}

# 1. 关闭正在运行的 Mailspring
Write-Host "[1/5] 正在关闭 Mailspring..." -ForegroundColor Gray
Get-Process -Name "mailspring*" -ErrorAction SilentlyContinue | Stop-Process -Force -ErrorAction SilentlyContinue
Start-Sleep -Seconds 1

# 2. 安装定制主题与增强插件
Write-Host "[2/5] 正在安装暗黑磨砂主题与增强插件..." -ForegroundColor Gray
New-Item -ItemType Directory -Path $pkgsDir -Force | Out-Null
foreach ($pkg in @("ui-dark-frosted", "smart-otp-and-read")) {
    $dst = Join-Path $pkgsDir $pkg
    if (Test-Path $dst) { Remove-Item $dst -Recurse -Force }
    Copy-Item -Path (Join-Path $repoDir "packages\$pkg") -Destination $dst -Recurse -Force
}

# 3. 下载安装 GitHub 开源发件人头像插件 (Striffly/mailspring-avatars)
Write-Host "[3/5] 正在安装发件人品牌头像插件 (mailspring-avatars)..." -ForegroundColor Gray
$avatarDst = Join-Path $pkgsDir "mailspring-avatars"
if (-not (Test-Path "$avatarDst\package.json")) {
    try {
        $rel = Invoke-RestMethod -Uri "https://api.github.com/repos/Striffly/mailspring-avatars/releases/latest" -TimeoutSec 15
        $asset = $rel.assets | Where-Object { $_.name -like "*.zip" } | Select-Object -First 1
        if ($asset) {
            $tmpZip = Join-Path $env:TEMP "mailspring-avatars.zip"
            $tmpDir = Join-Path $env:TEMP "mailspring-avatars-extract"
            Invoke-WebRequest -Uri $asset.browser_download_url -OutFile $tmpZip -UseBasicParsing
            if (Test-Path $tmpDir) { Remove-Item $tmpDir -Recurse -Force }
            Expand-Archive -Path $tmpZip -DestinationPath $tmpDir -Force
            $inner = Get-ChildItem $tmpDir
            if ($inner.Count -eq 1 -and $inner[0].PSIsContainer) {
                Move-Item $inner[0].FullName $avatarDst -Force
            } else {
                Move-Item $tmpDir $avatarDst -Force
            }
            Remove-Item $tmpZip, $tmpDir -Recurse -Force -ErrorAction SilentlyContinue
            Write-Host "  已安装 mailspring-avatars $($rel.tag_name)" -ForegroundColor Green
        }
    } catch {
        Write-Host "  跳过头像插件下载（可稍后手动重试）: $_" -ForegroundColor Yellow
    }
}

# 4. 更新 Mailspring 配置（主题、托盘常驻、0秒发信、去签名、禁用多余模块）
Write-Host "[4/5] 正在写入优化配置与开机静默自启..." -ForegroundColor Gray
$cfgPath = Join-Path $msData "config.json"
if (Test-Path $cfgPath) {
    $cfg = Get-Content $cfgPath -Raw -Encoding UTF8 | ConvertFrom-Json
    if (-not $cfg.'*') { $cfg | Add-Member -NotePropertyName '*' -NotePropertyValue ([PSCustomObject]@{}) }
    if (-not $cfg.'*'.core) { $cfg.'*' | Add-Member -NotePropertyName 'core' -NotePropertyValue ([PSCustomObject]@{}) }

    $core = $cfg.'*'.core
    $core | Add-Member -NotePropertyName 'theme' -NotePropertyValue 'ui-dark-frosted' -Force
    $core | Add-Member -NotePropertyName 'themes' -NotePropertyValue @('ui-dark-frosted') -Force

    $disabled = @(
        "activity", "composer-mail-merge", "composer-markdown", "composer-scheduler",
        "composer-signature", "contacts", "events", "github-contact-card", "keybase",
        "link-tracking", "main-calendar", "mcp-server", "message-view-on-github",
        "nylas-private-salesforce", "open-tracking", "participant-profile",
        "personal-level-indicators", "phishing-detection", "send-reminders",
        "system-tray", "thread-sharing", "thread-snooze", "views"
    )
    $core | Add-Member -NotePropertyName 'disabledPackages' -NotePropertyValue $disabled -Force

    if (-not $core.workspace) { $core | Add-Member -NotePropertyName 'workspace' -NotePropertyValue ([PSCustomObject]@{}) }
    $core.workspace | Add-Member -NotePropertyName 'showImportant' -NotePropertyValue $false -Force
    $core.workspace | Add-Member -NotePropertyName 'systemTray' -NotePropertyValue $true -Force

    if (-not $core.sending) { $core | Add-Member -NotePropertyName 'sending' -NotePropertyValue ([PSCustomObject]@{}) }
    $core.sending | Add-Member -NotePropertyName 'undoSend' -NotePropertyValue 0 -Force

    $cfg.'*' | Add-Member -NotePropertyName 'signatures' -NotePropertyValue ([PSCustomObject]@{}) -Force
    $cfg.'*' | Add-Member -NotePropertyName 'defaultSignatures' -NotePropertyValue ([PSCustomObject]@{}) -Force

    $cfg | ConvertTo-Json -Depth 15 | Set-Content -Path $cfgPath -Encoding UTF8
}

# 配置 Windows 开机静默自启到托盘
$msExe = "$env:LOCALAPPDATA\Mailspring\mailspring.exe"
if (Test-Path $msExe) {
    Set-ItemProperty -Path "HKCU:\Software\Microsoft\Windows\CurrentVersion\Run" -Name "Mailspring" -Value "`"$msExe`" --background"
}

# 5. 清理编译缓存并重启 Mailspring
Write-Host "[5/5] 正在清理缓存并启动 Mailspring..." -ForegroundColor Gray
$cc = Join-Path $msData "compile-cache"
if (Test-Path $cc) { Remove-Item $cc -Recurse -Force -ErrorAction SilentlyContinue }

if (Test-Path $msExe) {
    Start-Process explorer.exe -ArgumentList "`"$msExe`""
}

Write-Host "`n完成！Mailspring 暗黑磨砂极简增强套件已全部配置生效。" -ForegroundColor Green
