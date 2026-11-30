import * as React from 'react'
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  ServerCog,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  User,
  UserCheck,
  Wifi,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import { SettingsShortcutsTab } from '@/components/SettingsShortcutsTab'
import { SettingsUpdatesTab } from '@/components/SettingsUpdatesTab'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Separator } from '@/components/ui/separator'
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetFooter,
  SheetHeader,
  SheetTitle,
} from '@/components/ui/sheet'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  formatDateTimeSec,
  formatImapSecurityLabel,
  formatSmtpEndpoint,
  getDefaultSmtpPort,
  getImapPresetForEmail,
  getSmtpPresetForEmail,
  isValidEmail,
  normalizeEmail,
} from '@/lib/dmail-utils'
import {
  isPrivacyModeEnabled,
  maskEmail,
  maskName,
  maskTextEmails,
  PRIVACY_INPUT_MASK_CLASS,
  usePrivacy,
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  AvailableUpdateSummary,
  EngineStatus,
  ImapSecurity,
  ImapTestInput,
  ImapTestResult,
  RecipientInput,
  RecipientRecord,
  RecipientSheetIntent,
  SenderInput,
  SenderRecord,
  SenderSheetIntent,
  SenderSmtpTestInput,
  SenderSmtpTestResult,
  SettingsTab,
  SmtpSecurity,
  ThemeMode,
} from '@/types/dmail'

interface SettingsPanelProps {
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  settings: AppSettings
  engineStatus: EngineStatus
  engineChecking: boolean
  onRecheckEngine: () => Promise<void>
  senderSheetIntent: SenderSheetIntent | null
  onConsumeSenderSheetIntent: () => void
  onSaveSender: (input: SenderInput) => Promise<boolean>
  onSetDefaultSender: (id: string) => Promise<void>
  onDeleteSender: (id: string) => Promise<{ ok: boolean; error?: string }>
  onTestSenderSmtp: (input: SenderSmtpTestInput) => Promise<SenderSmtpTestResult>
  onSaveRecipient: (input: RecipientInput, returnToTaskId?: string) => Promise<boolean>
  onDeleteRecipient: (id: string) => Promise<{ ok: boolean; error?: string }>
  onTestImap: (input: ImapTestInput) => Promise<ImapTestResult | null>
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  recipientSheetIntent: RecipientSheetIntent | null
  onConsumeRecipientSheetIntent: () => void
  appVersion: string
  checkingUpdate: boolean
  updateBusy: boolean
  updateStatusText: string | null
  hasAvailableUpdate: boolean
  availableUpdateSummary?: AvailableUpdateSummary | null
  onCheckUpdate: () => void
  onOpenUpdateDialog: () => void
}

interface SenderFormState {
  id?: string
  email: string
  displayName: string
  isDefault: boolean
  smtpHost: string
  smtpPort: string
  smtpSecurity: SmtpSecurity
  smtpUsername: string
  smtpAllowInvalidTls: boolean
  hasSmtpPassword: boolean
  newPassword: string
}

interface RecipientFormState {
  id?: string
  email: string
  label: string
  imapEnabled: boolean
  imapHost: string
  imapPort: string
  imapSecurity: ImapSecurity
  imapUsername: string
  hasImapPassword: boolean
  newPassword: string
  returnToTaskId?: string
}

export function SettingsPanel({
  activeTab,
  onTabChange,
  senders,
  recipients,
  settings,
  engineStatus,
  engineChecking,
  onRecheckEngine,
  senderSheetIntent,
  onConsumeSenderSheetIntent,
  onSaveSender,
  onSetDefaultSender,
  onDeleteSender,
  onTestSenderSmtp,
  onSaveRecipient,
  onDeleteRecipient,
  onTestImap,
  onUpdateSettings,
  recipientSheetIntent,
  onConsumeRecipientSheetIntent,
  appVersion,
  checkingUpdate,
  updateBusy,
  updateStatusText,
  hasAvailableUpdate,
  availableUpdateSummary = null,
  onCheckUpdate,
  onOpenUpdateDialog,
}: SettingsPanelProps) {
  const { privacyMode, setPrivacyMode } = usePrivacy()

  // Sender Sheet & Delete state
  const [senderSheetOpen, setSenderSheetOpen] = React.useState(false)
  const [savingSender, setSavingSender] = React.useState(false)
  const [senderAdvancedOpen, setSenderAdvancedOpen] = React.useState(false)
  const [showSmtpPassword, setShowSmtpPassword] = React.useState(false)
  const [senderSmtpTesting, setSenderSmtpTesting] = React.useState(false)
  const [senderSmtpTestResult, setSenderSmtpTestResult] =
    React.useState<SenderSmtpTestResult | null>(null)
  const [quickTestingSenderId, setQuickTestingSenderId] = React.useState<string | null>(
    null
  )
  const [senderForm, setSenderForm] = React.useState<SenderFormState>({
    email: '',
    displayName: '',
    isDefault: false,
    smtpHost: '',
    smtpPort: '465',
    smtpSecurity: 'ssl',
    smtpUsername: '',
    smtpAllowInvalidTls: false,
    hasSmtpPassword: false,
    newPassword: '',
  })
  const [deleteSenderTarget, setDeleteSenderTarget] =
    React.useState<SenderRecord | null>(null)
  const [deletingSender, setDeletingSender] = React.useState(false)
  const [deleteSenderError, setDeleteSenderError] = React.useState<string | null>(null)
  const smtpTestReqIdRef = React.useRef(0)

  // Recipient Sheet & Delete state
  const [recipientSheetOpen, setRecipientSheetOpen] = React.useState(false)
  const [savingRecipient, setSavingRecipient] = React.useState(false)
  const [showImapPassword, setShowImapPassword] = React.useState(false)
  const [recipientForm, setRecipientForm] = React.useState<RecipientFormState>({
    email: '',
    label: '',
    imapEnabled: false,
    imapHost: '',
    imapPort: '993',
    imapSecurity: 'ssl',
    imapUsername: '',
    hasImapPassword: false,
    newPassword: '',
  })
  const [deleteRecipientTarget, setDeleteRecipientTarget] =
    React.useState<RecipientRecord | null>(null)
  const [deletingRecipient, setDeletingRecipient] = React.useState(false)
  const [deleteRecipientError, setDeleteRecipientError] = React.useState<string | null>(
    null
  )
  const [imapTesting, setImapTesting] = React.useState(false)
  const [imapTestResult, setImapTestResult] = React.useState<ImapTestResult | null>(
    null
  )
  const imapTestReqIdRef = React.useRef(0)

  const invalidateSmtpTest = React.useCallback(() => {
    smtpTestReqIdRef.current += 1
    setSenderSmtpTesting(false)
    setSenderSmtpTestResult(null)
  }, [])

  const invalidateImapTest = React.useCallback(() => {
    imapTestReqIdRef.current += 1
    setImapTesting(false)
    setImapTestResult(null)
  }, [])

  // List-level quick IMAP test state
  const [quickTestingId, setQuickTestingId] = React.useState<string | null>(null)

  // Missed grace threshold input state (1-300 seconds)
  const [graceSecondsInput, setGraceSecondsInput] = React.useState(
    String(settings.missedGraceSeconds)
  )

  const closeBehaviorValue: 'always' | 'when_active' | 'exit' =
    settings.alwaysMinimizeToTray
      ? 'always'
      : settings.closeToTray
        ? 'when_active'
        : 'exit'

  React.useEffect(() => {
    setGraceSecondsInput(String(settings.missedGraceSeconds))
  }, [settings.missedGraceSeconds])

  // 响应来自详情页的「去启用 IMAP」直达意图
  React.useEffect(() => {
    if (!recipientSheetIntent) return
    const existing = recipientSheetIntent.recipientId
      ? recipients.find((r) => r.id === recipientSheetIntent.recipientId)
      : recipientSheetIntent.prefillEmail
        ? recipients.find(
            (r) =>
              normalizeEmail(r.email) ===
              normalizeEmail(recipientSheetIntent.prefillEmail!)
          )
        : undefined

    const targetEmail = existing?.email ?? recipientSheetIntent.prefillEmail ?? ''
    const preset = getImapPresetForEmail(targetEmail)
    const shouldEnable = Boolean(
      recipientSheetIntent.forceEnableImap ?? existing?.imapEnabled
    )

    setRecipientForm({
      id: existing?.id,
      email: targetEmail,
      label: existing?.label ?? '',
      imapEnabled: shouldEnable,
      imapHost: existing?.imapHost || preset?.host || '',
      imapPort: String(existing?.imapPort ?? preset?.port ?? 993),
      imapSecurity: existing?.imapSecurity ?? preset?.security ?? 'ssl',
      imapUsername: existing?.imapUsername || targetEmail,
      hasImapPassword: existing?.hasImapPassword ?? false,
      newPassword: '',
      returnToTaskId: recipientSheetIntent.returnToTaskId,
    })
    setShowImapPassword(false)
    invalidateImapTest()
    setRecipientSheetOpen(true)
    onConsumeRecipientSheetIntent()
  }, [recipientSheetIntent, recipients, onConsumeRecipientSheetIntent, invalidateImapTest])

  const openSenderSheet = React.useCallback((existing?: SenderRecord) => {
    if (existing) {
      const security: SmtpSecurity = existing.smtpSecurity ?? 'ssl'
      setSenderForm({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName ?? '',
        isDefault: existing.isDefault,
        smtpHost: existing.smtpHost,
        smtpPort: String(existing.smtpPort || getDefaultSmtpPort(security)),
        smtpSecurity: security,
        smtpUsername: existing.smtpUsername || existing.email,
        smtpAllowInvalidTls: existing.smtpAllowInvalidTls ?? false,
        hasSmtpPassword: existing.hasSmtpPassword ?? false,
        newPassword: '',
      })
      setSenderAdvancedOpen(Boolean(existing.smtpAllowInvalidTls))
    } else {
      setSenderForm({
        email: '',
        displayName: '',
        isDefault: senders.length === 0,
        smtpHost: '',
        smtpPort: '465',
        smtpSecurity: 'ssl',
        smtpUsername: '',
        smtpAllowInvalidTls: false,
        hasSmtpPassword: false,
        newPassword: '',
      })
      setSenderAdvancedOpen(false)
    }
    setShowSmtpPassword(false)
    invalidateSmtpTest()
    setSenderSheetOpen(true)
  }, [senders.length, invalidateSmtpTest])

  React.useEffect(() => {
    if (activeTab !== 'senders' || !senderSheetIntent?.openCreate) return
    openSenderSheet()
    onConsumeSenderSheetIntent()
  }, [activeTab, senderSheetIntent, openSenderSheet, onConsumeSenderSheetIntent])

  const handleSenderEmailChange = (nextEmail: string) => {
    const preset = getSmtpPresetForEmail(nextEmail)
    setSenderForm((prev) => {
      const prevPreset = getSmtpPresetForEmail(prev.email)
      const trimmedPrevHost = prev.smtpHost.trim()
      const shouldAutoHost =
        !trimmedPrevHost || (Boolean(prevPreset) && trimmedPrevHost === prevPreset!.host)
      const trimmedPrevUser = prev.smtpUsername.trim()
      const shouldAutoUser =
        !trimmedPrevUser || trimmedPrevUser === prev.email.trim()
      return {
        ...prev,
        email: nextEmail,
        smtpHost: preset && shouldAutoHost ? preset.host : prev.smtpHost,
        smtpPort: preset && shouldAutoHost ? String(preset.port) : prev.smtpPort,
        smtpSecurity:
          preset && shouldAutoHost ? preset.security : prev.smtpSecurity,
        smtpUsername: shouldAutoUser ? nextEmail.trim() : prev.smtpUsername,
      }
    })
    invalidateSmtpTest()
  }

  const applySenderDomainTemplate = () => {
    const preset = getSmtpPresetForEmail(senderForm.email)
    if (!preset) return
    setSenderForm((prev) => ({
      ...prev,
      smtpHost: preset.host,
      smtpPort: String(preset.port),
      smtpSecurity: preset.security,
      smtpUsername: prev.smtpUsername.trim() || prev.email.trim(),
    }))
    invalidateSmtpTest()
    toast.success(`已应用 ${preset.label} SMTP 模板`)
  }

  const handleSenderSecurityChange = (nextSec: SmtpSecurity) => {
    setSenderForm((prev) => {
      const prevDefaultPort = String(getDefaultSmtpPort(prev.smtpSecurity))
      const trimmedPort = prev.smtpPort.trim()
      const shouldSyncPort = !trimmedPort || trimmedPort === prevDefaultPort
      return {
        ...prev,
        smtpSecurity: nextSec,
        smtpPort: shouldSyncPort
          ? String(getDefaultSmtpPort(nextSec))
          : prev.smtpPort,
      }
    })
    invalidateSmtpTest()
  }

  const runSheetSenderSmtpTest = async () => {
    const host = senderForm.smtpHost.trim()
    const username = senderForm.smtpUsername.trim()
    if (!host) {
      toast.error('请先填写 SMTP 服务器主机')
      return
    }
    const parsedPort = parseOptionalPort(senderForm.smtpPort, 'SMTP 端口')
    if (parsedPort === null || parsedPort === undefined) {
      toast.error('请输入有效的 SMTP 端口号（1–65535）')
      return
    }
    if (!username) {
      toast.error('请先填写 SMTP 登录账号')
      return
    }
    if (needsPasswordAfterEndpointChange) {
      toast.error('已修改连接端点或登录账号，请重新输入密码/授权码后再测试')
      return
    }
    if (!senderForm.hasSmtpPassword && !senderForm.newPassword.trim()) {
      toast.error('首次配置认证 SMTP 请输入邮箱授权码或密码')
      return
    }

    const reqId = ++smtpTestReqIdRef.current
    setSenderSmtpTesting(true)
    setSenderSmtpTestResult(null)
    try {
      const res = await onTestSenderSmtp({
        senderId: senderForm.id,
        host,
        port: parsedPort,
        security: senderForm.smtpSecurity,
        username,
        password: senderForm.newPassword.trim() || undefined,
        allowInvalidTls: senderForm.smtpAllowInvalidTls,
      })
      if (smtpTestReqIdRef.current !== reqId) return
      setSenderSmtpTestResult(res)
      const maskedMsg = maskTextEmails(res.message, isPrivacyModeEnabled())
      if (res.ok) {
        toast.success(`SMTP 连接测试通过 (${res.durationMs} ms)`, {
          description: res.authMechanism
            ? `${res.authMechanism} · ${maskedMsg}`
            : maskedMsg,
        })
      } else {
        toast.error('SMTP 连接测试失败', { description: maskedMsg })
      }
    } finally {
      if (smtpTestReqIdRef.current === reqId) {
        setSenderSmtpTesting(false)
      }
    }
  }

  const runQuickListSenderSmtpTest = async (sender: SenderRecord) => {
    if (!sender.smtpHost || !sender.smtpPort || !sender.smtpUsername) {
      toast.error('该发件人 SMTP 配置不完整，请点击「编辑」补充后再测试')
      return
    }
    setQuickTestingSenderId(sender.id)
    try {
      const res = await onTestSenderSmtp({
        senderId: sender.id,
        host: sender.smtpHost,
        port: sender.smtpPort,
        security: sender.smtpSecurity,
        username: sender.smtpUsername,
        allowInvalidTls: sender.smtpAllowInvalidTls,
      })
      const privacy = isPrivacyModeEnabled()
      const maskedEmail = maskEmail(sender.email, privacy)
      const maskedMsg = maskTextEmails(res.message, privacy)
      if (res.ok) {
        toast.success(`SMTP 连接测试通过 (${res.durationMs} ms)`, {
          description: res.authMechanism
            ? `${maskedEmail} · ${res.authMechanism}`
            : `${maskedEmail} · ${maskedMsg}`,
        })
      } else {
        toast.error('SMTP 连接测试失败', {
          description: `${maskedEmail} · ${maskedMsg}`,
        })
      }
    } finally {
      setQuickTestingSenderId(null)
    }
  }

  const handleSenderSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValidEmail(senderForm.email)) {
      toast.error('请输入有效的发件人邮箱地址')
      return
    }
    const duplicated = senders.some(
      (s) =>
        s.id !== senderForm.id &&
        normalizeEmail(s.email) === normalizeEmail(senderForm.email)
    )
    if (duplicated) {
      toast.error('该发件人邮箱已存在')
      return
    }

    const smtpHost = senderForm.smtpHost.trim()
    const smtpUsername = senderForm.smtpUsername.trim()
    if (!smtpHost) {
      toast.error('请填写 SMTP 服务器主机')
      return
    }
    const smtpPort = parseOptionalPort(senderForm.smtpPort, 'SMTP 端口')
    if (smtpPort === null) return
    if (smtpPort === undefined) {
      toast.error('请填写 SMTP 端口')
      return
    }
    if (!smtpUsername) {
      toast.error('请填写 SMTP 登录账号')
      return
    }
    if (needsPasswordAfterEndpointChange) {
      toast.error('已修改 SMTP 连接设置，请重新输入密码/授权码后再保存')
      return
    }
    if (!senderForm.hasSmtpPassword && !senderForm.newPassword.trim()) {
      toast.error('请填写 SMTP 密码或邮箱授权码（将存入 Windows 凭据）')
      return
    }

    setSavingSender(true)
    try {
      const ok = await onSaveSender({
        id: senderForm.id,
        email: senderForm.email.trim(),
        displayName: senderForm.displayName.trim() || undefined,
        isDefault: senderForm.isDefault,
        smtpHost,
        smtpPort,
        smtpSecurity: senderForm.smtpSecurity,
        smtpUsername,
        smtpAllowInvalidTls: senderForm.smtpAllowInvalidTls,
        smtpPassword: senderForm.newPassword.trim() || undefined,
      })
      if (ok) {
        invalidateSmtpTest()
        setSenderSheetOpen(false)
      }
    } finally {
      setSavingSender(false)
    }
  }

  const openRecipientSheet = (existing?: RecipientRecord) => {
    if (existing) {
      const preset = getImapPresetForEmail(existing.email)
      setRecipientForm({
        id: existing.id,
        email: existing.email,
        label: existing.label ?? '',
        imapEnabled: existing.imapEnabled,
        imapHost: existing.imapHost || preset?.host || '',
        imapPort: String(existing.imapPort ?? preset?.port ?? 993),
        imapSecurity: existing.imapSecurity ?? preset?.security ?? 'ssl',
        imapUsername: existing.imapUsername || existing.email,
        hasImapPassword: existing.hasImapPassword,
        newPassword: '',
      })
    } else {
      setRecipientForm({
        email: '',
        label: '',
        imapEnabled: false,
        imapHost: '',
        imapPort: '993',
        imapSecurity: 'ssl',
        imapUsername: '',
        hasImapPassword: false,
        newPassword: '',
      })
    }
    setShowImapPassword(false)
    invalidateImapTest()
    setRecipientSheetOpen(true)
  }

  const handleRecipientEmailChange = (nextEmail: string) => {
    const preset = getImapPresetForEmail(nextEmail)
    setRecipientForm((prev) => {
      const prevPreset = getImapPresetForEmail(prev.email)
      const shouldAutoHost =
        !prev.imapHost || (prevPreset && prev.imapHost === prevPreset.host)
      const shouldAutoUser =
        !prev.imapUsername || prev.imapUsername === prev.email
      return {
        ...prev,
        email: nextEmail,
        imapHost: preset && shouldAutoHost ? preset.host : prev.imapHost,
        imapPort: preset && shouldAutoHost ? String(preset.port) : prev.imapPort,
        imapSecurity:
          preset && shouldAutoHost ? preset.security : prev.imapSecurity,
        imapUsername: shouldAutoUser ? nextEmail.trim() : prev.imapUsername,
      }
    })
    invalidateImapTest()
  }

  const handleToggleImapInSheet = (enabled: boolean) => {
    setRecipientForm((prev) => {
      if (!enabled) return { ...prev, imapEnabled: false }
      const preset = getImapPresetForEmail(prev.email)
      return {
        ...prev,
        imapEnabled: true,
        imapHost: prev.imapHost || preset?.host || '',
        imapPort: prev.imapPort || String(preset?.port ?? 993),
        imapSecurity: prev.imapSecurity || preset?.security || 'ssl',
        imapUsername: prev.imapUsername || prev.email.trim(),
      }
    })
    invalidateImapTest()
  }

  const applyDomainTemplate = () => {
    const preset = getImapPresetForEmail(recipientForm.email)
    if (!preset) return
    setRecipientForm((prev) => ({
      ...prev,
      imapHost: preset.host,
      imapPort: String(preset.port),
      imapSecurity: preset.security,
      imapUsername: prev.imapUsername || prev.email.trim(),
    }))
    invalidateImapTest()
    toast.success(`已应用 ${preset.provider} IMAP 模板`)
  }

  const parseOptionalPort = (raw: string, label: string): number | undefined | null => {
    const trimmed = raw.trim()
    if (!trimmed) return undefined
    if (!/^\d{1,5}$/.test(trimmed)) {
      toast.error(`请输入有效的${label}（1–65535）`)
      return null
    }
    const num = Number(trimmed)
    if (num < 1 || num > 65535) {
      toast.error(`${label}范围需在 1–65535 之间`)
      return null
    }
    return num
  }

  const runSheetImapTest = async () => {
    if (!recipientForm.imapHost.trim() || !recipientForm.imapUsername.trim()) {
      toast.error('请先填写 IMAP 服务器与登录账号')
      return
    }
    const parsedPort = parseOptionalPort(recipientForm.imapPort, 'IMAP 端口')
    if (parsedPort === null || parsedPort === undefined) {
      toast.error('请输入有效的 IMAP 端口号（如 993）')
      return
    }
    if (!recipientForm.hasImapPassword && !recipientForm.newPassword.trim()) {
      toast.error('首次启用 IMAP 请输入独立密码或授权码')
      return
    }
    const reqId = ++imapTestReqIdRef.current
    setImapTesting(true)
    setImapTestResult(null)
    try {
      const res = await onTestImap({
        recipientId: recipientForm.id,
        host: recipientForm.imapHost.trim(),
        port: parsedPort,
        security: recipientForm.imapSecurity,
        username: recipientForm.imapUsername.trim(),
        password: recipientForm.newPassword.trim() || undefined,
      })
      if (imapTestReqIdRef.current !== reqId) return
      if (res) {
        setImapTestResult(res)
      }
    } finally {
      if (imapTestReqIdRef.current === reqId) {
        setImapTesting(false)
      }
    }
  }

  const handleRecipientSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!isValidEmail(recipientForm.email)) {
      toast.error('请输入有效的收件邮箱地址')
      return
    }
    const duplicated = recipients.some(
      (r) =>
        r.id !== recipientForm.id &&
        normalizeEmail(r.email) === normalizeEmail(recipientForm.email)
    )
    if (duplicated) {
      toast.error('该收件人邮箱已在常用列表中')
      return
    }

    let parsedImapPort: number | undefined
    if (recipientForm.imapEnabled) {
      if (!recipientForm.imapHost.trim()) {
        toast.error('启用 IMAP 追踪时需填写 IMAP 服务器地址')
        return
      }
      const p = parseOptionalPort(recipientForm.imapPort, 'IMAP 端口')
      if (p === null || p === undefined) {
        toast.error('请输入有效的 IMAP 端口号（如 993）')
        return
      }
      parsedImapPort = p
      if (!recipientForm.imapUsername.trim()) {
        toast.error('启用 IMAP 追踪时需填写 IMAP 登录账号')
        return
      }
      if (!recipientForm.hasImapPassword && !recipientForm.newPassword.trim()) {
        toast.error('请填写 IMAP 独立密码或授权码（将存入 Windows 凭据）')
        return
      }
    }

    setSavingRecipient(true)
    try {
      const ok = await onSaveRecipient(
        {
          id: recipientForm.id,
          email: recipientForm.email.trim(),
          label: recipientForm.label.trim() || undefined,
          imapEnabled: recipientForm.imapEnabled,
          imapHost: recipientForm.imapHost.trim() || undefined,
          imapPort: parsedImapPort ?? (recipientForm.imapSecurity === 'ssl' ? 993 : 143),
          imapSecurity: recipientForm.imapSecurity,
          imapUsername:
            recipientForm.imapUsername.trim() || recipientForm.email.trim(),
          imapPassword: recipientForm.newPassword.trim() || undefined,
        },
        recipientForm.returnToTaskId
      )
      if (ok) {
        invalidateImapTest()
        setRecipientSheetOpen(false)
      }
    } finally {
      setSavingRecipient(false)
    }
  }

  const runQuickListImapTest = async (r: RecipientRecord) => {
    if (!r.imapHost || !r.imapPort || !r.imapUsername) {
      toast.error('该收件人 IMAP 配置不完整，请点击「编辑」补充后再测试')
      return
    }
    setQuickTestingId(r.id)
    try {
      await onTestImap({
        recipientId: r.id,
        host: r.imapHost,
        port: r.imapPort,
        security: r.imapSecurity,
        username: r.imapUsername,
      })
    } finally {
      setQuickTestingId(null)
    }
  }

  const commitGraceSeconds = async () => {
    const parsed = Number.parseInt(graceSecondsInput.trim(), 10)
    if (Number.isNaN(parsed) || parsed < 1 || parsed > 300) {
      toast.error('触发迟到宽限阈值需为 1–300 之间的整数（秒）')
      setGraceSecondsInput(String(settings.missedGraceSeconds))
      return
    }
    if (parsed === settings.missedGraceSeconds) return
    await onUpdateSettings({ missedGraceSeconds: parsed })
  }

  const matchedSmtpPreset = getSmtpPresetForEmail(senderForm.email)
  const matchedPreset = getImapPresetForEmail(recipientForm.email)

  const editingSender = React.useMemo(
    () => (senderForm.id ? senders.find((s) => s.id === senderForm.id) : undefined),
    [senders, senderForm.id]
  )

  const smtpEndpointChanged = React.useMemo(() => {
    if (!editingSender) return false
    const origSecurity = editingSender.smtpSecurity ?? 'ssl'
    const origHost = editingSender.smtpHost.trim().toLowerCase()
    const origPort = String(editingSender.smtpPort)
    const origUser = editingSender.smtpUsername.trim()
    const origAllowInvalidTls = editingSender.smtpAllowInvalidTls
    return (
      senderForm.smtpHost.trim().toLowerCase() !== origHost ||
      senderForm.smtpPort.trim() !== origPort ||
      senderForm.smtpSecurity !== origSecurity ||
      senderForm.smtpUsername.trim() !== origUser ||
      senderForm.smtpAllowInvalidTls !== origAllowInvalidTls
    )
  }, [editingSender, senderForm])

  const needsPasswordAfterEndpointChange = Boolean(
    senderForm.hasSmtpPassword &&
      smtpEndpointChanged &&
      !senderForm.newPassword.trim()
  )

  const handleConfirmDeleteSender = async () => {
    if (!deleteSenderTarget || deletingSender) return
    setDeletingSender(true)
    setDeleteSenderError(null)
    try {
      const res = await onDeleteSender(deleteSenderTarget.id)
      if (res.ok) {
        setDeleteSenderTarget(null)
        setDeleteSenderError(null)
      } else {
        setDeleteSenderError(res.error || '删除发件人失败，请稍后重试')
      }
    } finally {
      setDeletingSender(false)
    }
  }

  const handleConfirmDeleteRecipient = async () => {
    if (!deleteRecipientTarget || deletingRecipient) return
    setDeletingRecipient(true)
    setDeleteRecipientError(null)
    try {
      const res = await onDeleteRecipient(deleteRecipientTarget.id)
      if (res.ok) {
        setDeleteRecipientTarget(null)
        setDeleteRecipientError(null)
      } else {
        setDeleteRecipientError(res.error || '删除常用收件人失败，请稍后重试')
      }
    } finally {
      setDeletingRecipient(false)
    }
  }

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center border-b border-border px-6">
        <h1 className="truncate text-[15px] font-semibold tracking-tight text-foreground">
          设置
        </h1>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <Tabs
            value={activeTab}
            onValueChange={(v) => onTabChange(v as SettingsTab)}
          >
            <TabsList className="h-auto max-w-full flex-wrap justify-start gap-0.5">
              <TabsTrigger value="senders">
                发件人
                <span className="tabular-mono text-[11px] text-muted-foreground">
                  {senders.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="recipients">
                收件人
                <span className="tabular-mono text-[11px] text-muted-foreground">
                  {recipients.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="appearance">运行与外观</TabsTrigger>
              <TabsTrigger value="updates">
                软件更新
                {hasAvailableUpdate && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt"
                    aria-label="发现可用更新"
                  />
                )}
              </TabsTrigger>
              <TabsTrigger value="shortcuts">快捷键</TabsTrigger>
            </TabsList>

            {/* Tab 1: Senders */}
            <TabsContent value="senders" className="mt-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-foreground">发件人配置</h2>
                <Button size="sm" className="shrink-0" onClick={() => openSenderSheet()}>
                  <Plus className="h-3.5 w-3.5" />
                  新增发件人
                </Button>
              </div>

              <Card className="divide-y divide-border">
                {senders.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <Mail className="mx-auto h-6 w-6 text-muted-foreground/50" />
                    <p className="mt-2.5 text-xs font-medium text-foreground">
                      尚未配置发件人
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      点击「新增发件人」配置 SMTP 服务器和授权码
                    </p>
                  </div>
                ) : (
                  senders.map((sender) => {
                    const smtpEndpoint = formatSmtpEndpoint(
                      sender.smtpHost,
                      sender.smtpPort,
                      sender.smtpSecurity
                    )
                    return (
                      <div
                        key={sender.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-info/25 bg-info-subtle text-xs font-semibold text-info-foreground"
                          >
                            {privacyMode ? (
                              <User className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              (sender.displayName || sender.email).slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-foreground">
                                {sender.displayName
                                  ? maskName(sender.displayName, privacyMode)
                                  : maskEmail(sender.email, privacyMode)}
                              </span>
                              {sender.isDefault ? (
                                <Badge variant="cobalt">默认发件人</Badge>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => void onSetDefaultSender(sender.id)}
                                  className="inline-flex items-center gap-1 rounded-[5px] border border-border/80 bg-transparent px-1.5 py-0.5 text-[11px] font-medium leading-none text-muted-foreground transition-colors hover:border-info/35 hover:bg-info-subtle hover:text-info-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                                >
                                  <Star className="h-3 w-3" />
                                  设为默认
                                </button>
                              )}
                              {!sender.hasSmtpPassword && (
                                <Badge variant="warning">待填授权码</Badge>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-muted-foreground">
                              <span className="truncate select-text tabular-mono">
                                {maskEmail(sender.email, privacyMode)}
                              </span>
                              <span className="tabular-mono text-[11px] text-muted-foreground/80">
                                · {smtpEndpoint || '未配置 SMTP 服务器'}
                                {sender.smtpAllowInvalidTls ? ' · 忽略自签名 TLS' : ''}
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          <Button
                            variant="outline"
                            size="sm"
                            disabled={quickTestingSenderId !== null}
                            onClick={() => void runQuickListSenderSmtpTest(sender)}
                          >
                            {quickTestingSenderId === sender.id ? (
                              <Loader2 className="h-3.5 w-3.5 animate-spin" />
                            ) : (
                              <Wifi className="h-3.5 w-3.5" />
                            )}
                            测试连接
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openSenderSheet(sender)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            编辑
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger-foreground hover:bg-danger-subtle hover:text-danger-foreground"
                            onClick={() => {
                              setDeleteSenderError(null)
                              setDeleteSenderTarget(sender)
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </Card>
            </TabsContent>

            {/* Tab 2: Recipients */}
            <TabsContent value="recipients" className="mt-6 space-y-4">
              <div className="flex items-center justify-between gap-4">
                <h2 className="text-sm font-semibold text-foreground">常用收件人</h2>
                <Button size="sm" className="shrink-0" onClick={() => openRecipientSheet()}>
                  <Plus className="h-3.5 w-3.5" />
                  新增收件人
                </Button>
              </div>

              <Card className="divide-y divide-border">
                {recipients.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <UserCheck className="mx-auto h-6 w-6 text-muted-foreground/50" />
                    <p className="mt-2.5 text-xs font-medium text-foreground">
                      暂无常用收件人
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      可在写信时临时输入任意邮箱并一键「+ 存为常用」，或在此手动添加
                    </p>
                  </div>
                ) : (
                  recipients.map((rec) => {
                    return (
                      <div
                        key={rec.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <div className="flex min-w-0 items-center gap-3">
                          <div
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                              rec.imapEnabled
                                ? 'border-info/25 bg-info-subtle text-info-foreground'
                                : 'border-border bg-muted/60 text-muted-foreground'
                            )}
                          >
                            {privacyMode ? (
                              <User className="h-4 w-4" aria-hidden="true" />
                            ) : (
                              (rec.label || rec.email).slice(0, 1).toUpperCase()
                            )}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-foreground">
                                {rec.label
                                  ? maskName(rec.label, privacyMode)
                                  : maskEmail(rec.email, privacyMode)}
                              </span>
                              {rec.imapEnabled ? (
                                <Badge variant="cobalt" className="gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-info" />
                                  IMAP 已启用
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full border border-muted-foreground" />
                                  仅发信
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="select-text tabular-mono">
                                {maskEmail(rec.email, privacyMode)}
                              </span>
                              {rec.imapEnabled && rec.imapHost && (
                                <span className="tabular-mono text-[11px] text-muted-foreground/80">
                                  · {rec.imapHost}:{rec.imapPort ?? 993} (
                                  {formatImapSecurityLabel(rec.imapSecurity)})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex shrink-0 items-center gap-1">
                          {rec.imapEnabled && (
                            <Button
                              variant="outline"
                              size="sm"
                              disabled={quickTestingId === rec.id}
                              onClick={() => void runQuickListImapTest(rec)}
                            >
                              {quickTestingId === rec.id ? (
                                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                              ) : (
                                <Wifi className="h-3.5 w-3.5" />
                              )}
                              测试连接
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => openRecipientSheet(rec)}
                          >
                            <Edit3 className="h-3.5 w-3.5" />
                            编辑
                          </Button>
                          <Button
                            variant="ghost"
                            size="sm"
                            className="text-danger-foreground hover:bg-danger-subtle hover:text-danger-foreground"
                            onClick={() => {
                              setDeleteRecipientError(null)
                              setDeleteRecipientTarget(rec)
                            }}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </Card>
            </TabsContent>

            {/* Tab 3: Runtime & Appearance */}
            <TabsContent value="appearance" className="mt-6 space-y-5">
              {/* Theme Switcher & Screenshot Privacy Mode */}
              <Card className="divide-y divide-border">
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <h2 className="text-sm font-semibold text-foreground">外观主题</h2>

                  <Tabs
                    value={settings.theme}
                    activationMode="manual"
                    onValueChange={(value) => {
                      if (value === settings.theme) return
                      void onUpdateSettings({ theme: value as ThemeMode })
                    }}
                    className="shrink-0"
                  >
                    <TabsList aria-label="外观主题选择">
                      <TabsTrigger value="system">
                        <Monitor className="h-3.5 w-3.5" />
                        跟随系统
                      </TabsTrigger>
                      <TabsTrigger value="light">
                        <Sun className="h-3.5 w-3.5" />
                        浅色
                      </TabsTrigger>
                      <TabsTrigger value="dark">
                        <Moon className="h-3.5 w-3.5" />
                        深色
                      </TabsTrigger>
                    </TabsList>
                  </Tabs>
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>脱敏模式</span>
                      {privacyMode && <Badge variant="cobalt">已开启</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      隐藏邮箱前缀、显示名称、登录账号、附件名及邮件主题和正文，仅影响界面显示，不影响实际发信（Ctrl + Shift + H）
                    </p>
                  </div>
                  <Switch
                    checked={privacyMode}
                    onCheckedChange={(checked) => setPrivacyMode(checked)}
                  />
                </div>
              </Card>

              {/* Windows Runtime Protection */}
              <Card className="divide-y divide-border">
                <div className="px-5 py-3">
                  <h2 className="mb-2 text-sm font-semibold text-foreground">Windows 运行保护</h2>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-foreground">本地发信引擎</span>
                      <Badge variant={engineStatus.ready ? 'success' : 'destructive'}>
                        {engineStatus.ready ? '就绪' : '异常'}
                      </Badge>
                      <span className="tabular-mono text-muted-foreground">
                        待发 {engineStatus.scheduledCount} 条 · 发送中 {engineStatus.sendingCount} 条
                      </span>
                      <span className="tabular-mono text-muted-foreground">
                        上次检查：{formatDateTimeSec(engineStatus.lastCheckedAt)}
                      </span>
                    </div>
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={engineChecking}
                      onClick={() => void onRecheckEngine()}
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', engineChecking && 'animate-spin')} />
                      {engineChecking ? '检查中…' : '重新检查'}
                    </Button>
                  </div>
                  {!engineStatus.ready && engineStatus.errorReason && (
                    <p className="mt-1 break-words text-xs text-danger-foreground">
                      {engineStatus.errorReason}
                    </p>
                  )}
                </div>
                {/* Auto-Start on Windows Login */}
                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>开机自动启动</span>
                      {settings.autoStartEnabled && (
                        <Badge variant="cobalt">已开启</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Windows 登录时自动静默启动并驻留系统托盘，避免重启电脑后错过跨天预约
                    </p>
                  </div>
                  <Switch
                    aria-label="开机自动启动"
                    checked={settings.autoStartEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ autoStartEnabled: checked })
                    }
                  />
                </div>

                {/* Close Main Window Behavior */}
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <Label
                      htmlFor="settings-close-behavior"
                      className="text-[13px] font-medium text-foreground"
                    >
                      关闭主窗口时
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      选择点击窗口关闭按钮后的托盘驻留策略；托盘菜单可随时「彻底退出」
                    </p>
                  </div>
                  <Select
                    value={closeBehaviorValue}
                    onValueChange={(value) => {
                      if (value === closeBehaviorValue) return
                      if (value === 'always') {
                        void onUpdateSettings({
                          alwaysMinimizeToTray: true,
                          closeToTray: true,
                        })
                      } else if (value === 'when_active') {
                        void onUpdateSettings({
                          alwaysMinimizeToTray: false,
                          closeToTray: true,
                        })
                      } else if (value === 'exit') {
                        void onUpdateSettings({
                          alwaysMinimizeToTray: false,
                          closeToTray: false,
                        })
                      }
                    }}
                  >
                    <SelectTrigger
                      id="settings-close-behavior"
                      className="h-8 w-[224px] shrink-0 text-xs"
                    >
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      <SelectItem value="always">始终常驻系统托盘</SelectItem>
                      <SelectItem value="when_active">
                        有待发任务时最小化到托盘
                      </SelectItem>
                      <SelectItem value="exit">直接退出应用</SelectItem>
                    </SelectContent>
                  </Select>
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      防休眠保护
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      队列存在待发任务时阻止系统休眠
                    </p>
                  </div>
                  <Switch
                    checked={settings.wakeLockEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ wakeLockEnabled: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      Windows 桌面通知
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      发送完成、投递失败或错过触发窗口时推送桌面提醒
                    </p>
                  </div>
                  <Switch
                    checked={settings.desktopNotifications}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ desktopNotifications: checked })
                    }
                  />
                </div>

                {/* Missed Grace Threshold (seconds) */}
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <Label
                      htmlFor="missed-grace-seconds"
                      className="text-[13px] font-medium text-foreground"
                    >
                      触发迟到宽限阈值
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      超过预约时刻该秒数仍未触发时判定为已错过且不自动补发，范围 1–300 秒
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Input
                      id="missed-grace-seconds"
                      type="text"
                      inputMode="numeric"
                      value={graceSecondsInput}
                      onChange={(e) => setGraceSecondsInput(e.target.value.replace(/\D/g, ''))}
                      onBlur={() => void commitGraceSeconds()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void commitGraceSeconds()
                        }
                      }}
                      className="h-8 w-24 tabular-mono text-right text-xs"
                    />
                    <span className="text-xs text-muted-foreground">秒</span>
                  </div>
                </div>

                {/* SMTP Preconnect Warmup */}
                <div className="px-5 py-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <span>SMTP 提前建连预热</span>
                        {settings.smtpPreconnectEnabled && (
                          <Badge variant="cobalt">已开启</Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        定时触发前提前完成 TCP / TLS 握手与 SMTP 认证，到点立即提交发信；连接异常时自动无缝回退重新建连
                      </p>
                    </div>
                    <Switch
                      aria-label="SMTP 提前建连预热"
                      checked={settings.smtpPreconnectEnabled}
                      onCheckedChange={(checked) =>
                        void onUpdateSettings({ smtpPreconnectEnabled: checked })
                      }
                    />
                  </div>

                  {settings.smtpPreconnectEnabled && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-md border border-border/80 bg-panel/60 px-3.5 py-2.5">
                      <div className="min-w-0 flex-1">
                        <Label
                          htmlFor="settings-smtp-preconnect-lead"
                          className="text-xs font-medium text-foreground"
                        >
                          提前建连时间
                        </Label>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          到达预约时刻前发起预热建连，兼容 1–10 秒提前量
                        </p>
                      </div>
                      <Select
                        value={String(settings.smtpPreconnectLeadSeconds)}
                        onValueChange={(value) => {
                          const parsed = Number(value)
                          if (
                            !Number.isFinite(parsed) ||
                            parsed === settings.smtpPreconnectLeadSeconds
                          ) {
                            return
                          }
                          void onUpdateSettings({ smtpPreconnectLeadSeconds: parsed })
                        }}
                      >
                        <SelectTrigger
                          id="settings-smtp-preconnect-lead"
                          className="h-8 w-[164px] shrink-0 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="2">提前 2 秒</SelectItem>
                          <SelectItem value="3">提前 3 秒（推荐）</SelectItem>
                          <SelectItem value="5">提前 5 秒</SelectItem>
                          {![2, 3, 5].includes(settings.smtpPreconnectLeadSeconds) && (
                            <SelectItem value={String(settings.smtpPreconnectLeadSeconds)}>
                              提前 {settings.smtpPreconnectLeadSeconds} 秒（自定义）
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              </Card>

              {/* Attachments & Image Compression */}
              <Card className="divide-y divide-border">
                <div className="px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-foreground">
                    附件与图片压缩
                  </h2>
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>发送时自动调整图片大小并压缩</span>
                      {settings.imageCompressEnabled && (
                        <Badge variant="cobalt">已开启</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      放入图片附件后立即自动处理 JPG/PNG/WebP/BMP，保留透明 PNG 与 GIF/APNG/动画 WebP 原件并自动纠正手机竖拍方向，不影响 100ms 定时触发精度
                    </p>
                  </div>
                  <Switch
                    aria-label="发送时自动调整图片大小并压缩"
                    checked={settings.imageCompressEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ imageCompressEnabled: checked })
                    }
                  />
                </div>

                {settings.imageCompressEnabled && (
                  <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="settings-image-max-dimension"
                        className="text-xs font-medium text-foreground"
                      >
                        最大边长
                      </Label>
                      <Select
                        value={String(settings.imageMaxDimension)}
                        onValueChange={(value) => {
                          const parsed = Number(value)
                          if (
                            !Number.isFinite(parsed) ||
                            parsed === settings.imageMaxDimension
                          ) {
                            return
                          }
                          void onUpdateSettings({ imageMaxDimension: parsed })
                        }}
                      >
                        <SelectTrigger
                          id="settings-image-max-dimension"
                          className="h-8 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="1280">1280 px</SelectItem>
                          <SelectItem value="1920">1920 px（推荐）</SelectItem>
                          <SelectItem value="2560">2560 px</SelectItem>
                          <SelectItem value="0">仅压缩不缩放</SelectItem>
                          {![0, 1280, 1920, 2560].includes(
                            settings.imageMaxDimension
                          ) && (
                            <SelectItem value={String(settings.imageMaxDimension)}>
                              {settings.imageMaxDimension} px（自定义）
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="settings-image-quality"
                        className="text-xs font-medium text-foreground"
                      >
                        压缩画质
                      </Label>
                      <Select
                        value={String(settings.imageQuality)}
                        onValueChange={(value) => {
                          const parsed = Number(value)
                          if (
                            !Number.isFinite(parsed) ||
                            parsed === settings.imageQuality
                          ) {
                            return
                          }
                          void onUpdateSettings({ imageQuality: parsed })
                        }}
                      >
                        <SelectTrigger
                          id="settings-image-quality"
                          className="h-8 text-xs"
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="85">高画质（85%）</SelectItem>
                          <SelectItem value="78">均衡（78%，推荐）</SelectItem>
                          <SelectItem value="65">小体积（65%）</SelectItem>
                          {![85, 78, 65].includes(settings.imageQuality) && (
                            <SelectItem value={String(settings.imageQuality)}>
                              自定义（{settings.imageQuality}%）
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  </div>
                )}

                <div className="bg-panel/40 px-5 py-2.5 text-[11px] text-muted-foreground">
                  单封最多 10 个附件，压缩后总大小不超过 25 MB，本地快照随历史记录保留并在删除记录时自动清理。
                </div>
              </Card>
            </TabsContent>

            {/* Tab 4: Software Updates & Changelog */}
            <TabsContent value="updates" className="mt-6">
              <SettingsUpdatesTab
                appVersion={appVersion}
                autoCheckUpdates={settings.autoCheckUpdates}
                checkingUpdate={checkingUpdate}
                updateBusy={updateBusy}
                updateStatusText={updateStatusText}
                hasAvailableUpdate={hasAvailableUpdate}
                availableUpdateSummary={availableUpdateSummary}
                onToggleAutoCheckUpdates={(checked) =>
                  void onUpdateSettings({ autoCheckUpdates: checked })
                }
                onCheckUpdate={onCheckUpdate}
                onOpenUpdateDialog={onOpenUpdateDialog}
              />
            </TabsContent>

            {/* Tab 5: Keyboard Shortcuts */}
            <TabsContent value="shortcuts" className="mt-6">
              <SettingsShortcutsTab />
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>

      {/* Single-layer Sheet: Add / Edit Sender */}
      <Sheet
        open={senderSheetOpen}
        onOpenChange={(open) => {
          setSenderSheetOpen(open)
          if (!open) invalidateSmtpTest()
        }}
      >
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{senderForm.id ? '编辑发件人' : '新增发件人'}</SheetTitle>
            <SheetDescription>
              配置认证 SMTP 发件账号，授权码由 Windows 凭据加密保存
            </SheetDescription>
          </SheetHeader>

          <form
            onSubmit={(e) => void handleSenderSubmit(e)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="space-y-3.5 overflow-y-auto px-5 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="sender-email">发件邮箱 *</Label>
                <Input
                  id="sender-email"
                  type="email"
                  required
                  value={senderForm.email}
                  onChange={(e) => handleSenderEmailChange(e.target.value)}
                  placeholder="name@qq.com"
                  className={cn(
                    'tabular-mono text-xs',
                    privacyMode && Boolean(senderForm.email.trim()) && PRIVACY_INPUT_MASK_CLASS
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="sender-name">显示名称（可选）</Label>
                <Input
                  id="sender-name"
                  value={senderForm.displayName}
                  onChange={(e) =>
                    setSenderForm((prev) => ({
                      ...prev,
                      displayName: e.target.value,
                    }))
                  }
                  placeholder="例如 林深"
                  className={cn(
                    'text-xs',
                    privacyMode && Boolean(senderForm.displayName.trim()) && PRIVACY_INPUT_MASK_CLASS
                  )}
                />
              </div>

              <Separator />

              <div className="space-y-3">
                    {matchedSmtpPreset && (
                      <Alert variant="info" className="py-2">
                        <Sparkles />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs">
                            已识别 {matchedSmtpPreset.label} 域名模板
                          </span>
                          <button
                            type="button"
                            onClick={applySenderDomainTemplate}
                            className="shrink-0 text-xs font-medium text-info-foreground underline-offset-4 hover:underline"
                          >
                            一键填入
                          </button>
                        </div>
                      </Alert>
                    )}

                    {/* SMTP Host + Port */}
                    <div className="grid grid-cols-[1fr_84px] gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="smtp-host">SMTP 主机 *</Label>
                        <Input
                          id="smtp-host"
                          value={senderForm.smtpHost}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              smtpHost: e.target.value,
                            }))
                            invalidateSmtpTest()
                          }}
                          placeholder="smtp.qq.com"
                          className="tabular-mono text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="smtp-port">端口 *</Label>
                        <Input
                          id="smtp-port"
                          inputMode="numeric"
                          value={senderForm.smtpPort}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              smtpPort: e.target.value,
                            }))
                            invalidateSmtpTest()
                          }}
                          placeholder="465"
                          className="tabular-mono text-xs"
                        />
                      </div>
                    </div>

                    {/* Security + Username */}
                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label>加密方式</Label>
                        <Select
                          value={senderForm.smtpSecurity}
                          onValueChange={(v) =>
                            handleSenderSecurityChange(v as SmtpSecurity)
                          }
                        >
                          <SelectTrigger className="text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ssl">SSL/TLS (465)</SelectItem>
                            <SelectItem value="starttls">STARTTLS (587)</SelectItem>
                            <SelectItem value="none">无加密（仅测试）</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="smtp-username">SMTP 登录账号 *</Label>
                        <Input
                          id="smtp-username"
                          value={senderForm.smtpUsername}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              smtpUsername: e.target.value,
                            }))
                            invalidateSmtpTest()
                          }}
                          placeholder="通常为发件邮箱"
                          className={cn(
                            'tabular-mono text-xs',
                            privacyMode && Boolean(senderForm.smtpUsername.trim()) && PRIVACY_INPUT_MASK_CLASS
                          )}
                        />
                      </div>
                    </div>

                    {/* SMTP Password / Auth Code */}
                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="smtp-password">
                          SMTP 密码 / 授权码 {senderForm.hasSmtpPassword ? '' : '*'}
                        </Label>
                        {senderForm.hasSmtpPassword && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-success-foreground">
                            <KeyRound className="h-3 w-3" />
                            已存入 Windows 凭据
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Input
                          id="smtp-password"
                          type={showSmtpPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={senderForm.newPassword}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              newPassword: e.target.value,
                            }))
                            invalidateSmtpTest()
                          }}
                          placeholder={
                            senderForm.hasSmtpPassword
                              ? '已保存系统凭据，留空则保持不变'
                              : '输入邮箱授权码或应用专用密码'
                          }
                          className="pr-8 text-xs"
                        />
                        <button
                          type="button"
                          aria-label={showSmtpPassword ? '隐藏密码' : '显示密码'}
                          onClick={() => setShowSmtpPassword((v) => !v)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                        >
                          {showSmtpPassword ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        QQ / 163 / Gmail 请填写邮箱授权码或应用专用密码。
                      </p>
                      {needsPasswordAfterEndpointChange && (
                        <Alert variant="warning">
                          <AlertTriangle />
                          <AlertDescription>
                            已修改服务器、端口、加密方式或登录账号，请重新输入密码或授权码后再测试连接或保存。
                          </AlertDescription>
                        </Alert>
                      )}
                    </div>

                    {/* Advanced Collapsible: Allow Invalid TLS */}
                    <Collapsible
                      open={senderAdvancedOpen}
                      onOpenChange={setSenderAdvancedOpen}
                    >
                      <CollapsibleTrigger asChild>
                        <button
                          type="button"
                          className="flex w-full items-center justify-between gap-2 rounded-md py-1 text-left text-xs font-medium text-muted-foreground transition-colors hover:text-foreground"
                        >
                          <span className="flex min-w-0 items-center gap-1.5">
                            <ServerCog className="h-3.5 w-3.5 shrink-0" />
                            <span className="truncate">高级选项</span>
                            {senderForm.smtpAllowInvalidTls && (
                              <Badge variant="warning" className="shrink-0">
                                已忽略证书校验
                              </Badge>
                            )}
                          </span>
                          <ChevronRight
                            className={cn(
                              'h-3.5 w-3.5 shrink-0 transition-transform duration-150',
                              senderAdvancedOpen && 'rotate-90'
                            )}
                          />
                        </button>
                      </CollapsibleTrigger>
                      <CollapsibleContent>
                        <div className="mt-2 flex items-center justify-between gap-3 rounded-md border border-border/80 px-3 py-2.5">
                          <div className="min-w-0">
                            <div className="text-xs font-medium text-foreground">
                              忽略自签名 TLS 证书
                            </div>
                            <div className="mt-0.5 text-[11px] text-muted-foreground">
                              仅自建测试 SMTP 时开启，连接公共邮局请保持关闭
                            </div>
                          </div>
                          <Switch
                            checked={senderForm.smtpAllowInvalidTls}
                            onCheckedChange={(checked) => {
                              setSenderForm((prev) => ({
                                ...prev,
                                smtpAllowInvalidTls: checked,
                              }))
                              invalidateSmtpTest()
                            }}
                          />
                        </div>
                      </CollapsibleContent>
                    </Collapsible>

                    {/* Test SMTP Connection Button & Inline Result */}
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={senderSmtpTesting || needsPasswordAfterEndpointChange}
                        onClick={() => void runSheetSenderSmtpTest()}
                      >
                        {senderSmtpTesting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5 text-cobalt" />
                        )}
                        {senderSmtpTesting ? '正在连接…' : '测试 SMTP 连接'}
                      </Button>
                      <span className="text-[11px] text-muted-foreground">
                        保存前可直接验证连接
                      </span>
                    </div>

                    {senderSmtpTestResult && (
                      <Alert
                        variant={senderSmtpTestResult.ok ? 'success' : 'destructive'}
                      >
                        {senderSmtpTestResult.ok ? <CheckCircle2 /> : <XCircle />}
                        <AlertTitle className="flex flex-wrap items-center gap-1.5 text-xs">
                          <span>
                            {senderSmtpTestResult.ok ? '认证连接成功' : '认证连接失败'}
                          </span>
                          <span className="tabular-mono text-[11px] font-normal opacity-85">
                            {senderSmtpTestResult.durationMs} ms
                          </span>
                          {senderSmtpTestResult.authMechanism && (
                            <Badge
                              variant={senderSmtpTestResult.ok ? 'success' : 'outline'}
                              className="tabular-mono"
                            >
                              {senderSmtpTestResult.authMechanism}
                            </Badge>
                          )}
                        </AlertTitle>
                        <AlertDescription className="break-words">
                          {maskTextEmails(senderSmtpTestResult.message, privacyMode)}
                        </AlertDescription>
                      </Alert>
                    )}
              </div>

              <Separator />

              <div className="flex items-center justify-between gap-3 py-0.5">
                <div>
                  <div className="text-xs font-medium text-foreground">设为默认发件人</div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    新建邮件时将自动预选此发件人
                  </div>
                </div>
                <Switch
                  checked={senderForm.isDefault}
                  onCheckedChange={(checked) =>
                    setSenderForm((prev) => ({ ...prev, isDefault: checked }))
                  }
                />
              </div>
            </div>

            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingSender}
                onClick={() => {
                  invalidateSmtpTest()
                  setSenderSheetOpen(false)
                }}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={savingSender}>
                {savingSender && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存发件人
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Recipient and IMAP settings */}
      <Sheet
        open={recipientSheetOpen}
        onOpenChange={(open) => {
          setRecipientSheetOpen(open)
          if (!open) invalidateImapTest()
        }}
      >
        <SheetContent>
          <SheetHeader>
            <SheetTitle>
              {recipientForm.id ? '编辑常用收件人' : '新增常用收件人'}
            </SheetTitle>
            <SheetDescription>
              保存常用收件邮箱，按需启用 IMAP 实到追踪
            </SheetDescription>
          </SheetHeader>

          <form
            onSubmit={(e) => void handleRecipientSubmit(e)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="space-y-3.5 overflow-y-auto px-5 py-4">
              <div className="space-y-1.5">
                <Label htmlFor="rec-email">收件邮箱 *</Label>
                <Input
                  id="rec-email"
                  type="email"
                  required
                  value={recipientForm.email}
                  onChange={(e) => handleRecipientEmailChange(e.target.value)}
                  placeholder="例如 chen.ming@qq.com"
                  className={cn(
                    'tabular-mono text-xs',
                    privacyMode && Boolean(recipientForm.email.trim()) && PRIVACY_INPUT_MASK_CLASS
                  )}
                />
              </div>

              <div className="space-y-1.5">
                <Label htmlFor="rec-label">备注名称（可选）</Label>
                <Input
                  id="rec-label"
                  value={recipientForm.label}
                  onChange={(e) =>
                    setRecipientForm((prev) => ({ ...prev, label: e.target.value }))
                  }
                  placeholder="例如 陈明 · 外部合作方"
                  className={cn(
                    'text-xs',
                    privacyMode && Boolean(recipientForm.label.trim()) && PRIVACY_INPUT_MASK_CLASS
                  )}
                />
              </div>

              <Separator />

              {/* IMAP Tracking Toggle */}
              <div className="flex items-center justify-between gap-3 py-0.5">
                <div className="min-w-0 flex-1">
                  <div className="text-xs font-semibold text-foreground">
                    启用 IMAP 实到时间追踪
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    发信完成后自动读取目标邮箱服务器收件时间（秒级）
                  </div>
                </div>
                <Switch
                  checked={recipientForm.imapEnabled}
                  onCheckedChange={handleToggleImapInSheet}
                />
              </div>

              <Collapsible open={recipientForm.imapEnabled}>
                <CollapsibleContent>
                  <div className="space-y-3 pt-1">
                    {matchedPreset && (
                      <Alert variant="info" className="py-2">
                        <Sparkles />
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs">
                            已识别 {matchedPreset.provider} 域名模板
                          </span>
                          <button
                            type="button"
                            onClick={applyDomainTemplate}
                            className="shrink-0 text-xs font-medium text-info-foreground underline-offset-4 hover:underline"
                          >
                            一键填入
                          </button>
                        </div>
                      </Alert>
                    )}

                    <div className="grid grid-cols-[1fr_84px] gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="imap-host">IMAP 服务器 *</Label>
                        <Input
                          id="imap-host"
                          value={recipientForm.imapHost}
                          onChange={(e) => {
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapHost: e.target.value,
                            }))
                            invalidateImapTest()
                          }}
                          placeholder="imap.qq.com"
                          className="tabular-mono text-xs"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="imap-port">端口 *</Label>
                        <Input
                          id="imap-port"
                          inputMode="numeric"
                          value={recipientForm.imapPort}
                          onChange={(e) => {
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapPort: e.target.value,
                            }))
                            invalidateImapTest()
                          }}
                          placeholder="993"
                          className="tabular-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="grid grid-cols-1 gap-2.5 sm:grid-cols-2">
                      <div className="space-y-1.5">
                        <Label>加密方式</Label>
                        <Select
                          value={recipientForm.imapSecurity}
                          onValueChange={(v) => {
                            const sec = v as ImapSecurity
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapSecurity: sec,
                              imapPort: sec === 'ssl' ? '993' : '143',
                            }))
                            invalidateImapTest()
                          }}
                        >
                          <SelectTrigger className="text-xs">
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="ssl">SSL/TLS (推荐)</SelectItem>
                            <SelectItem value="starttls">STARTTLS</SelectItem>
                          </SelectContent>
                        </Select>
                      </div>

                      <div className="space-y-1.5">
                        <Label htmlFor="imap-user">IMAP 登录账号 *</Label>
                        <Input
                          id="imap-user"
                          value={recipientForm.imapUsername}
                          onChange={(e) => {
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapUsername: e.target.value,
                            }))
                            invalidateImapTest()
                          }}
                          placeholder="通常为收件邮箱"
                          className={cn(
                            'tabular-mono text-xs',
                            privacyMode && Boolean(recipientForm.imapUsername.trim()) && PRIVACY_INPUT_MASK_CLASS
                          )}
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between gap-2">
                        <Label htmlFor="imap-password">
                          独立密码 / 授权码 {recipientForm.hasImapPassword ? '' : '*'}
                        </Label>
                        {recipientForm.hasImapPassword && (
                          <span className="inline-flex items-center gap-1 text-[11px] text-success-foreground">
                            <KeyRound className="h-3 w-3" />
                            已存入 Windows 凭据
                          </span>
                        )}
                      </div>
                      <div className="relative">
                        <Input
                          id="imap-password"
                          type={showImapPassword ? 'text' : 'password'}
                          autoComplete="new-password"
                          value={recipientForm.newPassword}
                          onChange={(e) => {
                            setRecipientForm((prev) => ({
                              ...prev,
                              newPassword: e.target.value,
                            }))
                            invalidateImapTest()
                          }}
                          placeholder={
                            recipientForm.hasImapPassword
                              ? '已安全保存，留空则保持原密码不变'
                              : '输入 IMAP 授权码或应用专用密码'
                          }
                          className="pr-8 text-xs"
                        />
                        <button
                          type="button"
                          aria-label={showImapPassword ? '隐藏密码' : '显示密码'}
                          onClick={() => setShowImapPassword((v) => !v)}
                          className="absolute right-1.5 top-1/2 -translate-y-1/2 rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                        >
                          {showImapPassword ? (
                            <EyeOff className="h-3.5 w-3.5" />
                          ) : (
                            <Eye className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                      <p className="text-[11px] text-muted-foreground">
                        编辑时不回显明文密码，仅在输入新密码时覆盖更新系统凭据。
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        disabled={imapTesting}
                        onClick={() => void runSheetImapTest()}
                      >
                        {imapTesting ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <ShieldCheck className="h-3.5 w-3.5 text-cobalt" />
                        )}
                        {imapTesting ? '正在连接…' : '测试 IMAP 连接'}
                      </Button>
                    </div>

                    {imapTestResult && (
                      <Alert variant={imapTestResult.ok ? 'success' : 'destructive'}>
                        {imapTestResult.ok ? <CheckCircle2 /> : <XCircle />}
                        <AlertDescription className="space-y-0.5">
                          <div className="break-words">
                            {maskTextEmails(imapTestResult.message, privacyMode)}（{imapTestResult.durationMs} ms）
                          </div>
                          {imapTestResult.mailboxes.length > 0 && (
                            <div className="truncate tabular-mono text-[11px] opacity-85">
                              可见目录：{imapTestResult.mailboxes.slice(0, 6).join(', ')}
                            </div>
                          )}
                        </AlertDescription>
                      </Alert>
                    )}
                  </div>
                </CollapsibleContent>
              </Collapsible>
            </div>

            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingRecipient}
                onClick={() => {
                  invalidateImapTest()
                  setRecipientSheetOpen(false)
                }}
              >
                取消
              </Button>
              <Button type="submit" size="sm" disabled={savingRecipient}>
                {savingRecipient && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存收件人
              </Button>
            </SheetFooter>
          </form>
        </SheetContent>
      </Sheet>

      {/* Delete Sender AlertDialog */}
      <AlertDialog
        open={Boolean(deleteSenderTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingSender) {
            setDeleteSenderTarget(null)
            setDeleteSenderError(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该发件人？</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 text-xs text-muted-foreground">
                <p>
                  将移除发件人{' '}
                  <span className="tabular-mono font-medium text-foreground">
                    {maskEmail(deleteSenderTarget?.email, privacyMode)}
                  </span>
                  {deleteSenderTarget?.hasSmtpPassword
                    ? ' 及其保存的 SMTP 认证凭据'
                    : ''}
                  。删除后历史记录仍保留发件人快照。
                </p>
                <Alert variant="warning">
                  <AlertTriangle />
                  <AlertDescription>
                    若该发件人当前存在待发送或发送中的预约，系统会阻止删除；请先取消或修改对应预约后再删除。
                  </AlertDescription>
                </Alert>
                {deleteSenderError && (
                  <Alert variant="destructive">
                    <XCircle />
                    <AlertDescription className="break-words">
                      {maskTextEmails(deleteSenderError, privacyMode)}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingSender}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingSender}
              onClick={(e) => {
                e.preventDefault()
                void handleConfirmDeleteSender()
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingSender && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {deletingSender ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Recipient AlertDialog */}
      <AlertDialog
        open={Boolean(deleteRecipientTarget)}
        onOpenChange={(open) => {
          if (!open && !deletingRecipient) {
            setDeleteRecipientTarget(null)
            setDeleteRecipientError(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该常用收件人？</AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2.5 text-xs text-muted-foreground">
                <p>
                  将从常用列表移除{' '}
                  <span className="tabular-mono font-medium text-foreground">
                    {maskEmail(deleteRecipientTarget?.email, privacyMode)}
                  </span>
                  {deleteRecipientTarget?.imapEnabled
                    ? ' 及其关联的 IMAP 凭据配置'
                    : ''}
                  ，不影响已有预约和投递历史记录。
                </p>
                {deleteRecipientError && (
                  <Alert variant="destructive">
                    <XCircle />
                    <AlertDescription className="break-words">
                      {maskTextEmails(deleteRecipientError, privacyMode)}
                    </AlertDescription>
                  </Alert>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingRecipient}>取消</AlertDialogCancel>
            <AlertDialogAction
              disabled={deletingRecipient}
              onClick={(e) => {
                e.preventDefault()
                void handleConfirmDeleteRecipient()
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              {deletingRecipient && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              {deletingRecipient ? '删除中…' : '确认删除'}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
