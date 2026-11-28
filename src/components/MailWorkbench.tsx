import * as React from 'react'
import {
  AlertTriangle,
  ArrowRight,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  FolderOpen,
  Inbox,
  Info,
  Loader2,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Terminal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  ResizableHandle,
  ResizablePanel,
  ResizablePanelGroup,
} from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import {
  formatClockHMS,
  formatCountdown,
  formatDatePart,
  formatDateTimeMs,
  formatDateTimeSec,
  formatDirectOverride,
  formatImapFolderLabel,
  formatSignedMs,
  formatSignedSec,
  formatSmtpSecurityLabel,
  formatSmtpStageLabel,
  getDefaultSmtpPort,
  getSmtpAckResponse,
  getTaskArrivalDriftSec,
  getTaskBaseTimestamp,
  getTaskSmtpDurationMs,
  getTaskTriggerDriftMs,
  normalizeEmail,
  STATUS_META,
  summarizeSmtpTiming,
} from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type {
  MailTask,
  RecipientRecord,
  SenderDeliveryMode,
  WorkbenchFilter,
} from '@/types/dmail'

interface MailWorkbenchProps {
  mode: 'queue' | 'sent' | 'issues'
  tasks: MailTask[]
  allTasks: MailTask[]
  recipients: RecipientRecord[]
  selectedTaskId: string | null
  onSelectTask: (id: string) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  filter: WorkbenchFilter
  onFilterChange: (next: WorkbenchFilter) => void
  nowMs?: number
  onEditTask: (task: MailTask) => void
  onRequestCancelTask: (task: MailTask) => void
  onRequestDeleteTask: (task: MailTask) => void
  onCopyTask: (task: MailTask) => void
  onRequeryImap: (task: MailTask) => void
  requeryingTaskIds: Record<string, boolean>
  onGoEnableImap: (task: MailTask) => void
  onOpenCompose: () => void
}

const MODE_META: Record<
  MailWorkbenchProps['mode'],
  {
    title: string
    subtitle: string
    listboxLabel: string
    emptyTitle: string
    emptyDesc: string
  }
> = {
  queue: {
    title: '待发队列',
    subtitle: '毫秒级定时触发 · 本地守护',
    listboxLabel: '待发队列列表',
    emptyTitle: '当前待发队列为空',
    emptyDesc: '按 Ctrl+N 新建定时预约或立即发送邮件',
  },
  sent: {
    title: '已发送',
    subtitle: '已受理的历史邮件与投递存档',
    listboxLabel: '已发送列表',
    emptyTitle: '暂无已发送记录',
    emptyDesc: '尝试清空搜索关键词或重置筛选条件',
  },
  issues: {
    title: '异常与取消',
    subtitle: '投递失败、错过窗口、待确认与已取消记录',
    listboxLabel: '异常与取消列表',
    emptyTitle: '暂无异常或取消记录',
    emptyDesc: '当前投递状态正常，或尝试重置搜索与筛选条件',
  },
}

const ISSUE_STATUS_OPTIONS: Array<{
  value: WorkbenchFilter['issueStatus']
  label: string
}> = [
  { value: 'all', label: '全部' },
  { value: 'failed', label: '发送失败' },
  { value: 'missed', label: '已错过' },
  { value: 'uncertain', label: '待确认' },
  { value: 'cancelled', label: '已取消' },
]

const DELIVERY_MODE_OPTIONS: Array<{
  value: 'all' | SenderDeliveryMode
  label: string
}> = [
  { value: 'all', label: '全部' },
  { value: 'smtpRelay', label: '认证 SMTP' },
  { value: 'directMx', label: '本机直投' },
]

const IMAP_FILTER_OPTIONS: Array<{
  value: WorkbenchFilter['imapFilter']
  label: string
}> = [
  { value: 'all', label: '全部' },
  { value: 'found', label: '已核验' },
  { value: 'unverified', label: '未核验' },
]

function getInitialMonogram(name?: string, email?: string): string {
  const trimmedName = name?.trim()
  if (trimmedName) {
    return Array.from(trimmedName)[0]?.toUpperCase() ?? 'M'
  }
  const trimmedEmail = email?.trim()
  if (trimmedEmail) {
    return Array.from(trimmedEmail)[0]?.toUpperCase() ?? 'M'
  }
  return 'M'
}

export function MailWorkbench({
  mode,
  tasks,
  allTasks,
  recipients,
  selectedTaskId,
  onSelectTask,
  searchQuery,
  onSearchChange,
  filter,
  onFilterChange,
  nowMs,
  onEditTask,
  onRequestCancelTask,
  onRequestDeleteTask,
  onCopyTask,
  onRequeryImap,
  requeryingTaskIds,
  onGoEnableImap,
  onOpenCompose,
}: MailWorkbenchProps) {
  const [telemetryOpen, setTelemetryOpen] = React.useState(false)
  const [smtpLogOpen, setSmtpLogOpen] = React.useState(false)
  const rowRefs = React.useRef<Map<string, HTMLDivElement>>(new Map())

  const modeMeta = MODE_META[mode]

  const matchesMode = React.useCallback(
    (task: MailTask) => {
      if (mode === 'queue') {
        return task.status === 'scheduled' || task.status === 'sending'
      }
      if (mode === 'sent') {
        return task.status === 'accepted'
      }
      return (
        task.status === 'failed' ||
        task.status === 'missed' ||
        task.status === 'uncertain' ||
        task.status === 'cancelled'
      )
    },
    [mode]
  )

  const selectedTask = React.useMemo(() => {
    return (
      tasks.find((t) => t.id === selectedTaskId) ??
      allTasks.find((t) => t.id === selectedTaskId && matchesMode(t)) ??
      tasks[0] ??
      null
    )
  }, [tasks, allTasks, selectedTaskId, matchesMode])

  // 按需局部倒计时：仅当展示列表或当前详情中存在 scheduled 任务时启动，临近 65s 自动切换 250ms 刷新
  const countdownTargets = React.useMemo(
    () => (selectedTask ? [...tasks, selectedTask] : tasks),
    [tasks, selectedTask]
  )
  const hasScheduled = React.useMemo(
    () => countdownTargets.some((t) => t.status === 'scheduled'),
    [countdownTargets]
  )
  const renderNow = Date.now()
  const hasUrgent =
    hasScheduled &&
    countdownTargets.some(
      (t) =>
        t.status === 'scheduled' && getTaskBaseTimestamp(t) - renderNow <= 65_000
    )
  const localNowMs = useNow(hasUrgent ? 250 : 1000, hasScheduled)
  const effectiveNowMs = hasScheduled ? localNowMs : (nowMs ?? localNowMs)

  const recipientMap = React.useMemo(() => {
    const map = new Map<string, RecipientRecord>()
    for (const r of recipients) {
      map.set(normalizeEmail(r.email), r)
    }
    return map
  }, [recipients])

  const issueStatusCounts = React.useMemo(() => {
    const counts: Record<WorkbenchFilter['issueStatus'], number> = {
      all: 0,
      failed: 0,
      missed: 0,
      uncertain: 0,
      cancelled: 0,
    }
    for (const task of allTasks) {
      if (
        task.status === 'failed' ||
        task.status === 'missed' ||
        task.status === 'uncertain' ||
        task.status === 'cancelled'
      ) {
        counts.all += 1
        counts[task.status] += 1
      }
    }
    return counts
  }, [allTasks])

  const activeFilterCount = React.useMemo(() => {
    let count = 0
    if (mode === 'issues' && filter.issueStatus !== 'all') count += 1
    if (filter.deliveryMode !== 'all') count += 1
    if (mode === 'sent' && filter.imapFilter !== 'all') count += 1
    return count
  }, [mode, filter])

  const handleResetFilter = () => {
    onFilterChange({
      ...filter,
      issueStatus: mode === 'issues' ? 'all' : filter.issueStatus,
      deliveryMode: 'all',
      imapFilter: mode === 'sent' ? 'all' : filter.imapFilter,
    })
  }

  const hasSelectedInList = React.useMemo(
    () => Boolean(selectedTask && tasks.some((t) => t.id === selectedTask.id)),
    [tasks, selectedTask]
  )

  // 切换选中记录时默认收起精密时序展开区与 SMTP 投递简录
  React.useEffect(() => {
    setTelemetryOpen(false)
    setSmtpLogOpen(false)
  }, [selectedTask?.id])

  // 键盘或外部切换选中行时自动滚动至可视区域
  React.useEffect(() => {
    if (!selectedTask?.id) return
    const el = rowRefs.current.get(selectedTask.id)
    el?.scrollIntoView({ block: 'nearest' })
  }, [selectedTask?.id])

  const copyText = (value: string, label: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).catch(() => {})
    }
    const preview =
      value.length > 80 ? `${value.slice(0, 80).trimEnd()}…` : value
    toast.success(`已复制${label}`, { description: preview })
  }

  const resolveRecipientImap = (task: MailTask) => {
    const profile = recipientMap.get(normalizeEmail(task.recipientEmail))
    const currentlyEnabled = profile?.imapEnabled ?? false
    return { profile, currentlyEnabled }
  }

  const renderRowMetric = (task: MailTask) => {
    if (task.status === 'scheduled') {
      const diff = getTaskBaseTimestamp(task) - effectiveNowMs
      const urgent = diff > 0 && diff <= 60_000
      return (
        <span
          className={cn(
            'shrink-0 tabular-mono text-[11px] font-medium',
            urgent ? 'text-cobalt' : 'text-foreground/85'
          )}
        >
          {formatCountdown(diff)}
        </span>
      )
    }
    if (task.status === 'sending') {
      return (
        <span className="shrink-0 tabular-mono text-[11px] font-medium text-cobalt">
          投递中…
        </span>
      )
    }
    if (task.status === 'accepted') {
      const triggerDriftMs = getTaskTriggerDriftMs(task)
      const arrivalDriftSec = getTaskArrivalDriftSec(task)
      const drift =
        typeof triggerDriftMs === 'number'
          ? formatSignedMs(triggerDriftMs).replace(' ', '')
          : '立即'
      const arrival =
        task.imapStatus === 'found' && typeof arrivalDriftSec === 'number'
          ? formatSignedSec(arrivalDriftSec).replace(' ', '')
          : task.imapStatus === 'polling'
            ? '轮询中'
            : '未知'
      return (
        <span className="shrink-0 tabular-mono text-[11px] text-muted-foreground">
          {drift} / {arrival}
        </span>
      )
    }
    return (
      <span className="shrink-0 text-[11px] text-muted-foreground">
        {STATUS_META[task.status].label}
      </span>
    )
  }

  const renderInspector = (task: MailTask) => {
    const meta = STATUS_META[task.status]
    const { profile, currentlyEnabled } = resolveRecipientImap(task)
    const isRequerying = Boolean(requeryingTaskIds[task.id])
    const baseTs = getTaskBaseTimestamp(task)
    const triggerDriftMs = getTaskTriggerDriftMs(task)
    const smtpDurationMs = getTaskSmtpDurationMs(task)
    const arrivalDriftSec = getTaskArrivalDriftSec(task)
    const isSmtpRelay = task.deliveryMode === 'smtpRelay'
    const smtpPortResolved = task.smtpPort ?? getDefaultSmtpPort(task.smtpSecurity)
    const smtpRouteText = isSmtpRelay
      ? `认证 SMTP · ${task.smtpHost || '未配置主机'}:${smtpPortResolved}（${formatSmtpSecurityLabel(task.smtpSecurity)}）${
          task.smtpAllowInvalidTls ? '（忽略自签名 TLS）' : ''
        }`
      : null
    const overrideText = !isSmtpRelay
      ? formatDirectOverride(task.directHost, task.directPort)
      : null
    const compactRouteText = isSmtpRelay
      ? `认证 SMTP · ${task.smtpHost || '中继'}:${smtpPortResolved}`
      : overrideText
        ? `直投 ${overrideText}`
        : '本机直投'
    const shortTaskId =
      task.id.length > 12
        ? task.id.slice(0, 8).toUpperCase()
        : task.id.toUpperCase()
    const recipientName = profile?.label || task.recipientLabel

    const hasActualArrival =
      task.imapStatus === 'found' && typeof task.imapReceivedAt === 'number'

    const canRequeryImap =
      task.status === 'accepted' &&
      task.imapStatus !== 'found' &&
      currentlyEnabled

    const canEnableImap =
      task.status === 'accepted' &&
      task.imapStatus !== 'found' &&
      !currentlyEnabled

    const canDeleteTask =
      task.status !== 'scheduled' && task.status !== 'sending'

    const triggerOk =
      typeof triggerDriftMs === 'number' &&
      triggerDriftMs >= 0 &&
      triggerDriftMs <= 100

    const lastTranscript =
      task.smtpTranscript.length > 0
        ? task.smtpTranscript[task.smtpTranscript.length - 1]
        : undefined
    const ackResponse = getSmtpAckResponse(task.smtpTranscript)
    const smtpTiming = summarizeSmtpTiming(task.smtpTranscript)
    const imapFolderLabel = task.imapFolder
      ? formatImapFolderLabel(task.imapFolder)
      : undefined
    const compactFolderLabel = task.imapFolder
      ? task.imapFolder.trim().toLowerCase() === 'inbox'
        ? 'INBOX'
        : imapFolderLabel
      : undefined

    const abnormalDescription = (() => {
      if (task.failureReason) {
        if (task.failureStage) {
          const stageLabel = formatSmtpStageLabel(task.failureStage)
          const stageText =
            stageLabel !== task.failureStage
              ? `${stageLabel} (${task.failureStage})`
              : task.failureStage
          return `${stageText}：${task.failureReason}`
        }
        return task.failureReason
      }
      if (task.status === 'missed') {
        return '预约时刻已超过迟到宽限阈值，DMail 按默认策略不自动补发。'
      }
      if (task.status === 'uncertain') {
        return '在等待目标 SMTP 最终响应时连接中断，无法确认对方是否已收妥；为避免重复发信，系统不会自动重发。'
      }
      if (task.status === 'failed') {
        return '投递过程中发生错误，任务仅尝试一次，不会自动重试。'
      }
      if (task.status === 'cancelled') {
        return '该预约已在触发前主动取消，作为不可变历史记录保留。'
      }
      return null
    })()

    const imapTransitNote = (() => {
      if (
        task.imapStatus !== 'found' ||
        typeof task.imapReceivedAt !== 'number' ||
        typeof task.smtpAcceptedAt !== 'number'
      ) {
        return null
      }
      const transitSec =
        Math.floor(task.imapReceivedAt / 1000) -
        Math.floor(task.smtpAcceptedAt / 1000)
      if (transitSec > 0) {
        return `受理至入箱约 +${transitSec} s`
      }
      if (transitSec === 0) {
        return '与受理同秒入箱'
      }
      return `受理至入箱 ${transitSec} s（受双方时钟差影响）`
    })()

    const imapReasonText = (() => {
      if (task.imapStatus === 'found' && typeof task.imapReceivedAt === 'number') {
        const base = `IMAP INTERNALDATE（严格秒级${profile?.imapHost ? ` · ${profile.imapHost}` : ''}）`
        return imapTransitNote ? `${base} · ${imapTransitNote}` : base
      }
      if (task.status === 'scheduled') {
        return currentlyEnabled
          ? `已启用 IMAP（${profile?.imapHost || '已配置'}），发信后将自动轮询实到时间`
          : `该收件人未启用 IMAP 实到时间追踪，到点将照常${isSmtpRelay ? '经认证 SMTP 发信' : '直投发信'}`
      }
      if (task.status === 'sending') {
        return isSmtpRelay
          ? '正在经认证 SMTP 提交发送，等待服务器最终回复后开始追踪'
          : '正在直投发送，等待 SMTP 最终回复后开始追踪'
      }
      if (task.status === 'accepted') {
        if (task.imapStatus === 'polling') {
          return '自动轮询实到时间中（60s）…'
        }
        if (isRequerying) {
          return '正在连接收件人 IMAP 服务器检索匹配邮件的 INTERNALDATE…'
        }
        if (currentlyEnabled) {
          return (
            task.imapReason && task.imapStatus !== 'not_configured'
              ? task.imapReason
              : '收件人已启用 IMAP 追踪，点击顶栏「重查 IMAP」立即读取该封邮件的实到时间'
          )
        }
        return (
          task.imapReason ||
          '该收件人未启用 IMAP 实到时间追踪，发信已完成但实到时间未知'
        )
      }
      return task.imapReason || '未完成有效投递，无收件邮箱实到时间'
    })()

    const node03State: 'done' | 'failed' | 'uncertain' | 'pending' = task.smtpAcceptedAt
      ? 'done'
      : task.status === 'failed'
        ? 'failed'
        : task.status === 'uncertain'
          ? 'uncertain'
          : 'pending'

    const node03TimingText = (() => {
      if (!task.smtpAcceptedAt) return null
      if (smtpTiming) {
        const total =
          smtpDurationMs ??
          smtpTiming.connectMs + smtpTiming.authMs + smtpTiming.deliverMs
        if (isSmtpRelay || smtpTiming.authMs > 0) {
          return `总耗时 ${total} ms（连接/TLS ${smtpTiming.connectMs} ms · 认证 ${smtpTiming.authMs} ms · 提交 ${smtpTiming.deliverMs} ms）`
        }
        return `总耗时 ${total} ms（连接/握手 ${smtpTiming.connectMs} ms · 提交 ${smtpTiming.deliverMs} ms）`
      }
      return `投递耗时 ${smtpDurationMs ?? 0} ms`
    })()

    const node03SubText = (() => {
      if (task.smtpAcceptedAt) {
        const base = node03TimingText ?? `投递耗时 ${smtpDurationMs ?? 0} ms`
        return ackResponse ? `${base} · ${ackResponse}` : base
      }
      if (task.status === 'failed') {
        const stageText = task.failureStage
          ? `${formatSmtpStageLabel(task.failureStage)}失败`
          : 'SMTP 投递失败'
        return task.failureReason ? `${stageText} · ${task.failureReason}` : stageText
      }
      if (task.status === 'uncertain') {
        return '等待最终回复时连接中断（结果待确认，系统不会自动重发）'
      }
      if (task.status === 'sending') {
        return isSmtpRelay
          ? '正在等待中继 SMTP 服务器最终应答…'
          : '正在等待目标 SMTP 服务器最终应答…'
      }
      return '尚无 SMTP 最终回复记录'
    })()

    const summaryDotClass =
      task.status === 'accepted'
        ? typeof triggerDriftMs === 'number' && !triggerOk
          ? 'bg-warning'
          : 'bg-success'
        : task.status === 'scheduled'
          ? 'bg-cobalt'
          : task.status === 'sending'
            ? 'bg-cobalt animate-pulse'
            : task.status === 'failed'
              ? 'bg-danger'
              : task.status === 'missed' || task.status === 'uncertain'
                ? 'bg-warning'
                : 'bg-muted-foreground/60'

    const renderTelemetrySummary = () => {
      if (task.status === 'accepted') {
        if (hasActualArrival && typeof task.imapReceivedAt === 'number') {
          return (
            <>
              <span className="tabular-mono font-semibold text-cobalt">
                实到 {formatClockHMS(task.imapReceivedAt)}
              </span>
              <span className="tabular-mono text-[11px] font-medium text-foreground/85">
                (
                {typeof arrivalDriftSec === 'number'
                  ? formatSignedSec(arrivalDriftSec)
                  : '已核验'}
                )
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span className="tabular-mono text-muted-foreground">
                {typeof triggerDriftMs === 'number'
                  ? `触发 ${formatSignedMs(triggerDriftMs)}`
                  : '立即触发'}
              </span>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span className="tabular-mono text-muted-foreground">
                SMTP {smtpDurationMs ?? 0} ms
              </span>
            </>
          )
        }

        return (
          <>
            <span className="tabular-mono font-medium text-foreground">
              {typeof triggerDriftMs === 'number'
                ? `触发 ${formatSignedMs(triggerDriftMs)}`
                : '立即触发'}
            </span>
            {typeof triggerDriftMs === 'number' && (
              <span
                className={cn(
                  'text-[11px] font-medium',
                  triggerOk ? 'text-success-foreground' : 'text-warning-foreground'
                )}
              >
                {triggerOk ? '(达标)' : '(超 100ms)'}
              </span>
            )}
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="tabular-mono text-muted-foreground">
              SMTP {smtpDurationMs ?? 0} ms
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            {task.imapStatus === 'polling' ? (
              <span className="inline-flex items-center gap-1 text-cobalt">
                <Loader2 className="h-3 w-3 animate-spin" />
                入箱 轮询中
              </span>
            ) : (
              <span className="text-muted-foreground">入箱 未知</span>
            )}
          </>
        )
      }

      if (task.status === 'scheduled') {
        return (
          <>
            <span className="tabular-mono font-medium text-cobalt">
              待触发 (距 {formatCountdown(baseTs - effectiveNowMs)})
            </span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="text-muted-foreground">
              {currentlyEnabled ? 'IMAP 已就绪' : '仅发信'}
            </span>
          </>
        )
      }

      if (task.status === 'sending') {
        return (
          <>
            <span className="font-medium text-cobalt">投递中…</span>
            <span aria-hidden="true" className="text-border">
              ·
            </span>
            <span className="truncate tabular-mono text-muted-foreground">
              {compactRouteText}
            </span>
          </>
        )
      }

      const issueSummary =
        task.status === 'failed'
          ? task.failureStage
            ? `${formatSmtpStageLabel(task.failureStage)}失败`
            : 'SMTP 投递失败'
          : task.status === 'uncertain'
            ? '等待回复时连接中断（待确认）'
            : task.status === 'missed'
              ? '已错过预约触发窗口'
              : '触发前已主动取消'

      return (
        <>
          <span
            className={cn(
              'font-medium',
              task.status === 'failed'
                ? 'text-danger-foreground'
                : task.status === 'missed' || task.status === 'uncertain'
                  ? 'text-warning-foreground'
                  : 'text-muted-foreground'
            )}
          >
            {issueSummary}
          </span>
          {typeof smtpDurationMs === 'number' && smtpDurationMs > 0 && (
            <>
              <span aria-hidden="true" className="text-border">
                ·
              </span>
              <span className="tabular-mono text-muted-foreground">
                耗时 {smtpDurationMs} ms
              </span>
            </>
          )}
        </>
      )
    }

    return (
      <div className="flex h-full min-w-0 flex-col bg-surface">
        {/* Top Action Bar — strictly single-line h-12 */}
        <div className="flex h-12 shrink-0 items-center justify-between gap-2 border-b border-border px-4">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <Badge
              variant={meta.badgeVariant}
              className="shrink-0 gap-1.5 whitespace-nowrap px-2 py-1"
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
              {meta.label}
            </Badge>
            {task.status === 'scheduled' && (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-mono text-xs font-medium text-cobalt">
                <Clock className="h-3.5 w-3.5 shrink-0" />
                距触发 {formatCountdown(baseTs - effectiveNowMs)}
              </span>
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {task.status === 'scheduled' && (
              <>
                <Button
                  variant="outline"
                  size="sm"
                  onClick={() => onEditTask(task)}
                >
                  <Edit3 className="h-3.5 w-3.5" />
                  编辑
                </Button>
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-danger-foreground hover:bg-danger-subtle hover:text-danger-foreground"
                  onClick={() => onRequestCancelTask(task)}
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  取消预约
                </Button>
              </>
            )}
            {canRequeryImap && (
              <Button
                variant="outline"
                size="sm"
                disabled={isRequerying}
                onClick={() => onRequeryImap(task)}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isRequerying && 'animate-spin')} />
                {isRequerying ? '查询中…' : '重查 IMAP'}
              </Button>
            )}
            <Button
              variant="outline"
              size="sm"
              onClick={() => onCopyTask(task)}
            >
              <Copy className="h-3.5 w-3.5" />
              复制预约
            </Button>
            {canDeleteTask && (
              <Button
                variant="ghost"
                size="sm"
                className="text-danger-foreground hover:bg-danger-subtle hover:text-danger-foreground"
                onClick={() => onRequestDeleteTask(task)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </Button>
            )}
          </div>
        </div>

        {/* Detail Scroll Content — Mail-First Hierarchy (4A) */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="w-full min-w-0 space-y-4 px-4 py-4 sm:px-5 sm:py-5">
            {/* Block 1: Complete Mail Envelope Header */}
            <div className="min-w-0 space-y-3">
              <h2 className="select-text break-words text-[18px] font-semibold leading-snug tracking-tight text-foreground">
                {task.subject}
              </h2>

              {/* Clock Jump Detected Alert */}
              {task.clockJumpDetected && (
                <Alert variant="warning">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertTitle>本次触发检测到系统时钟跳变</AlertTitle>
                  <AlertDescription className="break-words">
                    {task.clockJumpNote ||
                      '调度期间系统墙钟发生非连续跳变，实际触发时刻与触发偏差可能受此影响。'}
                  </AlertDescription>
                </Alert>
              )}

              {/* Abnormal Status Alert */}
              {abnormalDescription &&
                (task.status === 'missed' ||
                  task.status === 'uncertain' ||
                  task.status === 'failed' ||
                  task.status === 'cancelled') && (
                  <Alert
                    variant={
                      task.status === 'missed'
                        ? 'warning'
                        : task.status === 'uncertain'
                          ? 'orange'
                          : task.status === 'failed'
                            ? 'destructive'
                            : 'default'
                    }
                  >
                    {task.status === 'failed' ? (
                      <XCircle className="h-4 w-4" />
                    ) : task.status === 'cancelled' ? (
                      <Info className="h-4 w-4" />
                    ) : (
                      <AlertTriangle className="h-4 w-4" />
                    )}
                    <AlertTitle>
                      {task.status === 'missed'
                        ? '已错过预约窗口（默认不补发）'
                        : task.status === 'uncertain'
                          ? '投递结果待确认（不自动重发）'
                          : task.status === 'failed'
                            ? '投递失败（仅尝试一次）'
                            : '预约已取消'}
                    </AlertTitle>
                    <AlertDescription className="break-words">
                      {abnormalDescription}
                    </AlertDescription>
                  </Alert>
                )}

              {/* Envelope Card */}
              <section className="min-w-0 divide-y divide-border/70 overflow-hidden rounded-md border border-border bg-surface text-xs">
                {/* Sender */}
                <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="w-16 shrink-0 text-muted-foreground">发件人</span>
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-panel text-[11px] font-semibold text-foreground/85"
                    >
                      {getInitialMonogram(task.senderDisplayName, task.senderEmail)}
                    </span>
                    <div className="min-w-0 flex-1 select-text break-all">
                      {task.senderDisplayName && (
                        <span className="mr-1.5 font-medium text-foreground">
                          {task.senderDisplayName}
                        </span>
                      )}
                      <span className="tabular-mono text-muted-foreground">
                        {task.senderEmail}
                      </span>
                    </div>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0"
                        onClick={() => copyText(task.senderEmail, '发件邮箱')}
                        aria-label="复制发件邮箱"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>复制发件邮箱</TooltipContent>
                  </Tooltip>
                </div>

                {/* Recipient */}
                <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-center gap-2.5">
                    <span className="w-16 shrink-0 text-muted-foreground">收件人</span>
                    <span
                      aria-hidden="true"
                      className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-border bg-secondary text-[11px] font-semibold text-foreground"
                    >
                      {getInitialMonogram(recipientName, task.recipientEmail)}
                    </span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 select-text">
                      {recipientName ? (
                        <span className="break-words font-medium text-foreground">
                          {recipientName}
                        </span>
                      ) : null}
                      <span className="break-all tabular-mono text-muted-foreground">
                        {task.recipientEmail}
                      </span>
                      <Badge
                        variant={currentlyEnabled ? 'cobalt' : 'secondary'}
                        className="shrink-0"
                      >
                        {currentlyEnabled ? 'IMAP 已启用' : '仅发信'}
                      </Badge>
                    </div>
                  </div>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="shrink-0"
                        onClick={() => copyText(task.recipientEmail, '收件邮箱')}
                        aria-label="复制收件邮箱"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>复制收件邮箱</TooltipContent>
                  </Tooltip>
                </div>

                {/* Time & Delivery Channel */}
                <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
                  <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
                    <span className="w-16 shrink-0 text-muted-foreground">时刻与通道</span>
                    <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                      <span className="select-text tabular-mono font-medium text-foreground">
                        {formatDateTimeMs(baseTs)}
                      </span>
                      <span aria-hidden="true" className="text-border">
                        ·
                      </span>
                      <span className="shrink-0 text-muted-foreground">
                        {task.mode === 'scheduled' ? '定时预约' : '立即发送'}
                      </span>
                      <span aria-hidden="true" className="text-border">
                        ·
                      </span>
                      <span
                        className="min-w-0 truncate tabular-mono text-muted-foreground"
                        title={
                          smtpRouteText ??
                          (overrideText
                            ? `直投覆盖 ${overrideText}`
                            : '内置直投引擎（Direct MX）')
                        }
                      >
                        {compactRouteText}
                      </span>
                    </div>
                  </div>
                  <span
                    title={`任务 ID: ${task.id}`}
                    className="shrink-0 select-text tabular-mono text-[11px] text-muted-foreground/75"
                  >
                    #{shortTaskId}
                  </span>
                </div>

                {/* Actual Arrival Row — prominent above-the-fold timestamp for accepted mails */}
                {task.status === 'accepted' && (
                  <div
                    className={cn(
                      'flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5',
                      hasActualArrival && 'bg-info-subtle/45'
                    )}
                  >
                    <div className="flex min-w-0 flex-1 items-center gap-2.5">
                      <span
                        className={cn(
                          'w-16 shrink-0',
                          hasActualArrival
                            ? 'font-medium text-cobalt'
                            : 'text-muted-foreground'
                        )}
                      >
                        实际到达
                      </span>
                      <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                        {hasActualArrival && typeof task.imapReceivedAt === 'number' ? (
                          <>
                            <span className="inline-flex select-text items-center rounded-md border border-cobalt/25 bg-info-subtle px-2 py-0.5 tabular-mono text-[14px] font-semibold leading-tight tracking-tight text-cobalt">
                              {formatDateTimeSec(task.imapReceivedAt)}
                            </span>
                            {typeof arrivalDriftSec === 'number' && (
                              <Badge variant="cobalt" className="shrink-0 tabular-mono">
                                偏差 {formatSignedSec(arrivalDriftSec)}
                              </Badge>
                            )}
                            {imapFolderLabel && (
                              <Badge
                                variant="outline"
                                title={task.imapFolder}
                                className="inline-flex shrink-0 items-center gap-1 tabular-mono text-muted-foreground"
                              >
                                <FolderOpen className="h-3 w-3 text-cobalt" />
                                {imapFolderLabel}
                              </Badge>
                            )}
                          </>
                        ) : task.imapStatus === 'polling' ? (
                          <span className="inline-flex items-center gap-1.5 text-xs font-medium text-cobalt">
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            正在轮询收件箱实到时间（60s）…
                          </span>
                        ) : currentlyEnabled ? (
                          <>
                            <span className="font-medium text-muted-foreground">未知</span>
                            <span className="min-w-0 truncate text-[11px] text-muted-foreground">
                              {isRequerying
                                ? '正在连接 IMAP 检索…'
                                : task.imapStatus === 'error'
                                  ? task.imapReason || 'IMAP 查询异常，可点击顶栏重查'
                                  : task.imapReason && task.imapStatus !== 'not_configured'
                                    ? task.imapReason
                                    : '暂未匹配到邮件，可点击顶栏「重查 IMAP」'}
                            </span>
                          </>
                        ) : (
                          <>
                            <span className="text-muted-foreground">
                              未启用 IMAP 追踪
                            </span>
                            <button
                              type="button"
                              onClick={() => onGoEnableImap(task)}
                              className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cobalt hover:underline"
                            >
                              去启用 IMAP
                              <ArrowRight className="h-3 w-3" />
                            </button>
                          </>
                        )}
                      </div>
                    </div>
                    {hasActualArrival && typeof task.imapReceivedAt === 'number' && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="shrink-0"
                            onClick={() =>
                              copyText(
                                formatDateTimeSec(task.imapReceivedAt!),
                                '实际到达时间'
                              )
                            }
                            aria-label="复制实际到达时间"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>复制实际到达时间</TooltipContent>
                      </Tooltip>
                    )}
                  </div>
                )}
              </section>
            </div>

            {/* Block 2: Single-Line Precision Telemetry Summary Bar + Expandable 4-Node Timeline & SMTP Log */}
            <Collapsible open={telemetryOpen} onOpenChange={setTelemetryOpen}>
              <div className="min-w-0 overflow-hidden rounded-md border border-border bg-surface">
                <div className="flex min-w-0 items-center justify-between gap-2 bg-panel/70 px-3.5 py-2.5 transition-colors hover:bg-panel">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left outline-none"
                    >
                      <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                        <span
                          className={cn(
                            'h-1.5 w-1.5 shrink-0 rounded-full',
                            summaryDotClass
                          )}
                        />
                        {renderTelemetrySummary()}
                      </span>
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap text-[11px] font-medium text-muted-foreground">
                        <span>{telemetryOpen ? '收起时序' : '展开时序'}</span>
                        <ChevronRight
                          className={cn(
                            'h-3.5 w-3.5 transition-transform duration-150',
                            telemetryOpen && 'rotate-90'
                          )}
                        />
                      </span>
                    </button>
                  </CollapsibleTrigger>
                </div>

                <CollapsibleContent>
                  <div className="space-y-4 border-t border-border bg-surface p-3.5 sm:p-4">
                    {/* Precision Metrics Dual Card */}
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(176px,1fr))] gap-px overflow-hidden rounded-md border border-border bg-border">
                      <div className="min-w-0 bg-panel px-4 py-3.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          触发精度（开始调用 SMTP）
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                          {typeof triggerDriftMs === 'number' ? (
                            <>
                              <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-foreground">
                                {formatSignedMs(triggerDriftMs)}
                              </span>
                              <Badge variant={triggerOk ? 'success' : 'warning'}>
                                {triggerOk ? '≤100ms 达标' : '超出 100ms'}
                              </Badge>
                            </>
                          ) : task.mode === 'immediate' && task.status === 'accepted' ? (
                            <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-foreground">
                              立即触发
                            </span>
                          ) : task.status === 'scheduled' ? (
                            <>
                              <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-foreground/90">
                                待触发
                              </span>
                              <span className="text-[11px] text-muted-foreground">
                                到点自动执行
                              </span>
                            </>
                          ) : task.status === 'sending' ? (
                            <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-cobalt">
                              投递中
                            </span>
                          ) : (
                            <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-muted-foreground">
                              —
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 bg-panel px-4 py-3.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          实际到达时间（IMAP 秒级）
                        </div>
                        {hasActualArrival && typeof task.imapReceivedAt === 'number' ? (
                          <>
                            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                              <span className="select-text tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-cobalt">
                                {formatClockHMS(task.imapReceivedAt)}
                              </span>
                              {typeof arrivalDriftSec === 'number' && (
                                <span className="tabular-mono text-xs font-medium text-foreground">
                                  偏差 {formatSignedSec(arrivalDriftSec)}
                                </span>
                              )}
                              <Badge variant="cobalt">已核验</Badge>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-mono text-[11px] text-muted-foreground">
                              <span>{formatDatePart(task.imapReceivedAt)}</span>
                              {imapFolderLabel && (
                                <>
                                  <span aria-hidden="true" className="text-border">
                                    ·
                                  </span>
                                  <span>{imapFolderLabel}</span>
                                </>
                              )}
                            </div>
                          </>
                        ) : (
                          <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                            {task.imapStatus === 'polling' ? (
                              <span className="inline-flex items-center gap-1.5 text-[15px] font-semibold leading-tight text-cobalt">
                                <Loader2 className="h-4 w-4 animate-spin" />
                                轮询中（60s）
                              </span>
                            ) : task.status === 'scheduled' ? (
                              <>
                                <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-foreground/90">
                                  待回查
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {currentlyEnabled ? '发信后自动追踪' : '未启用 IMAP'}
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="tabular-mono text-[19px] font-semibold leading-tight tracking-tight text-muted-foreground">
                                  未知
                                </span>
                                <span className="text-[11px] text-muted-foreground">
                                  {task.status === 'accepted'
                                    ? currentlyEnabled
                                      ? isRequerying
                                        ? '查询中'
                                        : task.imapStatus === 'error'
                                          ? '查询异常'
                                          : '未查到'
                                      : '未启用 IMAP'
                                    : '无实到数据'}
                                </span>
                              </>
                            )}
                          </div>
                        )}
                      </div>
                    </div>

                    {/* 4-Node Precision Timeline */}
                    <section className="min-w-0 overflow-hidden rounded-md border border-border bg-surface">
                      <div className="flex items-center justify-between gap-2 border-b border-border bg-panel/60 px-3.5 py-2.5">
                        <h3 className="text-xs font-semibold text-foreground">
                          四节点时序标尺
                        </h3>
                        <span className="max-w-full truncate tabular-mono text-[11px] text-muted-foreground">
                          {task.timezone}
                        </span>
                      </div>

                      <div className="px-3.5 py-4">
                        {(
                          [
                            {
                              num: '01',
                              title:
                                task.mode === 'scheduled' ? '预约时刻' : '立即提交时刻',
                              titleTooltip: undefined as string | undefined,
                              time: formatDateTimeMs(baseTs),
                              state: 'done' as const,
                              sub:
                                task.mode === 'scheduled'
                                  ? '毫秒级目标触发点 · 本机时钟基准'
                                  : '用户手动触发立即发送',
                              subBadge: null as React.ReactNode,
                              subNote: null as string | null,
                              subIcon: null as React.ReactNode,
                              extra: null as React.ReactNode,
                            },
                            {
                              num: '02',
                              title: '本机开始调用 SMTP',
                              titleTooltip: undefined as string | undefined,
                              time: task.startedAt
                                ? formatDateTimeMs(task.startedAt)
                                : '—',
                              state: task.startedAt
                                ? ('done' as const)
                                : ('pending' as const),
                              sub:
                                typeof triggerDriftMs === 'number'
                                  ? `触发偏差 ${formatSignedMs(triggerDriftMs)}（计时基准点）`
                                  : task.startedAt
                                    ? isSmtpRelay
                                      ? '已启动认证 SMTP 提交连接'
                                      : '已启动内置直投引擎连接目标服务器'
                                    : task.status === 'scheduled'
                                      ? isSmtpRelay
                                        ? '等待到点自动经认证 SMTP 提交'
                                        : '等待到点自动调用内置直投引擎'
                                      : '未到达调用阶段',
                              subBadge: null as React.ReactNode,
                              subNote: null as string | null,
                              subIcon: null as React.ReactNode,
                              extra: null as React.ReactNode,
                            },
                            {
                              num: '03',
                              title: isSmtpRelay
                                ? '中继 SMTP 已受理'
                                : '目标服务器已接收',
                              titleTooltip: undefined as string | undefined,
                              time: task.smtpAcceptedAt
                                ? formatDateTimeMs(task.smtpAcceptedAt)
                                : task.status === 'failed'
                                  ? '失败'
                                  : task.status === 'uncertain'
                                    ? '待确认'
                                    : '—',
                              state: node03State,
                              sub: node03SubText,
                              subBadge: null as React.ReactNode,
                              subNote:
                                task.smtpAcceptedAt && isSmtpRelay
                                  ? '已交由上游服务器转发至收件箱'
                                  : null,
                              subIcon: null as React.ReactNode,
                              extra: null as React.ReactNode,
                            },
                            {
                              num: '04',
                              title: '收件箱实到时间',
                              titleTooltip:
                                '基于收件人邮箱 IMAP INTERNALDATE（严格秒级）',
                              time:
                                task.imapStatus === 'found' &&
                                typeof task.imapReceivedAt === 'number'
                                  ? formatDateTimeSec(task.imapReceivedAt)
                                  : task.imapStatus === 'polling'
                                    ? '轮询中…'
                                    : '未知',
                              state:
                                task.imapStatus === 'found' &&
                                typeof task.imapReceivedAt === 'number'
                                  ? ('done' as const)
                                  : ('pending' as const),
                              sub: imapReasonText,
                              subBadge:
                                task.imapStatus === 'found' && imapFolderLabel ? (
                                  <Badge
                                    variant="outline"
                                    title={task.imapFolder}
                                    className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0.5 tabular-mono"
                                  >
                                    <FolderOpen className="h-3 w-3 text-cobalt" />
                                    {imapFolderLabel}
                                  </Badge>
                                ) : null,
                              subNote: null as string | null,
                              subIcon:
                                task.imapStatus === 'polling' ? (
                                  <Loader2 className="h-3 w-3 shrink-0 animate-spin text-cobalt" />
                                ) : null,
                              extra: canEnableImap ? (
                                <button
                                  type="button"
                                  onClick={() => onGoEnableImap(task)}
                                  className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cobalt hover:underline"
                                >
                                  去启用 IMAP
                                  <ArrowRight className="h-3 w-3" />
                                </button>
                              ) : null,
                            },
                          ]
                        ).map((node, index, arr) => (
                          <div
                            key={node.num}
                            className={cn(
                              'relative flex min-w-0 gap-3',
                              index < arr.length - 1 && 'pb-5'
                            )}
                          >
                            {index < arr.length - 1 && (
                              <span
                                className={cn(
                                  'absolute left-3.5 top-7 bottom-0 w-px -translate-x-1/2',
                                  node.state === 'done'
                                    ? 'bg-border'
                                    : node.state === 'failed'
                                      ? 'bg-danger/30'
                                      : node.state === 'uncertain'
                                        ? 'bg-warning/30'
                                        : 'bg-border/60'
                                )}
                              />
                            )}
                            <div
                              className={cn(
                                'z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border tabular-mono text-[11px] font-semibold',
                                node.state === 'done'
                                  ? 'border-cobalt/35 bg-info-subtle text-cobalt'
                                  : node.state === 'failed'
                                    ? 'border-danger/40 bg-danger-subtle text-danger-foreground'
                                    : node.state === 'uncertain'
                                      ? 'border-warning/40 bg-warning-subtle text-warning-foreground'
                                      : 'border-border bg-panel text-muted-foreground'
                              )}
                            >
                              {node.num}
                            </div>
                            <div className="min-w-0 flex-1 pt-1">
                              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                                <span
                                  title={node.titleTooltip}
                                  className="truncate text-xs font-medium text-foreground"
                                >
                                  {node.title}
                                </span>
                                <span
                                  className={cn(
                                    'shrink-0 select-text whitespace-nowrap tabular-mono text-xs',
                                    node.state === 'done'
                                      ? 'font-medium text-foreground'
                                      : node.state === 'failed'
                                        ? 'font-medium text-danger-foreground'
                                        : node.state === 'uncertain'
                                          ? 'font-medium text-warning-foreground'
                                          : 'text-muted-foreground'
                                  )}
                                >
                                  {node.time}
                                </span>
                              </div>
                              <div
                                className={cn(
                                  'mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]',
                                  node.state === 'failed'
                                    ? 'text-danger-foreground'
                                    : node.state === 'uncertain'
                                      ? 'text-warning-foreground'
                                      : 'text-muted-foreground'
                                )}
                              >
                                <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 break-words">
                                  {node.subIcon}
                                  {node.subBadge}
                                  <span className="min-w-0 break-words">{node.sub}</span>
                                </span>
                                {node.extra}
                              </div>
                              {node.subNote && (
                                <div className="mt-0.5 text-[11px] text-muted-foreground/85">
                                  {node.subNote}
                                </div>
                              )}
                            </div>
                          </div>
                        ))}
                      </div>
                    </section>

                    {/* Collapsible SMTP Transcript */}
                    <Collapsible open={smtpLogOpen} onOpenChange={setSmtpLogOpen}>
                      <div className="min-w-0 overflow-hidden rounded-md border border-border">
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="flex w-full min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-panel"
                          >
                            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="inline-flex shrink-0 items-center gap-1.5">
                                <Terminal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                SMTP 投递简录
                              </span>
                              {task.smtpTranscript.length > 0 ? (
                                <span className="min-w-0 break-all tabular-mono text-[11px] font-normal text-muted-foreground">
                                  {task.smtpTranscript.length} 步 ·{' '}
                                  {smtpDurationMs ?? 0} ms
                                  {lastTranscript
                                    ? ` · ${formatSmtpStageLabel(lastTranscript.stage)}`
                                    : ''}
                                </span>
                              ) : (
                                <span className="text-[11px] font-normal text-muted-foreground">
                                  暂无投递日志
                                </span>
                              )}
                            </span>
                            <ChevronRight
                              className={cn(
                                'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150',
                                smtpLogOpen && 'rotate-90'
                              )}
                            />
                          </button>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="space-y-2.5 overflow-x-auto border-t border-border bg-panel px-3.5 py-3">
                            <div className="min-w-0 select-text space-y-1 tabular-mono text-[11px]">
                              <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2">
                                <span className="text-muted-foreground">Message-ID</span>
                                <span className="min-w-0 break-all text-foreground">
                                  {task.messageId}
                                </span>
                              </div>
                              <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2">
                                <span className="text-muted-foreground">投递路由</span>
                                <span className="min-w-0 break-words text-foreground">
                                  {smtpRouteText
                                    ? smtpRouteText
                                    : overrideText
                                      ? `直投覆盖 ${overrideText}${
                                          task.allowInvalidTls
                                            ? '（忽略自签名 TLS）'
                                            : ''
                                        }`
                                      : '内置直投引擎（Direct MX）'}
                                </span>
                              </div>
                            </div>

                            {task.smtpTranscript.length > 0 ? (
                              <div className="space-y-1.5 border-t border-border pt-2.5 select-text tabular-mono text-[11px]">
                                {task.smtpTranscript.map((entry, idx) => {
                                  const stageLabel = formatSmtpStageLabel(entry.stage)
                                  return (
                                    <div
                                      key={`${entry.stage}-${idx}`}
                                      className="rounded border border-border bg-surface px-2.5 py-1.5"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="inline-flex flex-wrap items-center gap-1.5 font-sans font-medium text-foreground">
                                          <span>{stageLabel}</span>
                                          {stageLabel !== entry.stage && (
                                            <span className="tabular-mono text-[11px] font-normal text-muted-foreground">
                                              · {entry.stage}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          className={cn(
                                            'text-[11px] font-medium',
                                            entry.ok
                                              ? 'text-success-foreground'
                                              : 'text-danger-foreground'
                                          )}
                                        >
                                          {entry.ok ? 'OK' : 'FAIL'} · {entry.durationMs} ms
                                        </span>
                                      </div>
                                      {entry.command && (
                                        <div className="mt-0.5 break-all text-muted-foreground">
                                          &gt; {entry.command}
                                        </div>
                                      )}
                                      <div
                                        className={cn(
                                          'mt-0.5 break-words',
                                          entry.ok
                                            ? 'text-foreground/90'
                                            : 'text-danger-foreground'
                                        )}
                                      >
                                        &lt; {entry.response}
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            ) : (
                              <p className="break-words text-[11px] text-muted-foreground">
                                当前任务尚未产生 SMTP 会话简录，触发完成后将在此展示逐阶段命令、响应与耗时。
                              </p>
                            )}
                          </div>
                        </CollapsibleContent>
                      </div>
                    </Collapsible>
                  </div>
                </CollapsibleContent>
              </div>
            </Collapsible>

            {/* Block 3: Email Body — Primary Visual Focus Above the Fold */}
            <section className="min-w-0 overflow-hidden rounded-md border border-border bg-surface">
              <div className="flex items-center justify-between border-b border-border bg-panel/60 px-3.5 py-2 text-xs font-medium text-foreground">
                <span>邮件正文</span>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon-sm"
                      className="shrink-0"
                      disabled={!task.body}
                      onClick={() => copyText(task.body, '邮件正文')}
                      aria-label="复制邮件正文"
                    >
                      <Copy className="h-3.5 w-3.5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent>复制邮件正文</TooltipContent>
                </Tooltip>
              </div>
              <div className="min-h-[160px] select-text whitespace-pre-wrap break-words px-4 py-4 text-[13.5px] leading-7 text-foreground/95">
                {task.body || <span className="text-muted-foreground">（无正文内容）</span>}
              </div>
            </section>
          </div>
        </ScrollArea>
      </div>
    )
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-surface">
      {/* Top Panel Title Bar */}
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border bg-surface px-5">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="shrink-0 text-[15px] font-semibold tracking-tight text-foreground">
            {modeMeta.title}
          </h1>
          <span className="truncate text-xs text-muted-foreground">
            {modeMeta.subtitle}
          </span>
        </div>
        <span className="shrink-0 tabular-mono text-[11px] text-muted-foreground">
          {tasks.length} 条记录
        </span>
      </header>

      {/* Resizable Master-Detail Split */}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="horizontal" autoSaveId={`dmail-split-${mode}`}>
          {/* Left Master List — bg-panel for 3-layer contrast */}
          <ResizablePanel defaultSize={40} minSize={26} maxSize={58} className="min-w-0">
            <div className="flex h-full flex-col bg-panel">
              {/* Compact Single-Row Search + Filter Popover (2A) */}
              <div className="shrink-0 border-b border-border px-3.5 py-2.5">
                <div className="flex items-center gap-1.5">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder="搜索主题、发件人或收件邮箱…"
                      className="h-8 pl-8 pr-7 text-xs"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => onSearchChange('')}
                        aria-label="清空搜索"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-muted-foreground hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="outline"
                        size="sm"
                        aria-label="筛选条件"
                        className={cn(
                          'h-8 shrink-0 gap-1 px-2.5 text-xs',
                          activeFilterCount > 0 &&
                            'border-cobalt/40 bg-info-subtle/60 text-cobalt hover:bg-info-subtle hover:text-cobalt'
                        )}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>筛选</span>
                        {activeFilterCount > 0 && (
                          <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full bg-cobalt px-1 tabular-mono text-[11px] font-medium leading-none text-cobalt-foreground">
                            {activeFilterCount}
                          </span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" sideOffset={6} className="w-60 space-y-3 p-3">
                      {mode === 'issues' && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            状态细分
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {ISSUE_STATUS_OPTIONS.map((opt) => {
                              const active = filter.issueStatus === opt.value
                              const count = issueStatusCounts[opt.value]
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    onFilterChange({
                                      ...filter,
                                      issueStatus: opt.value,
                                    })
                                  }
                                  className={cn(
                                    'inline-flex items-center gap-1 rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                                    active
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-surface text-muted-foreground hover:bg-accent hover:text-foreground'
                                  )}
                                >
                                  <span>{opt.label}</span>
                                  <span
                                    className={cn(
                                      'tabular-mono text-[11px]',
                                      active
                                        ? 'text-primary-foreground/75'
                                        : count > 0
                                          ? 'text-muted-foreground/85'
                                          : 'text-muted-foreground/50'
                                    )}
                                  >
                                    {count}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      <div className="space-y-1.5">
                        <div className="text-[11px] font-medium text-muted-foreground">
                          投递通道
                        </div>
                        <div className="flex flex-wrap gap-1.5">
                          {DELIVERY_MODE_OPTIONS.map((opt) => {
                            const active = filter.deliveryMode === opt.value
                            return (
                              <button
                                key={opt.value}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  onFilterChange({
                                    ...filter,
                                    deliveryMode: opt.value,
                                  })
                                }
                                className={cn(
                                  'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                                  active
                                    ? 'border-primary bg-primary text-primary-foreground'
                                    : 'border-border bg-surface text-muted-foreground hover:bg-accent hover:text-foreground'
                                )}
                              >
                                {opt.label}
                              </button>
                            )
                          })}
                        </div>
                      </div>

                      {mode === 'sent' && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-muted-foreground">
                            IMAP 核验
                          </div>
                          <div className="flex flex-wrap gap-1.5">
                            {IMAP_FILTER_OPTIONS.map((opt) => {
                              const active = filter.imapFilter === opt.value
                              return (
                                <button
                                  key={opt.value}
                                  type="button"
                                  aria-pressed={active}
                                  onClick={() =>
                                    onFilterChange({
                                      ...filter,
                                      imapFilter: opt.value,
                                    })
                                  }
                                  className={cn(
                                    'rounded-md border px-2 py-1 text-[11px] font-medium transition-colors',
                                    active
                                      ? 'border-primary bg-primary text-primary-foreground'
                                      : 'border-border bg-surface text-muted-foreground hover:bg-accent hover:text-foreground'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {activeFilterCount > 0 && (
                        <div className="border-t border-border pt-2">
                          <Button
                            variant="ghost"
                            size="xs"
                            className="w-full justify-center text-muted-foreground hover:text-foreground"
                            onClick={handleResetFilter}
                          >
                            重置筛选
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>
                </div>
              </div>

              {/* Task Rows — visual structure preserved as-is */}
              <ScrollArea className="min-h-0 flex-1">
                {tasks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                    <Inbox className="h-7 w-7 text-muted-foreground/50" />
                    <p className="mt-3 text-xs font-medium text-foreground">
                      {modeMeta.emptyTitle}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {modeMeta.emptyDesc}
                    </p>
                    {mode === 'queue' && (
                      <Button
                        variant="outline"
                        size="sm"
                        className="mt-4"
                        onClick={onOpenCompose}
                      >
                        <Send className="h-3.5 w-3.5" />
                        新建预约邮件
                      </Button>
                    )}
                  </div>
                ) : (
                  <div
                    role="listbox"
                    aria-label={modeMeta.listboxLabel}
                    className="divide-y divide-border/70"
                  >
                    {tasks.map((task, index) => {
                      const isSelected = selectedTask?.id === task.id
                      const meta = STATUS_META[task.status]
                      const { profile, currentlyEnabled } = resolveRecipientImap(task)
                      const recipientName = profile?.label || task.recipientLabel
                      const routeTitle = `发件人: ${task.senderEmail} → 收件人: ${
                        recipientName
                          ? `${recipientName} <${task.recipientEmail}>`
                          : task.recipientEmail
                      }`
                      const baseTs = getTaskBaseTimestamp(task)

                      return (
                        <div
                          key={task.id}
                          ref={(node) => {
                            if (node) {
                              rowRefs.current.set(task.id, node)
                            } else {
                              rowRefs.current.delete(task.id)
                            }
                          }}
                          role="option"
                          aria-selected={isSelected}
                          tabIndex={
                            isSelected || (!hasSelectedInList && index === 0) ? 0 : -1
                          }
                          onClick={() => onSelectTask(task.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              onSelectTask(task.id)
                            } else if (e.key === 'ArrowDown') {
                              e.preventDefault()
                              if (index < tasks.length - 1) {
                                const nextTask = tasks[index + 1]
                                onSelectTask(nextTask.id)
                                rowRefs.current.get(nextTask.id)?.focus()
                              }
                            } else if (e.key === 'ArrowUp') {
                              e.preventDefault()
                              if (index > 0) {
                                const prevTask = tasks[index - 1]
                                onSelectTask(prevTask.id)
                                rowRefs.current.get(prevTask.id)?.focus()
                              }
                            }
                          }}
                          className={cn(
                            'relative cursor-pointer px-4 py-3 text-left transition-colors outline-none focus-visible:bg-accent/70',
                            isSelected
                              ? 'bg-info-subtle/80 dark:bg-info-subtle/75'
                              : 'hover:bg-accent/60'
                          )}
                        >
                          {isSelected && (
                            <span className="absolute inset-y-0 left-0 w-[2px] bg-cobalt" />
                          )}

                          {/* Line 1: Status dot + Subject + Core Metric */}
                          <div className="flex items-center gap-2">
                            <span
                              className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClass)}
                            />
                            <span
                              title={task.subject}
                              className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground"
                            >
                              {task.subject}
                            </span>
                            {renderRowMetric(task)}
                          </div>

                          {/* Line 2: Recipient-first + Semantic mini tags */}
                          <div className="mt-1.5 flex items-center justify-between gap-2 pl-3.5">
                            <span
                              title={routeTitle}
                              className="min-w-0 flex-1 truncate text-[11px] text-muted-foreground"
                            >
                              <span>至 </span>
                              {recipientName && (
                                <>
                                  <span className="font-medium text-foreground/80">
                                    {recipientName}
                                  </span>
                                  <span className="mx-1 text-muted-foreground/60">·</span>
                                </>
                              )}
                              <span className="tabular-mono">{task.recipientEmail}</span>
                            </span>

                            <div className="flex shrink-0 items-center gap-1">
                              {task.clockJumpDetected && (
                                <span
                                  title="检测到时钟跳变"
                                  className="rounded border border-warning/30 bg-warning-subtle px-1.5 py-px text-[11px] font-medium leading-tight text-warning-foreground"
                                >
                                  时钟跳变
                                </span>
                              )}
                              {currentlyEnabled && (
                                <span className="rounded border border-info/25 bg-info-subtle px-1.5 py-px text-[11px] font-medium leading-tight text-info-foreground">
                                  IMAP
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Line 3: Scheduled Timestamp & Actual Arrival Highlight */}
                          <div className="mt-1 flex items-center justify-between gap-2 pl-3.5 tabular-mono text-[11px] text-muted-foreground/85">
                            <span className="min-w-0 truncate">
                              {formatDateTimeMs(baseTs)}
                            </span>
                            {task.status === 'accepted' &&
                            task.imapStatus === 'found' &&
                            typeof task.imapReceivedAt === 'number' ? (
                              <span
                                title={`实际到达: ${formatDateTimeSec(task.imapReceivedAt)}`}
                                className="shrink-0 whitespace-nowrap font-medium text-cobalt"
                              >
                                实到 {formatClockHMS(task.imapReceivedAt)}
                              </span>
                            ) : (
                              <span className="shrink-0">
                                {task.mode === 'immediate' ? '立即' : '定时'}
                              </span>
                            )}
                          </div>
                        </div>
                      )
                    })}
                  </div>
                )}
              </ScrollArea>
            </div>
          </ResizablePanel>

          <ResizableHandle />

          {/* Right Detail Inspector */}
          <ResizablePanel defaultSize={60} minSize={42} className="min-w-0">
            {selectedTask ? (
              renderInspector(selectedTask)
            ) : (
              <div className="flex h-full flex-col items-center justify-center bg-surface text-xs text-muted-foreground">
                选择左侧一条记录以查看邮件详情与投递时序
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
