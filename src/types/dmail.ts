export type NavView = 'queue' | 'sent' | 'issues' | 'diagnostics' | 'settings'
export type SettingsTab = 'senders' | 'recipients' | 'appearance'

export interface WorkbenchFilter {
  issueStatus: 'all' | 'failed' | 'missed' | 'uncertain' | 'cancelled'
  deliveryMode: 'all' | SenderDeliveryMode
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

export type SenderDeliveryMode = 'directMx' | 'smtpRelay'
export type SmtpSecurity = 'ssl' | 'starttls' | 'none'

export type ImapSecurity = 'ssl' | 'starttls'
export type ImapTrackStatus =
  | 'not_configured'
  | 'polling'
  | 'found'
  | 'not_found'
  | 'error'

export type ThemeMode = 'system' | 'light' | 'dark'

export interface SenderRecord {
  id: string
  email: string
  displayName?: string
  isDefault: boolean
  deliveryMode: SenderDeliveryMode
  smtpHost?: string
  smtpPort?: number
  smtpSecurity: SmtpSecurity
  smtpUsername?: string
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
  deliveryMode: SenderDeliveryMode
  smtpHost?: string
  smtpPort?: number
  smtpSecurity: SmtpSecurity
  smtpUsername?: string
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
  directHost?: string
  directPort?: number
  allowInvalidTls: boolean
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
  directHost?: string
  directPort?: number
  allowInvalidTls: boolean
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

export interface MailTask {
  id: string
  mode: TaskMode
  status: TaskStatus
  senderId?: string
  senderEmail: string
  senderDisplayName?: string
  deliveryMode: SenderDeliveryMode
  smtpHost?: string
  smtpPort?: number
  smtpSecurity: SmtpSecurity
  smtpUsername?: string
  smtpAllowInvalidTls: boolean
  recipientEmail: string
  recipientLabel?: string
  directHost?: string
  directPort?: number
  allowInvalidTls: boolean
  subject: string
  body: string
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

export interface AppSettings {
  theme: ThemeMode
  closeToTray: boolean
  wakeLockEnabled: boolean
  desktopNotifications: boolean
  missedGraceSeconds: number
  autoCheckUpdates: boolean
}

export interface EngineStatus {
  ready: boolean
  mode: 'direct_mx'
  wakeLockActive: boolean
  scheduledCount: number
  sendingCount: number
  lastCheckedAt: number
  errorReason?: string
}

export interface NtpStatus {
  status: 'ok' | 'warning' | 'error'
  offsetMs?: number
  server?: string
  checkedAt: number
  errorReason?: string
}

export interface SmtpProbeStep {
  stage: 'mx' | 'tcp' | 'smtp'
  status: 'ok' | 'failed' | 'skipped'
  detail: string
  durationMs?: number
}

export interface SmtpProbeRecord {
  id: string
  targetEmail: string
  directHost?: string
  directPort?: number
  ok: boolean
  failedStage?: string
  summary: string
  totalMs: number
  steps: SmtpProbeStep[]
  checkedAt: number
}

export interface SmtpProbeInput {
  targetEmail: string
  directHost?: string
  directPort?: number
  allowInvalidTls?: boolean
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
  mode: TaskMode
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  timezone: string
  scheduledAt?: number
}

export interface UpdateTaskInput {
  senderEmail: string
  recipientEmail: string
  subject: string
  body: string
  timezone: string
  scheduledAt: number
}

export interface BootstrapState {
  engineStatus: EngineStatus
  ntpStatus: NtpStatus
  settings: AppSettings
  senders: SenderRecord[]
  recipients: RecipientRecord[]
  tasks: MailTask[]
  probeHistory: SmtpProbeRecord[]
}

export interface ExitConfirmPayload {
  scheduledCount: number
  sendingCount: number
}

export interface ComposeRequest {
  mode: 'create' | 'edit' | 'copy'
  task?: MailTask
}

export interface RecipientSheetIntent {
  recipientId?: string
  prefillEmail?: string
  forceEnableImap?: boolean
  returnToTaskId?: string
}
