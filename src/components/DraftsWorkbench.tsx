import * as React from 'react'
import { Copy, FilePenLine, Paperclip, Plus, Search, Trash2 } from 'lucide-react'
import { toast } from 'sonner'
import { WindowControls } from '@/components/WindowControls'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { ResizableHandle, ResizablePanel, ResizablePanelGroup } from '@/components/ui/resizable'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import { extractErrorMessage } from '@/lib/backend'
import { formatDateTimeMs, formatDateTimeSec, formatFileSize, normalizeEmail } from '@/lib/dmail-utils'
import { maskBody, maskEmail, maskFileName, maskSubject, maskTextEmails, usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { MailDraft, SenderRecord } from '@/types/dmail'

interface DraftsWorkbenchProps {
  drafts: MailDraft[]
  selectedDraft: MailDraft | undefined
  searchQuery: string
  senders: SenderRecord[]
  nowMs?: number
  onSearchChange: (query: string) => void
  onSelectDraft: (id: string) => void
  onEditDraft: (draft: MailDraft) => void
  onDeleteDraft: (draftId: string) => Promise<void>
  onOpenAttachment: (draftId: string, attachmentId: string) => void
  onOpenCompose: () => void
}

function scheduledTime(draft: MailDraft): number | undefined {
  return draft.mode === 'scheduled' ? draft.scheduledAt : undefined
}

export function DraftsWorkbench({
  drafts,
  selectedDraft,
  searchQuery,
  senders,
  nowMs,
  onSearchChange,
  onSelectDraft,
  onEditDraft,
  onDeleteDraft,
  onOpenAttachment,
  onOpenCompose,
}: DraftsWorkbenchProps) {
  const { privacyMode } = usePrivacy()
  const localNowMs = useNow(1000, nowMs === undefined)
  const now = nowMs ?? localNowMs
  const listId = React.useId()
  const listRef = React.useRef<HTMLDivElement>(null)
  const searchRef = React.useRef<HTMLInputElement>(null)
  const detailScrollRef = React.useRef<HTMLDivElement>(null)
  const selectedRowRef = React.useRef<HTMLDivElement>(null)
  const [deleteTarget, setDeleteTarget] = React.useState<MailDraft | null>(null)
  const [deleting, setDeleting] = React.useState(false)
  const [deleteError, setDeleteError] = React.useState<string | null>(null)

  const selectedId = selectedDraft?.id
  React.useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
    detailScrollRef.current?.querySelector('[data-radix-scroll-area-viewport]')?.scrollTo(0, 0)
  }, [selectedId])

  const displaySubject = (draft: MailDraft) =>
    draft.subject.trim() ? maskSubject(draft.subject, privacyMode) : '(无主题)'
  const displayRecipient = (draft: MailDraft) =>
    draft.recipientEmail.trim() ? maskEmail(draft.recipientEmail, privacyMode) : '未填写收件人'

  async function handleDelete() {
    if (!deleteTarget || deleting) return
    setDeleting(true)
    setDeleteError(null)
    try {
      await onDeleteDraft(deleteTarget.id)
      setDeleteTarget(null)
    } catch (err) {
      setDeleteError(extractErrorMessage(err, '删除草稿失败，请重试'))
    } finally {
      setDeleting(false)
    }
  }

  async function copyBody(body: string) {
    try {
      await navigator.clipboard.writeText(body)
      const preview = maskBody(body, privacyMode)
      toast.success('已复制邮件正文', {
        description: preview.length > 80 ? `${preview.slice(0, 80).trimEnd()}…` : preview,
      })
    } catch {
      toast.error('复制正文失败')
    }
  }

  const time = selectedDraft && scheduledTime(selectedDraft)
  const missingSender = selectedDraft?.senderEmail.trim() &&
    !senders.some((sender) => normalizeEmail(sender.email) === normalizeEmail(selectedDraft.senderEmail))

  return (
    <div className="flex h-full min-w-0 flex-col bg-surface">
      <header data-tauri-drag-region className="flex h-14 shrink-0 items-center justify-between gap-4 px-6 pt-1">
        <h1 data-tauri-drag-region className="text-[22px] font-semibold tracking-tight">草稿箱</h1>
        <WindowControls className="-mr-2 shrink-0" />
      </header>

      <div className="min-h-0 flex-1">
        <ResizablePanelGroup direction="horizontal" autoSaveId="dmail-split-drafts">
          <ResizablePanel defaultSize={40} minSize={26} maxSize={58} className="min-w-0">
            <div className="flex h-full flex-col bg-panel">
              <div className="shrink-0 px-3.5 pb-2.5 pt-1">
                <div className="relative">
                  <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground" />
                  <Input
                    ref={searchRef}
                    type="search"
                    aria-label="搜索草稿"
                    value={searchQuery}
                    onChange={(event) => onSearchChange(event.target.value)}
                    placeholder="搜索主题、邮箱、正文或附件名…"
                    className="h-8 rounded-[8px] border-transparent bg-surface-elevated pl-8 text-xs"
                  />
                </div>
              </div>
              <ScrollArea className="min-h-0 flex-1">
                <div
                  ref={listRef}
                  role="listbox"
                  aria-label="草稿箱列表"
                  aria-activedescendant={selectedId ? `${listId}-${selectedId}` : undefined}
                  tabIndex={drafts.length > 0 ? 0 : -1}
                  className="space-y-1 rounded-md px-2.5 pb-3 focus-visible:outline focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring"
                >
                  {drafts.map((draft) => {
                    const selected = draft.id === selectedId
                    const plannedAt = scheduledTime(draft)
                    const expired = plannedAt != null && plannedAt <= now
                    return (
                      <div
                        key={draft.id}
                        id={`${listId}-${draft.id}`}
                        ref={selected ? selectedRowRef : undefined}
                        role="option"
                        aria-selected={selected}
                        onClick={() => {
                          onSelectDraft(draft.id)
                          listRef.current?.focus({ preventScroll: true })
                        }}
                        className={cn(
                          'cursor-pointer space-y-1.5 rounded-[8px] border border-transparent px-3 py-2.5',
                          selected ? 'border-cobalt/20 bg-info-subtle' : 'hover:bg-surface-elevated'
                        )}
                      >
                        <div className="flex min-w-0 items-center gap-2">
                          <span className="flex-1 truncate text-[13px] font-semibold">{displaySubject(draft)}</span>
                          {draft.sourceKind === 'recovery' && <Badge variant="info">意外恢复</Badge>}
                        </div>
                        <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-1 text-xs text-muted-foreground">
                          <span className="min-w-0 truncate">{displayRecipient(draft)}</span>
                          <time className="shrink-0 tabular-nums" dateTime={new Date(draft.updatedAt).toISOString()}>
                            {formatDateTimeSec(draft.updatedAt)}
                          </time>
                        </div>
                        {(draft.attachments.length > 0 || plannedAt != null) && (
                          <div className="flex flex-wrap items-center gap-1.5">
                            {draft.attachments.length > 0 && (
                              <Badge variant="neutral" className="tabular-nums">
                                <Paperclip className="h-3 w-3" aria-hidden="true" />
                                {draft.attachments.length} 个附件
                              </Badge>
                            )}
                            {plannedAt != null && (
                              <Badge variant={expired ? 'warning' : 'outline'} className="tabular-nums">
                                {expired ? '已过期' : '定时'} {formatDateTimeMs(plannedAt)}
                              </Badge>
                            )}
                          </div>
                        )}
                      </div>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>
          </ResizablePanel>

          <ResizableHandle />

          <ResizablePanel defaultSize={60} minSize={42} className="min-w-0">
            {selectedDraft ? (
              <div className="flex h-full flex-col">
                <AlertDialog
                  open={deleteTarget !== null}
                  onOpenChange={(open) => {
                    if (open) {
                      setDeleteError(null)
                      setDeleteTarget(selectedDraft)
                    } else if (!deleting) {
                      setDeleteTarget(null)
                    }
                  }}
                >
                  <div className="flex shrink-0 flex-wrap items-center justify-end gap-2 border-b border-border px-5 py-2">
                    <AlertDialogTrigger asChild>
                      <Button variant="ghost" size="sm">
                        <Trash2 className="h-3.5 w-3.5" />
                        删除草稿
                      </Button>
                    </AlertDialogTrigger>
                    <Button variant="cobalt" size="sm" onClick={() => onEditDraft(selectedDraft)}>
                      <FilePenLine className="h-3.5 w-3.5" />
                      继续编辑
                    </Button>
                  </div>
                  <AlertDialogContent>
                    <AlertDialogHeader>
                      <AlertDialogTitle>删除草稿？</AlertDialogTitle>
                      <AlertDialogDescription>
                        {deleteTarget && `草稿「${displaySubject(deleteTarget)}」删除后无法恢复。`}
                      </AlertDialogDescription>
                    </AlertDialogHeader>
                    {deleteError && <p role="alert" className="break-words text-sm text-danger-foreground">
                      {maskTextEmails(deleteError, privacyMode)}
                    </p>}
                    <AlertDialogFooter>
                      <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
                      <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
                        删除草稿
                      </Button>
                    </AlertDialogFooter>
                  </AlertDialogContent>
                </AlertDialog>

                <ScrollArea ref={detailScrollRef} className="min-h-0 flex-1">
                  <div className="mx-auto max-w-4xl space-y-5 px-6 py-5">
                    <h2 className="break-words text-xl font-semibold tracking-tight">{displaySubject(selectedDraft)}</h2>

                    {(selectedDraft.sourceKind === 'recovery' || missingSender || (time != null && time <= now)) && (
                      <Alert className="border-warning/20 bg-warning-subtle text-warning-foreground">
                        <AlertDescription className="space-y-1">
                          {selectedDraft.sourceKind === 'recovery' && (
                            <p>该草稿由上次意外关闭自动恢复，请确认内容后继续编辑或删除。</p>
                          )}
                          {missingSender && <p>原发件人已删除，请在继续编辑时选择新的发件人。</p>}
                          {time != null && time <= now && <p>原定预约时间已过，请在继续编辑时重新选择时间。</p>}
                        </AlertDescription>
                      </Alert>
                    )}

                    <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-2 rounded-lg border border-border bg-surface-elevated p-3 text-xs">
                      <dt className="text-muted-foreground">发件人</dt>
                      <dd className="break-words select-text">
                        {maskEmail(selectedDraft.senderEmail, privacyMode) || '未选择发件人'}
                      </dd>
                      <dt className="text-muted-foreground">收件人</dt>
                      <dd className="break-words select-text">{displayRecipient(selectedDraft)}</dd>
                      <dt className="text-muted-foreground">发送模式</dt>
                      <dd>{selectedDraft.mode === 'scheduled' ? '定时发送' : '立即发送'}</dd>
                      {selectedDraft.mode === 'scheduled' && (
                        <>
                          <dt className="text-muted-foreground">预约时间</dt>
                          <dd className="break-words tabular-nums">
                            {time == null ? '未设置' : `${formatDateTimeMs(time)} ${selectedDraft.timezone}`}
                          </dd>
                        </>
                      )}
                      <dt className="text-muted-foreground">最后保存</dt>
                      <dd className="tabular-nums">{formatDateTimeSec(selectedDraft.updatedAt)}</dd>
                    </dl>

                    <section className="border-t border-border pt-4">
                      <div className="flex items-center justify-between gap-2">
                        <h3 className="text-sm font-semibold">正文</h3>
                        {selectedDraft.body && (
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label="复制邮件正文"
                                onClick={() => void copyBody(selectedDraft.body)}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>复制邮件正文</TooltipContent>
                          </Tooltip>
                        )}
                      </div>
                      <p className="mt-2 select-text whitespace-pre-wrap break-words text-sm leading-relaxed">
                        {selectedDraft.body
                          ? maskBody(selectedDraft.body, privacyMode)
                          : <span className="text-muted-foreground">（无正文内容）</span>}
                      </p>
                    </section>

                    {selectedDraft.attachments.length > 0 && (
                      <section className="space-y-2 border-t border-border pt-4">
                        <h3 className="text-sm font-semibold">附件</h3>
                        <ul className="space-y-1">
                          {selectedDraft.attachments.map((attachment) => (
                            <li key={attachment.id}>
                              <Button
                                variant="ghost"
                                size="sm"
                                className="w-full justify-start bg-surface-elevated"
                                onClick={() => onOpenAttachment(selectedDraft.id, attachment.id)}
                              >
                                <Paperclip className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
                                <span className="min-w-0 flex-1 truncate text-left">
                                  {maskFileName(attachment.fileName, privacyMode)}
                                </span>
                                <span className="shrink-0 tabular-nums text-muted-foreground">
                                  {formatFileSize(attachment.sizeBytes)}
                                </span>
                              </Button>
                            </li>
                          ))}
                        </ul>
                      </section>
                    )}
                  </div>
                </ScrollArea>
              </div>
            ) : (
              <div className="flex h-full flex-col items-center justify-center gap-3 p-6 text-center">
                <FilePenLine className="h-8 w-8 text-muted-foreground" aria-hidden="true" />
                <h2 className="text-sm font-semibold">{searchQuery.trim() ? '没有匹配的草稿' : '草稿箱为空'}</h2>
                {searchQuery.trim() ? (
                  <Button variant="outline" size="sm" onClick={() => {
                    onSearchChange('')
                    searchRef.current?.focus()
                  }}>
                    清空搜索
                  </Button>
                ) : (
                  <>
                    <p className="text-xs text-muted-foreground">撰写邮件时可以先存为草稿，稍后继续编辑。</p>
                    <Button variant="outline" size="sm" onClick={onOpenCompose}>
                      <Plus className="h-3.5 w-3.5" />
                      新建邮件
                    </Button>
                  </>
                )}
              </div>
            )}
          </ResizablePanel>
        </ResizablePanelGroup>
      </div>
    </div>
  )
}
