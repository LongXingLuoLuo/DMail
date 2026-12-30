type KeySegment =
  | { kind: 'key'; label: string }
  | { kind: 'sep'; label: string }

interface ShortcutItem {
  id: string
  title: string
  description?: string
  keys: KeySegment[]
}

interface ShortcutGroup {
  id: string
  settingId: string
  title: string
  items: ShortcutItem[]
}

const SHORTCUT_GROUPS: ShortcutGroup[] = [
  {
    id: 'global',
    settingId: 'shortcuts-global',
    title: '全局与导航',
    items: [
      {
        id: 'new-mail',
        title: '新建邮件',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: 'N' },
        ],
      },
      {
        id: 'switch-views',
        title: '切换主视图',
        description: '待发队列、草稿箱、已发送、异常与取消、发件账号、常用收件人',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: '1' },
          { kind: 'sep', label: '~' },
          { kind: 'key', label: '6' },
        ],
      },
      {
        id: 'toggle-settings',
        title: '打开 / 关闭设置',
        keys: [
          { kind: 'key', label: 'Ctrl' },
          { kind: 'sep', label: '+' },
          { kind: 'key', label: ',' },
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
    settingId: 'shortcuts-list',
    title: '任务列表',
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
    settingId: 'shortcuts-composer',
    title: '专注撰写器',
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
            className="inline-flex h-6 min-w-[24px] items-center justify-center rounded-[5px] border border-border/80 bg-surface px-1.5 font-mono text-[11px] font-medium leading-none text-foreground/85 shadow-[0_1px_0_rgba(0,0,0,0.04)] dark:border-white/[0.1] dark:bg-zinc-800 dark:text-zinc-200 dark:shadow-[0_1px_0_rgba(0,0,0,0.28)]"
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
      {SHORTCUT_GROUPS.map((group) => (
        <section key={group.id} data-setting-id={group.settingId}>
          <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
            {group.title}
          </h3>

          <div className="rounded-xl bg-zinc-100/75 px-4 py-1.5 dark:bg-zinc-900/70">
            {group.items.map((item) => (
              <div
                key={item.id}
                className="flex items-center justify-between gap-4 py-2"
              >
                <div className="min-w-0 flex-1">
                  <div className="text-[13px] font-medium text-foreground">
                    {item.title}
                  </div>
                  {item.description && (
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      {item.description}
                    </p>
                  )}
                </div>
                <KeyCombo segments={item.keys} />
              </div>
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}
