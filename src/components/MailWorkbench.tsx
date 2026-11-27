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
import {
  formatCountdown,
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
import type { MailTask, RecipientRecord, TaskStatus } from '@/types/dmail'

interface MailWorkbenchProps {
  mode: 'queue' | 'records'
  tasks: MailTask[]
  allTasks: MailTask[]
  recipients: RecipientRecord[]
  selectedTaskId: string | null
  onSelectTask: (id: string) => void
  searchQuery: string
  onSearchChange: (q: string) => void
  statusFilter: 'all' | TaskStatus
  onStatusFilterChange: (filter: 'all' | TaskStatus) => void
  nowMs: number
  onEditTask: (task: MailTask) => void
  onRequestCancelTask: (task: MailTask) => void
  onCopyTask: (task: MailTask) => void
  onRequeryImap: (task: MailTask) => void
  requeryingTaskIds: Record<string, boolean>
  onGoEnableImap: (task: MailTask) => void
  onOpenCompose: () => void
}

const FILTER_OPTIONS: Array<{ value: 'all' | TaskStatus; label: string }> = [
  { value: 'all', label: '全部' },
  { value: 'scheduled', label: '待发送' },
  { value: 'accepted', label: '已接受' },
  { value: 'missed', label: '已错过' },
  { value: 'uncertain', label: '结果待确认' },
  { value: 'failed', label: '发送失败' },
  { value: 'cancelled', label: '已取消' },
]

export function MailWorkbench({
  mode,
  tasks,
  allTasks,
  recipients,
  selectedTaskId,
  onSelectTask,
  searchQuery,
  onSearchChange,
  statusFilter,
  onStatusFilterChange,
  nowMs,
  onEditTask,
  onRequestCancelTask,
  onCopyTask,
  onRequeryImap,
  requeryingTaskIds,
  onGoEnableImap,
  onOpenCompose,
}: MailWorkbenchProps) {
  const [smtpLogOpen, setSmtpLogOpen] = React.useState(false)

  const recipientMap = React.useMemo(() => {
    const map = new Map<string, RecipientRecord>()
    for (const r of recipients) {
      map.set(normalizeEmail(r.email), r)
    }
    return map
  }, [recipients])

  const selectedTask = React.useMemo(() => {
    return (
      tasks.find((t) => t.id === selectedTaskId) ??
      allTasks.find(
        (t) =>
          t.id === selectedTaskId &&
          (mode === 'records' || t.status === 'scheduled' || t.status === 'sending')
      ) ??
      tasks[0] ??
      null
    )
  }, [tasks, allTasks, selectedTaskId, mode])

  // 切换选中记录时默认收起 SMTP 投递简录
  React.useEffect(() => {
    setSmtpLogOpen(false)
  }, [selectedTask?.id])

  const copyText = (value: string, label: string) => {
    if (navigator.clipboard?.writeText) {
      navigator.clipboard.writeText(value).catch(() => {})
    }
    toast.success(`已复制${label}`, { description: value })
  }

  const resolveRecipientImap = (task: MailTask) => {
    const profile = recipientMap.get(normalizeEmail(task.recipientEmail))
    const currentlyEnabled = profile?.imapEnabled ?? false
    return { profile, currentlyEnabled }
  }

  const renderRowMetric = (task: MailTask) => {
    if (task.status === 'scheduled') {
      const diff = getTaskBaseTimestamp(task) - nowMs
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

    const canRequeryImap =
      task.status === 'accepted' &&
      task.imapStatus !== 'found' &&
      currentlyEnabled

    const canEnableImap =
      task.status === 'accepted' &&
      task.imapStatus !== 'found' &&
      !currentlyEnabled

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
              : '收件人已启用 IMAP 追踪，点击「重查 IMAP」立即读取该封邮件的实到时间'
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

    return (
      <div className="flex h-full min-w-0 flex-col bg-surface">
        {/* Top Action Bar */}
        <div className="flex min-h-12 shrink-0 flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-border px-4 py-2">
          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
            <Badge variant={meta.badgeVariant} className="shrink-0 gap-1.5 px-2 py-1">
              <span className={cn('h-1.5 w-1.5 rounded-full', meta.dotClass)} />
              {meta.label}
            </Badge>
            <Badge
              variant="outline"
              className="shrink-0 text-[11px] font-normal text-muted-foreground"
            >
              {task.mode === 'scheduled' ? '定时预约' : '立即发送'}
            </Badge>
            {isSmtpRelay ? (
              <Badge
                variant="outline"
                className="shrink-0 tabular-mono text-[10px] font-normal text-muted-foreground"
              >
                认证 SMTP · {task.smtpHost || '中继'}:{smtpPortResolved}
              </Badge>
            ) : (
              overrideText && (
                <Badge
                  variant="outline"
                  className="shrink-0 tabular-mono text-[10px] font-normal text-muted-foreground"
                >
                  直投 {overrideText}
                </Badge>
              )
            )}
            {task.status === 'scheduled' && (
              <span className="inline-flex shrink-0 items-center gap-1 whitespace-nowrap tabular-mono text-[11px] text-cobalt">
                <Clock className="h-3 w-3 shrink-0" />
                距触发 {formatCountdown(baseTs - nowMs)}
              </span>
            )}
          </div>

          <div className="flex min-w-0 flex-wrap items-center gap-1.5">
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
                  className="text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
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
              复制为新预约
            </Button>
          </div>
        </div>

        {/* Detail Scroll Content */}
        <ScrollArea className="min-h-0 flex-1">
          <div className="w-full min-w-0 space-y-4 px-4 py-4 sm:px-5 sm:py-5">
            {/* Subject & Envelope Summary */}
            <div className="min-w-0">
              <div className="truncate text-[10px] font-semibold uppercase tracking-[0.14em] text-muted-foreground">
                恒定时序检验台 · {task.id.toUpperCase()}
              </div>
              <h2 className="mt-1 select-text break-words text-[16px] font-semibold leading-snug tracking-tight text-foreground sm:text-[17px]">
                {task.subject}
              </h2>
            </div>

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

            {/* Precision Metrics Header Strip */}
            <div className="grid grid-cols-[repeat(auto-fit,minmax(148px,1fr))] gap-px overflow-hidden rounded-md border border-border bg-border">
              <div className="min-w-0 bg-muted/30 px-3.5 py-3">
                <div className="text-[11px] text-muted-foreground">
                  触发精度（开始调用 SMTP）
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
                  {typeof triggerDriftMs === 'number' ? (
                    <>
                      <span className="tabular-mono text-[15px] font-semibold text-foreground">
                        {formatSignedMs(triggerDriftMs)}
                      </span>
                      <Badge
                        variant={triggerOk ? 'success' : 'warning'}
                        className="text-[10px]"
                      >
                        {triggerOk ? '≤100ms 达标' : '超出 100ms'}
                      </Badge>
                    </>
                  ) : task.mode === 'immediate' && task.status === 'accepted' ? (
                    <span className="tabular-mono text-[14px] font-medium text-foreground">
                      立即触发
                    </span>
                  ) : (
                    <span className="tabular-mono text-[14px] text-muted-foreground">
                      {task.status === 'scheduled' ? '待触发' : '—'}
                    </span>
                  )}
                </div>
              </div>

              <div className="min-w-0 bg-muted/30 px-3.5 py-3">
                <div className="text-[11px] text-muted-foreground">
                  实到偏差（IMAP 秒级）
                </div>
                <div className="mt-1 flex flex-wrap items-baseline gap-1.5">
                  {task.imapStatus === 'found' &&
                  typeof arrivalDriftSec === 'number' ? (
                    <>
                      <span className="tabular-mono text-[15px] font-semibold text-foreground">
                        {formatSignedSec(arrivalDriftSec)}
                      </span>
                      <Badge variant="cobalt" className="text-[10px]">
                        已核验
                      </Badge>
                      {imapFolderLabel && (
                        <Badge
                          variant="outline"
                          title={task.imapFolder}
                          className="tabular-mono text-[10px]"
                        >
                          {imapFolderLabel}
                        </Badge>
                      )}
                    </>
                  ) : task.imapStatus === 'polling' ? (
                    <span className="inline-flex items-center gap-1.5 text-[12px] font-medium text-cobalt">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      轮询中（60s）
                    </span>
                  ) : (
                    <>
                      <span className="tabular-mono text-[14px] font-medium text-muted-foreground">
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
                          : task.status === 'scheduled'
                            ? currentlyEnabled
                              ? '发信后回查'
                              : '未启用 IMAP'
                            : '无实到数据'}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            {/* 4-Node Precision Timeline */}
            <section className="min-w-0 overflow-hidden rounded-md border border-border bg-surface">
              <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 border-b border-border px-3.5 py-2.5">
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
                      title: task.mode === 'scheduled' ? '预约时刻' : '立即提交时刻',
                      time: formatDateTimeMs(baseTs),
                      timeBadge: null as React.ReactNode,
                      state: 'done' as const,
                      sub:
                        task.mode === 'scheduled'
                          ? '毫秒级目标触发点 · 本机时钟基准'
                          : '用户手动触发立即发送',
                      subNote: null as string | null,
                      subIcon: null as React.ReactNode,
                      extra: null as React.ReactNode,
                    },
                    {
                      num: '02',
                      title: '本机开始调用 SMTP',
                      time: task.startedAt ? formatDateTimeMs(task.startedAt) : '—',
                      timeBadge: null as React.ReactNode,
                      state: task.startedAt ? ('done' as const) : ('pending' as const),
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
                      subNote: null as string | null,
                      subIcon: null as React.ReactNode,
                      extra: null as React.ReactNode,
                    },
                    {
                      num: '03',
                      title: isSmtpRelay ? '中继 SMTP 已受理' : '目标服务器已接收',
                      time: task.smtpAcceptedAt
                        ? formatDateTimeMs(task.smtpAcceptedAt)
                        : task.status === 'failed'
                          ? '失败'
                          : task.status === 'uncertain'
                            ? '待确认'
                            : '—',
                      timeBadge: null as React.ReactNode,
                      state: node03State,
                      sub: node03SubText,
                      subNote:
                        task.smtpAcceptedAt && isSmtpRelay
                          ? '已交由上游服务器转发至收件箱'
                          : null,
                      subIcon: null as React.ReactNode,
                      extra: null as React.ReactNode,
                    },
                    {
                      num: '04',
                      title: '收件邮箱实到 (IMAP INTERNALDATE)',
                      time:
                        task.imapStatus === 'found' &&
                        typeof task.imapReceivedAt === 'number'
                          ? formatDateTimeSec(task.imapReceivedAt)
                          : task.imapStatus === 'polling'
                            ? '轮询中…'
                            : '未知',
                      timeBadge:
                        task.imapStatus === 'found' && imapFolderLabel ? (
                          <Badge
                            variant="outline"
                            title={task.imapFolder}
                            className="inline-flex shrink-0 items-center gap-1 px-1.5 py-0 tabular-mono text-[10px]"
                          >
                            <FolderOpen className="h-2.5 w-2.5 text-cobalt" />
                            {imapFolderLabel}
                          </Badge>
                        ) : null,
                      state:
                        task.imapStatus === 'found' &&
                        typeof task.imapReceivedAt === 'number'
                          ? ('done' as const)
                          : ('pending' as const),
                      sub: imapReasonText,
                      subNote: null as string | null,
                      subIcon:
                        task.imapStatus === 'polling' ? (
                          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-cobalt" />
                        ) : null,
                      extra:
                        canRequeryImap ? (
                          <button
                            type="button"
                            disabled={isRequerying}
                            onClick={() => onRequeryImap(task)}
                            className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cobalt hover:underline disabled:opacity-50"
                          >
                            <RefreshCw
                              className={cn('h-3 w-3', isRequerying && 'animate-spin')}
                            />
                            {isRequerying ? '正在查询 IMAP…' : '立即重查 IMAP'}
                          </button>
                        ) : canEnableImap ? (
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
                    className={cn('relative flex min-w-0 gap-3', index < arr.length - 1 && 'pb-5')}
                  >
                    {index < arr.length - 1 && (
                      <span
                        className={cn(
                          'absolute left-[13px] top-7 bottom-0 w-px',
                          node.state === 'done'
                            ? 'bg-border'
                            : node.state === 'failed'
                              ? 'bg-red-500/25'
                              : node.state === 'uncertain'
                                ? 'bg-amber-500/25'
                                : 'bg-border/60'
                        )}
                      />
                    )}
                    <div
                      className={cn(
                        'z-10 flex h-7 w-7 shrink-0 items-center justify-center rounded-full border tabular-mono text-[10px] font-semibold',
                        node.state === 'done'
                          ? 'border-cobalt/40 bg-blue-500/10 text-cobalt'
                          : node.state === 'failed'
                            ? 'border-red-500/45 bg-red-500/10 text-red-600 dark:text-red-400'
                            : node.state === 'uncertain'
                              ? 'border-amber-500/45 bg-amber-500/10 text-amber-700 dark:text-amber-400'
                              : 'border-border bg-surface text-muted-foreground'
                      )}
                    >
                      {node.num}
                    </div>
                    <div className="min-w-0 flex-1 pt-0.5">
                      <div className="flex flex-wrap items-baseline justify-between gap-x-2 gap-y-1">
                        <span className="break-words text-xs font-medium text-foreground">
                          {node.title}
                        </span>
                        <span className="flex flex-wrap items-center gap-1.5">
                          {node.timeBadge}
                          <span
                            className={cn(
                              'select-text break-all tabular-mono text-xs',
                              node.state === 'done'
                                ? 'font-medium text-foreground'
                                : node.state === 'failed'
                                  ? 'font-medium text-red-600 dark:text-red-400'
                                  : node.state === 'uncertain'
                                    ? 'font-medium text-amber-700 dark:text-amber-400'
                                    : 'text-muted-foreground'
                            )}
                          >
                            {node.time}
                          </span>
                        </span>
                      </div>
                      <div
                        className={cn(
                          'mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px]',
                          node.state === 'failed'
                            ? 'text-red-600/90 dark:text-red-400/90'
                            : node.state === 'uncertain'
                              ? 'text-amber-700/90 dark:text-amber-400/90'
                              : 'text-muted-foreground'
                        )}
                      >
                        <span className="inline-flex min-w-0 items-center gap-1.5 break-words">
                          {node.subIcon}
                          <span className="min-w-0 break-words">{node.sub}</span>
                        </span>
                        {node.extra}
                      </div>
                      {node.subNote && (
                        <div className="mt-0.5 text-[10px] text-muted-foreground/80">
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
                    className="flex w-full min-w-0 items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/40"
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
                  <div className="overflow-x-auto border-t border-border bg-muted/35 px-3.5 py-3 space-y-2.5">
                    <div className="min-w-0 select-text space-y-1 tabular-mono text-[11px]">
                      <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2">
                        <span className="text-muted-foreground">Message-ID</span>
                        <span className="min-w-0 break-all text-foreground">
                          {task.messageId}
                        </span>
                      </div>
                      <div className="grid grid-cols-[72px_minmax(0,1fr)] gap-x-2">
                        <span className="text-muted-foreground">投递路由</span>
                        <span className="min-w-0 break-words text-foreground">
                          {smtpRouteText
                            ? smtpRouteText
                            : overrideText
                              ? `直投覆盖 ${overrideText}${
                                  task.allowInvalidTls ? '（忽略自签名 TLS）' : ''
                                }`
                              : '内置直投引擎（Direct MX）'}
                        </span>
                      </div>
                    </div>

                    {task.smtpTranscript.length > 0 ? (
                      <div className="space-y-1.5 border-t border-border/70 pt-2.5 select-text tabular-mono text-[11px]">
                        {task.smtpTranscript.map((entry, idx) => {
                          const stageLabel = formatSmtpStageLabel(entry.stage)
                          return (
                            <div
                              key={`${entry.stage}-${idx}`}
                              className="rounded border border-border/70 bg-surface/80 px-2.5 py-1.5"
                            >
                              <div className="flex flex-wrap items-center justify-between gap-2">
                                <span className="inline-flex flex-wrap items-center gap-1.5 font-sans font-medium text-foreground">
                                  <span>{stageLabel}</span>
                                  {stageLabel !== entry.stage && (
                                    <span className="tabular-mono text-[10px] font-normal text-muted-foreground">
                                      · {entry.stage}
                                    </span>
                                  )}
                                </span>
                                <span
                                  className={cn(
                                    'text-[10px]',
                                    entry.ok
                                      ? 'text-emerald-700 dark:text-emerald-400'
                                      : 'text-red-600 dark:text-red-400'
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
                                    : 'text-red-600 dark:text-red-400'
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

            {/* Sender & Recipient with Copy */}
            <section className="min-w-0 overflow-hidden rounded-md border border-border divide-y divide-border text-xs">
              <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
                  <span className="w-11 shrink-0 text-muted-foreground">发件人</span>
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

              <div className="flex min-w-0 items-center justify-between gap-2 px-3.5 py-2.5">
                <div className="flex min-w-0 flex-1 items-baseline gap-2.5">
                  <span className="w-11 shrink-0 text-muted-foreground">收件人</span>
                  <div className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1 select-text">
                    {profile?.label || task.recipientLabel ? (
                      <span className="break-words font-medium text-foreground">
                        {profile?.label || task.recipientLabel}
                      </span>
                    ) : null}
                    <span className="break-all tabular-mono text-muted-foreground">
                      {task.recipientEmail}
                    </span>
                    <Badge
                      variant={currentlyEnabled ? 'cobalt' : 'secondary'}
                      className="shrink-0 text-[10px]"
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
            </section>

            {/* Email Body */}
            <section className="min-w-0 overflow-hidden rounded-md border border-border">
              <div className="flex items-center justify-between border-b border-border px-3.5 py-2 text-[11px] text-muted-foreground">
                <span>邮件正文</span>
                <span>可选中复制</span>
              </div>
              <div className="select-text whitespace-pre-wrap break-words px-3.5 py-3.5 text-[13px] leading-7 text-foreground/95">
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
      <header className="flex h-12 shrink-0 items-center justify-between gap-3 border-b border-border px-5">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="shrink-0 text-[14px] font-semibold tracking-tight text-foreground">
            {mode === 'queue' ? '待发队列' : '全部记录'}
          </h1>
          <span className="truncate text-xs text-muted-foreground">
            {mode === 'queue'
              ? '到点 0–100 ms 内自动触发发送（支持认证 SMTP 与本机直投）'
              : '全部预约与历史投递时序记录（除待发送外均不可变）'}
          </span>
        </div>
        <span className="shrink-0 tabular-mono text-[11px] text-muted-foreground">
          {tasks.length} 条记录
        </span>
      </header>

      {/* Resizable Master-Detail Split */}
      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="horizontal" autoSaveId={`dmail-split-${mode}`}>
          {/* Left Master List */}
          <ResizablePanel defaultSize={40} minSize={26} maxSize={58} className="min-w-0">
            <div className="flex h-full flex-col bg-background/50">
              {/* Search & Status Filters */}
              <div className="shrink-0 space-y-2 border-b border-border px-3.5 py-2.5">
                <div className="relative">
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

                {mode === 'records' && (
                  <div className="flex flex-wrap items-center gap-1">
                    {FILTER_OPTIONS.map((opt) => {
                      const active = statusFilter === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => onStatusFilterChange(opt.value)}
                          className={cn(
                            'rounded px-2 py-0.5 text-[11px] font-medium transition-colors',
                            active
                              ? 'bg-primary text-primary-foreground'
                              : 'text-muted-foreground hover:bg-accent hover:text-foreground'
                          )}
                        >
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                )}
              </div>

              {/* Task Rows */}
              <ScrollArea className="min-h-0 flex-1">
                {tasks.length === 0 ? (
                  <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                    <Inbox className="h-7 w-7 text-muted-foreground/50" />
                    <p className="mt-3 text-xs font-medium text-foreground">
                      {mode === 'queue' ? '当前待发队列为空' : '没有匹配的记录'}
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      {mode === 'queue'
                        ? '按 Ctrl+N 新建定时预约或立即发送邮件'
                        : '尝试清空搜索关键词或切换状态筛选'}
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
                  <div className="divide-y divide-border/60">
                    {tasks.map((task) => {
                      const isSelected = selectedTask?.id === task.id
                      const meta = STATUS_META[task.status]
                      const { currentlyEnabled } = resolveRecipientImap(task)
                      const routeLabel = `${task.senderEmail} → ${task.recipientEmail}`
                      const baseTs = getTaskBaseTimestamp(task)

                      return (
                        <div
                          key={task.id}
                          role="button"
                          tabIndex={0}
                          onClick={() => onSelectTask(task.id)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault()
                              onSelectTask(task.id)
                            }
                          }}
                          className={cn(
                            'relative cursor-pointer px-4 py-3 text-left transition-colors outline-none focus-visible:bg-accent/70',
                            isSelected
                              ? 'bg-blue-500/[0.055] dark:bg-blue-400/[0.08]'
                              : 'hover:bg-accent/55'
                          )}
                        >
                          {isSelected && (
                            <span className="absolute inset-y-0 left-0 w-[2px] bg-cobalt" />
                          )}

                          {/* Line 1: Status dot + Subject (Tooltip) + Core Metric */}
                          <div className="flex items-center gap-2">
                            <span
                              className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClass)}
                            />
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="min-w-0 flex-1 truncate text-[13px] font-medium text-foreground">
                                  {task.subject}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="top" align="start" className="max-w-sm">
                                {task.subject}
                              </TooltipContent>
                            </Tooltip>
                            {renderRowMetric(task)}
                          </div>

                          {/* Line 2: From -> To (Tooltip) + IMAP mini tag */}
                          <div className="mt-1.5 flex items-center justify-between gap-2 pl-3.5">
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <span className="min-w-0 flex-1 truncate tabular-mono text-[11px] text-muted-foreground">
                                  {routeLabel}
                                </span>
                              </TooltipTrigger>
                              <TooltipContent side="bottom" align="start">
                                {routeLabel}
                              </TooltipContent>
                            </Tooltip>

                            <div className="flex shrink-0 items-center gap-1">
                              {task.clockJumpDetected && (
                                <span
                                  title="检测到时钟跳变"
                                  className="rounded border border-amber-500/35 bg-amber-500/10 px-1 py-px text-[9px] font-medium text-amber-700 dark:text-amber-400"
                                >
                                  时钟跳变
                                </span>
                              )}
                              {currentlyEnabled && (
                                <span className="rounded border border-blue-500/25 bg-blue-500/10 px-1 py-px text-[9px] font-medium text-cobalt">
                                  IMAP
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Line 3: Scheduled Timestamp */}
                          <div className="mt-1 flex items-center justify-between pl-3.5 tabular-mono text-[10px] text-muted-foreground/85">
                            <span>{formatDateTimeMs(baseTs)}</span>
                            <span>{task.mode === 'immediate' ? '立即' : '定时'}</span>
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
                选择左侧一条记录以查看完整四节点时序与投递详情
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
