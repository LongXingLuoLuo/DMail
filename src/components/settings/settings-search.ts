import type { SettingsTab } from '@/types/dmail'

export interface SettingsSearchItem {
  id: string
  tab: SettingsTab
  tabLabel: string
  title: string
  description: string
  keywords: string[]
  fallbackId?: string
}

export const SETTINGS_SEARCH_ITEMS: SettingsSearchItem[] = [
  // 外观与隐私
  {
    id: 'appearance-theme',
    tab: 'appearance',
    tabLabel: '外观与隐私',
    title: '外观主题',
    description: '切换跟随系统、浅色或深色界面主题',
    keywords: ['主题', '外观', '深色', '浅色', '暗黑', '亮色', '跟随系统', '配色', 'theme', 'dark', 'light', 'system'],
  },
  {
    id: 'appearance-palette',
    tab: 'appearance',
    tabLabel: '外观与隐私',
    title: '背景配色',
    description: '切换默认、暖纸、柔绿或柔灰低眩光护眼背景色板',
    keywords: ['配色', '护眼', '背景色', '暖纸', '柔绿', '柔灰', '羊皮纸', '色板', 'palette', 'eye-care'],
  },
  {
    id: 'appearance-privacy',
    tab: 'appearance',
    tabLabel: '外观与隐私',
    title: '脱敏模式',
    description: '隐藏列表、详情、附件名及提示中的敏感信息（Ctrl + Shift + H）',
    keywords: ['脱敏', '隐私', '隐藏', '截图', '敏感信息', '打码', 'Ctrl+Shift+H', 'privacy'],
  },

  // 运行与通知
  {
    id: 'runtime-autostart',
    tab: 'runtime',
    tabLabel: '运行与通知',
    title: '开机自动启动',
    description: 'Windows 登录时自动静默启动并驻留系统托盘',
    keywords: ['开机', '自启动', '自动启动', '登录', 'Windows', '跨天', 'autostart'],
  },
  {
    id: 'runtime-close-behavior',
    tab: 'runtime',
    tabLabel: '运行与通知',
    title: '关闭主窗口时',
    description: '选择点击窗口关闭按钮后的托盘驻留策略或直接退出应用',
    keywords: ['关闭', '托盘', '最小化', '常驻', '退出', '主窗口', 'tray'],
  },
  {
    id: 'runtime-wakelock',
    tab: 'runtime',
    tabLabel: '运行与通知',
    title: '防休眠保护',
    description: '队列存在待发任务时阻止系统休眠',
    keywords: ['休眠', '防休眠', '睡眠', '电源', '保护', 'wakelock'],
  },
  {
    id: 'runtime-notifications',
    tab: 'runtime',
    tabLabel: '运行与通知',
    title: 'Windows 桌面通知',
    description: '发送完成、投递失败或错过触发窗口时推送桌面提醒',
    keywords: ['通知', '桌面通知', '提醒', '弹窗', '推送', 'Windows', 'notification'],
  },

  // 定时发送
  {
    id: 'scheduling-grace-seconds',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: '触发迟到宽限阈值',
    description: '超过预约时刻该秒数仍未触发时判定为已错过且不自动补发（1–300 秒）',
    keywords: ['宽限', '迟到', '阈值', '错过', '补发', '秒', '定时', '触发', 'grace'],
  },
  {
    id: 'scheduling-smtp-preconnect',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: 'SMTP 提前建连预热',
    description: '定时触发前提前完成 TCP / TLS 握手与 SMTP 认证，到点立即提交发信',
    keywords: ['SMTP', '预热', '建连', '提前建连', 'TCP', 'TLS', '握手', '认证', 'preconnect'],
  },
  {
    id: 'scheduling-smtp-preconnect-lead',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: '提前建连时间',
    description: '到达预约时刻前发起预热建连，兼容 1–10 秒提前量',
    keywords: ['提前建连时间', '提前量', '2秒', '3秒', '5秒', '预热', 'SMTP', 'lead'],
    fallbackId: 'scheduling-smtp-preconnect',
  },
  {
    id: 'scheduling-quick-presets',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: '自定义快捷时间',
    description: '添加或删除相对偏移与指定日期时刻（每日、每周），最多 12 项',
    keywords: [
      '快捷时间',
      '快捷菜单',
      '预设',
      '偏移',
      '相对偏移',
      '每日',
      '每周',
      '本周',
      '下周',
      '周几',
      '周一',
      '添加',
      '删除',
      'clock',
      'quick',
      'preset',
    ],
  },
  {
    id: 'scheduling-quick-tools',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: '内置快捷辅助项',
    description: '控制快捷菜单中是否显示「下个整点」与「.000 毫秒归零」',
    keywords: [
      '下个整点',
      '整点',
      '毫秒归零',
      '.000',
      '辅助项',
      '快捷时间',
      '预设',
      'quick',
      'preset',
    ],
  },
  {
    id: 'scheduling-remember-last',
    tab: 'scheduling',
    tabLabel: '定时发送',
    title: '记住上次定时时间',
    description: '在快捷菜单顶部提供上一次成功预约的未来时间，方便连续预约同一时刻',
    keywords: [
      '记住',
      '上次定时',
      '上次时间',
      '快捷时间',
      '预设',
      '连续预约',
      'remember',
      'quick',
      'preset',
    ],
  },

  // 附件与压缩
  {
    id: 'attachments-compress-toggle',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '自动压缩图片',
    description: '自动缩放压缩 JPG/PNG/WebP/BMP 并纠正竖拍方向',
    keywords: ['附件', '压缩', '调整大小', '图片压缩', '自动压缩', 'JPG', 'PNG', 'WebP', 'BMP', '透明', 'GIF', '竖拍'],
  },
  {
    id: 'attachments-max-dimension',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '最大边长',
    description: '设置图片自动缩放后的最大像素边长（1280 / 1920 / 2560 px 或不缩放）',
    keywords: ['最大边长', '尺寸', '分辨率', '缩放', '1280', '1920', '2560', '像素', 'px', '图片'],
    fallbackId: 'attachments-compress-toggle',
  },
  {
    id: 'attachments-quality',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '压缩画质',
    description: '设置图片压缩画质档位（高画质 85% / 均衡 78% / 小体积 65%）',
    keywords: ['画质', '压缩画质', '质量', '高画质', '均衡', '小体积', '85%', '78%', '65%', 'quality'],
    fallbackId: 'attachments-compress-toggle',
  },
  {
    id: 'attachments-local-storage',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '本地存储与清理',
    description: '查看本地附件目录占用、受保护与可释放空间及已终结历史任务数',
    keywords: ['存储', '本地存储', '空间', '磁盘', '占用', '清理', '附件副本', '历史', '统计', 'storage', 'disk'],
  },
  {
    id: 'attachments-auto-purge',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '启动时自动清理历史附件副本',
    description: '启动 DMail 时自动清理超过设定天数的已终结历史任务本地附件副本',
    keywords: ['自动清理', '启动时', '历史附件', '附件副本', '天数', '30天', '90天', '180天', '空间', '清理', 'purge'],
    fallbackId: 'attachments-local-storage',
  },
  {
    id: 'attachments-manual-cleanup',
    tab: 'attachments',
    tabLabel: '附件与压缩',
    title: '清理历史附件副本 / 批量删除本地记录',
    description: '按时间范围仅清理本地附件副本，或批量删除本地已终结历史任务记录',
    keywords: ['手动清理', '清理', '仅清理附件副本', '批量删除', '删除本地记录', '历史任务', '释放空间', '磁盘', '已终结', 'delete', 'purge'],
    fallbackId: 'attachments-local-storage',
  },

  // 快捷键
  {
    id: 'shortcuts-global',
    tab: 'shortcuts',
    tabLabel: '快捷键',
    title: '全局与导航快捷键',
    description: '打开撰写器、切换主视图、打开设置、逐层关闭与切换脱敏模式',
    keywords: ['快捷键', '全局', '导航', 'Ctrl+N', 'Esc', 'Ctrl+Shift+H', '设置', 'shortcut'],
  },
  {
    id: 'shortcuts-task-list',
    tab: 'shortcuts',
    tabLabel: '快捷键',
    title: '任务列表快捷键',
    description: '上下切换选中记录与快速编辑待发预约或草稿',
    keywords: ['快捷键', '任务列表', '上下切换', '编辑', '方向键', 'E'],
  },
  {
    id: 'shortcuts-composer',
    tab: 'shortcuts',
    tabLabel: '快捷键',
    title: '专注撰写器快捷键',
    description: '快速提交发信与键盘选择收件人下拉候选',
    keywords: ['快捷键', '撰写器', '提交', 'Ctrl+Enter', '收件人', '发信'],
  },

  // 更新与关于
  {
    id: 'updates-check',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '软件版本与检查更新',
    description: '查看当前 DMail 版本、许可证状态并手动检查新版本',
    keywords: ['更新', '版本', '检查更新', '升级', '新版本', '关于', 'MIT', 'GitHub', 'update', 'version'],
  },
  {
    id: 'updates-auto',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '启动时自动检查更新',
    description: '打开 DMail 时静默检查 GitHub Releases 是否有新版本',
    keywords: ['自动检查更新', '静默检查', '启动', '更新提醒', 'GitHub Releases'],
  },
  {
    id: 'updates-github',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: 'GitHub 仓库',
    description: '访问 DMail 开源项目仓库与 MIT 开源许可',
    keywords: ['github', '仓库', '开源', '源码', '许可', 'MIT', 'repo'],
  },
  {
    id: 'updates-feedback',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '报告问题',
    description: '在 GitHub 提交 Bug 报告（自动预填版本号与系统信息）',
    keywords: ['反馈', 'bug', 'issue', '建议', '报错', '提单', 'feedback'],
  },
  {
    id: 'updates-feature-request',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '功能建议',
    description: '在 GitHub 提交新功能想法或体验改进建议',
    keywords: ['功能', '建议', '需求', '提案', '改进', '反馈', 'feature', 'request', 'enhancement', 'github'],
  },
  {
    id: 'updates-diagnostic-log',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '诊断与运行日志',
    description: '复制已自动脱敏的诊断日志或打开本地日志目录排查异常',
    keywords: ['日志', '诊断', '脱敏', '排查', '报错', 'log', 'diagnostic'],
  },
  {
    id: 'updates-changelog',
    tab: 'updates',
    tabLabel: '更新与关于',
    title: '更新日志',
    description: '在 GitHub Releases 查看 DMail 历史版本发布记录与变更说明',
    keywords: ['日志', '更新日志', '版本历史', '发布记录', 'changelog'],
  },
]

function scoreItem(item: SettingsSearchItem, tokens: string[]): number {
  const titleLower = item.title.toLowerCase()
  const descLower = item.description.toLowerCase()
  const tabLower = item.tabLabel.toLowerCase()
  const keywordsLower = item.keywords.map((kw) => kw.toLowerCase())

  let score = 0
  for (const token of tokens) {
    let tokenScore = 0
    if (titleLower === token) {
      tokenScore = 100
    } else if (titleLower.startsWith(token)) {
      tokenScore = 80
    } else if (titleLower.includes(token)) {
      tokenScore = 60
    } else if (keywordsLower.some((kw) => kw === token)) {
      tokenScore = 50
    } else if (keywordsLower.some((kw) => kw.includes(token))) {
      tokenScore = 35
    } else if (tabLower.includes(token)) {
      tokenScore = 25
    } else if (descLower.includes(token)) {
      tokenScore = 15
    }

    if (tokenScore === 0) {
      return 0
    }
    score += tokenScore
  }

  return score
}

export function searchSettings(query: string): SettingsSearchItem[] {
  const normalized = query.trim().toLowerCase()
  if (!normalized) return []

  const tokens = normalized.split(/\s+/).filter(Boolean)
  if (tokens.length === 0) return []

  return SETTINGS_SEARCH_ITEMS.map((item) => ({
    item,
    score: scoreItem(item, tokens),
  }))
    .filter((entry) => entry.score > 0)
    .sort((a, b) => b.score - a.score)
    .map((entry) => entry.item)
}
