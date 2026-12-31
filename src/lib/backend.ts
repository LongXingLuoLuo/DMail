import { invoke, isTauri } from '@tauri-apps/api/core'
import { listen, type UnlistenFn } from '@tauri-apps/api/event'
import { open as openFileDialog } from '@tauri-apps/plugin-dialog'
import { openUrl } from '@tauri-apps/plugin-opener'
import type {
  AppSettings,
  AttachmentInspectItem,
  AttachmentPreviewPayload,
  AttachmentThumbnailSource,
  BootstrapState,
  CreateTaskInput,
  EngineStatus,
  ExitConfirmPayload,
  ImapTestInput,
  ImapTestResult,
  LocalStorageSummary,
  MailDraft,
  MailTask,
  RecipientInput,
  RecipientRecord,
  SaveDraftInput,
  SenderInput,
  SenderRecord,
  SenderSmtpTestInput,
  SenderSmtpTestResult,
  StorageCleanupResult,
  UpdateTaskInput,
} from '@/types/dmail'

export function isTauriRuntime(): boolean {
  if (typeof window === 'undefined') return false
  try {
    return isTauri()
  } catch {
    return '__TAURI_INTERNALS__' in window
  }
}

export function extractErrorMessage(err: unknown, fallback = '操作失败，请重试'): string {
  if (typeof err === 'string' && err.trim()) {
    return err.trim()
  }
  if (err instanceof Error && err.message.trim()) {
    return err.message.trim()
  }
  if (err && typeof err === 'object') {
    const maybeMsg = (err as { message?: unknown; error?: unknown }).message
    if (typeof maybeMsg === 'string' && maybeMsg.trim()) {
      return maybeMsg.trim()
    }
    const maybeErr = (err as { error?: unknown }).error
    if (typeof maybeErr === 'string' && maybeErr.trim()) {
      return maybeErr.trim()
    }
    try {
      const serialized = JSON.stringify(err)
      if (serialized && serialized !== '{}') return serialized
    } catch {
      // ignore serialization error
    }
  }
  return fallback
}

// ---------------------------------------------------------------------------
// Tauri v2 Commands
// ---------------------------------------------------------------------------

export function getBootstrapState(): Promise<BootstrapState> {
  return invoke<BootstrapState>('get_bootstrap_state')
}

export function checkEngineStatus(): Promise<EngineStatus> {
  return invoke<EngineStatus>('check_engine_status')
}

export function updateSettings(settings: AppSettings): Promise<AppSettings> {
  return invoke<AppSettings>('update_settings', { settings })
}

export function upsertSender(input: SenderInput): Promise<SenderRecord> {
  return invoke<SenderRecord>('upsert_sender', { input })
}

export function deleteSender(id: string): Promise<void> {
  return invoke<void>('delete_sender', { id })
}

export function setDefaultSender(id: string): Promise<SenderRecord[]> {
  return invoke<SenderRecord[]>('set_default_sender', { id })
}

export function testSenderSmtp(
  input: SenderSmtpTestInput
): Promise<SenderSmtpTestResult> {
  return invoke<SenderSmtpTestResult>('test_sender_smtp', { input })
}

export function upsertRecipient(input: RecipientInput): Promise<RecipientRecord> {
  return invoke<RecipientRecord>('upsert_recipient', { input })
}

export function deleteRecipient(id: string): Promise<void> {
  return invoke<void>('delete_recipient', { id })
}

export function testImapConnection(input: ImapTestInput): Promise<ImapTestResult> {
  return invoke<ImapTestResult>('test_imap_connection', { input })
}

export function createMailTask(input: CreateTaskInput): Promise<MailTask> {
  return invoke<MailTask>('create_mail_task', { input })
}

export function saveDraft(input: SaveDraftInput): Promise<MailDraft> {
  return invoke<MailDraft>('save_draft', { input })
}

export function saveRecoveryDraft(input: SaveDraftInput): Promise<void> {
  return invoke<void>('save_recovery_draft', { input })
}

export function discardRecoveryDraft(): Promise<void> {
  return invoke<void>('discard_recovery_draft')
}

export function deleteDraft(draftId: string): Promise<boolean> {
  return invoke<boolean>('delete_draft', { draftId })
}

export function openDraftAttachment(draftId: string, attachmentId: string): Promise<void> {
  return invoke<void>('open_draft_attachment', { draftId, attachmentId })
}

export function updateMailTask(id: string, input: UpdateTaskInput): Promise<MailTask> {
  return invoke<MailTask>('update_mail_task', { id, input })
}

export function cancelMailTask(id: string): Promise<MailTask> {
  return invoke<MailTask>('cancel_mail_task', { id })
}

export function deleteMailTask(id: string): Promise<void> {
  return invoke<void>('delete_mail_task', { id })
}

export function recheckTaskImap(id: string): Promise<MailTask> {
  return invoke<MailTask>('recheck_task_imap', { id })
}

export function inspectAttachmentPaths(
  paths: string[],
  compressImages?: boolean
): Promise<AttachmentInspectItem[]> {
  return invoke<AttachmentInspectItem[]>('inspect_attachment_paths', {
    paths,
    compressImages,
  })
}

export function discardStagedAttachments(tokens: string[]): Promise<void> {
  if (!isTauriRuntime() || tokens.length === 0) {
    return Promise.resolve()
  }
  return invoke<void>('discard_staged_attachments', { tokens })
}

export function openTaskAttachment(
  taskId: string,
  attachmentId: string
): Promise<void> {
  return invoke<void>('open_task_attachment', { taskId, attachmentId })
}

export function openAttachmentSource(
  source: AttachmentThumbnailSource
): Promise<void> {
  return invoke<void>('open_attachment_source', { source })
}

export function getAttachmentThumbnail(
  source: AttachmentThumbnailSource,
  maxEdge = 96
): Promise<string | null> {
  if (!isTauriRuntime()) {
    return Promise.resolve(null)
  }
  return invoke<string | null>('get_attachment_thumbnail', { source, maxEdge })
}

export function getAttachmentPreview(
  source: AttachmentThumbnailSource
): Promise<AttachmentPreviewPayload | null> {
  if (!isTauriRuntime()) {
    return Promise.resolve(null)
  }
  return invoke<AttachmentPreviewPayload | null>('get_attachment_preview', {
    source,
  })
}

export async function pickAttachmentPaths(): Promise<string[]> {
  if (!isTauriRuntime()) {
    throw new Error('仅桌面端运行环境支持选择本地附件')
  }
  const selected = await openFileDialog({
    multiple: true,
    directory: false,
    title: '选择邮件附件',
  })
  if (!selected) return []
  return Array.isArray(selected) ? selected : [selected]
}

export function confirmForceExit(): Promise<void> {
  return invoke<void>('confirm_force_exit')
}

export function prepareForUpdateInstall(allow: boolean): Promise<void> {
  return invoke<void>('prepare_for_update_install', { allow })
}

export function getLocalStorageSummary(
  olderThanDays: number | null
): Promise<LocalStorageSummary> {
  return invoke<LocalStorageSummary>('get_local_storage_summary', { olderThanDays })
}

export function purgeHistoryAttachments(
  olderThanDays: number | null
): Promise<StorageCleanupResult> {
  return invoke<StorageCleanupResult>('purge_history_attachments', { olderThanDays })
}

export function deleteHistoryTasks(
  olderThanDays: number | null
): Promise<StorageCleanupResult> {
  return invoke<StorageCleanupResult>('delete_history_tasks', { olderThanDays })
}

export async function openExternalUrl(url: string): Promise<void> {
  if (isTauriRuntime()) {
    await openUrl(url)
    return
  }
  if (typeof window !== 'undefined') {
    window.open(url, '_blank', 'noopener,noreferrer')
  }
}

export function getDiagnosticLogText(): Promise<string> {
  return invoke<string>('get_diagnostic_log_text')
}

export function openLogDirectory(): Promise<void> {
  return invoke<void>('open_log_directory')
}

// ---------------------------------------------------------------------------
// Tauri v2 Events
// ---------------------------------------------------------------------------

export interface DMailEventHandlers {
  onTaskUpdated: (task: MailTask) => void
  onEngineUpdated: (status: EngineStatus) => void
  onExitConfirmRequired: (payload: ExitConfirmPayload) => void
}

export function subscribeDMailEvents(handlers: DMailEventHandlers): () => void {
  let disposed = false
  const unlisteners: UnlistenFn[] = []

  const register = async () => {
    const registrations = await Promise.all([
      listen<MailTask>('dmail:task-updated', (event) => {
        if (!disposed) handlers.onTaskUpdated(event.payload)
      }),
      listen<EngineStatus>('dmail:engine-updated', (event) => {
        if (!disposed) handlers.onEngineUpdated(event.payload)
      }),
      listen<ExitConfirmPayload>('dmail:exit-confirm-required', (event) => {
        if (!disposed) handlers.onExitConfirmRequired(event.payload)
      }),
    ])

    if (disposed) {
      registrations.forEach((fn) => fn())
    } else {
      unlisteners.push(...registrations)
    }
  }

  register().catch((err) => {
    console.error('[DMail] Failed to subscribe Tauri events:', err)
  })

  return () => {
    disposed = true
    while (unlisteners.length > 0) {
      const fn = unlisteners.pop()
      fn?.()
    }
  }
}
