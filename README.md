# DMail

[![Release](https://img.shields.io/github/v/release/LongXingLuoLuo/DMail?label=Release&color=2563EB)](https://github.com/LongXingLuoLuo/DMail/releases)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D6)
![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-20232A?logo=react&logoColor=61DAFB)

**DMail** 是一款面向 Windows 的本地定时发信桌面工具，核心作用是**精准到秒控制邮箱发送邮件**。

软件基于 Tauri v2（Rust）与 React 18 / TypeScript 构建，所有定时调度、发信投递与记录持久化均在本机完成，无需外部数据库或服务端。界面支持精确到毫秒（`YYYY-MM-DD HH:mm:ss.SSS`）的时间预约，并可选通过 IMAP 核验邮件在收件服务器的秒级实际到达时间。

## 核心功能

- **精准定时与立即发信**：支持毫秒级预约时刻、快捷时间预设（`+15 秒`、`+1 分钟`、`+5 分钟`、`下个整点`、`.000 毫秒归零`）及立即发送；本地 SQLite 持久化支持重启恢复，配合单实例锁、防休眠保护与托盘常驻。
- **双模式出站投递**：支持**认证 SMTP**（推荐，SSL/TLS `465`、STARTTLS `587` 等，内置常见邮局快捷预设与域名自动填充）与**本机直投（Direct MX）**（直接解析 MX 记录连接 25 端口，适合自建或内网测试端）。
- **IMAP 实到时间追踪**：邮件由 SMTP 受理后，在 60 秒内自动轮询匹配收件箱/垃圾箱中的服务器收件时间（秒级 `INTERNALDATE`）与所在文件夹，支持随时手动重查。
- **连接诊断**：支持只读 NTP 时钟偏移检查与 Direct MX 分段握手探针（仅测试握手，不发信）。
- **本地安全存储**：任务与配置保存在 `%APPDATA%\com.dmail.app\dmail.sqlite3`，SMTP / IMAP 密码与授权码单独存入 Windows 系统凭据库。

> 仅支持 Windows；当前单封邮件为单收件人纯文本（不含附件与草稿箱），邮局登录使用账号与密码/授权码。

---

## 安装与更新

- 前往 [GitHub Releases](https://github.com/LongXingLuoLuo/DMail/releases) 下载安装：推荐 **NSIS 安装包**（支持简体中文向导与应用内自动更新），也提供 **MSI 安装包**与**便携版（`portable.exe`）**。
- 可在 **「发件人与设置 → 运行与外观 → 软件更新与关于」** 中手动检查更新，或开启「启动时自动检查更新」。

---

## 快速上手

1. **配置发件人**：按 `Ctrl+4` 进入 **「发件人与设置 → 发件人」**，点击 **「新增发件人」**。推荐使用 **认证 SMTP**，选择对应邮局预设（支持 QQ、163、126、腾讯企业邮、阿里企业邮、Gmail、Resend），填写邮箱授权码或应用专用密码，点击 **「测试 SMTP 连接」** 通过后保存。
2. **定时或立即发信**：点击左侧 **「新建邮件」**（`Ctrl+N`），选好发件人并填写收件人、主题与正文，设定预约时刻或切换到底部 **「立即」** 模式后提交（`Ctrl+Enter`）。保持电脑清醒且应用运行即可准时发信（待发队列非空时关闭窗口会自动最小化到系统托盘）。
3. **（可选）追踪实际到达时间**：在 **「发件人与设置 → 收件人」** 中新增或编辑收件人，开启 **「启用 IMAP 实到时间追踪」** 并填写收件邮箱授权码，测试连接后保存；发信完成后将自动核验实到时间与所在文件夹，也可在详情页手动点击 **「重查 IMAP」**。
4. **（可选）环境诊断**：点击左下角引擎状态区，可执行 NTP 时钟偏移自检或 Direct MX 握手测试。

---

## 可选只读命令行工具（`dmail-imap-viewer`）

仓库内置独立只读 CLI 工具 `dmail-imap-viewer`，用于直接从命令行读取桌面端已配置收件人的近期邮件到达时间、所在文件夹、发件人与主题，并与 DMail 本地发信记录比对耗时（不拉取邮件正文，也不修改邮箱任何状态）。

> **前置依赖**：`dmail-imap-viewer` 会读取桌面端数据库及对应的 Windows 系统凭据，使用前请先在 DMail 桌面端配置好相应收件人的 IMAP 信息。

构建与常用命令：

```powershell
# 编译释放版 CLI
npm run build:imap-viewer

# 直接运行（无参数时自动进入交互模式）
.\src-tauri\target\release\dmail-imap-viewer.exe

# 列出本地已配置的收件人及 IMAP 凭据状态（不联网）
.\src-tauri\target\release\dmail-imap-viewer.exe --list-recipients

# 查询指定收件人最近 15 封邮件
.\src-tauri\target\release\dmail-imap-viewer.exe --recipient user@example.com --limit 15
```

支持的参数：

| 参数 | 说明 |
| --- | --- |
| `-h`, `--help` | 显示命令行帮助 |
| `--db <PATH>` | 指定 SQLite 数据库路径（默认读取 `%APPDATA%\com.dmail.app\dmail.sqlite3`） |
| `-r`, `--recipient <值>` | 按收件人 ID、邮箱地址或 `all` 指定查询目标 |
| `-n`, `--limit <N>` | 查询最近邮件数量，范围 `1–100`（默认 `15`） |
| `--only-matched` | 仅显示与 DMail 发信记录匹配的邮件 |
| `--list-recipients` | 列出本地收件人与凭据状态，不发起网络请求 |
| `--json` | 以 JSON 格式输出（需配合 `--recipient` 或 `--list-recipients`） |
| `-i`, `--interactive` | 强制进入交互模式 |

---

## 本地开发与源码构建

### 运行环境要求

- **操作系统**：Windows 10 / 11（仅支持 Windows）
- **工具链**（CI 实测基线）：Node.js `22`、Rust `stable`、Tauri v2 Windows 依赖（MSVC C++ 生成工具与 Microsoft Edge WebView2 运行时）

### 常用开发命令

```powershell
# 1. 安装前端依赖
npm ci

# 2. 启动桌面端开发模式（包含前端 Vite 与 Rust 原生后端）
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

`src-tauri/tauri.conf.json` 默认启用了应用内更新产物生成（`createUpdaterArtifacts: true`）。如需执行带更新签名的正式打包，请提前在环境变量中配置 `TAURI_SIGNING_PRIVATE_KEY`（以及可选的 `TAURI_SIGNING_PRIVATE_KEY_PASSWORD`）。

---

## 相关文档

- [更新日志](CHANGELOG.md)
- [项目文档总览](docs/README.md)
- [已确认需求规格](docs/requirements/confirmed.md)
- [新版原型设计与交互说明](docs/design/prototype-design.md)
