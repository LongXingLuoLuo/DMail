import * as React from 'react'
import {
  AlertCircle,
  CheckCircle2,
  ChevronRight,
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
import { useNow } from '@/hooks/useNow'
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
  sentCount: number
  issuesCount: number
  abnormalCount: number
  engineStatus: EngineStatus
  ntpStatus: NtpStatus
  wakeLockEnabled: boolean
  nowMs?: number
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
  sentCount,
  issuesCount,
  abnormalCount,
  engineStatus,
  ntpStatus,
  wakeLockEnabled,
}: SidebarRailProps) {
  const localNowMs = useNow(1000, true)

  const navItems: Array<{
    id: NavView
    label: string
    shortcut: string
    icon: React.ComponentType<{ className?: string }>
    count: number
    badgeTone?: 'cobalt' | 'danger' | 'neutral'
    collapsedDot?: boolean
  }> = [
    {
      id: 'queue',
      label: '待发队列',
      shortcut: 'Ctrl+1',
      icon: Clock3,
      count: scheduledCount,
      badgeTone: scheduledCount > 0 ? 'cobalt' : 'neutral',
    },
    {
      id: 'sent',
      label: '已发送',
      shortcut: 'Ctrl+2',
      icon: CheckCircle2,
      count: sentCount,
      badgeTone: 'neutral',
    },
    {
      id: 'issues',
      label: '异常与取消',
      shortcut: 'Ctrl+3',
      icon: AlertCircle,
      count: issuesCount,
      badgeTone: abnormalCount > 0 ? 'danger' : 'neutral',
      collapsedDot: abnormalCount > 0,
    },
  ]

  const offsetLabel = React.useMemo(() => getShortOffsetLabel(), [])
  const engineReady = engineStatus.ready
  const ntpWarning = ntpStatus.status !== 'ok'
  const diagnosticsActive = activeView === 'diagnostics'
  const wakeActive = engineStatus.wakeLockActive
  const pendingSummary = `待发 ${engineStatus.scheduledCount} 条${
    engineStatus.sendingCount > 0 ? ` · 发送中 ${engineStatus.sendingCount} 条` : ''
  }`

  const statusDotClass = !engineReady
    ? 'bg-danger animate-pulse'
    : ntpWarning
      ? 'bg-warning'
      : 'bg-success'

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col border-r border-border bg-background transition-[width] duration-200 select-none',
        collapsed ? 'w-[56px]' : 'w-[216px]'
      )}
    >
      {/* Brand header — height aligns with MailWorkbench header (h-12) */}
      <div
        className={cn(
          'flex h-12 shrink-0 items-center border-b border-border',
          collapsed ? 'justify-center px-2' : 'justify-between px-3.5'
        )}
      >
        <div className="flex min-w-0 items-center gap-2">
          <SidebarBrandMark />
          {!collapsed && (
            <span className="truncate text-[14px] font-semibold tracking-tight text-foreground">
              DMail
            </span>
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

      {/* Collapsed expand trigger — anchored in top region directly beneath brand mark */}
      {collapsed && (
        <div className="px-2 pt-2.5">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="展开导航栏"
                className="flex h-8 w-full items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">展开导航栏</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Primary Compose CTA */}
      <div className={cn('px-2.5 pt-3 pb-2', collapsed && 'px-2 pt-1.5')}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="default"
                size="icon"
                className="h-8 w-full"
                onClick={onOpenCompose}
                aria-label="新建邮件"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              新建邮件 <span className="ml-1 tabular-mono text-muted-foreground">Ctrl+N</span>
            </TooltipContent>
          </Tooltip>
        ) : (
          <Button
            variant="default"
            className="h-8 w-full justify-between px-3"
            onClick={onOpenCompose}
          >
            <span className="inline-flex items-center gap-1.5">
              <Plus className="h-3.5 w-3.5" />
              新建邮件
            </span>
            <kbd className="rounded bg-primary-foreground/15 px-1.5 py-0.5 tabular-mono text-[11px] font-normal leading-none text-primary-foreground/85">
              Ctrl+N
            </kbd>
          </Button>
        )}
      </div>

      {/* Main Nav — 3 mutually exclusive buckets */}
      {!collapsed && (
        <div className="px-3.5 pt-2 pb-1 text-[11px] font-medium tracking-wide text-muted-foreground/80">
          工作台
        </div>
      )}
      <nav aria-label="主导航" className={cn('space-y-0.5 px-2', collapsed && 'pt-1')}>
        {navItems.map((item) => {
          const Icon = item.icon
          const active = activeView === item.id
          const btn = (
            <button
              key={item.id}
              type="button"
              aria-current={active ? 'page' : undefined}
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
                  <span
                    className={cn(
                      'ml-auto shrink-0 tabular-mono text-[11px]',
                      item.badgeTone === 'cobalt'
                        ? 'rounded-full border border-cobalt/20 bg-info-subtle px-1.5 py-0.5 font-medium leading-none text-cobalt'
                        : item.badgeTone === 'danger'
                          ? 'rounded-full border border-danger/25 bg-danger-subtle px-1.5 py-0.5 font-medium leading-none text-danger-foreground'
                          : 'text-muted-foreground'
                    )}
                  >
                    {item.count}
                  </span>
                </>
              )}
              {collapsed && item.collapsedDot && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-danger" />
              )}
            </button>
          )

          return (
            <Tooltip key={item.id} delayDuration={collapsed ? 200 : 500}>
              <TooltipTrigger asChild>{btn}</TooltipTrigger>
              <TooltipContent side="right" className="flex items-center gap-1.5">
                <span>
                  {item.label}
                  {collapsed ? ` (${item.count})` : ''}
                </span>
                <span className="tabular-mono text-muted-foreground">{item.shortcut}</span>
              </TooltipContent>
            </Tooltip>
          )
        })}
      </nav>

      {/* Bottom Settings */}
      <div className="mt-auto px-2 pb-2">
        <Tooltip delayDuration={collapsed ? 200 : 500}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-current={activeView === 'settings' ? 'page' : undefined}
              onClick={() => onSelectView('settings')}
              className={cn(
                'relative flex h-8 w-full items-center rounded-md text-[13px] transition-colors',
                collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                activeView === 'settings'
                  ? 'bg-secondary font-medium text-foreground'
                  : 'text-muted-foreground hover:bg-accent/70 hover:text-foreground'
              )}
            >
              {activeView === 'settings' && (
                <span className="absolute left-0 top-1.5 bottom-1.5 w-[2px] rounded-r bg-cobalt" />
              )}
              <Settings2
                className={cn(
                  'h-4 w-4 shrink-0',
                  activeView === 'settings' ? 'text-foreground' : 'text-muted-foreground'
                )}
              />
              {!collapsed && <span className="truncate">发件人与设置</span>}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="flex items-center gap-1.5">
            <span>发件人与设置</span>
            <span className="tabular-mono text-muted-foreground">Ctrl+4</span>
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Engine Heartbeat Footer — Unique System Status & Diagnostics Entry */}
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-current={diagnosticsActive ? 'page' : undefined}
            onClick={() => onSelectView('diagnostics')}
            aria-label="查看运行环境体检与直投诊断"
            className={cn(
              'group relative border-t border-border text-left transition-colors focus-visible:outline-none focus-visible:bg-accent/70',
              diagnosticsActive ? 'bg-secondary/80' : 'hover:bg-accent/70',
              collapsed
                ? 'flex flex-col items-center gap-1.5 px-1 py-3'
                : 'px-3.5 py-2.5'
            )}
          >
            {diagnosticsActive && (
              <span className="absolute left-0 top-2 bottom-2 w-[2px] rounded-r bg-cobalt" />
            )}

            {collapsed ? (
              <>
                <span className={cn('h-2 w-2 rounded-full', statusDotClass)} />
                <span className="tabular-mono text-[11px] leading-none text-muted-foreground">
                  {formatClockHMS(localNowMs).slice(0, 5)}
                </span>
              </>
            ) : (
              <>
                <div className="flex items-center gap-1.5 text-[11px]">
                  <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', statusDotClass)} />
                  <span
                    className={cn(
                      'truncate font-medium',
                      !engineReady
                        ? 'text-danger-foreground'
                        : ntpWarning
                          ? 'text-warning-foreground'
                          : 'text-foreground'
                    )}
                  >
                    {!engineReady
                      ? '本地发信引擎异常'
                      : ntpWarning
                        ? '引擎就绪 · 时钟异常'
                        : '本地发信引擎就绪'}
                  </span>
                  <span className="ml-auto inline-flex shrink-0 items-center gap-1">
                    {wakeActive ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-cobalt" />
                    ) : wakeLockEnabled ? (
                      <ShieldCheck className="h-3.5 w-3.5 text-muted-foreground/75" />
                    ) : (
                      <ShieldOff className="h-3.5 w-3.5 text-muted-foreground/50" />
                    )}
                    <ChevronRight
                      className={cn(
                        'h-3.5 w-3.5 transition-transform duration-150',
                        diagnosticsActive
                          ? 'text-foreground'
                          : 'text-muted-foreground/55 group-hover:translate-x-0.5 group-hover:text-foreground'
                      )}
                    />
                  </span>
                </div>

                {!engineReady && engineStatus.errorReason && (
                  <div className="mt-1 truncate text-[11px] text-danger-foreground">
                    {engineStatus.errorReason}
                  </div>
                )}

                <div className="mt-1 flex items-center justify-between tabular-mono text-[11px] text-muted-foreground">
                  <span>{formatClockHMS(localNowMs)}</span>
                  <span className="text-muted-foreground/80">{offsetLabel}</span>
                </div>
              </>
            )}
          </button>
        </TooltipTrigger>
        <TooltipContent side="right" className="max-w-xs space-y-1">
          <div className="font-medium">
            {engineReady ? '本地发信调度引擎就绪' : '本地发信调度引擎异常'}
          </div>
          {!engineReady && engineStatus.errorReason && (
            <div className="text-[11px] text-danger-foreground">
              {engineStatus.errorReason}
            </div>
          )}
          {ntpWarning && (
            <div className="text-[11px] text-warning-foreground">
              {ntpStatus.status === 'error'
                ? `NTP 校对失败：${ntpStatus.errorReason || '无法连接校时服务器'}`
                : '检测到系统时钟存在偏移，建议排查'}
            </div>
          )}
          <div className="text-[11px] text-muted-foreground">
            {pendingSummary} ·{' '}
            {wakeActive
              ? '防休眠锁已激活'
              : wakeLockEnabled
                ? '防休眠已开启（待命）'
                : '防休眠已关闭'}
          </div>
          <div className="pt-0.5 text-[11px] font-medium text-cobalt">
            点击查看运行环境体检与直投诊断
          </div>
        </TooltipContent>
      </Tooltip>
    </aside>
  )
}
