# Mailspring Catppuccin Mocha 暗黑磨砂极简增强套件

一套面向 **Mailspring 2.x** 的个人定制主题 + 效率插件 + 一键恢复脚本，换电脑后只需一行命令即可完整还原全部配置。

## 包含内容

### 1. `ui-dark-frosted`（Catppuccin Mocha 暗黑磨砂玻璃主题）
- **Catppuccin Mocha** 高级紫灰暗黑磨砂玻璃配色，柔和护眼。
- **极简侧边栏**：只保留 `收件箱`、`未读`、`已发送邮件`、`垃圾邮件`，自动隐藏 Outlook/QQ/Mailspring 的杂项系统文件夹。
- **极简阅读区**：永久隐藏右侧「参与者」栏与顶栏多余按钮，只保留翻译按钮。
- **动态切换视图**：收起邮件时保持单行紧凑列表，点开邮件自动切换为大头像三行放大卡片模式。

### 2. `smart-otp-and-read`（智能效率增强插件）
- **新验证码自动进剪贴板**：后台监听新到达的验证码邮件，自动复制验证码并弹出系统通知，直接 `Ctrl+V` 即可粘贴。
- **列表内验证码胶囊直拷**：邮件列表直接高亮 `🔑 xxxxxx` 胶囊，鼠标点击直接复制且不打开邮件。
- **核心验证链接一键提取**：自动识别 Google / SheerID 等邮件中的主验证按钮链接，顶部一键复制真实 URL。
- **Gmail 同款原位翻译（`🌐 翻译中文`）**：点击顶栏按钮直接原位替换邮件标题与正文为简体中文，保留原始排版、图片与按钮，支持一键切回原文。
- **多邮箱彩色胶囊区分**：在「全部账号」视图自动为 Gmail / Outlook / QQ / iCloud 分配不同颜色标签。
- **效率快捷键**：顶栏 `🔑 仅验证码` 一键过滤、`✓ 全部已读` 按钮；点击左侧空白区域或按 `Esc` 键一键收起当前邮件。

### 3. 一键脚本附带优化（`install.ps1`）
- 自动下载安装 GitHub 开源品牌头像插件 [`Striffly/mailspring-avatars`](https://github.com/Striffly/mailspring-avatars)。
- 自动关闭默认发信小尾巴签名、关闭日历/联系人等冗余模块、设置 **0 秒发送延迟**。
- 自动开启 **右下角系统托盘常驻** + **Windows 开机静默自启（`--background`）**。

## 换电脑后一键恢复（Windows）

1. 先从官方安装并登录一次 [Mailspring](https://github.com/Foundry376/Mailspring/releases)。
2. 打开 PowerShell 执行：

```powershell
git clone https://github.com/Max-567/mailspring-catppuccin-suite.git
cd mailspring-catppuccin-suite
powershell -ExecutionPolicy Bypass -File .\install.ps1
```

## 隐私说明

本仓库仅包含主题样式、通用插件代码与安装脚本，**不包含**任何个人邮箱地址、密码、Token 或邮件数据。
