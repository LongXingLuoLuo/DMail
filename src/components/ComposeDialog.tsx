import * as React from 'react'
import {
  AlertTriangle,
  ChevronDown,
  Clock,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Send,
  UserPlus,
  X,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { badgeVariants } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { Textarea } from '@/components/ui/textarea'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { RecipientCombobox } from '@/components/RecipientCombobox'
import {
  createRunningProbeSteps,
  mapProbeStepsToDisplay,
  ProbeStepsView,
  type ProbeDisplayStep,
} from '@/components/SmtpProbeRunner'
import { useNow } from '@/hooks/useNow'
import {
  formatCountdown,
  formatDatePart,
  formatSmtpEndpoint,
  formatTimeMsPart,
  getLocalTimezoneLabel,
  getShortOffsetLabel,
  getTaskBaseTimestamp,
  isValidEmail,
  normalizeEmail,
  parseDateAndTimeMs,
} from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type {
  ComposeRequest,
  MailTask,
  RecipientRecord,
  SenderRecord,
  SmtpProbeInput,
  SmtpProbeRecord,
  TaskMode,
} from '@/types/dmail'

interface ComposeDialogProps {
  open: boolean
  request: ComposeRequest | null
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  tasks: MailTask[]
  nowMs?: number
  onClose: () => void
  onQuickAddSender: (email: string, displayName: string) => Promise<SenderRecord | null>
  onQuickSaveRecipient: (email: string) => Promise<RecipientRecord | null>
  onRunProbe: (input: SmtpProbeInput) => Promise<SmtpProbeRecord | null>
  onSubmitMail: (payload: {
    editTaskId?: string
    mode: TaskMode
    senderEmail: string
    recipientEmail: string
    subject: string
    body: string
    scheduledAt?: number
    timezone: string
  }) => Promise<{ ok: boolean; error?: string }>
}

export function ComposeDialog({
  open,
  request,
  senders,
  recipients,
  tasks,
  onClose,
  onQuickAddSender,
  onQuickSaveRecipient,
  onRunProbe,
  onSubmitMail,
}: ComposeDialogProps) {
  const [fullscreen, setFullscreen] = React.useState(false)
  const [sendMode, setSendMode] = React.useState<TaskMode>('scheduled')
  const [senderEmail, setSenderEmail] = React.useState('')
  const [recipientEmail, setRecipientEmail] = React.useState('')
  const [subject, setSubject] = React.useState('')
  const [body, setBody] = React.useState('')
  const [dateStr, setDateStr] = React.useState('')
  const [timeMsStr, setTimeMsStr] = React.useState('')
  const [isDirty, setIsDirty] = React.useState(false)
  const [discardDialogOpen, setDiscardDialogOpen] = React.useState(false)
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)

  // 快捷添加发件人内联面板（已有发件人时可展开/收起）
  const [inlineSenderOpen, setInlineSenderOpen] = React.useState(false)
  const [inlineSenderEmail, setInlineSenderEmail] = React.useState('')
  const [inlineSenderName, setInlineSenderName] = React.useState('')
  const [savingInlineSender, setSavingInlineSender] = React.useState(false)
  const [savingQuickRecipient, setSavingQuickRecipient] = React.useState(false)

  // 就地直投测通状态
  const [probeOpen, setProbeOpen] = React.useState(false)
  const [probeRunning, setProbeRunning] = React.useState(false)
  const [probeSteps, setProbeSteps] = React.useState<ProbeDisplayStep[]>([])
  const probeReqIdRef = React.useRef(0)

  // 快捷预设时间 Popover 开关
  const [presetOpen, setPresetOpen] = React.useState(false)

  // 仅在弹窗打开且为定时发送模式时启用 250ms 实时时钟，关闭或立即模式零定时器开销
  const liveNowMs = useNow(250, open && sendMode === 'scheduled')

  const timezone = React.useMemo(() => getLocalTimezoneLabel(), [])
  const shortTimezone = React.useMemo(() => getShortOffsetLabel(), [])
  const isEditing = request?.mode === 'edit' && Boolean(request.task)

  // 发件人回退提示（当编辑/复制记录的原发件人已被删除时提示）
  const [senderFallbackNotice, setSenderFallbackNotice] = React.useState<string | null>(null)
  // 记录最新 senders 引用，避免初始化 effect 与列表监听发生竞态（确保首次复制保留原发件人）
  const sendersRef = React.useRef(senders)
  sendersRef.current = senders

  React.useEffect(() => {
    if (!open || !request) return
    const currentSenders = sendersRef.current
    const defaultSender =
      currentSenders.find((s) => s.isDefault)?.email ?? currentSenders[0]?.email ?? ''

    if (request.task && (request.mode === 'edit' || request.mode === 'copy')) {
      const t = request.task
      const matchedProfile = currentSenders.find(
        (s) => normalizeEmail(s.email) === normalizeEmail(t.senderEmail)
      )
      if (matchedProfile) {
        setSenderEmail(matchedProfile.email)
        setSenderFallbackNotice(null)
      } else {
        setSenderEmail(defaultSender)
        setSenderFallbackNotice(
          defaultSender
            ? `原发件人 ${t.senderEmail} 已不在列表中，已自动回退为默认发件人 ${defaultSender}`
            : `原发件人 ${t.senderEmail} 已不在列表中，请先添加发件人`
        )
      }
      setRecipientEmail(t.recipientEmail)
      setSubject(t.subject)
      setBody(t.body)
      const targetTs =
        request.mode === 'edit'
          ? getTaskBaseTimestamp(t)
          : Math.floor((Date.now() + 5 * 60 * 1000) / 1000) * 1000
      setDateStr(formatDatePart(targetTs))
      setTimeMsStr(formatTimeMsPart(targetTs))
      setSendMode('scheduled')
    } else {
      const targetTs = Math.floor((Date.now() + 5 * 60 * 1000) / 1000) * 1000
      setSenderEmail(defaultSender)
      setSenderFallbackNotice(null)
      setRecipientEmail('')
      setSubject('')
      setBody('')
      setDateStr(formatDatePart(targetTs))
      setTimeMsStr(formatTimeMsPart(targetTs))
      setSendMode('scheduled')
    }

    setFullscreen(false)
    setIsDirty(false)
    setDiscardDialogOpen(false)
    setSubmitError(null)
    setSubmitting(false)
    setInlineSenderOpen(false)
    setInlineSenderEmail('')
    setInlineSenderName('')
    setProbeOpen(false)
    setProbeRunning(false)
    setProbeSteps([])
    setPresetOpen(false)
    probeReqIdRef.current += 1
  }, [open, request])

  // 当撰写器已打开且发件人列表本身发生增删变更时同步校验当前选中发件人
  React.useEffect(() => {
    if (!open) return
    if (senders.length === 0) {
      setSenderEmail('')
      return
    }
    setSenderEmail((prev) => {
      if (!prev) return senders.find((s) => s.isDefault)?.email ?? senders[0].email
      const stillExists = senders.some(
        (s) => normalizeEmail(s.email) === normalizeEmail(prev)
      )
      if (stillExists) return prev
      return senders.find((s) => s.isDefault)?.email ?? senders[0].email
    })
  }, [open, senders])

  const selectedSender = React.useMemo(
    () =>
      senders.find((s) => normalizeEmail(s.email) === normalizeEmail(senderEmail)) ??
      null,
    [senders, senderEmail]
  )

  const isSmtpRelaySender = selectedSender?.deliveryMode === 'smtpRelay'
  const selectedSenderEndpoint = isSmtpRelaySender
    ? formatSmtpEndpoint(
        selectedSender?.smtpHost,
        selectedSender?.smtpPort,
        selectedSender?.smtpSecurity
      )
    : null

  // 切换到认证 SMTP 发件人时自动收起直投 MX 测通面板
  React.useEffect(() => {
    if (isSmtpRelaySender) {
      probeReqIdRef.current += 1
      setProbeRunning(false)
      setProbeOpen(false)
    }
  }, [isSmtpRelaySender])

  const parsedScheduledAt = React.useMemo(
    () => parseDateAndTimeMs(dateStr, timeMsStr),
    [dateStr, timeMsStr]
  )

  const timeValidationError = React.useMemo(() => {
    if (sendMode !== 'scheduled') return null
    if (parsedScheduledAt === null) {
      return '时间格式需为 HH:mm:ss.SSS（例如 14:30:00.000）'
    }
    if (parsedScheduledAt <= liveNowMs + 1000) {
      return '预约时刻必须晚于当前系统时间，请调整预设或时间'
    }
    return null
  }, [sendMode, parsedScheduledAt, liveNowMs])

  const recipientSaved = React.useMemo(
    () =>
      recipients.some(
        (r) => normalizeEmail(r.email) === normalizeEmail(recipientEmail)
      ),
    [recipients, recipientEmail]
  )

  const showQuickSaveRecipient =
    isValidEmail(recipientEmail) && !recipientSaved

  const applyTimeTs = (ts: number) => {
    setDateStr(formatDatePart(ts))
    setTimeMsStr(formatTimeMsPart(ts))
    setIsDirty(true)
    setSubmitError(null)
  }

  const applyPresetTs = (ts: number) => {
    applyTimeTs(ts)
    setPresetOpen(false)
  }

  const handleRequestClose = () => {
    if (submitting) return
    if (isDirty) {
      setDiscardDialogOpen(true)
    } else {
      probeReqIdRef.current += 1
      onClose()
    }
  }

  const handleConfirmDiscard = () => {
    setDiscardDialogOpen(false)
    setIsDirty(false)
    probeReqIdRef.current += 1
    onClose()
  }

  const handleInlineAddSender = async () => {
    if (!isValidEmail(inlineSenderEmail)) {
      toast.error('请输入有效的发件人邮箱地址')
      return
    }
    setSavingInlineSender(true)
    try {
      const created = await onQuickAddSender(
        inlineSenderEmail.trim(),
        inlineSenderName.trim()
      )
      if (created) {
        setSenderEmail(created.email)
        setSenderFallbackNotice(null)
        setInlineSenderOpen(false)
        setInlineSenderEmail('')
        setInlineSenderName('')
        setIsDirty(true)
        setSubmitError(null)
      }
    } finally {
      setSavingInlineSender(false)
    }
  }

  const handleSaveRecipientQuick = async () => {
    if (!isValidEmail(recipientEmail)) return
    setSavingQuickRecipient(true)
    try {
      await onQuickSaveRecipient(recipientEmail.trim())
    } finally {
      setSavingQuickRecipient(false)
    }
  }

  const handleInlineProbe = async () => {
    const cleaned = recipientEmail.trim()
    if (!isValidEmail(cleaned)) {
      toast.error('请先填写有效的收件邮箱再执行直投测通')
      return
    }
    const matched = recipients.find(
      (r) => normalizeEmail(r.email) === normalizeEmail(cleaned)
    )
    const reqId = ++probeReqIdRef.current
    setProbeOpen(true)
    setProbeRunning(true)
    setProbeSteps(
      createRunningProbeSteps(cleaned, matched?.directHost, matched?.directPort)
    )

    try {
      const record = await onRunProbe({
        targetEmail: cleaned,
        directHost: matched?.directHost || undefined,
        directPort: matched?.directPort || undefined,
        allowInvalidTls: matched?.allowInvalidTls,
      })
      if (probeReqIdRef.current !== reqId) return
      if (record) {
        setProbeSteps(mapProbeStepsToDisplay(record.steps))
      } else {
        setProbeOpen(false)
      }
    } finally {
      if (probeReqIdRef.current === reqId) {
        setProbeRunning(false)
      }
    }
  }

  const handleSubmit = React.useCallback(
    async (forceCreateNew = false) => {
      if (submitting) return
      setSubmitError(null)
      if (!senderEmail) {
        setSubmitError('请先选择或添加一个发件人')
        return
      }
      if (!isValidEmail(recipientEmail)) {
        setSubmitError('请输入格式正确的收件邮箱地址')
        return
      }
      if (!subject.trim()) {
        setSubmitError('请填写邮件主题')
        return
      }
      const effectiveMode: TaskMode = forceCreateNew ? 'scheduled' : sendMode
      if (effectiveMode === 'scheduled') {
        if (parsedScheduledAt === null) {
          setSubmitError('请按 HH:mm:ss.SSS 格式填写有效的预约时间')
          return
        }
        if (parsedScheduledAt <= Date.now() + 1000) {
          setSubmitError('预约时刻已过期或过于接近当前时间，请重新选择未来时刻')
          return
        }
      }

      const editingId = !forceCreateNew && isEditing ? request?.task?.id : undefined
      if (editingId) {
        const latest = tasks.find((t) => t.id === editingId)
        if (!latest || latest.status !== 'scheduled') {
          setSubmitError(
            '原预约已不再处于「待发送」状态（可能已到点触发或被取消），无法覆盖原记录；您可以点击下方「改存为新预约」。'
          )
          return
        }
      }

      setSubmitting(true)
      try {
        const res = await onSubmitMail({
          editTaskId: editingId,
          mode: effectiveMode,
          senderEmail,
          recipientEmail: recipientEmail.trim(),
          subject: subject.trim(),
          body,
          scheduledAt:
            effectiveMode === 'scheduled'
              ? (parsedScheduledAt ?? Date.now() + 60_000)
              : undefined,
          timezone,
        })

        if (!res.ok) {
          setSubmitError(res.error || '提交失败，请检查表单内容')
          return
        }
        setIsDirty(false)
        probeReqIdRef.current += 1
        onClose()
      } finally {
        setSubmitting(false)
      }
    },
    [
      submitting,
      senderEmail,
      recipientEmail,
      subject,
      body,
      sendMode,
      parsedScheduledAt,
      isEditing,
      request,
      tasks,
      onSubmitMail,
      timezone,
      onClose,
    ]
  )

  // Ctrl+Enter 提交当前发送模式
  React.useEffect(() => {
    if (!open || discardDialogOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return
      if (!e.ctrlKey || e.key !== 'Enter') return
      if (document.querySelector('[role="alertdialog"][data-state="open"]') !== null) {
        return
      }
      e.preventDefault()
      void handleSubmit(false)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, discardDialogOpen, handleSubmit])

  const originalStillScheduled =
    !isEditing ||
    tasks.find((t) => t.id === request?.task?.id)?.status === 'scheduled'

  const headerModeBadge = isEditing
    ? '更新原预约'
    : isSmtpRelaySender
      ? '认证 SMTP'
      : '本机直投'

  return (
    <>
      <Dialog
        open={open}
        onOpenChange={(nextOpen) => {
          if (!nextOpen) handleRequestClose()
        }}
      >
        <DialogContent
          hideCloseButton
          onEscapeKeyDown={(e) => {
            if (isDirty) {
              e.preventDefault()
              setDiscardDialogOpen(true)
            }
          }}
          onPointerDownOutside={(e) => {
            if (isDirty) {
              e.preventDefault()
              setDiscardDialogOpen(true)
            }
          }}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0 transition-[width,height,max-width] duration-150',
            fullscreen
              ? 'h-[calc(100vh-24px)] w-[calc(100vw-24px)] max-w-none'
              : 'h-[min(560px,88vh)] w-[92vw] max-w-[720px]'
          )}
        >
          {/* Header */}
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border/80 px-5">
            <div className="flex min-w-0 items-center gap-2.5">
              <DialogTitle>
                {isEditing
                  ? '编辑预约'
                  : request?.mode === 'copy'
                    ? '复制预约'
                    : '新建邮件'}
              </DialogTitle>
              <DialogDescription
                className={cn(
                  badgeVariants({ variant: 'neutral' }),
                  'shrink-0'
                )}
              >
                {headerModeBadge}
              </DialogDescription>
            </div>
            <div className="flex items-center gap-1">
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={() => setFullscreen((f) => !f)}
                    aria-label={fullscreen ? '还原居中尺寸' : '全屏展开'}
                  >
                    {fullscreen ? (
                      <Minimize2 className="h-3.5 w-3.5" />
                    ) : (
                      <Maximize2 className="h-3.5 w-3.5" />
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent>{fullscreen ? '还原居中' : '全屏展开'}</TooltipContent>
              </Tooltip>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    type="button"
                    variant="ghost"
                    size="icon-sm"
                    onClick={handleRequestClose}
                    aria-label="关闭撰写器"
                  >
                    <X className="h-3.5 w-3.5" />
                  </Button>
                </TooltipTrigger>
                <TooltipContent>关闭</TooltipContent>
              </Tooltip>
            </div>
          </div>

          {/* Body */}
          <div className="min-h-0 flex-1 overflow-y-auto px-5 py-4">
            <div
              className={cn(
                'flex min-h-full flex-col gap-4',
                fullscreen && 'mx-auto w-full max-w-3xl py-2'
              )}
            >
              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words">{submitError}</span>
                    {isEditing && !originalStillScheduled && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={submitting}
                        onClick={() => void handleSubmit(true)}
                      >
                        改存为新预约
                      </Button>
                    )}
                  </AlertDescription>
                </Alert>
              )}

              {/* Header Fields: Sender / Recipient / Subject */}
              <div className="grid grid-cols-[56px_1fr] items-start gap-x-3 gap-y-2.5">
                {/* Sender Row */}
                <Label
                  htmlFor="compose-sender"
                  className="pt-2 text-xs text-muted-foreground"
                >
                  发件人
                </Label>
                <div className="min-w-0 space-y-2">
                  {senders.length > 0 ? (
                    <div className="flex items-center gap-1.5">
                      <Select
                        value={senderEmail}
                        onValueChange={(v) => {
                          setSenderEmail(v)
                          setSenderFallbackNotice(null)
                          setIsDirty(true)
                          setSubmitError(null)
                        }}
                      >
                        <SelectTrigger id="compose-sender" className="flex-1">
                          <SelectValue placeholder="请选择发件人" />
                        </SelectTrigger>
                        <SelectContent>
                          {senders.map((s) => {
                            const modeTag =
                              s.deliveryMode === 'smtpRelay'
                                ? s.smtpHost
                                  ? `${s.smtpHost}:${s.smtpPort ?? 465}`
                                  : '认证 SMTP'
                                : '本机直投'
                            return (
                              <SelectItem key={s.id} value={s.email}>
                                <span className="font-medium">
                                  {s.displayName || s.email}
                                </span>
                                {s.displayName && (
                                  <span className="ml-1.5 tabular-mono text-muted-foreground">
                                    &lt;{s.email}&gt;
                                  </span>
                                )}
                                <span className="ml-1.5 tabular-mono text-[11px] text-muted-foreground">
                                  · {modeTag}
                                </span>
                                {s.isDefault && (
                                  <span className="ml-1.5 text-[11px] font-medium text-cobalt">
                                    [默认]
                                  </span>
                                )}
                              </SelectItem>
                            )
                          })}
                        </SelectContent>
                      </Select>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            aria-pressed={inlineSenderOpen}
                            onClick={() => setInlineSenderOpen((v) => !v)}
                            aria-label="快捷添加发件人"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          {inlineSenderOpen ? '收起快捷添加' : '快捷添加发件人'}
                        </TooltipContent>
                      </Tooltip>
                    </div>
                  ) : (
                    /* 无发件人态：单层融合引导与快速添加表单 */
                    <div className="space-y-2.5 rounded-md border border-border bg-panel/80 p-3">
                      <div className="flex items-start gap-2 text-xs">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                        <span className="font-medium text-foreground">
                          尚未配置发件人，请先快速添加后即可发信
                        </span>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_160px_auto]">
                        <Input
                          id="compose-sender"
                          value={inlineSenderEmail}
                          onChange={(e) => setInlineSenderEmail(e.target.value)}
                          placeholder="发件邮箱（如 me@domain.com）"
                          aria-label="发件邮箱"
                        />
                        <Input
                          value={inlineSenderName}
                          onChange={(e) => setInlineSenderName(e.target.value)}
                          placeholder="显示名称（可选）"
                          aria-label="显示名称"
                        />
                        <Button
                          type="button"
                          disabled={savingInlineSender}
                          onClick={() => void handleInlineAddSender()}
                        >
                          {savingInlineSender ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          保存并选用
                        </Button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        快捷添加默认使用本机直投；如需配置认证 SMTP 授权码，请前往「设置 → 发件人」。
                      </p>
                    </div>
                  )}

                  {selectedSender &&
                    isSmtpRelaySender &&
                    !selectedSender.hasSmtpPassword && (
                      <Alert variant="warning" className="py-2">
                        <AlertTriangle className="h-4 w-4" />
                        <AlertDescription>
                          当前认证 SMTP 发件人（
                          <span className="tabular-mono font-medium">
                            {selectedSenderEndpoint || selectedSender.email}
                          </span>
                          ）尚未保存授权码，请先前往「设置 → 发件人」补充。
                        </AlertDescription>
                      </Alert>
                    )}

                  {senderFallbackNotice && (
                    <p className="text-xs text-warning-foreground">
                      {senderFallbackNotice}
                    </p>
                  )}

                  {senders.length > 0 && inlineSenderOpen && (
                    <div className="space-y-2.5 rounded-md border border-border/80 bg-panel/70 p-3">
                      <div className="flex items-center justify-between text-xs font-medium text-foreground">
                        <span>快捷添加发件人</span>
                        <button
                          type="button"
                          onClick={() => setInlineSenderOpen(false)}
                          className="text-xs font-normal text-muted-foreground transition-colors hover:text-foreground"
                        >
                          收起
                        </button>
                      </div>
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_160px_auto]">
                        <Input
                          value={inlineSenderEmail}
                          onChange={(e) => setInlineSenderEmail(e.target.value)}
                          placeholder="发件邮箱（如 me@domain.com）"
                          aria-label="发件邮箱"
                        />
                        <Input
                          value={inlineSenderName}
                          onChange={(e) => setInlineSenderName(e.target.value)}
                          placeholder="显示名称（可选）"
                          aria-label="显示名称"
                        />
                        <Button
                          type="button"
                          disabled={savingInlineSender}
                          onClick={() => void handleInlineAddSender()}
                        >
                          {savingInlineSender ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : null}
                          保存并选用
                        </Button>
                      </div>
                      <p className="text-[11px] leading-relaxed text-muted-foreground">
                        创建后自动选中，默认使用本机直投；如需配置认证 SMTP 授权码，请前往「设置 → 发件人」。
                      </p>
                    </div>
                  )}
                </div>

                {/* Recipient Row */}
                <Label
                  htmlFor="compose-recipient"
                  className="pt-2 text-xs text-muted-foreground"
                >
                  收件人
                </Label>
                <div className="min-w-0 space-y-2">
                  <div className="flex items-center gap-1.5">
                    <RecipientCombobox
                      id="compose-recipient"
                      value={recipientEmail}
                      onChange={(email) => {
                        setRecipientEmail(email)
                        setIsDirty(true)
                        setSubmitError(null)
                      }}
                      recipients={recipients}
                      placeholder="搜索已保存收件人或输入任意邮箱…"
                    />
                    {showQuickSaveRecipient && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={savingQuickRecipient}
                            className="h-8 shrink-0 border-cobalt/40 px-2.5 text-xs text-cobalt hover:bg-info-subtle hover:text-info-foreground"
                            onClick={() => void handleSaveRecipientQuick()}
                          >
                            {savingQuickRecipient ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <UserPlus className="h-3.5 w-3.5" />
                            )}
                            + 存为常用
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          存入常用收件人列表（默认关闭 IMAP，稍后可按需开启）
                        </TooltipContent>
                      </Tooltip>
                    )}
                    {!isSmtpRelaySender && (
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={probeRunning || !recipientEmail.trim()}
                            onClick={() => void handleInlineProbe()}
                            className="h-8 shrink-0 px-2.5 text-xs"
                          >
                            {probeRunning ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
                            ) : (
                              <Zap className="h-3.5 w-3.5 text-cobalt" />
                            )}
                            测通
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>
                          就地测试本机直投 MX → TCP → SMTP 握手，不发送邮件
                        </TooltipContent>
                      </Tooltip>
                    )}
                  </div>

                  {/* Inline SMTP Handshake Probe Bar (Direct MX mode) */}
                  {!isSmtpRelaySender && probeOpen && (
                    <div className="space-y-2 rounded-md border border-border/80 bg-panel/70 p-2.5">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-medium text-foreground">
                          就地直投测通（不发信）·{' '}
                          <span className="tabular-mono text-muted-foreground">
                            {recipientEmail.trim()}
                          </span>
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            probeReqIdRef.current += 1
                            setProbeRunning(false)
                            setProbeOpen(false)
                          }}
                          className="text-xs text-muted-foreground transition-colors hover:text-foreground"
                        >
                          收起
                        </button>
                      </div>
                      <ProbeStepsView steps={probeSteps} compact />
                    </div>
                  )}
                </div>

                {/* Subject Row */}
                <Label
                  htmlFor="compose-subject"
                  className="pt-2 text-xs text-muted-foreground"
                >
                  主题
                </Label>
                <Input
                  id="compose-subject"
                  value={subject}
                  onChange={(e) => {
                    setSubject(e.target.value)
                    setIsDirty(true)
                    setSubmitError(null)
                  }}
                  placeholder="填写邮件主题"
                />
              </div>

              <Separator className="bg-border/75" />

              {/* Body Editor */}
              <div
                className={cn(
                  'flex min-h-[140px] flex-1 flex-col',
                  fullscreen && 'min-h-[260px]'
                )}
              >
                <Textarea
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value)
                    setIsDirty(true)
                  }}
                  aria-label="邮件正文"
                  placeholder="输入邮件正文内容…"
                  className={cn(
                    'min-h-[140px] flex-1 resize-none border-0 bg-transparent px-0.5 py-0.5 text-[13px] leading-relaxed shadow-none focus-visible:border-0 focus-visible:ring-0',
                    fullscreen && 'min-h-[260px]'
                  )}
                />
              </div>
            </div>
          </div>

          {/* Precision Schedule Bar (Collapsible single-line strip) */}
          <Collapsible open={sendMode === 'scheduled'} className="shrink-0">
            <CollapsibleContent>
              <div className="border-t border-border bg-panel/60 px-5 py-2.5">
                <div className={cn(fullscreen && 'mx-auto w-full max-w-3xl')}>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Left: Merged Precision Time Capsule + Quick Presets Popover */}
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        className={cn(
                          'inline-flex h-8 items-center rounded-md border border-input bg-surface transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/40',
                          timeValidationError &&
                            'border-danger/60 focus-within:border-danger focus-within:ring-danger/30'
                        )}
                      >
                        <Clock className="ml-2.5 h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <input
                          type="date"
                          aria-label="预约日期"
                          aria-invalid={Boolean(timeValidationError)}
                          value={dateStr}
                          onChange={(e) => {
                            setDateStr(e.target.value)
                            setIsDirty(true)
                            setSubmitError(null)
                          }}
                          className="h-full w-[126px] bg-transparent pl-1.5 pr-1 tabular-mono text-xs text-foreground outline-none"
                        />
                        <span
                          aria-hidden="true"
                          className="h-4 w-px shrink-0 bg-border"
                        />
                        <input
                          type="text"
                          aria-label="触发时刻（精确到毫秒）"
                          aria-invalid={Boolean(timeValidationError)}
                          value={timeMsStr}
                          onChange={(e) => {
                            setTimeMsStr(e.target.value)
                            setIsDirty(true)
                            setSubmitError(null)
                          }}
                          placeholder="HH:mm:ss.SSS"
                          className="h-full w-[104px] bg-transparent px-2 tabular-mono text-xs text-foreground placeholder:text-muted-foreground/75 outline-none"
                        />
                      </div>

                      <Popover open={presetOpen} onOpenChange={setPresetOpen}>
                        <PopoverTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            className="h-8 gap-1 px-2.5 text-xs"
                          >
                            快捷
                            <ChevronDown
                              className={cn(
                                'h-3.5 w-3.5 text-muted-foreground transition-transform duration-150',
                                presetOpen && 'rotate-180'
                              )}
                            />
                          </Button>
                        </PopoverTrigger>
                        <PopoverContent
                          align="start"
                          side="top"
                          sideOffset={6}
                          className="w-44 p-1"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              applyPresetTs(
                                Math.floor((Date.now() + 15_000) / 1000) * 1000
                              )
                            }
                            className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span>+15 秒</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyPresetTs(
                                Math.floor((Date.now() + 60_000) / 1000) * 1000
                              )
                            }
                            className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span>+1 分钟</span>
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              applyPresetTs(
                                Math.floor((Date.now() + 300_000) / 1000) * 1000
                              )
                            }
                            className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span>+5 分钟</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              const nextHour =
                                Math.ceil((Date.now() + 1000) / 3_600_000) * 3_600_000
                              applyPresetTs(nextHour)
                            }}
                            className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span>下个整点</span>
                          </button>
                          <Separator className="my-1" />
                          <button
                            type="button"
                            onClick={() => {
                              const base = parsedScheduledAt ?? Date.now() + 60_000
                              applyPresetTs(Math.floor(base / 1000) * 1000)
                            }}
                            className="flex w-full items-center justify-between rounded-sm px-2.5 py-1.5 text-left text-xs text-foreground transition-colors hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent focus-visible:outline-none"
                          >
                            <span className="tabular-mono">.000 毫秒归零</span>
                          </button>
                        </PopoverContent>
                      </Popover>
                    </div>

                    {/* Right: Short Timezone Tooltip + Live Countdown Pill */}
                    <div className="flex shrink-0 items-center gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-default tabular-mono text-[11px] text-muted-foreground">
                            {shortTimezone}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{timezone}</TooltipContent>
                      </Tooltip>
                      {!timeValidationError && parsedScheduledAt ? (
                        <span className="rounded-md bg-info-subtle px-2 py-1 tabular-mono text-[11px] font-medium text-info-foreground">
                          距触发 {formatCountdown(parsedScheduledAt - liveNowMs)}
                        </span>
                      ) : null}
                    </div>
                  </div>

                  {timeValidationError && (
                    <p
                      role="alert"
                      className="mt-1.5 flex items-center gap-1.5 text-[11px] text-danger-foreground"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" />
                      <span>{timeValidationError}</span>
                    </p>
                  )}
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {/* Footer */}
          <div className="shrink-0 border-t border-border/80 bg-panel/50 px-5 py-2.5">
            <div
              className={cn(
                'flex items-center justify-between gap-3',
                fullscreen && 'mx-auto w-full max-w-3xl'
              )}
            >
              {isEditing ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-muted-foreground">
                  <span>编辑原预约</span>
                  <span aria-hidden="true">·</span>
                  <kbd className="rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-none text-foreground/80">
                    Ctrl+Enter
                  </kbd>
                  <span>保存</span>
                </span>
              ) : (
                <div className="flex items-center gap-2.5">
                  <Tabs
                    value={sendMode}
                    activationMode="manual"
                    onValueChange={(v) => {
                      const nextMode = v as TaskMode
                      setSendMode(nextMode)
                      if (nextMode === 'immediate') {
                        setPresetOpen(false)
                      }
                      setIsDirty(true)
                      setSubmitError(null)
                    }}
                  >
                    <TabsList className="h-8">
                      <TabsTrigger value="scheduled" className="px-2.5">
                        <Clock className="h-3.5 w-3.5" />
                        定时
                      </TabsTrigger>
                      <TabsTrigger value="immediate" className="px-2.5">
                        <Send className="h-3.5 w-3.5" />
                        立即
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                  <kbd className="hidden rounded border border-border bg-surface px-1.5 py-0.5 font-mono text-[11px] leading-none text-muted-foreground sm:inline-block">
                    Ctrl+Enter
                  </kbd>
                </div>
              )}

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting}
                  onClick={handleRequestClose}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  variant="default"
                  size="sm"
                  disabled={
                    submitting ||
                    (sendMode === 'scheduled' && Boolean(timeValidationError)) ||
                    senders.length === 0
                  }
                  onClick={() => void handleSubmit(false)}
                >
                  {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  {sendMode === 'immediate' ? (
                    <>
                      {!submitting && <Send className="h-3.5 w-3.5" />}
                      立即发送
                    </>
                  ) : isEditing ? (
                    '保存修改'
                  ) : (
                    '创建定时预约'
                  )}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* No-draft discard confirmation */}
      <AlertDialog open={discardDialogOpen} onOpenChange={setDiscardDialogOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {isEditing ? '放弃本次修改？' : '放弃未保存的邮件？'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isEditing
                ? 'DMail 不设草稿箱。离开后本次编辑内容不会保存，原待发送预约将保持不变。'
                : 'DMail 不设草稿箱。关闭后当前撰写的内容不会保留，也不会创建预约。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>继续编辑</AlertDialogCancel>
            <AlertDialogAction
              onClick={handleConfirmDiscard}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              确认放弃
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
