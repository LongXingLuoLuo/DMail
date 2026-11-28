import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[5px] border px-1.5 py-0.5 text-[11px] font-medium leading-none transition-colors',
  {
    variants: {
      variant: {
        default: 'border-transparent bg-primary text-primary-foreground',
        secondary: 'border-border bg-muted text-muted-foreground',
        outline: 'border-border bg-transparent text-foreground',
        cobalt: 'border-info/25 bg-info-subtle text-info-foreground',
        info: 'border-info/25 bg-info-subtle text-info-foreground',
        success: 'border-success/25 bg-success-subtle text-success-foreground',
        warning: 'border-warning/30 bg-warning-subtle text-warning-foreground',
        orange:
          'border-orange-500/30 bg-orange-500/10 text-orange-700 dark:text-orange-300',
        destructive: 'border-danger/25 bg-danger-subtle text-danger-foreground',
        neutral: 'border-border/90 bg-muted/70 text-muted-foreground',
      },
    },
    defaultVariants: {
      variant: 'secondary',
    },
  }
)

export interface BadgeProps
  extends React.HTMLAttributes<HTMLDivElement>,
    VariantProps<typeof badgeVariants> {}

function Badge({ className, variant, ...props }: BadgeProps) {
  return (
    <div className={cn(badgeVariants({ variant }), className)} {...props} />
  )
}

export { Badge, badgeVariants }
