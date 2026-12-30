import * as React from 'react'
import { Clock } from 'lucide-react'
import {
  Popover,
  PopoverAnchor,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { ScrollArea } from '@/components/ui/scroll-area'
import { cn } from '@/lib/utils'

export interface ClockTimeInputProps {
  value: string
  onChange: (next: string) => void
  id?: string
  disabled?: boolean
  'aria-label'?: string
  'aria-invalid'?: boolean
  className?: string
}

const HOURS = Array.from({ length: 24 }, (_, i) => String(i).padStart(2, '0'))
const MINUTES = Array.from({ length: 60 }, (_, i) => String(i).padStart(2, '0'))

const SEGMENTS = [
  { key: 'hours', max: 23, ariaLabel: '小时' },
  { key: 'minutes', max: 59, ariaLabel: '分钟' },
] as const

type ClockTuple = [string, string]

function clampSegment(num: number, max: number): string {
  const safe = Number.isFinite(num) ? Math.min(Math.max(Math.trunc(num), 0), max) : 0
  return String(safe).padStart(2, '0')
}

function parseClockValue(raw: string): ClockTuple {
  const [rawH = '00', rawM = '00'] = raw.trim().split(':')
  const hDigits = rawH.replace(/\D/g, '')
  const mDigits = rawM.replace(/\D/g, '')
  const h = hDigits ? clampSegment(Number(hDigits), 23) : '00'
  const m = mDigits ? clampSegment(Number(mDigits), 59) : '00'
  return [h, m]
}

function scrollItemIntoViewport(
  el: HTMLButtonElement | null,
  behavior: ScrollBehavior
) {
  if (!el) return
  const viewport = el.closest(
    '[data-radix-scroll-area-viewport]'
  ) as HTMLElement | null
  if (!viewport) {
    el.scrollIntoView({ block: 'nearest', behavior })
    return
  }
  const targetTop = el.offsetTop - (viewport.clientHeight - el.offsetHeight) / 2
  viewport.scrollTo({ top: Math.max(0, targetTop), behavior })
}

export function ClockTimeInput({
  value,
  onChange,
  id,
  disabled = false,
  'aria-label': ariaLabel = '选择时刻',
  'aria-invalid': ariaInvalid,
  className,
}: ClockTimeInputProps) {
  const [drafts, setDrafts] = React.useState<ClockTuple>(() =>
    parseClockValue(value)
  )
  const [popoverOpen, setPopoverOpen] = React.useState(false)

  const draftsRef = React.useRef<ClockTuple>(drafts)
  const lastEmittedRef = React.useRef<string | null>(null)
  const containerRef = React.useRef<HTMLDivElement | null>(null)
  const inputRefs = React.useRef<[HTMLInputElement | null, HTMLInputElement | null]>([
    null,
    null,
  ])
  const hourBtnRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const minuteBtnRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const onChangeRef = React.useRef(onChange)

  React.useEffect(() => {
    onChangeRef.current = onChange
  }, [onChange])

  React.useEffect(() => {
    const isLocalChange = lastEmittedRef.current === value
    lastEmittedRef.current = null
    if (isLocalChange) return
    const parsed = parseClockValue(value)
    draftsRef.current = parsed
    setDrafts(parsed)
  }, [value])

  const emitNormalized = React.useCallback(
    (nextDrafts: ClockTuple, formatted: string) => {
      draftsRef.current = nextDrafts
      setDrafts(nextDrafts)
      lastEmittedRef.current = formatted
      onChangeRef.current(formatted)
    },
    []
  )

  const focusSegment = React.useCallback((idx: 0 | 1) => {
    const target = inputRefs.current[idx]
    if (!target) return
    target.focus()
    requestAnimationFrame(() => {
      target.select()
    })
  }, [])

  const normalizePair = React.useCallback((parts: ClockTuple): ClockTuple => {
    const h = parts[0] ? clampSegment(Number(parts[0]), 23) : '00'
    const m = parts[1] ? clampSegment(Number(parts[1]), 59) : '00'
    return [h, m]
  }, [])

  const commitSegment = React.useCallback(
    (idx: 0 | 1) => {
      const current = draftsRef.current
      const normalized = normalizePair(current)
      const formatted = `${normalized[0]}:${normalized[1]}`
      if (current[idx] !== normalized[idx] || formatted !== value) {
        emitNormalized(normalized, formatted)
      }
    },
    [emitNormalized, normalizePair, value]
  )

  const stepSegment = React.useCallback(
    (idx: 0 | 1, delta: 1 | -1) => {
      if (disabled) return
      const meta = SEGMENTS[idx]
      const normalized = normalizePair(draftsRef.current)
      const total = meta.max + 1
      const nextNum = (Number(normalized[idx]) + delta + total) % total
      const next: ClockTuple = [...normalized] as ClockTuple
      next[idx] = String(nextNum).padStart(2, '0')
      emitNormalized(next, `${next[0]}:${next[1]}`)
      requestAnimationFrame(() => {
        inputRefs.current[idx]?.select()
      })
    },
    [disabled, emitNormalized, normalizePair]
  )

  React.useEffect(() => {
    const el = containerRef.current
    if (!el || disabled) return
    const handleWheel = (event: WheelEvent) => {
      const activeIdx = inputRefs.current.findIndex(
        (node) => node !== null && node === document.activeElement
      )
      if (activeIdx < 0 || event.deltaY === 0) return
      event.preventDefault()
      stepSegment(activeIdx as 0 | 1, event.deltaY < 0 ? 1 : -1)
    }
    el.addEventListener('wheel', handleWheel, { passive: false })
    return () => el.removeEventListener('wheel', handleWheel)
  }, [disabled, stepSegment])

  const [selectedHour, selectedMinute] = React.useMemo(
    () => normalizePair(drafts),
    [drafts, normalizePair]
  )

  React.useEffect(() => {
    if (!popoverOpen) return
    const prefersReducedMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
    const behavior: ScrollBehavior = prefersReducedMotion ? 'auto' : 'smooth'
    const frame = requestAnimationFrame(() => {
      scrollItemIntoViewport(hourBtnRefs.current[Number(selectedHour)], behavior)
      scrollItemIntoViewport(
        minuteBtnRefs.current[Number(selectedMinute)],
        behavior
      )
    })
    return () => cancelAnimationFrame(frame)
  }, [popoverOpen])

  const handleSegmentChange = (idx: 0 | 1, rawInput: string) => {
    if (disabled) return
    const digits = rawInput.replace(/\D/g, '').slice(0, 2)
    const nextDrafts: ClockTuple = [...draftsRef.current] as ClockTuple

    if (digits.length === 0) {
      nextDrafts[idx] = ''
      draftsRef.current = nextDrafts
      setDrafts(nextDrafts)
      return
    }

    if (digits.length === 2) {
      const clamped = clampSegment(Number(digits), SEGMENTS[idx].max)
      nextDrafts[idx] = clamped
      const normalized = normalizePair(nextDrafts)
      emitNormalized(nextDrafts, `${normalized[0]}:${normalized[1]}`)
      if (idx === 0) {
        focusSegment(1)
      }
      return
    }

    nextDrafts[idx] = digits
    const normalized = normalizePair(nextDrafts)
    emitNormalized(nextDrafts, `${normalized[0]}:${normalized[1]}`)
  }

  const handleSegmentKeyDown = (
    idx: 0 | 1,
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

    if (e.key === ':') {
      e.preventDefault()
      commitSegment(idx)
      if (idx === 0) {
        focusSegment(1)
      }
      return
    }

    if (e.key === 'ArrowRight') {
      const target = e.currentTarget
      const isAllSelected =
        target.selectionStart === 0 &&
        target.selectionEnd === target.value.length
      const isAtEnd = target.selectionStart === target.value.length
      if ((isAllSelected || isAtEnd) && idx === 0) {
        e.preventDefault()
        commitSegment(0)
        focusSegment(1)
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
      if ((isAllSelected || isAtStart) && idx === 1) {
        e.preventDefault()
        commitSegment(1)
        focusSegment(0)
      }
      return
    }

    if (e.key === 'Backspace') {
      const target = e.currentTarget
      if (target.value.length === 0 && idx === 1) {
        e.preventDefault()
        commitSegment(1)
        focusSegment(0)
      }
    }
  }

  const handleSegmentPaste = (
    idx: 0 | 1,
    e: React.ClipboardEvent<HTMLInputElement>
  ) => {
    if (disabled) return
    const pasted = e.clipboardData.getData('text').trim()
    e.preventDefault()

    if (pasted.includes(':')) {
      const parsed = parseClockValue(pasted)
      emitNormalized(parsed, `${parsed[0]}:${parsed[1]}`)
      focusSegment(1)
      return
    }

    const digits = pasted.replace(/\D/g, '').slice(0, 2)
    if (!digits) return
    const clamped = clampSegment(Number(digits), SEGMENTS[idx].max)
    const next = normalizePair(draftsRef.current)
    next[idx] = clamped
    emitNormalized(next, `${next[0]}:${next[1]}`)
    if (idx === 0) {
      focusSegment(1)
    }
  }

  const handlePickHour = (hour: string) => {
    const next: ClockTuple = [hour, selectedMinute]
    emitNormalized(next, `${next[0]}:${next[1]}`)
  }

  const handlePickMinute = (minute: string) => {
    const next: ClockTuple = [selectedHour, minute]
    emitNormalized(next, `${next[0]}:${next[1]}`)
  }

  return (
    <Popover open={popoverOpen} onOpenChange={setPopoverOpen} modal>
      <PopoverAnchor asChild>
        <div
          ref={containerRef}
          role="group"
          aria-label={ariaLabel}
          aria-invalid={ariaInvalid}
          className={cn(
            'inline-flex h-8 items-center rounded-md border border-input bg-surface px-2 text-xs tabular-mono text-foreground transition-colors focus-within:ring-1 focus-within:ring-ring',
            ariaInvalid && 'border-danger/60 focus-within:ring-danger/50',
            disabled && 'cursor-not-allowed opacity-50',
            className
          )}
        >
      <div className="inline-flex items-center gap-0.5">
        {SEGMENTS.map((seg, idx) => (
          <React.Fragment key={seg.key}>
            <input
              ref={(node) => {
                inputRefs.current[idx as 0 | 1] = node
              }}
              id={idx === 0 ? id : undefined}
              type="text"
              inputMode="numeric"
              autoComplete="off"
              spellCheck={false}
              disabled={disabled}
              aria-label={`${ariaLabel}：${seg.ariaLabel}`}
              aria-invalid={ariaInvalid}
              value={drafts[idx]}
              placeholder="00"
              onFocus={(e) => {
                const target = e.currentTarget
                requestAnimationFrame(() => {
                  target.select()
                })
              }}
              onClick={(e) => {
                e.currentTarget.select()
              }}
              onBlur={() => commitSegment(idx as 0 | 1)}
              onChange={(e) =>
                handleSegmentChange(idx as 0 | 1, e.target.value)
              }
              onKeyDown={(e) => handleSegmentKeyDown(idx as 0 | 1, e)}
              onPaste={(e) => handleSegmentPaste(idx as 0 | 1, e)}
              className={cn(
                'h-6 w-[22px] rounded-[4px] bg-transparent text-center tabular-mono text-xs text-foreground outline-none transition-colors placeholder:text-muted-foreground/55',
                'hover:bg-accent/60 focus:bg-info-subtle focus:text-info-foreground',
                'selection:bg-info-subtle selection:text-info-foreground',
                'disabled:cursor-not-allowed'
              )}
            />
            {idx === 0 && (
              <span
                aria-hidden="true"
                className="select-none text-muted-foreground/75"
              >
                :
              </span>
            )}
          </React.Fragment>
        ))}
      </div>

        <PopoverTrigger asChild>
          <button
            type="button"
            disabled={disabled}
            aria-label="打开时刻选择面板"
            className="ml-1 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-[4px] text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:pointer-events-none"
          >
            <Clock className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </PopoverTrigger>
        </div>
      </PopoverAnchor>
      <PopoverContent
        align="center"
        sideOffset={6}
        className="w-[152px] p-1.5"
      >
          <div className="grid grid-cols-2 gap-1">
            <div className="flex flex-col">
              <div className="pb-1 text-center text-[11px] font-medium text-muted-foreground">
                时
              </div>
              <ScrollArea className="h-48">
                <div className="flex flex-col gap-0.5 pr-1.5">
                  {HOURS.map((hour, index) => {
                    const isSelected = hour === selectedHour
                    return (
                      <button
                        key={hour}
                        ref={(node) => {
                          hourBtnRefs.current[index] = node
                        }}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handlePickHour(hour)}
                        className={cn(
                          'flex h-7 w-full items-center justify-center rounded-sm text-xs tabular-mono transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                          isSelected
                            ? 'bg-info-subtle font-medium text-info-foreground'
                            : 'text-foreground hover:bg-accent'
                        )}
                      >
                        {hour}
                      </button>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>

            <div className="flex flex-col border-l border-border/60 pl-1">
              <div className="pb-1 text-center text-[11px] font-medium text-muted-foreground">
                分
              </div>
              <ScrollArea className="h-48">
                <div className="flex flex-col gap-0.5 pr-1.5">
                  {MINUTES.map((minute, index) => {
                    const isSelected = minute === selectedMinute
                    return (
                      <button
                        key={minute}
                        ref={(node) => {
                          minuteBtnRefs.current[index] = node
                        }}
                        type="button"
                        aria-pressed={isSelected}
                        onClick={() => handlePickMinute(minute)}
                        className={cn(
                          'flex h-7 w-full items-center justify-center rounded-sm text-xs tabular-mono transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                          isSelected
                            ? 'bg-info-subtle font-medium text-info-foreground'
                            : 'text-foreground hover:bg-accent'
                        )}
                      >
                        {minute}
                      </button>
                    )
                  })}
                </div>
              </ScrollArea>
            </div>
          </div>
        </PopoverContent>
    </Popover>
  )
}
