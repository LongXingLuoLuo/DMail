import * as React from 'react'
import { Compass, ListFilter, PenLine } from 'lucide-react'
import { Card } from '@/components/ui/card'

type KeySegment =
  | { kind: 'key'; label: string }
  | { kind: 'sep'; label: string }

interface ShortcutItem {
  id: string
  title: string
  keys: KeySegment[]
}

interface ShortcutGroup {
  id: string
  title: string
  icon: React.ComponentType<{ className?: string }>
  items: ShortcutItem[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'global',
    title: '全局与导航',
    icon: Compass,
    items: [
      {
        id: 'new-mail',
        title: '打开专注撰写器',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'N' },
        ],
      },
      {
        id: 'switch-view',
        title: '切换待发队列 / 已发送 / 异常与取消 / 设置',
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
        title: '逐层关闭弹窗或抽屉',
        keys: [{ kind: 'key', label: 'Esc' }],
      },
      {
        id: 'toggle-privacy',
        title: '切换脱敏模式',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'Shift' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'H' },
        ],
      },
    ],
  },
  {
    id: 'task-list',
    title: '任务列表',
    icon: ListFilter,
    items: [
      {
        id: 'navigate-tasks',
        title: '上下切换选中记录',
        keys: [
          { kind: 'key', label: '↑' },
          { kind: 'sep', label: '/' },
          { kind: 'key', label: '↓' },
        ],
      },
      {
        id: 'edit-scheduled',
        title: '编辑当前选中的待发送预约',
        keys: [{ kind: 'key', label: 'E' }],
      },
    ],
  },
  {
    id: 'composer',
    title: '专注撰写器',
    icon: PenLine,
    items: [
      {
        id: 'submit-compose',
        title: '提交当前定时或立即发信',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'Enter' },
        ],
      },
      {
        id: 'recipient-picker',
        title: '选择收件人下拉候选',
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
    <div className="space-y-3.5">
      {SHORTCUT_GROUPS.map((group) => {
        const Icon = group.icon
        return (
          <Card key={group.id} className="divide-y divide-border overflow-hidden">
            <div className="flex items-center gap-2 bg-muted/25 px-5 py-2.5 dark:bg-muted/30">
              <Icon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
              <h3 className="text-xs font-semibold text-foreground">
                {group.title}
              </h3>
            </div>

            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 px-5 py-2.5"
              >
                <span className="min-w-0 flex-1 text-[13px] text-foreground">
                  {item.title}
                </span>
                <KeyCombo segments={item.keys} />
              </div>
            ))}
          </Card>
        )
      })}
    </div>
  )
}
