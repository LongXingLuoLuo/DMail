import * as React from 'react'
import { ChevronDown, ChevronLeft, ChevronRight } from 'lucide-react'
import { DayPicker, type DayPickerProps } from 'react-day-picker'
import { buttonVariants } from '@/components/ui/button'
import { cn } from '@/lib/utils'

export type CalendarProps = DayPickerProps

function Calendar({
  className,
  classNames,
  components,
  formatters,
  showOutsideDays = true,
  ...props
}: CalendarProps) {
  return (
    <DayPicker
      showOutsideDays={showOutsideDays}
      className={cn('p-3 select-none', className)}
      classNames={{
        root: 'w-fit',
        months: 'relative flex flex-col gap-3 sm:flex-row',
        month: 'space-y-2.5',
        month_caption: 'flex h-7 items-center justify-center px-8',
        caption_label: 'tabular-nums text-xs font-semibold tracking-tight text-foreground',
        nav: 'pointer-events-none absolute inset-x-0 top-0 z-10 flex h-7 items-center justify-between',
        button_previous: cn(
          buttonVariants({ variant: 'outline', size: 'icon' }),
          'pointer-events-auto h-7 w-7 bg-surface p-0 text-muted-foreground shadow-none hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 aria-disabled:pointer-events-none aria-disabled:opacity-35'
        ),
        button_next: cn(
          buttonVariants({ variant: 'outline', size: 'icon' }),
          'pointer-events-auto h-7 w-7 bg-surface p-0 text-muted-foreground shadow-none hover:bg-accent hover:text-foreground disabled:pointer-events-none disabled:opacity-35 aria-disabled:pointer-events-none aria-disabled:opacity-35'
        ),
        month_grid: 'w-full border-collapse',
        weekdays: '',
        weekday:
          'h-7 w-8 p-0 text-center text-[11px] font-medium text-muted-foreground',
        weeks: '',
        week: '',
        day: 'group h-8 w-8 p-0 text-center align-middle',
        day_button: cn(
          'inline-flex h-8 w-8 items-center justify-center rounded-md tabular-mono text-xs font-normal text-foreground transition-colors',
          'hover:bg-accent hover:text-accent-foreground',
          'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60',
          'group-data-[today=true]:bg-accent/80 group-data-[today=true]:font-semibold group-data-[today=true]:text-foreground group-data-[today=true]:ring-1 group-data-[today=true]:ring-inset group-data-[today=true]:ring-border',
          'group-data-[outside=true]:text-muted-foreground/45',
          'group-data-[disabled=true]:pointer-events-none group-data-[disabled=true]:text-muted-foreground/35 group-data-[disabled=true]:hover:bg-transparent',
          'group-data-[selected=true]:!bg-cobalt group-data-[selected=true]:!font-semibold group-data-[selected=true]:!text-cobalt-foreground group-data-[selected=true]:!ring-0 group-data-[selected=true]:hover:!bg-cobalt/90'
        ),
        selected: '',
        today: '',
        outside: '',
        disabled: '',
        hidden: 'invisible',
        ...classNames,
      }}
      formatters={{
        formatCaption: (date) => `${date.getFullYear()}年${date.getMonth() + 1}月`,
        ...formatters,
      }}
      components={{
        Chevron: ({ orientation, className: iconClassName }) => {
          const Icon =
            orientation === 'left'
              ? ChevronLeft
              : orientation === 'right'
                ? ChevronRight
                : ChevronDown
          return <Icon className={cn('h-3.5 w-3.5', iconClassName)} />
        },
        ...components,
      }}
      {...props}
    />
  )
}
Calendar.displayName = 'Calendar'

export { Calendar }
