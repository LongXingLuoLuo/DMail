import * as React from 'react'
import { Clock } from 'lucide-react'
import { cn } from '@/lib/utils'

interface PrecisionTimeInputProps {
  value: string
  onChange: (next: string) => void
  'aria-invalid'?: boolean
  disabled?: boolean
  className?: string
}

interface SegmentMeta {
  key: 'hours' | 'minutes' | 'seconds' | 'ms'
  maxLen: number
  max: number
  /** Single-digit threshold above which typing one digit immediately completes & advances */
  autoAdvanceAbove: number | null
  ariaLabel: string
  widthClass: string
}

const SEGMENTS: readonly SegmentMeta[] = [
  {
    key: 'hours',
    maxLen: 2,
    max: 23,
    autoAdvanceAbove: 2,
    ariaLabel: '触发时刻：小时',
    widthClass: 'w-[22px]',
  },
  {
    key: 'minutes',
    maxLen: 2,
    max: 59,
    autoAdvanceAbove: 5,
    ariaLabel: '触发时刻：分钟',
    widthClass: 'w-[22px]',
  },
  {
    key: 'seconds',
    maxLen: 2,
    max: 59,
    autoAdvanceAbove: 5,
    ariaLabel: '触发时刻：秒',
    widthClass: 'w-[22px]',
  },
  {
    key: 'ms',
    maxLen: 3,
    max: 999,
    autoAdvanceAbove: null,
    ariaLabel: '触发时刻：毫秒',
    widthClass: 'w-[30px]',
  },
] as const

type SegmentTuple = [string, string, string, string]

function clampNum(num: number, max: number): number {
  if (!Number.isFinite(num) || num < 0) return 0
  return Math.min(max, Math.floor(num))
}

function padSegment(rawDigits: string, idx: number): string {
  const meta = SEGMENTS[idx]
  if (!rawDigits) return '0'.repeat(meta.maxLen)
  const parsed = Number.parseInt(rawDigits, 10)
  const clamped = clampNum(Number.isNaN(parsed) ? 0 : parsed, meta.max)
  return String(clamped).padStart(meta.maxLen, '0')
}

function parseTimeSegments(raw: string): SegmentTuple {
  const m = /^(\d{1,2}):(\d{1,2}):(\d{1,2})(?:\.(\d{1,3}))?$/.exec(raw.trim())
  if (!m) {
    return ['00', '00', '00', '000']
  }
  return [
    padSegment(m[1], 0),
    padSegment(m[2], 1),
    padSegment(m[3], 2),
    padSegment(m[4] ?? '000', 3),
  ]
}

function formatNormalized(parts: SegmentTuple): string {
  return `${padSegment(parts[0], 0)}:${padSegment(parts[1], 1)}:${padSegment(
    parts[2],
    2
  )}.${padSegment(parts[3], 3)}`
}

export function PrecisionTimeInput({
  value,
  onChange,
  'aria-invalid': ariaInvalid,
  disabled = false,
  className,
}: PrecisionTimeInputProps) {
  const [drafts, setDrafts] = React.useState<SegmentTuple>(() =>
    parseTimeSegments(value)
  )
  const draftsRef = React.useRef<SegmentTuple>(drafts)
  const lastEmittedRef = React.useRef<string | null>(null)
  const inputRefs = React.useRef<Array<HTMLInputElement | null>>([
    null,
    null,
    null,
    null,
  ])
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const onChangeRef = React.useRef(onChange)

  React.useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  // Sync external controlled value changes (e.g. quick presets or dialog re-open)
  React.useEffect(() => {
    if (lastEmittedRef.current === value) {
      lastEmittedRef.current = null
      return
    }
    const parsed = parseTimeSegments(value)
    draftsRef.current = parsed
    setDrafts(parsed)
  }, [value])

  const emitParts = React.useCallback((nextParts: SegmentTuple) => {
    draftsRef.current = nextParts
    setDrafts(nextParts)
    const normalized = formatNormalized(nextParts)
    lastEmittedRef.current = normalized
    onChangeRef.current(normalized)
  }, [])

  const focusSegment = React.useCallback((idx: number) => {
    const target = inputRefs.current[idx]
    if (!target) return
    target.focus()
    requestAnimationFrame(() => {
      target.select()
    })
  }, [])

  const commitSegment = React.useCallback(
    (idx: number) => {
      const current = draftsRef.current
      const padded = padSegment(current[idx], idx)
      if (current[idx] !== padded) {
        const next: SegmentTuple = [...current] as SegmentTuple
        next[idx] = padded
        emitParts(next)
      }
    },
    [emitParts]
  )

  const stepSegment = React.useCallback(
    (idx: number, delta: 1 | -1) => {
      if (disabled) return
      const meta = SEGMENTS[idx]
      const current = draftsRef.current
      const parsed = Number.parseInt(current[idx], 10)
      const base = Number.isNaN(parsed) ? 0 : clampNum(parsed, meta.max)
      const total = meta.max + 1
      const stepped = (base + delta + total) % total
      const next: SegmentTuple = [...current] as SegmentTuple
      next[idx] = String(stepped).padStart(meta.maxLen, '0')
      emitParts(next)
      requestAnimationFrame(() => {
        inputRefs.current[idx]?.select()
      })
    },
    [disabled, emitParts]
  )

  // Non-passive wheel listener so stepping a focused time segment smoothly prevents dialog scroll
  React.useEffect(() => {
    const el = containerRef.current
    if (!el || disabled) return
    const handleWheel = (event: WheelEvent) => {
      const activeIdx = inputRefs.current.findIndex(
        (node) => node !== null && node === document.activeElement
      )
      if (activeIdx < 0) return
      if (event.deltaY === 0) return
      event.preventDefault()
      stepSegment(activeIdx, event.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [disabled, stepSegment])

  const handleSegmentChange = (idx: number, rawInput: string) => {
    const digitsOnly = rawInput.replace(/\D/g, '')
    const meta = SEGMENTS[idx]
    const next: SegmentTuple = [...draftsRef.current] as SegmentTuple

    if (!digitsOnly) {
      next[idx] = ''
      draftsRef.current = next
      setDrafts(next)
      return
    }

    const clipped = digitsOnly.slice(0, meta.maxLen)
    const numeric = Number.parseInt(clipped, 10)

    // Single-digit smart completion when no valid 2-digit number can start with this digit
    if (
      clipped.length === 1 &&
      meta.autoAdvanceAbove !== null &&
      numeric > meta.autoAdvanceAbove
    ) {
      next[idx] = String(numeric).padStart(meta.maxLen, '0')
      emitParts(next)
      if (idx < SEGMENTS.length - 1) {
        focusSegment(idx + 1)
      }
      return
    }

    // Full segment length entered -> clamp, pad, emit, and auto-advance to next segment
    if (clipped.length >= meta.maxLen) {
      const clamped = clampNum(numeric, meta.max)
      next[idx] = String(clamped).padStart(meta.maxLen, '0')
      emitParts(next)
      if (idx < SEGMENTS.length - 1) {
        focusSegment(idx + 1)
      }
      return
    }

    // Partial input (e.g. '1' or '2' in HH, '0'..'5' in mm/ss, or 1-2 digits in ms)
    next[idx] = clipped
    emitParts(next)
  }

  const handleSegmentKeyDown = (
    idx: number,
    e: React.KeyboardEvent<HTMLInputElement>
  ) => {
    if (disabled) return

    if (e.key === 'ArrowUp') {
      e.preventDefault()
      stepSegment(idx, 1)
      return
    }

    if (e.key === 'ArrowDown') {
      e.preventDefault()
      stepSegment(idx, -1)
      return
    }

    if (e.key === ':' || (e.key === '.' && idx === 2)) {
      e.preventDefault()
      commitSegment(idx)
      if (idx < SEGMENTS.length - 1) {
        focusSegment(idx + 1)
      }
      return
    }

    if (e.key === 'ArrowRight') {
      const target = e.currentTarget
      const isAllSelected =
        target.selectionStart === 0 &&
        target.selectionEnd === target.value.length
      const isAtEnd = target.selectionStart === target.value.length
      if ((isAllSelected || isAtEnd) && idx < SEGMENTS.length - 1) {
        e.preventDefault()
        commitSegment(idx)
        focusSegment(idx + 1)
      }
      return
    }

    if (e.key === 'ArrowLeft') {
      const target = e.currentTarget
      const isAllSelected =
        target.selectionStart === 0 &&
        target.selectionEnd === target.value.length
      const isAtStart =
        target.selectionStart === 0 && target.selectionEnd === 0
      if ((isAllSelected || isAtStart) && idx > 0) {
        e.preventDefault()
        commitSegment(idx)
        focusSegment(idx - 1)
      }
      return
    }

    if (e.key === 'Backspace') {
      const target = e.currentTarget
      if (target.value.length === 0 && idx > 0) {
        e.preventDefault()
        commitSegment(idx)
        focusSegment(idx - 1)
      }
    }
  }

  const handleSegmentPaste = (
    idx: number,
    e: React.ClipboardEvent<HTMLInputElement>
  ) => {
    const pasted = e.clipboardData.getData('text').trim()
    if (!pasted) return

    // Match full or partial time strings like "14:30:00.000", "9:5:3", "14:30"
    const fullMatch = /(\d{1,2}):(\d{1,2})(?::(\d{1,2})(?:\.(\d{1,3}))?)?/.exec(
      pasted
    )
    if (fullMatch) {
      e.preventDefault()
      const next: SegmentTuple = [
        padSegment(fullMatch[1], 0),
        padSegment(fullMatch[2], 1),
        padSegment(fullMatch[3] ?? '00', 2),
        padSegment(fullMatch[4] ?? '000', 3),
      ]
      emitParts(next)
      focusSegment(SEGMENTS.length - 1)
      return
    }

    // Otherwise extract digits and populate current segment
    const digits = pasted.replace(/\D/g, '')
    if (digits) {
      e.preventDefault()
      const next: SegmentTuple = [...draftsRef.current] as SegmentTuple
      next[idx] = padSegment(digits.slice(0, SEGMENTS[idx].maxLen), idx)
      emitParts(next)
      if (idx < SEGMENTS.length - 1) {
        focusSegment(idx + 1)
      }
    }
  }

  return (
    <div
      ref={containerRef}
      role="group"
      aria-label="触发时刻（精确到毫秒）"
      aria-invalid={ariaInvalid}
      className={cn(
        'inline-flex h-full items-center gap-0.5 pl-2 pr-2.5 tabular-mono text-xs text-foreground',
        className
      )}
    >
      <Clock
        aria-hidden="true"
        className="mr-1 h-3.5 w-3.5 shrink-0 text-muted-foreground"
      />
      {SEGMENTS.map((seg, idx) => (
        <React.Fragment key={seg.key}>
          <input
            ref={(node) => {
              inputRefs.current[idx] = node
            }}
            type="text"
            inputMode="numeric"
            autoComplete="off"
            spellCheck={false}
            disabled={disabled}
            aria-label={seg.ariaLabel}
            aria-invalid={ariaInvalid}
            value={drafts[idx]}
            placeholder={'0'.repeat(seg.maxLen)}
            onFocus={(e) => {
              const target = e.currentTarget
              requestAnimationFrame(() => {
                target.select()
              })
            }}
            onClick={(e) => {
              e.currentTarget.select()
            }}
            onBlur={() => commitSegment(idx)}
            onChange={(e) => handleSegmentChange(idx, e.target.value)}
            onKeyDown={(e) => handleSegmentKeyDown(idx, e)}
            onPaste={(e) => handleSegmentPaste(idx, e)}
            className={cn(
              'h-6 rounded-[4px] bg-transparent text-center tabular-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/55',
              'hover:bg-accent/60 focus:bg-info-subtle focus:text-info-foreground selection:bg-info-subtle selection:text-info-foreground',
              'disabled:cursor-not-allowed disabled:opacity-50',
              seg.widthClass
            )}
          />
          {idx === 0 || idx === 1 ? (
            <span
              aria-hidden="true"
              className="select-none text-muted-foreground/75"
            >
              :
            </span>
          ) : idx === 2 ? (
            <span
              aria-hidden="true"
              className="select-none text-muted-foreground/75"
            >
              .
            </span>
          ) : null}
        </React.Fragment>
      ))}
    </div>
  )
}
