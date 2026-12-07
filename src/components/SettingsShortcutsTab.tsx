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
        id: 'switch-1',
        title: '待发队列',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '1' },
        ],
      },
      {
        id: 'switch-2',
        title: '草稿箱',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '2' },
        ],
      },
      {
        id: 'switch-3',
        title: '已发送',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '3' },
        ],
      },
      {
        id: 'switch-4',
        title: '异常与取消',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '4' },
        ],
      },
      {
        id: 'switch-5',
        title: '发件账号',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '5' },
        ],
      },
      {
        id: 'switch-6',
        title: '常用收件人',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '6' },
        ],
      },
      {
        id: 'switch-7',
        title: '设置',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '7' },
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
        title: '编辑当前选中的待发预约或草稿',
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
            className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-[5px] bg-[#F4F4F5] px-1.5 text-[11px] font-medium leading-none text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300"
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
          <Card key={group.id} className="divide-y divide-black/[0.05] overflow-hidden dark:divide-white/[0.06]">
            <div className="flex items-center gap-2 bg-zinc-50/70 px-5 py-2.5 dark:bg-white/[0.02]">
              <Icon className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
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
