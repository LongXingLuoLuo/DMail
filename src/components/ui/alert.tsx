import * as React from 'react'
import { cva, type VariantProps } from 'class-variance-authority'
import { cn } from '@/lib/utils'

const alertVariants = cva(
  'relative w-full rounded-md border px-3 py-2.5 text-xs [&>svg~*]:pl-6 [&>svg]:absolute [&>svg]:left-3 [&>svg]:top-2.5 [&>svg]:size-4',
  {
    variants: {
      variant: {
        default: 'border-border bg-muted/60 text-foreground [&>svg]:text-muted-foreground',
        success:
          'border-success/30 bg-success-subtle text-success-foreground [&>svg]:text-success',
        warning:
          'border-warning/30 bg-warning-subtle text-warning-foreground [&>svg]:text-warning',
        orange:
          'border-orange-500/30 bg-orange-500/[0.07] text-orange-800 dark:bg-orange-500/[0.12] dark:text-orange-300 [&>svg]:text-orange-600 dark:[&>svg]:text-orange-400',
        destructive:
          'border-danger/30 bg-danger-subtle text-danger-foreground [&>svg]:text-danger',
        info:
          'border-info/30 bg-info-subtle text-info-foreground [&>svg]:text-info',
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
