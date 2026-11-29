# DMail

[![Release](https://img.shields.io/github/v/release/LongXingLuoLuo/DMail?label=Release&color=2563EB)](https://github.com/LongXingLuoLuo/DMail/releases)
![Platform](https://img.shields.io/badge/Platform-Windows-0078D6)
![Tauri](https://img.shields.io/badge/Tauri-v2-24C8DB?logo=tauri&logoColor=white)
![Rust](https://img.shields.io/badge/Rust-2021-000000?logo=rust&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5-3178C6?logo=typescript&logoColor=white)
![React](https://img.shields.io/badge/React-18-20232A?logo=react&logoColor=61DAFB)

**DMail** 是一款面向 Windows 的本地定时发信桌面工具，核心作用是**精准到秒控制邮箱发送邮件**。

软件基于 Tauri v2、Rust 与 React 18 构建，所有定时调度、发信投递与记录持久化均在本机完成，无需外部数据库或服务端。界面支持精确到毫秒的时间预约，并可选通过 IMAP 核验邮件在收件服务器的秒级实际到达时间。

## 核心功能

- **精准定时与立即发信**：支持 `YYYY-MM-DD HH:mm:ss.SSS` 毫秒级预约时刻、快捷时间预设与立即发送；本地 SQLite 持久化支持重启恢复，并内置单实例锁、防休眠保护、托盘常驻及运行期系统时钟跳变（`>500ms`）检测。
- **认证 SMTP 出站投递**：通过进程内认证 SMTP 投递邮件，支持 SSL/TLS `465`、STARTTLS `587` 及仅测试用无加密 `25`，支持 `AUTH PLAIN` / `AUTH LOGIN` 认证、常见邮局快捷预设与域名自动填充。
- **IMAP 实到时间追踪**：邮件由 SMTP 受理后，在 60 秒内自动轮询匹配收件箱与垃圾箱中的服务器收件时间及所在文件夹，并支持手动重查。
- **本地发信引擎状态**：侧边栏左下角常驻只读展示本地发信引擎就绪/异常状态、防休眠图标与实时本机时钟（悬浮可查看待发/发送中任务计数与防休眠状态），并支持在设置页查看引擎详情与手动重新检查。
- **本地安全存储**：任务与配置保存在 `%APPDATA%\com.dmail.app\dmail.sqlite3`，SMTP 与 IMAP 密码及授权码单独存入 Windows 系统凭据库。

---

## 安装与更新

- 前往 [GitHub Releases](https://github.com/LongXingLuoLuo/DMail/releases) 下载安装：推荐使用支持简体中文向导与应用内自动更新的 **NSIS 安装包**，同时提供 **MSI 安装包**与**便携版**。
- 可在 **「发件人与设置 → 运行与外观 → 软件更新与关于」** 中手动检查更新，或开启「启动时自动检查更新」。

---

## 快速上手

1. **配置发件人**：打开 **「发件人与设置 → 发件人」** 并点击 **「新增发件人」**，选择 QQ、163、126、腾讯企业邮、阿里企业邮、Gmail 或 Resend 预设（或手动填写认证 SMTP 服务器），填入邮箱授权码或应用专用密码，点击 **「测试 SMTP 连接」** 通过后保存。
2. **定时或立即发信**：点击左侧 **「新建邮件」**，选好已配置的认证 SMTP 发件人（若尚未配置可点击引导直接跳转设置页添加），填写收件人、主题与正文，设定预约时刻或切换到底部 **「立即」** 模式后提交。
3. **追踪实际到达时间**：如需核验到达时刻，可在 **「发件人与设置 → 收件人」** 中新增或编辑收件人，开启 **「启用 IMAP 实到时间追踪」** 并填写收件邮箱授权码，测试连接后保存；发信完成后将自动核验，也可在详情页点击 **「重查 IMAP」**。
4. **查看引擎与运行守护**：左下角只读状态栏常驻展示本地发信引擎状态、防休眠图标与实时本机时钟；如需手动重新检查引擎状态或调整防休眠保护、托盘常驻、桌面通知与迟到宽限阈值，可前往 **「发件人与设置 → 运行与外观」** 操作。

---

## 注意事项

- **不支持发送附件**：当前仅支持纯文本、单收件人发信。
- **后台运行要求**：定时等待与发送过程中，软件必须保持在后台运行且电脑处于清醒状态；有待发任务时关闭窗口会自动最小化到系统托盘。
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
- [新版原型设计与交互说明](docs/design/prototype-design.md)
