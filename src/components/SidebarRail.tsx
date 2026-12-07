import * as React from 'react'
import {
  AlertCircle,
  AtSign,
  Users,
  CheckCircle2,
  Clock3,
  EyeOff,
  FilePenLine,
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
import { usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { EngineStatus, NavView } from '@/types/dmail'

interface SidebarRailProps {
  activeView: NavView
  onSelectView: (view: NavView) => void
  collapsed: boolean
  onToggleCollapse: () => void
  onOpenCompose: () => void
  scheduledCount: number
  draftsCount: number
  sentCount: number
  issuesCount: number
  sendersCount: number
  recipientsCount: number
  abnormalCount: number
  engineStatus: EngineStatus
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
  draftsCount,
  sentCount,
  issuesCount,
  sendersCount,
  recipientsCount,
  abnormalCount,
  engineStatus,
  wakeLockEnabled,
}: SidebarRailProps) {
  const localNowMs = useNow(1000, true)
  const { privacyMode } = usePrivacy()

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
      id: 'drafts',
      label: '草稿箱',
      shortcut: 'Ctrl+2',
      icon: FilePenLine,
      count: draftsCount,
      badgeTone: 'cobalt',
    },
    {
      id: 'sent',
      label: '已发送',
      shortcut: 'Ctrl+3',
      icon: CheckCircle2,
      count: sentCount,
      badgeTone: 'neutral',
    },
    {
      id: 'issues',
      label: '异常与取消',
      shortcut: 'Ctrl+4',
      icon: AlertCircle,
      count: issuesCount,
      badgeTone: abnormalCount > 0 ? 'danger' : 'neutral',
      collapsedDot: abnormalCount > 0,
    },
    { id: 'senders', label: '发件账号', shortcut: 'Ctrl+5', icon: AtSign, count: sendersCount, badgeTone: 'neutral' },
    { id: 'recipients', label: '常用收件人', shortcut: 'Ctrl+6', icon: Users, count: recipientsCount, badgeTone: 'neutral' },
  ]

  const offsetLabel = React.useMemo(() => getShortOffsetLabel(), [])
  const engineReady = engineStatus.ready
  const wakeActive = engineStatus.wakeLockActive
  const pendingSummary = `待发 ${engineStatus.scheduledCount} 条 · 发送中 ${engineStatus.sendingCount} 条`
  const statusDotClass = engineReady ? 'bg-success' : 'bg-danger animate-pulse'
  const WakeIcon = wakeLockEnabled || wakeActive ? ShieldCheck : ShieldOff
  const wakeIcon = (
    <WakeIcon
      aria-hidden="true"
      className={cn(
        'h-3.5 w-3.5',
        wakeActive ? 'text-cobalt' : wakeLockEnabled ? 'text-muted-foreground/75' : 'text-muted-foreground/50'
      )}
    />
  )

  return (
    <aside
      className={cn(
        'flex h-full shrink-0 flex-col bg-background transition-[width] duration-200 select-none',
        collapsed ? 'w-[58px]' : 'w-[216px]'
      )}
    >
      {/* Brand header — drag-enabled, borderless */}
      <div
        data-tauri-drag-region
        className={cn(
          'flex h-14 shrink-0 items-center pt-1',
          collapsed ? 'justify-center px-2' : 'justify-between px-4'
        )}
      >
        <div
          data-tauri-drag-region
          className="flex min-w-0 items-center gap-2.5"
        >
          <SidebarBrandMark />
          {!collapsed && (
            <span
              data-tauri-drag-region
              className="truncate text-[14px] font-semibold tracking-tight text-foreground"
            >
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
                className="rounded-[7px] p-1.5 text-zinc-400 transition-colors hover:bg-black/[0.05] hover:text-foreground dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-foreground"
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
        <div className="px-2 pb-1">
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={onToggleCollapse}
                aria-label="展开导航栏"
                className="flex h-8 w-full items-center justify-center rounded-[8px] text-zinc-400 transition-colors hover:bg-black/[0.05] hover:text-foreground dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-foreground"
              >
                <PanelLeftOpen className="h-4 w-4" />
              </button>
            </TooltipTrigger>
            <TooltipContent side="right">展开导航栏</TooltipContent>
          </Tooltip>
        </div>
      )}

      {/* Primary Compose CTA — crisp brand cobalt focal point */}
      <div className={cn('px-3 pt-1 pb-3', collapsed && 'px-2 pt-1 pb-2')}>
        {collapsed ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <Button
                variant="cobalt"
                size="icon"
                className="h-9 w-full rounded-[8px] shadow-[0_1px_2px_rgba(37,99,235,0.22)]"
                onClick={onOpenCompose}
                aria-label="新建邮件"
              >
                <Plus className="h-4 w-4" />
              </Button>
            </TooltipTrigger>
            <TooltipContent side="right">
              新建邮件 <span className="ml-1 text-zinc-400">Ctrl+N</span>
            </TooltipContent>
          </Tooltip>
        ) : (
          <Button
            variant="cobalt"
            className="h-9 w-full justify-between rounded-[8px] px-3 text-[13px] font-medium shadow-[0_1px_2px_rgba(37,99,235,0.22)]"
            onClick={onOpenCompose}
          >
            <span className="inline-flex items-center gap-2">
              <Plus className="h-3.5 w-3.5" />
              新建邮件
            </span>
            <span className="text-[11px] font-normal text-white/75">
              Ctrl+N
            </span>
          </Button>
        )}
      </div>

      <nav aria-label="主导航" className={cn('space-y-0.5 px-2.5', collapsed && 'px-2 pt-0.5')}>
        {navItems.map((item) => {
          const Icon = item.icon
          const active = activeView === item.id
          const showCount = item.id !== 'drafts' || item.count > 0
          const btn = (
            <button
              key={item.id}
              type="button"
              aria-label={collapsed ? item.label : undefined}
              aria-current={active ? 'page' : undefined}
              onClick={() => onSelectView(item.id)}
              className={cn(
                'relative flex h-[34px] w-full items-center rounded-[8px] text-[13px] transition-colors',
                collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                active
                  ? 'bg-[#EFF6FF] font-medium text-[#18181B] dark:bg-blue-500/[0.14] dark:text-[#FAFAFA]'
                  : 'text-zinc-600 hover:bg-black/[0.04] hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-[#FAFAFA]'
              )}
            >
              <Icon
                className={cn(
                  'h-4 w-4 shrink-0',
                  active
                    ? 'text-cobalt'
                    : 'text-zinc-500 dark:text-zinc-400'
                )}
              />
              {!collapsed && (
                <>
                  <span className="truncate">{item.label}</span>
                  {showCount && <span
                    className={cn(
                      'ml-auto shrink-0 tabular-nums',
                      item.badgeTone === 'cobalt'
                        ? 'rounded-full bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-cobalt dark:bg-blue-500/15 dark:text-blue-300'
                        : item.badgeTone === 'danger'
                          ? 'rounded-full bg-red-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-red-600 dark:bg-red-500/15 dark:text-red-300'
                          : 'text-[12px] text-zinc-400 dark:text-zinc-500'
                    )}
                  >
                    {item.count}
                  </span>}
                </>
              )}
              {collapsed && item.collapsedDot && (
                <span className="absolute right-1.5 top-1.5 h-1.5 w-1.5 rounded-full bg-danger" />
              )}
            </button>
          )

          return (
            <React.Fragment key={item.id}>
              {item.id === 'senders' && <div role="separator" className="!my-2 border-t border-black/[0.06] dark:border-white/[0.07]" />}
            <Tooltip delayDuration={collapsed ? 200 : 500}>
              <TooltipTrigger asChild>{btn}</TooltipTrigger>
              <TooltipContent side="right" className="flex items-center gap-1.5">
                <span>
                  {item.label}
                  {collapsed && showCount ? ` (${item.count})` : ''}
                </span>
                <span className="text-zinc-400">{item.shortcut}</span>
              </TooltipContent>
            </Tooltip>
            </React.Fragment>
          )
        })}
      </nav>

      {/* Bottom Settings */}
      <div className={cn('mt-auto px-2.5 pb-1.5', collapsed && 'px-2')}>
        <Tooltip delayDuration={collapsed ? 200 : 500}>
          <TooltipTrigger asChild>
            <button
              type="button"
              aria-label="设置"
              aria-current={activeView === 'settings' ? 'page' : undefined}
              onClick={() => onSelectView('settings')}
              className={cn(
                'relative flex h-[34px] w-full items-center rounded-[8px] text-[13px] transition-colors',
                collapsed ? 'justify-center px-0' : 'gap-2.5 px-2.5',
                activeView === 'settings'
                  ? 'bg-[#EFF6FF] font-medium text-[#18181B] dark:bg-blue-500/[0.14] dark:text-[#FAFAFA]'
                  : 'text-zinc-600 hover:bg-black/[0.04] hover:text-[#18181B] dark:text-zinc-400 dark:hover:bg-white/[0.05] dark:hover:text-[#FAFAFA]'
              )}
            >
              <Settings2
                className={cn(
                  'h-4 w-4 shrink-0',
                  activeView === 'settings'
                    ? 'text-cobalt'
                    : 'text-zinc-500 dark:text-zinc-400'
                )}
              />
              {!collapsed && <span className="truncate">设置</span>}
            </button>
          </TooltipTrigger>
          <TooltipContent side="right" className="flex items-center gap-1.5">
            <span>设置</span>
            <span className="text-zinc-400">Ctrl+7</span>
          </TooltipContent>
        </Tooltip>
      </div>

      {/* Minimal single-line Engine Heartbeat Footer (borderless) */}
      <Tooltip>
        <TooltipTrigger asChild>
          <div
            role="group"
            aria-label="本地发信引擎状态"
            tabIndex={0}
            className={cn(
              'focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring',
              collapsed
                ? 'flex flex-col items-center gap-1.5 px-1 pb-3 pt-2'
                : 'px-4 pb-3.5 pt-2'
            )}
          >
            {collapsed ? (
              <>
                <span aria-hidden="true" className={cn('h-1.5 w-1.5 rounded-full', statusDotClass)} />
                <span className="tabular-nums text-[10px] leading-none text-zinc-400 dark:text-zinc-500">
                  {formatClockHMS(localNowMs).slice(0, 5)}
                </span>
                {privacyMode && (
                  <EyeOff aria-hidden="true" className="h-3 w-3 text-cobalt" />
                )}
              </>
            ) : (
              <div className="flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                <span className={cn('h-1.5 w-1.5 shrink-0 rounded-full', statusDotClass)} />
                <span
                  className={cn(
                    'truncate',
                    !engineReady && 'font-medium text-danger-foreground'
                  )}
                >
                  {engineReady ? '引擎就绪' : '引擎异常'}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-1.5 tabular-nums">
                  <span>{formatClockHMS(localNowMs).slice(0, 5)}</span>
                  {privacyMode && (
                    <EyeOff aria-hidden="true" className="h-3 w-3 text-cobalt" />
                  )}
                  {wakeIcon}
                </span>
              </div>
            )}
          </div>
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
          <div className="text-[11px] text-muted-foreground">
            {pendingSummary} ·{' '}
            {wakeActive
              ? '防休眠锁已激活'
              : wakeLockEnabled
                ? '防休眠已开启（待命）'
                : '防休眠已关闭'}
          </div>
          <div className="tabular-nums text-[11px] text-muted-foreground">
            {formatClockHMS(localNowMs)} ({offsetLabel})
          </div>
          {privacyMode && (
            <div className="text-[11px] font-medium text-cobalt">
              脱敏模式已开启（Ctrl+Shift+H 退出）
            </div>
          )}
        </TooltipContent>
      </Tooltip>
    </aside>
  )
}
