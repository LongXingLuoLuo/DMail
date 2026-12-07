import { Alert, AlertDescription } from '@/components/ui/alert'
import { Button } from '@/components/ui/button'
import {
  Collapsible,
  CollapsibleContent
} from '@/components/ui/collapsible'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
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
  getImapPresetForEmail,
  isValidEmail,
  normalizeEmail
} from '@/lib/dmail-utils'
import {
  maskTextEmails,
  PRIVACY_INPUT_MASK_CLASS,
  usePrivacy
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  ImapSecurity,
  ImapTestInput,
  ImapTestResult,
  RecipientInput,
  RecipientRecord
} from '@/types/dmail'
import {
  CheckCircle2,
  Eye,
  EyeOff,
  KeyRound,
  Loader2,
  ShieldCheck,
  Sparkles,
  XCircle
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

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
}

interface RecipientEditorSheetProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  recipients: RecipientRecord[]
  recipient?: RecipientRecord | null
  prefillEmail?: string
  prefillLabel?: string
  forceEnableImap?: boolean
  onSaveRecipient: (input: RecipientInput) => Promise<boolean>
  onTestImap: (input: ImapTestInput) => Promise<ImapTestResult | null>
}

export function RecipientEditorSheet({
  open,
  onOpenChange,
  recipients,
  recipient,
  prefillEmail = '',
  prefillLabel = '',
  forceEnableImap = false,
  onSaveRecipient,
  onTestImap,
}: RecipientEditorSheetProps) {
  const { privacyMode } = usePrivacy()
  const setRecipientSheetOpen = onOpenChange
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
  const [imapTesting, setImapTesting] = React.useState(false)
  const [imapTestResult, setImapTestResult] = React.useState<ImapTestResult | null>(
    null
  )
  const returnFocusRef = React.useRef<HTMLElement | null>(null)
  const imapTestReqIdRef = React.useRef(0)
  const invalidateImapTest = React.useCallback(() => {
    imapTestReqIdRef.current += 1
    setImapTesting(false)
    setImapTestResult(null)
  }, [])

  React.useEffect(() => {
    if (!open) return
    const existing = recipient
    const email = existing?.email ?? prefillEmail
    const preset = getImapPresetForEmail(email)
    setRecipientForm({
      id: existing?.id,
      email,
      label: existing?.label ?? prefillLabel,
      imapEnabled: forceEnableImap || Boolean(existing?.imapEnabled),
      imapHost: existing?.imapHost || preset?.host || '',
      imapPort: String(existing?.imapPort ?? preset?.port ?? 993),
      imapSecurity: existing?.imapSecurity ?? preset?.security ?? 'ssl',
      imapUsername: existing?.imapUsername || email,
      hasImapPassword: existing?.hasImapPassword ?? false,
      newPassword: '',
    })
    setShowImapPassword(false)
    invalidateImapTest()
    return invalidateImapTest
  }, [open, recipient, prefillEmail, prefillLabel, forceEnableImap, invalidateImapTest])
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
        }
      )
      if (ok) {
        invalidateImapTest()
        setRecipientSheetOpen(false)
      }
    } finally {
      setSavingRecipient(false)
    }
  }

  const matchedPreset = getImapPresetForEmail(recipientForm.email)
  return (
    <Sheet
      open={open}
      onOpenChange={(open) => {
        if (savingRecipient) return
        setRecipientSheetOpen(open)
        if (!open) invalidateImapTest()
      }}
    >
      <SheetContent
        onOpenAutoFocus={() => {
          returnFocusRef.current = document.activeElement instanceof HTMLElement
            ? document.activeElement
            : null
        }}
        onCloseAutoFocus={(event) => {
          if (returnFocusRef.current?.isConnected) {
            event.preventDefault()
            returnFocusRef.current.focus()
          }
        }}
      >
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
                  'text-xs',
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
                        className="text-xs"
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
                        className="tabular-nums text-xs"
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
                          'text-xs',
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
            <Button type="submit" variant="cobalt" size="sm" disabled={savingRecipient}>
              {savingRecipient && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              保存收件人
            </Button>
          </SheetFooter>
        </form>
      </SheetContent>
    </Sheet>
  )
}
