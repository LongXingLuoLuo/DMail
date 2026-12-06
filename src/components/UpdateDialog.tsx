import * as React from 'react'
import type { Update } from '@tauri-apps/plugin-updater'
import {
  AlertTriangle,
  ArrowRight,
  ArrowUpCircle,
  Calendar,
  CheckCircle2,
  Download,
  Loader2,
  RefreshCw,
  XCircle,
} from 'lucide-react'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { formatBytes, type UpdateDownloadProgress } from '@/lib/updater'
import { cn } from '@/lib/utils'

export type UpdateDialogPhase =
  | 'available'
  | 'downloading'
  | 'ready-to-install'
  | 'installing'
  | 'error'

export interface UpdateDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  currentVersion: string
  update: Update | null
  activeTaskCount: number
  scheduledCount: number
  sendingCount: number
  phase: UpdateDialogPhase
  progress: UpdateDownloadProgress
  errorMessage: string | null
  onInstall: () => void
}

function normalizeVersionTag(version: string): string {
  const trimmed = version.trim()
  if (!trimmed) return 'v0.0.0'
  return trimmed.startsWith('v') || trimmed.startsWith('V') ? trimmed : `v${trimmed}`
}

function formatReleaseDate(raw?: string): string | null {
  if (!raw?.trim()) return null
  const parsed = new Date(raw)
  if (Number.isNaN(parsed.getTime())) {
    return raw.trim()
  }
  const yyyy = parsed.getFullYear()
  const mm = String(parsed.getMonth() + 1).padStart(2, '0')
  const dd = String(parsed.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

function renderReleaseNotes(body?: string) {
  const trimmed = body?.trim()
  if (!trimmed) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        此版本未附带额外更新说明。
      </p>
    )
  }

  const lines = trimmed.replace(/\r\n/g, '\n').split('\n')

  return (
    <div className="space-y-1.5 text-xs leading-relaxed text-foreground/90 select-text">
      {lines.map((rawLine, idx) => {
        const line = rawLine.trim()
        if (!line) {
          return <div key={idx} className="h-1.5" aria-hidden="true" />
        }

        const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
        if (headingMatch) {
          return (
            <h4
              key={idx}
              className="pt-1 text-xs font-semibold tracking-tight text-foreground first:pt-0"
            >
              {headingMatch[1]}
            </h4>
          )
        }

        const bulletMatch = line.match(/^[-*•]\s+(.+)$/)
        if (bulletMatch) {
          return (
            <div key={idx} className="flex items-start gap-2 pl-0.5">
              <span
                className="mt-[7px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/75"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 break-words">{bulletMatch[1]}</span>
            </div>
          )
        }

        return (
          <p key={idx} className="break-words whitespace-pre-wrap">
            {rawLine}
          </p>
        )
      })}
    </div>
  )
}

export function UpdateDialog({
  open,
  onOpenChange,
  currentVersion,
  update,
  activeTaskCount,
  scheduledCount,
  sendingCount,
  phase,
  progress,
  errorMessage,
  onInstall,
}: UpdateDialogProps) {
  const isBusy = phase === 'downloading' || phase === 'installing'
  const hasActiveTasks = activeTaskCount > 0
  const releaseDate = React.useMemo(
    () => formatReleaseDate(update?.date),
    [update?.date]
  )
  const fromVersion = normalizeVersionTag(update?.currentVersion || currentVersion)
  const toVersion = update ? normalizeVersionTag(update.version) : null

  const progressSummary = React.useMemo(() => {
    if (phase === 'installing') {
      return '100%'
    }
    if (progress.total !== null) {
      return `${formatBytes(progress.downloaded)} / ${formatBytes(progress.total)}`
    }
    if (progress.downloaded > 0) {
      return `已下载 ${formatBytes(progress.downloaded)}`
    }
    return '正在连接下载服务器…'
  }, [phase, progress.downloaded, progress.total])

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && isBusy) return
    onOpenChange(nextOpen)
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideCloseButton={isBusy}
        onEscapeKeyDown={(e) => {
          if (isBusy) e.preventDefault()
        }}
        onPointerDownOutside={(e) => {
          if (isBusy) e.preventDefault()
        }}
        onInteractOutside={(e) => {
          if (isBusy) e.preventDefault()
        }}
        className="max-w-[500px] gap-0 overflow-hidden p-0"
      >
        {/* Header */}
        <DialogHeader className="px-5 pb-4 pt-5">
          <div className="flex items-start gap-3 pr-6">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-blue-50/90 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300">
              <ArrowUpCircle className="h-5 w-5" />
            </div>
            <div className="min-w-0 flex-1 space-y-1.5">
              <DialogTitle className="text-[16px] font-semibold leading-snug tracking-tight text-foreground">
                发现新版本 DMail
              </DialogTitle>
              <DialogDescription asChild>
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-muted-foreground">
                  <Badge variant="secondary" className="tabular-nums">
                    {fromVersion}
                  </Badge>
                  <ArrowRight className="h-3 w-3 shrink-0 text-zinc-400" />
                  {toVersion && (
                    <Badge variant="neutral" className="border-0 tabular-nums">
                      {toVersion}
                    </Badge>
                  )}
                  {releaseDate && (
                    <span className="ml-1 inline-flex items-center gap-1 tabular-nums text-[11px] text-zinc-400 dark:text-zinc-500">
                      <Calendar className="h-3 w-3" />
                      {releaseDate}
                    </span>
                  )}
                </div>
              </DialogDescription>
            </div>
          </div>
        </DialogHeader>

        <Separator className="bg-black/[0.06] dark:bg-white/[0.07]" />

        {/* Body */}
        <div className="space-y-3.5 px-5 py-4">
          {/* Release Notes */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-medium text-foreground">更新说明</span>
              <span className="text-[11px] text-zinc-400 dark:text-zinc-500">
                GitHub Releases
              </span>
            </div>
            <div className="rounded-[8px] bg-zinc-50/85 dark:bg-white/[0.03]">
              <ScrollArea className="[&>[data-radix-scroll-area-viewport]]:max-h-[240px]">
                <div className="px-3.5 py-3">{renderReleaseNotes(update?.body)}</div>
              </ScrollArea>
            </div>
          </div>

          {/* Ready-to-Install Confirmation Notice */}
          {phase === 'ready-to-install' && (
            <Alert variant="success">
              <CheckCircle2 />
              <AlertTitle className="text-xs font-semibold">
                更新包已下载完成，等待确认安装
              </AlertTitle>
              <AlertDescription>
                点击下方按钮将立即安装已下载的更新包并重启 DMail，无需重复下载。
              </AlertDescription>
            </Alert>
          )}

          {/* Active-Task Guard Warning */}
          {hasActiveTasks && (
            <Alert variant="warning">
              <AlertTriangle />
              <AlertTitle className="text-xs font-semibold">
                当前存在未完成的发信任务
              </AlertTitle>
              <AlertDescription>
                当前有{' '}
                <span className="tabular-mono font-semibold">{scheduledCount}</span>{' '}
                封待发 /{' '}
                <span className="tabular-mono font-semibold">{sendingCount}</span>{' '}
                封发送中的邮件任务。安装更新将关闭并重启 DMail，可能中断当前发信；建议等待任务完成后再更新。
              </AlertDescription>
            </Alert>
          )}

          {/* Download / Install Progress */}
          {isBusy && (
            <div className="space-y-2 rounded-[8px] bg-zinc-50/85 px-3.5 py-3 dark:bg-white/[0.03]">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
                  {phase === 'downloading'
                    ? '正在下载更新包…'
                    : '下载完成，正在安装并重启…'}
                </span>
                <div className="flex shrink-0 items-center gap-2 tabular-nums text-[11px] text-muted-foreground">
                  <span>{progressSummary}</span>
                  {phase === 'downloading' && progress.percent !== null && (
                    <span className="font-semibold text-foreground">
                      {progress.percent}%
                    </span>
                  )}
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/80">
                {phase === 'installing' ? (
                  <div className="h-full w-full animate-pulse rounded-full bg-cobalt" />
                ) : progress.percent !== null ? (
                  <div
                    className="h-full rounded-full bg-cobalt transition-[width] duration-150 ease-out"
                    style={{
                      width: `${Math.max(2, Math.min(100, progress.percent))}%`,
                    }}
                  />
                ) : (
                  <div className="h-full w-full animate-pulse rounded-full bg-cobalt/75" />
                )}
              </div>

              <p className="text-[11px] text-muted-foreground">
                更新过程中请勿手动关闭窗口，安装完成后将自动重启 DMail。
              </p>
            </div>
          )}

          {/* Error Alert */}
          {phase === 'error' && (
            <Alert variant="destructive">
              <XCircle />
              <AlertTitle className="text-xs font-semibold">更新失败</AlertTitle>
              <AlertDescription className="break-words select-text">
                {errorMessage || '下载或安装更新时发生错误，请稍后重试。'}
              </AlertDescription>
            </Alert>
          )}
        </div>

        <Separator className="bg-black/[0.06] dark:bg-white/[0.07]" />

        {/* Footer */}
        <DialogFooter className="bg-surface px-5 py-3.5 sm:space-x-2">
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={isBusy}
            onClick={() => handleOpenChange(false)}
          >
            稍后再说
          </Button>

          <Button
            type="button"
            size="sm"
            variant={
              isBusy
                ? 'cobalt'
                : hasActiveTasks
                  ? 'destructive'
                  : 'cobalt'
            }
            disabled={isBusy || !update}
            onClick={onInstall}
            className={cn(isBusy && 'min-w-[136px]')}
          >
            {phase === 'downloading' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在下载更新...
              </>
            ) : phase === 'installing' ? (
              <>
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                正在安装并重启...
              </>
            ) : phase === 'ready-to-install' ? (
              hasActiveTasks ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  已知晓风险，立即安装并重启
                </>
              ) : (
                <>
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                  立即安装并重启
                </>
              )
            ) : phase === 'error' ? (
              <>
                <RefreshCw className="h-3.5 w-3.5" />
                重试更新
              </>
            ) : hasActiveTasks ? (
              <>
                <AlertTriangle className="h-3.5 w-3.5" />
                已知晓风险，仍要更新并重启
              </>
            ) : (
              <>
                <Download className="h-3.5 w-3.5" />
                立即下载并更新
              </>
            )}
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  )
}
