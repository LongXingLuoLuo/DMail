import * as React from 'react'
import {
  AlertTriangle,
  ChevronRight,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FolderOpen,
  Inbox,
  Info,
  Loader2,
  MailCheck,
  Paperclip,
  Radio,
  RefreshCw,
  Search,
  Send,
  SlidersHorizontal,
  Terminal,
  Timer,
  Trash2,
  User,
  X,
  XCircle,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AttachmentCompressionBadge,
  AttachmentFileName,
  AttachmentIcon,
  formatCompressionSavedPercent,
  isPreviewableImageAttachment,
} from '@/components/AttachmentIcon'
import type { ImagePreviewItem } from '@/components/ImagePreviewDialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
  formatFileSize,
  formatImapFolderLabel,
  formatSignedMs,
  formatSignedSec,
  formatSmtpSecurityLabel,
  formatSmtpStageLabel,
  getSmtpAckResponse,
  getTaskArrivalDriftSec,
  getTaskBaseTimestamp,
  getTaskSmtpDurationMs,
  getTaskTriggerDriftMs,
  normalizeEmail,
  STATUS_META,
  summarizeSmtpTiming,
  wasSmtpPreconnected,
} from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import {
  isPrivacyModeEnabled,
  maskBody,
  maskEmail,
  maskFileName,
  maskName,
  maskSubject,
  maskTextEmails,
  usePrivacy,
} from '@/lib/privacy'
import type {
  MailAttachment,
  MailTask,
  RecipientRecord,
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
  onOpenAttachment: (task: MailTask, attachment: MailAttachment) => void
  onPreviewImageAttachments: (items: ImagePreviewItem[], initialIndex: number) => void
  onOpenCompose: () => void
}

const MODE_META: Record<
  MailWorkbenchProps['mode'],
  {
    listboxLabel: string
    emptyTitle: string
    emptyDesc: string
  }
> = {
  queue: {
    listboxLabel: '待发队列列表',
    emptyTitle: '当前待发队列为空',
    emptyDesc: '按 Ctrl+N 新建定时预约或立即发送邮件',
  },
  sent: {
    listboxLabel: '已发送列表',
    emptyTitle: '暂无已发送记录',
    emptyDesc: '尝试清空搜索关键词或重置筛选条件',
  },
  issues: {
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

const IMAP_FILTER_OPTIONS: Array<{
  value: WorkbenchFilter['imapFilter']
  label: string
}> = [
  { value: 'all', label: '全部' },
  { value: 'found', label: '已核验' },
  { value: 'unverified', label: '未核验' },
]

function formatCompactRowTime(ts: number, nowMs: number): string {
  const date = new Date(ts)
  const now = new Date(nowMs)
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  if (
    date.getFullYear() === now.getFullYear() &&
    date.getMonth() === now.getMonth() &&
    date.getDate() === now.getDate()
  ) {
    return `${hh}:${mm}`
  }
  const mo = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  return `${mo}-${dd} ${hh}:${mm}`
}

const NEUTRAL_TAG_CLASS =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] border-0 bg-[#F4F4F5] px-1.5 py-0.5 text-[11px] font-medium leading-none text-[#71717A] dark:bg-zinc-800/80 dark:text-zinc-400'

const ICE_BLUE_TAG_CLASS =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] border-0 bg-blue-50/90 px-1.5 py-0.5 text-[11px] font-medium leading-none text-blue-600 dark:bg-blue-500/15 dark:text-blue-300'

const STATUS_SOFT_PILL_CLASS: Record<MailTask['status'], string> = {
  accepted:
    'bg-emerald-50/85 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  scheduled:
    'bg-blue-50/90 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
  sending:
    'bg-blue-50/90 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
  failed: 'bg-red-50/90 text-red-600 dark:bg-red-500/15 dark:text-red-300',
  missed:
    'bg-amber-50/90 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  uncertain:
    'bg-amber-50/90 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  cancelled:
    'bg-[#F4F4F5] text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300',
}

type DriftTone = 'excellent' | 'moderate' | 'high'

function getDriftTone(kind: 'sec' | 'ms', value: number): DriftTone {
  const abs = Math.abs(value)
  if (kind === 'sec') {
    if (abs <= 2) return 'excellent'
    if (abs <= 5) return 'moderate'
    return 'high'
  }
  if (abs <= 100) return 'excellent'
  if (abs <= 500) return 'moderate'
  return 'high'
}

const DRIFT_BADGE_TONE_CLASS: Record<DriftTone, string> = {
  excellent:
    'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
  moderate:
    'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
  high: 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300',
}

const DRIFT_TEXT_TONE_CLASS: Record<DriftTone, string> = {
  excellent: 'text-emerald-600 dark:text-emerald-400',
  moderate: 'text-amber-600 dark:text-amber-400',
  high: 'text-red-600 dark:text-red-400',
}

function resolveTaskDriftMetric(task: MailTask): {
  kind: 'sec' | 'ms'
  prefix: '实到' | '触发'
  compactLabel: string
  tone: DriftTone
  tooltipTitle: string
  tooltipDescription: string
} | null {
  if (task.status !== 'accepted') return null
  const arrivalDriftSec = getTaskArrivalDriftSec(task)
  if (task.imapStatus === 'found' && typeof arrivalDriftSec === 'number') {
    const compactLabel = formatSignedSec(arrivalDriftSec).replace(/\s+/g, '')
    return {
      kind: 'sec',
      prefix: '实到',
      compactLabel,
      tone: getDriftTone('sec', arrivalDriftSec),
      tooltipTitle: `实到偏差 ${compactLabel}`,
      tooltipDescription: '收件邮箱实际收到时间（IMAP）与目标时刻的差值',
    }
  }
  const triggerDriftMs = getTaskTriggerDriftMs(task)
  if (typeof triggerDriftMs === 'number') {
    const compactLabel = formatSignedMs(triggerDriftMs).replace(/\s+/g, '')
    return {
      kind: 'ms',
      prefix: '触发',
      compactLabel,
      tone: getDriftTone('ms', triggerDriftMs),
      tooltipTitle: `触发偏差 ${compactLabel}`,
      tooltipDescription: '本机定时开始发信时刻与预约时刻的差值（非收件箱实到时间）',
    }
  }
  return null
}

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

const DRIFT_RAIL_TONE_CLASS: Record<DriftTone, string> = {
  excellent: 'bg-emerald-500/80',
  moderate: 'bg-amber-500/80',
  high: 'bg-red-500/80',
}

const INSPECTOR_ACTION_BTN_CLASS =
  'rounded-[7px] bg-zinc-100/75 text-zinc-700 hover:bg-zinc-200/80 hover:text-zinc-900 dark:bg-white/[0.06] dark:text-zinc-200 dark:hover:bg-white/[0.1] dark:hover:text-white'

const INSPECTOR_DANGER_BTN_CLASS =
  'rounded-[7px] bg-zinc-100/75 text-zinc-600 hover:bg-red-50 hover:text-red-600 dark:bg-white/[0.06] dark:text-zinc-300 dark:hover:bg-red-500/15 dark:hover:text-red-400'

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
  onOpenAttachment,
  onPreviewImageAttachments,
  onOpenCompose,
}: MailWorkbenchProps) {
  const { privacyMode } = usePrivacy()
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

  const hasActiveFilter =
    (mode === 'issues' && filter.issueStatus !== 'all') ||
    (mode === 'sent' && filter.imapFilter !== 'all')

  const handleResetFilter = () => {
    onFilterChange({
      ...filter,
      issueStatus: mode === 'issues' ? 'all' : filter.issueStatus,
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

  const copyText = (
    value: string,
    label: string,
    maskKind: 'email' | 'body' | 'subject' | 'none' = 'none'
  ) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).catch(() => {})
    }
    const privacy = isPrivacyModeEnabled()
    const displayValue =
      !privacy || maskKind === 'none'
        ? value
        : maskKind === 'email'
          ? maskEmail(value, true)
          : maskKind === 'subject'
            ? maskSubject(value, true)
            : maskBody(value, true)
    const preview =
      displayValue.length > 80
        ? `${displayValue.slice(0, 80).trimEnd()}…`
        : displayValue
    toast.success(`已复制${label}`, { description: preview })
  }

  const resolveRecipientImap = (task: MailTask) => {
    const profile = recipientMap.get(normalizeEmail(task.recipientEmail))
    const currentlyEnabled = profile?.imapEnabled ?? false
    return { profile, currentlyEnabled }
  }

  const renderRowTime = (task: MailTask) => {
    if (task.status === 'scheduled') {
      const diff = getTaskBaseTimestamp(task) - effectiveNowMs
      return (
        <span className="shrink-0 tabular-nums text-[12px] font-medium text-cobalt">
          {formatCountdown(diff)}
        </span>
      )
    }
    if (task.status === 'sending') {
      return (
        <span className="shrink-0 text-[12px] font-medium text-cobalt">
          投递中…
        </span>
      )
    }
    const ts = getTaskBaseTimestamp(task)
    return (
      <span className="shrink-0 tabular-nums text-[12px] text-[#A1A1AA] dark:text-zinc-500">
        {formatCompactRowTime(ts, effectiveNowMs)}
      </span>
    )
  }

  const renderRowDriftBadge = (task: MailTask) => {
    const metric = resolveTaskDriftMetric(task)
    if (!metric) return null
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            aria-label={metric.tooltipTitle}
            className={cn(
              'inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-nums rounded-[5px] px-1.5 py-0.5 text-[11px] font-semibold leading-none',
              DRIFT_BADGE_TONE_CLASS[metric.tone]
            )}
          >
            <span className="font-medium opacity-75">{metric.prefix}</span>
            <span>{metric.compactLabel}</span>
          </span>
        </TooltipTrigger>
        <TooltipContent side="top" className="max-w-[240px] space-y-0.5">
          <div className="font-semibold">{metric.tooltipTitle}</div>
          <div className="text-[10.5px] font-normal text-muted-foreground">
            {metric.tooltipDescription}
          </div>
        </TooltipContent>
      </Tooltip>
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
    const smtpHost = task.smtpHost.trim()
    const compactRouteText = smtpHost
      ? `认证 SMTP · ${smtpHost}:${task.smtpPort}`
      : '路由未记录'
    const smtpRouteText = smtpHost
      ? `${compactRouteText}（${formatSmtpSecurityLabel(task.smtpSecurity)}）${
          task.smtpAllowInvalidTls ? '（忽略自签名 TLS）' : ''
        }`
      : compactRouteText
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
    const smtpPreconnected = wasSmtpPreconnected(task.smtpTranscript)
    const renderPreconnectedBadge = (compact = false) =>
      smtpPreconnected ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span
              className={cn(
                NEUTRAL_TAG_CLASS,
                compact ? 'gap-0.5 text-[10px]' : 'gap-1'
              )}
            >
              <Zap className="h-2.5 w-2.5 shrink-0" />
              已预热
            </span>
          </TooltipTrigger>
          <TooltipContent>
            已命中 SMTP 提前建连预热，省去到点握手与认证耗时
          </TooltipContent>
        </Tooltip>
      ) : null
    const imapFolderLabel = task.imapFolder
      ? formatImapFolderLabel(task.imapFolder)
      : undefined

    const lastFailedTranscript = [...task.smtpTranscript]
      .reverse()
      .find((entry) => !entry.ok)

    const abnormalDescription = (() => {
      const effectiveStage =
        task.failureStage?.trim() || lastFailedTranscript?.stage?.trim()
      const rawReason =
        task.failureReason?.trim() || lastFailedTranscript?.response?.trim()

      if (rawReason) {
        const safeReason = maskTextEmails(rawReason, privacyMode)
        if (effectiveStage) {
          const stageLabel = formatSmtpStageLabel(effectiveStage)
          const stageText =
            stageLabel !== effectiveStage
              ? `${stageLabel} (${effectiveStage})`
              : effectiveStage
          return `${stageText}：${safeReason}`
        }
        return safeReason
      }
      if (effectiveStage) {
        const stageLabel = formatSmtpStageLabel(effectiveStage)
        const stageText =
          stageLabel !== effectiveStage
            ? `${stageLabel} (${effectiveStage})`
            : effectiveStage
        return `${stageText}阶段异常中断，请检查下方投递简录。`
      }
      if (task.status === 'missed') {
        return '已超出迟到宽限阈值，系统未自动补发；可点击右上角「重新预约」另行安排。'
      }
      if (task.status === 'uncertain') {
        return '等待 SMTP 最终回复时连接中断，未自动重发；请先核对发件箱或收件箱确认。'
      }
      if (task.status === 'failed') {
        return 'SMTP 投递未成功（仅尝试一次），请检查下方投递简录或重新预约。'
      }
      if (task.status === 'cancelled') {
        return '已在触发前主动取消，未执行发送。'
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
          : '该收件人未启用 IMAP 实到时间追踪，到点将照常经认证 SMTP 发信'
      }
      if (task.status === 'sending') {
        return '正在经认证 SMTP 提交发送，等待服务器最终回复后开始追踪'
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
              ? maskTextEmails(task.imapReason, privacyMode)
              : '收件人已启用 IMAP 追踪，点击顶栏「重查 IMAP」立即读取该封邮件的实到时间'
          )
        }
        return (
          (task.imapReason ? maskTextEmails(task.imapReason, privacyMode) : '') ||
          '该收件人未启用 IMAP 实到时间追踪，发信已完成但实到时间未知'
        )
      }
      return (
        (task.imapReason ? maskTextEmails(task.imapReason, privacyMode) : '') ||
        '未完成有效投递，无收件邮箱实到时间'
      )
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
        return `总耗时 ${total} ms（连接/TLS ${smtpTiming.connectMs} ms · 认证 ${smtpTiming.authMs} ms · 提交 ${smtpTiming.deliverMs} ms）`
      }
      return `投递耗时 ${smtpDurationMs ?? 0} ms`
    })()

    const node03SubText = (() => {
      if (task.smtpAcceptedAt) {
        const base = node03TimingText ?? `投递耗时 ${smtpDurationMs ?? 0} ms`
        return ackResponse
          ? `${base} · ${maskTextEmails(ackResponse, privacyMode)}`
          : base
      }
      if (task.status === 'failed') {
        const stageText = task.failureStage
          ? `${formatSmtpStageLabel(task.failureStage)}失败`
          : 'SMTP 投递失败'
        return task.failureReason
          ? `${stageText} · ${maskTextEmails(task.failureReason, privacyMode)}`
          : stageText
      }
      if (task.status === 'uncertain') {
        return '等待最终回复时连接中断（结果待确认，系统不会自动重发）'
      }
      if (task.status === 'sending') {
        return '正在等待发件 SMTP 服务器最终应答…'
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

    const taskAttachments = task.attachments ?? []
    const totalAttachmentBytes = taskAttachments.reduce(
      (sum, item) => sum + item.sizeBytes,
      0
    )

    const precisionRailClass = (() => {
      if (task.status === 'accepted') {
        if (hasActualArrival && typeof arrivalDriftSec === 'number') {
          return DRIFT_RAIL_TONE_CLASS[getDriftTone('sec', arrivalDriftSec)]
        }
        if (typeof triggerDriftMs === 'number') {
          return DRIFT_RAIL_TONE_CLASS[getDriftTone('ms', triggerDriftMs)]
        }
        return 'bg-emerald-500/80'
      }
      if (task.status === 'scheduled' || task.status === 'sending') {
        return 'bg-cobalt/80'
      }
      if (task.status === 'failed') {
        return 'bg-red-500/80'
      }
      if (task.status === 'missed' || task.status === 'uncertain') {
        return 'bg-amber-500/80'
      }
      return 'bg-zinc-300 dark:bg-zinc-600'
    })()

    const renderTelemetrySummary = () => {
      if (task.status === 'accepted') {
        const hasArrivalDrift =
          hasActualArrival &&
          typeof task.imapReceivedAt === 'number' &&
          typeof arrivalDriftSec === 'number'
        const hasTriggerDrift = typeof triggerDriftMs === 'number'
        const heroValue = hasArrivalDrift
          ? formatSignedSec(arrivalDriftSec!).replace(/\s+/g, '')
          : hasTriggerDrift
            ? formatSignedMs(triggerDriftMs!).replace(/\s+/g, '')
            : '立即'
        const heroLabel = hasArrivalDrift
          ? '实到偏差'
          : hasTriggerDrift
            ? '触发偏差'
            : '已受理'
        const heroToneClass = hasArrivalDrift
          ? DRIFT_TEXT_TONE_CLASS[getDriftTone('sec', arrivalDriftSec!)]
          : hasTriggerDrift
            ? DRIFT_TEXT_TONE_CLASS[getDriftTone('ms', triggerDriftMs!)]
            : 'text-emerald-600 dark:text-emerald-400'
        const arrivalTimeDisplay =
          hasActualArrival && typeof task.imapReceivedAt === 'number'
            ? formatDatePart(baseTs) === formatDatePart(task.imapReceivedAt)
              ? formatClockHMS(task.imapReceivedAt)
              : formatDateTimeSec(task.imapReceivedAt)
            : null

        return (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-4 gap-y-2">
            {/* Hero Metric */}
            <span className="flex shrink-0 flex-col items-start leading-none">
              <span
                className={cn(
                  'tabular-nums text-[22px] font-bold tracking-tight',
                  heroToneClass
                )}
              >
                {heroValue}
              </span>
              <span className="mt-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                {heroLabel}
              </span>
            </span>

            <span
              aria-hidden="true"
              className="hidden h-8 w-px shrink-0 bg-black/[0.07] dark:bg-white/[0.08] sm:inline-block"
            />

            {/* Aligned two-row schedule and arrival summary */}
            <span className="grid min-w-0 flex-1 grid-cols-[14px_2em_minmax(0,1fr)] items-center gap-x-1.5 gap-y-1.5 text-[12px]">
              <Clock aria-hidden="true" className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
              <span className="whitespace-nowrap text-zinc-400 dark:text-zinc-500">
                {task.mode === 'scheduled' ? '预约' : '提交'}
              </span>
              <span className="tabular-nums font-medium text-foreground">
                {formatDateTimeMs(baseTs)}
              </span>
              <MailCheck
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-3.5',
                  hasActualArrival
                    ? 'text-emerald-500 dark:text-emerald-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                )}
              />
              <span className="whitespace-nowrap text-zinc-400 dark:text-zinc-500">实到</span>
              <span className="flex min-w-0 items-center gap-2">
                {arrivalTimeDisplay ? (
                  <span className="tabular-nums font-semibold text-foreground">{arrivalTimeDisplay}</span>
                ) : task.imapStatus === 'polling' ? (
                  <span className="inline-flex items-center gap-1 font-medium text-cobalt">
                    <Loader2 className="h-3 w-3 animate-spin" />
                    轮询中…
                  </span>
                ) : currentlyEnabled ? (
                  <span className="font-medium text-zinc-500 dark:text-zinc-400">
                    {isRequerying ? '检索中…' : '未知'}
                  </span>
                ) : (
                  <span className="text-zinc-400 dark:text-zinc-500">未启用 IMAP</span>
                )}
                {imapFolderLabel && task.imapFolder?.trim().toUpperCase() !== 'INBOX' && (
                  <span title={task.imapFolder} className="inline-flex min-w-0 items-center gap-1 text-[11px] text-zinc-500 dark:text-zinc-400">
                    <FolderOpen aria-hidden="true" className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{imapFolderLabel}</span>
                  </span>
                )}
              </span>
            </span>
          </span>
        )
      }

      if (task.status === 'scheduled') {
        return (
          <span className="flex min-w-0 flex-1 items-center gap-x-4">
            <span className="flex shrink-0 flex-col items-start leading-none">
              <span className="tabular-nums text-[20px] font-bold tracking-tight text-cobalt">
                {formatCountdown(baseTs - effectiveNowMs)}
              </span>
              <span className="mt-1 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                距触发
              </span>
            </span>
            <span
              aria-hidden="true"
              className="h-8 w-px shrink-0 bg-black/[0.07] dark:bg-white/[0.08]"
            />
            <span className="grid min-w-0 flex-1 grid-cols-[14px_2em_minmax(0,1fr)] items-center gap-x-1.5 gap-y-1.5 text-[12px]">
              <Clock
                aria-hidden="true"
                className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500"
              />
              <span className="whitespace-nowrap text-zinc-400 dark:text-zinc-500">
                预约
              </span>
              <span className="truncate tabular-nums font-medium text-foreground">
                {formatDateTimeMs(baseTs)}
              </span>
              <MailCheck
                aria-hidden="true"
                className={cn(
                  'h-3.5 w-3.5',
                  currentlyEnabled
                    ? 'text-emerald-500 dark:text-emerald-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                )}
              />
              <span className="whitespace-nowrap text-zinc-400 dark:text-zinc-500">
                追踪
              </span>
              <span className="truncate text-zinc-500 dark:text-zinc-400">
                {currentlyEnabled ? 'IMAP 已就绪' : '仅发信'}
              </span>
            </span>
          </span>
        )
      }

      if (task.status === 'sending') {
        return (
          <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2.5 gap-y-1 text-xs">
            <span
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                summaryDotClass
              )}
            />
            <span className="font-medium text-cobalt">投递中…</span>
            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
              ·
            </span>
            <span className="inline-flex items-center gap-1.5 text-zinc-500 dark:text-zinc-400">
              <Clock aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
              <span className="tabular-nums">{formatDateTimeMs(baseTs)}</span>
            </span>
          </span>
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
        <span className="flex min-w-0 flex-1 flex-col gap-1 text-xs">
          <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
            <span
              className={cn(
                'h-1.5 w-1.5 shrink-0 rounded-full',
                summaryDotClass
              )}
            />
            <span
              className={cn(
                'font-medium',
                task.status === 'failed'
                  ? 'text-danger-foreground'
                  : task.status === 'missed' || task.status === 'uncertain'
                    ? 'text-warning-foreground'
                    : 'text-zinc-500 dark:text-zinc-400'
              )}
            >
              {issueSummary}
            </span>
            {typeof smtpDurationMs === 'number' && smtpDurationMs > 0 && (
              <>
                <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                  ·
                </span>
                <span className="inline-flex items-center gap-1 tabular-nums text-zinc-500 dark:text-zinc-400">
                  <Timer aria-hidden="true" className="h-3.5 w-3.5 shrink-0 text-zinc-400" />
                  耗时 {smtpDurationMs} ms
                </span>
              </>
            )}
          </span>
          <span className="inline-flex items-center gap-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
            <Clock aria-hidden="true" className="h-3 w-3 shrink-0" />
            <span>{task.mode === 'scheduled' ? '预约' : '提交'}</span>
            <span className="tabular-nums">{formatDateTimeMs(baseTs)}</span>
          </span>
        </span>
      )
    }

    return (
      <div className="flex h-full min-w-0 flex-col bg-surface">
        {/* Top Action Bar — soft tinted status pill + task ID + subtle tinted action buttons */}
        <div className="flex shrink-0 items-center justify-between gap-2 px-6 pb-2 pt-3">
          <div className="flex min-w-0 items-center gap-2 overflow-hidden">
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[12px] font-medium leading-none',
                STATUS_SOFT_PILL_CLASS[task.status]
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
              {meta.label}
            </span>
            <span
              title={`任务 ID: ${task.id}`}
              className="shrink-0 select-text tabular-nums text-[11px] text-[#A1A1AA] dark:text-zinc-500"
            >
              #{shortTaskId}
            </span>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            {task.status === 'scheduled' && (
              <Button
                variant="ghost"
                size="sm"
                className={INSPECTOR_ACTION_BTN_CLASS}
                onClick={() => onEditTask(task)}
              >
                <Edit3 className="h-3.5 w-3.5" />
                编辑
              </Button>
            )}
            {canRequeryImap && (
              <Button
                variant="ghost"
                size="sm"
                className={INSPECTOR_ACTION_BTN_CLASS}
                disabled={isRequerying}
                onClick={() => onRequeryImap(task)}
              >
                <RefreshCw className={cn('h-3.5 w-3.5', isRequerying && 'animate-spin')} />
                {isRequerying ? '查询中…' : '重查 IMAP'}
              </Button>
            )}
            {task.status === 'failed' || task.status === 'missed' ? (
              <Button
                variant="cobalt"
                size="sm"
                onClick={() => onCopyTask(task)}
              >
                <RefreshCw className="h-3.5 w-3.5" />
                重新预约
              </Button>
            ) : (
              <Button
                variant="ghost"
                size="sm"
                className={INSPECTOR_ACTION_BTN_CLASS}
                onClick={() => onCopyTask(task)}
              >
                <Copy className="h-3.5 w-3.5" />
                复制预约
              </Button>
            )}
            {(task.status === 'scheduled' || canDeleteTask) && (
              <span
                aria-hidden="true"
                className="mx-0.5 h-4 w-px bg-black/[0.08] dark:bg-white/[0.09]"
              />
            )}
            {task.status === 'scheduled' && (
              <Button
                variant="ghost"
                size="sm"
                className={INSPECTOR_DANGER_BTN_CLASS}
                onClick={() => onRequestCancelTask(task)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                取消预约
              </Button>
            )}
            {canDeleteTask && (
              <Button
                variant="ghost"
                size="sm"
                className={INSPECTOR_DANGER_BTN_CLASS}
                onClick={() => onRequestDeleteTask(task)}
              >
                <Trash2 className="h-3.5 w-3.5" />
                删除
              </Button>
            )}
          </div>
        </div>

        {/* Detail Scroll Content — Airy, Modern Desktop Mail Client Hierarchy */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="w-full min-w-0 px-6 pb-10 pt-2 sm:px-7">
            {/* Block 1: Title & Modern Mail Person Envelope Header */}
            <div className="min-w-0">
              <h2 className="select-text break-words text-[18px] font-semibold leading-snug tracking-tight text-foreground">
                {maskSubject(task.subject, privacyMode)}
              </h2>

              {/* Clock Jump Detected Alert */}
              {task.clockJumpDetected && (
                <Alert variant="warning" className="mt-4">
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
                    className="mt-4"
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
                        ? '已错过预约窗口'
                        : task.status === 'uncertain'
                          ? '投递结果待确认'
                          : task.status === 'failed'
                            ? '投递失败'
                            : '预约已取消'}
                    </AlertTitle>
                    <AlertDescription className="break-words">
                      {abnormalDescription}
                    </AlertDescription>
                  </Alert>
                )}

              {/* Compact Mail Person Header (34px Monogram Avatar + 2-Row Sender/Recipient) */}
              <section className="mt-4 min-w-0">
                <div className="flex min-w-0 items-start gap-3">
                  {/* 34px Circular Initial Monogram Anchor */}
                  <div
                    aria-hidden="true"
                    className="mt-0.5 flex h-[34px] w-[34px] shrink-0 items-center justify-center rounded-full bg-blue-50 text-[13px] font-semibold text-cobalt ring-1 ring-inset ring-blue-500/10 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/20"
                  >
                    {privacyMode ? (
                      <User className="h-4 w-4" />
                    ) : (
                      getInitialMonogram(task.senderDisplayName, task.senderEmail)
                    )}
                  </div>

                  {/* Two-Row Clean Envelope */}
                  <div className="min-w-0 flex-1 space-y-1">
                    {/* Row 1: Sender */}
                    <div className="group flex min-w-0 items-center gap-1.5">
                      <span className="w-[2em] shrink-0 text-[12px] text-zinc-400 dark:text-zinc-500">发件</span>
                      <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                        <span className="min-w-0 select-text truncate">
                          {task.senderDisplayName && (
                            <span className="mr-1.5 font-medium text-foreground">
                              {maskName(task.senderDisplayName, privacyMode)}
                            </span>
                          )}
                          <span
                            className={cn(
                              task.senderDisplayName
                                ? 'text-zinc-500 dark:text-zinc-400'
                                : 'font-medium text-foreground'
                            )}
                          >
                            {maskEmail(task.senderEmail, privacyMode)}
                          </span>
                        </span>
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <Button
                              variant="ghost"
                              size="icon-sm"
                              className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                              onClick={() => copyText(task.senderEmail, '发件邮箱', 'email')}
                              aria-label="复制发件邮箱"
                            >
                              <Copy className="h-3 w-3" />
                            </Button>
                          </TooltipTrigger>
                          <TooltipContent>复制发件邮箱</TooltipContent>
                        </Tooltip>
                      </div>


                    </div>

                    {/* Row 2: Recipient */}
                    <div className="group flex min-w-0 items-center gap-1.5 text-[13px]">
                      <span className="w-[2em] shrink-0 text-[12px] text-zinc-400 dark:text-zinc-500">
                        收件
                      </span>
                      <div className="flex min-w-0 flex-wrap items-center gap-x-1.5 gap-y-1 select-text">
                        {recipientName && (
                          <span className="break-words font-medium text-zinc-700 dark:text-zinc-200">
                            {maskName(recipientName, privacyMode)}
                          </span>
                        )}
                        <span className="break-all text-zinc-600 dark:text-zinc-300">
                          {maskEmail(task.recipientEmail, privacyMode)}
                        </span>

                      </div>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            variant="ghost"
                            size="icon-sm"
                            className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                            onClick={() => copyText(task.recipientEmail, '收件邮箱', 'email')}
                            aria-label="复制收件邮箱"
                          >
                            <Copy className="h-3 w-3" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>复制收件邮箱</TooltipContent>
                      </Tooltip>
                    </div>
                  </div>
                </div>
              </section>
            </div>

            {/* Block 2: Single-Source Precision Telemetry Card with 3px Semantic Accent Rail */}
            <Collapsible open={telemetryOpen} onOpenChange={setTelemetryOpen} className="mt-4">
              <div className="relative min-w-0 overflow-hidden rounded-[10px] border border-black/[0.05] bg-[#F8FAFC] dark:border-white/[0.06] dark:bg-white/[0.03]">
                <span
                  aria-hidden="true"
                  className={cn(
                    'pointer-events-none absolute inset-y-0 left-0 w-[3px]',
                    precisionRailClass
                  )}
                />
                <div className="flex min-w-0 items-center justify-between gap-2 py-3 pl-5 pr-4 transition-colors hover:bg-[#F1F5F9]/80 dark:hover:bg-white/[0.055]">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex min-w-0 flex-1 items-center justify-between gap-3 text-left outline-none"
                    >
                      {renderTelemetrySummary()}
                      <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[6px] px-1.5 py-1 text-[11px] font-medium text-zinc-500 transition-colors hover:text-foreground dark:text-zinc-400 dark:hover:text-foreground">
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

                {canEnableImap && !telemetryOpen && (
                  <div className="flex items-center justify-between gap-2 border-t border-black/[0.04] py-2 pl-5 pr-4 text-[11px] text-zinc-500 dark:border-white/[0.05] dark:text-zinc-400">
                    <span>启用收件人 IMAP 追踪后，可自动核验秒级实际到达时间</span>
                    <button
                      type="button"
                      onClick={() => onGoEnableImap(task)}
                      className="inline-flex shrink-0 items-center gap-1 font-medium text-cobalt hover:underline"
                    >
                      启用 IMAP
                    </button>
                  </div>
                )}

                <CollapsibleContent>
                  <div className="space-y-5 border-t border-black/[0.05] px-4 py-4 dark:border-white/[0.06]">
                    {/* Precision Metrics Dual Summary */}
                    <div className="grid grid-cols-[repeat(auto-fit,minmax(176px,1fr))] gap-3">
                      <div className="min-w-0 rounded-[8px] bg-surface px-3.5 py-3 dark:bg-white/[0.03]">
                        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          触发精度（开始调用 SMTP）
                        </div>
                        <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                          {typeof triggerDriftMs === 'number' ? (
                            <>
                              <span className="tabular-nums text-[18px] font-semibold leading-tight tracking-tight text-foreground">
                                {formatSignedMs(triggerDriftMs)}
                              </span>
                              <span className={NEUTRAL_TAG_CLASS}>
                                {triggerOk ? '≤100ms 达标' : '超出 100ms'}
                              </span>
                            </>
                          ) : task.mode === 'immediate' && task.status === 'accepted' ? (
                            <span className="text-[18px] font-semibold leading-tight tracking-tight text-foreground">
                              立即触发
                            </span>
                          ) : task.status === 'scheduled' ? (
                            <>
                              <span className="text-[18px] font-semibold leading-tight tracking-tight text-foreground/90">
                                待触发
                              </span>
                              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                到点自动执行
                              </span>
                            </>
                          ) : task.status === 'sending' ? (
                            <span className="text-[18px] font-semibold leading-tight tracking-tight text-cobalt">
                              投递中
                            </span>
                          ) : (
                            <span className="tabular-nums text-[18px] font-semibold leading-tight tracking-tight text-zinc-400">
                              —
                            </span>
                          )}
                        </div>
                      </div>

                      <div className="min-w-0 rounded-[8px] bg-surface px-3.5 py-3 dark:bg-white/[0.03]">
                        <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
                          实际到达时间（IMAP 秒级）
                        </div>
                        {hasActualArrival && typeof task.imapReceivedAt === 'number' ? (
                          <>
                            <div className="mt-1.5 flex flex-wrap items-baseline gap-2">
                              <span className="select-text tabular-nums text-[18px] font-semibold leading-tight tracking-tight text-foreground">
                                {formatClockHMS(task.imapReceivedAt)}
                              </span>
                              {typeof arrivalDriftSec === 'number' && (
                                <span className="tabular-nums text-xs text-zinc-500 dark:text-zinc-400">
                                  偏差 {formatSignedSec(arrivalDriftSec)}
                                </span>
                              )}
                              <span className={NEUTRAL_TAG_CLASS}>已核验</span>
                            </div>
                            <div className="mt-1 flex flex-wrap items-center gap-x-1.5 gap-y-0.5 tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500">
                              <span>{formatDatePart(task.imapReceivedAt)}</span>
                              {imapFolderLabel && (
                                <>
                                  <span aria-hidden="true">·</span>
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
                                <span className="text-[18px] font-semibold leading-tight tracking-tight text-foreground/90">
                                  待回查
                                </span>
                                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                                  {currentlyEnabled ? '发信后自动追踪' : '未启用 IMAP'}
                                </span>
                              </>
                            ) : (
                              <>
                                <span className="text-[18px] font-semibold leading-tight tracking-tight text-zinc-400">
                                  未知
                                </span>
                                <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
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

                    {/* 4-Node Precision Timeline — borderless clean structure */}
                    <section className="min-w-0">
                      <div className="mb-3 flex items-center justify-between gap-2">
                        <h3 className="text-xs font-semibold text-foreground">
                          四节点时序标尺
                        </h3>
                        <span className="max-w-full truncate text-[11px] text-zinc-400 dark:text-zinc-500">
                          {task.timezone}
                        </span>
                      </div>

                      <div className="px-0.5">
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
                              title: '开始提交认证 SMTP',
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
                                    ? '已连接发件 SMTP 服务器或正在建连'
                                    : task.status === 'scheduled'
                                      ? '等待到点自动经认证 SMTP 提交'
                                      : '未到达调用阶段',
                              subBadge: null as React.ReactNode,
                              subNote: null as string | null,
                              subIcon: null as React.ReactNode,
                              extra: null as React.ReactNode,
                            },
                            {
                              num: '03',
                              title: '发件 SMTP 已受理',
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
                              subBadge: renderPreconnectedBadge(false),
                              subNote:
                                task.smtpAcceptedAt
                                  ? '已交由发件服务器转发，收件箱实到以 IMAP 核验为准'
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
                                  <span
                                    title={task.imapFolder}
                                    className={NEUTRAL_TAG_CLASS}
                                  >
                                    <FolderOpen className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                                    {imapFolderLabel}
                                  </span>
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
                                  启用 IMAP
                                </button>
                              ) : null,
                            },
                          ]
                        ).map((node, index, arr) => (
                          <div
                            key={node.num}
                            className={cn(
                              'relative flex min-w-0 gap-3',
                              index < arr.length - 1 && 'pb-4'
                            )}
                          >
                            {index < arr.length - 1 && (
                              <span
                                className={cn(
                                  'absolute left-3 top-6 bottom-0 w-px -translate-x-1/2',
                                  node.state === 'failed'
                                    ? 'bg-danger/25'
                                    : node.state === 'uncertain'
                                      ? 'bg-warning/25'
                                      : 'bg-black/[0.07] dark:bg-white/[0.08]'
                                )}
                              />
                            )}
                            <div
                              className={cn(
                                'z-10 flex h-6 w-6 shrink-0 items-center justify-center rounded-full tabular-nums text-[10px] font-semibold',
                                node.state === 'done'
                                  ? node.num === '04'
                                    ? 'bg-emerald-50 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                    : 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300'
                                  : node.state === 'failed'
                                    ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300'
                                    : node.state === 'uncertain'
                                      ? 'bg-amber-50 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300'
                                      : 'bg-zinc-200/60 text-zinc-400 dark:bg-white/[0.05] dark:text-zinc-500'
                              )}
                            >
                              {node.num}
                            </div>
                            <div className="min-w-0 flex-1 pt-0.5">
                              <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                                <span
                                  title={node.titleTooltip}
                                  className="truncate text-xs font-medium text-foreground"
                                >
                                  {node.title}
                                </span>
                                <span
                                  className={cn(
                                    'shrink-0 select-text whitespace-nowrap tabular-nums text-xs',
                                    node.state === 'done'
                                      ? 'font-medium text-foreground'
                                      : node.state === 'failed'
                                        ? 'font-medium text-danger-foreground'
                                        : node.state === 'uncertain'
                                          ? 'font-medium text-warning-foreground'
                                          : 'text-zinc-400 dark:text-zinc-500'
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
                                      : 'text-zinc-500 dark:text-zinc-400'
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
                                <div className="mt-0.5 text-[11px] text-zinc-400 dark:text-zinc-500">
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
                      <div className="min-w-0 overflow-hidden rounded-[8px] bg-surface dark:bg-white/[0.03]">
                        <CollapsibleTrigger asChild>
                          <button
                            type="button"
                            className="flex w-full min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-black/[0.02] dark:hover:bg-white/[0.03]"
                          >
                            <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-0.5">
                              <span className="inline-flex shrink-0 items-center gap-1.5">
                                <Terminal className="h-3.5 w-3.5 shrink-0 text-zinc-400 dark:text-zinc-500" />
                                认证 SMTP 投递简录
                              </span>
                              {task.smtpTranscript.length > 0 ? (
                                <span className="min-w-0 break-all tabular-nums text-[11px] font-normal text-zinc-500 dark:text-zinc-400">
                                  {task.smtpTranscript.length} 步 ·{' '}
                                  {smtpDurationMs ?? 0} ms
                                  {lastTranscript
                                    ? ` · ${formatSmtpStageLabel(lastTranscript.stage)}`
                                    : ''}
                                </span>
                              ) : (
                                <span className="text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                                  暂无投递日志
                                </span>
                              )}
                            </span>
                            <ChevronRight
                              className={cn(
                                'h-4 w-4 shrink-0 text-zinc-400 transition-transform duration-150',
                                smtpLogOpen && 'rotate-90'
                              )}
                            />
                          </button>
                        </CollapsibleTrigger>
                        <CollapsibleContent>
                          <div className="space-y-2.5 overflow-x-auto border-t border-black/[0.05] px-3.5 py-3 dark:border-white/[0.06]">
                            <div className="min-w-0 select-text space-y-1 text-[11px]">
                              <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2">
                                <span className="text-zinc-500 dark:text-zinc-400">Message-ID</span>
                                <span className="min-w-0 break-all font-mono text-foreground">
                                  {maskTextEmails(task.messageId, privacyMode)}
                                </span>
                              </div>
                              <div className="grid grid-cols-[76px_minmax(0,1fr)] gap-x-2">
                                <span className="text-zinc-500 dark:text-zinc-400">投递路由</span>
                                <span className="min-w-0 break-words text-foreground">
                                  {smtpRouteText}
                                </span>
                              </div>
                            </div>

                            {task.smtpTranscript.length > 0 ? (
                              <div className="space-y-1.5 border-t border-black/[0.05] pt-2.5 select-text font-mono text-[11px] dark:border-white/[0.06]">
                                {task.smtpTranscript.map((entry, idx) => {
                                  const stageLabel = formatSmtpStageLabel(entry.stage)
                                  return (
                                    <div
                                      key={`${entry.stage}-${idx}`}
                                      className="rounded-[6px] bg-zinc-50/90 px-2.5 py-2 dark:bg-white/[0.03]"
                                    >
                                      <div className="flex flex-wrap items-center justify-between gap-2">
                                        <span className="inline-flex flex-wrap items-center gap-1.5 font-sans font-medium text-foreground">
                                          <span>{stageLabel}</span>
                                          {stageLabel !== entry.stage && (
                                            <span className="font-mono text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                                              · {entry.stage}
                                            </span>
                                          )}
                                        </span>
                                        <span
                                          className={cn(
                                            'tabular-nums text-[11px] font-medium',
                                            entry.ok
                                              ? 'text-zinc-500 dark:text-zinc-400'
                                              : 'text-danger-foreground'
                                          )}
                                        >
                                          {entry.ok ? 'OK' : 'FAIL'} · {entry.durationMs} ms
                                        </span>
                                      </div>
                                      {entry.command && (
                                        <div className="mt-0.5 break-all text-zinc-500 dark:text-zinc-400">
                                          &gt; {maskTextEmails(entry.command, privacyMode)}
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
                                        &lt; {maskTextEmails(entry.response, privacyMode)}
                                      </div>
                                    </div>
                                  )
                                })}
                              </div>
                            ) : (
                              <p className="break-words text-[11px] text-zinc-400 dark:text-zinc-500">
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

            {/* Block 3: Email Body — Direct on White Canvas, Generous Breathing Room */}
            <section className="group/body relative mt-7 border-t border-black/[0.06] pt-6 dark:border-white/[0.07]">
              {task.body && (
                <div className="absolute right-0 top-5 opacity-0 transition-opacity group-hover/body:opacity-100 focus-within:opacity-100">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7"
                        onClick={() => copyText(task.body, '邮件正文', 'body')}
                        aria-label="复制邮件正文"
                      >
                        <Copy className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>复制邮件正文</TooltipContent>
                  </Tooltip>
                </div>
              )}
              <div
                className={cn(
                  'select-text whitespace-pre-wrap break-words text-[14px] leading-[1.75] text-foreground/95',
                  taskAttachments.length > 0 ? 'min-h-[88px]' : 'min-h-[160px]'
                )}
              >
                {task.body ? (
                  maskBody(task.body, privacyMode)
                ) : (
                  <span className="text-zinc-400 dark:text-zinc-500">（无正文内容）</span>
                )}
              </div>
            </section>

            {/* Block 4: Attachments — Borderless Light Gray Items */}
            {taskAttachments.length > 0 && (
              <section className="mt-8 min-w-0">
                <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-300">
                    <Paperclip className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
                    <span>附件</span>
                    <span className="tabular-nums text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                      · {taskAttachments.length} 个 · 总计 {formatFileSize(totalAttachmentBytes)}
                    </span>
                  </span>
                </div>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(195px,1fr))] gap-2">
                  {(() => {
                    const previewableImageItems: ImagePreviewItem[] = taskAttachments
                      .filter(
                        (item) =>
                          !item.purged &&
                          Boolean(item.storageKey) &&
                          isPreviewableImageAttachment(item.fileName, item.mimeType)
                      )
                      .map((item) => ({
                        id: item.id,
                        fileName: item.fileName,
                        mimeType: item.mimeType,
                        sizeBytes: item.sizeBytes,
                        originalSizeBytes: item.originalSizeBytes,
                        compressed: item.compressed,
                        source: {
                          kind: 'task',
                          taskId: task.id,
                          attachmentId: item.id,
                        },
                      }))

                    return taskAttachments.map((att) => {
                      const displayFileName = maskFileName(att.fileName, privacyMode)
                      const isPurged = Boolean(att.purged || !att.storageKey)
                      const previewable =
                        !isPurged &&
                        isPreviewableImageAttachment(att.fileName, att.mimeType)
                      const actionVerb = previewable ? '点击预览' : '点击打开'
                      const isCompressedSmaller =
                        att.compressed && att.originalSizeBytes > att.sizeBytes
                      const savedPercent = isCompressedSmaller
                        ? formatCompressionSavedPercent(att.originalSizeBytes, att.sizeBytes)
                        : 0
                      const purgedHint =
                        '本地附件副本已清理，仅保留文件名与大小记录'
                      const tooltipText = isPurged
                        ? `${displayFileName}（${formatFileSize(att.sizeBytes)}）· ${purgedHint}`
                        : isCompressedSmaller
                          ? `${actionVerb} ${displayFileName} · 已压缩：${formatFileSize(att.originalSizeBytes)} → ${formatFileSize(att.sizeBytes)}（节省 ${savedPercent}%）`
                          : `${actionVerb} ${displayFileName}（${formatFileSize(att.sizeBytes)}）`

                      if (isPurged) {
                        return (
                          <Tooltip key={att.id}>
                            <TooltipTrigger asChild>
                              <div
                                role="note"
                                aria-disabled="true"
                                title={purgedHint}
                                className="flex w-full min-w-0 cursor-default select-none items-center gap-2.5 rounded-[8px] bg-[#F4F4F5]/55 px-2.5 py-1.5 text-left dark:bg-white/[0.03]"
                              >
                                <AttachmentIcon
                                  fileName={att.fileName}
                                  mimeType={att.mimeType}
                                  size="compact"
                                  disableThumbnail
                                  className="opacity-60 grayscale"
                                />
                                <span className="min-w-0 flex-1">
                                  <AttachmentFileName
                                    fileName={displayFileName}
                                    className="text-xs font-medium leading-snug text-zinc-500 dark:text-zinc-400"
                                  />
                                  <span className="mt-0.5 flex flex-wrap items-center gap-1.5 tabular-nums text-[11px] leading-none text-zinc-400 dark:text-zinc-500">
                                    <span>{formatFileSize(att.sizeBytes)}</span>
                                    <span className="inline-flex shrink-0 items-center rounded bg-zinc-200/80 px-1.5 py-0.5 text-[10px] font-medium leading-none text-zinc-600 dark:bg-zinc-800 dark:text-zinc-400">
                                      本地副本已清理
                                    </span>
                                  </span>
                                </span>
                              </div>
                            </TooltipTrigger>
                            <TooltipContent>{tooltipText}</TooltipContent>
                          </Tooltip>
                        )
                      }

                      return (
                        <Tooltip key={att.id}>
                          <TooltipTrigger asChild>
                            <button
                              type="button"
                              onClick={() => {
                                if (previewable) {
                                  const idx = previewableImageItems.findIndex(
                                    (item) => item.id === att.id
                                  )
                                  if (idx >= 0) {
                                    onPreviewImageAttachments(previewableImageItems, idx)
                                    return
                                  }
                                }
                                onOpenAttachment(task, att)
                              }}
                              className="group flex w-full min-w-0 items-center gap-2.5 rounded-[8px] bg-[#F4F4F5]/85 px-2.5 py-1.5 text-left transition-colors hover:bg-[#EAECEF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
                            >
                              <AttachmentIcon
                                fileName={att.fileName}
                                mimeType={att.mimeType}
                                size="compact"
                                thumbnailSource={{
                                  kind: 'task',
                                  taskId: task.id,
                                  attachmentId: att.id,
                                }}
                              />
                              <span className="min-w-0 flex-1">
                                <AttachmentFileName
                                  fileName={displayFileName}
                                  className="text-xs font-medium leading-snug text-foreground"
                                />
                                <span className="mt-0.5 flex items-center gap-1.5 tabular-nums text-[11px] leading-none text-zinc-500 dark:text-zinc-400">
                                  <span>{formatFileSize(att.sizeBytes)}</span>
                                  {isCompressedSmaller && (
                                    <AttachmentCompressionBadge percent={savedPercent} />
                                  )}
                                </span>
                              </span>
                              {previewable ? (
                                <Eye className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                              ) : (
                                <ExternalLink className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                              )}
                            </button>
                          </TooltipTrigger>
                          <TooltipContent>{tooltipText}</TooltipContent>
                        </Tooltip>
                      )
                    })
                  })()}
                </div>
              </section>
            )}
          </div>
        </ScrollArea>
      </div>
    )
  }

  return (
    <div className="flex h-full min-w-0 flex-col bg-surface">
      {/* Resizable Master-Detail Split */}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="horizontal" autoSaveId={`dmail-split-${mode}`}>
          {/* Left Master List — integrated into pure white floating canvas */}
          <ResizablePanel defaultSize={40} minSize={26} maxSize={58} className="min-w-0">
            <div className="flex h-full flex-col bg-surface">
              {/* Minimal Search + Filter Popover (borderless) */}
              <div className="shrink-0 px-3.5 pb-2.5 pt-3">
                <div className="flex items-center gap-1.5">
                  <div className="relative min-w-0 flex-1">
                    <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
                    <Input
                      value={searchQuery}
                      onChange={(e) => onSearchChange(e.target.value)}
                      placeholder="搜索主题、收发邮箱或附件名…"
                      className="h-8 rounded-[8px] border-transparent bg-[#F4F4F5]/80 pl-8 pr-7 text-xs placeholder:text-zinc-400 focus-visible:border-black/[0.1] focus-visible:bg-surface dark:bg-white/[0.05] dark:placeholder:text-zinc-500 dark:focus-visible:border-white/[0.12] dark:focus-visible:bg-surface"
                    />
                    {searchQuery && (
                      <button
                        type="button"
                        onClick={() => onSearchChange('')}
                        aria-label="清空搜索"
                        className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-foreground"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    )}
                  </div>

                  {mode !== 'queue' && <Popover>
                    <PopoverTrigger asChild>
                      <Button
                        variant="ghost"
                        size="sm"
                        aria-label="筛选条件"
                        className={cn(
                          'h-8 shrink-0 gap-1 rounded-[8px] px-2.5 text-xs',
                          hasActiveFilter
                            ? 'bg-[#F4F4F5] text-foreground dark:bg-white/[0.08]'
                            : 'text-zinc-500 hover:bg-[#F4F4F5] hover:text-foreground dark:text-zinc-400 dark:hover:bg-white/[0.06]'
                        )}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        <span>筛选</span>
                        {hasActiveFilter && (
                          <span className="ml-0.5 inline-flex h-4 min-w-4 items-center justify-center rounded-full border-0 bg-[#F4F4F5] px-1 tabular-nums text-[11px] font-medium leading-none text-[#71717A] dark:bg-zinc-800/80 dark:text-zinc-400">
                            1
                          </span>
                        )}
                      </Button>
                    </PopoverTrigger>
                    <PopoverContent align="end" sideOffset={6} className="w-60 space-y-3 border-black/[0.08] p-3 dark:border-white/[0.09]">
                      {mode === 'issues' && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                                    'inline-flex items-center gap-1 rounded-[6px] px-2 py-1 text-[11px] font-medium transition-colors',
                                    active
                                      ? 'bg-primary text-primary-foreground'
                                      : 'bg-[#F4F4F5] text-zinc-600 hover:bg-[#EAECEF] hover:text-foreground dark:bg-white/[0.06] dark:text-zinc-400 dark:hover:bg-white/[0.1] dark:hover:text-foreground'
                                  )}
                                >
                                  <span>{opt.label}</span>
                                  <span
                                    className={cn(
                                      'tabular-nums text-[11px]',
                                      active
                                        ? 'text-primary-foreground/75'
                                        : count > 0
                                          ? 'text-zinc-400 dark:text-zinc-500'
                                          : 'text-zinc-400/60 dark:text-zinc-600'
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

                      {mode === 'sent' && (
                        <div className="space-y-1.5">
                          <div className="text-[11px] font-medium text-zinc-500 dark:text-zinc-400">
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
                                    'rounded-[6px] px-2 py-1 text-[11px] font-medium transition-colors',
                                    active
                                      ? 'bg-primary text-primary-foreground'
                                      : 'bg-[#F4F4F5] text-zinc-600 hover:bg-[#EAECEF] hover:text-foreground dark:bg-white/[0.06] dark:text-zinc-400 dark:hover:bg-white/[0.1] dark:hover:text-foreground'
                                  )}
                                >
                                  {opt.label}
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      )}

                      {hasActiveFilter && (
                        <div className="border-t border-black/[0.06] pt-2 dark:border-white/[0.07]">
                          <Button
                            variant="ghost"
                            size="xs"
                            className="w-full justify-center text-zinc-500 hover:text-foreground"
                            onClick={handleResetFilter}
                          >
                            重置筛选
                          </Button>
                        </div>
                      )}
                    </PopoverContent>
                  </Popover>}
                </div>
              </div>

              {/* Task Rows — Minimal 3-layer independent rounded items */}
              <ScrollArea className="min-h-0 flex-1">
                {tasks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                    <Inbox className="h-7 w-7 text-zinc-300 dark:text-zinc-600" />
                    <p className="mt-3 text-xs font-medium text-foreground">
                      {modeMeta.emptyTitle}
                    </p>
                    <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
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
                    className="space-y-1 px-2.5 pb-3"
                  >
                    {tasks.map((task, index) => {
                      const isSelected = selectedTask?.id === task.id
                      const meta = STATUS_META[task.status]
                      const { profile } = resolveRecipientImap(task)
                      const recipientName = profile?.label || task.recipientLabel
                      const displayRecipientName = recipientName
                        ? maskName(recipientName, privacyMode)
                        : undefined
                      const displayRecipientEmail = maskEmail(
                        task.recipientEmail,
                        privacyMode
                      )
                      const displaySenderEmail = maskEmail(
                        task.senderEmail,
                        privacyMode
                      )
                      const routeTitle = `发件人: ${displaySenderEmail} → 收件人: ${
                        displayRecipientName
                          ? `${displayRecipientName} <${displayRecipientEmail}>`
                          : displayRecipientEmail
                      }`
                      const recipientSummary = displayRecipientName
                        ? `${displayRecipientName} · ${displayRecipientEmail}`
                        : displayRecipientEmail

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
                            'cursor-pointer rounded-[8px] px-[14px] py-[12px] text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/50',
                            isSelected
                              ? 'bg-[#EFF6FF]/85 ring-1 ring-inset ring-blue-500/[0.12] dark:bg-blue-500/[0.12] dark:ring-blue-400/[0.16]'
                              : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-white/[0.04]'
                          )}
                        >
                          {/* Layer 1 & 3: Status dot + Subject + Concise Time */}
                          <div className="flex items-center gap-2">
                            <span
                              className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClass)}
                            />
                            <span
                              title={maskSubject(task.subject, privacyMode)}
                              className={cn(
                                'min-w-0 flex-1 truncate text-[13.5px] text-foreground',
                                isSelected ? 'font-semibold' : 'font-medium'
                              )}
                            >
                              {maskSubject(task.subject, privacyMode)}
                            </span>
                            {renderRowTime(task)}
                          </div>

                          {/* Layer 2: Recipient Summary + Concise Drift Badge */}
                          <div className="mt-1 flex items-center gap-2 pl-3.5">
                            <span
                              title={routeTitle}
                              className="min-w-0 flex-1 truncate text-[12px] text-[#71717A] dark:text-zinc-400"
                            >
                              {recipientSummary}
                            </span>
                            <div className="flex shrink-0 items-center gap-1.5">
                              {(task.attachments?.length ?? 0) > 0 && (
                                <Paperclip
                                  aria-hidden="true"
                                  className="h-3 w-3 shrink-0 text-[#A1A1AA] dark:text-zinc-500"
                                />
                              )}
                              {renderRowDriftBadge(task)}
                            </div>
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
              <div className="flex h-full flex-col items-center justify-center bg-surface text-xs text-zinc-400 dark:text-zinc-500">
                选择左侧一条记录以查看邮件详情与投递时序
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
