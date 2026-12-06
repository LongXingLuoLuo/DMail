import { useEffect, useState } from 'react'
import { getCurrentWindow } from '@tauri-apps/api/window'
import { Copy, Minus, Square, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { isTauriRuntime } from '@/lib/backend'
import { cn } from '@/lib/utils'

export interface WindowControlsProps {
  className?: string
}

const ghostHover = 'rounded-[6px] hover:bg-black/[0.06] hover:text-foreground dark:hover:bg-white/[0.08]'
const closeHover = 'rounded-[6px] hover:bg-red-500/90 hover:text-white dark:hover:bg-red-500/90'

async function runWindowCommand(command: 'minimize' | 'toggleMaximize' | 'close') {
  if (!isTauriRuntime()) return

  try {
    await getCurrentWindow()[command]()
  } catch {
    // The window may already be closing or unavailable.
  }
}

export function WindowControls({ className }: WindowControlsProps) {
  const [maximized, setMaximized] = useState(false)

  useEffect(() => {
    if (!isTauriRuntime()) return

    let mounted = true

    async function subscribe() {
      try {
        const appWindow = getCurrentWindow()

        async function refreshMaximized() {
          if (!mounted) return

          try {
            const isMaximized = await appWindow.isMaximized()
            if (mounted) setMaximized(isMaximized)
          } catch {
            // Keep the last known state if the window cannot be queried.
          }
        }

        try {
          return await appWindow.onResized(refreshMaximized)
        } finally {
          void refreshMaximized()
        }
      } catch {
        // Window events are unavailable outside a working Tauri window.
      }
    }

    const subscription = subscribe()
    return () => {
      mounted = false

      async function unsubscribe() {
        try {
          const unlisten = await subscription
          await unlisten?.()
        } catch {
          // The window event bridge may already be torn down.
        }
      }

      void unsubscribe()
    }
  }, [])

  const maximizeLabel = maximized ? '还原窗口' : '最大化'

  return (
    <div className={cn('flex items-center gap-0.5', className)}>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={ghostHover}
        aria-label="最小化"
        title="最小化"
        onClick={() => void runWindowCommand('minimize')}
      >
        <Minus aria-hidden="true" />
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={ghostHover}
        aria-label={maximizeLabel}
        title={maximizeLabel}
        onClick={() => void runWindowCommand('toggleMaximize')}
      >
        {maximized ? <Copy aria-hidden="true" /> : <Square aria-hidden="true" />}
      </Button>
      <Button
        type="button"
        variant="ghost"
        size="icon-sm"
        className={closeHover}
        aria-label="关闭"
        title="关闭"
        onClick={() => void runWindowCommand('close')}
      >
        <X aria-hidden="true" />
      </Button>
    </div>
  )
}
