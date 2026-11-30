import * as React from 'react'
import { Check, ChevronDown, MailPlus, Search, X } from 'lucide-react'
import { Popover, PopoverAnchor, PopoverContent } from '@/components/ui/popover'
import { Badge } from '@/components/ui/badge'
import {
  isValidEmail,
  normalizeEmail,
} from '@/lib/dmail-utils'
import {
  maskEmail,
  maskName,
  PRIVACY_INPUT_MASK_CLASS,
  usePrivacy,
} from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type { RecipientRecord } from '@/types/dmail'

interface RecipientComboboxProps {
  value: string
  onChange: (email: string) => void
  recipients: RecipientRecord[]
  placeholder?: string
  disabled?: boolean
  className?: string
  id?: string
}

export function RecipientCombobox({
  value,
  onChange,
  recipients,
  placeholder = '选择已保存收件人，或直接输入任意邮箱…',
  disabled = false,
  className,
  id,
}: RecipientComboboxProps) {
  const { privacyMode } = usePrivacy()
  const [open, setOpen] = React.useState(false)
  const [activeIndex, setActiveIndex] = React.useState(0)
  const containerRef = React.useRef<HTMLDivElement>(null)
  const inputRef = React.useRef<HTMLInputElement>(null)
  const optionRefs = React.useRef<Array<HTMLButtonElement | null>>([])
  const keyboardNavRef = React.useRef(false)
  const uid = React.useId()
  const listboxId = `${uid}-listbox`
  const getOptionId = (index: number) => `${uid}-option-${index}`

  const query = value.trim().toLowerCase()

  const filtered = React.useMemo(() => {
    if (!query) return recipients
    return recipients.filter(
      (r) =>
        r.email.toLowerCase().includes(query) ||
        (r.label ?? '').toLowerCase().includes(query)
    )
  }, [recipients, query])

  const exactMatch = React.useMemo(
    () => recipients.some((r) => normalizeEmail(r.email) === normalizeEmail(value)),
    [recipients, value]
  )

  const canConfirmCustom = Boolean(value.trim()) && !exactMatch
  const customValid = isValidEmail(value)

  const totalOptions = filtered.length + (canConfirmCustom ? 1 : 0)
  optionRefs.current.length = totalOptions

  const clampedActiveIndex =
    totalOptions > 0 ? Math.min(Math.max(activeIndex, 0), totalOptions - 1) : -1

  React.useEffect(() => {
    setActiveIndex(0)
  }, [query, open])

  React.useEffect(() => {
    setActiveIndex((prev) => {
      if (totalOptions <= 0) return 0
      return prev >= totalOptions ? totalOptions - 1 : prev
    })
  }, [filtered.length, totalOptions])

  React.useEffect(() => {
    if (!open || !keyboardNavRef.current || clampedActiveIndex < 0) return
    keyboardNavRef.current = false
    const activeEl = optionRefs.current[clampedActiveIndex]
    activeEl?.scrollIntoView({ block: 'nearest' })
  }, [clampedActiveIndex, open])

  const selectEmail = (email: string) => {
    onChange(email.trim())
    setOpen(false)
    requestAnimationFrame(() => {
      inputRef.current?.focus()
    })
  }

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (disabled || e.nativeEvent.isComposing) return
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (totalOptions > 0) {
        keyboardNavRef.current = true
        setActiveIndex((prev) => (prev < 0 || prev >= totalOptions ? 0 : (prev + 1) % totalOptions))
      }
    } else if (e.key === 'ArrowUp') {
      e.preventDefault()
      if (!open) {
        setOpen(true)
        return
      }
      if (totalOptions > 0) {
        keyboardNavRef.current = true
        setActiveIndex((prev) => (prev <= 0 || prev >= totalOptions ? totalOptions - 1 : prev - 1))
      }
    } else if (e.key === 'Enter' && open) {
      e.preventDefault()
      e.stopPropagation()
      if (clampedActiveIndex < 0) {
        setOpen(false)
        return
      }
      if (clampedActiveIndex < filtered.length) {
        selectEmail(filtered[clampedActiveIndex].email)
      } else if (canConfirmCustom) {
        selectEmail(value)
      }
    } else if (e.key === 'Escape' && open) {
      e.stopPropagation()
      setOpen(false)
    }
  }

  const activeDescendantId =
    open && clampedActiveIndex >= 0 ? getOptionId(clampedActiveIndex) : undefined

  return (
    <Popover open={open} onOpenChange={setOpen}>
      <PopoverAnchor asChild>
        <div ref={containerRef} className={cn('relative flex-1 min-w-0', className)}>
          <input
            ref={inputRef}
            id={id}
            type="text"
            role="combobox"
            aria-expanded={open}
            aria-autocomplete="list"
            aria-controls={listboxId}
            aria-activedescendant={activeDescendantId}
            autoComplete="off"
            disabled={disabled}
            value={value}
            placeholder={placeholder}
            onFocus={() => setOpen(true)}
            onClick={() => setOpen(true)}
            onChange={(e) => {
              onChange(e.target.value)
              if (!open) setOpen(true)
            }}
            onKeyDown={handleKeyDown}
            className={cn(
              'flex h-8 w-full rounded-md border border-input bg-surface pl-2.5 pr-14 py-1 text-[13px] text-foreground transition-colors placeholder:text-muted-foreground/75 focus-visible:outline-none focus-visible:border-ring focus-visible:ring-1 focus-visible:ring-ring/40 disabled:cursor-not-allowed disabled:opacity-50',
              privacyMode && Boolean(value.trim()) && PRIVACY_INPUT_MASK_CLASS
            )}
          />
          <div className="absolute right-1 top-1/2 flex -translate-y-1/2 items-center gap-0.5">
            {value && !disabled && (
              <button
                type="button"
                tabIndex={-1}
                aria-label="清空收件人"
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange('')
                  setOpen(true)
                  inputRef.current?.focus()
                }}
                className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              tabIndex={-1}
              disabled={disabled}
              aria-label={open ? '收起收件人列表' : '展开收件人列表'}
              aria-expanded={open}
              aria-controls={listboxId}
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => {
                if (open) {
                  setOpen(false)
                } else {
                  setOpen(true)
                  inputRef.current?.focus()
                }
              }}
              className="rounded p-1 text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <ChevronDown
                className={cn(
                  'h-3.5 w-3.5 transition-transform duration-150',
                  open && 'rotate-180'
                )}
              />
            </button>
          </div>
        </div>
      </PopoverAnchor>

      <PopoverContent
        align="start"
        sideOffset={4}
        onOpenAutoFocus={(e) => e.preventDefault()}
        onInteractOutside={(e) => {
          if (containerRef.current && containerRef.current.contains(e.target as Node)) {
            e.preventDefault()
          }
        }}
        className="w-[var(--radix-popover-trigger-width)] min-w-[min(320px,calc(100vw-32px))] p-1"
      >
        <div className="flex items-center justify-between gap-2 px-2 py-1 text-[11px] text-muted-foreground">
          <span className="inline-flex items-center gap-1.5">
            <Search className="h-3 w-3 shrink-0" />
            已保存常用收件人（{filtered.length}）
          </span>
          <span className="shrink-0 text-[11px] text-muted-foreground/80">
            ↑↓ 选择 · Enter 确认
          </span>
        </div>

        <div
          id={listboxId}
          role="listbox"
          aria-label="收件人选项"
          className="max-h-56 overflow-y-auto py-0.5"
        >
          {filtered.map((item, idx) => {
            const isSelected = normalizeEmail(item.email) === normalizeEmail(value)
            const isHighlighted = idx === clampedActiveIndex
            return (
              <button
                key={item.id}
                ref={(el) => {
                  optionRefs.current[idx] = el
                }}
                id={getOptionId(idx)}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={isHighlighted}
                onMouseEnter={() => setActiveIndex(idx)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectEmail(item.email)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors',
                  isHighlighted ? 'bg-accent text-accent-foreground' : 'hover:bg-accent/60'
                )}
              >
                <span className="flex h-3.5 w-3.5 shrink-0 items-center justify-center">
                  {isSelected && <Check className="h-3.5 w-3.5 text-cobalt" />}
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="truncate font-medium text-foreground">
                      {item.label
                        ? maskName(item.label, privacyMode)
                        : maskEmail(item.email, privacyMode)}
                    </span>
                    {item.imapEnabled ? (
                      <Badge variant="cobalt" className="shrink-0">
                        IMAP
                      </Badge>
                    ) : (
                      <Badge variant="secondary" className="shrink-0">
                        仅发信
                      </Badge>
                    )}
                  </div>
                  <div className="truncate tabular-mono text-[11px] text-muted-foreground">
                    {maskEmail(item.email, privacyMode)}
                  </div>
                </div>
              </button>
            )
          })}

          {filtered.length === 0 && !canConfirmCustom && (
            <div className="px-3 py-4 text-center text-xs text-muted-foreground">
              暂无已保存收件人，可直接输入任意邮箱
            </div>
          )}

          {canConfirmCustom && (
            <div className={cn(filtered.length > 0 && 'mt-1 border-t border-border pt-1')}>
              <button
                ref={(el) => {
                  optionRefs.current[filtered.length] = el
                }}
                id={getOptionId(filtered.length)}
                type="button"
                tabIndex={-1}
                role="option"
                aria-selected={clampedActiveIndex === filtered.length}
                onMouseEnter={() => setActiveIndex(filtered.length)}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => selectEmail(value)}
                className={cn(
                  'flex w-full items-center gap-2 rounded-sm px-2 py-1.5 text-left text-xs transition-colors',
                  clampedActiveIndex === filtered.length
                    ? 'bg-accent text-accent-foreground'
                    : 'hover:bg-accent/60'
                )}
              >
                <MailPlus className="h-3.5 w-3.5 shrink-0 text-cobalt" />
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">
                    使用临时邮箱{' '}
                    <span className="tabular-mono text-cobalt">
                      {maskEmail(value.trim(), privacyMode)}
                    </span>
                  </div>
                  <div className="text-[11px] text-muted-foreground">
                    {customValid
                      ? '可直接发信或测通，无需预先保存到通讯录'
                      : '请补全为标准邮箱格式（如 name@domain.com）'}
                  </div>
                </div>
              </button>
            </div>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
