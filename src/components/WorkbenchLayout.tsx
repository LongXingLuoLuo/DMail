import * as React from 'react'
import { Search, X } from 'lucide-react'
import { Input } from '@/components/ui/input'
import { cn } from '@/lib/utils'

const DEFAULT_LIST_WIDTH = 380
const MIN_LIST_WIDTH = 300
const MAX_LIST_WIDTH = 520
const MIN_NARROW_LIST_WIDTH = 280
const MIN_DETAIL_WIDTH = 380
export const SHOW_LIST_YEAR_THRESHOLD = 420

function readStoredListWidth(storageKey: string): number {
  try {
    const raw = window.localStorage.getItem(storageKey)
    if (!raw) return DEFAULT_LIST_WIDTH
    const parsed = Number(raw)
    if (!Number.isFinite(parsed)) return DEFAULT_LIST_WIDTH
    return Math.min(MAX_LIST_WIDTH, Math.max(MIN_LIST_WIDTH, Math.round(parsed)))
  } catch {
    return DEFAULT_LIST_WIDTH
  }
}

export function formatWorkbenchRowTime(ts: number, showYear: boolean): string {
  const date = new Date(ts)
  const yyyy = date.getFullYear()
  const mo = String(date.getMonth() + 1).padStart(2, '0')
  const dd = String(date.getDate()).padStart(2, '0')
  const hh = String(date.getHours()).padStart(2, '0')
  const mm = String(date.getMinutes()).padStart(2, '0')
  const ss = String(date.getSeconds()).padStart(2, '0')
  return showYear
    ? `${yyyy}-${mo}-${dd} ${hh}:${mm}:${ss}`
    : `${mo}-${dd} ${hh}:${mm}:${ss}`
}

export interface WorkbenchSplitLayoutProps {
  storageKey: string
  renderLeft: (ctx: {
    effectiveListWidth: number
    showListYear: boolean
  }) => React.ReactNode
  right: React.ReactNode
}

export function WorkbenchSplitLayout({
  storageKey,
  renderLeft,
  right,
}: WorkbenchSplitLayoutProps) {
  const splitContainerRef = React.useRef<HTMLDivElement>(null)
  const [containerWidth, setContainerWidth] = React.useState(0)
  const [listWidth, setListWidth] = React.useState<number>(() =>
    readStoredListWidth(storageKey)
  )
  const [isResizingList, setIsResizingList] = React.useState(false)
  const dragStateRef = React.useRef<{
    startX: number
    startWidth: number
    latestWidth: number
  } | null>(null)

  React.useEffect(() => {
    setListWidth(readStoredListWidth(storageKey))
  }, [storageKey])

  React.useEffect(() => {
    const el = splitContainerRef.current
    if (!el) return
    const updateWidth = () => {
      setContainerWidth(el.clientWidth)
    }
    updateWidth()
    if (typeof ResizeObserver === 'undefined') return
    const observer = new ResizeObserver((entries) => {
      const nextWidth = entries[0]?.contentRect.width ?? el.clientWidth
      setContainerWidth(nextWidth)
    })
    observer.observe(el)
    return () => observer.disconnect()
  }, [])

  const persistListWidth = React.useCallback(
    (nextWidth: number) => {
      try {
        window.localStorage.setItem(storageKey, String(Math.round(nextWidth)))
      } catch {
        // ignore storage errors
      }
    },
    [storageKey]
  )

  const maxAllowedListWidth =
    containerWidth > 0
      ? Math.min(
          MAX_LIST_WIDTH,
          Math.max(MIN_NARROW_LIST_WIDTH, containerWidth - MIN_DETAIL_WIDTH)
        )
      : MAX_LIST_WIDTH
  const effectiveListWidth =
    containerWidth > 0
      ? Math.min(
          listWidth,
          Math.max(MIN_NARROW_LIST_WIDTH, containerWidth - MIN_DETAIL_WIDTH)
        )
      : listWidth
  const showListYear = effectiveListWidth >= SHOW_LIST_YEAR_THRESHOLD

  const clampDraggedWidth = React.useCallback(
    (rawWidth: number) => {
      const minBound = Math.min(MIN_LIST_WIDTH, maxAllowedListWidth)
      return Math.min(
        maxAllowedListWidth,
        Math.max(minBound, Math.round(rawWidth))
      )
    },
    [maxAllowedListWidth]
  )

  const handleResizePointerDown = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.button !== 0) return
      e.preventDefault()
      e.currentTarget.setPointerCapture(e.pointerId)
      dragStateRef.current = {
        startX: e.clientX,
        startWidth: effectiveListWidth,
        latestWidth: effectiveListWidth,
      }
      setIsResizingList(true)
    },
    [effectiveListWidth]
  )

  const handleResizePointerMove = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current
      if (!drag) return
      const nextWidth = clampDraggedWidth(
        drag.startWidth + (e.clientX - drag.startX)
      )
      drag.latestWidth = nextWidth
      setListWidth(nextWidth)
    },
    [clampDraggedWidth]
  )

  const handleResizePointerUp = React.useCallback(
    (e: React.PointerEvent<HTMLDivElement>) => {
      const drag = dragStateRef.current
      if (!drag) return
      dragStateRef.current = null
      setIsResizingList(false)
      if (e.currentTarget.hasPointerCapture(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId)
      }
      const clampedToSavedRange = Math.min(
        MAX_LIST_WIDTH,
        Math.max(MIN_LIST_WIDTH, Math.round(drag.latestWidth))
      )
      persistListWidth(clampedToSavedRange)
    },
    [persistListWidth]
  )

  const handleResetListWidth = React.useCallback(() => {
    setListWidth(DEFAULT_LIST_WIDTH)
    persistListWidth(DEFAULT_LIST_WIDTH)
  }, [persistListWidth])

  const handleResizeKeyDown = React.useCallback(
    (e: React.KeyboardEvent<HTMLDivElement>) => {
      const step = e.shiftKey ? 32 : 16
      let nextWidth: number | null = null
      if (e.key === 'ArrowLeft') {
        nextWidth = clampDraggedWidth(effectiveListWidth - step)
      } else if (e.key === 'ArrowRight') {
        nextWidth = clampDraggedWidth(effectiveListWidth + step)
      } else if (e.key === 'Home') {
        nextWidth = clampDraggedWidth(MIN_LIST_WIDTH)
      } else if (e.key === 'End') {
        nextWidth = clampDraggedWidth(MAX_LIST_WIDTH)
      }
      if (nextWidth === null) return
      e.preventDefault()
      setListWidth(nextWidth)
      persistListWidth(
        Math.min(MAX_LIST_WIDTH, Math.max(MIN_LIST_WIDTH, Math.round(nextWidth)))
      )
    },
    [clampDraggedWidth, effectiveListWidth, persistListWidth]
  )

  return (
    <div
      ref={splitContainerRef}
      className="flex min-h-0 flex-1 overflow-hidden"
    >
      <div
        style={{ width: effectiveListWidth }}
        className="flex h-full shrink-0 min-w-0 flex-col bg-surface"
      >
        {renderLeft({ effectiveListWidth, showListYear })}
      </div>

      <div
        role="separator"
        aria-orientation="vertical"
        aria-label="调整列表宽度"
        aria-valuemin={MIN_LIST_WIDTH}
        aria-valuemax={MAX_LIST_WIDTH}
        aria-valuenow={Math.round(effectiveListWidth)}
        tabIndex={0}
        onPointerDown={handleResizePointerDown}
        onPointerMove={handleResizePointerMove}
        onPointerUp={handleResizePointerUp}
        onPointerCancel={handleResizePointerUp}
        onDoubleClick={handleResetListWidth}
        onKeyDown={handleResizeKeyDown}
        className="group relative z-10 -mx-1 flex w-2 shrink-0 cursor-col-resize select-none items-stretch justify-center focus-visible:outline-none"
      >
        <span
          className={cn(
            'h-full w-px transition-colors',
            isResizingList
              ? 'bg-cobalt'
              : 'bg-black/[0.06] group-hover:bg-cobalt/50 group-focus-visible:bg-cobalt/70 dark:bg-white/[0.07]'
          )}
        />
      </div>

      <div className="min-w-0 flex-1">{right}</div>
    </div>
  )
}

export interface WorkbenchSearchInputProps {
  value: string
  onChange: (value: string) => void
  placeholder: string
  ariaLabel?: string
  inputRef?: React.RefObject<HTMLInputElement>
  onClear?: () => void
  className?: string
}

export function WorkbenchSearchInput({
  value,
  onChange,
  placeholder,
  ariaLabel,
  inputRef,
  onClear,
  className,
}: WorkbenchSearchInputProps) {
  return (
    <div className={cn('relative min-w-0 flex-1', className)}>
      <Search className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400 dark:text-zinc-500" />
      <Input
        ref={inputRef}
        aria-label={ariaLabel}
        value={value}
        onChange={(e) => onChange(e.target.value)}
        placeholder={placeholder}
        className="h-8 rounded-[8px] border-transparent bg-[#F4F4F5]/80 pl-8 pr-7 text-xs placeholder:text-zinc-400 focus-visible:border-black/[0.1] focus-visible:bg-surface dark:bg-white/[0.05] dark:placeholder:text-zinc-500 dark:focus-visible:border-white/[0.12] dark:focus-visible:bg-surface"
      />
      {value && (
        <button
          type="button"
          onClick={() => {
            onChange('')
            onClear?.()
          }}
          aria-label="清空搜索"
          className="absolute right-2 top-1/2 -translate-y-1/2 rounded p-0.5 text-zinc-400 hover:text-foreground"
        >
          <X className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  )
}

export interface WorkbenchEmptyStateProps {
  icon: React.ReactNode
  title: string
  description: string
  action?: React.ReactNode
}

export function WorkbenchEmptyState({
  icon,
  title,
  description,
  action,
}: WorkbenchEmptyStateProps) {
  return (
    <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
      {icon}
      <p className="mt-3 text-xs font-medium text-foreground">{title}</p>
      <p className="mt-1 text-[11px] text-zinc-400 dark:text-zinc-500">
        {description}
      </p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  )
}

export function WorkbenchDetailPlaceholder({
  children,
}: {
  children: React.ReactNode
}) {
  return (
    <div className="flex h-full flex-col items-center justify-center bg-surface text-xs text-zinc-400 dark:text-zinc-500">
      {children}
    </div>
  )
}
