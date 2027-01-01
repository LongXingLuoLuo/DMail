import type {
  ImapSecurity,
  MailTask,
  SmtpSecurity,
  SmtpTranscriptEntry,
  TaskStatus,
} from '@/types/dmail'

export const EMAIL_REGEX = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/

export const MAX_ATTACHMENT_COUNT = 10
export const MAX_TOTAL_ATTACHMENT_BYTES = 25 * 1024 * 1024

const COMPRESSIBLE_IMAGE_EXT_RE = /\.(jpe?g|png|webp|bmp)$/i

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B'
  if (bytes < 1024) return `${Math.round(bytes)} B`
  if (bytes < 1024 * 1024) {
    const kb = bytes / 1024
    return kb >= 10 ? `${Math.round(kb)} KB` : `${kb.toFixed(1).replace(/\.0$/, '')} KB`
  }
  const mb = bytes / (1024 * 1024)
  return `${mb.toFixed(1).replace(/\.0$/, '')} MB`
}

export function isCompressibleImageName(fileName: string): boolean {
  return COMPRESSIBLE_IMAGE_EXT_RE.test(fileName.trim())
}

export function isValidEmail(email: string): boolean {
  return EMAIL_REGEX.test(email.trim())
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase()
}

export function getLocalTimezoneLabel(): string {
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone || 'Asia/Shanghai'
  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offsetMin)
  const hh = String(Math.floor(absMin / 60)).padStart(2, '0')
  const mm = String(absMin % 60).padStart(2, '0')
  return `UTC${sign}${hh}:${mm} (${tz})`
}

export function getShortOffsetLabel(): string {
  const offsetMin = -new Date().getTimezoneOffset()
  const sign = offsetMin >= 0 ? '+' : '-'
  const absMin = Math.abs(offsetMin)
  const hh = String(Math.floor(absMin / 60)).padStart(2, '0')
  const mm = String(absMin % 60).padStart(2, '0')
  return mm === '00' ? `UTC${sign}${hh}` : `UTC${sign}${hh}:${mm}`
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function pad3(n: number): string {
  return String(n).padStart(3, '0')
}

/** 精确到毫秒：YYYY-MM-DD HH:mm:ss.SSS */
export function formatDateTimeMs(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(d.getMilliseconds())}`
}

/** 严格秒级（供 IMAP INTERNALDATE 使用）：YYYY-MM-DD HH:mm:ss */
export function formatDateTimeSec(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())} ${pad2(
    d.getHours()
  )}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function formatClockHMS(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

export function formatDatePart(ts: number): string {
  const d = new Date(ts)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function formatTimeMsPart(ts: number): string {
  const d = new Date(ts)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}.${pad3(
    d.getMilliseconds()
  )}`
}

export function parseDateAndTimeMs(dateStr: string, timeMsStr: string): number | null {
  const dm = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr.trim())
  const tm = /^(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/.exec(timeMsStr.trim())
  if (!dm || !tm) return null
  const year = Number(dm[1])
  const month = Number(dm[2])
  const day = Number(dm[3])
  const hour = Number(tm[1])
  const minute = Number(tm[2])
  const second = Number(tm[3])
  const ms = Number((tm[4] ?? '000').padEnd(3, '0'))
  if (
    month < 1 ||
    month > 12 ||
    day < 1 ||
    day > 31 ||
    hour > 23 ||
    minute > 59 ||
    second > 59
  ) {
    return null
  }
  const d = new Date(year, month - 1, day, hour, minute, second, ms)
  if (Number.isNaN(d.getTime())) return null
  return d.getTime()
}

export function formatCountdown(diffMs: number): string {
  if (diffMs <= 0) return '00:00:00.0'
  const totalSec = Math.floor(diffMs / 1000)
  const days = Math.floor(totalSec / 86400)
  const hours = Math.floor((totalSec % 86400) / 3600)
  const minutes = Math.floor((totalSec % 3600) / 60)
  const seconds = totalSec % 60
  if (days > 0) {
    return `${days}d ${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
  }
  if (totalSec < 60) {
    const tenths = Math.floor((diffMs % 1000) / 100)
    return `00:00:${pad2(seconds)}.${tenths}`
  }
  return `${pad2(hours)}:${pad2(minutes)}:${pad2(seconds)}`
}

export function formatSignedMs(ms: number): string {
  const sign = ms >= 0 ? '+' : ''
  return `${sign}${ms} ms`
}

export function formatSignedSec(sec: number): string {
  const sign = sec >= 0 ? '+' : ''
  return `${sign}${sec} s`
}

export function getTaskBaseTimestamp(task: MailTask): number {
  return task.scheduledAt ?? task.createdAt
}

export function getTaskTriggerDriftMs(task: MailTask): number | undefined {
  if (
    task.mode === 'scheduled' &&
    typeof task.scheduledAt === 'number' &&
    typeof task.startedAt === 'number'
  ) {
    return task.startedAt - task.scheduledAt
  }
  return undefined
}

export function getTaskSmtpDurationMs(task: MailTask): number | undefined {
  if (
    typeof task.smtpAcceptedAt === 'number' &&
    typeof task.startedAt === 'number'
  ) {
    return Math.max(0, task.smtpAcceptedAt - task.startedAt)
  }
  if (task.smtpTranscript.length > 0) {
    return task.smtpTranscript.reduce((sum, item) => sum + item.durationMs, 0)
  }
  return undefined
}

export function getTaskArrivalDriftSec(task: MailTask): number | undefined {
  if (task.imapStatus !== 'found' || typeof task.imapReceivedAt !== 'number') {
    return undefined
  }
  const baseSec = Math.floor(getTaskBaseTimestamp(task) / 1000)
  const receivedSec = Math.floor(task.imapReceivedAt / 1000)
  return receivedSec - baseSec
}

export function formatImapSecurityLabel(security: ImapSecurity): string {
  return security === 'ssl' ? 'SSL/TLS' : 'STARTTLS'
}

const SMTP_STAGE_LABELS: Record<string, string> = {
  preconnect: '提前建连预热',
  tcp: 'TCP 建连',
  tls: 'TLS 加密握手',
  greeting: '服务器欢迎语',
  ehlo: 'EHLO 握手',
  starttls: 'STARTTLS 升级',
  auth: 'SMTP 身份认证',
  mail_from: '发件人声明 (MAIL FROM)',
  rcpt_to: '收件人校验 (RCPT TO)',
  size: '大小限制检查 (SIZE)',
  attachment: '附件快照读取',
  data: '邮件内容传输 (DATA)',
  data_ack: '投递受理确认',
  quit: '结束会话 (QUIT)',
}

export function formatSmtpStageLabel(stage?: string): string {
  if (!stage) return ''
  const key = stage.trim().toLowerCase()
  return SMTP_STAGE_LABELS[key] ?? stage
}

export function wasSmtpPreconnected(transcript: SmtpTranscriptEntry[]): boolean {
  for (let i = transcript.length - 1; i >= 0; i -= 1) {
    const entry = transcript[i]
    if (entry.stage.trim().toLowerCase() === 'preconnect') {
      return entry.ok
    }
  }
  return false
}

function firstTrimmedLine(text?: string): string | undefined {
  if (!text) return undefined
  const line = text.split(/\r?\n/)[0]?.trim()
  return line || undefined
}

export function getSmtpAckResponse(
  transcript: SmtpTranscriptEntry[]
): string | undefined {
  for (let i = transcript.length - 1; i >= 0; i -= 1) {
    const entry = transcript[i]
    if (entry.stage.trim().toLowerCase() === 'data_ack' && entry.ok) {
      const line = firstTrimmedLine(entry.response)
      if (line) return line
    }
  }
  for (let i = transcript.length - 1; i >= 0; i -= 1) {
    const entry = transcript[i]
    if (entry.stage.trim().toLowerCase() !== 'quit') {
      const line = firstTrimmedLine(entry.response)
      if (line) return line
    }
  }
  return undefined
}

export function summarizeSmtpTiming(
  transcript: SmtpTranscriptEntry[]
): { connectMs: number; authMs: number; deliverMs: number } | null {
  if (transcript.length === 0) return null
  let connectMs = 0
  let authMs = 0
  let deliverMs = 0
  for (const entry of transcript) {
    const stage = entry.stage.trim().toLowerCase()
    const ms = Number.isFinite(entry.durationMs) ? Math.max(0, entry.durationMs) : 0
    if (
      stage === 'tcp' ||
      stage === 'tls' ||
      stage === 'greeting' ||
      stage === 'ehlo' ||
      stage === 'starttls'
    ) {
      connectMs += ms
    } else if (stage === 'auth') {
      authMs += ms
    } else if (
      stage === 'mail_from' ||
      stage === 'rcpt_to' ||
      stage === 'data' ||
      stage === 'data_ack'
    ) {
      deliverMs += ms
    }
  }
  return { connectMs, authMs, deliverMs }
}

export function formatImapFolderLabel(folder?: string): string {
  const raw = folder?.trim()
  if (!raw) return ''
  const lower = raw.toLowerCase()
  if (lower === 'inbox') return '收件箱 (INBOX)'
  if (raw === '&V4NXPpCuTvY-') return '垃圾邮件'
  if (
    lower === 'junk' ||
    lower === 'spam' ||
    lower === 'junk e-mail' ||
    lower === '[gmail]/spam'
  ) {
    return `垃圾邮件 (${raw})`
  }
  return raw
}

export function formatSmtpSecurityLabel(security: SmtpSecurity): string {
  if (security === 'ssl') return 'SSL/TLS'
  if (security === 'starttls') return 'STARTTLS'
  return '无加密'
}

export function getDefaultSmtpPort(security: SmtpSecurity): number {
  if (security === 'ssl') return 465
  if (security === 'starttls') return 587
  return 25
}

export function formatSmtpEndpoint(
  host?: string,
  port?: number,
  security?: SmtpSecurity
): string | null {
  const trimmed = host?.trim()
  if (!trimmed) return null
  const resolvedPort = port ?? (security ? getDefaultSmtpPort(security) : 465)
  if (!security) return `${trimmed}:${resolvedPort}`
  return `${trimmed}:${resolvedPort} · ${formatSmtpSecurityLabel(security)}`
}

export interface SmtpProviderPreset {
  id: string
  label: string
  host: string
  port: number
  security: SmtpSecurity
  fixedUsername?: string
}

const DOMAIN_SMTP_PRESETS: Record<string, SmtpProviderPreset> = {
  'qq.com': {
    id: 'qq',
    label: 'QQ 邮箱',
    host: 'smtp.qq.com',
    port: 465,
    security: 'ssl',
  },
  'foxmail.com': {
    id: 'foxmail',
    label: 'Foxmail (QQ)',
    host: 'smtp.qq.com',
    port: 465,
    security: 'ssl',
  },
  '163.com': {
    id: '163',
    label: '网易 163 邮箱',
    host: 'smtp.163.com',
    port: 465,
    security: 'ssl',
  },
  '126.com': {
    id: '126',
    label: '网易 126 邮箱',
    host: 'smtp.126.com',
    port: 465,
    security: 'ssl',
  },
  'yeah.net': {
    id: 'yeah',
    label: '网易 Yeah 邮箱',
    host: 'smtp.yeah.net',
    port: 465,
    security: 'ssl',
  },
  'gmail.com': {
    id: 'gmail',
    label: 'Gmail',
    host: 'smtp.gmail.com',
    port: 465,
    security: 'ssl',
  },
  'outlook.com': {
    id: 'outlook',
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    security: 'starttls',
  },
  'hotmail.com': {
    id: 'hotmail',
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    security: 'starttls',
  },
  'live.com': {
    id: 'live',
    label: 'Outlook / Microsoft 365',
    host: 'smtp.office365.com',
    port: 587,
    security: 'starttls',
  },
  'aliyun.com': {
    id: 'aliyun',
    label: '阿里邮箱',
    host: 'smtp.aliyun.com',
    port: 465,
    security: 'ssl',
  },
  'sina.com': {
    id: 'sina',
    label: '新浪邮箱',
    host: 'smtp.sina.com',
    port: 465,
    security: 'ssl',
  },
  'sina.cn': {
    id: 'sina-cn',
    label: '新浪邮箱',
    host: 'smtp.sina.com',
    port: 465,
    security: 'ssl',
  },
  'icloud.com': {
    id: 'icloud',
    label: 'iCloud 邮箱',
    host: 'smtp.mail.me.com',
    port: 587,
    security: 'starttls',
  },
  'me.com': {
    id: 'me',
    label: 'iCloud 邮箱',
    host: 'smtp.mail.me.com',
    port: 587,
    security: 'starttls',
  },
}

export function getSmtpPresetForEmail(email: string): SmtpProviderPreset | null {
  const at = email.trim().toLowerCase().lastIndexOf('@')
  if (at < 0) return null
  const domain = email.trim().toLowerCase().slice(at + 1)
  return DOMAIN_SMTP_PRESETS[domain] ?? null
}

export interface ImapPreset {
  provider: string
  host: string
  port: number
  security: ImapSecurity
}

const DOMAIN_IMAP_PRESETS: Record<string, ImapPreset> = {
  'qq.com': {
    provider: 'QQ 邮箱',
    host: 'imap.qq.com',
    port: 993,
    security: 'ssl',
  },
  'foxmail.com': {
    provider: 'Foxmail (QQ)',
    host: 'imap.qq.com',
    port: 993,
    security: 'ssl',
  },
  '163.com': {
    provider: '网易 163 邮箱',
    host: 'imap.163.com',
    port: 993,
    security: 'ssl',
  },
  '126.com': {
    provider: '网易 126 邮箱',
    host: 'imap.126.com',
    port: 993,
    security: 'ssl',
  },
  'gmail.com': {
    provider: 'Gmail',
    host: 'imap.gmail.com',
    port: 993,
    security: 'ssl',
  },
  'outlook.com': {
    provider: 'Outlook / Microsoft 365',
    host: 'outlook.office365.com',
    port: 993,
    security: 'ssl',
  },
  'hotmail.com': {
    provider: 'Hotmail / Microsoft 365',
    host: 'outlook.office365.com',
    port: 993,
    security: 'ssl',
  },
  'aliyun.com': {
    provider: '阿里邮箱',
    host: 'imap.aliyun.com',
    port: 993,
    security: 'ssl',
  },
  'yeah.net': {
    provider: '网易 Yeah 邮箱',
    host: 'imap.yeah.net',
    port: 993,
    security: 'ssl',
  },
  'live.com': {
    provider: 'Outlook / Microsoft 365',
    host: 'outlook.office365.com',
    port: 993,
    security: 'ssl',
  },
  'sina.com': {
    provider: '新浪邮箱',
    host: 'imap.sina.com',
    port: 993,
    security: 'ssl',
  },
  'sina.cn': {
    provider: '新浪邮箱',
    host: 'imap.sina.com',
    port: 993,
    security: 'ssl',
  },
  'icloud.com': {
    provider: 'iCloud 邮箱',
    host: 'imap.mail.me.com',
    port: 993,
    security: 'ssl',
  },
  'me.com': {
    provider: 'iCloud 邮箱',
    host: 'imap.mail.me.com',
    port: 993,
    security: 'ssl',
  },
}

export function getImapPresetForEmail(email: string): ImapPreset | null {
  const at = email.trim().toLowerCase().lastIndexOf('@')
  if (at < 0) return null
  const domain = email.trim().toLowerCase().slice(at + 1)
  return DOMAIN_IMAP_PRESETS[domain] ?? null
}

export function countBodyChars(body: string): number {
  return Array.from(body.replace(/\r?\n/g, '')).length
}

export const STATUS_META: Record<
  TaskStatus,
  {
    label: string
    dotClass: string
    badgeVariant:
      | 'cobalt'
      | 'success'
      | 'warning'
      | 'orange'
      | 'destructive'
      | 'neutral'
      | 'secondary'
  }
> = {
  scheduled: { label: '待发送', dotClass: 'bg-cobalt', badgeVariant: 'cobalt' },
  sending: { label: '发送中', dotClass: 'bg-cobalt animate-pulse', badgeVariant: 'cobalt' },
  accepted: { label: '已接受', dotClass: 'bg-emerald-500', badgeVariant: 'success' },
  missed: { label: '已错过', dotClass: 'bg-amber-500', badgeVariant: 'warning' },
  uncertain: { label: '结果待确认', dotClass: 'bg-orange-500', badgeVariant: 'orange' },
  failed: { label: '发送失败', dotClass: 'bg-red-500', badgeVariant: 'destructive' },
  cancelled: { label: '已取消', dotClass: 'bg-zinc-400 dark:bg-zinc-500', badgeVariant: 'neutral' },
}
