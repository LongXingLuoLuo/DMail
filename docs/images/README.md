# 界面截图资源

本目录用于存放项目根目录 `README.md` 在 GitHub 页面展示用的桌面端界面截图及自动化维护说明，不参与程序构建。更新或新增截图前请先阅读 [`capture-guide.md`](capture-guide.md)。

## 文档说明

| 文件名 | 用途 |
| --- | --- |
| [`capture-guide.md`](capture-guide.md) | README 界面截图自动化重截命令、工作原理与看图复核指南（维护截图前必读） |
| `README.md` | 本目录文档与图片资源索引 |

## 图片文件索引

| 文件名 | 对应界面 | 用途 |
| --- | --- | --- |
| `hero-workbench-light.png` | 主工作台（浅色主题） | `README.md` 顶部首屏浅色主图 |
| `hero-workbench-dark.png` | 主工作台（深色主题，同视角） | `README.md` 顶部首屏深色主图（支持 GitHub 自动适配亮/暗主题） |
| `compose-scheduled.png` | 新建邮件弹窗（居中专注撰写器，展示毫秒级定时控制栏） | `README.md`「界面预览」章节展示 |
| `settings-sender.png` | 发件账号（认证 SMTP 发件人配置） | `README.md`「界面预览」章节展示 |
| `delivery-timeline.png` | 已发送详情页（展开精密时序标尺、实际到达时间与 SMTP 简录） | `README.md`「追踪邮件到达时间（可选）」章节展示 |

## 截图注意事项

- **自动化与隐私脱敏**：优先运行 `npm run screenshots:readme -- --build` 自动生成（固定 `1120×740` 视口并默认开启应用内全量「脱敏模式」）；若手动补充截图，同样须先开启脱敏模式（`Ctrl+Shift+H`），切勿暴露真实邮箱前缀、姓名、主题正文或授权码。
- **看图复核与索引同步**：每次更新截图后须按 [`capture-guide.md`](capture-guide.md) 清单看图核验；新增、重命名或删除本目录文件时，请同步维护本 `README.md` 索引。
