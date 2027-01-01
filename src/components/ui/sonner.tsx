import * as React from 'react'
import { AlertTriangle, CheckCircle2, Info, Loader2, XCircle } from 'lucide-react'
import { Toaster as Sonner, toast, useSonner, type ToasterProps } from 'sonner'

const INTERACTIVE_SELECTOR =
  'button, a, input, textarea, select, [role="button"], [data-button], [data-action], [data-cancel], [data-close-button]'

export function Toaster({
  theme = 'system',
  position = 'bottom-right',
  icons,
  style,
  toastOptions,
  ...props
}: ToasterProps) {
  const { toasts } = useSonner()
  const toastsRef = React.useRef(toasts)
  toastsRef.current = toasts

  const pointerDownPos = React.useRef<{ x: number; y: number } | null>(null)

  const handlePointerDownCapture = React.useCallback((event: React.PointerEvent<HTMLDivElement>) => {
    pointerDownPos.current = { x: event.clientX, y: event.clientY }
  }, [])

  const handleClick = React.useCallback(
    (event: React.MouseEvent<HTMLDivElement>) => {
      const target = event.target
      if (!(target instanceof Element)) return

      const toastEl = target.closest<HTMLElement>('[data-sonner-toast]')
      if (!toastEl) return
      if (toastEl.dataset.dismissible === 'false' || toastEl.dataset.removed === 'true') return
      if (target.closest(INTERACTIVE_SELECTOR)) return

      if (pointerDownPos.current) {
        const dx = Math.abs(event.clientX - pointerDownPos.current.x)
        const dy = Math.abs(event.clientY - pointerDownPos.current.y)
        if (dx > 6 || dy > 6) return
      }

      if (window.getSelection()?.toString().trim()) return

      const index = Number(toastEl.dataset.index)
      if (!Number.isInteger(index) || index < 0) return

      const yPos = toastEl.dataset.yPosition
      const xPos = toastEl.dataset.xPosition
      const posKey = yPos && xPos ? `${yPos}-${xPos}` : position
      const groupToasts = toastsRef.current.filter((item) => (item.position ?? position) === posKey)
      const targetToast = groupToasts[index]

      if (targetToast) {
        toast.dismiss(targetToast.id)
      }
    },
    [position],
  )

  return (
    <div onPointerDownCapture={handlePointerDownCapture} onClick={handleClick}>
      <Sonner
        theme={theme}
        position={position}
        icons={{
          success: <CheckCircle2 className="h-4 w-4 text-success" />,
          info: <Info className="h-4 w-4 text-info" />,
          warning: <AlertTriangle className="h-4 w-4 text-warning" />,
          error: <XCircle className="h-4 w-4 text-danger" />,
          loading: <Loader2 className="h-4 w-4 animate-spin text-muted-foreground" />,
          ...icons,
        }}
        style={
          {
            '--normal-bg': 'hsl(var(--popover))',
            '--normal-text': 'hsl(var(--popover-foreground))',
            '--normal-border': 'hsl(var(--border))',
            ...style,
          } as React.CSSProperties
        }
        toastOptions={{
          ...toastOptions,
          classNames: {
            toast:
              'group cursor-pointer border border-border bg-popover text-popover-foreground shadow-md text-xs font-sans',
            description: '!text-muted-foreground text-[11px]',
            error: '!border-danger/35',
            warning: '!border-warning/35',
            actionButton:
              '!bg-cobalt !text-cobalt-foreground hover:!bg-cobalt/90 text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors',
            cancelButton:
              '!bg-secondary !text-muted-foreground hover:!text-foreground text-[11px] font-medium px-2.5 py-1 rounded-md transition-colors',
            ...toastOptions?.classNames,
          },
        }}
        {...props}
      />
    </div>
  )
}
