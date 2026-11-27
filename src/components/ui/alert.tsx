import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const alertVariants = cva(
  'relative w-full rounded-md border px-3 py-2.5 text-xs [&>svg~*]:pl-6 [&>svg]:absolute [&>svg]:left-3 [&>svg]:top-2.5 [&>svg]:size-4',
  {
    variants: {
      variant: {
        default: 'border-border bg-muted/60 text-foreground [&>svg]:text-muted-foreground',
        warning:
          'border-amber-500/30 bg-amber-500/[0.06] text-amber-800 dark:text-amber-300 [&>svg]:text-amber-600 dark:[&>svg]:text-amber-400',
        orange:
          'border-orange-500/30 bg-orange-500/[0.06] text-orange-800 dark:text-orange-300 [&>svg]:text-orange-600 dark:[&>svg]:text-orange-400',
        destructive:
          'border-red-500/30 bg-red-500/[0.06] text-red-800 dark:text-red-300 [&>svg]:text-red-600 dark:[&>svg]:text-red-400',
        info:
          'border-blue-500/30 bg-blue-500/[0.06] text-blue-800 dark:text-blue-300 [&>svg]:text-blue-600 dark:[&>svg]:text-blue-400',
      },
    },
    defaultVariants: {
      variant: 'default',
    },
  }
)

const Alert = React.forwardRef<
  HTMLDivElement,
  React.HTMLAttributes<HTMLDivElement> & VariantProps<typeof alertVariants>
>(({ className, variant, ...props }, ref) => (
  <div
    ref={ref}
    role="alert"
    className={cn(alertVariants({ variant }), className)}
    {...props}
  />
))
Alert.displayName = 'Alert'

const AlertTitle = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLHeadingElement>
>(({ className, ...props }, ref) => (
  <h5
    ref={ref}
    className={cn('mb-0.5 font-medium leading-snug tracking-tight', className)}
    {...props}
  />
))
AlertTitle.displayName = 'AlertTitle'

const AlertDescription = React.forwardRef<
  HTMLParagraphElement,
  React.HTMLAttributes<HTMLParagraphElement>
>(({ className, ...props }, ref) => (
  <div
    ref={ref}
    className={cn('text-xs leading-relaxed opacity-90', className)}
    {...props}
  />
))
AlertDescription.displayName = 'AlertDescription'

export { Alert, AlertTitle, AlertDescription }
