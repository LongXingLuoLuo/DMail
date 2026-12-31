import * as React from 'react'
import {
  AlertTriangle,
  Clock,
  Copy,
  ExternalLink,
  Eye,
  FilePenLine,
  Paperclip,
  Plus,
  Send,
  Trash2,
} from 'lucide-react'
import { toast } from 'sonner'
import {
  AttachmentCompressionBadge,
  AttachmentFileName,
  AttachmentIcon,
  formatCompressionSavedPercent,
  isPreviewableImageAttachment,
} from '@/components/AttachmentIcon'
import type { ImagePreviewItem } from '@/components/ImagePreviewDialog'
import {
  formatWorkbenchRowTime,
  WorkbenchDetailPlaceholder,
  WorkbenchEmptyState,
  WorkbenchSearchInput,
  WorkbenchSplitLayout,
} from '@/components/WorkbenchLayout'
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
import {
  ContextMenu,
  ContextMenuContent,
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuTrigger,
} from '@/components/ui/context-menu'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { useNow } from '@/hooks/useNow'
import { extractErrorMessage } from '@/lib/backend'
import {
  countBodyChars,
  formatDateTimeMs,
  formatDateTimeSec,
  formatFileSize,
  normalizeEmail,
} from '@/lib/dmail-utils'
import {
  maskBody,
  maskEmail,
  maskFileName,
  maskName,
  maskSubject,
  maskTextEmails,
  usePrivacy,
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { MailDraft, SenderRecord } from '@/types/dmail'

const INSPECTOR_DANGER_BTN_CLASS =
  'h-7 w-7 rounded-[7px] text-zinc-400 hover:bg-red-50 hover:text-red-600 dark:text-zinc-500 dark:hover:bg-red-500/15 dark:hover:text-red-400'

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
  onPreviewImageAttachments: (items: ImagePreviewItem[], initialIndex: number) => void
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
  onPreviewImageAttachments,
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
  const [contextMenuDraftId, setContextMenuDraftId] = React.useState<string | null>(null)

  const selectedId = selectedDraft?.id
  React.useEffect(() => {
    selectedRowRef.current?.scrollIntoView({ block: 'nearest' })
    detailScrollRef.current?.querySelector('[data-radix-scroll-area-viewport]')?.scrollTo(0, 0)
  }, [selectedId])

  const displaySubject = (draft: MailDraft) =>
    draft.subject.trim() ? maskSubject(draft.subject, privacyMode) : '(无主题)'
  const displayRecipient = (draft: MailDraft) =>
    draft.recipientEmail.trim() ? maskEmail(draft.recipientEmail, privacyMode) : '未填写收件人'

  function openDeleteDialog(draft: MailDraft) {
    setDeleteError(null)
    setDeleteTarget(draft)
  }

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

  async function copyText(value: string, label: string, kind: 'email' | 'body') {
    try {
      await navigator.clipboard.writeText(value)
      const masked = kind === 'email' ? maskEmail(value, privacyMode) : maskBody(value, privacyMode)
      toast.success(`已复制${label}`, {
        description: masked.length > 80 ? `${masked.slice(0, 80).trimEnd()}…` : masked,
      })
    } catch {
      toast.error(`复制${label}失败`)
    }
  }

  const time = selectedDraft && scheduledTime(selectedDraft)
  const timezoneLabel = selectedDraft?.timezone?.trim() || ''
  const matchedSender = selectedDraft?.senderEmail.trim()
    ? senders.find((sender) => normalizeEmail(sender.email) === normalizeEmail(selectedDraft.senderEmail))
    : undefined
  const missingSender = Boolean(selectedDraft?.senderEmail.trim() && !matchedSender)
  const isScheduleExpired = time != null && time <= now
  const totalAttachmentBytes = selectedDraft
    ? selectedDraft.attachments.reduce((sum, item) => sum + item.sizeBytes, 0)
    : 0

  return (
    <div className="flex h-full min-w-0 flex-col bg-surface">
      <WorkbenchSplitLayout
        storageKey="dmail:workbench-list-width:drafts"
        renderLeft={({ showListYear }) => (
          <>
            <div className="shrink-0 px-3.5 pb-2.5 pt-3">
              <WorkbenchSearchInput
                inputRef={searchRef}
                ariaLabel="搜索草稿"
                value={searchQuery}
                onChange={onSearchChange}
                placeholder="搜索主题、邮箱、正文或附件名…"
              />
            </div>
            <ScrollArea className="min-h-0 flex-1">
              {drafts.length === 0 ? (
                <WorkbenchEmptyState
                  icon={
                    <FilePenLine
                      className="h-7 w-7 text-zinc-300 dark:text-zinc-600"
                      aria-hidden="true"
                    />
                  }
                  title={searchQuery.trim() ? '没有匹配的草稿' : '草稿箱为空'}
                  description={
                    searchQuery.trim()
                      ? '试试更换关键词或清空搜索条件'
                      : '撰写邮件时可以先存为草稿，稍后继续编辑'
                  }
                  action={
                    searchQuery.trim() ? (
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => {
                          onSearchChange('')
                          searchRef.current?.focus()
                        }}
                      >
                        清空搜索
                      </Button>
                    ) : (
                      <Button variant="outline" size="sm" onClick={onOpenCompose}>
                        <Plus className="h-3.5 w-3.5" />
                        新建邮件
                      </Button>
                    )
                  }
                />
              ) : (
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
                    const contextMenuActive = draft.id === contextMenuDraftId
                    const plannedAt = scheduledTime(draft)
                    const expired = plannedAt != null && plannedAt <= now
                    const rightBadge =
                      draft.sourceKind === 'recovery'
                        ? {
                            label: '恢复',
                            className: 'text-cobalt',
                          }
                        : plannedAt != null
                          ? expired
                            ? {
                                label: '已过期',
                                className: 'text-amber-600 dark:text-amber-400',
                              }
                            : {
                                label: '定时',
                                className: 'text-cobalt',
                              }
                          : null

                    return (
                      <ContextMenu
                        key={draft.id}
                        onOpenChange={(open) => {
                          setContextMenuDraftId((prev) =>
                            open ? draft.id : prev === draft.id ? null : prev
                          )
                        }}
                      >
                        <ContextMenuTrigger asChild>
                          <div
                            id={`${listId}-${draft.id}`}
                            ref={selected ? selectedRowRef : undefined}
                            role="option"
                            aria-selected={selected}
                            onClick={() => {
                              onSelectDraft(draft.id)
                              listRef.current?.focus({ preventScroll: true })
                            }}
                            className={cn(
                              'flex cursor-pointer items-center justify-between gap-3 rounded-[8px] px-[14px] py-[12px] text-left transition-colors outline-none focus-visible:ring-1 focus-visible:ring-ring/50',
                              selected
                                ? 'bg-[#EFF6FF]/85 ring-1 ring-inset ring-blue-500/[0.12] dark:bg-blue-500/[0.12] dark:ring-blue-400/[0.16]'
                                : contextMenuActive
                                  ? 'bg-[#F4F4F5]/75 ring-1 ring-inset ring-[hsl(var(--cobalt)/0.45)] dark:bg-white/[0.06]'
                                  : 'hover:bg-[#F4F4F5]/60 dark:hover:bg-white/[0.04]'
                            )}
                          >
                            <div className="min-w-0 flex-1">
                              <div className="flex items-center gap-2">
                                <span
                                  className={cn(
                                    'h-1.5 w-1.5 shrink-0 rounded-full',
                                    draft.sourceKind === 'recovery'
                                      ? 'bg-cobalt'
                                      : expired
                                        ? 'bg-amber-500'
                                        : 'bg-zinc-400 dark:bg-zinc-500'
                                  )}
                                />
                                <span
                                  title={displaySubject(draft)}
                                  className={cn(
                                    'min-w-0 flex-1 truncate text-[13.5px] text-foreground',
                                    selected ? 'font-semibold' : 'font-medium'
                                  )}
                                >
                                  {displaySubject(draft)}
                                </span>
                              </div>
                              <div className="mt-1.5 flex items-center justify-between gap-2 pl-3.5 text-[12px]">
                                <span
                                  className="flex min-w-0 flex-1 items-center gap-1.5 text-zinc-500 dark:text-zinc-400"
                                  title={displayRecipient(draft)}
                                >
                                  <Send className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                                  <span className="min-w-0 truncate">
                                    {displayRecipient(draft)}
                                  </span>
                                </span>
                                <span className="flex shrink-0 items-center gap-1.5 text-[11.5px] text-[#A1A1AA] dark:text-zinc-500">
                                  <Clock className="h-3 w-3 shrink-0 text-zinc-400 dark:text-zinc-500" />
                                  <time
                                    dateTime={new Date(draft.updatedAt).toISOString()}
                                    className={cn(
                                      'shrink-0 whitespace-nowrap text-left font-mono tabular-nums',
                                      showListYear ? 'w-[136px]' : 'w-[100px]'
                                    )}
                                  >
                                    {formatWorkbenchRowTime(draft.updatedAt, showListYear)}
                                  </time>
                                  <span className="flex w-3.5 shrink-0 items-center justify-center">
                                    {draft.attachments.length > 0 && (
                                      <Paperclip className="h-3 w-3 text-zinc-400 dark:text-zinc-500" />
                                    )}
                                  </span>
                                </span>
                              </div>
                            </div>
                            {rightBadge && (
                              <div className="w-[42px] shrink-0 text-right">
                                <span
                                  className={cn(
                                    'whitespace-nowrap text-[11px] font-medium',
                                    rightBadge.className
                                  )}
                                >
                                  {rightBadge.label}
                                </span>
                              </div>
                            )}
                          </div>
                        </ContextMenuTrigger>
                        <ContextMenuContent className="w-40">
                          <ContextMenuItem
                            className="gap-2"
                            onSelect={() => window.setTimeout(() => { onEditDraft(draft) }, 0)}
                          >
                            <FilePenLine className="h-3.5 w-3.5 text-muted-foreground" />
                            继续编辑
                          </ContextMenuItem>
                          <ContextMenuSeparator />
                          <ContextMenuItem
                            className="gap-2 text-red-600 focus:bg-red-50 focus:text-red-600 dark:text-red-400 dark:focus:bg-red-500/15 dark:focus:text-red-400"
                            onSelect={() => window.setTimeout(() => { openDeleteDialog(draft) }, 0)}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            删除草稿
                          </ContextMenuItem>
                        </ContextMenuContent>
                      </ContextMenu>
                    )
                  })}
                </div>
              )}
            </ScrollArea>
          </>
        )}
        right={
          selectedDraft ? (
            <div className="flex h-full flex-col bg-surface">
                <ScrollArea ref={detailScrollRef} className="min-h-0 flex-1">
                  <div className="w-full min-w-0 px-6 pb-10 pt-5 sm:px-7">
                    <div className="min-w-0">
                      <h2 className="select-text break-words text-[18px] font-semibold leading-snug tracking-tight text-foreground">
                        {displaySubject(selectedDraft)}
                      </h2>

                      {(selectedDraft.sourceKind === 'recovery' || missingSender || isScheduleExpired) && (
                        <Alert variant="warning" className="mt-4">
                          <AlertTriangle className="h-4 w-4" />
                          <AlertDescription className="space-y-1">
                            {selectedDraft.sourceKind === 'recovery' && (
                              <p>该草稿由上次意外关闭自动恢复，请确认内容后继续编辑或删除。</p>
                            )}
                            {missingSender && <p>原发件人已删除，请在继续编辑时选择新的发件人。</p>}
                            {isScheduleExpired && <p>原定预约时间已过，请在继续编辑时重新选择时间。</p>}
                          </AlertDescription>
                        </Alert>
                      )}

                      {/* Two-Row Clean Envelope + Subtle Inline Actions */}
                      <div className="mt-2.5 flex min-w-0 items-start justify-between gap-4">
                        <section className="min-w-0 flex-1 space-y-1">
                          {/* Row 1: Sender */}
                          <div className="group flex min-w-0 items-center gap-1.5">
                            <span className="w-[2em] shrink-0 text-[12px] text-zinc-400 dark:text-zinc-500">
                              发件
                            </span>
                            <div className="flex min-w-0 items-center gap-1.5 text-[13px]">
                              {selectedDraft.senderEmail.trim() ? (
                                <>
                                  <span className="min-w-0 select-text truncate">
                                    {matchedSender?.displayName && (
                                      <span className="mr-1.5 font-medium text-foreground">
                                        {maskName(matchedSender.displayName, privacyMode)}
                                      </span>
                                    )}
                                    <span
                                      className={cn(
                                        matchedSender?.displayName
                                          ? 'text-zinc-500 dark:text-zinc-400'
                                          : 'font-medium text-foreground'
                                      )}
                                    >
                                      {maskEmail(selectedDraft.senderEmail, privacyMode)}
                                    </span>
                                  </span>
                                  <Tooltip>
                                    <TooltipTrigger asChild>
                                      <Button
                                        variant="ghost"
                                        size="icon-sm"
                                        className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                                        onClick={() => void copyText(selectedDraft.senderEmail, '发件邮箱', 'email')}
                                        aria-label="复制发件邮箱"
                                      >
                                        <Copy className="h-3 w-3" />
                                      </Button>
                                    </TooltipTrigger>
                                    <TooltipContent>复制发件邮箱</TooltipContent>
                                  </Tooltip>
                                </>
                              ) : (
                                <span className="text-zinc-400 dark:text-zinc-500">未选择发件人</span>
                              )}
                            </div>
                          </div>

                          {/* Row 2: Recipient */}
                          <div className="group flex min-w-0 items-center gap-1.5 text-[13px]">
                            <span className="w-[2em] shrink-0 text-[12px] text-zinc-400 dark:text-zinc-500">
                              收件
                            </span>
                            {selectedDraft.recipientEmail.trim() ? (
                              <>
                                <span className="min-w-0 select-text break-all text-zinc-600 dark:text-zinc-300">
                                  {maskEmail(selectedDraft.recipientEmail, privacyMode)}
                                </span>
                                <Tooltip>
                                  <TooltipTrigger asChild>
                                    <Button
                                      variant="ghost"
                                      size="icon-sm"
                                      className="h-5 w-5 shrink-0 opacity-0 transition-opacity group-hover:opacity-100 focus-visible:opacity-100"
                                      onClick={() => void copyText(selectedDraft.recipientEmail, '收件邮箱', 'email')}
                                      aria-label="复制收件邮箱"
                                    >
                                      <Copy className="h-3 w-3" />
                                    </Button>
                                  </TooltipTrigger>
                                  <TooltipContent>复制收件邮箱</TooltipContent>
                                </Tooltip>
                              </>
                            ) : (
                              <span className="text-zinc-400 dark:text-zinc-500">未填写收件人</span>
                            )}
                          </div>
                        </section>

                        <div className="flex shrink-0 items-center gap-1 pt-0.5">
                          <Button
                            variant="cobalt"
                            size="sm"
                            className="h-7 rounded-[7px] px-2.5 text-xs"
                            onClick={() => onEditDraft(selectedDraft)}
                          >
                            <FilePenLine className="h-3.5 w-3.5" />
                            继续编辑
                          </Button>
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className={INSPECTOR_DANGER_BTN_CLASS}
                                onClick={() => openDeleteDialog(selectedDraft)}
                                aria-label="删除草稿"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>删除草稿</TooltipContent>
                          </Tooltip>
                        </div>
                      </div>
                    </div>

                    {/* Lightweight Schedule & Save Metadata Strip */}
                    <div className="mt-4 flex flex-wrap items-center justify-between gap-x-4 gap-y-1.5 rounded-[10px] border border-black/[0.05] bg-[#F8FAFC] px-4 py-2.5 text-[12px] dark:border-white/[0.06] dark:bg-white/[0.03]">
                      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1">
                        <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-foreground">
                          {selectedDraft.mode === 'scheduled' ? (
                            <Clock aria-hidden="true" className="h-3.5 w-3.5 text-cobalt" />
                          ) : (
                            <Send aria-hidden="true" className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
                          )}
                          <span>{selectedDraft.mode === 'scheduled' ? '定时发送' : '立即发送'}</span>
                        </span>
                        {selectedDraft.mode === 'scheduled' && (
                          <>
                            <span aria-hidden="true" className="text-zinc-300 dark:text-zinc-700">
                              ·
                            </span>
                            <span
                              className={cn(
                                'tabular-nums',
                                isScheduleExpired
                                  ? 'font-medium text-warning-foreground'
                                  : time == null
                                    ? 'text-zinc-400 dark:text-zinc-500'
                                    : 'text-zinc-600 dark:text-zinc-300'
                              )}
                            >
                              {time == null
                                ? '未设置预约时间'
                                : timezoneLabel
                                  ? `${formatDateTimeMs(time)} (${timezoneLabel})`
                                  : formatDateTimeMs(time)}
                            </span>
                            {isScheduleExpired && (
                              <span className="inline-flex shrink-0 items-center rounded-[5px] bg-amber-50 px-1.5 py-0.5 text-[11px] font-medium leading-none text-amber-700 dark:bg-amber-500/15 dark:text-amber-300">
                                已过期
                              </span>
                            )}
                          </>
                        )}
                      </div>
                      <span className="shrink-0 tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500">
                        保存于 {formatDateTimeSec(selectedDraft.updatedAt)}
                      </span>
                    </div>

                    {/* Email Body — Direct Reading Flow without redundant heading */}
                    <section className="group/body relative mt-6">
                      {selectedDraft.body && (
                        <div className="absolute right-0 top-0 opacity-0 transition-opacity hover:opacity-100 group-hover/body:opacity-100 focus-within:opacity-100">
                          <Tooltip>
                            <TooltipTrigger asChild>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                className="h-7 w-7 text-zinc-400 hover:text-foreground"
                                aria-label="复制邮件正文"
                                onClick={() => void copyText(selectedDraft.body, '邮件正文', 'body')}
                              >
                                <Copy className="h-3.5 w-3.5" />
                              </Button>
                            </TooltipTrigger>
                            <TooltipContent>复制邮件正文</TooltipContent>
                          </Tooltip>
                        </div>
                      )}
                      <div
                        className={cn(
                          'select-text whitespace-pre-wrap break-words text-[14px] leading-[1.75] text-foreground/95',
                          selectedDraft.attachments.length > 0 ? 'min-h-[88px]' : 'min-h-[160px]'
                        )}
                      >
                        {selectedDraft.body ? (
                          maskBody(selectedDraft.body, privacyMode)
                        ) : (
                          <span className="text-zinc-400 dark:text-zinc-500">（无正文内容）</span>
                        )}
                      </div>
                      {selectedDraft.body && (
                        <div className="mt-3 flex justify-end">
                          <span
                            className="select-none tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500"
                            title="正文字符数（不含换行）"
                          >
                            {countBodyChars(selectedDraft.body)} 字
                          </span>
                        </div>
                      )}
                    </section>

                    {/* Compact Attachments Cards (aligned with MailWorkbench) */}
                    {selectedDraft.attachments.length > 0 && (
                      <section className="mt-8 min-w-0">
                        <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                          <span className="inline-flex items-center gap-1.5 font-medium text-zinc-600 dark:text-zinc-300">
                            <Paperclip className="h-3.5 w-3.5 text-zinc-400 dark:text-zinc-500" />
                            <span>附件</span>
                            <span className="tabular-nums text-[11px] font-normal text-zinc-400 dark:text-zinc-500">
                              · {selectedDraft.attachments.length} 个 · 总计 {formatFileSize(totalAttachmentBytes)}
                            </span>
                          </span>
                        </div>
                        <div className="grid grid-cols-[repeat(auto-fill,minmax(195px,1fr))] gap-2">
                          {(() => {
                            const previewableImageItems: ImagePreviewItem[] = selectedDraft.attachments
                              .filter((item) =>
                                isPreviewableImageAttachment(item.fileName, item.mimeType)
                              )
                              .map((item) => ({
                                id: item.id,
                                fileName: item.fileName,
                                mimeType: item.mimeType,
                                sizeBytes: item.sizeBytes,
                                originalSizeBytes: item.originalSizeBytes,
                                compressed: item.compressed,
                                source: {
                                  kind: 'draft',
                                  draftId: selectedDraft.id,
                                  attachmentId: item.id,
                                },
                              }))

                            return selectedDraft.attachments.map((attachment) => {
                              const displayFileName = maskFileName(attachment.fileName, privacyMode)
                              const previewable = isPreviewableImageAttachment(
                                attachment.fileName,
                                attachment.mimeType
                              )
                              const actionVerb = previewable ? '点击预览' : '点击打开'
                              const isCompressedSmaller =
                                attachment.compressed &&
                                attachment.originalSizeBytes > attachment.sizeBytes
                              const savedPercent = isCompressedSmaller
                                ? formatCompressionSavedPercent(
                                    attachment.originalSizeBytes,
                                    attachment.sizeBytes
                                  )
                                : 0
                              const tooltipContent = isCompressedSmaller ? (
                                <div className="space-y-0.5">
                                  <div>{`${actionVerb} ${displayFileName}`}</div>
                                  <div className="text-muted-foreground dark:text-zinc-300">
                                    {`已压缩：${formatFileSize(attachment.originalSizeBytes)} → ${formatFileSize(attachment.sizeBytes)}（节省 ${savedPercent}%）`}
                                  </div>
                                </div>
                              ) : (
                                `${actionVerb} ${displayFileName}（${formatFileSize(attachment.sizeBytes)}）`
                              )

                              return (
                                <Tooltip key={attachment.id}>
                                  <TooltipTrigger asChild>
                                    <button
                                      type="button"
                                      onClick={() => {
                                        if (previewable) {
                                          const idx = previewableImageItems.findIndex(
                                            (item) => item.id === attachment.id
                                          )
                                          if (idx >= 0) {
                                            onPreviewImageAttachments(previewableImageItems, idx)
                                            return
                                          }
                                        }
                                        onOpenAttachment(selectedDraft.id, attachment.id)
                                      }}
                                      className="group flex w-full min-w-0 items-center gap-2.5 rounded-[8px] bg-[#F4F4F5]/85 px-2.5 py-1.5 text-left transition-colors hover:bg-[#EAECEF] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 dark:bg-white/[0.05] dark:hover:bg-white/[0.09]"
                                    >
                                      <AttachmentIcon
                                        fileName={attachment.fileName}
                                        mimeType={attachment.mimeType}
                                        size="compact"
                                        thumbnailSource={{
                                          kind: 'draft',
                                          draftId: selectedDraft.id,
                                          attachmentId: attachment.id,
                                        }}
                                      />
                                      <span className="min-w-0 flex-1">
                                        <AttachmentFileName
                                          fileName={displayFileName}
                                          className="text-xs font-medium leading-snug text-foreground"
                                        />
                                        <span className="mt-0.5 flex items-center gap-1.5 tabular-nums text-[11px] leading-none text-zinc-500 dark:text-zinc-400">
                                          <span>{formatFileSize(attachment.sizeBytes)}</span>
                                          {isCompressedSmaller && (
                                            <AttachmentCompressionBadge percent={savedPercent} />
                                          )}
                                        </span>
                                      </span>
                                      {previewable ? (
                                        <Eye className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                                      ) : (
                                        <ExternalLink className="h-3 w-3 shrink-0 text-zinc-400 opacity-0 transition-opacity group-hover:opacity-100 group-focus-visible:opacity-100" />
                                      )}
                                    </button>
                                  </TooltipTrigger>
                                  <TooltipContent>{tooltipContent}</TooltipContent>
                                </Tooltip>
                              )
                            })
                          })()}
                        </div>
                      </section>
                    )}
                  </div>
                </ScrollArea>
              </div>
            ) : (
              <WorkbenchDetailPlaceholder>
                选择左侧一条草稿以查看内容或继续编辑
              </WorkbenchDetailPlaceholder>
            )
          }
        />

      <AlertDialog
        open={deleteTarget !== null}
        onOpenChange={(open) => {
          if (!open && !deleting) {
            setDeleteTarget(null)
            setDeleteError(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>删除草稿？</AlertDialogTitle>
            <AlertDialogDescription>
              {deleteTarget && `草稿「${displaySubject(deleteTarget)}」删除后无法恢复。`}
            </AlertDialogDescription>
          </AlertDialogHeader>
          {deleteError && (
            <p role="alert" className="break-words text-sm text-danger-foreground">
              {maskTextEmails(deleteError, privacyMode)}
            </p>
          )}
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deleting}>取消</AlertDialogCancel>
            <Button variant="destructive" disabled={deleting} onClick={() => void handleDelete()}>
              删除草稿
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
