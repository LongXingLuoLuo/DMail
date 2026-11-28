import * as React from 'react'

export function useNow(intervalMs = 1000, enabled = true): number {
  const [nowMs, setNowMs] = React.useState(() => Date.now())

  React.useEffect(() => {
    if (!enabled) return

    setNowMs(Date.now())
    const timer = window.setInterval(() => setNowMs(Date.now()), intervalMs)
    return () => window.clearInterval(timer)
  }, [intervalMs, enabled])

  return nowMs
}
