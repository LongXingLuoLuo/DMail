import { MailCredentialGuidePopover } from '@/components/MailCredentialGuide'
import { getMailProviderGuideForEmail, isLikelyAuthFailureMessage } from '@/lib/mail-provider-guides'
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
import {
  formatSmtpEndpoint,
  getDefaultSmtpPort,
  getSmtpPresetForEmail,
  isValidEmail,
  normalizeEmail
} from '@/lib/dmail-utils'
import {
  isPrivacyModeEnabled,
  maskEmail,
  maskName,
  maskTextEmails,
  usePrivacy,
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  SenderInput,
  SenderRecord,
  SenderSheetIntent,
  SenderSmtpTestInput,
  SenderSmtpTestResult,
  SmtpSecurity
} from '@/types/dmail'
import {
  AlertTriangle,
  ChevronRight,
  Edit3,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  Mail,
  Plus,
  Search,
  ServerCog,
  ShieldCheck,
  Star,
  Trash2,
  User,
  Wifi,
  X,
  XCircle,
  HelpCircle,
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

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

type SenderFormErrorField =
  | 'email'
  | 'smtpHost'
  | 'smtpPort'
  | 'smtpUsername'
  | 'smtpPassword'

type SenderFormErrors = Partial<Record<SenderFormErrorField, string>>

const INPUT_ERROR_CLASS =
  'border-danger/60 focus-visible:border-danger focus-visible:ring-danger/30'

interface SendersPanelProps {
  senders: SenderRecord[]
  senderSheetIntent: SenderSheetIntent | null
  onConsumeSenderSheetIntent: () => void
  onSaveSender: (input: SenderInput) => Promise<boolean>
  onSetDefaultSender: (id: string) => Promise<void>
  onDeleteSender: (id: string) => Promise<{ ok: boolean; error?: string }>
  onTestSenderSmtp: (input: SenderSmtpTestInput) => Promise<SenderSmtpTestResult>
}

export function SendersPanel({
  senders,
  senderSheetIntent,
  onConsumeSenderSheetIntent,
  onSaveSender,
  onSetDefaultSender,
  onDeleteSender,
  onTestSenderSmtp,
}: SendersPanelProps) {
  const { privacyMode } = usePrivacy()
  const [query, setQuery] = React.useState('')
  const normalizedQuery = query.trim().toLocaleLowerCase()
  const filteredSenders = React.useMemo(() => {
    if (!normalizedQuery) return senders
    return senders.filter((sender) =>
      `${sender.displayName ?? ''} ${sender.email} ${sender.smtpHost ?? ''}`
        .toLocaleLowerCase()
        .includes(normalizedQuery)
    )
  }, [senders, normalizedQuery])
  // Sender Sheet & Delete state
  const [smtpGuideFocusSignal, setSmtpGuideFocusSignal] = React.useState(0)
  const [smtpGuideOpen, setSmtpGuideOpen] = React.useState(false)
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
  const [fieldErrors, setFieldErrors] = React.useState<SenderFormErrors>({})
  const invalidFieldsToFocus = React.useRef<SenderFormErrors | null>(null)
  const emailInputRef = React.useRef<HTMLInputElement>(null)
  const smtpHostInputRef = React.useRef<HTMLInputElement>(null)
  const smtpPortInputRef = React.useRef<HTMLInputElement>(null)
  const smtpUsernameInputRef = React.useRef<HTMLInputElement>(null)
  const smtpPasswordInputRef = React.useRef<HTMLInputElement>(null)
  const smtpTestReqIdRef = React.useRef(0)

  const clearFieldErrors = React.useCallback((...fields: SenderFormErrorField[]) => {
    setFieldErrors((prev) => {
      let changed = false
      const next = { ...prev }
      for (const field of fields) {
        if (next[field] !== undefined) {
          delete next[field]
          changed = true
        }
      }
      return changed ? next : prev
    })
  }, [])

  React.useLayoutEffect(() => {
    const errors = invalidFieldsToFocus.current
    invalidFieldsToFocus.current = null
    if (!senderSheetOpen || !errors) return

    const order: Array<[SenderFormErrorField, React.RefObject<HTMLInputElement | null>]> = [
      ['email', emailInputRef],
      ['smtpHost', smtpHostInputRef],
      ['smtpPort', smtpPortInputRef],
      ['smtpUsername', smtpUsernameInputRef],
      ['smtpPassword', smtpPasswordInputRef],
    ]
    for (const [field, ref] of order) {
      if (errors[field] && fieldErrors[field]) {
        ref.current?.focus()
        break
      }
    }
  }, [fieldErrors, senderSheetOpen])

  const invalidateSmtpTest = React.useCallback(() => {
    smtpTestReqIdRef.current += 1
    setSenderSmtpTesting(false)
    setSenderSmtpTestResult(null)
  }, [])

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
    setFieldErrors({})
    setShowSmtpPassword(false)
    invalidateSmtpTest()
    setSmtpGuideOpen(false)
    setSmtpGuideFocusSignal(0)
    setSenderSheetOpen(true)
  }, [senders.length, invalidateSmtpTest])

  React.useEffect(() => {
    if (!senderSheetIntent?.openCreate) return
    openSenderSheet()
    onConsumeSenderSheetIntent()
  }, [senderSheetIntent, openSenderSheet, onConsumeSenderSheetIntent])

  const handleSenderEmailChange = (nextEmail: string) => {
    const preset = getSmtpPresetForEmail(nextEmail)
    const prevPreset = getSmtpPresetForEmail(senderForm.email)
    const trimmedPrevHost = senderForm.smtpHost.trim()
    const willAutoHost =
      !trimmedPrevHost || (Boolean(prevPreset) && trimmedPrevHost === prevPreset!.host)
    const trimmedPrevUser = senderForm.smtpUsername.trim()
    const willAutoUser =
      !trimmedPrevUser || trimmedPrevUser === senderForm.email.trim()
    const fieldsToClear: SenderFormErrorField[] = ['email']
    if (preset && willAutoHost) {
      fieldsToClear.push('smtpHost', 'smtpPort')
    }
    if (willAutoUser && nextEmail.trim()) {
      fieldsToClear.push('smtpUsername')
    }

    setSenderForm((prev) => {
      const currentPrevPreset = getSmtpPresetForEmail(prev.email)
      const currentTrimmedPrevHost = prev.smtpHost.trim()
      const shouldAutoHost =
        !currentTrimmedPrevHost ||
        (Boolean(currentPrevPreset) && currentTrimmedPrevHost === currentPrevPreset!.host)
      const currentTrimmedPrevUser = prev.smtpUsername.trim()
      const shouldAutoUser =
        !currentTrimmedPrevUser || currentTrimmedPrevUser === prev.email.trim()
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
    clearFieldErrors(...fieldsToClear)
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
      smtpUsername: prev.email.trim() || prev.smtpUsername.trim(),
    }))
    clearFieldErrors('smtpHost', 'smtpPort', 'smtpUsername')
    invalidateSmtpTest()
    toast.success(`已应用 ${preset.label} SMTP 模板`)
  }

  const handleSenderSecurityChange = (nextSec: SmtpSecurity) => {
    const prevDefaultPort = String(getDefaultSmtpPort(senderForm.smtpSecurity))
    const trimmedPort = senderForm.smtpPort.trim()
    const nextPort = !trimmedPort || trimmedPort === prevDefaultPort
      ? String(getDefaultSmtpPort(nextSec))
      : senderForm.smtpPort
    setSenderForm((prev) => ({ ...prev, smtpSecurity: nextSec, smtpPort: nextPort }))
    if (nextPort !== senderForm.smtpPort) clearFieldErrors('smtpPort')
    invalidateSmtpTest()
  }

  const runSheetSenderSmtpTest = async () => {
    const host = senderForm.smtpHost.trim()
    const username = senderForm.smtpUsername.trim()
    const portResult = parsePortField(senderForm.smtpPort)
    const errors: SenderFormErrors = {}

    if (!host) {
      errors.smtpHost = '请先填写 SMTP 服务器主机'
    }
    if (portResult.error) {
      errors.smtpPort = portResult.error
    }
    if (!username) {
      errors.smtpUsername = '请先填写 SMTP 登录账号'
    }
    if (needsPasswordAfterEndpointChange) {
      errors.smtpPassword = '已修改连接端点或登录账号，请重新输入密码/授权码后再测试'
    } else if (!senderForm.hasSmtpPassword && !senderForm.newPassword.trim()) {
      errors.smtpPassword = '首次配置认证 SMTP 请输入邮箱授权码或密码'
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors((prev) => ({
        ...(prev.email ? { email: prev.email } : {}),
        ...errors,
      }))
      invalidFieldsToFocus.current = errors
      return
    }

    clearFieldErrors('smtpHost', 'smtpPort', 'smtpUsername', 'smtpPassword')

    const reqId = ++smtpTestReqIdRef.current
    setSenderSmtpTesting(true)
    setSenderSmtpTestResult(null)
    try {
      const res = await onTestSenderSmtp({
        senderId: senderForm.id,
        host,
        port: portResult.port!,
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
    const errors: SenderFormErrors = {}
    const trimmedEmail = senderForm.email.trim()
    if (!trimmedEmail) {
      errors.email = '请填写发件人邮箱地址'
    } else if (!isValidEmail(trimmedEmail) || Boolean(emailInputRef.current?.validity.typeMismatch)) {
      errors.email = '请输入有效的发件人邮箱地址'
    } else {
      const duplicated = senders.some(
        (s) =>
          s.id !== senderForm.id &&
          normalizeEmail(s.email) === normalizeEmail(trimmedEmail)
      )
      if (duplicated) {
        errors.email = '该发件人邮箱已存在'
      }
    }

    const smtpHost = senderForm.smtpHost.trim()
    const smtpUsername = senderForm.smtpUsername.trim()
    const portResult = parsePortField(senderForm.smtpPort)

    if (!smtpHost) {
      errors.smtpHost = '请填写 SMTP 服务器主机'
    }
    if (portResult.error) {
      errors.smtpPort = portResult.error
    }
    if (!smtpUsername) {
      errors.smtpUsername = '请填写 SMTP 登录账号'
    }
    if (needsPasswordAfterEndpointChange) {
      errors.smtpPassword = '已修改 SMTP 连接设置，请重新输入密码/授权码后再保存'
    } else if (!senderForm.hasSmtpPassword && !senderForm.newPassword.trim()) {
      errors.smtpPassword = '请填写 SMTP 密码或邮箱授权码（将存入 Windows 凭据）'
    }

    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors)
      invalidFieldsToFocus.current = errors
      return
    }

    setFieldErrors({})
    setSavingSender(true)
    try {
      const ok = await onSaveSender({
        id: senderForm.id,
        email: trimmedEmail,
        displayName: senderForm.displayName.trim() || undefined,
        isDefault: senderForm.isDefault,
        smtpHost,
        smtpPort: portResult.port!,
        smtpSecurity: senderForm.smtpSecurity,
        smtpUsername,
        smtpAllowInvalidTls: senderForm.smtpAllowInvalidTls,
        smtpPassword: senderForm.newPassword.trim() || undefined,
      })
      if (ok) {
        setFieldErrors({})
        invalidateSmtpTest()
        setSmtpGuideOpen(false)
        setSmtpGuideFocusSignal(0)
        setSenderSheetOpen(false)
      }
    } finally {
      setSavingSender(false)
    }
  }

  const parsePortField = (raw: string): { port?: number; error?: string } => {
    const trimmed = raw.trim()
    if (!trimmed) {
      return { error: '请填写 SMTP 端口' }
    }
    if (!/^\d{1,5}$/.test(trimmed)) {
      return { error: '请输入有效的 SMTP 端口（1–65535）' }
    }
    const num = Number(trimmed)
    if (num < 1 || num > 65535) {
      return { error: 'SMTP 端口范围需在 1–65535 之间' }
    }
    return { port: num }
  }

  function openSmtpCredentialGuide() {
    setSmtpGuideOpen(true)
    setSmtpGuideFocusSignal((prev) => prev + 1)
  }

  const senderGuideMatch = getMailProviderGuideForEmail(senderForm.email)
  const matchedSmtpPreset = getSmtpPresetForEmail(senderForm.email)
  const isMatchedPresetApplied = Boolean(
    matchedSmtpPreset &&
    senderForm.smtpHost.trim().toLowerCase() === matchedSmtpPreset.host.toLowerCase() &&
    senderForm.smtpPort.trim() === String(matchedSmtpPreset.port) &&
    senderForm.smtpSecurity === matchedSmtpPreset.security &&
    senderForm.smtpUsername.trim().toLowerCase() === senderForm.email.trim().toLowerCase()
  )
  const showSmtpPresetBanner = Boolean(matchedSmtpPreset && !isMatchedPresetApplied)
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

  React.useLayoutEffect(() => {
    if (editingSender && senderForm.hasSmtpPassword && !needsPasswordAfterEndpointChange) {
      clearFieldErrors('smtpPassword')
    }
  }, [clearFieldErrors, editingSender, needsPasswordAfterEndpointChange, senderForm.hasSmtpPassword])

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

  return (
    <div className="flex h-full flex-col bg-surface">
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl space-y-4 px-6 pb-10 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="relative min-w-0 max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
              <Input
                type="text"
                aria-label="搜索发件账号"
                placeholder="搜索显示名称、邮箱或 SMTP 主机…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className="h-8 rounded-[8px] pl-8 pr-7 text-xs"
              />
              {query && (
                <button
                  type="button"
                  onClick={() => setQuery('')}
                  aria-label="清空搜索"
                  className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 transition-colors hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            <Button
              size="sm"
              variant="cobalt"
              className="h-8 shrink-0"
              onClick={() => openSenderSheet()}
            >
              <Plus className="h-3.5 w-3.5" />
              新增发件人
            </Button>
          </div>

          <Card className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {senders.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <Mail className="mx-auto h-6 w-6 text-zinc-300 dark:text-zinc-600" />
                <p className="mt-2.5 text-xs font-medium text-foreground">
                  尚未配置发件人
                </p>
                <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                  点击「新增发件人」配置 SMTP 服务器和授权码
                </p>
              </div>
            ) : filteredSenders.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Search className="mx-auto h-5 w-5 text-zinc-300 dark:text-zinc-600" />
                <p className="mt-2 text-xs font-medium text-foreground">
                  没有匹配的发件账号
                </p>
                <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                  试试更换关键词，或清空搜索查看全部发件账号
                </p>
              </div>
            ) : (
              filteredSenders.map((sender) => {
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
                        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#F4F4F5] text-xs font-semibold text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300"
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
                              className="inline-flex items-center gap-1 rounded-[5px] px-1.5 py-0.5 text-[11px] font-medium leading-none text-zinc-400 transition-colors hover:bg-[#F4F4F5] hover:text-foreground dark:text-zinc-500 dark:hover:bg-white/[0.06] dark:hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60"
                            >
                              <Star className="h-3 w-3" />
                              设为默认
                            </button>
                          )}
                          {!sender.hasSmtpPassword && (
                            <Badge variant="warning">待填授权码</Badge>
                          )}
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-zinc-500 dark:text-zinc-400">
                          <span className="truncate select-text">
                            {maskEmail(sender.email, privacyMode)}
                          </span>
                          <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                            · {smtpEndpoint || '未配置 SMTP 服务器'}
                            {sender.smtpAllowInvalidTls ? ' · 忽略自签名 TLS' : ''}
                          </span>
                        </div>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        variant="ghost"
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
                        className="text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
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

        </div>
      </ScrollArea>
      {/* Single-layer Sheet: Add / Edit Sender */}
      <Sheet
        open={senderSheetOpen}
        onOpenChange={(open) => {
          setSmtpGuideOpen(false)
          setSmtpGuideFocusSignal(0)
          setSenderSheetOpen(open)
          if (!open) {
            setFieldErrors({})
            invalidateSmtpTest()
          }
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
            noValidate
            onSubmit={(e) => void handleSenderSubmit(e)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <ScrollArea className="min-h-0 flex-1">
              <div className="space-y-3.5 px-5 py-4">
                <div className="space-y-1.5">
                  <Label htmlFor="sender-email">发件邮箱 *</Label>
                  <Input
                    ref={emailInputRef}
                    id="sender-email"
                    type="email"
                    aria-required="true"
                    aria-invalid={Boolean(fieldErrors.email)}
                    aria-describedby={fieldErrors.email ? 'sender-email-error' : undefined}
                    value={senderForm.email}
                    onChange={(e) => handleSenderEmailChange(e.target.value)}
                    placeholder="name@qq.com"
                    className={cn('text-xs', fieldErrors.email && INPUT_ERROR_CLASS)}
                  />
                  {fieldErrors.email && (
                    <p
                      id="sender-email-error"
                      role="alert"
                      className="flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                    >
                      <AlertTriangle className="h-3.5 w-3.5 shrink-0 text-danger" aria-hidden="true" />
                      <span>{fieldErrors.email}</span>
                    </p>
                  )}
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
                    className="text-xs"
                  />
                </div>

                <Separator className="bg-black/[0.06] dark:bg-white/[0.07]" />

                <div className="space-y-3">
                  {showSmtpPresetBanner && matchedSmtpPreset && (
                    <Alert variant="default" className="py-2">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs text-muted-foreground">
                          已识别 {matchedSmtpPreset.label} 域名模板
                        </span>
                        <button
                          type="button"
                          onClick={applySenderDomainTemplate}
                          className="shrink-0 text-xs font-medium text-cobalt underline-offset-4 hover:underline"
                        >
                          一键填入
                        </button>
                      </div>
                    </Alert>
                  )}

                  {/* SMTP Host + Port */}
                  <div className="space-y-1.5">
                    <div className="grid grid-cols-[1fr_84px] gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="smtp-host">SMTP 主机 *</Label>
                        <Input
                          ref={smtpHostInputRef}
                          id="smtp-host"
                          aria-required="true"
                          aria-invalid={Boolean(fieldErrors.smtpHost)}
                          aria-describedby={
                            fieldErrors.smtpHost ? 'sender-smtp-host-error' : undefined
                          }
                          value={senderForm.smtpHost}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              smtpHost: e.target.value,
                            }))
                            clearFieldErrors('smtpHost')
                            invalidateSmtpTest()
                          }}
                          placeholder="smtp.qq.com"
                          className={cn('text-xs', fieldErrors.smtpHost && INPUT_ERROR_CLASS)}
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label htmlFor="smtp-port">端口 *</Label>
                        <Input
                          ref={smtpPortInputRef}
                          id="smtp-port"
                          inputMode="numeric"
                          aria-required="true"
                          aria-invalid={Boolean(fieldErrors.smtpPort)}
                          aria-describedby={
                            fieldErrors.smtpPort ? 'sender-smtp-port-error' : undefined
                          }
                          value={senderForm.smtpPort}
                          onChange={(e) => {
                            setSenderForm((prev) => ({
                              ...prev,
                              smtpPort: e.target.value,
                            }))
                            clearFieldErrors('smtpPort')
                            invalidateSmtpTest()
                          }}
                          placeholder="465"
                          className={cn(
                            'tabular-nums text-xs',
                            fieldErrors.smtpPort && INPUT_ERROR_CLASS
                          )}
                        />
                      </div>
                    </div>
                    {fieldErrors.smtpHost && (
                      <p
                        id="sender-smtp-host-error"
                        role="alert"
                        className="flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                      >
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-danger"
                          aria-hidden="true"
                        />
                        <span>{fieldErrors.smtpHost}</span>
                      </p>
                    )}
                    {fieldErrors.smtpPort && (
                      <p
                        id="sender-smtp-port-error"
                        role="alert"
                        className="flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                      >
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-danger"
                          aria-hidden="true"
                        />
                        <span>{fieldErrors.smtpPort}</span>
                      </p>
                    )}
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
                        ref={smtpUsernameInputRef}
                        id="smtp-username"
                        aria-required="true"
                        aria-invalid={Boolean(fieldErrors.smtpUsername)}
                        aria-describedby={
                          fieldErrors.smtpUsername ? 'sender-smtp-username-error' : undefined
                        }
                        value={senderForm.smtpUsername}
                        onChange={(e) => {
                          setSenderForm((prev) => ({
                            ...prev,
                            smtpUsername: e.target.value,
                          }))
                          clearFieldErrors('smtpUsername')
                          invalidateSmtpTest()
                        }}
                        placeholder="通常为发件邮箱"
                        className={cn(
                          'text-xs',
                          fieldErrors.smtpUsername && INPUT_ERROR_CLASS
                        )}
                      />
                      {fieldErrors.smtpUsername && (
                        <p
                          id="sender-smtp-username-error"
                          role="alert"
                          className="flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                        >
                          <AlertTriangle
                            className="h-3.5 w-3.5 shrink-0 text-danger"
                            aria-hidden="true"
                          />
                          <span>{fieldErrors.smtpUsername}</span>
                        </p>
                      )}
                    </div>
                  </div>

                  {/* SMTP Password / Auth Code */}
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex min-w-0 flex-wrap items-center gap-2">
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
                      <MailCredentialGuidePopover
                        protocol="smtp"
                        email={senderForm.email}
                        open={smtpGuideOpen}
                        onOpenChange={setSmtpGuideOpen}
                        focusSignal={smtpGuideFocusSignal}
                      />
                    </div>
                    <div className="relative">
                      <Input
                        ref={smtpPasswordInputRef}
                        id="smtp-password"
                        type={showSmtpPassword ? 'text' : 'password'}
                        autoComplete="new-password"
                        aria-required={
                          !senderForm.hasSmtpPassword || needsPasswordAfterEndpointChange
                            ? 'true'
                            : undefined
                        }
                        aria-invalid={Boolean(fieldErrors.smtpPassword)}
                        aria-describedby={
                          fieldErrors.smtpPassword ? 'sender-smtp-password-error' : undefined
                        }
                        value={senderForm.newPassword}
                        onChange={(e) => {
                          setSenderForm((prev) => ({
                            ...prev,
                            newPassword: e.target.value,
                          }))
                          clearFieldErrors('smtpPassword')
                          invalidateSmtpTest()
                        }}
                        placeholder={
                          senderForm.hasSmtpPassword
                            ? '已保存系统凭据，留空则保持不变'
                            : '输入邮箱授权码或应用专用密码'
                        }
                        className={cn(
                          'pr-8 text-xs',
                          fieldErrors.smtpPassword && INPUT_ERROR_CLASS
                        )}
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
                    {fieldErrors.smtpPassword && (
                      <p
                        id="sender-smtp-password-error"
                        role="alert"
                        className="flex items-center gap-1.5 text-[11px] font-medium text-danger-foreground"
                      >
                        <AlertTriangle
                          className="h-3.5 w-3.5 shrink-0 text-danger"
                          aria-hidden="true"
                        />
                        <span>{fieldErrors.smtpPassword}</span>
                      </p>
                    )}
                    <p className="text-[11px] text-muted-foreground">
                      多数主流邮箱需填写授权码或应用专用密码，而非网页登录密码。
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
                      <div className="mt-2 flex items-center justify-between gap-3 rounded-[8px] bg-zinc-50/90 px-3 py-2.5 dark:bg-white/[0.03]">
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
                  </div>

                  {senderSmtpTestResult && !senderSmtpTestResult.ok && (
                    <Alert variant="destructive">
                      <XCircle />
                      <AlertTitle className="flex flex-wrap items-center gap-1.5 text-xs">
                        <span>
                          认证连接失败
                        </span>
                        <span className="tabular-mono text-[11px] font-normal opacity-85">
                          {senderSmtpTestResult.durationMs} ms
                        </span>
                        {senderSmtpTestResult.authMechanism && (
                          <Badge
                            variant="outline"
                            className="tabular-mono"
                          >
                            {senderSmtpTestResult.authMechanism}
                          </Badge>
                        )}
                      </AlertTitle>
                      <AlertDescription className="break-words">
                        {maskTextEmails(senderSmtpTestResult.message, privacyMode)}
                        {isLikelyAuthFailureMessage(senderSmtpTestResult.message) && (
                          <div className="mt-2 flex flex-wrap items-center gap-2 border-t border-current/15 pt-2 text-xs">
                            <span>
                              疑似账号或授权码认证失败，请确认填写的是{senderGuideMatch.matched
                                ? senderGuideMatch.guide.label + senderGuideMatch.guide.credentialTerm
                                : '邮箱授权码/应用专用密码'}而非登录密码。
                            </span>
                            <Button type="button" variant="outline" size="sm" onClick={openSmtpCredentialGuide}>
                              <HelpCircle className="size-3.5" />
                              查看{senderGuideMatch.matched ? senderGuideMatch.guide.label : '授权码'}获取步骤
                            </Button>
                          </div>
                        )}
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
            </ScrollArea>

            <SheetFooter>
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={savingSender}
                onClick={() => {
                  setFieldErrors({})
                  invalidateSmtpTest()
                  setSmtpGuideOpen(false)
                  setSmtpGuideFocusSignal(0)
                  setSenderSheetOpen(false)
                }}
              >
                取消
              </Button>
              <Button type="submit" variant="cobalt" size="sm" disabled={savingSender}>
                {savingSender && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                保存发件人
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
                  <span className="font-medium text-foreground">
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

    </div>
  )
}
