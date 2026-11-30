import * as React from 'react'

let currentPrivacyMode = false

/**
 * Read the latest privacy mode flag synchronously (safe inside async callbacks / toast handlers).
 */
export function isPrivacyModeEnabled(): boolean {
  return currentPrivacyMode
}

export interface PrivacyContextValue {
  privacyMode: boolean
  setPrivacyMode: (value: boolean) => void
  togglePrivacyMode: () => void
}

const PrivacyContext = React.createContext<PrivacyContextValue>({
  privacyMode: false,
  setPrivacyMode: () => {},
  togglePrivacyMode: () => {},
})

export function PrivacyProvider({ children }: { children: React.ReactNode }) {
  const [privacyMode, setPrivacyModeState] = React.useState(false)

  const setPrivacyMode = React.useCallback((value: boolean) => {
    currentPrivacyMode = value
    setPrivacyModeState(value)
  }, [])

  const togglePrivacyMode = React.useCallback(() => {
    setPrivacyModeState((prev) => {
      const next = !prev
      currentPrivacyMode = next
      return next
    })
  }, [])

  React.useEffect(() => {
    currentPrivacyMode = privacyMode
  }, [privacyMode])

  const value = React.useMemo<PrivacyContextValue>(
    () => ({
      privacyMode,
      setPrivacyMode,
      togglePrivacyMode,
    }),
    [privacyMode, setPrivacyMode, togglePrivacyMode]
  )

  return (
    <PrivacyContext.Provider value={value}>{children}</PrivacyContext.Provider>
  )
}

export function usePrivacy(): PrivacyContextValue {
  return React.useContext(PrivacyContext)
}

/**
 * Mask email prefix before "@" while preserving "@domain".
 * Non-email account identifiers without "@" are replaced entirely with "******".
 */
export function maskEmail(email?: string, enabled = true): string {
  if (!email) return ''
  if (!enabled) return email
  const trimmed = email.trim()
  if (!trimmed) return ''
  const atIndex = trimmed.lastIndexOf('@')
  if (atIndex > 0 && atIndex < trimmed.length - 1) {
    return `******@${trimmed.slice(atIndex + 1)}`
  }
  return '******'
}

/**
 * Mask display names / recipient labels completely without revealing initials.
 */
export function maskName(name?: string, enabled = true): string {
  if (!name) return ''
  if (!enabled) return name
  if (!name.trim()) return ''
  return '****'
}

/**
 * Mask all email-like substrings inside free-form text (Message-ID, SMTP command/response, failure/IMAP reasons).
 */
export function maskTextEmails(text?: string, enabled = true): string {
  if (!text) return ''
  if (!enabled) return text
  return text.replace(
    /([A-Za-z0-9._%+-]+)@([A-Za-z0-9.-]+)/g,
    '******@$2'
  )
}

/**
 * Mask email subject completely without revealing any original characters or meaning.
 */
export function maskSubject(subject?: string, enabled = true): string {
  if (!subject) return ''
  if (!enabled) return subject
  if (!subject.trim()) return ''
  return '******'
}

/**
 * Mask email body line-by-line while preserving blank-line paragraph rhythm.
 */
export function maskBody(body?: string, enabled = true): string {
  if (!body) return ''
  if (!enabled) return body
  if (!body.trim()) return ''
  return body
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map((line) => (line.trim() ? '****************' : ''))
    .join('\n')
}

const SAFE_MASK_FILE_EXTENSIONS = new Set([
  'jpg',
  'jpeg',
  'png',
  'webp',
  'gif',
  'bmp',
  'svg',
  'pdf',
  'doc',
  'docx',
  'xls',
  'xlsx',
  'ppt',
  'pptx',
  'txt',
  'md',
  'csv',
  'json',
  'zip',
  '7z',
  'rar',
  'tar',
  'gz',
  'mp3',
  'mp4',
])

/**
 * Mask attachment file name while keeping only common allowlisted extensions (e.g. "report.pdf" -> "****.pdf").
 * Files without an extension or with uncommon extensions are replaced completely with "******".
 */
export function maskFileName(fileName?: string, enabled = true): string {
  if (!fileName) return ''
  if (!enabled) return fileName
  const trimmed = fileName.trim()
  if (!trimmed) return ''
  const lastDot = trimmed.lastIndexOf('.')
  if (lastDot > 0 && lastDot < trimmed.length - 1) {
    const ext = trimmed.slice(lastDot + 1)
    if (SAFE_MASK_FILE_EXTENSIONS.has(ext.toLowerCase())) {
      return `****.${ext}`
    }
  }
  return '******'
}

/**
 * Visual-only blur for editable identity inputs when privacy mode is active and input is unfocused.
 * Keeps underlying input value untouched so saving forms never writes masked strings into storage.
 */
export const PRIVACY_INPUT_MASK_CLASS =
  'text-transparent [text-shadow:0_0_9px_hsl(var(--foreground)/0.85),0_0_14px_hsl(var(--foreground)/0.45)] focus:text-foreground focus:[text-shadow:none] transition-[color,text-shadow] duration-150'
