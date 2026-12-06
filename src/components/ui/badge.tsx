import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const badgeVariants = cva(
  'inline-flex items-center gap-1 rounded-[5px] border border-transparent px-1.5 py-0.5 text-[11px] font-medium leading-none transition-colors',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground',
        secondary:
          'bg-[#F4F4F5] text-[#71717A] dark:bg-zinc-800/80 dark:text-zinc-400',
        outline:
          'border-black/[0.06] bg-transparent text-[#71717A] dark:border-white/[0.08] dark:text-zinc-400',
        cobalt:
          'bg-blue-50/90 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
        info: 'bg-blue-50/90 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300',
        success:
          'bg-emerald-50/90 text-emerald-700 dark:bg-emerald-500/15 dark:text-emerald-300',
        warning:
          'bg-amber-50/90 text-amber-700 dark:bg-amber-500/15 dark:text-amber-300',
        orange:
          'bg-orange-50/90 text-orange-700 dark:bg-orange-500/15 dark:text-orange-300',
        destructive:
          'bg-red-50/90 text-red-600 dark:bg-red-500/15 dark:text-red-300',
        neutral:
          'bg-[#F4F4F5] text-[#71717A] dark:bg-zinc-800/80 dark:text-zinc-400',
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
