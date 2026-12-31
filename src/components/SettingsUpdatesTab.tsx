import * as React from 'react'
import {
  AlertTriangle,
  ArrowRight,
  Calendar,
  Copy,
  Download,
  ExternalLink,
  FolderOpen,
  HelpCircle,
  Info,
  Loader2,
  RefreshCw,
  Sparkles,
  XCircle,
} from 'lucide-react'
import { toast } from 'sonner'
import type { UpdateDialogPhase } from '@/components/UpdateDialog'
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Switch } from '@/components/ui/switch'
import {
  Tooltip,
  TooltipContent,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  extractErrorMessage,
  getDiagnosticLogText,
  isTauriRuntime,
  openExternalUrl,
  openLogDirectory,
} from '@/lib/backend'
import {
  formatChangelogDate,
  formatVersionTag,
  parseInlineMarkdown,
  parseReleaseNotesBody,
} from '@/lib/changelog'
import { formatBytes, type UpdateDownloadProgress } from '@/lib/updater'
import { cn } from '@/lib/utils'
import type { AvailableUpdateSummary } from '@/types/dmail'

const GITHUB_REPO_URL = 'https://github.com/LongXingLuoLuo/DMail'
const GITHUB_NEW_ISSUE_URL = 'https://github.com/LongXingLuoLuo/DMail/issues/new'
const GITHUB_FEATURE_REQUEST_URL =
  'https://github.com/LongXingLuoLuo/DMail/issues/new?template=feature_request.yml'
const GITHUB_RELEASES_URL = 'https://github.com/LongXingLuoLuo/DMail/releases'

function getClientOsLabel(): string {
  if (typeof navigator === 'undefined') return 'Desktop'

  const ua = navigator.userAgent || ''
  const navWithUaData = navigator as Navigator & {
    userAgentData?: { platform?: string }
  }
  const platform = navWithUaData.userAgentData?.platform || navigator.platform || ''

  let arch = ''
  if (/arm64|aarch64/i.test(ua) || /arm64|aarch64/i.test(platform)) {
    arch = 'ARM64'
  } else if (
    /win64|x64|wow64|x86_64|amd64/i.test(ua) ||
    /win64|x64|x86_64/i.test(platform)
  ) {
    arch = 'x64'
  } else if (/x86|i686|i386/i.test(ua)) {
    arch = 'x86'
  }

  let os = 'Unknown'
  if (/windows/i.test(ua) || /win/i.test(platform)) {
    os = /Windows NT 10\.0/i.test(ua) ? 'Windows 10/11' : 'Windows'
  } else if (/mac os x|macintosh/i.test(ua) || /mac/i.test(platform)) {
    os = 'macOS'
  } else if (/linux/i.test(ua) || /linux/i.test(platform)) {
    os = 'Linux'
  }

  return arch ? `${os} (${arch})` : os
}

function buildBugReportUrl(appVersion: string): string {
  const params = new URLSearchParams({
    template: 'bug_report.yml',
    app_version: formatVersionTag(appVersion),
    os_version: getClientOsLabel(),
  })
  return `${GITHUB_NEW_ISSUE_URL}?${params.toString()}`
}

function SettingHelpTip({ content }: { content: string }) {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <button
          type="button"
          className="inline-flex items-center justify-center rounded-full focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
          aria-label="说明"
        >
          <HelpCircle className="h-3.5 w-3.5 text-muted-foreground/60 transition-colors hover:text-foreground" />
        </button>
      </TooltipTrigger>
      <TooltipContent
        side="right"
        sideOffset={8}
        className="max-w-[260px] text-xs font-normal leading-relaxed"
      >
        {content}
      </TooltipContent>
    </Tooltip>
  )
}

export interface SettingsUpdatesTabProps {
  appVersion: string
  autoCheckUpdates: boolean
  checkingUpdate: boolean
  updateBusy: boolean
  updateStatusText: string | null
  hasAvailableUpdate: boolean
  availableUpdateSummary: AvailableUpdateSummary | null
  onToggleAutoCheckUpdates: (checked: boolean) => void
  onCheckUpdate: () => void
  activeTaskCount: number
  scheduledCount: number
  sendingCount: number
  updatePhase: UpdateDialogPhase
  updateProgress: UpdateDownloadProgress
  updateErrorMessage: string | null
  onInstallUpdate: () => void
}

function InlineFormattedText({ text }: { text: string }) {
  const tokens = React.useMemo(() => parseInlineMarkdown(text), [text])
  return (
    <>
      {tokens.map((token, idx) => {
        if (token.type === 'bold') {
          return (
            <strong key={idx} className="font-semibold text-foreground">
              {token.value}
            </strong>
          )
        }
        if (token.type === 'code') {
          return (
            <code
              key={idx}
              className="mx-0.5 rounded bg-muted px-1.5 py-0.5 font-mono text-[11px] text-foreground"
            >
              {token.value}
            </code>
          )
        }
        return <React.Fragment key={idx}>{token.value}</React.Fragment>
      })}
    </>
  )
}

function getSectionAccentDotClass(title: string): string {
  if (title.includes('新增') || title.includes('新功能')) {
    return 'bg-cobalt'
  }
  if (title.includes('优化') || title.includes('改进') || title.includes('变更')) {
    return 'bg-success'
  }
  if (title.includes('修复') || title.includes('安全')) {
    return 'bg-warning'
  }
  return 'bg-muted-foreground/60'
}

function PendingReleaseNotesBody({ body }: { body?: string }) {
  const blocks = React.useMemo(() => parseReleaseNotesBody(body), [body])

  if (blocks.length === 0) {
    return (
      <p className="text-xs leading-relaxed text-muted-foreground">
        此版本未附带额外更新说明。
      </p>
    )
  }

  return (
    <div className="space-y-1.5 text-xs leading-[1.65] text-foreground/85 select-text">
      {blocks.map((block, idx) => {
        if (block.type === 'heading') {
          return (
            <h4
              key={idx}
              className="flex items-center gap-2 pt-2 text-xs font-semibold tracking-tight text-foreground first:pt-0"
            >
              <span
                className={cn(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  getSectionAccentDotClass(block.text)
                )}
                aria-hidden="true"
              />
              <span>{block.text}</span>
            </h4>
          )
        }
        if (block.type === 'bullet') {
          return (
            <div key={idx} className="flex items-start gap-2.5 pl-0.5">
              <span
                className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-info/75"
                aria-hidden="true"
              />
              <span className="min-w-0 flex-1 break-words">
                <InlineFormattedText text={block.text} />
              </span>
            </div>
          )
        }
        return (
          <p key={idx} className="break-words">
            <InlineFormattedText text={block.text} />
          </p>
        )
      })}
    </div>
  )
}

export function SettingsUpdatesTab({
  appVersion,
  autoCheckUpdates,
  checkingUpdate,
  updateBusy,
  updateStatusText,
  hasAvailableUpdate,
  availableUpdateSummary,
  onToggleAutoCheckUpdates,
  onCheckUpdate,
  activeTaskCount,
  scheduledCount,
  sendingCount,
  updatePhase,
  updateProgress,
  updateErrorMessage,
  onInstallUpdate,
}: SettingsUpdatesTabProps) {
  const pendingReleaseDate = React.useMemo(
    () => formatChangelogDate(availableUpdateSummary?.date),
    [availableUpdateSummary?.date]
  )

  const isDownloading = updatePhase === 'downloading'
  const isInstalling =
    updatePhase === 'ready-to-install' || updatePhase === 'installing'
  const isTransferring = isDownloading || isInstalling

  const downloadProgressSummary = React.useMemo(() => {
    if (updateProgress.total !== null) {
      return `${formatBytes(updateProgress.downloaded)} / ${formatBytes(updateProgress.total)}`
    }
    if (updateProgress.downloaded > 0) {
      return `已下载 ${formatBytes(updateProgress.downloaded)}`
    }
    return '正在连接下载服务器…'
  }, [updateProgress.downloaded, updateProgress.total])

  const [copyingLog, setCopyingLog] = React.useState(false)
  const [openingLogDir, setOpeningLogDir] = React.useState(false)
  const isDesktopRuntime = React.useMemo(() => isTauriRuntime(), [])

  const handleOpenExternalUrl = React.useCallback(async (url: string) => {
    try {
      await openExternalUrl(url)
    } catch (err) {
      toast.error(extractErrorMessage(err, '无法打开外部链接'))
    }
  }, [])

  const handleCopyDiagnosticLog = React.useCallback(async () => {
    if (!isDesktopRuntime || copyingLog) return
    setCopyingLog(true)
    try {
      const logText = await getDiagnosticLogText()
      await navigator.clipboard.writeText(logText)
      toast.success('已复制脱敏诊断日志')
    } catch (err) {
      toast.error(extractErrorMessage(err, '复制诊断日志失败'))
    } finally {
      setCopyingLog(false)
    }
  }, [copyingLog, isDesktopRuntime])

  const handleOpenLogDirectory = React.useCallback(async () => {
    if (!isDesktopRuntime || openingLogDir) return
    setOpeningLogDir(true)
    try {
      await openLogDirectory()
    } catch (err) {
      toast.error(extractErrorMessage(err, '无法打开日志目录'))
    } finally {
      setOpeningLogDir(false)
    }
  }, [isDesktopRuntime, openingLogDir])

  return (
    <div className="space-y-5">
      {/* Version & Auto-Check Settings */}
      <section>
        <h2 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
          版本与更新
        </h2>
        <div className="divide-y divide-border/40 overflow-hidden rounded-xl bg-zinc-100/75 dark:bg-zinc-900/70">
          <div
            data-setting-id="updates-check"
            className="flex items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 items-center gap-2">
              <span className="text-[13px] font-medium text-foreground">
                DMail
              </span>
              <span className="font-mono text-xs tabular-nums text-muted-foreground">
                {formatVersionTag(appVersion)}
              </span>
            </div>

            <div className="flex shrink-0 items-center gap-3">
              {(hasAvailableUpdate || updateStatusText) && (
                <span
                  className={cn(
                    'max-w-[180px] truncate text-xs',
                    hasAvailableUpdate
                      ? 'font-medium text-cobalt'
                      : updateStatusText?.includes('失败')
                        ? 'text-destructive'
                        : 'text-muted-foreground'
                  )}
                >
                  {updateStatusText || '发现新版本'}
                </span>
              )}

              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={updateBusy || isTransferring}
                onClick={onCheckUpdate}
                className="h-8 shrink-0 bg-surface dark:bg-zinc-800/80"
              >
                {checkingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {checkingUpdate
                  ? '检查中…'
                  : hasAvailableUpdate
                    ? '重新检查'
                    : '检查更新'}
              </Button>
            </div>
          </div>

          <div
            data-setting-id="updates-auto"
            className="flex items-center justify-between gap-4 px-4 py-3"
          >
            <div className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
              启动时自动检查更新
            </div>
            <Switch
              aria-label="启动时自动检查更新"
              checked={autoCheckUpdates}
              onCheckedChange={onToggleAutoCheckUpdates}
            />
          </div>

          <button
            type="button"
            data-setting-id="updates-changelog"
            onClick={() => void handleOpenExternalUrl(GITHUB_RELEASES_URL)}
            className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-zinc-200/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-zinc-800/55"
          >
            <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
              更新日志
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span>GitHub Releases</span>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/70 transition-colors group-hover:text-foreground" />
            </span>
          </button>
        </div>
      </section>

      {/* Inline Available Update Section */}
      {hasAvailableUpdate && availableUpdateSummary && (
        <section
          data-setting-id="updates-available"
          className="space-y-3.5 rounded-xl bg-info-subtle/40 p-4 ring-1 ring-info/20 dark:bg-info-subtle/20"
        >
          {/* Version Upgrade Header */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-info-subtle text-info-foreground">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                发现新版本
              </h3>
              <div className="inline-flex items-center gap-1.5">
                <Badge variant="secondary" className="tabular-nums">
                  {formatVersionTag(appVersion)}
                </Badge>
                <ArrowRight className="h-3 w-3 shrink-0 text-muted-foreground" />
                <Badge variant="cobalt" className="tabular-nums font-semibold">
                  {formatVersionTag(availableUpdateSummary.version)}
                </Badge>
              </div>
            </div>
            {pendingReleaseDate && (
              <span className="inline-flex items-center gap-1 tabular-nums text-[11px] text-muted-foreground">
                <Calendar className="h-3 w-3" />
                {pendingReleaseDate}
              </span>
            )}
          </div>

          {/* Pending Release Notes */}
          <div className="max-h-[220px] overflow-y-auto rounded-lg bg-surface/85 px-3.5 py-3 dark:bg-zinc-900/60">
            <PendingReleaseNotesBody body={availableUpdateSummary.body} />
          </div>

          {/* Active Task Risk Alerts */}
          {sendingCount > 0 ? (
            <Alert variant="destructive">
              <AlertTriangle />
              <AlertTitle className="text-xs font-semibold">
                当前有邮件正在发送中
              </AlertTitle>
              <AlertDescription>
                当前有{' '}
                <span className="tabular-nums font-semibold">
                  {sendingCount}
                </span>{' '}
                封正在发送
                {scheduledCount > 0 && (
                  <>
                    、
                    <span className="tabular-nums font-semibold">
                      {scheduledCount}
                    </span>{' '}
                    封待发定时
                  </>
                )}
                的邮件任务。安装更新将关闭并重启 DMail，可能中断当前发信；建议等待发信完成后再安装重启。
              </AlertDescription>
            </Alert>
          ) : activeTaskCount > 0 ? (
            <Alert variant="info">
              <Info />
              <AlertTitle className="text-xs font-semibold">
                当前有待发定时任务
              </AlertTitle>
              <AlertDescription>
                当前有{' '}
                <span className="tabular-nums font-semibold">
                  {scheduledCount}
                </span>{' '}
                条待发定时任务，安装并重启 DMail 后会自动继续调度。
              </AlertDescription>
            </Alert>
          ) : null}

          {/* Downloading Progress */}
          {isDownloading && (
            <div className="space-y-2 rounded-lg bg-surface/85 px-3.5 py-3 dark:bg-zinc-900/60">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
                  正在下载更新包…
                </span>
                <div className="flex shrink-0 items-center gap-2 tabular-nums text-[11px] text-muted-foreground">
                  <span>{downloadProgressSummary}</span>
                  {updateProgress.percent !== null && (
                    <span className="font-semibold text-foreground">
                      {updateProgress.percent}%
                    </span>
                  )}
                </div>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/80">
                {updateProgress.percent !== null ? (
                  <div
                    className="h-full rounded-full bg-cobalt transition-[width] duration-150 ease-out"
                    style={{
                      width: `${Math.max(2, Math.min(100, updateProgress.percent))}%`,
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

          {/* Installing / Ready-to-Install Progress */}
          {isInstalling && (
            <div className="space-y-2 rounded-lg bg-surface/85 px-3.5 py-3 dark:bg-zinc-900/60">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="inline-flex items-center gap-1.5 font-medium text-foreground">
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-cobalt" />
                  正在安装更新并准备重启…
                </span>
                <span className="shrink-0 tabular-nums text-[11px] font-semibold text-foreground">
                  100%
                </span>
              </div>

              <div className="h-1.5 w-full overflow-hidden rounded-full bg-border/80">
                <div className="h-full w-full animate-pulse rounded-full bg-cobalt" />
              </div>

              <p className="text-[11px] text-muted-foreground">
                更新过程中请勿手动关闭窗口，安装完成后将自动重启 DMail。
              </p>
            </div>
          )}

          {/* Error Alert */}
          {updatePhase === 'error' && (
            <Alert variant="destructive">
              <XCircle />
              <AlertTitle className="text-xs font-semibold">
                更新失败
              </AlertTitle>
              <AlertDescription className="break-words select-text">
                {updateErrorMessage || '下载或安装更新时发生错误，请稍后重试。'}
              </AlertDescription>
            </Alert>
          )}

          {/* Action Row */}
          <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
            <Button
              type="button"
              size="sm"
              variant={
                isTransferring
                  ? 'cobalt'
                  : sendingCount > 0 && updatePhase !== 'error'
                    ? 'destructive'
                    : 'cobalt'
              }
              disabled={isTransferring}
              onClick={onInstallUpdate}
            >
              {isDownloading ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  正在下载…
                </>
              ) : isInstalling ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  正在安装…
                </>
              ) : updatePhase === 'error' ? (
                <>
                  <RefreshCw className="h-3.5 w-3.5" />
                  重试下载并安装
                </>
              ) : sendingCount > 0 ? (
                <>
                  <AlertTriangle className="h-3.5 w-3.5" />
                  已知晓风险，立即下载并安装
                </>
              ) : (
                <>
                  <Download className="h-3.5 w-3.5" />
                  立即下载并安装
                </>
              )}
            </Button>
          </div>
        </section>
      )}

      {/* About & Support */}
      <section>
        <h2 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
          关于与支持
        </h2>
        <div className="divide-y divide-border/40 overflow-hidden rounded-xl bg-zinc-100/75 dark:bg-zinc-900/70">
          <button
            type="button"
            data-setting-id="updates-github"
            onClick={() => void handleOpenExternalUrl(GITHUB_REPO_URL)}
            className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-zinc-200/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-zinc-800/55"
          >
            <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
              GitHub 仓库
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span className="font-mono">LongXingLuoLuo/DMail</span>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/70 transition-colors group-hover:text-foreground" />
            </span>
          </button>

          <button
            type="button"
            data-setting-id="updates-feedback"
            onClick={() =>
              void handleOpenExternalUrl(buildBugReportUrl(appVersion))
            }
            className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-zinc-200/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-zinc-800/55"
          >
            <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
              报告问题
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span>Bug 报告</span>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/70 transition-colors group-hover:text-foreground" />
            </span>
          </button>

          <button
            type="button"
            data-setting-id="updates-feature-request"
            onClick={() =>
              void handleOpenExternalUrl(GITHUB_FEATURE_REQUEST_URL)
            }
            className="group flex w-full items-center justify-between gap-4 px-4 py-3 text-left transition-colors hover:bg-zinc-200/50 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-inset focus-visible:ring-ring dark:hover:bg-zinc-800/55"
          >
            <span className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
              功能建议
            </span>
            <span className="flex shrink-0 items-center gap-1.5 text-xs text-muted-foreground">
              <span>新功能与改进</span>
              <ExternalLink className="h-3.5 w-3.5 text-muted-foreground/70 transition-colors group-hover:text-foreground" />
            </span>
          </button>

          <div
            data-setting-id="updates-diagnostic-log"
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3"
          >
            <div className="flex min-w-0 flex-1 items-center gap-1.5">
              <span className="text-[13px] font-medium text-foreground">
                运行日志
              </span>
              <SettingHelpTip content="按天本地落盘（最多保留 7 天），复制导出时会自动脱敏本机路径、邮箱地址与常见凭证，可用于问题排查" />
            </div>

            <div className="flex shrink-0 items-center gap-1.5">
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={!isDesktopRuntime || copyingLog}
                title={
                  !isDesktopRuntime ? '仅桌面端运行环境可用' : undefined
                }
                onClick={() => void handleCopyDiagnosticLog()}
                className="h-8 shrink-0 bg-surface dark:bg-zinc-800/80"
              >
                {copyingLog ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <Copy className="h-3.5 w-3.5" />
                )}
                {copyingLog ? '复制中…' : '复制脱敏日志'}
              </Button>

              <Tooltip>
                <TooltipTrigger asChild>
                  <span className="inline-flex">
                    <Button
                      type="button"
                      variant="ghost"
                      size="icon"
                      aria-label="打开日志目录"
                      disabled={!isDesktopRuntime || openingLogDir}
                      onClick={() => void handleOpenLogDirectory()}
                      className="h-8 w-8 shrink-0 text-muted-foreground hover:text-foreground"
                    >
                      {openingLogDir ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <FolderOpen className="h-3.5 w-3.5" />
                      )}
                    </Button>
                  </span>
                </TooltipTrigger>
                <TooltipContent side="top" sideOffset={6} className="text-xs">
                  {!isDesktopRuntime
                    ? '打开日志目录（仅桌面端可用）'
                    : '打开日志目录'}
                </TooltipContent>
              </Tooltip>
            </div>
          </div>
        </div>
      </section>
    </div>
  )
}
