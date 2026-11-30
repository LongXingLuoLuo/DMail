# README 界面截图自动化维护指南

本指南说明如何使用仓库内置脚本自动生成与更新 `docs/images/*.png`，确保项目根目录 `README.md` 的展示截图始终与最新界面保持一致且默认脱敏。

## 何时必须重截

遇到以下任一情况时，应在前端构建通过后重新生成受影响的截图：

- 前端全局视觉、主题色阶、字体排版或左侧导航栏结构发生显著变更；
- 主工作台、居中专注撰写器、已发送时序详情页或设置页（发件人配置等）的布局、交互或界面文案发生调整；
- 准备发布新版本前，巡检发现 `README.md` 中的截图已落后于当前实际 UI。

## 一键执行命令

```powershell
# 全量重截：先构建前端资源，再自动开启脱敏模式重截全部 5 张标准图
npm run screenshots:readme -- --build

# 按需重截：仅更新受影响的指定截图（多个目标以英文逗号分隔）
npm run screenshots:readme -- --only=settings-sender,compose-scheduled

# 试跑预览：输出至指定临时目录，不覆盖 docs/images/ 现有文件
npm run screenshots:readme -- --out=<临时目录>

# 查看全部可用参数说明
npm run screenshots:readme -- --help
```

## 工作原理与隐私安全

- **无侵入环境隔离**：脚本 `scripts/capture-readme-screenshots.mjs` 自动起停本地 `vite preview` 静态服务，并在浏览器页面加载前通过 Playwright 注入无侵入 Tauri IPC mock，不启动原生后端，绝不读写本机 `%APPDATA%` 下的真实 SQLite 数据库或 Windows 系统凭据库。
- **统一视口与高清渲染**：固定采用默认桌面窗口尺寸 `1120×740` 与 `2x` 高清缩放比（Device Scale Factor）截取完整应用视口。
- **默认全量脱敏**：截图前自动发送快捷键 `Ctrl+Shift+H` 开启应用内全量「脱敏模式」（隐藏邮箱前缀、显示/备注名称、登录账号及邮件主题与正文，保留邮局域名、时间与投递状态），并等待切换提示 Toast 完全消失后再执行截屏。

## 运行环境依赖

- 脚本会自动探测项目本地或全局安装的 Playwright（包括 `@playwright/cli` 内置模块）以及系统已安装的 Microsoft Edge 或 Google Chrome 浏览器。
- 若在新开发机上首次运行提示未找到 Playwright 驱动模块，执行以下命令安装即可：

```powershell
npm i -g playwright-core
```

## 标准截图映射与扩展方式

| 目标 ID（`--only`） | 输出文件 | 对应页面状态 | `README.md` 展示位置 |
| --- | --- | --- | --- |
| `hero-workbench-light` | `docs/images/hero-workbench-light.png` | 主工作台（浅色主题） | 顶部首屏主图（`<picture>` 浅色源） |
| `hero-workbench-dark` | `docs/images/hero-workbench-dark.png` | 主工作台（深色主题，同视角） | 顶部首屏主图（`<picture>` 深色源） |
| `compose-scheduled` | `docs/images/compose-scheduled.png` | 新建邮件弹窗（居中专注撰写器与毫秒级定时控制栏） | 「界面预览」左列 |
| `settings-sender` | `docs/images/settings-sender.png` | 设置 → 发件人（认证 SMTP 发件人配置） | 「界面预览」右列 |
| `delivery-timeline` | `docs/images/delivery-timeline.png` | 已发送详情页（展开实际到达时间、四节点时序标尺与 SMTP 简录） | 「追踪邮件到达时间（可选）」章节底部 |

如需新增截图目标、删改图片或调整演示数据：

1. 修改 `scripts/capture-readme-screenshots.mjs` 中的 mock 状态或截图目标定义；
2. 同步维护 [`docs/images/README.md`](README.md) 中的文件索引；
3. 更新项目根目录 `README.md` 中的图片引用。

## 生成后看图复核清单

每次运行脚本产出截图后，人工或 AI **必须逐张看图复核**以下 4 项，确认无异常后再提交：

1. **亮/暗主题对比度正常**：浅色与深色主图表面色阶、1px 边框、徽标与文字对比度清晰正常，无样式丢失；
2. **脱敏模式生效**：全图所有邮箱前缀、显示/备注名称、登录账号及邮件主题与正文均已脱敏，无任何敏感信息露出；
3. **无残留浮层或截断溢出**：画面中无未消散的 Toast 提示、异常加载态、文字重叠或非预期布局截断；
4. **与当前 UI 文案一致**：导航栏、标签页名称、按钮文案及字段排布与当前最新源码完全一致。
