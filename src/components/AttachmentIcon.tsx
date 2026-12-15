import * as React from 'react'
import {
  File,
  FileArchive,
  FileAudio,
  FileCode2,
  FileSpreadsheet,
  FileText,
  FileVideo,
  Image as ImageIcon,
  Presentation,
  type LucideIcon,
} from 'lucide-react'
import { getAttachmentThumbnail } from '@/lib/backend'
import { usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { AttachmentThumbnailSource } from '@/types/dmail'

export type AttachmentVisualKind =
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'presentation'
  | 'image'
  | 'archive'
  | 'video'
  | 'audio'
  | 'code'
  | 'file'

export interface AttachmentIconProps {
  fileName: string
  mimeType: string
  size?: 'sm' | 'compact' | 'md'
  thumbnailSource?: AttachmentThumbnailSource | null
  disableThumbnail?: boolean
  className?: string
}

interface AttachmentVisualSpec {
  icon: LucideIcon
  toneClassName: string
}

const ATTACHMENT_VISUAL_SPECS: Record<AttachmentVisualKind, AttachmentVisualSpec> = {
  pdf: {
    icon: FileText,
    toneClassName: 'bg-rose-500/10 text-rose-600 dark:bg-rose-400/15 dark:text-rose-400',
  },
  document: {
    icon: FileText,
    toneClassName: 'bg-blue-500/10 text-blue-600 dark:bg-blue-400/15 dark:text-blue-400',
  },
  spreadsheet: {
    icon: FileSpreadsheet,
    toneClassName:
      'bg-emerald-500/10 text-emerald-600 dark:bg-emerald-400/15 dark:text-emerald-400',
  },
  presentation: {
    icon: Presentation,
    toneClassName:
      'bg-orange-500/10 text-orange-600 dark:bg-orange-400/15 dark:text-orange-400',
  },
  image: {
    icon: ImageIcon,
    toneClassName: 'bg-sky-500/10 text-sky-600 dark:bg-sky-400/15 dark:text-sky-400',
  },
  archive: {
    icon: FileArchive,
    toneClassName: 'bg-amber-500/10 text-amber-600 dark:bg-amber-400/15 dark:text-amber-400',
  },
  video: {
    icon: FileVideo,
    toneClassName:
      'bg-violet-500/10 text-violet-600 dark:bg-violet-400/15 dark:text-violet-400',
  },
  audio: {
    icon: FileAudio,
    toneClassName: 'bg-pink-500/10 text-pink-600 dark:bg-pink-400/15 dark:text-pink-400',
  },
  code: {
    icon: FileCode2,
    toneClassName: 'bg-slate-500/10 text-slate-600 dark:bg-slate-400/15 dark:text-slate-300',
  },
  file: {
    icon: File,
    toneClassName: 'bg-zinc-500/10 text-zinc-600 dark:bg-zinc-400/15 dark:text-zinc-400',
  },
}

const SIZE_SPECS = {
  sm: {
    containerClassName: 'h-5 w-5 rounded-[5px]',
    iconClassName: 'h-3 w-3',
    maxEdge: 64,
  },
  compact: {
    containerClassName: 'h-7 w-7 rounded-[6px]',
    iconClassName: 'h-3.5 w-3.5',
    maxEdge: 84,
  },
  md: {
    containerClassName: 'h-8 w-8 rounded-[7px]',
    iconClassName: 'h-4 w-4',
    maxEdge: 96,
  },
} as const

const EXTENSION_KIND_MAP: Record<string, AttachmentVisualKind> = {
  // pdf
  pdf: 'pdf',
  // document
  doc: 'document',
  docx: 'document',
  rtf: 'document',
  odt: 'document',
  pages: 'document',
  // spreadsheet
  xls: 'spreadsheet',
  xlsx: 'spreadsheet',
  csv: 'spreadsheet',
  ods: 'spreadsheet',
  numbers: 'spreadsheet',
  // presentation
  ppt: 'presentation',
  pptx: 'presentation',
  key: 'presentation',
  odp: 'presentation',
  // image
  png: 'image',
  jpg: 'image',
  jpeg: 'image',
  webp: 'image',
  bmp: 'image',
  gif: 'image',
  svg: 'image',
  ico: 'image',
  heic: 'image',
  avif: 'image',
  // archive
  zip: 'archive',
  rar: 'archive',
  '7z': 'archive',
  tar: 'archive',
  gz: 'archive',
  bz2: 'archive',
  xz: 'archive',
  tgz: 'archive',
  // video
  mp4: 'video',
  mov: 'video',
  mkv: 'video',
  webm: 'video',
  avi: 'video',
  wmv: 'video',
  flv: 'video',
  m4v: 'video',
  // audio
  mp3: 'audio',
  wav: 'audio',
  flac: 'audio',
  m4a: 'audio',
  ogg: 'audio',
  aac: 'audio',
  wma: 'audio',
  // code / plain text
  txt: 'code',
  md: 'code',
  json: 'code',
  xml: 'code',
  yaml: 'code',
  yml: 'code',
  toml: 'code',
  ini: 'code',
  log: 'code',
  js: 'code',
  ts: 'code',
  tsx: 'code',
  jsx: 'code',
  py: 'code',
  rs: 'code',
  go: 'code',
  java: 'code',
  c: 'code',
  cpp: 'code',
  h: 'code',
  css: 'code',
  html: 'code',
  sql: 'code',
  sh: 'code',
  ps1: 'code',
}

const DECODABLE_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp'])
const PREVIEWABLE_IMAGE_EXTENSIONS = new Set(['jpg', 'jpeg', 'png', 'webp', 'bmp', 'gif'])
const PREVIEWABLE_IMAGE_MIMES = new Set([
  'image/jpeg',
  'image/jpg',
  'image/png',
  'image/webp',
  'image/bmp',
  'image/gif',
])
const NON_DECODABLE_IMAGE_EXTENSIONS = new Set(['svg', 'ico'])

/**
 * Determine whether an attachment should open in the in-app image preview dialog.
 * Strictly allows common raster formats (incl. GIF) and excludes SVG/ICO/HEIC/TIFF/etc.
 */
export function isPreviewableImageAttachment(
  fileName: string,
  mimeType: string
): boolean {
  const ext = extractFileExtension(fileName)
  const mime = normalizeMimeType(mimeType)

  if (ext) {
    return PREVIEWABLE_IMAGE_EXTENSIONS.has(ext)
  }
  return PREVIEWABLE_IMAGE_MIMES.has(mime)
}

function extractFileExtension(fileName: string): string {
  const trimmed = fileName.trim()
  if (!trimmed) return ''
  const baseName = trimmed.slice(Math.max(trimmed.lastIndexOf('/'), trimmed.lastIndexOf('\\')) + 1)
  const lastDot = baseName.lastIndexOf('.')
  if (lastDot <= 0 || lastDot >= baseName.length - 1) return ''
  return baseName.slice(lastDot + 1).toLowerCase()
}

function normalizeMimeType(mimeType: string): string {
  return mimeType.split(';', 1)[0]?.trim().toLowerCase() ?? ''
}

/**
 * Classify attachment visual category using extension-first strategy with MIME fallback.
 */
export function classifyAttachment(
  fileName: string,
  mimeType: string
): AttachmentVisualKind {
  const ext = extractFileExtension(fileName)
  if (ext && Object.prototype.hasOwnProperty.call(EXTENSION_KIND_MAP, ext)) {
    return EXTENSION_KIND_MAP[ext]
  }

  const mime = normalizeMimeType(mimeType)
  if (!mime) return 'file'

  if (mime === 'application/pdf') return 'pdf'

  if (
    mime === 'application/msword' ||
    mime === 'application/rtf' ||
    mime === 'text/rtf' ||
    mime === 'application/vnd.oasis.opendocument.text' ||
    mime.includes('wordprocessingml') ||
    mime.includes('msword') ||
    mime.includes('word')
  ) {
    return 'document'
  }

  if (
    mime === 'text/csv' ||
    mime === 'application/csv' ||
    mime === 'application/vnd.ms-excel' ||
    mime === 'application/vnd.oasis.opendocument.spreadsheet' ||
    mime.includes('spreadsheetml') ||
    mime.includes('spreadsheet') ||
    mime.includes('excel')
  ) {
    return 'spreadsheet'
  }

  if (
    mime === 'application/vnd.ms-powerpoint' ||
    mime === 'application/vnd.oasis.opendocument.presentation' ||
    mime.includes('presentationml') ||
    mime.includes('presentation') ||
    mime.includes('powerpoint')
  ) {
    return 'presentation'
  }

  if (mime.startsWith('image/')) return 'image'

  if (
    mime === 'application/zip' ||
    mime === 'application/x-zip-compressed' ||
    mime === 'application/x-rar-compressed' ||
    mime === 'application/vnd.rar' ||
    mime === 'application/x-7z-compressed' ||
    mime === 'application/x-tar' ||
    mime === 'application/gzip' ||
    mime === 'application/x-gzip' ||
    mime === 'application/x-bzip2' ||
    mime === 'application/x-xz' ||
    mime.includes('archive') ||
    mime.includes('zip') ||
    mime.includes('rar') ||
    mime.includes('gzip')
  ) {
    return 'archive'
  }

  if (mime.startsWith('video/')) return 'video'
  if (mime.startsWith('audio/')) return 'audio'

  if (
    mime.startsWith('text/') ||
    mime === 'application/json' ||
    mime === 'application/xml' ||
    mime.endsWith('+json') ||
    mime.endsWith('+xml')
  ) {
    return 'code'
  }

  return 'file'
}

function isThumbnailSupportedImage(fileName: string, mimeType: string): boolean {
  const ext = extractFileExtension(fileName)
  const mime = normalizeMimeType(mimeType)

  if (ext && NON_DECODABLE_IMAGE_EXTENSIONS.has(ext)) {
    return false
  }
  if (
    mime === 'image/svg+xml' ||
    mime === 'image/x-icon' ||
    mime === 'image/vnd.microsoft.icon' ||
    mime === 'image/ico'
  ) {
    return false
  }
  if (ext && DECODABLE_IMAGE_EXTENSIONS.has(ext)) {
    return true
  }
  return mime.startsWith('image/')
}

/**
 * Format attachment display name with middle ellipsis while preserving file extension.
 */
export function formatAttachmentDisplayName(fileName: string, maxLength = 28): string {
  const trimmed = fileName.trim()
  if (!trimmed) return ''

  const chars = Array.from(trimmed)
  if (maxLength <= 0 || chars.length <= maxLength) {
    return trimmed
  }
  if (maxLength <= 3) {
    return chars.slice(0, maxLength).join('')
  }

  const lastDot = chars.lastIndexOf('.')
  const hasReasonableExt =
    lastDot > 0 && lastDot < chars.length - 1 && chars.length - lastDot <= 13

  if (hasReasonableExt) {
    const extWithDot = chars.slice(lastDot)
    const stem = chars.slice(0, lastDot)
    const availableStem = maxLength - extWithDot.length - 1

    if (availableStem >= 4) {
      const headLen = Math.ceil(availableStem * 0.65)
      const tailLen = availableStem - headLen
      return `${stem.slice(0, headLen).join('')}…${stem.slice(stem.length - tailLen).join('')}${extWithDot.join('')}`
    }
    if (availableStem >= 1) {
      return `${stem.slice(0, availableStem).join('')}…${extWithDot.join('')}`
    }
  }

  const available = maxLength - 1
  const headLen = Math.ceil(available * 0.65)
  const tailLen = available - headLen
  return `${chars.slice(0, headLen).join('')}…${chars.slice(chars.length - tailLen).join('')}`
}

export interface AttachmentFileNameProps {
  fileName: string
  className?: string
}

/**
 * Render an attachment file name that fills available width and truncates the stem
 * while keeping a reasonable file extension intact.
 */
export function AttachmentFileName({ fileName, className }: AttachmentFileNameProps) {
  const len = fileName.length
  const lastDot = fileName.lastIndexOf('.')
  const shouldSplit = lastDot > 0 && lastDot < len - 1 && len - lastDot <= 13

  if (!shouldSplit) {
    return (
      <span className={cn('flex min-w-0 items-baseline', className)}>
        <span className="min-w-0 truncate">{fileName}</span>
      </span>
    )
  }

  const stem = fileName.slice(0, lastDot)
  const ext = fileName.slice(lastDot)

  return (
    <span className={cn('flex min-w-0 items-baseline', className)}>
      <span className="min-w-0 truncate">{stem}</span>
      <span className="shrink-0">{ext}</span>
    </span>
  )
}

/**
 * Calculate percentage saved after compression (clamped to at least 1% when smaller).
 */
export function formatCompressionSavedPercent(
  originalSizeBytes: number,
  sizeBytes: number
): number {
  if (originalSizeBytes <= 0 || sizeBytes >= originalSizeBytes) {
    return 0
  }
  return Math.max(1, Math.round(((originalSizeBytes - sizeBytes) / originalSizeBytes) * 100))
}

export interface AttachmentCompressionBadgeProps {
  percent: number
  className?: string
}

/**
 * Compact emerald compression reduction pill (e.g. "↓42%").
 */
export function AttachmentCompressionBadge({
  percent,
  className,
}: AttachmentCompressionBadgeProps) {
  if (percent <= 0) return null

  return (
    <span
      className={cn(
        'inline-flex shrink-0 items-center rounded px-1 py-px text-[10px] font-medium leading-tight tabular-nums bg-emerald-500/10 text-emerald-700 dark:bg-emerald-400/15 dark:text-emerald-300',
        className
      )}
    >
      ↓{percent}%
    </span>
  )
}

// ---------------------------------------------------------------------------
// Module-level lightweight thumbnail cache & in-flight deduplication
// ---------------------------------------------------------------------------

const MAX_THUMBNAIL_CACHE_ENTRIES = 256
const thumbnailCache = new Map<string, string | null>()
const inFlightThumbnails = new Map<string, Promise<string | null>>()

function buildThumbnailCacheKey(
  source: AttachmentThumbnailSource,
  maxEdge: number
): string {
  switch (source.kind) {
    case 'task':
      return `task:${source.taskId}:${source.attachmentId}:${maxEdge}`
    case 'draft':
      return `draft:${source.draftId}:${source.attachmentId}:${maxEdge}`
    case 'staged':
      return `staged:${source.stagedToken}:${maxEdge}`
    case 'localPath':
      return `localPath:${source.sourcePath}:${maxEdge}`
  }
}

function readCachedThumbnail(key: string): string | null | undefined {
  if (!thumbnailCache.has(key)) return undefined
  const value = thumbnailCache.get(key) ?? null
  // Touch entry for lightweight LRU ordering
  thumbnailCache.delete(key)
  thumbnailCache.set(key, value)
  return value
}

function writeCachedThumbnail(key: string, value: string | null): void {
  if (thumbnailCache.has(key)) {
    thumbnailCache.delete(key)
  } else if (thumbnailCache.size >= MAX_THUMBNAIL_CACHE_ENTRIES) {
    const oldestKey = thumbnailCache.keys().next().value
    if (oldestKey !== undefined) {
      thumbnailCache.delete(oldestKey)
    }
  }
  thumbnailCache.set(key, value)
}

function loadAttachmentThumbnail(
  source: AttachmentThumbnailSource,
  maxEdge: number,
  cacheKey: string
): Promise<string | null> {
  const cached = readCachedThumbnail(cacheKey)
  if (cached !== undefined) {
    return Promise.resolve(cached)
  }

  const existing = inFlightThumbnails.get(cacheKey)
  if (existing) {
    return existing
  }

  const request = getAttachmentThumbnail(source, maxEdge)
    .then((result) => {
      const normalized = typeof result === 'string' && result.trim() ? result : null
      writeCachedThumbnail(cacheKey, normalized)
      return normalized
    })
    .catch(() => {
      writeCachedThumbnail(cacheKey, null)
      return null
    })
    .finally(() => {
      inFlightThumbnails.delete(cacheKey)
    })

  inFlightThumbnails.set(cacheKey, request)
  return request
}

export function AttachmentIcon({
  fileName,
  mimeType,
  size = 'md',
  thumbnailSource,
  disableThumbnail = false,
  className,
}: AttachmentIconProps) {
  const { privacyMode } = usePrivacy()
  const kind = classifyAttachment(fileName, mimeType)
  const sizeSpec = SIZE_SPECS[size]
  const visualSpec = ATTACHMENT_VISUAL_SPECS[kind]

  const thumbnailBlocked = privacyMode || disableThumbnail
  const canLoadThumbnail =
    !thumbnailBlocked &&
    kind === 'image' &&
    Boolean(thumbnailSource) &&
    isThumbnailSupportedImage(fileName, mimeType)

  const cacheKey =
    canLoadThumbnail && thumbnailSource
      ? buildThumbnailCacheKey(thumbnailSource, sizeSpec.maxEdge)
      : null

  const cachedUrl = cacheKey ? readCachedThumbnail(cacheKey) : undefined

  const [loadedEntry, setLoadedEntry] = React.useState<{
    key: string
    url: string | null
  } | null>(null)
  const [failedKey, setFailedKey] = React.useState<string | null>(null)

  React.useEffect(() => {
    if (!canLoadThumbnail || !thumbnailSource || !cacheKey) {
      return
    }
    if (readCachedThumbnail(cacheKey) !== undefined) {
      return
    }

    let cancelled = false
    loadAttachmentThumbnail(thumbnailSource, sizeSpec.maxEdge, cacheKey).then((url) => {
      if (!cancelled) {
        setLoadedEntry({ key: cacheKey, url })
      }
    })

    return () => {
      cancelled = true
    }
  }, [canLoadThumbnail, thumbnailSource, cacheKey, sizeSpec.maxEdge])

  const resolvedUrl =
    !thumbnailBlocked && cacheKey && failedKey !== cacheKey
      ? cachedUrl !== undefined
        ? cachedUrl
        : loadedEntry?.key === cacheKey
          ? loadedEntry.url
          : null
      : null

  if (resolvedUrl) {
    return (
      <span
        aria-hidden="true"
        className={cn(
          'inline-flex shrink-0 items-center justify-center overflow-hidden border border-black/[0.08] bg-white dark:border-white/[0.12] dark:bg-zinc-800',
          sizeSpec.containerClassName,
          className
        )}
      >
        <img
          src={resolvedUrl}
          alt=""
          draggable={false}
          className="h-full w-full object-cover"
          onError={() => {
            if (cacheKey) {
              writeCachedThumbnail(cacheKey, null)
              setFailedKey(cacheKey)
            }
          }}
        />
      </span>
    )
  }

  const IconComponent = visualSpec.icon

  return (
    <span
      aria-hidden="true"
      className={cn(
        'inline-flex shrink-0 items-center justify-center border border-black/[0.04] dark:border-white/[0.06]',
        sizeSpec.containerClassName,
        visualSpec.toneClassName,
        className
      )}
    >
      <IconComponent className={sizeSpec.iconClassName} />
    </span>
  )
}
