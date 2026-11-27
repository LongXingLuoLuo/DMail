import * as React from 'react'
import {
  AlertTriangle,
  Clock,
  Loader2,
  Maximize2,
  Minimize2,
  Plus,
  Send,
  ShieldCheck,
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
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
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
import {
  formatCountdown,
  formatDatePart,
  formatSmtpEndpoint,
  formatTimeMsPart,
  getLocalTimezoneLabel,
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
  nowMs: number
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
  nowMs,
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

  // 无发件人或点击快捷添加发件人时的内联表单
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

  const timezone = React.useMemo(() => getLocalTimezoneLabel(), [])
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
    setInlineSenderOpen(currentSenders.length === 0)
    setInlineSenderEmail('')
    setInlineSenderName('')
    setProbeOpen(false)
    setProbeRunning(false)
    setProbeSteps([])
    probeReqIdRef.current += 1
  }, [open, request])

  // 当撰写器已打开且发件人列表本身发生增删变更时同步校验当前选中发件人
  React.useEffect(() => {
    if (!open) return
    if (senders.length === 0) {
      setInlineSenderOpen(true)
      setSenderEmail('')
      return
    }
    setSenderEmail((prev) => {
      if (!prev) return prev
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
    if (parsedScheduledAt <= nowMs + 1000) {
      return '预约时刻必须晚于当前系统时间，请调整预设或时间'
    }
    return null
  }, [sendMode, parsedScheduledAt, nowMs])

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
      if (e.ctrlKey && e.key === 'Enter') {
        e.preventDefault()
        void handleSubmit(false)
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [open, discardDialogOpen, handleSubmit])

  const originalStillScheduled =
    !isEditing ||
    tasks.find((t) => t.id === request?.task?.id)?.status === 'scheduled'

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
              : 'max-h-[90vh] w-[92vw] max-w-[720px]'
          )}
        >
          {/* Header */}
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-border px-5">
            <div className="flex items-center gap-2.5 min-w-0">
              <DialogTitle>
                {isEditing
                  ? '编辑待发送预约'
                  : request?.mode === 'copy'
                    ? '复制为新预约'
                    : '新建邮件'}
              </DialogTitle>
              <DialogDescription className="hidden sm:inline truncate">
                {isEditing
                  ? '保存时更新原预约并再次校验状态'
                  : isSmtpRelaySender
                    ? '无草稿箱 · 经认证 SMTP 服务器提交'
                    : '无草稿箱 · 经内置直投引擎投递'}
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
              <Button
                type="button"
                variant="ghost"
                size="icon-sm"
                onClick={handleRequestClose}
                aria-label="关闭撰写器"
              >
                <X className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {/* Body */}
          <div className="flex min-h-0 flex-1 flex-col gap-3.5 overflow-y-auto px-5 py-4">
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

            {/* Sender Row */}
            <div className="grid grid-cols-[68px_1fr] items-start gap-x-3 gap-y-2">
              <Label className="pt-2 text-xs text-muted-foreground">发件人</Label>
              <div className="space-y-2 min-w-0">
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
                      <SelectTrigger className="flex-1">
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
                                <span className="ml-1.5 text-[10px] text-cobalt">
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
                          onClick={() => setInlineSenderOpen((v) => !v)}
                          aria-label="快捷添加发件人"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </Button>
                      </TooltipTrigger>
                      <TooltipContent>内联快捷添加发件人</TooltipContent>
                    </Tooltip>
                  </div>
                ) : (
                  <div className="flex items-center justify-between rounded-md border border-dashed border-amber-500/45 bg-amber-500/[0.06] px-3 py-2 text-xs">
                    <span className="text-amber-800 dark:text-amber-300">
                      当前尚未配置发件人，请先添加发件邮箱（推荐在「设置 → 发件人」配置认证 SMTP）
                    </span>
                    {!inlineSenderOpen && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        onClick={() => setInlineSenderOpen(true)}
                      >
                        <Plus className="h-3 w-3" />
                        添加发件人
                      </Button>
                    )}
                  </div>
                )}

                {selectedSender && isSmtpRelaySender && (
                  <div className="flex flex-wrap items-center gap-1.5 rounded-md border border-emerald-500/25 bg-emerald-500/[0.05] px-2.5 py-1.5 text-[11px] text-emerald-800 dark:text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      将经由认证 SMTP 服务器{' '}
                      <span className="tabular-mono font-medium">
                        {selectedSenderEndpoint || '已配置中继'}
                      </span>{' '}
                      提交发送
                    </span>
                    {!selectedSender.hasSmtpPassword && (
                      <span className="text-amber-700 dark:text-amber-400">
                        （尚未保存授权码，请先在「设置 → 发件人」补充）
                      </span>
                    )}
                  </div>
                )}

                {senderFallbackNotice && (
                  <p className="text-[11px] text-amber-700 dark:text-amber-400">
                    {senderFallbackNotice}
                  </p>
                )}

                {inlineSenderOpen && (
                  <div className="rounded-md border border-border bg-muted/35 p-3 space-y-2">
                    <div className="flex items-center justify-between text-[11px] font-medium text-foreground">
                      <span>快捷添加发件人（创建后自动选中）</span>
                      {senders.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setInlineSenderOpen(false)}
                          className="text-muted-foreground hover:text-foreground"
                        >
                          收起
                        </button>
                      )}
                    </div>
                    <div className="grid grid-cols-1 gap-2 sm:grid-cols-[1fr_170px_auto]">
                      <Input
                        value={inlineSenderEmail}
                        onChange={(e) => setInlineSenderEmail(e.target.value)}
                        placeholder="发件邮箱（必填，如 me@domain.com）"
                        className="h-7 text-xs"
                      />
                      <Input
                        value={inlineSenderName}
                        onChange={(e) => setInlineSenderName(e.target.value)}
                        placeholder="显示名称（可选）"
                        className="h-7 text-xs"
                      />
                      <Button
                        type="button"
                        size="sm"
                        className="h-7"
                        disabled={savingInlineSender}
                        onClick={() => void handleInlineAddSender()}
                      >
                        {savingInlineSender ? (
                          <Loader2 className="h-3 w-3 animate-spin" />
                        ) : null}
                        保存并选用
                      </Button>
                    </div>
                    <p className="text-[10px] leading-relaxed text-muted-foreground">
                      快捷添加默认使用「本机直投」；如需认证 SMTP 降低进垃圾箱或被标风险的概率，请前往「设置 → 发件人」配置授权码。
                    </p>
                  </div>
                )}
              </div>

              {/* Recipient Row */}
              <Label className="pt-2 text-xs text-muted-foreground">收件人</Label>
              <div className="space-y-2 min-w-0">
                <div className="flex items-center gap-1.5">
                  <RecipientCombobox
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
                          className="shrink-0 border-cobalt/40 text-cobalt hover:bg-blue-500/10 hover:text-cobalt"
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
                          className="shrink-0"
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
                  <div className="rounded-md border border-border bg-muted/30 p-2.5 space-y-2">
                    <div className="flex items-center justify-between text-[11px]">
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
                        className="text-muted-foreground hover:text-foreground"
                      >
                        收起
                      </button>
                    </div>
                    <ProbeStepsView steps={probeSteps} compact />
                  </div>
                )}
              </div>

              {/* Subject Row */}
              <Label htmlFor="compose-subject" className="pt-2 text-xs text-muted-foreground">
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

            {/* Body Editor */}
            <div className="flex min-h-[150px] flex-1 flex-col">
              <Textarea
                value={body}
                onChange={(e) => {
                  setBody(e.target.value)
                  setIsDirty(true)
                }}
                placeholder="输入邮件正文内容…"
                className={cn(
                  'min-h-[150px] flex-1 resize-none leading-6',
                  fullscreen && 'min-h-[260px]'
                )}
              />
            </div>

            {/* Delivery Mode & Schedule Section */}
            <div className="rounded-md border border-border bg-muted/25 p-3.5 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <Tabs
                  value={sendMode}
                  onValueChange={(v) => {
                    if (isEditing && v === 'immediate') return
                    setSendMode(v as TaskMode)
                    setIsDirty(true)
                    setSubmitError(null)
                  }}
                >
                  <TabsList>
                    <TabsTrigger value="scheduled">
                      <Clock className="h-3.5 w-3.5" />
                      定时发送
                    </TabsTrigger>
                    <TabsTrigger value="immediate" disabled={isEditing}>
                      <Send className="h-3.5 w-3.5" />
                      立即发送
                    </TabsTrigger>
                  </TabsList>
                </Tabs>

                {isEditing ? (
                  <span className="text-[11px] text-muted-foreground">
                    编辑模式锁定定时预约，更新原记录
                  </span>
                ) : (
                  <span className="tabular-mono text-[11px] text-muted-foreground">
                    时区：{timezone}
                  </span>
                )}
              </div>

              {sendMode === 'scheduled' ? (
                <div className="space-y-2.5">
                  {/* Relative Quick Presets */}
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="text-[11px] text-muted-foreground mr-1">快捷设定</span>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        applyTimeTs(Math.floor((Date.now() + 15_000) / 1000) * 1000)
                      }
                    >
                      +15秒
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        applyTimeTs(Math.floor((Date.now() + 60_000) / 1000) * 1000)
                      }
                    >
                      +1分钟
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() =>
                        applyTimeTs(Math.floor((Date.now() + 300_000) / 1000) * 1000)
                      }
                    >
                      +5分钟
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        const nextHour =
                          Math.ceil((Date.now() + 1000) / 3_600_000) * 3_600_000
                        applyTimeTs(nextHour)
                      }}
                    >
                      下个整点
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      size="xs"
                      onClick={() => {
                        const base = parsedScheduledAt ?? Date.now() + 60_000
                        applyTimeTs(Math.floor(base / 1000) * 1000)
                      }}
                    >
                      .000 归零
                    </Button>
                  </div>

                  {/* Date + Millisecond Time + Live Countdown */}
                  <div className="grid grid-cols-1 gap-2 sm:grid-cols-[155px_155px_1fr] items-center">
                    <Input
                      type="date"
                      value={dateStr}
                      onChange={(e) => {
                        setDateStr(e.target.value)
                        setIsDirty(true)
                        setSubmitError(null)
                      }}
                      className="tabular-mono text-xs"
                    />
                    <Input
                      type="text"
                      value={timeMsStr}
                      onChange={(e) => {
                        setTimeMsStr(e.target.value)
                        setIsDirty(true)
                        setSubmitError(null)
                      }}
                      placeholder="HH:mm:ss.SSS"
                      className="tabular-mono text-xs"
                    />
                    <div className="flex items-center justify-between sm:justify-end gap-2 text-xs">
                      {timeValidationError ? (
                        <span className="text-[11px] text-red-600 dark:text-red-400">
                          {timeValidationError}
                        </span>
                      ) : parsedScheduledAt ? (
                        <span className="text-[11px] text-muted-foreground">
                          距触发{' '}
                          <span className="tabular-mono font-medium text-cobalt">
                            {formatCountdown(parsedScheduledAt - nowMs)}
                          </span>
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              ) : (
                <p className="text-xs text-muted-foreground">
                  {isSmtpRelaySender
                    ? `点击「立即发送」后将跳过定时队列，直接经认证 SMTP（${selectedSenderEndpoint || '已配置中继'}）提交，并实时记录毫秒级耗时与实到时间。`
                    : '点击「立即发送」后将跳过定时队列，直接经内置直投引擎投递，并实时记录毫秒级耗时与实到时间。'}
                </p>
              )}
            </div>
          </div>

          {/* Footer */}
          <div className="flex shrink-0 items-center justify-between border-t border-border px-5 py-3">
            <span className="text-[11px] text-muted-foreground">
              {isEditing
                ? '不设草稿箱 · 取消将保留原预约'
                : '不设草稿箱 · Ctrl+Enter 快速提交'}
            </span>
            <div className="flex items-center gap-2">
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
