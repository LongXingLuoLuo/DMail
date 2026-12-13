import { RecipientEditorSheet } from '@/components/RecipientEditorSheet'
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
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { ScrollArea } from '@/components/ui/scroll-area'
import { formatImapSecurityLabel } from '@/lib/dmail-utils'
import {
  maskEmail,
  maskName,
  maskTextEmails,
  PRIVACY_INPUT_MASK_CLASS,
  usePrivacy
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  ImapTestInput,
  ImapTestResult,
  RecipientInput,
  RecipientRecord
} from '@/types/dmail'
import {
  Edit3,
  Loader2,
  Plus,
  Search,
  Trash2,
  User,
  UserCheck,
  Wifi,
  X,
  XCircle
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

interface RecipientsPanelProps {
  recipients: RecipientRecord[]
  onSaveRecipient: (input: RecipientInput) => Promise<boolean>
  onDeleteRecipient: (id: string) => Promise<{ ok: boolean; error?: string }>
  onTestImap: (input: ImapTestInput) => Promise<ImapTestResult | null>
}

export function RecipientsPanel({
  recipients,
  onSaveRecipient,
  onDeleteRecipient,
  onTestImap,
}: RecipientsPanelProps) {
  const { privacyMode } = usePrivacy()
  const [recipientSheetOpen, setRecipientSheetOpen] = React.useState(false)
  const [editingRecipient, setEditingRecipient] = React.useState<RecipientRecord | null>(null)
  const [query, setQuery] = React.useState('')
  const filteredRecipients = recipients.filter((recipient) => `${recipient.email} ${recipient.label ?? ''}`.toLocaleLowerCase().includes(query.trim().toLocaleLowerCase()))
  const openRecipientSheet = (recipient?: RecipientRecord) => {
    setEditingRecipient(recipient ?? null)
    setRecipientSheetOpen(true)
  }
  const [deleteRecipientTarget, setDeleteRecipientTarget] =
    React.useState<RecipientRecord | null>(null)
  const [deletingRecipient, setDeletingRecipient] = React.useState(false)
  const [deleteRecipientError, setDeleteRecipientError] = React.useState<string | null>(
    null
  )
  const [quickTestingId, setQuickTestingId] = React.useState<string | null>(null)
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
      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl space-y-4 px-6 pb-10 pt-5">
          <div className="flex items-center justify-between gap-3">
            <div className="relative min-w-0 max-w-sm flex-1">
              <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
              <Input
                type="text"
                aria-label="搜索常用收件人"
                placeholder="搜索邮箱或备注…"
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                className={cn(
                  'h-8 rounded-[8px] pl-8 pr-7 text-xs',
                  privacyMode && query && PRIVACY_INPUT_MASK_CLASS
                )}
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
              onClick={() => openRecipientSheet()}
            >
              <Plus className="h-3.5 w-3.5" />
              新增收件人
            </Button>
          </div>

          <Card className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
            {recipients.length === 0 ? (
              <div className="px-6 py-12 text-center">
                <UserCheck className="mx-auto h-6 w-6 text-zinc-300 dark:text-zinc-600" />
                <p className="mt-2.5 text-xs font-medium text-foreground">
                  暂无常用收件人
                </p>
                <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                  可在写信时临时输入任意邮箱并一键「+ 存为常用」，或在此手动添加
                </p>
              </div>
            ) : filteredRecipients.length === 0 ? (
              <div className="px-6 py-10 text-center">
                <Search className="mx-auto h-5 w-5 text-zinc-300 dark:text-zinc-600" />
                <p className="mt-2 text-xs font-medium text-foreground">
                  没有匹配的常用收件人
                </p>
                <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
                  试试更换关键词，或清空搜索查看全部常用收件人
                </p>
              </div>
            ) : (
              filteredRecipients.map((rec) => {
                return (
                  <div
                    key={rec.id}
                    className="flex flex-wrap items-center justify-between gap-3 px-4 py-3.5"
                  >
                    <div className="flex min-w-0 items-center gap-3">
                      <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[8px] bg-[#F4F4F5] text-xs font-semibold text-zinc-600 dark:bg-white/[0.07] dark:text-zinc-300">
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
                          <Badge variant={rec.imapEnabled ? 'cobalt' : 'secondary'}>
                            {rec.imapEnabled ? 'IMAP 已启用' : '仅发信'}
                          </Badge>
                        </div>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-zinc-500 dark:text-zinc-400">
                          <span className="select-text">
                            {maskEmail(rec.email, privacyMode)}
                          </span>
                          {rec.imapEnabled && rec.imapHost && (
                            <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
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
                          variant="ghost"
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
                        className="text-zinc-500 hover:bg-red-50 hover:text-red-600 dark:text-zinc-400 dark:hover:bg-red-500/15 dark:hover:text-red-400"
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

        </div>
      </ScrollArea>
      <RecipientEditorSheet open={recipientSheetOpen} onOpenChange={setRecipientSheetOpen} recipient={editingRecipient} recipients={recipients} onSaveRecipient={onSaveRecipient} onTestImap={onTestImap} />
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
                  <span className="font-medium text-foreground">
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
