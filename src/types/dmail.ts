export type NavView = 'queue' | 'drafts' | 'sent' | 'issues' | 'senders' | 'recipients'
export type SettingsTab =
  | 'appearance'
  | 'runtime'
  | 'scheduling'
  | 'attachments'
  | 'shortcuts'
  | 'updates'

export interface AvailableUpdateSummary {
  version: string
  date?: string
  body?: string
}

export interface WorkbenchFilter {
  issueStatus: 'all' | 'failed' | 'missed' | 'uncertain' | 'cancelled'
  imapFilter: 'all' | 'found' | 'unverified'
}

export type TaskMode = 'scheduled' | 'immediate'
export type TaskStatus =
  | 'scheduled'
  | 'sending'
  | 'accepted'
  | 'missed'
  | 'uncertain'
  | 'failed'
  | 'cancelled'

export type SmtpSecurity = 'ssl' | 'starttls' | 'none'

export type ImapSecurity = 'ssl' | 'starttls'
export type ImapTrackStatus =
  | 'not_configured'
  | 'polling'
  | 'found'
  | 'not_found'
  | 'error'

export type ThemeMode = 'system' | 'light' | 'dark'
export type ThemePalette = 'default' | 'warm' | 'sage' | 'slate'

export interface SenderRecord {
  id: string
  email: string
  displayName?: string
  isDefault: boolean
  smtpHost: string
  smtpPort: number
  smtpSecurity: SmtpSecurity
  smtpUsername: string
  smtpAllowInvalidTls: boolean
  hasSmtpPassword: boolean
  createdAt: number
  updatedAt: number
}

export interface SenderInput {
  id?: string
  email: string
  displayName?: string
  isDefault: boolean
  smtpHost: string
  smtpPort: number
  smtpSecurity: SmtpSecurity
  smtpUsername: string
  smtpAllowInvalidTls: boolean
  smtpPassword?: string
}

export interface SenderSmtpTestInput {
  senderId?: string
  host: string
  port: number
  security: SmtpSecurity
  username: string
  password?: string
  allowInvalidTls: boolean
}

export interface SenderSmtpTestResult {
  ok: boolean
  message: string
  durationMs: number
  authMechanism?: string
}

export interface RecipientRecord {
  id: string
  email: string
  label?: string
  imapEnabled: boolean
  imapHost?: string
  imapPort?: number
  imapSecurity: ImapSecurity
  imapUsername?: string
  hasImapPassword: boolean
  createdAt: number
  updatedAt: number
}

export interface RecipientInput {
  id?: string
  email: string
  label?: string
  imapEnabled: boolean
  imapHost?: string
  imapPort?: number
  imapSecurity: ImapSecurity
  imapUsername?: string
  imapPassword?: string
}

export interface SmtpTranscriptEntry {
  stage: string
  command?: string
  response: string
  durationMs: number
  ok: boolean
}

export interface MailAttachment {
  id: string
  fileName: string
  originalFileName: string
  mimeType: string
  sizeBytes: number
  originalSizeBytes: number
  compressed: boolean
  storageKey: string
  purged?: boolean
  purgedAt?: number
}

export interface AttachmentInspectItem {
  sourcePath: string
  fileName: string
  originalFileName: string
  sizeBytes: number
  originalSizeBytes: number
  mimeType: string
  compressibleImage: boolean
  compressed: boolean
  stagedToken?: string
}

export type AttachmentInput =
  | { kind: 'localPath'; sourcePath: string }
  | { kind: 'staged'; stagedToken: string }
  | { kind: 'existing'; sourceTaskId: string; attachmentId: string }
  | { kind: 'existingDraft'; sourceDraftId: string; attachmentId: string }

export type AttachmentThumbnailSource =
  | { kind: 'task'; taskId: string; attachmentId: string }
  | { kind: 'draft'; draftId: string; attachmentId: string }
  | { kind: 'staged'; stagedToken: string }
  | { kind: 'localPath'; sourcePath: string }

export interface AttachmentPreviewPayload {
  dataUrl: string
  mimeType: string
  width?: number | null
  height?: number | null
}

export type DraftSourceKind = 'manual' | 'recovery'

export interface MailDraft {
  id: string
  senderId: string | null
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  mode: TaskMode
  scheduledAt?: number
  timezone: string
  attachments: MailAttachment[]
  compressImages?: boolean
  sourceKind: DraftSourceKind
  createdAt: number
  updatedAt: number
}

export interface SaveDraftInput {
  id?: string
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  mode: TaskMode
  scheduledAt?: number
  timezone: string
  attachments: AttachmentInput[]
  compressImages?: boolean
}

export interface MailTask {
  id: string
  mode: TaskMode
  status: TaskStatus
  senderId?: string
  senderEmail: string
  senderDisplayName?: string
  smtpHost: string
  smtpPort: number
  smtpSecurity: SmtpSecurity
  smtpUsername: string
  smtpAllowInvalidTls: boolean
  recipientEmail: string
  recipientLabel?: string
  subject: string
  body: string
  attachments?: MailAttachment[]
  messageId: string
  timezone: string
  scheduledAt?: number
  startedAt?: number
  smtpAcceptedAt?: number
  imapReceivedAt?: number
  imapFolder?: string
  imapStatus: ImapTrackStatus
  imapReason?: string
  clockJumpDetected: boolean
  clockJumpNote?: string
  failureStage?: string
  failureReason?: string
  smtpTranscript: SmtpTranscriptEntry[]
  createdAt: number
  updatedAt: number
}

export type QuickTimeRelativeUnit = 'seconds' | 'minutes' | 'hours' | 'days'

export type QuickTimeAnchor = 'daily' | 'weekday'

export type QuickTimePresetItem =
  | {
      id: string
      kind: 'relative'
      amount: number
      unit: QuickTimeRelativeUnit
    }
  | {
      id: string
      kind: 'clock'
      anchor: QuickTimeAnchor
      weekday?: number
      time: string
    }

export interface QuickTimePresetsConfig {
  items: QuickTimePresetItem[]
  showNextHour: boolean
  showZeroMs: boolean
  rememberLastScheduled: boolean
}

export interface AppSettings {
  theme: ThemeMode
  themePalette: ThemePalette
  autoStartEnabled: boolean
  closeToTray: boolean
  alwaysMinimizeToTray: boolean
  wakeLockEnabled: boolean
  desktopNotifications: boolean
  missedGraceSeconds: number
  smtpPreconnectEnabled: boolean
  smtpPreconnectLeadSeconds: number
  autoCheckUpdates: boolean
  imageCompressEnabled: boolean
  imageMaxDimension: number
  imageQuality: number
  autoPurgeAttachmentsEnabled: boolean
  autoPurgeAttachmentsDays: number
  quickTimePresets: QuickTimePresetsConfig
}

export interface LocalStorageSummary {
  totalAttachmentFiles: number
  totalAttachmentBytes: number
  protectedAttachmentBytes: number
  reclaimableAttachmentBytes: number
  terminalTaskCount: number
  matchingTaskCount: number
  matchingTasksWithAttachmentsCount: number
  matchingReclaimableBytes: number
  matchingPurgeableAttachmentCount: number
  databaseBytes?: number
  otherBytes?: number
}

export interface StorageCleanupResult {
  affectedTasks: number
  purgedAttachments: number
  removedFiles: number
  freedBytes: number
  skippedFiles?: number
}

export interface EngineStatus {
  ready: boolean
  mode: 'smtp_relay'
  wakeLockActive: boolean
  scheduledCount: number
  sendingCount: number
  lastCheckedAt: number
  errorReason?: string
}

export interface ImapTestInput {
  recipientId?: string
  host: string
  port: number
  security: ImapSecurity
  username: string
  password?: string
}

export interface ImapTestResult {
  ok: boolean
  message: string
  durationMs: number
  mailboxes: string[]
}

export interface CreateTaskInput {
  sourceDraftId?: string
  mode: TaskMode
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  timezone: string
  scheduledAt?: number
  attachments?: AttachmentInput[]
  compressImages?: boolean
}

export interface UpdateTaskInput {
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  timezone: string
  scheduledAt: number
  attachments?: AttachmentInput[]
  compressImages?: boolean
}

export interface BootstrapState {
  engineStatus: EngineStatus
  settings: AppSettings
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  tasks: MailTask[]
  drafts: MailDraft[]
  recoveredDraftIds: string[]
}

export interface ExitConfirmPayload {
  scheduledCount: number
  sendingCount: number
}

export interface ComposeRequest {
  mode: 'create' | 'edit' | 'copy' | 'draft'
  task?: MailTask
  draft?: MailDraft
}

export interface SenderSheetIntent {
  openCreate?: boolean
}
