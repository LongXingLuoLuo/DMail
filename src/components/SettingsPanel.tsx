import * as React from 'react'
import {
  CheckCircle2,
  ChevronRight,
  Edit3,
  KeyRound,
  Keyboard,
  Loader2,
  Mail,
  Monitor,
  Moon,
  Plus,
  ServerCog,
  ShieldCheck,
  Sparkles,
  Star,
  Sun,
  Trash2,
  UserCheck,
  Wifi,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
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
  formatDirectOverride,
  formatImapSecurityLabel,
  getImapPresetForEmail,
  isValidEmail,
  normalizeEmail,
} from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  ImapSecurity,
  ImapTestInput,
  ImapTestResult,
  RecipientInput,
  RecipientRecord,
  RecipientSheetIntent,
  SenderInput,
  SenderRecord,
  SettingsTab,
  ThemeMode,
} from '@/types/dmail'

interface SettingsPanelProps {
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  settings: AppSettings
  onSaveSender: (input: SenderInput) => Promise<boolean>
  onSetDefaultSender: (id: string) => Promise<void>
  onDeleteSender: (id: string) => Promise<void>
  onSaveRecipient: (input: RecipientInput, returnToTaskId?: string) => Promise<boolean>
  onDeleteRecipient: (id: string) => Promise<void>
  onTestImap: (input: ImapTestInput) => Promise<ImapTestResult | null>
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  recipientSheetIntent: RecipientSheetIntent | null
  onConsumeRecipientSheetIntent: () => void
  scheduledCount: number
}

interface SenderFormState {
  id?: string
  email: string
  displayName: string
  isDefault: boolean
}

interface RecipientFormState {
  id?: string
  email: string
  label: string
  directHost: string
  directPort: string
  allowInvalidTls: boolean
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
  onSaveSender,
  onSetDefaultSender,
  onDeleteSender,
  onSaveRecipient,
  onDeleteRecipient,
  onTestImap,
  onUpdateSettings,
  recipientSheetIntent,
  onConsumeRecipientSheetIntent,
  scheduledCount,
}: SettingsPanelProps) {
  // Sender Sheet & Delete state
  const [senderSheetOpen, setSenderSheetOpen] = React.useState(false)
  const [savingSender, setSavingSender] = React.useState(false)
  const [senderForm, setSenderForm] = React.useState<SenderFormState>({
    email: '',
    displayName: '',
    isDefault: false,
  })
  const [deleteSenderTarget, setDeleteSenderTarget] =
    React.useState<SenderRecord | null>(null)

  // Recipient Sheet & Delete state
  const [recipientSheetOpen, setRecipientSheetOpen] = React.useState(false)
  const [savingRecipient, setSavingRecipient] = React.useState(false)
  const [advancedDirectOpen, setAdvancedDirectOpen] = React.useState(false)
  const [recipientForm, setRecipientForm] = React.useState<RecipientFormState>({
    email: '',
    label: '',
    directHost: '',
    directPort: '',
    allowInvalidTls: false,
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
  const [imapTesting, setImapTesting] = React.useState(false)
  const [imapTestResult, setImapTestResult] = React.useState<ImapTestResult | null>(
    null
  )

  // List-level quick IMAP test state
  const [quickTestingId, setQuickTestingId] = React.useState<string | null>(null)

  // Missed grace threshold input state (1-300 seconds)
  const [graceSecondsInput, setGraceSecondsInput] = React.useState(
    String(settings.missedGraceSeconds)
  )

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
      directHost: existing?.directHost ?? '',
      directPort: existing?.directPort ? String(existing.directPort) : '',
      allowInvalidTls: existing?.allowInvalidTls ?? false,
      imapEnabled: shouldEnable,
      imapHost: existing?.imapHost || preset?.host || '',
      imapPort: String(existing?.imapPort ?? preset?.port ?? 993),
      imapSecurity: existing?.imapSecurity ?? preset?.security ?? 'ssl',
      imapUsername: existing?.imapUsername || targetEmail,
      hasImapPassword: existing?.hasImapPassword ?? false,
      newPassword: '',
      returnToTaskId: recipientSheetIntent.returnToTaskId,
    })
    setAdvancedDirectOpen(false)
    setImapTestResult(null)
    setImapTesting(false)
    setRecipientSheetOpen(true)
    onConsumeRecipientSheetIntent()
  }, [recipientSheetIntent, recipients, onConsumeRecipientSheetIntent])

  const openSenderSheet = (existing?: SenderRecord) => {
    if (existing) {
      setSenderForm({
        id: existing.id,
        email: existing.email,
        displayName: existing.displayName ?? '',
        isDefault: existing.isDefault,
      })
    } else {
      setSenderForm({
        email: '',
        displayName: '',
        isDefault: senders.length === 0,
      })
    }
    setSenderSheetOpen(true)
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
    setSavingSender(true)
    try {
      const ok = await onSaveSender({
        id: senderForm.id,
        email: senderForm.email.trim(),
        displayName: senderForm.displayName.trim() || undefined,
        isDefault: senderForm.isDefault,
      })
      if (ok) {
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
        directHost: existing.directHost ?? '',
        directPort: existing.directPort ? String(existing.directPort) : '',
        allowInvalidTls: existing.allowInvalidTls,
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
        directHost: '',
        directPort: '',
        allowInvalidTls: false,
        imapEnabled: false,
        imapHost: '',
        imapPort: '993',
        imapSecurity: 'ssl',
        imapUsername: '',
        hasImapPassword: false,
        newPassword: '',
      })
    }
    setAdvancedDirectOpen(false)
    setImapTestResult(null)
    setImapTesting(false)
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
    setImapTestResult(null)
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
      if (res) {
        setImapTestResult(res)
      }
    } finally {
      setImapTesting(false)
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

    const parsedDirectPort = parseOptionalPort(
      recipientForm.directPort,
      '自定义目标端口'
    )
    if (parsedDirectPort === null) return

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
          directHost: recipientForm.directHost.trim() || undefined,
          directPort: parsedDirectPort,
          allowInvalidTls: recipientForm.allowInvalidTls,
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

  const matchedPreset = getImapPresetForEmail(recipientForm.email)
  const hasDirectOverrideConfigured = Boolean(
    recipientForm.directHost.trim() ||
      recipientForm.directPort.trim() ||
      recipientForm.allowInvalidTls
  )

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Header */}
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-6">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="shrink-0 text-[14px] font-semibold tracking-tight text-foreground">
            发件人与设置
          </h1>
          <span className="truncate text-xs text-muted-foreground">
            发件人身份、常用收件人与 IMAP 追踪配置、主题与运行保护
          </span>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl px-6 py-6">
          <Tabs
            value={activeTab}
            onValueChange={(v) => onTabChange(v as SettingsTab)}
          >
            <TabsList>
              <TabsTrigger value="senders">
                发件人
                <span className="tabular-mono text-[10px] text-muted-foreground">
                  {senders.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="recipients">
                收件人
                <span className="tabular-mono text-[10px] text-muted-foreground">
                  {recipients.length}
                </span>
              </TabsTrigger>
              <TabsTrigger value="appearance">运行与外观</TabsTrigger>
            </TabsList>

            {/* Tab 1: Senders */}
            <TabsContent value="senders" className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">发件人配置</h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    所有发件人均经内置直投引擎直接投递，无需配置上游服务器、端口或登录密码
                  </p>
                </div>
                <Button size="sm" onClick={() => openSenderSheet()}>
                  <Plus className="h-3.5 w-3.5" />
                  新增发件人
                </Button>
              </div>

              <div className="rounded-md border border-border bg-surface divide-y divide-border">
                {senders.length === 0 ? (
                  <div className="px-6 py-12 text-center">
                    <Mail className="mx-auto h-6 w-6 text-muted-foreground/50" />
                    <p className="mt-2.5 text-xs font-medium text-foreground">
                      尚未配置发件人
                    </p>
                    <p className="mt-1 text-[11px] text-muted-foreground">
                      点击右上角新增，或直接在「新建邮件」撰写器中内联快捷添加
                    </p>
                  </div>
                ) : (
                  senders.map((sender) => (
                    <div
                      key={sender.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-md border border-border bg-muted/60 text-xs font-semibold text-foreground">
                          {(sender.displayName || sender.email).slice(0, 1).toUpperCase()}
                        </div>
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            <span className="truncate text-[13px] font-medium text-foreground">
                              {sender.displayName || sender.email}
                            </span>
                            {sender.isDefault && (
                              <Badge variant="cobalt">默认发件人</Badge>
                            )}
                          </div>
                          <div className="mt-0.5 truncate select-text tabular-mono text-xs text-muted-foreground">
                            {sender.email}
                          </div>
                        </div>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        {!sender.isDefault && (
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={() => void onSetDefaultSender(sender.id)}
                          >
                            <Star className="h-3.5 w-3.5" />
                            设为默认
                          </Button>
                        )}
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
                          className="text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
                          onClick={() => setDeleteSenderTarget(sender)}
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                          删除
                        </Button>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </TabsContent>

            {/* Tab 2: Recipients */}
            <TabsContent value="recipients" className="mt-6 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold text-foreground">
                    常用收件人与 IMAP 实到追踪
                  </h2>
                  <p className="mt-0.5 text-xs text-muted-foreground">
                    支持保存仅用于发信的常用收件人；按需开启 IMAP 读取收件箱秒级 INTERNALDATE，密码由 Windows 系统凭据加密保存
                  </p>
                </div>
                <Button size="sm" onClick={() => openRecipientSheet()}>
                  <Plus className="h-3.5 w-3.5" />
                  新增收件人
                </Button>
              </div>

              <div className="rounded-md border border-border bg-surface divide-y divide-border">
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
                    const directOverrideText = formatDirectOverride(
                      rec.directHost,
                      rec.directPort
                    )
                    return (
                      <div
                        key={rec.id}
                        className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                      >
                        <div className="flex items-center gap-3 min-w-0">
                          <div
                            className={cn(
                              'flex h-8 w-8 shrink-0 items-center justify-center rounded-md border text-xs font-semibold',
                              rec.imapEnabled
                                ? 'border-blue-500/30 bg-blue-500/10 text-cobalt'
                                : 'border-border bg-muted/60 text-muted-foreground'
                            )}
                          >
                            {(rec.label || rec.email).slice(0, 1).toUpperCase()}
                          </div>
                          <div className="min-w-0">
                            <div className="flex flex-wrap items-center gap-1.5">
                              <span className="truncate text-[13px] font-medium text-foreground">
                                {rec.label || rec.email}
                              </span>
                              {rec.imapEnabled ? (
                                <Badge variant="cobalt" className="gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full bg-cobalt" />
                                  IMAP 已启用
                                </Badge>
                              ) : (
                                <Badge variant="secondary" className="gap-1">
                                  <span className="h-1.5 w-1.5 rounded-full border border-muted-foreground" />
                                  仅发信（未启用 IMAP）
                                </Badge>
                              )}
                              {directOverrideText && (
                                <Badge
                                  variant="outline"
                                  className="tabular-mono text-[10px] font-normal text-muted-foreground"
                                >
                                  直投 {directOverrideText}
                                </Badge>
                              )}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                              <span className="select-text tabular-mono">{rec.email}</span>
                              {rec.imapEnabled && rec.imapHost && (
                                <span className="tabular-mono text-[11px] text-muted-foreground/80">
                                  · {rec.imapHost}:{rec.imapPort ?? 993} (
                                  {formatImapSecurityLabel(rec.imapSecurity)})
                                </span>
                              )}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          {rec.imapEnabled && (
                            <Button
                              variant="outline"
                              size="xs"
                              disabled={quickTestingId === rec.id}
                              onClick={() => void runQuickListImapTest(rec)}
                            >
                              {quickTestingId === rec.id ? (
                                <Loader2 className="h-3 w-3 animate-spin" />
                              ) : (
                                <Wifi className="h-3 w-3" />
                              )}
                              测连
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
                            className="text-red-600 hover:bg-red-500/10 hover:text-red-700 dark:text-red-400"
                            onClick={() => setDeleteRecipientTarget(rec)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除
                          </Button>
                        </div>
                      </div>
                    )
                  })
                )}
              </div>
            </TabsContent>

            {/* Tab 3: Runtime & Appearance */}
            <TabsContent value="appearance" className="mt-6 space-y-6">
              {/* Theme Switcher */}
              <section className="rounded-md border border-border bg-surface p-5">
                <div className="flex flex-wrap items-center justify-between gap-4">
                  <div>
                    <h2 className="text-sm font-semibold text-foreground">外观主题</h2>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Zinc 中性灰阶三态主题，实时生效并持久化到本机
                    </p>
                  </div>

                  <div className="inline-flex rounded-md border border-border bg-muted/50 p-0.5">
                    {(
                      [
                        { value: 'system', label: '跟随系统', icon: Monitor },
                        { value: 'light', label: '浅色', icon: Sun },
                        { value: 'dark', label: '深色', icon: Moon },
                      ] as Array<{
                        value: ThemeMode
                        label: string
                        icon: React.ComponentType<{ className?: string }>
                      }>
                    ).map((opt) => {
                      const Icon = opt.icon
                      const active = settings.theme === opt.value
                      return (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() => void onUpdateSettings({ theme: opt.value })}
                          className={cn(
                            'inline-flex items-center gap-1.5 rounded-[5px] px-3 py-1.5 text-xs font-medium transition-all',
                            active
                              ? 'bg-surface text-foreground shadow-[0_1px_2px_rgba(0,0,0,0.06)]'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          <Icon className="h-3.5 w-3.5" />
                          {opt.label}
                        </button>
                      )
                    })}
                  </div>
                </div>
              </section>

              {/* Windows Runtime Protection */}
              <section className="rounded-md border border-border bg-surface divide-y divide-border">
                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <div className="text-[13px] font-medium text-foreground">
                      托盘常驻防误关
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      待发队列存在任务时，点击关闭按钮将最小化到 Windows 系统托盘继续守护计时
                    </p>
                  </div>
                  <Switch
                    checked={settings.closeToTray}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ closeToTray: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div>
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>防休眠保护（Wake Lock）</span>
                      <Badge variant={settings.wakeLockEnabled ? 'cobalt' : 'secondary'}>
                        待发 {scheduledCount} 条
                      </Badge>
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      队列存在待发任务时阻止系统进入自动休眠，与「连接诊断」及左轨状态点实时同步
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
                  <div>
                    <div className="text-[13px] font-medium text-foreground">
                      Windows 原生桌面通知
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      预约发送完成、投递失败或错过触发窗口时推送桌面通知提醒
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
                      触发迟到宽限阈值（秒）
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      超过预约时刻达到该阈值仍未能触发时，判定为「已错过」且不自动补发（范围 1–300 秒，默认 5 秒）
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Input
                      id="missed-grace-seconds"
                      type="number"
                      min={1}
                      max={300}
                      step={1}
                      value={graceSecondsInput}
                      onChange={(e) => setGraceSecondsInput(e.target.value)}
                      onBlur={() => void commitGraceSeconds()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void commitGraceSeconds()
                        }
                      }}
                      className="h-8 w-24 tabular-mono text-xs text-right"
                    />
                    <span className="text-xs text-muted-foreground">秒</span>
                  </div>
                </div>
              </section>

              {/* Shortcuts Cheat Sheet */}
              <section className="rounded-md border border-border bg-surface p-5">
                <div className="flex items-center gap-2 text-xs font-semibold text-foreground">
                  <Keyboard className="h-4 w-4 text-muted-foreground" />
                  键盘快捷键
                </div>
                <div className="mt-3 grid grid-cols-1 gap-2 sm:grid-cols-2 text-xs">
                  {[
                    ['Ctrl + N', '打开居中专注撰写器（新建邮件）'],
                    ['Ctrl + 1 ~ 4', '切换待发队列 / 全部记录 / 连接诊断 / 设置'],
                    ['↑ / ↓', '在任务列表中上下切换选中记录'],
                    ['E', '编辑当前选中的待发送预约'],
                    ['Ctrl + Enter', '在撰写器中提交当前发送模式'],
                    ['Esc', '逐层关闭浮层（有未保存改动先确认）'],
                  ].map(([keys, desc]) => (
                    <div
                      key={keys}
                      className="flex items-center justify-between gap-3 rounded border border-border/70 bg-muted/25 px-3 py-2"
                    >
                      <span className="text-muted-foreground">{desc}</span>
                      <kbd className="shrink-0 rounded border border-border bg-surface px-1.5 py-0.5 tabular-mono text-[11px] font-medium text-foreground">
                        {keys}
                      </kbd>
                    </div>
                  ))}
                </div>
              </section>
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>

      {/* Single-layer Sheet: Add / Edit Sender */}
      <Sheet open={senderSheetOpen} onOpenChange={setSenderSheetOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>{senderForm.id ? '编辑发件人' : '新增发件人'}</SheetTitle>
            <SheetDescription>
              所有发件人均由内置直投引擎直接投递，无需外部发信密码
            </SheetDescription>
          </SheetHeader>

          <form
            onSubmit={(e) => void handleSenderSubmit(e)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="space-y-4 overflow-y-auto px-5 py-5">
              <div className="space-y-1.5">
                <Label htmlFor="sender-email">发件邮箱 *</Label>
                <Input
                  id="sender-email"
                  type="email"
                  required
                  value={senderForm.email}
                  onChange={(e) =>
                    setSenderForm((prev) => ({ ...prev, email: e.target.value }))
                  }
                  placeholder="例如 ops@studio-lin.dev"
                  className="tabular-mono"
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
                />
              </div>

              <div className="flex items-center justify-between rounded-md border border-border bg-muted/25 px-3.5 py-3">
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
                onClick={() => setSenderSheetOpen(false)}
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

      {/* Single-layer Sheet: Add / Edit Recipient + Direct Override + Full IMAP Config */}
      <Sheet open={recipientSheetOpen} onOpenChange={setRecipientSheetOpen}>
        <SheetContent>
          <SheetHeader>
            <SheetTitle>
              {recipientForm.id ? '编辑常用收件人' : '新增常用收件人'}
            </SheetTitle>
            <SheetDescription>
              可仅保存收件邮箱，按需配置自建接收端直投覆盖或启用 IMAP 实到时间追踪
            </SheetDescription>
          </SheetHeader>

          <form
            onSubmit={(e) => void handleRecipientSubmit(e)}
            className="flex min-h-0 flex-1 flex-col"
          >
            <div className="space-y-4 overflow-y-auto px-5 py-5">
              <div className="space-y-1.5">
                <Label htmlFor="rec-email">收件邮箱 *</Label>
                <Input
                  id="rec-email"
                  type="email"
                  required
                  value={recipientForm.email}
                  onChange={(e) => handleRecipientEmailChange(e.target.value)}
                  placeholder="例如 chen.ming@qq.com"
                  className="tabular-mono"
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
                />
              </div>

              {/* Advanced Collapsible: Custom Direct Target Override (collapsed by default) */}
              <Collapsible
                open={advancedDirectOpen}
                onOpenChange={setAdvancedDirectOpen}
              >
                <div className="overflow-hidden rounded-md border border-border bg-muted/20">
                  <CollapsibleTrigger asChild>
                    <button
                      type="button"
                      className="flex w-full items-center justify-between gap-2 px-3.5 py-2.5 text-left text-xs font-medium text-foreground transition-colors hover:bg-muted/45"
                    >
                      <span className="flex min-w-0 items-center gap-1.5">
                        <ServerCog className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                        <span className="truncate">
                          高级：自建 / 测试接收端直投覆盖（可选）
                        </span>
                        {hasDirectOverrideConfigured && (
                          <Badge
                            variant="outline"
                            className="shrink-0 px-1.5 py-0 text-[10px]"
                          >
                            已配置
                          </Badge>
                        )}
                      </span>
                      <ChevronRight
                        className={cn(
                          'h-4 w-4 shrink-0 text-muted-foreground transition-transform duration-150',
                          advancedDirectOpen && 'rotate-90'
                        )}
                      />
                    </button>
                  </CollapsibleTrigger>

                  <CollapsibleContent>
                    <div className="space-y-3 border-t border-border px-3.5 py-3.5">
                      <div className="grid grid-cols-[1fr_96px] gap-2.5">
                        <div className="space-y-1.5">
                          <Label htmlFor="direct-host">自定义目标主机</Label>
                          <Input
                            id="direct-host"
                            value={recipientForm.directHost}
                            onChange={(e) =>
                              setRecipientForm((prev) => ({
                                ...prev,
                                directHost: e.target.value,
                              }))
                            }
                            placeholder="留空按 MX 解析"
                            className="tabular-mono text-xs"
                          />
                        </div>
                        <div className="space-y-1.5">
                          <Label htmlFor="direct-port">自定义端口</Label>
                          <Input
                            id="direct-port"
                            inputMode="numeric"
                            value={recipientForm.directPort}
                            onChange={(e) =>
                              setRecipientForm((prev) => ({
                                ...prev,
                                directPort: e.target.value,
                              }))
                            }
                            placeholder="默认 25"
                            className="tabular-mono text-xs"
                          />
                        </div>
                      </div>

                      <div className="flex items-center justify-between gap-3 rounded-md border border-border/80 bg-surface/70 px-3 py-2.5">
                        <div className="min-w-0">
                          <div className="text-xs font-medium text-foreground">
                            忽略测试端自签名 TLS 证书
                          </div>
                          <div className="mt-0.5 text-[10px] text-muted-foreground">
                            仅用于内网或自建测试接收端 STARTTLS 证书校验豁免
                          </div>
                        </div>
                        <Switch
                          checked={recipientForm.allowInvalidTls}
                          onCheckedChange={(checked) =>
                            setRecipientForm((prev) => ({
                              ...prev,
                              allowInvalidTls: checked,
                            }))
                          }
                        />
                      </div>
                    </div>
                  </CollapsibleContent>
                </div>
              </Collapsible>

              {/* IMAP Tracking Toggle */}
              <div className="flex items-center justify-between rounded-md border border-border bg-muted/25 px-3.5 py-3">
                <div className="pr-3">
                  <div className="text-xs font-medium text-foreground">
                    启用 IMAP 实到时间追踪
                  </div>
                  <div className="mt-0.5 text-[11px] text-muted-foreground">
                    开启后将在发信完成时自动读取目标邮箱服务器收件时间（秒级）
                  </div>
                </div>
                <Switch
                  checked={recipientForm.imapEnabled}
                  onCheckedChange={handleToggleImapInSheet}
                />
              </div>

              <Collapsible open={recipientForm.imapEnabled}>
                <CollapsibleContent>
                  <div className="space-y-3.5 rounded-md border border-border bg-muted/20 p-4">
                    {matchedPreset && (
                      <div className="flex items-center justify-between gap-2 rounded border border-blue-500/25 bg-blue-500/[0.06] px-3 py-2 text-[11px]">
                        <span className="inline-flex items-center gap-1.5 text-blue-700 dark:text-blue-300">
                          <Sparkles className="h-3.5 w-3.5 shrink-0" />
                          已识别 {matchedPreset.provider} 域名模板
                        </span>
                        <button
                          type="button"
                          onClick={applyDomainTemplate}
                          className="shrink-0 font-medium text-cobalt hover:underline"
                        >
                          一键填入
                        </button>
                      </div>
                    )}

                    <div className="grid grid-cols-[1fr_90px] gap-2.5">
                      <div className="space-y-1.5">
                        <Label htmlFor="imap-host">IMAP 服务器 *</Label>
                        <Input
                          id="imap-host"
                          value={recipientForm.imapHost}
                          onChange={(e) =>
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapHost: e.target.value,
                            }))
                          }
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
                          onChange={(e) =>
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapPort: e.target.value,
                            }))
                          }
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
                          onChange={(e) =>
                            setRecipientForm((prev) => ({
                              ...prev,
                              imapUsername: e.target.value,
                            }))
                          }
                          placeholder="通常为收件邮箱"
                          className="tabular-mono text-xs"
                        />
                      </div>
                    </div>

                    <div className="space-y-1.5">
                      <div className="flex items-center justify-between">
                        <Label htmlFor="imap-password">
                          独立密码 / 授权码 {recipientForm.hasImapPassword ? '' : '*'}
                        </Label>
                        {recipientForm.hasImapPassword && (
                          <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-400">
                            <KeyRound className="h-3 w-3" />
                            已存入 Windows 凭据
                          </span>
                        )}
                      </div>
                      <Input
                        id="imap-password"
                        type="password"
                        autoComplete="new-password"
                        value={recipientForm.newPassword}
                        onChange={(e) =>
                          setRecipientForm((prev) => ({
                            ...prev,
                            newPassword: e.target.value,
                          }))
                        }
                        placeholder={
                          recipientForm.hasImapPassword
                            ? '已安全保存，留空则保持原密码不变'
                            : '输入 IMAP 授权码或应用专用密码'
                        }
                        className="text-xs"
                      />
                      <p className="text-[10px] text-muted-foreground">
                        编辑已有收件人时不回显明文密码，仅在输入新密码时覆盖更新系统凭据。
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-2 pt-1">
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
                      <div
                        className={cn(
                          'flex items-start gap-2 rounded border px-3 py-2 text-[11px]',
                          imapTestResult.ok
                            ? 'border-emerald-500/30 bg-emerald-500/[0.06] text-emerald-800 dark:text-emerald-300'
                            : 'border-red-500/30 bg-red-500/[0.06] text-red-800 dark:text-red-300'
                        )}
                      >
                        {imapTestResult.ok ? (
                          <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        ) : (
                          <XCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" />
                        )}
                        <div className="min-w-0 space-y-0.5">
                          <div className="break-words">
                            {imapTestResult.message}（{imapTestResult.durationMs} ms）
                          </div>
                          {imapTestResult.mailboxes.length > 0 && (
                            <div className="truncate tabular-mono text-[10px] opacity-80">
                              可见目录：{imapTestResult.mailboxes.slice(0, 6).join(', ')}
                            </div>
                          )}
                        </div>
                      </div>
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
                onClick={() => setRecipientSheetOpen(false)}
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
        onOpenChange={(open) => !open && setDeleteSenderTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该发件人？</AlertDialogTitle>
            <AlertDialogDescription>
              将移除发件人{' '}
              <span className="tabular-mono font-medium text-foreground">
                {deleteSenderTarget?.email}
              </span>
              。已创建的历史与待发送预约中保存的发件信息不受影响。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteSenderTarget) {
                  void onDeleteSender(deleteSenderTarget.id)
                  setDeleteSenderTarget(null)
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Delete Recipient AlertDialog */}
      <AlertDialog
        open={Boolean(deleteRecipientTarget)}
        onOpenChange={(open) => !open && setDeleteRecipientTarget(null)}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除该常用收件人？</AlertDialogTitle>
            <AlertDialogDescription>
              将从常用列表移除{' '}
              <span className="tabular-mono font-medium text-foreground">
                {deleteRecipientTarget?.email}
              </span>
              {deleteRecipientTarget?.imapEnabled
                ? ' 及其关联的 IMAP 凭据配置'
                : ''}
              ，不影响已有预约和投递历史记录。
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>取消</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                if (deleteRecipientTarget) {
                  void onDeleteRecipient(deleteRecipientTarget.id)
                  setDeleteRecipientTarget(null)
                }
              }}
              className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
            >
              确认删除
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
