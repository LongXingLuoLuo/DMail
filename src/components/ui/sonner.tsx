import { Toaster as Sonner, type ToasterProps } from 'sonner'

export function Toaster({ theme = 'system', ...props }: ToasterProps) {
  return (
    <Sonner
      theme={theme}
      position="top-center"
      toastOptions={{
        classNames: {
          toast:
            'group border border-border bg-surface text-foreground shadow-md text-xs font-sans',
          description: 'text-muted-foreground text-[11px]',
          actionButton:
            '!bg-cobalt !text-cobalt-foreground hover:!bg-cobalt/90 text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors',
          cancelButton:
            '!bg-secondary !text-muted-foreground hover:!text-foreground text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors',
        },
      }}
      {...props}
    />
  )
}
