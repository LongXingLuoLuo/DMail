import * as React from 'react'
import {
  AlertTriangle,
  Clock,
  Copy,
  Edit3,
  ExternalLink,
  Eye,
  FolderOpen,
  Inbox,
  Paperclip,
  RefreshCw,
  Send,
  SlidersHorizontal,
  Terminal,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AttachmentCompressionBadge,
  AttachmentFileName,
  AttachmentIcon,
  formatCompressionSavedPercent,
  isPreviewableImageAttachment,
} from '@/components/AttachmentIcon'
import { DeliveryTimelineDialog } from '@/components/DeliveryTimelineDialog'
import type { ImagePreviewItem } from '@/components/ImagePreviewDialog'
import {
  formatWorkbenchRowTime,
  WorkbenchDetailPlaceholder,
  WorkbenchEmptyState,
  WorkbenchSearchInput,
  WorkbenchSplitLayout,
} from '@/components/WorkbenchLayout'
import { Button } from '@/components/ui/button'
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import {
  countBodyChars,
  formatCountdown,
  formatDateTimeMs,
  formatDateTimeSec,
  formatFileSize,
  formatImapFolderLabel,
  formatSignedSec,
  formatSmtpStageLabel,
  getTaskArrivalDriftSec,
  getTaskBaseTimestamp,
  normalizeEmail,
  STATUS_META,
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

const DRIFT_TEXT_TONE_CLASS: Record<DriftTone, string> = {
  excellent: 'text-emerald-600 dark:text-emerald-400',
  moderate: 'text-amber-600 dark:text-amber-400',
  high: 'text-red-600 dark:text-red-400',
}

function resolveTaskDriftMetric(task: MailTask): {
  compactLabel: string
  tone: DriftTone
  tooltipTitle: string
  tooltipDescription: string
} | null {
  if (task.status !== 'accepted') return null
  const arrivalDriftSec = getTaskArrivalDriftSec(task)
  if (task.imapStatus === 'found' && typeof task.imapReceivedAt === 'number' && typeof arrivalDriftSec === 'number') {
    const compactLabel = formatSignedSec(arrivalDriftSec).replace(/\s+/g, '')
    return {
      compactLabel,
      tone: getDriftTone('sec', arrivalDriftSec),
      tooltipTitle: `实到偏差 ${compactLabel}`,
      tooltipDescription: '收件邮箱实际收到时间（IMAP）与目标时刻的差值',
    }
  }
  return null
}

const INSPECTOR_ACTION_BTN_CLASS =
  'h-7 rounded-[7px] px-2 text-xs text-zinc-500 hover:bg-black/[0.05] hover:text-foreground dark:text-zinc-400 dark:hover:bg-white/[0.08] dark:hover:text-white'

const INSPECTOR_DANGER_BTN_CLASS =
  'h-7 rounded-[7px] text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400'

const CONTEXT_MENU_DANGER_ITEM_CLASS =
  'gap-2 text-red-600 focus:bg-red-50 focus:text-red-600 dark:text-red-400 dark:focus:bg-red-500/15 dark:focus:text-red-300'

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
  const [timelineTaskId, setTimelineTaskId] = React.useState<string | null>(null)
  const [timelineDefaultTab, setTimelineDefaultTab] = React.useState<'overview' | 'smtp'>('overview')
  const [contextMenuTaskId, setContextMenuTaskId] = React.useState<string | null>(null)
  const rowRefs = React.useRef<Map<string, HTMLDivElement>>(new Map())

  const openTimeline = React.useCallback(
    (taskId: string, defaultTab: 'overview' | 'smtp' = 'overview') => {
      setTimelineDefaultTab(defaultTab)
      setTimelineTaskId(taskId)
    },
    []
  )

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

  const timelineTask = React.useMemo(() => {
    if (!timelineTaskId) return null
    return (
      allTasks.find((t) => t.id === timelineTaskId) ??
      tasks.find((t) => t.id === timelineTaskId) ??
      null
    )
  }, [timelineTaskId, allTasks, tasks])

  const timelineRecipientRecord = React.useMemo(() => {
    if (!timelineTask) return undefined
    return recipientMap.get(normalizeEmail(timelineTask.recipientEmail))
  }, [timelineTask, recipientMap])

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

  const renderRowRightMetric = (task: MailTask) => {
    if (task.status === 'scheduled') {
      const diff = getTaskBaseTimestamp(task) - effectiveNowMs
      return (
        <span className="shrink-0 whitespace-nowrap text-[13px] font-mono font-semibold leading-none tabular-nums text-cobalt">
          {formatCountdown(diff)}
        </span>
      )
    }
    if (task.status === 'sending') {
      return (
        <span className="shrink-0 whitespace-nowrap text-[12px] font-medium leading-none text-cobalt">
          投递中…
        </span>
      )
    }
    if (task.status !== 'accepted') return null
    const metric = resolveTaskDriftMetric(task)
    if (!metric) return null
    return (
      <Tooltip>
        <TooltipTrigger asChild>
          <span
            aria-label={metric.tooltipTitle}
            className={cn(
              'shrink-0 whitespace-nowrap font-mono text-[15px] font-semibold leading-none tracking-tight tabular-nums',
              DRIFT_TEXT_TONE_CLASS[metric.tone]
            )}
          >
            {metric.compactLabel}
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
    const arrivalDriftSec = getTaskArrivalDriftSec(task)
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

    const imapFolderLabel = task.imapFolder
      ? formatImapFolderLabel(task.imapFolder)
      : undefined

    const lastFailedTranscript = [...task.smtpTranscript]
      .reverse()
      .find((entry) => !entry.ok)

    const abnormalSummary = (() => {
      const effectiveStage =
        task.failureStage?.trim() || lastFailedTranscript?.stage?.trim()
      const rawReason =
        task.failureReason?.trim() || lastFailedTranscript?.response?.trim()

      if (rawReason) {
        const safeReason = maskTextEmails(rawReason, privacyMode)
        if (effectiveStage) {
          return `${formatSmtpStageLabel(effectiveStage)}：${safeReason}`
        }
        return safeReason
      }
      if (effectiveStage) {
        return `${formatSmtpStageLabel(effectiveStage)}阶段异常中断`
      }
      if (task.status === 'missed') {
        return '已超出迟到宽限阈值，未自动补发'
      }
      if (task.status === 'uncertain') {
        return '等待 SMTP 最终回复时连接中断，未自动重发'
      }
      if (task.status === 'failed') {
        return 'SMTP 投递未成功（仅尝试一次）'
      }
      if (task.status === 'cancelled') {
        return '已在触发前主动取消，未执行发送'
      }
      return null
    })()

    const taskAttachments = task.attachments ?? []
    const totalAttachmentBytes = taskAttachments.reduce(
      (sum, item) => sum + item.sizeBytes,
      0
    )

    const renderTimingComparisonBar = () => {
      const baseLabel = task.mode === 'scheduled' ? '预约' : '提交'
      const baseTimeText = formatDateTimeMs(baseTs)
      const isFailed = task.status === 'failed'
      const isWarning = task.status === 'missed' || task.status === 'uncertain'
      const showStatusBadge =
        task.status !== 'accepted' && task.status !== 'scheduled'

      const renderCardRightMetric = () => {
        if (task.status === 'accepted') {
          if (hasActualArrival && typeof arrivalDriftSec === 'number') {
            const driftText = formatSignedSec(arrivalDriftSec).replace(/\s+/g, '')
            return (
              <span
                className={cn(
                  'shrink-0 select-none whitespace-nowrap font-mono text-[20px] font-bold leading-none tracking-[-0.03em] tabular-nums transition-transform duration-200 ease-out group-hover/timing:scale-[1.04]',
                  DRIFT_TEXT_TONE_CLASS[getDriftTone('sec', arrivalDriftSec)]
                )}
                aria-label={`收件箱实到偏差 ${driftText}`}
              >
                {driftText}
              </span>
            )
          }
          return null
        }

        if (task.status === 'scheduled') {
          const countdownText = formatCountdown(baseTs - effectiveNowMs)
          return (
            <span
              className="shrink-0 select-none whitespace-nowrap font-mono text-[16px] font-semibold leading-none tracking-[-0.02em] tabular-nums text-cobalt transition-transform duration-200 ease-out group-hover/timing:scale-[1.04]"
              aria-label={`距定时触发剩余时间 ${countdownText}`}
            >
              {countdownText}
            </span>
          )
        }

        if (showStatusBadge) {
          return (
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-full px-2.5 py-1 text-[11.5px] font-medium leading-none',
                STATUS_SOFT_PILL_CLASS[task.status]
              )}
            >
              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
              {meta.label}
            </span>
          )
        }

        return null
      }

      const renderSecondRow = () => {
        if (task.status === 'accepted') {
          if (hasActualArrival && typeof task.imapReceivedAt === 'number') {
            return (
              <div className="flex min-w-0 items-center gap-2 leading-tight">
                <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
                  实到
                </span>
                <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5">
                  <span className="font-mono tabular-nums whitespace-nowrap text-[12px] font-medium text-foreground">
                    {formatDateTimeSec(task.imapReceivedAt)}
                  </span>
                  {imapFolderLabel &&
                    task.imapFolder?.trim().toUpperCase() !== 'INBOX' && (
                      <span
                        title={task.imapFolder}
                        className="inline-flex items-center gap-0.5 whitespace-nowrap text-[11px] text-muted-foreground"
                      >
                        <FolderOpen className="h-3 w-3 shrink-0" />
                        <span>{imapFolderLabel}</span>
                      </span>
                    )}
                </div>
              </div>
            )
          }

          const unverifiedArrivalText =
            isRequerying || task.imapStatus === 'polling'
              ? '正在核验…'
              : !currentlyEnabled || task.imapStatus === 'not_configured'
                ? '未启用追踪'
                : '暂未核验到'
          const canClickToEnableImap =
            canEnableImap && unverifiedArrivalText === '未启用追踪'

          return (
            <div className="flex min-w-0 items-center gap-2 leading-tight">
              <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
                实到
              </span>
              {canClickToEnableImap ? (
                <Tooltip>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation()
                        onGoEnableImap(task)
                      }}
                      aria-label="未启用追踪，点击启用 IMAP 追踪"
                      className="-mx-1 inline-flex items-center rounded px-1 py-0.5 text-[12px] text-zinc-400 underline decoration-zinc-300 decoration-dashed underline-offset-[3px] transition-colors hover:bg-cobalt/10 hover:text-cobalt hover:decoration-cobalt/60 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 dark:text-zinc-500 dark:decoration-zinc-600 dark:hover:text-cobalt dark:hover:decoration-cobalt/60"
                    >
                      {unverifiedArrivalText}
                    </button>
                  </TooltipTrigger>
                  <TooltipContent>点击启用 IMAP 追踪</TooltipContent>
                </Tooltip>
              ) : (
                <span className="text-[12px] text-zinc-400 dark:text-zinc-500">
                  {unverifiedArrivalText}
                </span>
              )}
            </div>
          )
        }

        if (task.status === 'scheduled' || task.status === 'sending') {
          return (
            <div className="flex min-w-0 items-center gap-2 leading-tight">
              <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
                追踪
              </span>
              <span
                className={cn(
                  'whitespace-nowrap text-[12px]',
                  currentlyEnabled
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-zinc-400 dark:text-zinc-500'
                )}
              >
                {currentlyEnabled ? 'IMAP 已就绪' : '未启用 IMAP'}
              </span>
            </div>
          )
        }

        return abnormalSummary ? (
          <div className="flex min-w-0 items-center gap-2 leading-tight">
            <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
              原因
            </span>
            <span
              title={abnormalSummary}
              className={cn(
                'min-w-0 flex-1 truncate text-[12px]',
                isFailed
                  ? 'text-red-600 dark:text-red-400'
                  : isWarning
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-zinc-500 dark:text-zinc-400'
              )}
            >
              {abnormalSummary}
            </span>
          </div>
        ) : null
      }

      const rightMetric = renderCardRightMetric()

      return (
        <Tooltip>
          <TooltipTrigger asChild>
            <div
              role="button"
              tabIndex={0}
              aria-label={isFailed ? '点击查看失败日志与投递时序' : '点击查看投递时序'}
              onClick={() => openTimeline(task.id, isFailed ? 'smtp' : 'overview')}
              onKeyDown={(e) => {
                if (e.target !== e.currentTarget) return
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault()
                  openTimeline(task.id, isFailed ? 'smtp' : 'overview')
                }
              }}
              className="group/timing mt-4 flex w-full cursor-pointer items-center gap-5 rounded-xl border border-black/[0.06] bg-zinc-50/80 px-4 py-2.5 text-left transition-all duration-200 ease-out hover:-translate-y-[1px] hover:border-black/[0.11] hover:bg-zinc-100/80 hover:shadow-[0_2px_10px_rgba(0,0,0,0.045)] active:translate-y-0 active:scale-[0.996] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 dark:border-white/[0.07] dark:bg-white/[0.03] dark:hover:border-white/[0.14] dark:hover:bg-white/[0.06] dark:hover:shadow-[0_2px_12px_rgba(0,0,0,0.28)]"
            >
              <div className="min-w-0 space-y-1">
                <div className="flex min-w-0 items-center gap-2 leading-tight">
                  <span className="w-8 shrink-0 text-[11px] text-muted-foreground">
                    {baseLabel}
                  </span>
                  <span className="font-mono tabular-nums whitespace-nowrap text-[12px] text-foreground">
                    {baseTimeText}
                  </span>
                </div>
                {renderSecondRow()}
              </div>

              {rightMetric && (
                <div className="flex shrink-0 items-center">{rightMetric}</div>
              )}
            </div>
          </TooltipTrigger>
          <TooltipContent side="bottom" align="start">
            {isFailed ? '点击查看失败日志与投递时序' : '点击查看投递时序'}
          </TooltipContent>
        </Tooltip>
      )
    }

    return (
      <div className="flex h-full min-w-0 flex-col bg-surface">
        {/* Detail Scroll Content — Clean, Borderless Modern Mail Reader */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="w-full min-w-0 px-6 pb-10 pt-5 sm:px-7">
            {/* Block 1: Full-width Subject + Clean Two-Row Envelope with Subtle Right Actions */}
            <h2 className="min-w-0 select-text break-words text-[18px] font-semibold leading-snug tracking-tight text-foreground">
              {maskSubject(task.subject, privacyMode)}
            </h2>

            <div className="mt-2.5 flex min-w-0 items-start justify-between gap-4">
              {/* Two-Row Clean Envelope */}
              <section className="min-w-0 flex-1 space-y-1">
                {/* Row 1: Sender */}
                <div className="group flex min-w-0 items-center gap-1.5">
                  <span className="w-[2em] shrink-0 text-[12px] text-zinc-400 dark:text-zinc-500">
                    发件
                  </span>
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
              </section>

              {/* Subtle Inline Action Controls */}
              <div className="flex shrink-0 items-center gap-1 pt-0.5">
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
                    className="h-7 rounded-[7px] px-2.5 text-xs"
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
                {task.status === 'scheduled' && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className={cn(INSPECTOR_DANGER_BTN_CLASS, 'w-7')}
                        onClick={() => onRequestCancelTask(task)}
                        aria-label="取消预约"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>取消预约</TooltipContent>
                  </Tooltip>
                )}
                {canDeleteTask && (
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className={cn(INSPECTOR_DANGER_BTN_CLASS, 'w-7')}
                        onClick={() => onRequestDeleteTask(task)}
                        aria-label="删除"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </Button>
                    </TooltipTrigger>
                    <TooltipContent>删除</TooltipContent>
                  </Tooltip>
                )}
              </div>
            </div>

            {/* Block 1.5: Interactive Timing Comparison Card */}
            {renderTimingComparisonBar()}

            {task.clockJumpDetected && (
              <div className="mt-3 flex items-center gap-1.5 rounded-[8px] bg-amber-50/70 px-3 py-1.5 text-[11.5px] text-amber-700 dark:bg-amber-500/10 dark:text-amber-300">
                <AlertTriangle className="h-3.5 w-3.5 shrink-0" />
                <span
                  className="min-w-0 truncate"
                  title={
                    task.clockJumpNote ||
                    '调度期间系统墙钟发生非连续跳变，实际触发时刻与触发偏差可能受此影响。'
                  }
                >
                  检测到系统时钟跳变：
                  {task.clockJumpNote || '实际触发时刻与触发偏差可能受此影响'}
                </span>
              </div>
            )}

            {/* Block 2: Email Body — Direct on White Canvas, Generous Breathing Room */}
            <section className="group/body relative mt-6">
              {task.body && (
                <div className="absolute right-0 top-0 opacity-0 transition-opacity hover:opacity-100 group-hover/body:opacity-100 focus-within:opacity-100">
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <Button
                        variant="ghost"
                        size="icon-sm"
                        className="h-7 w-7 text-zinc-400 hover:text-foreground"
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
                  'select-text whitespace-pre-wrap break-words text-[14px] leading-[1.75] text-zinc-800 dark:text-zinc-200',
                  taskAttachments.length > 0 ? 'min-h-[88px]' : 'min-h-[160px]'
                )}
              >
                {task.body ? (
                  maskBody(task.body, privacyMode)
                ) : (
                  <span className="text-zinc-400 dark:text-zinc-500">（无正文内容）</span>
                )}
              </div>
              {task.body && (
                <div className="mt-3 flex justify-end">
                  <span
                    className="select-none tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500"
                    title="正文字符数（不含换行）"
                  >
                    {countBodyChars(task.body)} 字
                  </span>
                </div>
              )}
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
                      const tooltipContent = isPurged ? (
                        `${displayFileName}（${formatFileSize(att.sizeBytes)}）· ${purgedHint}`
                      ) : isCompressedSmaller ? (
                        <div className="space-y-0.5">
                          <div>{`${actionVerb} ${displayFileName}`}</div>
                          <div className="text-muted-foreground dark:text-zinc-300">
                            {`已压缩：${formatFileSize(att.originalSizeBytes)} → ${formatFileSize(att.sizeBytes)}（节省 ${savedPercent}%）`}
                          </div>
                        </div>
                      ) : (
                        `${actionVerb} ${displayFileName}（${formatFileSize(att.sizeBytes)}）`
                      )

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
                            <TooltipContent>{tooltipContent}</TooltipContent>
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
                          <TooltipContent>{tooltipContent}</TooltipContent>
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
      {/* Shared Pixel-based Resizable Master-Detail Split */}
      <WorkbenchSplitLayout
        storageKey={`dmail:workbench-list-width:${mode}`}
        renderLeft={({ showListYear }) => (
          <>
            {/* Minimal Search + Filter Popover (borderless) */}
            <div className="shrink-0 px-3.5 pb-2.5 pt-3">
              <div className="flex items-center gap-1.5">
                <WorkbenchSearchInput
                  value={searchQuery}
                  onChange={onSearchChange}
                  placeholder="搜索主题、收发邮箱或附件名…"
                />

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
                  <WorkbenchEmptyState
                    icon={<Inbox className="h-7 w-7 text-zinc-300 dark:text-zinc-600" />}
                    title={modeMeta.emptyTitle}
                    description={modeMeta.emptyDesc}
                    action={
                      mode === 'queue' ? (
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={onOpenCompose}
                        >
                          <Send className="h-3.5 w-3.5" />
                          新建预约邮件
                        </Button>
                      ) : undefined
                    }
                  />
                ) : (
                  <div
                    role="listbox"
                    aria-label={modeMeta.listboxLabel}
                    className="space-y-1 px-2.5 pb-3"
                  >
                    {tasks.map((task, index) => {
                      const isSelected = selectedTask?.id === task.id
                      const isContextMenuOpen = contextMenuTaskId === task.id && !isSelected
                      const meta = STATUS_META[task.status]
                      const { profile, currentlyEnabled } = resolveRecipientImap(task)
                      const isRowRequerying = Boolean(requeryingTaskIds[task.id])
                      const canRowRequeryImap =
                        task.status === 'accepted' &&
                        task.imapStatus !== 'found' &&
                        currentlyEnabled
                      const recipientName = profile?.label || task.recipientLabel
                      const displayRecipientName = recipientName
                        ? maskName(recipientName, privacyMode)
                        : undefined
                      const displayRecipientEmail = maskEmail(
                        task.recipientEmail,
                        privacyMode
                      )
                      const rowTimeDisplay =
                        task.status === 'accepted'
                          ? task.imapStatus === 'found' &&
                            typeof task.imapReceivedAt === 'number'
                            ? {
                                text: formatWorkbenchRowTime(task.imapReceivedAt, showListYear),
                                isPlaceholder: false,
                              }
                            : {
                                text:
                                  isRowRequerying || task.imapStatus === 'polling'
                                    ? '核验中…'
                                    : !currentlyEnabled ||
                                        task.imapStatus === 'not_configured'
                                      ? '未追踪'
                                      : '未核验',
                                isPlaceholder: true,
                              }
                          : {
                              text: formatWorkbenchRowTime(getTaskBaseTimestamp(task), showListYear),
                              isPlaceholder: false,
                            }

                      return (
                        <ContextMenu
                          key={task.id}
                          onOpenChange={(open) => {
                            setContextMenuTaskId((prev) =>
                              open ? task.id : prev === task.id ? null : prev
                            )
                          }}
                        >
                          <ContextMenuTrigger asChild>
                            <div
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
                                'flex items-center justify-between gap-3 cursor-pointer rounded-[8px] px-[14px] py-[12px] text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/50',
                                isSelected
                                  ? 'bg-[#EFF6FF]/85 ring-1 ring-inset ring-blue-500/[0.12] dark:bg-blue-500/[0.12] dark:ring-blue-400/[0.16]'
                                  : isContextMenuOpen
                                    ? 'bg-[#F4F4F5]/75 ring-1 ring-inset ring-[hsl(var(--cobalt)/0.45)] dark:bg-white/[0.06]'
                                    : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-white/[0.04]'
                              )}
                            >
                              <div className="min-w-0 flex-1">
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
                                </div>
                                <div className="mt-1.5 flex items-center justify-between gap-2 pl-3.5 text-[12px]">
                                  <span className="flex min-w-0 flex-1 items-center gap-1.5" title={[displayRecipientName, displayRecipientEmail].filter(Boolean).join(' ')}>
                                    <Send className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                                    {displayRecipientName && (
                                      <span className="shrink-0 font-medium text-zinc-600 dark:text-zinc-300">
                                        {displayRecipientName}
                                      </span>
                                    )}
                                    <span className="min-w-0 truncate text-zinc-400 dark:text-zinc-500">
                                      {displayRecipientEmail}
                                    </span>
                                  </span>
                                  <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-[#A1A1AA] dark:text-zinc-500">
                                    <Clock className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                                    <span
                                      className={cn(
                                        'shrink-0 text-left whitespace-nowrap',
                                        showListYear ? 'w-[136px]' : 'w-[100px]',
                                        rowTimeDisplay.isPlaceholder
                                          ? 'text-zinc-400/80 dark:text-zinc-500'
                                          : 'font-mono tabular-nums'
                                      )}
                                    >
                                      {rowTimeDisplay.text}
                                    </span>
                                    <span className="flex w-3.5 shrink-0 items-center justify-center">
                                      {(task.attachments?.length ?? 0) > 0 && (
                                        <Paperclip className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                                      )}
                                    </span>
                                  </span>
                                </div>
                              </div>
                              <div
                                className={cn(
                                  'shrink-0 text-right',
                                  mode === 'queue' ? 'w-[64px]' : 'w-[42px]'
                                )}
                              >
                                {renderRowRightMetric(task)}
                              </div>
                            </div>
                          </ContextMenuTrigger>

                          <ContextMenuContent className="w-44">
                            {task.status === 'scheduled' && (
                              <>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onEditTask(task) }, 0)}
                                >
                                  <Edit3 className="h-3.5 w-3.5 shrink-0" />
                                  编辑
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onCopyTask(task) }, 0)}
                                >
                                  <Copy className="h-3.5 w-3.5 shrink-0" />
                                  复制预约
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { openTimeline(task.id, 'overview') }, 0)}
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  查看投递时序
                                </ContextMenuItem>
                                <ContextMenuSeparator />
                                <ContextMenuItem
                                  className={CONTEXT_MENU_DANGER_ITEM_CLASS}
                                  onSelect={() => window.setTimeout(() => { onRequestCancelTask(task) }, 0)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  取消预约
                                </ContextMenuItem>
                              </>
                            )}

                            {task.status === 'sending' && (
                              <>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onCopyTask(task) }, 0)}
                                >
                                  <Copy className="h-3.5 w-3.5 shrink-0" />
                                  复制预约
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { openTimeline(task.id, 'overview') }, 0)}
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  查看投递时序
                                </ContextMenuItem>
                              </>
                            )}

                            {task.status === 'accepted' && (
                              <>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onCopyTask(task) }, 0)}
                                >
                                  <Copy className="h-3.5 w-3.5 shrink-0" />
                                  复制预约
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { openTimeline(task.id, 'overview') }, 0)}
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  查看投递时序
                                </ContextMenuItem>
                                {canRowRequeryImap && (
                                  <ContextMenuItem
                                    className="gap-2"
                                    disabled={isRowRequerying}
                                    onSelect={() => onRequeryImap(task)}
                                  >
                                    <RefreshCw
                                      className={cn(
                                        'h-3.5 w-3.5 shrink-0',
                                        isRowRequerying && 'animate-spin'
                                      )}
                                    />
                                    {isRowRequerying ? '查询中…' : '重查 IMAP'}
                                  </ContextMenuItem>
                                )}
                                <ContextMenuSeparator />
                                <ContextMenuItem
                                  className={CONTEXT_MENU_DANGER_ITEM_CLASS}
                                  onSelect={() => window.setTimeout(() => { onRequestDeleteTask(task) }, 0)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  删除
                                </ContextMenuItem>
                              </>
                            )}

                            {(task.status === 'failed' || task.status === 'missed') && (
                              <>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onCopyTask(task) }, 0)}
                                >
                                  <RefreshCw className="h-3.5 w-3.5 shrink-0" />
                                  重新预约
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() =>
                                    window.setTimeout(() => {
                                      openTimeline(
                                        task.id,
                                        task.status === 'failed' ? 'smtp' : 'overview'
                                      )
                                    }, 0)
                                  }
                                >
                                  {task.status === 'failed' ? (
                                    <Terminal className="h-3.5 w-3.5 shrink-0" />
                                  ) : (
                                    <Clock className="h-3.5 w-3.5 shrink-0" />
                                  )}
                                  {task.status === 'failed' ? '查看失败日志' : '查看投递时序'}
                                </ContextMenuItem>
                                <ContextMenuSeparator />
                                <ContextMenuItem
                                  className={CONTEXT_MENU_DANGER_ITEM_CLASS}
                                  onSelect={() => window.setTimeout(() => { onRequestDeleteTask(task) }, 0)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  删除
                                </ContextMenuItem>
                              </>
                            )}

                            {(task.status === 'uncertain' || task.status === 'cancelled') && (
                              <>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { onCopyTask(task) }, 0)}
                                >
                                  <Copy className="h-3.5 w-3.5 shrink-0" />
                                  复制预约
                                </ContextMenuItem>
                                <ContextMenuItem
                                  className="gap-2"
                                  onSelect={() => window.setTimeout(() => { openTimeline(task.id, 'overview') }, 0)}
                                >
                                  <Clock className="h-3.5 w-3.5 shrink-0" />
                                  查看投递时序
                                </ContextMenuItem>
                                <ContextMenuSeparator />
                                <ContextMenuItem
                                  className={CONTEXT_MENU_DANGER_ITEM_CLASS}
                                  onSelect={() => window.setTimeout(() => { onRequestDeleteTask(task) }, 0)}
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                  删除
                                </ContextMenuItem>
                              </>
                            )}
                          </ContextMenuContent>
                        </ContextMenu>
                      )
                    })}
                  </div>
                )}
              </ScrollArea>
          </>
        )}
        right={
          selectedTask ? (
            renderInspector(selectedTask)
          ) : (
            <WorkbenchDetailPlaceholder>
              选择左侧一条记录以查看邮件详情与投递时序
            </WorkbenchDetailPlaceholder>
          )
        }
      />

      <DeliveryTimelineDialog
        task={timelineTask}
        open={Boolean(timelineTask)}
        defaultTab={timelineDefaultTab}
        onOpenChange={(open) => {
          if (!open) setTimelineTaskId(null)
        }}
        recipientRecord={timelineRecipientRecord}
        onRequeryImap={onRequeryImap}
        isRequeryingImap={
          timelineTask ? Boolean(requeryingTaskIds[timelineTask.id]) : false
        }
        onGoEnableImap={(task) => {
          setTimelineTaskId(null)
          onGoEnableImap(task)
        }}
      />
    </div>
  )
}
