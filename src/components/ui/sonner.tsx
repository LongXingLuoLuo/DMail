import { Toaster as Sonner, type ToasterProps } from 'sonner'

export function Toaster({ theme = 'system', ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      position="bottom-right"
      toastOptions={{
        classNames: {
          toast:
            'group border border-border bg-surface text-foreground shadow-md text-xs font-sans',
          description: 'text-muted-foreground text-[11px]',
          actionButton:
            'bg-primary text-primary-foreground text-[11px] font-medium px-2.5 py-1 rounded',
          cancelButton:
            'bg-muted text-muted-foreground text-[11px] font-medium px-2.5 py-1 rounded',
        },
      }}
      {...props}
    />
  )
}
