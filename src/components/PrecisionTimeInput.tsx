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
  ariaLabel: string
  widthClass: string
}

const SEGMENTS: readonly SegmentMeta[] = [
  {
    key: 'hours',
    maxLen: 2,
    max: 23,
    ariaLabel: '触发时刻：小时',
    widthClass: 'w-[22px]',
  },
  {
    key: 'minutes',
    maxLen: 2,
    max: 59,
    ariaLabel: '触发时刻：分钟',
    widthClass: 'w-[22px]',
  },
  {
    key: 'seconds',
    maxLen: 2,
    max: 59,
    ariaLabel: '触发时刻：秒',
    widthClass: 'w-[22px]',
  },
  {
    key: 'ms',
    maxLen: 3,
    max: 999,
    ariaLabel: '触发时刻：毫秒',
    widthClass: 'w-[30px]',
  },
] as const

type SegmentTuple = [string, string, string, string]

export const PRECISION_TIME_ERROR =
  '非法时间：小时 00–23、分钟 00–59、秒 00–59、毫秒 000–999'

const TIME_STRUCTURE = /^[^:.]*:[^:.]*:[^:.]*\.[^:.]*$/

function segmentError(value: string, idx: number): 'format' | 'range' | null {
  if (!value || /\D/.test(value)) return 'format'
  return Number(value) > SEGMENTS[idx].max ? 'range' : null
}

export function isSegmentInvalid(value: string, idx: number): boolean {
  return segmentError(value, idx) !== null
}

function splitTimeSegments(raw: string): SegmentTuple {
  const [hours = '', minutes = '', seconds = '', ms = ''] = raw.split(/[:.]/)
  return [hours, minutes, seconds, ms]
}

export function validatePrecisionTime(value: string) {
  const errors = splitTimeSegments(value).map(segmentError)
  const invalidSegments: [boolean, boolean, boolean, boolean] = [
    errors[0] !== null,
    errors[1] !== null,
    errors[2] !== null,
    errors[3] !== null,
  ]
  const hasFormatError = !TIME_STRUCTURE.test(value) || errors.includes('format')
  const hasRangeError = errors.includes('range')
  const valid = !hasFormatError && !hasRangeError
  return { valid, invalidSegments, hasFormatError, hasRangeError, message: valid ? null : PRECISION_TIME_ERROR }
}

function padSegment(value: string, idx: number): string {
  return isSegmentInvalid(value, idx) ? value : value.padStart(SEGMENTS[idx].maxLen, '0')
}

function clipSegment(value: string, idx: number): string {
  return value.trim().slice(0, SEGMENTS[idx].maxLen)
}

function parseTimeSegments(raw: string): SegmentTuple {
  const [hours, minutes, seconds, ms] = splitTimeSegments(raw.trim())
  return [
    padSegment(clipSegment(hours, 0), 0),
    padSegment(clipSegment(minutes, 1), 1),
    padSegment(clipSegment(seconds, 2), 2),
    padSegment(clipSegment(ms, 3), 3),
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
    const isLocalChange = lastEmittedRef.current === value
    lastEmittedRef.current = null
    if (isLocalChange) return
    const parsed = parseTimeSegments(value)
    draftsRef.current = parsed
    setDrafts(parsed)
  }, [value])

  const emitParts = React.useCallback((nextParts: SegmentTuple, rawPaste?: string) => {
    draftsRef.current = nextParts
    setDrafts(nextParts)
    const normalized = formatNormalized(nextParts)
    // Keep malformed separators detectable even if the four visible segments look valid.
    const nextValue = rawPaste !== undefined && !TIME_STRUCTURE.test(rawPaste)
      ? rawPaste
      : normalized
    lastEmittedRef.current = nextValue
    onChangeRef.current(nextValue)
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
      const total = meta.max + 1
      const stepped = isSegmentInvalid(current[idx], idx)
        ? delta === 1 ? 0 : meta.max
        : (Number(current[idx]) + delta + total) % total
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
    const clipped = clipSegment(rawInput, idx)
    const complete = clipped.length === SEGMENTS[idx].maxLen && !isSegmentInvalid(clipped, idx)
    const next: SegmentTuple = [...draftsRef.current]
    next[idx] = clipped
    emitParts(next)
    if (complete && idx < SEGMENTS.length - 1) {
      focusSegment(idx + 1)
    }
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
    e.preventDefault()

    if (pasted.includes(':')) {
      const next = parseTimeSegments(pasted)
      emitParts(next, pasted)
      if (validatePrecisionTime(pasted).valid) {
        focusSegment(SEGMENTS.length - 1)
      }
      return
    }

    const next: SegmentTuple = [...draftsRef.current]
    next[idx] = padSegment(clipSegment(pasted, idx), idx)
    emitParts(next)
    if (!isSegmentInvalid(next[idx], idx) && idx < SEGMENTS.length - 1) {
      focusSegment(idx + 1)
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
      {SEGMENTS.map((seg, idx) => {
        const segInvalid = isSegmentInvalid(drafts[idx], idx)
        return (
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
              aria-invalid={Boolean(ariaInvalid || segInvalid)}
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
                segInvalid
                  ? 'bg-danger-subtle text-danger-foreground focus:bg-danger-subtle focus:text-danger-foreground'
                  : 'hover:bg-accent/60 focus:bg-info-subtle focus:text-info-foreground',
                'selection:bg-info-subtle selection:text-info-foreground',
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
        )
      })}
    </div>
  )
}
