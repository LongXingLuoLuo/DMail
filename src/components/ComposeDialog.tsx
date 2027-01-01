import {
  normalizeQuickTimePresets, resolveQuickTimeItem, resolveNextHourTs, resolveZeroMsTs,
  formatQuickTimePreview, readLastScheduledAt, writeLastScheduledAt,
} from '@/lib/quick-time'
import * as React from 'react'
import { getCurrentWebview } from '@tauri-apps/api/webview'
import {
  AlertTriangle,
  Calendar as CalendarIcon,
  ChevronDown,
  Clock,
  ExternalLink,
  Eye,
  Image as ImageIcon,
  ImageDown,
  Loader2,
  Maximize2,
  Minimize2,
  Paperclip,
  Plus,
  Send,
  Upload,
  UserPlus,
  X,
} from 'lucide-react'
import { zhCN } from 'react-day-picker/locale'
import { toast } from 'sonner'
import {
  AttachmentCompressionBadge,
  AttachmentFileName,
  AttachmentIcon,
  formatCompressionSavedPercent,
  isPreviewableImageAttachment,
} from '@/components/AttachmentIcon'
import type { ImagePreviewItem } from '@/components/ImagePreviewDialog'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Calendar } from '@/components/ui/calendar'
import { Collapsible, CollapsibleContent } from '@/components/ui/collapsible'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
} from '@/components/ui/dropdown-menu'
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
import { PRECISION_TIME_ERROR, PrecisionTimeInput, validatePrecisionTime } from '@/components/PrecisionTimeInput'
import { RecipientCombobox } from '@/components/RecipientCombobox'
import { useNow } from '@/hooks/useNow'
import {
  discardRecoveryDraft,
  discardStagedAttachments,
  extractErrorMessage,
  inspectAttachmentPaths,
  isTauriRuntime,
  pickAttachmentPaths,
  saveRecoveryDraft,
} from '@/lib/backend'
import {
  countBodyChars,
  formatCountdown,
  formatDatePart,
  formatFileSize,
  formatSmtpEndpoint,
  formatTimeMsPart,
  getLocalTimezoneLabel,
  getShortOffsetLabel,
  getTaskBaseTimestamp,
  isCompressibleImageName,
  isValidEmail,
  MAX_ATTACHMENT_COUNT,
  MAX_TOTAL_ATTACHMENT_BYTES,
  normalizeEmail,
  parseDateAndTimeMs,
} from '@/lib/dmail-utils'
import {
  isPrivacyModeEnabled,
  maskEmail,
  maskFileName,
  maskName,
  maskTextEmails,
  usePrivacy,
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  AttachmentInput,
  AttachmentThumbnailSource,
  ComposeRequest,
  CreateTaskInput,
  MailTask,
  RecipientRecord,
  SaveDraftInput,
  SenderRecord,
  TaskMode,
} from '@/types/dmail'

type DraftLocalAttachment = {
  key: string
  kind: 'localPath'
  sourcePath: string
  originalFileName: string
  originalSizeBytes: number
  originalMimeType: string
  compressibleImage: boolean
  compressEvaluated: boolean
  stagedToken?: string
  compressedFileName?: string
  compressedSizeBytes?: number
  compressedMimeType?: string
  compressed?: boolean
}

type DraftAttachment =
  | ({
      key: string
      fileName: string
      originalFileName: string
      mimeType: string
      sizeBytes: number
      originalSizeBytes: number
      compressed: boolean
    } & Extract<AttachmentInput, { kind: 'existing' | 'existingDraft' }>)
  | DraftLocalAttachment

function resolveDraftAttachmentView(
  item: DraftAttachment,
  compressImages: boolean
): {
  fileName: string
  mimeType: string
  sizeBytes: number
  originalSizeBytes: number
  showCompressed: boolean
} {
  if (item.kind !== 'localPath') {
    const showCompressed =
      item.compressed && item.originalSizeBytes > item.sizeBytes
    return {
      fileName: item.fileName,
      mimeType: item.mimeType,
      sizeBytes: item.sizeBytes,
      originalSizeBytes: item.originalSizeBytes,
      showCompressed,
    }
  }
  const useCompressed =
    compressImages &&
    Boolean(item.compressed) &&
    typeof item.compressedSizeBytes === 'number' &&
    item.compressedSizeBytes < item.originalSizeBytes
  if (useCompressed) {
    return {
      fileName: item.compressedFileName || item.originalFileName,
      mimeType: item.compressedMimeType || item.originalMimeType,
      sizeBytes: item.compressedSizeBytes!,
      originalSizeBytes: item.originalSizeBytes,
      showCompressed: true,
    }
  }
  return {
    fileName: item.originalFileName,
    mimeType: item.originalMimeType,
    sizeBytes: item.originalSizeBytes,
    originalSizeBytes: item.originalSizeBytes,
    showCompressed: false,
  }
}

function collectStagedTokens(list: DraftAttachment[]): string[] {
  const tokens: string[] = []
  for (const item of list) {
    if (item.kind === 'localPath' && item.stagedToken) {
      tokens.push(item.stagedToken)
    }
  }
  return tokens
}

function serializeAttachment(item: DraftAttachment, compressImages: boolean): AttachmentInput {
  switch (item.kind) {
    case 'existing':
      return { kind: 'existing', sourceTaskId: item.sourceTaskId, attachmentId: item.attachmentId }
    case 'existingDraft':
      return { kind: 'existingDraft', sourceDraftId: item.sourceDraftId, attachmentId: item.attachmentId }
    case 'localPath':
      return compressImages && item.stagedToken
        ? { kind: 'staged', stagedToken: item.stagedToken }
        : { kind: 'localPath', sourcePath: item.sourcePath }
  }
}

function normalizePathKey(path: string): string {
  return path.trim().replace(/\//g, '\\').toLowerCase()
}

function resolveDraftAttachmentThumbnailSource(
  item: DraftAttachment,
  compressImages: boolean
): AttachmentThumbnailSource {
  switch (item.kind) {
    case 'existing':
      return { kind: 'task', taskId: item.sourceTaskId, attachmentId: item.attachmentId }
    case 'existingDraft':
      return { kind: 'draft', draftId: item.sourceDraftId, attachmentId: item.attachmentId }
    case 'localPath':
      return compressImages && item.stagedToken
        ? { kind: 'staged', stagedToken: item.stagedToken }
        : { kind: 'localPath', sourcePath: item.sourcePath }
  }
}

interface ComposeDialogProps {
  open: boolean
  request: ComposeRequest | null
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  tasks: MailTask[]
  settings: AppSettings
  nowMs?: number
  imagePreviewOpen?: boolean
  onClose: () => void
  onGoAddSender: () => void
  onQuickSaveRecipient: (email: string) => Promise<RecipientRecord | null>
  onSaveDraft: (input: SaveDraftInput) => Promise<void>
  onSubmitMail: (payload: CreateTaskInput & { editTaskId?: string }) =>
    Promise<{ ok: boolean; error?: string }>
  onPreviewImageAttachments?: (items: ImagePreviewItem[], initialIndex: number) => void
  onOpenAttachmentSource?: (fileName: string, source: AttachmentThumbnailSource) => void
}

export function ComposeDialog({
  open,
  request,
  senders,
  recipients,
  tasks,
  settings,
  imagePreviewOpen = false,
  onClose,
  onGoAddSender,
  onQuickSaveRecipient,
  onSaveDraft,
  onSubmitMail,
  onPreviewImageAttachments,
  onOpenAttachmentSource,
}: ComposeDialogProps) {
  const { privacyMode } = usePrivacy()
  const [fullscreen, setFullscreen] = React.useState(false)
  const [sendMode, setSendMode] = React.useState<TaskMode>('scheduled')
  const [senderEmail, setSenderEmail] = React.useState('')
  const [recipientEmail, setRecipientEmail] = React.useState('')
  const [subject, setSubject] = React.useState('')
  const [body, setBody] = React.useState('')
  const [attachments, setAttachments] = React.useState<DraftAttachment[]>([])
  const [compressImages, setCompressImages] = React.useState(
    settings.imageCompressEnabled
  )
  const [inspectingAttachments, setInspectingAttachments] = React.useState(false)
  const [inspectStatusLabel, setInspectStatusLabel] = React.useState('正在检查附件…')
  const [isDragOver, setIsDragOver] = React.useState(false)
  const [dateStr, setDateStr] = React.useState('')
  const [timeMsStr, setTimeMsStr] = React.useState('')
  const [isDirty, setIsDirty] = React.useState(false)
  const [discardAction, setDiscardAction] = React.useState<'close' | 'addSender' | null>(null)
  const discardDialogOpen = discardAction !== null
  const [submitError, setSubmitError] = React.useState<string | null>(null)
  const [submitting, setSubmitting] = React.useState(false)
  const commitInProgress = React.useRef(false)
  const recoveryTimer = React.useRef<number>()
  const recoveryWrite = React.useRef<Promise<void>>(Promise.resolve())

  const [savingQuickRecipient, setSavingQuickRecipient] = React.useState(false)

  // 日期选择器 & 快捷预设时间菜单开关
  const [datePickerOpen, setDatePickerOpen] = React.useState(false)
  const [presetOpen, setPresetOpen] = React.useState(false)
  const bodyTextareaRef = React.useRef<HTMLTextAreaElement | null>(null)

  // 仅在弹窗打开且为定时发送模式时启用 250ms 实时时钟，关闭或立即模式零定时器开销
  const liveNowMs = useNow(250, open && sendMode === 'scheduled')

  const timezone = React.useMemo(() => getLocalTimezoneLabel(), [])
  const shortTimezone = React.useMemo(() => getShortOffsetLabel(), [])
  const isEditing = request?.mode === 'edit' && Boolean(request.task)
  const draft = request?.mode === 'draft' ? request.draft : undefined

  // 发件人回退提示（当编辑/复制记录的原发件人已被删除时提示）
  const [senderFallbackNotice, setSenderFallbackNotice] = React.useState<string | null>(null)
  // 记录最新引用，避免初始化 effect 与列表/配置变更发生竞态
  const sendersRef = React.useRef(senders)
  sendersRef.current = senders
  const settingsRef = React.useRef(settings)
  settingsRef.current = settings
  const attachmentsRef = React.useRef(attachments)
  attachmentsRef.current = attachments
  const compressImagesRef = React.useRef(compressImages)
  compressImagesRef.current = compressImages
  const draftSessionIdRef = React.useRef(0)
  const inFlightInspectCountRef = React.useRef(0)

  const beginAttachmentInspect = React.useCallback(
    (sessionId: number, label = '正在检查附件…') => {
      if (sessionId !== draftSessionIdRef.current) return false
      inFlightInspectCountRef.current += 1
      setInspectStatusLabel(label)
      setInspectingAttachments(true)
      return true
    },
    []
  )

  const endAttachmentInspect = React.useCallback((sessionId: number) => {
    if (sessionId !== draftSessionIdRef.current) return
    inFlightInspectCountRef.current = Math.max(0, inFlightInspectCountRef.current - 1)
    setInspectingAttachments(inFlightInspectCountRef.current > 0)
  }, [])

  React.useEffect(() => {
    return () => {
      void discardStagedAttachments(collectStagedTokens(attachmentsRef.current)).catch(() => {})
    }
  }, [])

  React.useEffect(() => {
    draftSessionIdRef.current += 1
    inFlightInspectCountRef.current = 0
    setInspectingAttachments(false)
    setIsDragOver(false)

    void discardStagedAttachments(collectStagedTokens(attachmentsRef.current)).catch(() => {})

    if (!open || !request) {
      attachmentsRef.current = []
      setAttachments([])
      return
    }
    const currentSenders = sendersRef.current
    const defaultSender =
      currentSenders.find((s) => s.isDefault)?.email ?? currentSenders[0]?.email ?? ''

    if (request.mode === 'draft' && request.draft) {
      const saved = request.draft
      const matchedProfile = currentSenders.find(
        (sender) => normalizeEmail(sender.email) === normalizeEmail(saved.senderEmail)
      )
      setSenderEmail(matchedProfile?.email ?? '')
      setSenderFallbackNotice(saved.senderEmail && !matchedProfile
        ? '原发件人已删除，请选择新的发件人。'
        : null)
      setRecipientEmail(saved.recipientEmail)
      setSubject(saved.subject)
      setBody(saved.body)
      const rawDraftAttachments = saved.attachments ?? []
      const availableDraftAttachments = rawDraftAttachments.filter(
        (attachment) => !attachment.purged && Boolean(attachment.storageKey)
      )
      const purgedDraftAttachmentCount =
        rawDraftAttachments.length - availableDraftAttachments.length
      const initialAttachments: DraftAttachment[] = availableDraftAttachments.map(
        (attachment) => ({
          ...attachment,
          key: `existingDraft:${saved.id}:${attachment.id}`,
          kind: 'existingDraft',
          sourceDraftId: saved.id,
          attachmentId: attachment.id,
        })
      )
      attachmentsRef.current = initialAttachments
      setAttachments(initialAttachments)
      if (purgedDraftAttachmentCount > 0) {
        toast.info(
          `有 ${purgedDraftAttachmentCount} 个附件的本地副本已清理，已自动跳过，如需附带请重新添加`
        )
      }
      const targetTs = saved.scheduledAt ??
        Math.floor((Date.now() + 5 * 60 * 1000) / 1000) * 1000
      const missingSchedule = saved.mode === 'scheduled' && saved.scheduledAt == null
      setDateStr(missingSchedule ? '' : formatDatePart(targetTs))
      setTimeMsStr(missingSchedule ? '' : formatTimeMsPart(targetTs))
      setSendMode(saved.mode)
    } else if (request.task && (request.mode === 'edit' || request.mode === 'copy')) {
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
      const rawTaskAttachments = t.attachments ?? []
      const availableTaskAttachments = rawTaskAttachments.filter(
        (att) => !att.purged && Boolean(att.storageKey)
      )
      const purgedTaskAttachmentCount =
        rawTaskAttachments.length - availableTaskAttachments.length
      const initialAttachments: DraftAttachment[] = availableTaskAttachments.map((att) => ({
        key: `existing:${t.id}:${att.id}`,
        kind: 'existing',
        sourceTaskId: t.id,
        attachmentId: att.id,
        fileName: att.fileName,
        originalFileName: att.originalFileName,
        mimeType: att.mimeType,
        sizeBytes: att.sizeBytes,
        originalSizeBytes: att.originalSizeBytes,
        compressed: att.compressed,
      }))
      attachmentsRef.current = initialAttachments
      setAttachments(initialAttachments)
      if (purgedTaskAttachmentCount > 0) {
        toast.info(
          `有 ${purgedTaskAttachmentCount} 个附件的本地副本已清理，已自动跳过，如需附带请重新添加`
        )
      }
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
      attachmentsRef.current = []
      setAttachments([])
      setDateStr(formatDatePart(targetTs))
      setTimeMsStr(formatTimeMsPart(targetTs))
      setSendMode('scheduled')
    }

    const defaultCompress = request.draft?.compressImages ?? settingsRef.current.imageCompressEnabled
    compressImagesRef.current = defaultCompress
    setCompressImages(defaultCompress)
    setFullscreen(false)
    setIsDirty(false)
    setDiscardAction(null)
    setSubmitError(null)
    setSubmitting(false)
    setDatePickerOpen(false)
    setPresetOpen(false)
  }, [open, request])

  // 当撰写器已打开且发件人列表本身发生增删变更时同步校验当前选中发件人
  React.useEffect(() => {
    if (!open) return
    if (senders.length === 0) {
      setSenderEmail('')
      return
    }
    setSenderEmail((prev) => {
      if (draft) {
        return senders.some((s) => normalizeEmail(s.email) === normalizeEmail(prev)) ? prev : ''
      }
      if (!prev) return senders.find((s) => s.isDefault)?.email ?? senders[0].email
      const stillExists = senders.some(
        (s) => normalizeEmail(s.email) === normalizeEmail(prev)
      )
      if (stillExists) return prev
      return senders.find((s) => s.isDefault)?.email ?? senders[0].email
    })
  }, [draft, open, senders])

  const selectedSender = React.useMemo(
    () =>
      senders.find((s) => normalizeEmail(s.email) === normalizeEmail(senderEmail)) ??
      null,
    [senders, senderEmail]
  )

  const selectedDateObj = React.useMemo(() => {
    const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
    if (!m) return undefined
    const y = Number(m[1])
    const mo = Number(m[2])
    const d = Number(m[3])
    const dt = new Date(y, mo - 1, d)
    if (
      Number.isNaN(dt.getTime()) ||
      dt.getFullYear() !== y ||
      dt.getMonth() !== mo - 1 ||
      dt.getDate() !== d
    ) {
      return undefined
    }
    return dt
  }, [dateStr])

  const todayDateStr = formatDatePart(liveNowMs)
  const startOfToday = React.useMemo(() => {
    const [y, mo, d] = todayDateStr.split('-').map(Number)
    return new Date(y, mo - 1, d)
  }, [todayDateStr])

  const timeValidation = React.useMemo(() => validatePrecisionTime(timeMsStr), [timeMsStr])
  const parsedScheduledAt = React.useMemo(
    () => timeValidation.valid ? parseDateAndTimeMs(dateStr, timeMsStr) : null,
    [dateStr, timeMsStr, timeValidation.valid]
  )

  const presets = React.useMemo(
    () => normalizeQuickTimePresets(settings.quickTimePresets),
    [settings.quickTimePresets]
  )
  const lastScheduledAt = presetOpen && presets.rememberLastScheduled ? readLastScheduledAt() : null
  type Row = { id: string; label: string; preview?: string; resolve: () => number }
  const relative: Row[] = []
  const clocks: Row[] = []
  const tools: Row[] = []
  for (const item of presets.items) {
    const group = item.kind === 'relative' ? relative : clocks
    group.push({
      id: item.id,
      ...resolveQuickTimeItem(item, liveNowMs),
      resolve: () => resolveQuickTimeItem(item).ts,
    })
  }
  if (presets.showNextHour) {
    const ts = resolveNextHourTs(liveNowMs)
    relative.push({
      id: 'nextHour', label: '下个整点', preview: formatQuickTimePreview(ts, ts).slice(0, 5),
      resolve: () => resolveNextHourTs(),
    })
  }
  if (presets.showZeroMs) {
    tools.push({ id: 'zeroMs', label: '.000 毫秒归零', resolve: () => resolveZeroMsTs(parsedScheduledAt) })
  }
  const presetGroups = [relative, clocks, tools].filter(group => group.length > 0)
  const showLastScheduled = lastScheduledAt !== null && lastScheduledAt > liveNowMs + 1000
  const originalDraftTimeExpired =
    sendMode === 'scheduled' &&
    parsedScheduledAt !== null &&
    parsedScheduledAt === draft?.scheduledAt &&
    parsedScheduledAt <= liveNowMs

  const draftInput = React.useMemo<SaveDraftInput>(() => ({
    id: draft?.id,
    senderEmail,
    recipientEmail,
    subject,
    body,
    mode: sendMode,
    scheduledAt: sendMode === 'scheduled' ? parsedScheduledAt ?? undefined : undefined,
    timezone,
    attachments: attachments.map((item) => serializeAttachment(item, compressImages)),
    compressImages,
  }), [draft?.id, senderEmail, recipientEmail, subject, body, sendMode, parsedScheduledAt,
    timezone, attachments, compressImages])

  const bodyCharCount = React.useMemo(() => countBodyChars(body), [body])

  const hasComposeContent = Boolean(
    subject.trim() || body.trim() || attachments.length > 0
  )

  const hasDraftContent = Boolean(
    hasComposeContent || recipientEmail.trim()
  )

  const shouldConfirmDiscard =
    isDirty && (isEditing || Boolean(draft) || hasComposeContent)

  const cancelRecoveryTimer = React.useCallback(() => {
    window.clearTimeout(recoveryTimer.current)
    recoveryTimer.current = undefined
  }, [])

  React.useEffect(() => {
    if (!open || !isDirty || submitting || inspectingAttachments) return
    let canceled = false
    recoveryTimer.current = window.setTimeout(() => {
      recoveryWrite.current = recoveryWrite.current.then(async () => {
        if (canceled || commitInProgress.current) return
        if (hasDraftContent) {
          await saveRecoveryDraft(draftInput)
        } else {
          await discardRecoveryDraft()
        }
      }).catch(() => {})
    }, 1500)
    return () => {
      canceled = true
      cancelRecoveryTimer()
    }
  }, [open, isDirty, submitting, inspectingAttachments, hasDraftContent, draftInput,
    cancelRecoveryTimer])

  const beginCommit = React.useCallback(() => {
    commitInProgress.current = true
    cancelRecoveryTimer()
    setSubmitting(true)
    // A running snapshot must finish before its sources are consumed or it is cleared.
    return recoveryWrite.current
  }, [cancelRecoveryTimer])

  const endCommit = React.useCallback(() => {
    commitInProgress.current = false
    setSubmitting(false)
  }, [])

  const finishSavedCompose = React.useCallback(async () => {
    await discardRecoveryDraft().catch(() => {})
    void discardStagedAttachments(collectStagedTokens(attachmentsRef.current)).catch(() => {})
    attachmentsRef.current = []
    setAttachments([])
    setIsDirty(false)
  }, [])

  const scheduledTimeInputError = !dateStr.trim()
    ? '请先选择预约日期'
    : timeValidation.message ?? (parsedScheduledAt === null ? PRECISION_TIME_ERROR : null)
  const scheduledTimeTooSoon = '预约时刻必须晚于当前系统时间，请调整预设或时间'

  const timeValidationError = React.useMemo(() => {
    if (sendMode !== 'scheduled') return null
    if (scheduledTimeInputError) return scheduledTimeInputError
    if (parsedScheduledAt !== null && parsedScheduledAt <= liveNowMs + 1000) {
      return scheduledTimeTooSoon
    }
    return null
  }, [sendMode, scheduledTimeInputError, parsedScheduledAt, liveNowMs, scheduledTimeTooSoon])

  const timeValidationShortLabel = React.useMemo(() => {
    if (!timeValidationError) return null
    if (!dateStr.trim()) return '请选择日期'
    if (timeValidation.hasFormatError) return '时间格式无效'
    if (timeValidation.hasRangeError) return '时间超出范围'
    if (parsedScheduledAt === null) return '时间格式无效'
    return '需晚于当前时间'
  }, [timeValidationError, dateStr, parsedScheduledAt, timeValidation])

  const recipientSaved = React.useMemo(
    () =>
      recipients.some(
        (r) => normalizeEmail(r.email) === normalizeEmail(recipientEmail)
      ),
    [recipients, recipientEmail]
  )

  const showQuickSaveRecipient =
    isValidEmail(recipientEmail) && !recipientSaved

  const totalAttachmentBytes = React.useMemo(
    () =>
      attachments.reduce(
        (sum, item) => sum + resolveDraftAttachmentView(item, compressImages).sizeBytes,
        0
      ),
    [attachments, compressImages]
  )

  const hasLocalCompressibleImage = React.useMemo(
    () =>
      attachments.some(
        (item) => item.kind === 'localPath' && item.compressibleImage
      ),
    [attachments]
  )

  const attachmentBlockingError = React.useMemo(() => {
    if (attachments.length > MAX_ATTACHMENT_COUNT) {
      return `单封邮件最多支持 ${MAX_ATTACHMENT_COUNT} 个附件，请移除多余附件`
    }
    if (totalAttachmentBytes > MAX_TOTAL_ATTACHMENT_BYTES) {
      return !compressImages && hasLocalCompressibleImage
        ? `附件总大小 ${formatFileSize(totalAttachmentBytes)} 已超过 25 MB 上限，可开启「自动压缩图片」或移除部分附件`
        : `附件总大小 ${formatFileSize(totalAttachmentBytes)} 已超过 25 MB 上限，请移除部分附件`
    }
    return null
  }, [
    attachments.length,
    totalAttachmentBytes,
    compressImages,
    hasLocalCompressibleImage,
  ])

  const compressionPolicySummary = React.useMemo(() => {
    const dimText =
      settings.imageMaxDimension > 0
        ? `缩放至 ≤${settings.imageMaxDimension}px 并以 ${settings.imageQuality}% 画质压缩`
        : `保留原分辨率并以 ${settings.imageQuality}% 画质压缩`
    return dimText
  }, [settings.imageMaxDimension, settings.imageQuality])

  const addAttachmentPaths = React.useCallback(
    async (rawPaths: string[], providedSessionId?: number) => {
      if (commitInProgress.current) return
      const sessionId = providedSessionId ?? draftSessionIdRef.current
      if (sessionId !== draftSessionIdRef.current) return

      const current = attachmentsRef.current
      const existingLocalKeys = new Set(
        current
          .filter((item): item is DraftLocalAttachment => item.kind === 'localPath')
          .map((item) => normalizePathKey(item.sourcePath))
      )

      const uniqueNewPaths: string[] = []
      const batchSeen = new Set<string>()
      let duplicateCount = 0

      for (const raw of rawPaths) {
        const trimmed = raw.trim()
        if (!trimmed) continue
        const key = normalizePathKey(trimmed)
        if (existingLocalKeys.has(key) || batchSeen.has(key)) {
          duplicateCount += 1
          continue
        }
        batchSeen.add(key)
        uniqueNewPaths.push(trimmed)
      }

      if (uniqueNewPaths.length === 0) {
        if (duplicateCount > 0) {
          toast.info('所选文件已在附件列表中')
        }
        return
      }

      const remainingSlots = MAX_ATTACHMENT_COUNT - current.length
      if (remainingSlots <= 0) {
        toast.error(`单封邮件最多只能添加 ${MAX_ATTACHMENT_COUNT} 个附件`)
        return
      }

      let truncated = false
      let pathsToInspect = uniqueNewPaths
      if (uniqueNewPaths.length > remainingSlots) {
        pathsToInspect = uniqueNewPaths.slice(0, remainingSlots)
        truncated = true
      }

      const shouldCompressNow = compressImagesRef.current
      const statusLabel =
        shouldCompressNow && pathsToInspect.some((p) => isCompressibleImageName(p))
          ? '正在压缩图片…'
          : '正在检查附件…'

      if (!beginAttachmentInspect(sessionId, statusLabel)) return
      try {
        const inspected = await inspectAttachmentPaths(
          pathsToInspect,
          shouldCompressNow
        )
        if (sessionId !== draftSessionIdRef.current) {
          const staleTokens = inspected
            .map((item) => item.stagedToken)
            .filter((token): token is string => Boolean(token))
          if (staleTokens.length > 0) {
            void discardStagedAttachments(staleTokens).catch(() => {})
          }
          return
        }
        if (inspected.length === 0) {
          return
        }

        const latest = attachmentsRef.current
        const latestLocalKeys = new Set(
          latest
            .filter((item): item is DraftLocalAttachment => item.kind === 'localPath')
            .map((item) => normalizePathKey(item.sourcePath))
        )
        const availableSlots = MAX_ATTACHMENT_COUNT - latest.length
        const toAdd: DraftAttachment[] = []
        const unusedTokens: string[] = []

        for (const item of inspected) {
          const pathKey = normalizePathKey(item.sourcePath)
          if (toAdd.length >= availableSlots) {
            truncated = true
            if (item.stagedToken) unusedTokens.push(item.stagedToken)
            continue
          }
          if (latestLocalKeys.has(pathKey)) {
            if (item.stagedToken) unusedTokens.push(item.stagedToken)
            continue
          }
          latestLocalKeys.add(pathKey)

          const evaluated = shouldCompressNow || !item.compressibleImage
          const isCompressedResult = shouldCompressNow && item.compressed
          toAdd.push({
            key: `local:${pathKey}`,
            kind: 'localPath',
            sourcePath: item.sourcePath,
            originalFileName: item.originalFileName || item.fileName,
            originalSizeBytes: item.originalSizeBytes,
            originalMimeType: item.mimeType,
            compressibleImage: item.compressibleImage,
            compressEvaluated: evaluated,
            stagedToken: isCompressedResult ? item.stagedToken : undefined,
            compressedFileName: isCompressedResult ? item.fileName : undefined,
            compressedSizeBytes: isCompressedResult ? item.sizeBytes : undefined,
            compressedMimeType: isCompressedResult ? item.mimeType : undefined,
            compressed: isCompressedResult,
          })
          if (!isCompressedResult && item.stagedToken) {
            unusedTokens.push(item.stagedToken)
          }
        }

        if (unusedTokens.length > 0) {
          void discardStagedAttachments(unusedTokens).catch(() => {})
        }

        if (toAdd.length > 0) {
          const nextAttachments = [...latest, ...toAdd]
          attachmentsRef.current = nextAttachments
          setAttachments(nextAttachments)
          setIsDirty(true)
          setSubmitError(null)
        }
        if (truncated) {
          toast.warning(
            `单封邮件最多 ${MAX_ATTACHMENT_COUNT} 个附件，已保留前 ${MAX_ATTACHMENT_COUNT} 个`
          )
        }
      } catch (err) {
        if (sessionId !== draftSessionIdRef.current) return
        toast.error('添加附件失败', {
          description: maskTextEmails(
            extractErrorMessage(err, '无法读取所选本地文件'),
            isPrivacyModeEnabled()
          ),
        })
      } finally {
        endAttachmentInspect(sessionId)
      }
    },
    [beginAttachmentInspect, endAttachmentInspect]
  )

  const compressPendingLocalAttachments = React.useCallback(
    async (pendingPaths: string[], sessionId: number) => {
      if (pendingPaths.length === 0 || sessionId !== draftSessionIdRef.current) {
        return
      }
      if (!beginAttachmentInspect(sessionId, '正在压缩图片…')) return
      try {
        const inspected = await inspectAttachmentPaths(pendingPaths, true)
        if (sessionId !== draftSessionIdRef.current) {
          const staleTokens = inspected
            .map((item) => item.stagedToken)
            .filter((token): token is string => Boolean(token))
          if (staleTokens.length > 0) {
            void discardStagedAttachments(staleTokens).catch(() => {})
          }
          return
        }

        const inspectedByKey = new Map(
          inspected.map((item) => [normalizePathKey(item.sourcePath), item])
        )
        const usedKeys = new Set<string>()
        const unusedTokens: string[] = []

        const nextAttachments = attachmentsRef.current.map((item) => {
          if (item.kind !== 'localPath') return item
          const pathKey = normalizePathKey(item.sourcePath)
          const match = inspectedByKey.get(pathKey)
          if (!match) return item
          usedKeys.add(pathKey)

          if (item.stagedToken && item.stagedToken !== match.stagedToken) {
            unusedTokens.push(item.stagedToken)
          }

          const isCompressedResult = match.compressed
          if (!isCompressedResult && match.stagedToken) {
            unusedTokens.push(match.stagedToken)
          }
          return {
            ...item,
            originalFileName: match.originalFileName || item.originalFileName,
            originalSizeBytes: match.originalSizeBytes,
            compressibleImage: match.compressibleImage,
            compressEvaluated: true,
            stagedToken: isCompressedResult ? match.stagedToken : undefined,
            compressedFileName: isCompressedResult ? match.fileName : undefined,
            compressedSizeBytes: isCompressedResult ? match.sizeBytes : undefined,
            compressedMimeType: isCompressedResult ? match.mimeType : undefined,
            compressed: isCompressedResult,
          }
        })

        for (const [pathKey, match] of inspectedByKey.entries()) {
          if (!usedKeys.has(pathKey) && match.stagedToken) {
            unusedTokens.push(match.stagedToken)
          }
        }
        if (unusedTokens.length > 0) {
          void discardStagedAttachments(unusedTokens).catch(() => {})
        }

        attachmentsRef.current = nextAttachments
        setAttachments(nextAttachments)
      } catch (err) {
        if (sessionId !== draftSessionIdRef.current) return
        toast.error('压缩图片失败', {
          description: maskTextEmails(
            extractErrorMessage(err, '无法压缩已选图片，将保留原图'),
            isPrivacyModeEnabled()
          ),
        })
      } finally {
        endAttachmentInspect(sessionId)
      }
    },
    [beginAttachmentInspect, endAttachmentInspect]
  )

  const addAttachmentPathsRef = React.useRef(addAttachmentPaths)
  addAttachmentPathsRef.current = addAttachmentPaths

  const handlePickAttachments = async () => {
    if (submitting || inspectingAttachments || inFlightInspectCountRef.current > 0) {
      return
    }
    if (attachmentsRef.current.length >= MAX_ATTACHMENT_COUNT) {
      toast.error(`单封邮件最多只能添加 ${MAX_ATTACHMENT_COUNT} 个附件`)
      return
    }
    const sessionId = draftSessionIdRef.current
    if (!beginAttachmentInspect(sessionId, '正在选择附件…')) return
    try {
      const paths = await pickAttachmentPaths()
      if (sessionId !== draftSessionIdRef.current) return
      if (paths.length > 0) {
        await addAttachmentPaths(paths, sessionId)
      }
    } catch (err) {
      if (sessionId !== draftSessionIdRef.current) return
      toast.error('无法打开文件选择器', {
        description: maskTextEmails(
          extractErrorMessage(err, '请稍后重试'),
          isPrivacyModeEnabled()
        ),
      })
    } finally {
      endAttachmentInspect(sessionId)
    }
  }

  const handleRemoveAttachment = (key: string) => {
    if (commitInProgress.current) return
    const target = attachmentsRef.current.find((item) => item.key === key)
    if (target && target.kind === 'localPath' && target.stagedToken) {
      void discardStagedAttachments([target.stagedToken]).catch(() => {})
    }
    const next = attachmentsRef.current.filter((item) => item.key !== key)
    attachmentsRef.current = next
    setAttachments(next)
    setIsDirty(true)
    setSubmitError(null)
  }

  const handleToggleCompressImages = () => {
    if (submitting || inspectingAttachments || inFlightInspectCountRef.current > 0) {
      return
    }
    const nextCompress = !compressImagesRef.current
    compressImagesRef.current = nextCompress
    setCompressImages(nextCompress)
    setIsDirty(true)
    setSubmitError(null)

    if (nextCompress) {
      const pendingPaths = attachmentsRef.current
        .filter(
          (item): item is DraftLocalAttachment =>
            item.kind === 'localPath' &&
            item.compressibleImage &&
            !item.compressEvaluated
        )
        .map((item) => item.sourcePath)
      if (pendingPaths.length > 0) {
        void compressPendingLocalAttachments(
          pendingPaths,
          draftSessionIdRef.current
        )
      }
    }
  }

  // Tauri 原生文件拖拽监听（仅在撰写器打开且位于 Tauri 运行时生效）
  React.useEffect(() => {
    if (!open || !isTauriRuntime()) {
      setIsDragOver(false)
      return
    }
    let disposed = false
    let unlisten: (() => void) | null = null

    void (async () => {
      try {
        const fn = await getCurrentWebview().onDragDropEvent((event) => {
          if (disposed) return
          const kind = event.payload.type
          if (kind === 'enter' || kind === 'over') {
            setIsDragOver(true)
          } else if (kind === 'leave') {
            setIsDragOver(false)
          } else if (kind === 'drop') {
            setIsDragOver(false)
            if (event.payload.paths.length > 0) {
              void addAttachmentPathsRef.current(event.payload.paths)
            }
          }
        })
        if (disposed) {
          fn()
        } else {
          unlisten = fn
        }
      } catch (err) {
        console.error('[DMail] Failed to bind webview drag-drop listener:', err)
      }
    })()

    return () => {
      disposed = true
      setIsDragOver(false)
      unlisten?.()
    }
  }, [open])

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

  const discardWithoutPrompt = (leave: () => void) => {
    if (isDirty) {
      cancelRecoveryTimer()
      void discardRecoveryDraft().catch(() => {})
      setIsDirty(false)
    }
    leave()
  }

  const handleRequestClose = () => {
    if (commitInProgress.current) return
    if (shouldConfirmDiscard) {
      setDiscardAction('close')
    } else {
      discardWithoutPrompt(onClose)
    }
  }

  const handleRequestAddSender = () => {
    if (commitInProgress.current) return
    if (shouldConfirmDiscard) {
      setDiscardAction('addSender')
    } else {
      discardWithoutPrompt(onGoAddSender)
    }
  }

  const leaveComposer = (action: typeof discardAction) => {
    setDiscardAction(null)
    if (action === 'addSender') {
      onGoAddSender()
    } else {
      onClose()
    }
  }

  const handleConfirmDiscard = async () => {
    if (commitInProgress.current) return
    await beginCommit()
    try {
      await discardRecoveryDraft().catch(() => {})
      setIsDirty(false)
      leaveComposer(discardAction)
    } finally {
      endCommit()
    }
  }

  const handleSaveDraft = async () => {
    if (commitInProgress.current || inFlightInspectCountRef.current > 0) return
    setSubmitError(null)
    await beginCommit()
    try {
      await onSaveDraft(draftInput)
      await finishSavedCompose()
      leaveComposer(discardAction)
    } catch (err) {
      setSubmitError(extractErrorMessage(err, '保存草稿失败，请重试'))
    } finally {
      endCommit()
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

  const handleSubmit = React.useCallback(
    async (forceCreateNew = false) => {
      if (commitInProgress.current || inFlightInspectCountRef.current > 0) {
        return
      }
      setSubmitError(null)
      if (!selectedSender) {
        setSubmitError('请先配置并选择一个认证 SMTP 发件人')
        return
      }
      if (!selectedSender.hasSmtpPassword) {
        setSubmitError('当前发件人尚未保存 SMTP 授权码，请前往「发件账号」补充')
        return
      }
      if (!selectedSender.smtpHost.trim() || !selectedSender.smtpPort || !selectedSender.smtpUsername.trim()) {
        setSubmitError('当前发件人的 SMTP 配置不完整，请前往「发件账号」补充')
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
      if (attachmentBlockingError) {
        setSubmitError(attachmentBlockingError)
        return
      }
      const effectiveMode: TaskMode = forceCreateNew ? 'scheduled' : sendMode
      if (effectiveMode === 'scheduled') {
        if (scheduledTimeInputError || parsedScheduledAt === null) {
          setSubmitError(scheduledTimeInputError ?? PRECISION_TIME_ERROR)
          return
        }
        if (parsedScheduledAt <= Date.now() + 1000) {
          setSubmitError(scheduledTimeTooSoon)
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

      await beginCommit()
      try {
        const res = await onSubmitMail({
          ...draftInput,
          sourceDraftId: draft?.id,
          editTaskId: editingId,
          mode: effectiveMode,
          senderEmail: selectedSender.email,
          recipientEmail: recipientEmail.trim(),
          subject: subject.trim(),
          scheduledAt: effectiveMode === 'scheduled' ? parsedScheduledAt ?? undefined : undefined,
        })

        if (!res.ok) {
          setSubmitError(res.error || '提交失败，请检查表单内容')
          return
        }
        if (presets.rememberLastScheduled && effectiveMode === 'scheduled' && parsedScheduledAt !== null) {
          writeLastScheduledAt(parsedScheduledAt)
        }
        await finishSavedCompose()
        onClose()
      } finally {
        endCommit()
      }
    },
    [
      beginCommit,
      endCommit,
      finishSavedCompose,
      selectedSender,
      recipientEmail,
      subject,
      draft?.id,
      draftInput,
      attachmentBlockingError,
      sendMode,
      parsedScheduledAt,
      presets.rememberLastScheduled,
      scheduledTimeInputError,
      scheduledTimeTooSoon,
      isEditing,
      request,
      tasks,
      onSubmitMail,
      onClose,
    ]
  )

  // Ctrl+Enter 提交当前发送模式
  React.useEffect(() => {
    if (!open || discardDialogOpen || imagePreviewOpen) return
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
  }, [open, discardDialogOpen, imagePreviewOpen, handleSubmit])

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
          onOpenAutoFocus={(e) => {
            e.preventDefault()
            bodyTextareaRef.current?.focus()
          }}
          onEscapeKeyDown={(e) => {
            if (imagePreviewOpen) {
              e.preventDefault()
              return
            }
            if (shouldConfirmDiscard) {
              e.preventDefault()
              handleRequestClose()
            }
          }}
          onPointerDownOutside={(e) => {
            if (imagePreviewOpen) {
              e.preventDefault()
              return
            }
            if (shouldConfirmDiscard) {
              e.preventDefault()
              handleRequestClose()
            }
          }}
          className={cn(
            'flex flex-col gap-0 overflow-hidden p-0 transition-[width,height,max-width] duration-150',
            fullscreen
              ? 'h-[calc(100vh-24px)] w-[calc(100vw-24px)] max-w-none'
              : 'h-[min(560px,88vh)] w-[92vw] max-w-[720px]'
          )}
        >
          {isDragOver && (
            <div
              aria-live="polite"
              className="pointer-events-none absolute inset-2 z-50 flex flex-col items-center justify-center rounded-lg border-2 border-dashed border-cobalt bg-surface/92 backdrop-blur-[2px]"
            >
              <div className="flex h-11 w-11 items-center justify-center rounded-full border border-cobalt/30 bg-info-subtle text-cobalt">
                <Upload className="h-5 w-5" />
              </div>
              <p className="mt-2.5 text-sm font-semibold text-foreground">
                松开以添加为附件
              </p>
              <p className="mt-1 text-xs text-muted-foreground">
                单封最多 {MAX_ATTACHMENT_COUNT} 个附件，总计不超过 25 MB
              </p>
            </div>
          )}

          {/* Header */}
          <div className="flex h-12 shrink-0 items-center justify-between border-b border-black/[0.06] px-5 dark:border-white/[0.07]">
            <div className="flex min-w-0 items-center">
              <DialogTitle className="text-[16px] font-semibold tracking-tight">
                {isEditing
                  ? '编辑预约'
                  : request?.mode === 'copy'
                    ? '复制预约'
                    : draft
                      ? '编辑草稿'
                      : '新建邮件'}
              </DialogTitle>
              <DialogDescription className="sr-only">
                {isEditing ? '修改待发送预约的内容与触发时间' : '撰写邮件并选择定时预约或立即发送'}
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
          <ScrollArea className="min-h-0 flex-1 [&>[data-radix-scroll-area-viewport]>div]:!flex [&>[data-radix-scroll-area-viewport]>div]:min-h-full [&>[data-radix-scroll-area-viewport]>div]:flex-col">
            <div
              className={cn(
                'flex flex-1 flex-col gap-4 px-5 py-4',
                fullscreen && 'mx-auto w-full max-w-[calc(48rem+2.5rem)] py-6'
              )}
            >
              {draft && senderFallbackNotice && (
                <p role="status" className="rounded-md bg-warning-subtle px-3 py-2 text-xs text-warning-foreground">
                  {senderFallbackNotice}
                </p>
              )}
              {submitError && (
                <Alert variant="destructive">
                  <AlertTriangle className="h-4 w-4" />
                  <AlertDescription className="flex flex-wrap items-center justify-between gap-2">
                    <span className="break-words">
                      {maskTextEmails(submitError, privacyMode)}
                    </span>
                    {isEditing && !originalStillScheduled && (
                      <Button
                        type="button"
                        size="xs"
                        variant="outline"
                        disabled={submitting || inspectingAttachments || Boolean(scheduledTimeInputError || timeValidationError)}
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
                  htmlFor={senders.length > 0 ? 'compose-sender' : undefined}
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
                          <SelectValue placeholder="请选择发件人">
                            {selectedSender ? (
                              <>
                                <span className="font-medium">
                                  {selectedSender.displayName
                                    ? maskName(selectedSender.displayName, privacyMode)
                                    : maskEmail(selectedSender.email, privacyMode)}
                                </span>
                                {selectedSender.displayName && (
                                  <span className="ml-1.5 text-muted-foreground">
                                    &lt;{maskEmail(selectedSender.email, privacyMode)}&gt;
                                  </span>
                                )}
                                <span className="ml-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                                  · {formatSmtpEndpoint(selectedSender.smtpHost, selectedSender.smtpPort, selectedSender.smtpSecurity) || '未配置 SMTP 服务器'}
                                </span>
                                {selectedSender.isDefault && (
                                  <span className="ml-1.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                                    [默认]
                                  </span>
                                )}
                              </>
                            ) : null}
                          </SelectValue>
                        </SelectTrigger>
                        <SelectContent>
                          {senders.map((s) => (
                            <SelectItem key={s.id} value={s.email}>
                              <span className="font-medium">
                                {s.displayName
                                  ? maskName(s.displayName, privacyMode)
                                  : maskEmail(s.email, privacyMode)}
                              </span>
                              {s.displayName && (
                                <span className="ml-1.5 text-muted-foreground">
                                  &lt;{maskEmail(s.email, privacyMode)}&gt;
                                </span>
                              )}
                              <span className="ml-1.5 text-[11px] text-zinc-400 dark:text-zinc-500">
                                · {formatSmtpEndpoint(s.smtpHost, s.smtpPort, s.smtpSecurity) || '未配置 SMTP 服务器'}
                              </span>
                              {s.isDefault && (
                                <span className="ml-1.5 text-[11px] font-medium text-zinc-400 dark:text-zinc-500">
                                  [默认]
                                </span>
                              )}
                            </SelectItem>
                          ))}
                        </SelectContent>
                      </Select>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <Button
                            type="button"
                            variant="outline"
                            size="icon"
                            disabled={submitting}
                            onClick={handleRequestAddSender}
                            aria-label="新增认证 SMTP 发件人"
                          >
                            <Plus className="h-3.5 w-3.5" />
                          </Button>
                        </TooltipTrigger>
                        <TooltipContent>新增认证 SMTP 发件人</TooltipContent>
                      </Tooltip>
                    </div>
                  ) : (
                    <div className="space-y-2.5 rounded-md border border-border bg-panel/80 p-3">
                      <div className="flex items-start gap-2 text-xs">
                        <AlertTriangle className="mt-0.5 h-3.5 w-3.5 shrink-0 text-warning" />
                        <span className="font-medium text-foreground">
                          尚未配置发件人，请先配置认证 SMTP 发件人后即可发信
                        </span>
                      </div>
                      <Button type="button" variant="cobalt" size="sm" disabled={submitting} onClick={handleRequestAddSender}>
                        前往配置发件人 SMTP
                      </Button>
                    </div>
                  )}

                  {selectedSender && !selectedSender.hasSmtpPassword && (
                    <Alert variant="warning" className="py-2">
                      <AlertTriangle className="h-4 w-4" />
                      <AlertDescription>
                        当前认证 SMTP 发件人（
                        <span className="tabular-mono font-medium">
                          {maskEmail(selectedSender.email, privacyMode)}
                        </span>
                        ）尚未保存授权码，请先前往「发件账号」补充。
                      </AlertDescription>
                    </Alert>
                  )}

                  {!draft && senderFallbackNotice && (
                    <p className="text-xs text-warning-foreground">
                      {maskTextEmails(senderFallbackNotice, privacyMode)}
                    </p>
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
                  </div>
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

              <Separator className="bg-black/[0.06] dark:bg-white/[0.07]" />

              {/* Body Editor */}
              <div
                className={cn(
                  'flex min-h-[112px] flex-1 flex-col',
                  fullscreen && 'min-h-[260px]'
                )}
              >
                <Textarea
                  ref={bodyTextareaRef}
                  value={body}
                  onChange={(e) => {
                    setBody(e.target.value)
                    setIsDirty(true)
                  }}
                  aria-label="邮件正文"
                  placeholder="输入邮件正文内容…"
                  className={cn(
                    'min-h-[112px] flex-1 resize-none border-0 bg-transparent px-0.5 py-0.5 text-[14px] leading-[1.7] shadow-none focus-visible:border-0 focus-visible:ring-0',
                    fullscreen && 'min-h-[260px]'
                  )}
                />
              </div>
            </div>
          </ScrollArea>

          {/* Compact Attachments List & Toolbar */}
          <div className="shrink-0 bg-surface px-5 py-2">
            <div className={cn(fullscreen && 'mx-auto w-full max-w-3xl')}>
              {attachments.length > 0 && (() => {
                const previewableImageItems: ImagePreviewItem[] = attachments.flatMap((item) => {
                  const view = resolveDraftAttachmentView(item, compressImages)
                  if (!isPreviewableImageAttachment(view.fileName, view.mimeType)) {
                    return []
                  }
                  return [{
                    id: item.key,
                    fileName: view.fileName,
                    mimeType: view.mimeType,
                    sizeBytes: view.sizeBytes,
                    originalSizeBytes: view.originalSizeBytes,
                    compressed: view.showCompressed,
                    source: resolveDraftAttachmentThumbnailSource(item, compressImages),
                  }]
                })

                return (
                  <div className="mb-2 max-h-[144px] overflow-y-auto pr-0.5">
                    <div
                      className={cn(
                        'grid grid-cols-1 gap-1.5 sm:grid-cols-2',
                        fullscreen && 'lg:grid-cols-3'
                      )}
                    >
                      {attachments.map((item) => {
                        const view = resolveDraftAttachmentView(item, compressImages)
                        const source = resolveDraftAttachmentThumbnailSource(item, compressImages)
                        const displayName = maskFileName(view.fileName, privacyMode)
                        const previewable = isPreviewableImageAttachment(
                          view.fileName,
                          view.mimeType
                        )
                        const actionVerb = previewable ? '点击预览' : '点击打开'
                        const isCompressedSmaller =
                          view.showCompressed && view.originalSizeBytes > view.sizeBytes
                        const savedPercent = isCompressedSmaller
                          ? formatCompressionSavedPercent(
                              view.originalSizeBytes,
                              view.sizeBytes
                            )
                          : 0
                        const tooltipContent = isCompressedSmaller ? (
                          <div className="space-y-0.5">
                            <div>{`${actionVerb} ${displayName}`}</div>
                            <div className="text-muted-foreground dark:text-zinc-300">
                              {`已压缩：${formatFileSize(view.originalSizeBytes)} → ${formatFileSize(view.sizeBytes)}（节省 ${savedPercent}%）`}
                            </div>
                          </div>
                        ) : (
                          `${actionVerb} ${displayName}（${formatFileSize(view.sizeBytes)}）`
                        )

                        return (
                          <div
                            key={item.key}
                            className="group flex w-full min-w-0 items-center gap-1 rounded-[8px] bg-[#F4F4F5]/90 pr-1.5 text-left transition-colors hover:bg-[#EAECEF] dark:bg-white/[0.06] dark:hover:bg-white/[0.1]"
                          >
                            <Tooltip>
                              <TooltipTrigger asChild>
                                <button
                                  type="button"
                                  disabled={submitting}
                                  onClick={() => {
                                    if (previewable && onPreviewImageAttachments) {
                                      const idx = previewableImageItems.findIndex(
                                        (candidate) => candidate.id === item.key
                                      )
                                      if (idx >= 0) {
                                        onPreviewImageAttachments(previewableImageItems, idx)
                                        return
                                      }
                                    }
                                    onOpenAttachmentSource?.(view.fileName, source)
                                  }}
                                  className="flex min-w-0 flex-1 items-center gap-2 rounded-l-[8px] px-2.5 py-1.5 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50"
                                >
                                  <AttachmentIcon
                                    fileName={view.fileName}
                                    mimeType={view.mimeType}
                                    size="compact"
                                    thumbnailSource={source}
                                  />
                                  <span className="min-w-0 flex-1">
                                    <AttachmentFileName
                                      fileName={displayName}
                                      className="text-xs font-medium leading-snug text-foreground"
                                    />
                                    <span className="mt-0.5 flex items-center gap-1.5 tabular-nums text-[11px] leading-none text-zinc-500 dark:text-zinc-400">
                                      <span>{formatFileSize(view.sizeBytes)}</span>
                                      {isCompressedSmaller && (
                                        <AttachmentCompressionBadge percent={savedPercent} />
                                      )}
                                    </span>
                                  </span>
                                  {previewable ? (
                                    <Eye className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
                                  ) : (
                                    <ExternalLink className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-within:opacity-100" />
                                  )}
                                </button>
                              </TooltipTrigger>
                              <TooltipContent>{tooltipContent}</TooltipContent>
                            </Tooltip>
                            <button
                              type="button"
                              disabled={submitting}
                              onClick={() => handleRemoveAttachment(item.key)}
                              aria-label={`移除附件 ${displayName}`}
                              className="shrink-0 rounded p-1 text-muted-foreground transition-colors hover:bg-black/[0.06] hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none disabled:opacity-50 dark:hover:bg-white/[0.1]"
                            >
                              <X className="h-3 w-3" />
                            </button>
                          </div>
                        )
                      })}
                    </div>
                  </div>
                )
              })()}

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex min-w-0 flex-wrap items-center gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    disabled={
                      submitting ||
                      inspectingAttachments ||
                      attachments.length >= MAX_ATTACHMENT_COUNT
                    }
                    onClick={() => void handlePickAttachments()}
                    className="h-7 gap-1.5 px-2.5 text-xs"
                  >
                    {inspectingAttachments ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Paperclip className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {attachments.length > 0
                        ? `添加附件 (${attachments.length}/${MAX_ATTACHMENT_COUNT})`
                        : '添加附件'}
                    </span>
                  </Button>

                  {inspectingAttachments ? (
                    <span className="inline-flex items-center gap-1 text-[11px] font-medium text-cobalt">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      <span>{inspectStatusLabel}</span>
                    </span>
                  ) : attachments.length === 0 ? (
                    <span className="hidden text-[11px] text-muted-foreground sm:inline">
                      最多 {MAX_ATTACHMENT_COUNT} 个，总计 ≤ 25 MB
                    </span>
                  ) : (
                    <span
                      className={cn(
                        'tabular-nums text-[11px]',
                        attachmentBlockingError
                          ? 'font-medium text-danger-foreground'
                          : 'text-zinc-500 dark:text-zinc-400'
                      )}
                    >
                      共 {formatFileSize(totalAttachmentBytes)} / 25 MB
                    </span>
                  )}
                </div>

                <div className="flex shrink-0 items-center gap-2.5">
                  <span
                    className="tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500"
                    title="正文字符数（不含换行）"
                  >
                    {bodyCharCount} 字
                  </span>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <button
                        type="button"
                        aria-pressed={compressImages}
                        disabled={submitting || inspectingAttachments}
                        onClick={handleToggleCompressImages}
                        className={cn(
                          'inline-flex h-7 shrink-0 items-center gap-1.5 rounded-[7px] border px-2.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 disabled:pointer-events-none disabled:opacity-50',
                          compressImages
                            ? 'border-cobalt/25 bg-info-subtle text-cobalt hover:bg-info-subtle/80 dark:border-cobalt/35 dark:bg-cobalt/15 dark:text-blue-300 dark:hover:bg-cobalt/20'
                            : 'border-black/[0.08] bg-transparent text-zinc-500 hover:bg-zinc-100/80 hover:text-foreground dark:border-white/[0.1] dark:text-zinc-400 dark:hover:bg-white/[0.06]'
                        )}
                      >
                        {compressImages ? (
                          <ImageDown className="h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <ImageIcon className="h-3.5 w-3.5 shrink-0" />
                        )}
                        <span>{compressImages ? '压缩图片' : '发送原图'}</span>
                      </button>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="max-w-xs leading-relaxed">
                      {compressImages
                        ? `开启时放入图片后立即将 JPG/PNG/WebP/BMP ${compressionPolicySummary}（保留透明 PNG 与动图原件）。点击可即时切换为发送原图。`
                        : `当前发送原图。点击开启后将立即对新增图片执行自动压缩（${compressionPolicySummary}）。`}
                    </TooltipContent>
                  </Tooltip>
                </div>
              </div>

              {attachmentBlockingError && (
                <div
                  role="alert"
                  className="mt-1.5 flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                >
                  <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" />
                  <span>{attachmentBlockingError}</span>
                </div>
              )}
            </div>
          </div>

          {/* Precision Schedule Bar (Collapsible single-line strip) */}
          <Collapsible open={sendMode === 'scheduled'} className="shrink-0">
            <CollapsibleContent>
              <div className="bg-surface px-5 py-1">
                <div
                  className={cn(
                    'rounded-[10px] border border-black/[0.05] bg-zinc-50/80 px-3 py-2 dark:border-white/[0.06] dark:bg-white/[0.03]',
                    fullscreen && 'mx-auto w-full max-w-3xl'
                  )}
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    {/* Left: Merged Precision Time Capsule + Quick Presets Popover */}
                    <div className="flex flex-wrap items-center gap-2">
                      <div
                        className={cn(
                          'inline-flex h-8 items-center rounded-[7px] border border-black/[0.08] bg-surface transition-colors focus-within:border-ring focus-within:ring-1 focus-within:ring-ring/35 dark:border-white/[0.09]',
                          timeValidationError &&
                            'border-danger/60 focus-within:border-danger focus-within:ring-danger/30'
                        )}
                      >
                        <Popover
                          open={datePickerOpen}
                          onOpenChange={setDatePickerOpen}
                        >
                          <PopoverTrigger asChild>
                            <button
                              type="button"
                              aria-label="预约日期"
                              aria-invalid={Boolean(timeValidationError)}
                              className="inline-flex h-full items-center gap-1.5 rounded-l-[6px] px-2.5 tabular-nums text-xs text-foreground transition-colors hover:bg-black/[0.03] focus-visible:bg-black/[0.03] focus-visible:outline-none dark:hover:bg-white/[0.04]"
                            >
                              <CalendarIcon className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                              <span
                                className={cn(
                                  !dateStr && 'text-muted-foreground/75'
                                )}
                              >
                                {dateStr || '选择日期'}
                              </span>
                            </button>
                          </PopoverTrigger>
                          <PopoverContent
                            side="top"
                            align="start"
                            sideOffset={6}
                            className="w-auto p-0"
                          >
                            <Calendar
                              key={datePickerOpen ? dateStr : 'closed'}
                              mode="single"
                              locale={zhCN}
                              weekStartsOn={1}
                              selected={selectedDateObj}
                              defaultMonth={selectedDateObj ?? startOfToday}
                              disabled={{ before: startOfToday }}
                              onSelect={(day) => {
                                if (!day) return
                                setDateStr(formatDatePart(day.getTime()))
                                setIsDirty(true)
                                setSubmitError(null)
                                setDatePickerOpen(false)
                              }}
                            />
                            <div className="flex items-center justify-between border-t border-border px-3 py-1.5">
                              <span className="tabular-mono text-[11px] text-muted-foreground">
                                今天 {todayDateStr}
                              </span>
                              <Button
                                type="button"
                                variant="ghost"
                                size="sm"
                                className="h-6 px-2 text-xs text-cobalt hover:bg-info-subtle hover:text-info-foreground"
                                onClick={() => {
                                  setDateStr(formatDatePart(Date.now()))
                                  setIsDirty(true)
                                  setSubmitError(null)
                                  setDatePickerOpen(false)
                                }}
                              >
                                今天
                              </Button>
                            </div>
                          </PopoverContent>
                        </Popover>
                        <span
                          aria-hidden="true"
                          className="h-4 w-px shrink-0 bg-border"
                        />
                        <PrecisionTimeInput
                          value={timeMsStr}
                          aria-invalid={Boolean(timeValidationError)}
                          onChange={(next) => {
                            setTimeMsStr(next)
                            setIsDirty(true)
                            setSubmitError(null)
                          }}
                        />
                      </div>

                      <DropdownMenu open={presetOpen} onOpenChange={setPresetOpen}>
                        <DropdownMenuTrigger asChild>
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
                        </DropdownMenuTrigger>
                        <DropdownMenuContent
                          align="start"
                          side="top"
                          sideOffset={6}
                          className="w-auto min-w-[148px] p-1"
                        >
                          {presetGroups.length === 0 && !showLastScheduled && (
                            <DropdownMenuItem disabled className="text-muted-foreground">
                              当前无可用快捷时间
                            </DropdownMenuItem>
                          )}
                          {showLastScheduled && (
                            <DropdownMenuItem
                              className="gap-4"
                              onSelect={() => {
                                if (lastScheduledAt > Date.now() + 1000) applyPresetTs(lastScheduledAt)
                              }}
                            >
                              <span>上次定时</span>
                              <span className="ml-auto tabular-mono text-[11px] text-muted-foreground">
                                {formatQuickTimePreview(lastScheduledAt, liveNowMs)}
                              </span>
                            </DropdownMenuItem>
                          )}
                          {presetGroups.map((group, index) => (
                            <React.Fragment key={group[0].id}>
                              {(index > 0 || showLastScheduled) && <DropdownMenuSeparator />}
                              {group.map(({ id, label, preview, resolve }) => (
                                <DropdownMenuItem
                                  key={id}
                                  className="gap-4"
                                  onSelect={() => applyPresetTs(resolve())}
                                >
                                  <span>{label}</span>
                                  {preview && (
                                    <span className="ml-auto tabular-mono text-[11px] text-muted-foreground">
                                      {preview}
                                    </span>
                                  )}
                                </DropdownMenuItem>
                              ))}
                            </React.Fragment>
                          ))}
                        </DropdownMenuContent>
                      </DropdownMenu>
                    </div>

                    {/* Right: Short Timezone Tooltip + Zero-Layout-Shift Status Pill */}
                    <div className="flex shrink-0 items-center gap-2">
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <span className="cursor-default tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500">
                            {shortTimezone}
                          </span>
                        </TooltipTrigger>
                        <TooltipContent>{timezone}</TooltipContent>
                      </Tooltip>
                      {originalDraftTimeExpired ? (
                        <span role="status" className="rounded-[5px] bg-warning-subtle px-2 py-1 text-[11px] text-warning-foreground">
                          原定时间已过，请重新选择
                        </span>
                      ) : timeValidationError && timeValidationShortLabel ? (
                        <Tooltip>
                          <TooltipTrigger asChild>
                            <span
                              role="alert"
                              className="inline-flex h-6 cursor-default items-center gap-1 rounded-[5px] bg-danger-subtle px-2 text-[11px] font-medium leading-none text-danger-foreground"
                            >
                              <AlertTriangle className="h-3 w-3 shrink-0 text-danger" />
                              <span>{timeValidationShortLabel}</span>
                            </span>
                          </TooltipTrigger>
                          <TooltipContent side="top">
                            {timeValidationError}
                          </TooltipContent>
                        </Tooltip>
                      ) : parsedScheduledAt ? (
                        <span className="inline-flex h-6 items-center rounded-[5px] bg-[#F4F4F5] px-2 tabular-nums text-[11px] font-medium leading-none text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300">
                          距触发 {formatCountdown(parsedScheduledAt - liveNowMs)}
                        </span>
                      ) : null}
                    </div>
                  </div>
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>

          {/* Footer */}
          <div
            className={cn(
              'shrink-0 bg-surface px-5 pb-3.5 pt-2.5',
              fullscreen && 'pb-5 pt-3'
            )}
          >
            <div
              className={cn(
                'flex items-center justify-between gap-3',
                fullscreen && 'mx-auto w-full max-w-3xl'
              )}
            >
              {isEditing ? (
                <span className="inline-flex items-center gap-1.5 text-xs text-zinc-500 dark:text-zinc-400">
                  <span>编辑原预约</span>
                  <span aria-hidden="true">·</span>
                  <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                    Ctrl+Enter
                  </span>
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
                  <span className="hidden text-[11px] text-zinc-400 dark:text-zinc-500 sm:inline-block">
                    Ctrl+Enter
                  </span>
                </div>
              )}

              <div className="flex shrink-0 items-center gap-2">
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={submitting || inspectingAttachments}
                  onClick={() => void handleSaveDraft()}
                >
                  {isEditing ? '另存为草稿' : '存为草稿'}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  disabled={submitting}
                  onClick={handleRequestClose}
                >
                  取消
                </Button>
                <Button
                  type="button"
                  variant="cobalt"
                  size="sm"
                  disabled={
                    submitting ||
                    inspectingAttachments ||
                    Boolean(attachmentBlockingError) ||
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
                    <>
                      {!submitting && <Clock className="h-3.5 w-3.5" />}
                      保存修改
                    </>
                  ) : (
                    <>
                      {!submitting && <Clock className="h-3.5 w-3.5" />}
                      定时发送
                    </>
                  )}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <AlertDialog
        open={discardDialogOpen}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !commitInProgress.current) setDiscardAction(null)
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {discardAction === 'addSender' ? '前往添加发件人？' : '离开撰写器？'}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {isEditing
                ? '可以将本次修改另存为草稿，稍后在草稿箱继续编辑。'
                : '可以先保存当前内容，稍后在草稿箱继续编辑。'}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {submitError && (
            <p role="alert" className="break-words text-sm text-danger-foreground">
              {maskTextEmails(submitError, privacyMode)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={submitting}>继续编辑</AlertDialogCancel>
            <Button
              variant="destructive"
              disabled={submitting}
              onClick={() => void handleConfirmDiscard()}
            >
              放弃修改
            </Button>
            <Button
              variant="cobalt"
              disabled={submitting || inspectingAttachments}
              onClick={() => void handleSaveDraft()}
            >
              {isEditing ? '另存为草稿' : '保存为草稿'}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
