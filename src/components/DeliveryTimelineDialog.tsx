import * as React from 'react'
import {
  AlertTriangle,
  Check,
  Clock,
  Copy,
  FolderOpen,
  Loader2,
  RefreshCw,
  Terminal,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import {
  formatCountdown,
  formatDateTimeMs,
  formatDateTimeSec,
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
  STATUS_META,
  summarizeSmtpTiming,
  wasSmtpPreconnected,
} from '@/lib/dmail-utils'
import { maskEmail, maskSubject, maskTextEmails, usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { MailTask, RecipientRecord } from '@/types/dmail'

export interface DeliveryTimelineDialogProps {
  task: MailTask | null
  open: boolean
  onOpenChange: (open: boolean) => void
  recipientRecord?: RecipientRecord
  onRequeryImap?: (task: MailTask) => void
  isRequeryingImap?: boolean
  onGoEnableImap?: (task: MailTask) => void
  defaultTab?: 'overview' | 'smtp'
}

type TimelineTab = 'overview' | 'smtp'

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

const DRIFT_TEXT_CLASS: Record<DriftTone, string> = {
  excellent: 'text-emerald-600 dark:text-emerald-400',
  moderate: 'text-amber-600 dark:text-amber-400',
  high: 'text-red-600 dark:text-red-400',
}

const STATUS_PILL_CLASS: Record<MailTask['status'], string> = {
  accepted:
    'bg-emerald-50/90 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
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
    'bg-zinc-100 text-zinc-600 dark:bg-white/[0.08] dark:text-zinc-300',
}

const SUBTLE_TAG_CLASS =
  'inline-flex shrink-0 items-center gap-1 whitespace-nowrap rounded-[5px] bg-zinc-100/90 px-1.5 py-0.5 text-[10px] font-medium leading-none text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300'

function RibbonDivider() {
  return (
    <span
      aria-hidden="true"
      className="h-3 w-px shrink-0 bg-border/90"
    />
  )
}

export function DeliveryTimelineDialog({
  task,
  open,
  onOpenChange,
  recipientRecord,
  onRequeryImap,
  isRequeryingImap = false,
  onGoEnableImap,
  defaultTab = 'overview',
}: DeliveryTimelineDialogProps) {
  const { privacyMode } = usePrivacy()
  const nowMs = useNow(1000, open && task?.status === 'scheduled')
  const [copiedKey, setCopiedKey] = React.useState<string | null>(null)
  const copyTimerRef = React.useRef<number | null>(null)
  const hasLogs = (task?.smtpTranscript.length ?? 0) > 0
  const hasLogsRef = React.useRef(hasLogs)
  hasLogsRef.current = hasLogs
  const [activeTab, setActiveTab] = React.useState<TimelineTab>(() =>
    hasLogs && defaultTab === 'smtp' ? 'smtp' : 'overview'
  )

  React.useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current)
      }
    }
  }, [])

  React.useEffect(() => {
    if (!open) {
      setCopiedKey(null)
    }
  }, [open])

  React.useEffect(() => {
    if (open) {
      setActiveTab(
        hasLogsRef.current && defaultTab === 'smtp' ? 'smtp' : 'overview'
      )
    }
  }, [open, task?.id, defaultTab])

  const handleCopy = React.useCallback(
    async (key: string, text: string, label: string) => {
      if (!text) return
      try {
        await navigator.clipboard.writeText(text)
        setCopiedKey(key)
        toast.success(`已复制${label}`)
        if (copyTimerRef.current !== null) {
          window.clearTimeout(copyTimerRef.current)
        }
        copyTimerRef.current = window.setTimeout(() => {
          setCopiedKey((prev) => (prev === key ? null : prev))
        }, 1500)
      } catch {
        toast.error(`复制${label}失败，请重试`)
      }
    },
    []
  )

  if (!task) {
    return null
  }

  const meta = STATUS_META[task.status]
  const baseTs = getTaskBaseTimestamp(task)
  const triggerDriftMs = getTaskTriggerDriftMs(task)
  const smtpDurationMs = getTaskSmtpDurationMs(task)
  const arrivalDriftSec = getTaskArrivalDriftSec(task)

  const currentlyEnabled = Boolean(
    recipientRecord?.imapEnabled && recipientRecord.imapHost?.trim()
  )
  const hasActualArrival =
    task.imapStatus === 'found' && typeof task.imapReceivedAt === 'number'
  const canRequeryImap =
    task.status === 'accepted' &&
    task.imapStatus !== 'found' &&
    currentlyEnabled &&
    Boolean(onRequeryImap)
  const canEnableImap =
    (task.status === 'accepted' || task.status === 'scheduled') &&
    task.imapStatus !== 'found' &&
    !currentlyEnabled &&
    Boolean(onGoEnableImap)

  const triggerOk =
    typeof triggerDriftMs === 'number' &&
    triggerDriftMs >= 0 &&
    triggerDriftMs <= 100

  const smtpHost = task.smtpHost.trim()
  const smtpRouteDisplay = smtpHost
    ? `${smtpHost}:${task.smtpPort} · ${formatSmtpSecurityLabel(task.smtpSecurity)}${
        task.smtpAllowInvalidTls ? ' · 忽略自签名 TLS' : ''
      }`
    : '路由未记录'

  const shortTaskId =
    task.id.length > 12
      ? task.id.slice(0, 8).toUpperCase()
      : task.id.toUpperCase()

  const maskedSubject = task.subject.trim()
    ? maskSubject(task.subject, privacyMode)
    : '（无主题）'
  const maskedMessageId = maskTextEmails(task.messageId, privacyMode)
  const maskedSenderEmail = maskEmail(task.senderEmail, privacyMode)

  const ackResponse = getSmtpAckResponse(task.smtpTranscript)
  const smtpTiming = summarizeSmtpTiming(task.smtpTranscript)
  const smtpPreconnected = wasSmtpPreconnected(task.smtpTranscript)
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
        const stageLabel = formatSmtpStageLabel(effectiveStage)
        return `${stageLabel}：${safeReason}`
      }
      return safeReason
    }
    if (effectiveStage) {
      return `${formatSmtpStageLabel(effectiveStage)}阶段异常中断`
    }
    if (task.status === 'missed') {
      return '超出迟到宽限阈值，未自动补发'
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

  const imapTransitNote = (() => {
    if (
      !hasActualArrival ||
      typeof task.imapReceivedAt !== 'number' ||
      typeof task.smtpAcceptedAt !== 'number'
    ) {
      return null
    }
    const transitSec =
      Math.floor(task.imapReceivedAt / 1000) -
      Math.floor(task.smtpAcceptedAt / 1000)
    if (transitSec > 0) return `受理至入箱 +${transitSec} s`
    if (transitSec === 0) return '与受理同秒入箱'
    return `受理至入箱 ${transitSec} s（受双方时钟差影响）`
  })()

  const imapNodeSubText = (() => {
    if (hasActualArrival && typeof task.imapReceivedAt === 'number') {
      const hostNote = recipientRecord?.imapHost
        ? ` · ${recipientRecord.imapHost}`
        : ''
      const base = `IMAP INTERNALDATE（秒级${hostNote}）`
      return imapTransitNote ? `${base} · ${imapTransitNote}` : base
    }
    if (task.status === 'sending') {
      return '等待发件 SMTP 最终受理后自动开始回查'
    }
    if (task.status === 'accepted') {
      if (task.imapStatus === 'polling') {
        return '正在自动轮询收件箱实到时间（60s）…'
      }
      if (isRequeryingImap) {
        return '正在连接收件人 IMAP 服务器检索匹配邮件…'
      }
      if (currentlyEnabled) {
        return task.imapReason && task.imapStatus !== 'not_configured'
          ? maskTextEmails(task.imapReason, privacyMode)
          : '已启用 IMAP 追踪，可点击右侧按钮立即重查实到时间'
      }
      return (
        (task.imapReason ? maskTextEmails(task.imapReason, privacyMode) : '') ||
        '该收件人未启用 IMAP 追踪，发信已完成但实到时间未知'
      )
    }
    return (
      (task.imapReason ? maskTextEmails(task.imapReason, privacyMode) : '') ||
      '未完成有效投递，无收件箱实到记录'
    )
  })()

  const node03State: 'done' | 'failed' | 'uncertain' | 'pending' =
    task.smtpAcceptedAt
      ? 'done'
      : task.status === 'failed'
        ? 'failed'
        : task.status === 'uncertain'
          ? 'uncertain'
          : 'pending'

  const node03SubText = (() => {
    if (task.smtpAcceptedAt) {
      if (smtpTiming) {
        return `连接/TLS ${smtpTiming.connectMs} ms · 认证 ${smtpTiming.authMs} ms · 提交 ${smtpTiming.deliverMs} ms`
      }
      return `投递耗时 ${smtpDurationMs ?? 0} ms`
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

  const emptyTranscriptNote = (() => {
    if (task.status === 'sending') {
      return '正在建立认证 SMTP 会话，日志将在阶段完成后记录。'
    }
    if (task.status === 'cancelled') {
      return '任务已在触发前取消，未发起 SMTP 连接。'
    }
    if (task.status === 'missed') {
      return '任务已超出迟到宽限阈值且未自动补发，未发起 SMTP 连接。'
    }
    return '本次记录未产生 SMTP 会话日志（可能尚未进入投递阶段或连接前已中断）。'
  })()

  const buildCopyableTranscript = () => {
    const headerLines = [
      `Task ID: ${task.id}`,
      `Message-ID: ${maskedMessageId}`,
      `Route: ${smtpRouteDisplay}`,
      '---',
    ]
    const entryLines = task.smtpTranscript.map((entry, idx) => {
      const num = String(idx + 1).padStart(2, '0')
      const stageLabel = formatSmtpStageLabel(entry.stage)
      const stageName =
        stageLabel !== entry.stage
          ? `${stageLabel} (${entry.stage})`
          : entry.stage
      const status = entry.ok ? 'OK' : 'ERR'
      const lines = [`[${num}] ${stageName} [${status} · ${entry.durationMs} ms]`]
      if (entry.command) {
        lines.push(`  > ${maskTextEmails(entry.command, privacyMode)}`)
      }
      lines.push(`  < ${maskTextEmails(entry.response, privacyMode)}`)
      return lines.join('\n')
    })
    return [...headerLines, ...entryLines].join('\n')
  }

  const timelineNodes = [
    {
      num: '01',
      title: task.mode === 'scheduled' ? '预约时刻' : '立即提交时刻',
      time: formatDateTimeMs(baseTs),
      state: 'done' as const,
      sub:
        task.mode === 'scheduled'
          ? '毫秒级目标触发点 · 本机时钟基准'
          : '手动触发立即发送',
      ack: null as string | null,
      badge: null as React.ReactNode,
      icon: null as React.ReactNode,
      action: null as React.ReactNode,
    },
    {
      num: '02',
      title: '开始提交认证 SMTP',
      time: task.startedAt ? formatDateTimeMs(task.startedAt) : '—',
      state: task.startedAt ? ('done' as const) : ('pending' as const),
      sub:
        typeof triggerDriftMs === 'number'
          ? `触发偏差 ${formatSignedMs(triggerDriftMs)} · ${
              triggerOk ? '≤100 ms 达标' : '超出 100 ms'
            }`
          : task.startedAt
            ? '已进入认证 SMTP 提交流程'
            : '未到达调用阶段',
      ack: null as string | null,
      badge: null as React.ReactNode,
      icon: null as React.ReactNode,
      action: null as React.ReactNode,
    },
    {
      num: '03',
      title:
        task.status === 'failed'
          ? '发件 SMTP 投递失败'
          : '发件 SMTP 已受理',
      time: task.smtpAcceptedAt
        ? formatDateTimeMs(task.smtpAcceptedAt)
        : task.status === 'failed'
          ? '失败'
          : task.status === 'uncertain'
            ? '待确认'
            : '—',
      state: node03State,
      sub: node03SubText,
      ack:
        task.smtpAcceptedAt && ackResponse
          ? maskTextEmails(ackResponse, privacyMode)
          : null,
      badge: smtpPreconnected ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className={SUBTLE_TAG_CLASS}>
              <Zap className="h-2.5 w-2.5 shrink-0 text-cobalt" />
              已预热
            </span>
          </TooltipTrigger>
          <TooltipContent>
            已命中 SMTP 提前建连预热，省去到点握手与认证耗时
          </TooltipContent>
        </Tooltip>
      ) : null,
      icon: null as React.ReactNode,
      action: null as React.ReactNode,
    },
    {
      num: '04',
      title: '收件箱实到时间',
      time:
        hasActualArrival && typeof task.imapReceivedAt === 'number'
          ? formatDateTimeSec(task.imapReceivedAt)
          : task.imapStatus === 'polling'
            ? '轮询中…'
            : '未知',
      alignMsPlaceholder:
        hasActualArrival && typeof task.imapReceivedAt === 'number',
      state: hasActualArrival ? ('done' as const) : ('pending' as const),
      sub: imapNodeSubText,
      ack: null as string | null,
      badge:
        hasActualArrival && imapFolderLabel ? (
          <span title={task.imapFolder} className={SUBTLE_TAG_CLASS}>
            <FolderOpen className="h-2.5 w-2.5 shrink-0 text-muted-foreground" />
            {imapFolderLabel}
          </span>
        ) : null,
      icon:
        task.imapStatus === 'polling' || isRequeryingImap ? (
          <Loader2 className="h-3 w-3 shrink-0 animate-spin text-cobalt" />
        ) : null,
      action: canRequeryImap ? (
        <Button
          type="button"
          variant="outline"
          size="sm"
          disabled={isRequeryingImap}
          onClick={() => onRequeryImap?.(task)}
          className="h-6 gap-1 rounded-[5px] px-2 text-[11px] font-medium"
        >
          <RefreshCw
            className={cn(
              'h-3 w-3 shrink-0',
              isRequeryingImap && 'animate-spin'
            )}
          />
          {isRequeryingImap ? '查询中' : '重查 IMAP'}
        </Button>
      ) : canEnableImap ? (
        <button
          type="button"
          onClick={() => onGoEnableImap?.(task)}
          className="inline-flex shrink-0 items-center gap-1 text-[11px] font-medium text-cobalt transition-colors hover:underline"
        >
          启用 IMAP 追踪
        </button>
      ) : null,
    },
  ]

  const showTabs =
    task.status !== 'scheduled' || task.smtpTranscript.length > 0

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent
        className={cn(
          'flex max-h-[85vh] max-w-[660px] flex-col gap-0 overflow-hidden p-0',
          showTabs && 'h-[508px]'
        )}
      >
        <Tabs
          value={showTabs ? activeTab : 'overview'}
          onValueChange={(value) => setActiveTab(value as TimelineTab)}
          className="flex min-h-0 flex-1 flex-col overflow-hidden"
        >
          {/* Fixed Precision Header */}
          <DialogHeader
            className={cn(
              'shrink-0 space-y-2.5 border-b border-border bg-panel/60 px-6 pt-4 dark:bg-white/[0.02]',
              showTabs ? 'pb-3' : 'pb-3.5'
            )}
          >
          {/* Row 1: Status Pill + Subject */}
          <div className="flex min-w-0 items-center gap-2.5 pr-8">
            <span
              className={cn(
                'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 text-[11px] font-medium leading-tight',
                STATUS_PILL_CLASS[task.status]
              )}
            >
              <span
                aria-hidden="true"
                className={cn('h-1.5 w-1.5 shrink-0 rounded-full', meta.dotClass)}
              />
              {meta.label}
            </span>
            <DialogTitle
              title={maskedSubject}
              className="min-w-0 flex-1 truncate text-[14px] font-semibold leading-snug tracking-tight text-foreground"
            >
              {maskedSubject}
            </DialogTitle>
          </div>

          <DialogDescription className="sr-only">
            投递时序详情、技术元数据与认证 SMTP 投递简录
          </DialogDescription>

          {/* Row 2: Single-line Key Telemetry Ribbon */}
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[11.5px] leading-none">
            {task.status === 'accepted' && (
              <>
                <span className="inline-flex items-baseline gap-1.5">
                  {hasActualArrival && typeof arrivalDriftSec === 'number' ? (
                    <>
                      <span className="text-muted-foreground">实到偏差</span>
                      <span
                        className={cn(
                          'tabular-nums font-semibold',
                          DRIFT_TEXT_CLASS[getDriftTone('sec', arrivalDriftSec)]
                        )}
                      >
                        {formatSignedSec(arrivalDriftSec).replace(/\s+/g, '')}
                      </span>
                    </>
                  ) : (
                    <span className="font-medium text-emerald-600 dark:text-emerald-400">
                      发件已受理
                    </span>
                  )}
                </span>

                <RibbonDivider />

                <span className="inline-flex items-baseline gap-1.5">
                  {typeof triggerDriftMs === 'number' ? (
                    <>
                      <span className="text-muted-foreground">触发精度</span>
                      <span
                        className={cn(
                          'tabular-nums font-semibold',
                          DRIFT_TEXT_CLASS[getDriftTone('ms', triggerDriftMs)]
                        )}
                      >
                        {formatSignedMs(triggerDriftMs)}
                      </span>
                    </>
                  ) : (
                    <>
                      <span className="text-muted-foreground">触发方式</span>
                      <span className="font-medium text-foreground">
                        立即触发
                      </span>
                    </>
                  )}
                </span>

                {typeof smtpDurationMs === 'number' && (
                  <>
                    <RibbonDivider />
                    <span className="inline-flex items-baseline gap-1.5">
                      <span className="text-muted-foreground">SMTP 耗时</span>
                      <span className="tabular-nums font-semibold text-foreground">
                        {smtpDurationMs} ms
                      </span>
                    </span>
                  </>
                )}
              </>
            )}

            {task.status === 'scheduled' && (
              <>
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">距触发</span>
                  <span className="tabular-nums font-semibold text-cobalt">
                    {formatCountdown(baseTs - nowMs)}
                  </span>
                </span>

                <RibbonDivider />

                <span className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">目标</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatDateTimeMs(baseTs)}
                  </span>
                </span>

                <RibbonDivider />

                <span className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">IMAP</span>
                  <span
                    className={cn(
                      'font-medium',
                      currentlyEnabled
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-muted-foreground'
                    )}
                  >
                    {currentlyEnabled ? '已就绪' : '未启用'}
                  </span>
                </span>
              </>
            )}

            {task.status === 'sending' && (
              <>
                <span className="inline-flex items-center gap-1.5 font-medium text-cobalt">
                  <Loader2 className="h-3 w-3 animate-spin" />
                  正在经认证 SMTP 投递…
                </span>
                <RibbonDivider />
                <span className="inline-flex items-baseline gap-1.5">
                  <span className="text-muted-foreground">基准时刻</span>
                  <span className="tabular-nums font-medium text-foreground">
                    {formatDateTimeMs(baseTs)}
                  </span>
                </span>
              </>
            )}

            {(task.status === 'failed' ||
              task.status === 'missed' ||
              task.status === 'uncertain' ||
              task.status === 'cancelled') && (
              <span
                className={cn(
                  'min-w-0 flex-1 break-words leading-snug',
                  task.status === 'failed'
                    ? 'font-medium text-danger-foreground'
                    : task.status === 'missed' || task.status === 'uncertain'
                      ? 'font-medium text-warning-foreground'
                      : 'text-muted-foreground'
                )}
              >
                {abnormalSummary}
              </span>
            )}

            <span className="ml-auto shrink-0 tabular-nums text-[11px] text-muted-foreground/80">
              {task.timezone}
            </span>
          </div>

          {/* Row 3: Dual Segment Tabs + Contextual Right Action */}
          {showTabs && (
            <div className="flex min-h-8 items-center justify-between gap-3 pt-0.5">
              <TabsList className="h-8">
                <TabsTrigger value="overview" className="h-full px-3 text-[11.5px]">
                  时序概览
                </TabsTrigger>
                <TabsTrigger value="smtp" className="h-full px-3 text-[11.5px]">
                  <span>SMTP 简录</span>
                  {task.status === 'failed' && task.smtpTranscript.length > 0 && (
                    <span
                      aria-hidden="true"
                      className="h-1.5 w-1.5 shrink-0 rounded-full bg-red-500"
                    />
                  )}
                </TabsTrigger>
              </TabsList>

              <div className="flex shrink-0 items-center gap-2">
                {activeTab === 'smtp' ? (
                  <>
                    {task.smtpTranscript.length > 0 && (
                      <span className="tabular-nums text-[11px] text-muted-foreground">
                        {task.smtpTranscript.length} 步
                      </span>
                    )}
                    {task.smtpTranscript.length > 0 && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={() =>
                          void handleCopy(
                            'transcript',
                            buildCopyableTranscript(),
                            'SMTP 投递简录'
                          )
                        }
                        className="h-7 shrink-0 gap-1.5 rounded-md px-2 text-[11.5px] font-medium text-muted-foreground hover:text-foreground"
                      >
                        {copiedKey === 'transcript' ? (
                          <>
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                            已复制
                          </>
                        ) : (
                          <>
                            <Copy className="h-3 w-3" />
                            复制日志
                          </>
                        )}
                      </Button>
                    )}
                  </>
                ) : (
                  <span className="rounded-md bg-black/[0.04] px-2 py-1 text-[11px] text-muted-foreground dark:bg-white/[0.06]">
                    {task.mode === 'scheduled' ? '定时预约' : '立即发送'}
                  </span>
                )}
              </div>
            </div>
          )}
        </DialogHeader>

        {/* Tab 1: Overview (Timeline or Scheduled Readiness + Bottom Technical Footer) */}
        <TabsContent
          value="overview"
          className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden data-[state=inactive]:hidden"
        >
          <ScrollArea className="min-h-0 flex-1">
            <div className="space-y-4 px-6 py-4">
              {/* Optional Clock Jump Notice */}
              {task.clockJumpDetected && (
                <div className="flex items-start gap-2 rounded-xl border border-amber-500/20 bg-amber-50/70 px-3.5 py-2.5 text-[11.5px] text-amber-800 dark:bg-amber-500/10 dark:text-amber-300">
                  <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                  <span className="min-w-0 break-words">
                    检测到系统时钟跳变
                    {task.clockJumpNote
                      ? `：${maskTextEmails(task.clockJumpNote, privacyMode)}`
                      : '，触发精度可能受到本机校时影响'}
                  </span>
                </div>
              )}

              {/* Technical Metadata Card (Message-ID on top, Task ID + Delivery Route below) */}
              <div className="rounded-xl border border-black/[0.05] bg-zinc-50/80 px-3.5 py-2.5 dark:border-white/[0.06] dark:bg-white/[0.03]">
                <div className="space-y-1.5">
                  {/* Row 1: Message-ID (full width) */}
                  <div className="group flex min-w-0 items-center gap-1.5">
                    <div className="flex min-w-0 items-baseline gap-2.5">
                      <span className="w-[68px] shrink-0 text-[11px] text-muted-foreground">
                        Message-ID
                      </span>
                      <span
                        title={maskedMessageId}
                        className="select-text truncate font-mono text-[11.5px] text-foreground"
                      >
                        {maskedMessageId}
                      </span>
                    </div>
                    {task.messageId && (
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy(
                            'messageId',
                            maskedMessageId,
                            'Message-ID'
                          )
                        }
                        title="复制 Message-ID"
                        className={cn(
                          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 transition-all hover:bg-black/[0.06] hover:text-foreground focus-visible:opacity-100 dark:hover:bg-white/[0.08]',
                          copiedKey === 'messageId'
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        {copiedKey === 'messageId' ? (
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span className="sr-only">复制 Message-ID</span>
                      </button>
                    )}
                  </div>

                  {/* Row 2: Task ID + Delivery Route */}
                  <div className="grid grid-cols-1 gap-x-6 gap-y-1.5 sm:grid-cols-2">
                    <div className="group flex min-w-0 items-center gap-1.5">
                      <div className="flex min-w-0 items-baseline gap-2.5">
                        <span className="w-[68px] shrink-0 text-[11px] text-muted-foreground">
                          任务 ID
                        </span>
                        <span
                          title={task.id}
                          className="select-text truncate font-mono tabular-nums text-[11.5px] font-medium text-foreground"
                        >
                          #{shortTaskId}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          void handleCopy('taskId', task.id, '任务 ID')
                        }
                        title="复制完整任务 ID"
                        className={cn(
                          'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 transition-all hover:bg-black/[0.06] hover:text-foreground focus-visible:opacity-100 dark:hover:bg-white/[0.08]',
                          copiedKey === 'taskId'
                            ? 'opacity-100'
                            : 'opacity-0 group-hover:opacity-100'
                        )}
                      >
                        {copiedKey === 'taskId' ? (
                          <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                        ) : (
                          <Copy className="h-3 w-3" />
                        )}
                        <span className="sr-only">复制任务 ID</span>
                      </button>
                    </div>

                    <div className="group flex min-w-0 items-center gap-1.5">
                      <div className="flex min-w-0 items-baseline gap-2">
                        <span className="shrink-0 text-[11px] text-muted-foreground">
                          投递路由
                        </span>
                        <span
                          title={smtpRouteDisplay}
                          className="select-text truncate font-mono text-[11.5px] text-foreground"
                        >
                          {smtpRouteDisplay}
                        </span>
                      </div>
                      {smtpHost && (
                        <button
                          type="button"
                          onClick={() =>
                            void handleCopy(
                              'route',
                              smtpRouteDisplay,
                              '投递路由'
                            )
                          }
                          title="复制投递路由"
                          className={cn(
                            'inline-flex h-5 w-5 shrink-0 items-center justify-center rounded text-muted-foreground/70 transition-all hover:bg-black/[0.06] hover:text-foreground focus-visible:opacity-100 dark:hover:bg-white/[0.08]',
                            copiedKey === 'route'
                              ? 'opacity-100'
                              : 'opacity-0 group-hover:opacity-100'
                          )}
                        >
                          {copiedKey === 'route' ? (
                            <Check className="h-3 w-3 text-emerald-600 dark:text-emerald-400" />
                          ) : (
                            <Copy className="h-3 w-3" />
                          )}
                          <span className="sr-only">复制投递路由</span>
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </div>

              {/* Section A: Precision Timeline OR Scheduled Readiness Config */}
              {task.status === 'scheduled' ? (
                <section>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    投递就绪配置
                  </h3>
                  <span className="inline-flex items-center gap-1 text-[11px] text-muted-foreground">
                    <Clock className="h-3 w-3" />
                    到点自动执行
                  </span>
                </div>

                <div className="divide-y divide-border/60 border-y border-border/60">
                  <div className="grid grid-cols-[108px_minmax(0,1fr)] items-baseline gap-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">目标触发时刻</span>
                    <div className="min-w-0">
                      <div className="select-text tabular-nums font-medium text-foreground">
                        {formatDateTimeMs(baseTs)}
                      </div>
                      <div className="mt-0.5 text-[11px] text-muted-foreground">
                        本机时钟基准 · {task.timezone}
                      </div>
                    </div>
                  </div>

                  <div className="grid grid-cols-[108px_minmax(0,1fr)] items-baseline gap-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">认证 SMTP 路由</span>
                    <div className="min-w-0">
                      <div className="select-text break-words font-mono text-[11.5px] font-medium text-foreground">
                        {smtpRouteDisplay}
                      </div>
                      {maskedSenderEmail && (
                        <div className="mt-0.5 truncate text-[11px] text-muted-foreground">
                          发件账号：{maskedSenderEmail}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-[108px_minmax(0,1fr)] items-baseline gap-3 py-2.5 text-xs">
                    <span className="text-muted-foreground">收件箱 IMAP</span>
                    <div className="flex min-w-0 flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <div
                          className={cn(
                            'font-medium',
                            currentlyEnabled
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-muted-foreground'
                          )}
                        >
                          {currentlyEnabled ? '已启用自动回查' : '未启用追踪'}
                        </div>
                        <div className="mt-0.5 text-[11px] text-muted-foreground">
                          {currentlyEnabled
                            ? `发信后自动轮询实到时间（${recipientRecord?.imapHost || '已配置'}）`
                            : '到点照常经认证 SMTP 发信，不回查实到时间'}
                        </div>
                      </div>
                      {canEnableImap && (
                        <button
                          type="button"
                          onClick={() => onGoEnableImap?.(task)}
                          className="shrink-0 text-[11px] font-medium text-cobalt hover:underline"
                        >
                          启用 IMAP 追踪
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              </section>
            ) : (
              <section>
                <div className="mb-3 flex items-center justify-between gap-2">
                  <h3 className="text-xs font-semibold text-foreground">
                    四节点时序标尺
                  </h3>
                  {!showTabs && (
                    <span className="tabular-nums text-[11px] text-muted-foreground">
                      {task.mode === 'scheduled' ? '定时预约' : '立即发送'}
                    </span>
                  )}
                </div>

                <div>
                  {timelineNodes.map((node, index, arr) => {
                    const isLast = index === arr.length - 1
                    return (
                      <div
                        key={node.num}
                        className={cn(
                          'relative flex min-w-0 gap-3',
                          !isLast && 'pb-4'
                        )}
                      >
                        {!isLast && (
                          <span
                            aria-hidden="true"
                            className={cn(
                              'absolute top-6 bottom-0 left-[11px] w-px -translate-x-1/2',
                              node.state === 'failed'
                                ? 'bg-danger/30'
                                : node.state === 'uncertain'
                                  ? 'bg-warning/30'
                                  : 'bg-border/90'
                            )}
                          />
                        )}

                        <div
                          className={cn(
                            'z-10 flex h-[22px] w-[22px] shrink-0 items-center justify-center rounded-full tabular-nums text-[10px] font-semibold',
                            node.state === 'done'
                              ? node.num === '04'
                                ? 'bg-emerald-50 text-emerald-700 ring-1 ring-emerald-500/20 dark:bg-emerald-500/15 dark:text-emerald-300 dark:ring-emerald-400/20'
                                : 'bg-blue-50 text-blue-600 ring-1 ring-blue-500/20 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/20'
                              : node.state === 'failed'
                                ? 'bg-red-50 text-red-600 ring-1 ring-red-500/20 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/20'
                                : node.state === 'uncertain'
                                  ? 'bg-amber-50 text-amber-700 ring-1 ring-amber-500/20 dark:bg-amber-500/15 dark:text-amber-300 dark:ring-amber-400/20'
                                  : 'bg-zinc-100 text-zinc-400 ring-1 ring-border dark:bg-white/[0.05] dark:text-zinc-500'
                          )}
                        >
                          {node.num}
                        </div>

                        <div className="min-w-0 flex-1 pt-0.5">
                          <div className="grid grid-cols-[minmax(0,1fr)_auto] items-baseline gap-3">
                            <span className="truncate text-xs font-medium text-foreground">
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
                                      : 'text-muted-foreground/70'
                              )}
                            >
                              {node.time}
                              {'alignMsPlaceholder' in node &&
                                node.alignMsPlaceholder && (
                                  <span
                                    aria-hidden="true"
                                    className="invisible select-none"
                                  >
                                    .000
                                  </span>
                                )}
                            </span>
                          </div>

                          <div
                            className={cn(
                              'mt-1 flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-[11px] leading-relaxed',
                              node.state === 'failed'
                                ? 'text-danger-foreground'
                                : node.state === 'uncertain'
                                  ? 'text-warning-foreground'
                                  : 'text-muted-foreground'
                            )}
                          >
                            <span className="inline-flex min-w-0 flex-wrap items-center gap-1.5 break-words">
                              {node.icon}
                              {node.badge}
                              <span className="min-w-0 break-words">
                                {node.sub}
                              </span>
                            </span>
                            {node.action}
                          </div>

                          {node.ack && (
                            <div className="mt-1 select-text truncate font-mono text-[10.5px] text-muted-foreground/85" title={node.ack}>
                              &lt; {node.ack}
                            </div>
                          )}
                        </div>
                      </div>
                    )
                  })}
                </div>
              </section>
            )}
            </div>
          </ScrollArea>
        </TabsContent>

        {/* Tab 2: Authenticated SMTP Transcript (Unified Framed Card Stream) */}
        {showTabs && (
          <TabsContent
            value="smtp"
            className="mt-0 flex min-h-0 flex-1 flex-col overflow-hidden px-6 py-4 data-[state=inactive]:hidden"
          >
            {task.smtpTranscript.length > 0 ? (
              <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-xl border border-black/[0.06] bg-zinc-50/75 dark:border-white/[0.07] dark:bg-white/[0.025]">
                <div className="min-h-0 flex-1 overflow-y-auto divide-y divide-black/[0.045] select-text dark:divide-white/[0.05]">
                  {task.smtpTranscript.map((entry, idx) => {
                    const stageLabel = formatSmtpStageLabel(entry.stage)
                    const maskedCmd = entry.command
                      ? maskTextEmails(entry.command, privacyMode)
                      : null
                    const maskedResp = maskTextEmails(
                      entry.response,
                      privacyMode
                    )
                    return (
                      <div
                        key={`${entry.stage}-${idx}`}
                        className={cn(
                          'px-3.5 py-2.5',
                          !entry.ok &&
                            'bg-red-500/[0.04] dark:bg-red-500/[0.08]'
                        )}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="inline-flex min-w-0 items-center gap-2 truncate">
                            <span
                              className={cn(
                                'inline-flex h-[18px] min-w-[22px] shrink-0 items-center justify-center rounded-full px-1 font-mono text-[10px] font-semibold tabular-nums',
                                entry.ok
                                  ? 'bg-blue-50 text-blue-600 ring-1 ring-blue-500/15 dark:bg-blue-500/15 dark:text-blue-300 dark:ring-blue-400/20'
                                  : 'bg-red-50 text-red-600 ring-1 ring-red-500/20 dark:bg-red-500/15 dark:text-red-300 dark:ring-red-400/20'
                              )}
                            >
                              {String(idx + 1).padStart(2, '0')}
                            </span>
                            <span className="truncate text-[11.5px] font-medium text-foreground">
                              {stageLabel}
                            </span>
                          </span>
                          <span
                            className={cn(
                              'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2 py-0.5 font-mono text-[10.5px] tabular-nums',
                              entry.ok
                                ? 'bg-emerald-500/[0.08] text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300'
                                : 'bg-red-500/10 text-red-600 dark:bg-red-500/15 dark:text-red-400'
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-full',
                                entry.ok ? 'bg-emerald-500' : 'bg-red-500'
                              )}
                            />
                            <span>{entry.durationMs} ms</span>
                          </span>
                        </div>

                        <div className="mt-1.5 space-y-0.5 pl-[30px] font-mono text-[11px] leading-[1.45]">
                          {maskedCmd && (
                            <div className="break-all text-muted-foreground">
                              <span
                                aria-hidden="true"
                                className="select-none text-muted-foreground/55"
                              >
                                &gt;{' '}
                              </span>
                              {maskedCmd}
                            </div>
                          )}

                          <div
                            className={cn(
                              'break-words',
                              entry.ok
                                ? 'text-foreground/85'
                                : 'text-danger-foreground'
                            )}
                          >
                            <span
                              aria-hidden="true"
                              className="select-none text-muted-foreground/55"
                            >
                              &lt;{' '}
                            </span>
                            {maskedResp}
                          </div>
                        </div>
                      </div>
                    )
                  })}
                </div>
              </div>
            ) : (
              <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2 rounded-xl border border-black/[0.06] bg-zinc-50/75 px-6 text-center dark:border-white/[0.07] dark:bg-white/[0.025]">
                <Terminal className="h-5 w-5 text-muted-foreground/50" />
                <p className="max-w-[400px] text-xs leading-relaxed text-muted-foreground">
                  {emptyTranscriptNote}
                </p>
              </div>
            )}
          </TabsContent>
        )}
        </Tabs>
      </DialogContent>
    </Dialog>
  )
}
