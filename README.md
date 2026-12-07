# <img src="src-tauri/icons/app-icon.svg" alt="DMail 图标" width="32" height="32" align="absmiddle"> DMail

[![Release](https://img.shields.io/github/v/release/LongXingLuoLuo/DMail?label=Release&color=2563EB)](https://github.com/LongXingLuoLuo/DMail/releases)
[![License: MIT](https://img.shields.io/badge/License-MIT-22C55E)](LICENSE)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D6)
![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-20232A?logo=react&logoColor=61DAFB)

**DMail** 是一款面向 Windows 的本地定时发信桌面工具，核心作用是**精准到秒控制邮箱发送邮件**。

软件基于 Tauri v2、Rust 与 React 18 构建，所有定时调度、发信投递与记录持久化均在本机完成，无需外部数据库或服务端。界面支持精确到毫秒的时间预约，并可选通过 IMAP 核验邮件在收件服务器的秒级实际到达时间。

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/images/hero-workbench-dark.png">
  <source media="(prefers-color-scheme: light)" srcset="docs/images/hero-workbench-light.png">
  <img alt="DMail 主工作台界面预览" src="docs/images/hero-workbench-light.png" width="100%">
</picture>

## 核心功能

- **毫秒级准点发信**：支持提前建连预热与准点触发，自带开机自启、托盘常驻、防休眠与重启恢复。
- **常见邮箱一键配置**：自动识别主流邮箱并填入服务器参数，验证授权码后即可直接发信。
- **本地附件与图片压缩**：支持拖拽添加本地文件，放入图片自动缩放瘦身，兼顾清晰度与投递速度。
- **草稿箱与意外恢复**：支持手动保存草稿与编辑期静默快照，意外关闭后自动恢复内容、附件与预约预设。
- **收件实到时间核验**：追踪邮件真正进入收件箱的秒级时刻与投递耗时。
- **纯本地与凭据安全**：所有任务与记录均保存在本机，邮箱授权码独立存入 Windows 系统凭据库。

---

## 界面预览

| **毫秒级定时撰写器** | **认证 SMTP 发件人配置** |
| :---: | :---: |
| ![毫秒级定时撰写器](docs/images/compose-scheduled.png) | ![认证 SMTP 发件人配置](docs/images/settings-sender.png) |

---

## 安装与更新

- 前往 [GitHub Releases](https://github.com/LongXingLuoLuo/DMail/releases) 下载安装：推荐使用支持简体中文向导与应用内自动更新的 **NSIS 安装包**，同时提供 **MSI 安装包**与**便携版**。
- 可在 **「设置 → 软件更新」** 中手动检查更新、查看版本更新日志，或开启「启动时自动检查更新」。

---

## 快速上手

1. **获取邮箱 SMTP 授权码**：第三方客户端发信需填写邮箱服务商生成的**客户端授权码**（或应用专用密码），**而非网页登录密码**。常见个人邮箱获取路径如下：
   - **QQ 邮箱**：登录网页版 → **「设置 → 账号」**（新版界面为 **「设置 → 账号与安全 → 安全设置」**）→ 在 **「POP3/IMAP/SMTP 服务」** 区域开启 **「IMAP/SMTP 服务」**，点击 **「生成授权码」** 并完成安全验证后复制保存。
   - **网易 163 邮箱**：登录网页版 → 顶部 **「设置 → POP3/SMTP/IMAP」** → 开启 **「IMAP/SMTP 服务」**，在 **「客户端授权密码」** 区域点击 **「新增授权密码」**，完成验证后复制保存。
2. **配置发件人**：打开 **「设置 → 发件人」** 并点击 **「新增发件人」**，输入发件邮箱后填入上一步获取的 SMTP 授权码，点击 **「测试 SMTP 连接」** 通过后保存。
3. **定时或立即发信**：点击左侧 **「新建邮件」**，选择已配置好的发件人，填写收件人、主题与正文（可按需添加附件，并在 **「设置 → 运行与外观」** 中调整图片压缩参数），设定毫秒级预约时刻或切换到底部 **「立即」** 模式后提交。

---

## 追踪邮件到达时间（可选）

不配置此项也不影响正常定时与立即发信。发给自己或其他自有邮箱时，可通过 IMAP 核验邮件在收件服务器的秒级实际到达时刻：

1. **获取收件邮箱 IMAP 授权码**：需拥有目标收件邮箱的授权权限。对于 QQ 邮箱、网易 163 邮箱等常见邮局，开启 **「IMAP/SMTP 服务」** 生成的客户端授权码同时适用于 IMAP（获取路径与上方 SMTP 授权码一致，也可在邮箱安全设置中单独新增专用授权码）。
2. **新建收件人并启用 IMAP**：打开 **「设置 → 收件人」** 并点击 **「新增收件人」**，填写收件邮箱与可选备注名称，开启 **「启用 IMAP 实到时间追踪」**，填入上一步获取的 IMAP 授权码，点击 **「测试 IMAP 连接」** 通过后保存。
3. **发件后查看实到时间**：向该收件人发信并由 SMTP 受理后，DMail 会在 60 秒内自动轮询收件箱与垃圾箱，在 **「已发送」** 详情页高亮展示秒级 **「实际到达」** 时间、偏差及所在文件夹，展开时序条还可查看四节点时间标尺与 SMTP 投递简录；若超时未查到或发信后才补配 IMAP，可随时在详情页点击 **「重查 IMAP」**。

![IMAP 实到时间追踪与四节点精密时序](docs/images/delivery-timeline.png)

---

## 注意事项

- **首次发信建议先试发**：使用新建发件人正式发送第一封邮件前，建议先向自己可查收的邮箱发送一封测试邮件，确认投递正常后再用于正式发信，以避免意外。
- **附件与发信范围**：已支持添加本地文件附件（单封最多 10 个、压缩后总计 ≤ 25 MB）与可配置图片自动缩放压缩；单封邮件仍为纯文本正文与单收件人（不含抄送/密送或富文本 HTML）。
- **后台运行要求**：定时等待与发送过程中，软件必须保持在后台运行且电脑处于清醒状态；默认在有待发任务时关闭窗口自动最小化到托盘，也可在 **「设置 → 运行与外观」** 中开启 **「开机自动启动」** 与 **「始终常驻系统托盘」** 以降低错过预约的风险。
- **平台与登录方式**：仅支持 Windows，邮箱登录使用账号与密码或授权码。

---

## 可选只读命令行工具 `dmail-imap-viewer`

仓库内置独立只读 CLI 工具 `dmail-imap-viewer`，可从命令行读取桌面端已配置收件人的近期邮件到达时间、所在文件夹、发件人与主题，并与 DMail 本地发信记录比对耗时，不拉取邮件正文也不修改邮箱状态。使用前需先在 DMail 桌面端配置好对应收件人的 IMAP 凭据。

```powershell
# 编译释放版 CLI
npm run build:imap-viewer

# 直接运行，无参数时自动进入交互模式
.\src-tauri\target\release\dmail-imap-viewer.exe

# 列出本地已配置的收件人及 IMAP 凭据状态，不联网
.\src-tauri\target\release\dmail-imap-viewer.exe --list-recipients

# 查询指定收件人最近 15 封邮件
.\src-tauri\target\release\dmail-imap-viewer.exe --recipient user@example.com --limit 15
```

---

## 本地开发与源码构建

### 运行环境要求

- **操作系统**：Windows 10 / 11，仅支持 Windows。
- **工具链**：Node.js `22`、Rust `stable`、Tauri v2 Windows 依赖，即 MSVC C++ 生成工具与 Microsoft Edge WebView2 运行时。

### 常用开发命令

```powershell
# 1. 安装前端依赖
npm ci

# 2. 启动桌面端开发模式，同时运行前端 Vite 与 Rust 原生后端
npm run tauri dev

# 3. 仅编译检查前端资源
npm run build

# 4. 运行 Rust 后端测试
cargo test --manifest-path src-tauri/Cargo.toml

# 5. 构建桌面安装包
npm run tauri build
```

> **注意**：不要直接运行 `npm run dev` 后在浏览器中打开页面调试核心功能。DMail 的定时调度引擎、Windows 系统凭据读取、SMTP 投递与 IMAP 追踪均由原生 Rust 后端托管，在纯浏览器环境下会被运行时检测拦截。

### 关于签名打包

`src-tauri/tauri.conf.json` 默认启用了应用内更新产物生成开关 `createUpdaterArtifacts`。如需执行带更新签名的正式打包，请提前在环境变量中配置 `TAURI_SIGNING_PRIVATE_KEY` 及可选的 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`。

---

## 相关文档

- [更新日志](CHANGELOG.md)
- [项目文档总览](docs/README.md)
- [已确认需求规格](docs/requirements/confirmed.md)

---

## 开源协议

本项目采用 [MIT License](LICENSE) 开源。
