import * as React from 'react'
import {
  Activity,
  Archive,
  Clock3,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Settings2,
  ShieldCheck,
  ShieldOff,
} from 'lucide-react'
import { Button } from '@/components/ui/button'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { formatClockHMS, getShortOffsetLabel } from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type { EngineStatus, NavView, NtpStatus } from '@/types/dmail'

interface SidebarRailProps {
  activeView: NavView
  onSelectView: (view: NavView) => void
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenCompose: () => void
  scheduledCount: number
  totalCount: number
  engineStatus: EngineStatus
  ntpStatus: NtpStatus
  wakeLockEnabled: boolean
  nowMs: number
}

function SidebarBrandMark() {
  return (
    <svg
      viewBox="76 76 872 872"
      fill="none"
      aria-hidden="true"
      className="h-7 w-7 shrink-0"
    >
      <defs>
        <linearGradient id="sidebar-brand-zinc" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#18181B" />
          <stop offset="100%" stopColor="#09090B" />
        </linearGradient>
        <linearGradient id="sidebar-brand-cobalt" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="#3B82F6" />
          <stop offset="100%" stopColor="#2563EB" />
        </linearGradient>
      </defs>
      <rect
        x="76"
        y="76"
        width="872"
        height="872"
        rx="204"
        fill="url(#sidebar-brand-zinc)"
      />
      <rect
        x="90"
        y="90"
        width="844"
        height="844"
        rx="190"
        fill="none"
        stroke="#FFFFFF"
        strokeOpacity="0.12"
        strokeWidth="28"
      />
      <path
        fill="#FAFAFA"
        d="M250 372 457 536a67 67 0 1 0 110 0l207-164q10 14 10 32v246a50 50 0 0 1-50 50H290a50 50 0 0 1-50-50V404q0-18 10-32Z"
      />
      <path
        fill="url(#sidebar-brand-cobalt)"
        d="M310 324h404q20 0 25 14 4 10-9 20L530 513q-18 14-36 0L294 358q-13-10-9-20 5-14 25-14Z"
      />
      <circle cx="512" cy="574" r="31" fill="#60A5FA" />
    </svg>
  )
}

export function SidebarRail({
  activeView,
  onSelectView,
  collapsed,
  onToggleCollapse,
  onOpenCompose,
  scheduledCount,
  totalCount,
  engineStatus,
  ntpStatus,
  wakeLockEnabled,
  nowMs,
}: SidebarRailProps) {
  const navItems: Array<{
    id: NavView
    label: string
    shortcut: string
    icon: React.ComponentType<{ className?: string }>
    count?: number
    alertDot?: boolean
  }> = [
    {
      id: 'queue',
      label: '待发队列',
      shortcut: 'Ctrl+1',
      icon: Clock3,
      count: scheduledCount,
    },
    {
      id: 'records',
      label: '全部记录',
      shortcut: 'Ctrl+2',
      icon: Archive,
      count: totalCount,
    },
    {
      id: 'diagnostics',
      label: '连接诊断',
      shortcut: 'Ctrl+3',
      icon: Activity,
      alertDot: !engineStatus.ready || ntpStatus.status !== 'ok',
    },
  ]

  const offsetLabel = React.useMemo(() => getShortOffsetLabel(), [])
  const engineReady = engineStatus.ready
  const wakeActive = engineStatus.wakeLockActive
  const pendingSummary = `待发 ${engineStatus.scheduledCount} 条${
    engineStatus.sendingCount > 0 ? ` · 发送中 ${engineStatus.sendingCount} 条` : ''
  }`

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border bg-background transition-[width] duration-200 select-none',
        collapsed ? 'w-[56px]' : 'w-[216px]'
      )}
    >
      {/* Brand header */}
      <div
        className={cn(
          'flex h-12 shrink-0 items-center border-b border-border/70',
          collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
        )}
      >
        <div className="flex items-center gap-2 min-w-0">
          <SidebarBrandMark />
          {!collapsed && (
            <div className="flex items-baseline gap-1.5 truncate">
              <span className="text-[14px] font-semibold tracking-tight text-foreground">
                DMail
              </span>
              <span className="rounded border border-border px-1 py-px tabular-mono text-[9px] font-medium text-muted-foreground">
                WIN
              </span>
            </div>
          )}
        </div>
        {!collapsed && (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="收起导航栏"
                className="rounded-md p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <PanelLeftClose className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">收起导航栏</TooltipContent>
          </Tooltip>
        )}
      </div>

      {/* Primary Compose CTA */}
      <div className={cn('px-2.5 pt-3 pb-2', collapsed && 'px-2')}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="default"
                size="icon"
                className="w-full h-8"
                onClick={onOpenCompose}
                aria-label="新建邮件"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">新建邮件 (Ctrl+N)</TooltipContent>
          </Tooltip>
        ) : (
          <Button
            variant="default"
            className="w-full justify-between px-3 h-8"
            onClick={onOpenCompose}
          >
            <span className="inline-flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              新建邮件
            </span>
            <kbd className="rounded bg-primary-foreground/15 px-1.5 py-0.5 tabular-mono text-[10px] font-normal text-primary-foreground/85">
              Ctrl+N
            </kbd>
          </Button>
        )}
      </div>

      {/* Main Nav */}
      {!collapsed && (
        <div className="px-3.5 pt-2 pb-1 text-[10px] font-medium uppercase tracking-wider text-muted-foreground/80">
          工作台
        </div>
      )}
      <nav className={cn('space-y-0.5 px-2', collapsed && 'pt-1')}>
        {navItems.map((item) => {
          const Icon = item.icon
          const active = activeView === item.id
          const btn = (
            <button
              key={item.id}
              type="button"
              onClick={() => onSelectView(item.id)}
              className={cn(
                'relative flex h-8 w-full items-center rounded-md text-[13px] transition-colors',
                collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                active
                  ? 'bg-secondary font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
              )}
            >
              {active && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-cobalt" />
              )}
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  active ? 'text-foreground' : 'text-muted-foreground'
                )}
              />
              {!collapsed && (
                <>
                  <span className="truncate">{item.label}</span>
                  {item.alertDot && (
                    <span className="ml-auto h-1.5 w-1.5 rounded-full bg-amber-500" />
                  )}
                  {typeof item.count === 'number' && (
                    <span
                      className={cn(
                        'ml-auto tabular-mono text-[11px]',
                        item.id === 'queue' && item.count > 0
                          ? 'rounded bg-blue-500/12 px-1.5 py-px font-medium text-cobalt'
                          : 'text-muted-foreground'
                      )}
                    >
                      {item.count}
                    </span>
                  )}
                </>
              )}
              {collapsed && item.alertDot && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-amber-500" />
              )}
            </button>
          )

          if (collapsed) {
            return (
              <Tooltip key={item.id}>
                <TooltipTrigger asChild>{btn}</TooltipTrigger>
                <TooltipContent side="right">
                  {item.label}
                  {typeof item.count === 'number' ? ` (${item.count})` : ''} · {item.shortcut}
                </TooltipContent>
              </Tooltip>
            )
          }
          return btn
        })}
      </nav>

      {/* Bottom Settings + Collapse */}
      <div className="mt-auto space-y-1 px-2 pb-2">
        {collapsed ? (
          <>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={() => onSelectView('settings')}
                  className={cn(
                    'relative flex h-8 w-full items-center justify-center rounded-md transition-colors',
                    activeView === 'settings'
                      ? 'bg-secondary text-foreground'
                      : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
                  )}
                >
                  {activeView === 'settings' && (
                    <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-cobalt" />
                  )}
                  <Settings2 className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">发件人与设置 · Ctrl+4</TooltipContent>
            </Tooltip>
            <Tooltip>
              <TooltipTrigger asChild>
                <button
                  type="button"
                  onClick={onToggleCollapse}
                  aria-label="展开导航栏"
                  className="flex h-8 w-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent/70 hover:text-foreground"
                >
                  <PanelLeftOpen className="h-4 w-4" />
                </button>
              </TooltipTrigger>
              <TooltipContent side="right">展开导航栏</TooltipContent>
            </Tooltip>
          </>
        ) : (
          <button
            type="button"
            onClick={() => onSelectView('settings')}
            className={cn(
              'relative flex h-8 w-full items-center gap-2.5 rounded-md px-2.5 text-[13px] transition-colors',
              activeView === 'settings'
                ? 'bg-secondary font-medium text-foreground'
                : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
            )}
          >
            {activeView === 'settings' && (
              <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-cobalt" />
            )}
            <Settings2 className="h-4 w-4 shrink-0" />
            <span className="truncate">发件人与设置</span>
          </button>
        )}
      </div>

      {/* Engine Heartbeat Footer (Direct MX Engine Status) */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            onClick={() => onSelectView('diagnostics')}
            className={cn(
              'border-t border-border text-left transition-colors hover:bg-accent/60',
              collapsed
                ? 'flex flex-col items-center gap-1.5 py-3 px-1'
                : 'px-3.5 py-2.5'
            )}
          >
            {collapsed ? (
              <>
                <span
                  className={cn(
                    'h-2 w-2 rounded-full',
                    engineReady ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'
                  )}
                />
                <span className="tabular-mono text-[10px] text-muted-foreground">
                  {formatClockHMS(nowMs).slice(0, 5)}
                </span>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span
                    className={cn(
                      'h-1.5 w-1.5 shrink-0 rounded-full',
                      engineReady ? 'bg-emerald-500' : 'bg-red-500 animate-pulse'
                    )}
                  />
                  <span
                    className={cn(
                      'truncate font-medium',
                      engineReady
                        ? 'text-foreground'
                        : 'text-red-600 dark:text-red-400'
                    )}
                  >
                    {engineReady ? '本地发信引擎就绪' : '本地发信引擎异常'}
                  </span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                    {wakeActive ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-cobalt" />
                    ) : wakeLockEnabled ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground/75" />
                    ) : (
                      <ShieldOff className="h-3.5 w-3.5 text-muted-foreground/50" />
                    )}
                  </span>
                </div>
                {!engineReady && engineStatus.errorReason ? (
                  <div className="mt-0.5 truncate text-[10px] text-red-600/90 dark:text-red-400/90">
                    {engineStatus.errorReason}
                  </div>
                ) : (
                  <div className="mt-1 flex items-center justify-between tabular-mono text-[11px] text-muted-foreground">
                    <span>{formatClockHMS(nowMs)}</span>
                    <span className="text-[10px]">{offsetLabel}</span>
                  </div>
                )}
              </>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs space-y-1">
          <div className="font-medium">
            {engineReady ? '本地发信调度引擎就绪' : '本地发信调度引擎异常'}
          </div>
          {!engineReady && engineStatus.errorReason && (
            <div className="text-[11px] text-red-500 dark:text-red-400">
              {engineStatus.errorReason}
            </div>
          )}
          <div className="text-[11px] opacity-85">
            {pendingSummary} ·{' '}
            {wakeActive
              ? '防休眠锁已激活'
              : wakeLockEnabled
                ? '防休眠已开启（待命）'
                : '防休眠已关闭'}
          </div>
        </TooltipContent>
      </Tooltip>
    </aside>
  )
}
