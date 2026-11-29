import * as React from 'react'
import { Compass, Keyboard, ListFilter, PenLine } from 'lucide-react'
import { Card } from '@/components/ui/card'

type KeySegment =
  | { kind: 'key'; label: string }
  | { kind: 'sep'; label: string }

interface ShortcutItem {
  id: string
  title: string
  description: string
  keys: KeySegment[]
}

interface ShortcutGroup {
  id: string
  title: string
  subtitle: string
  icon: React.ComponentType<{ className?: string }>
  items: ShortcutItem[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'global',
    title: '全局与导航',
    subtitle: '随时新建邮件、切换工作台模块或关闭当前浮层',
    icon: Compass,
    items: [
      {
        id: 'new-mail',
        title: '打开专注撰写器',
        description: '无弹窗遮挡时，随时快速新建定时或立即发信任务',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'N' },
        ],
      },
      {
        id: 'switch-view',
        title: '切换工作台视图',
        description: '依次跳转到待发队列（1）、已发送（2）、异常与取消（3）和发件人与设置（4）',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '1' },
          { kind: 'sep', label: '~' },
          { kind: 'key', label: '4' },
        ],
      },
      {
        id: 'close-layer',
        title: '逐层关闭浮层',
        description: '关闭当前弹窗、抽屉或下拉建议；撰写器存在未保存改动时会提示确认',
        keys: [{ kind: 'key', label: 'Esc' }],
      },
    ],
  },
  {
    id: 'task-list',
    title: '任务列表',
    subtitle: '在待发队列、已发送与异常记录列表中快速浏览与操作',
    icon: ListFilter,
    items: [
      {
        id: 'navigate-tasks',
        title: '上下切换选中记录',
        description: '在当前筛选结果列表中逐条移动并预览邮件详情与时序信息',
        keys: [
          { kind: 'key', label: '↑' },
          { kind: 'sep', label: '/' },
          { kind: 'key', label: '↓' },
        ],
      },
      {
        id: 'edit-scheduled',
        title: '编辑当前选中的待发送预约',
        description: '仅当所选记录处于「待发送」状态且焦点不在输入框时生效',
        keys: [{ kind: 'key', label: 'E' }],
      },
    ],
  },
  {
    id: 'composer',
    title: '专注撰写器',
    subtitle: '写信过程中的快速选择与提交操作',
    icon: PenLine,
    items: [
      {
        id: 'submit-compose',
        title: '提交当前发送模式',
        description: '按底部当前所选模式执行定时预约、保存预约修改或立即发送',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'Enter' },
        ],
      },
      {
        id: 'recipient-picker',
        title: '收件人下拉建议选择',
        description: '聚焦收件人输入框时，使用方向键切换候选并按回车确认填入',
        keys: [
          { kind: 'key', label: '↑' },
          { kind: 'sep', label: '/' },
          { kind: 'key', label: '↓' },
          { kind: 'sep', label: '·' },
          { kind: 'key', label: 'Enter' },
        ],
      },
    ],
  },
]

function KeyCombo({ segments }: { segments: KeySegment[] }) {
  return (
    <div className="flex shrink-0 items-center gap-1">
      {segments.map((seg, idx) =>
        seg.kind === 'key' ? (
          <kbd
            key={idx}
            className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-[5px] border border-border bg-surface px-1.5 tabular-mono text-[11px] font-medium leading-none text-foreground shadow-[0_1px_0_hsl(var(--border))] dark:bg-zinc-800/90 dark:shadow-[0_1px_0_rgba(0,0,0,0.55),inset_0_1px_0_rgba(255,255,255,0.06)]"
          >
            {seg.label}
          </kbd>
        ) : (
          <span
            key={idx}
            className="px-0.5 text-[11px] text-muted-foreground/80"
            aria-hidden="true"
          >
            {seg.label}
          </span>
        )
      )}
    </div>
  )
}

export function SettingsShortcutsTab() {
  return (
    <div className="space-y-5">
      {/* Intro Header */}
      <div className="flex items-start justify-between gap-4">
        <div className="min-w-0 flex-1">
          <div className="flex items-center gap-2">
            <Keyboard className="h-4 w-4 shrink-0 text-muted-foreground" />
            <h2 className="text-sm font-semibold text-foreground">键盘快捷键</h2>
          </div>
          <p className="mt-0.5 text-xs text-muted-foreground">
            以下快捷键均已在当前版本中生效；光标位于输入框或正文编辑器内时，单键导航快捷键会自动避让
          </p>
        </div>
      </div>

      {/* Grouped Shortcut Cards */}
      <div className="space-y-4">
        {SHORTCUT_GROUPS.map((group) => {
          const Icon = group.icon
          return (
            <Card key={group.id} className="divide-y divide-border overflow-hidden">
              <div className="flex items-center gap-2.5 bg-muted/25 px-5 py-3 dark:bg-muted/30">
                <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border/80 bg-surface text-muted-foreground">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="text-xs font-semibold text-foreground">
                    {group.title}
                  </h3>
                  <p className="text-[11px] text-muted-foreground">
                    {group.subtitle}
                  </p>
                </div>
              </div>

              {group.items.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center justify-between gap-3 px-5 py-3.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      {item.title}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.description}
                    </p>
                  </div>
                  <KeyCombo segments={item.keys} />
                </div>
              ))}
            </Card>
          )
        })}
      </div>
    </div>
  )
}
