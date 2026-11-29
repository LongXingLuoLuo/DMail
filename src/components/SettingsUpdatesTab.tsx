import * as React from 'react'
import {
  ArrowUpCircle,
  Calendar,
  Loader2,
  RefreshCw,
  ScrollText,
  Sparkles,
} from 'lucide-react'
import changelogRaw from '../../CHANGELOG.md?raw'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Switch } from '@/components/ui/switch'
import {
  formatChangelogDate,
  formatVersionTag,
  normalizeVersionCore,
  parseInlineMarkdown,
  parseKeepAChangelog,
  parseReleaseNotesBody,
} from '@/lib/changelog'
import { cn } from '@/lib/utils'
import type { AvailableUpdateSummary } from '@/types/dmail'

const CHANGELOG_RELEASES = parseKeepAChangelog(changelogRaw)

interface SettingsUpdatesTabProps {
  appVersion: string
  autoCheckUpdates: boolean
  checkingUpdate: boolean
  updateBusy: boolean
  updateStatusText: string | null
  hasAvailableUpdate: boolean
  availableUpdateSummary: AvailableUpdateSummary | null
  onToggleAutoCheckUpdates: (checked: boolean) => void
  onCheckUpdate: () => void
  onOpenUpdateDialog: () => void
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
              className="mx-0.5 rounded border border-border/80 bg-muted/75 px-1 py-0.5 tabular-mono text-[11px] text-foreground"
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
        此版本未附带额外更新说明，点击右上角按钮可查看详情并更新。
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
  onOpenUpdateDialog,
}: SettingsUpdatesTabProps) {
  const normalizedAppVersion = React.useMemo(
    () => normalizeVersionCore(appVersion),
    [appVersion]
  )

  const pendingReleaseDate = React.useMemo(
    () => formatChangelogDate(availableUpdateSummary?.date),
    [availableUpdateSummary?.date]
  )

  return (
    <div className="space-y-5">
      {/* Software Update & About */}
      <Card className="divide-y divide-border">
        <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="text-sm font-semibold text-foreground">
                软件更新与关于
              </h2>
              <span className="text-xs font-medium text-muted-foreground">
                DMail
              </span>
              <Badge variant="secondary" className="tabular-mono">
                {formatVersionTag(appVersion)}
              </Badge>
              {hasAvailableUpdate ? (
                <Badge variant="cobalt" className="gap-1">
                  <span className="h-1.5 w-1.5 rounded-full bg-info" />
                  {updateStatusText || '发现新版本'}
                </Badge>
              ) : updateStatusText ? (
                <Badge
                  variant={
                    updateStatusText.includes('失败') ? 'destructive' : 'neutral'
                  }
                >
                  {updateStatusText}
                </Badge>
              ) : null}
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              检查 GitHub Releases 最新正式版并在应用内安全下载安装
            </p>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
            {hasAvailableUpdate ? (
              <>
                <Button
                  type="button"
                  variant="cobalt"
                  size="sm"
                  onClick={onOpenUpdateDialog}
                >
                  <ArrowUpCircle className="h-3.5 w-3.5" />
                  查看新版本并更新
                </Button>
                <Button
                  type="button"
                  variant="outline"
                  size="sm"
                  disabled={updateBusy}
                  onClick={onCheckUpdate}
                >
                  {checkingUpdate ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RefreshCw className="h-3.5 w-3.5" />
                  )}
                  重新检查
                </Button>
              </>
            ) : (
              <Button
                type="button"
                variant="outline"
                size="sm"
                disabled={updateBusy}
                onClick={onCheckUpdate}
              >
                {checkingUpdate ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                ) : (
                  <RefreshCw className="h-3.5 w-3.5" />
                )}
                {checkingUpdate ? '检查中…' : '检查更新'}
              </Button>
            )}
          </div>
        </div>

        <div className="flex items-center justify-between gap-4 px-5 py-4">
          <div className="min-w-0 flex-1">
            <div className="text-[13px] font-medium text-foreground">
              启动时自动检查更新
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              打开 DMail 时静默检查 GitHub Releases 是否有新版本，发现后弹窗提醒
            </p>
          </div>
          <Switch
            checked={autoCheckUpdates}
            onCheckedChange={onToggleAutoCheckUpdates}
          />
        </div>
      </Card>

      {/* Highlighted Pending Update Release Notes */}
      {hasAvailableUpdate && availableUpdateSummary && (
        <Card className="overflow-hidden border-info/35 bg-info-subtle/45 dark:bg-info-subtle/30">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-info/20 px-5 py-3.5">
            <div className="flex min-w-0 flex-wrap items-center gap-2">
              <div className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md border border-info/25 bg-surface text-info-foreground dark:bg-info-subtle">
                <Sparkles className="h-3.5 w-3.5" />
              </div>
              <h3 className="text-sm font-semibold text-foreground">
                新版本更新说明
              </h3>
              <Badge variant="cobalt" className="tabular-mono font-semibold">
                {formatVersionTag(availableUpdateSummary.version)}
              </Badge>
              {pendingReleaseDate && (
                <span className="inline-flex items-center gap-1 tabular-mono text-[11px] text-muted-foreground">
                  <Calendar className="h-3 w-3" />
                  {pendingReleaseDate}
                </span>
              )}
            </div>
            <Button
              type="button"
              variant="cobalt"
              size="sm"
              className="shrink-0"
              onClick={onOpenUpdateDialog}
            >
              <ArrowUpCircle className="h-3.5 w-3.5" />
              查看新版本并更新
            </Button>
          </div>

          <div className="px-5 py-4">
            <PendingReleaseNotesBody body={availableUpdateSummary.body} />
          </div>
        </Card>
      )}

      {/* Local Changelog Timeline */}
      <Card className="overflow-hidden">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-5 py-3.5">
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-2">
              <ScrollText className="h-4 w-4 shrink-0 text-muted-foreground" />
              <h2 className="text-sm font-semibold text-foreground">更新日志</h2>
            </div>
            <p className="mt-0.5 text-xs text-muted-foreground">
              记录 DMail 各版本的功能演进、体验优化与问题修复
            </p>
          </div>
          {CHANGELOG_RELEASES.length > 0 && (
            <span className="shrink-0 tabular-mono text-[11px] text-muted-foreground">
              共 {CHANGELOG_RELEASES.length} 条版本记录
            </span>
          )}
        </div>

        {CHANGELOG_RELEASES.length === 0 ? (
          <div className="px-6 py-10 text-center text-xs text-muted-foreground">
            暂无更新日志记录
          </div>
        ) : (
          <div className="px-5 py-5">
            {CHANGELOG_RELEASES.map((release, releaseIdx) => {
              const isLast = releaseIdx === CHANGELOG_RELEASES.length - 1
              const isCurrentVersion =
                !release.isUnreleased &&
                normalizeVersionCore(release.version) === normalizedAppVersion

              return (
                <div
                  key={`${release.version}-${releaseIdx}`}
                  className={cn('relative flex gap-3.5', !isLast && 'pb-6')}
                >
                  {/* Timeline Rail */}
                  <div
                    className="relative flex w-4 shrink-0 flex-col items-center"
                    aria-hidden="true"
                  >
                    <span
                      className={cn(
                        'relative z-10 mt-1.5 rounded-full',
                        isCurrentVersion
                          ? 'h-2.5 w-2.5 bg-cobalt ring-4 ring-info-subtle'
                          : release.isUnreleased
                            ? 'h-2.5 w-2.5 border-2 border-muted-foreground/55 bg-surface'
                            : 'h-2 w-2 bg-muted-foreground/45'
                      )}
                    />
                    {!isLast && (
                      <span className="mt-1.5 w-px flex-1 bg-border" />
                    )}
                  </div>

                  {/* Release Block */}
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      {release.isUnreleased ? (
                        <>
                          <Badge
                            variant="outline"
                            className="tabular-mono font-semibold"
                          >
                            Unreleased
                          </Badge>
                          <Badge variant="neutral">开发预览</Badge>
                        </>
                      ) : (
                        <>
                          <Badge
                            variant={isCurrentVersion ? 'cobalt' : 'secondary'}
                            className="tabular-mono font-semibold"
                          >
                            {formatVersionTag(release.version)}
                          </Badge>
                          {isCurrentVersion && (
                            <Badge variant="success">当前版本</Badge>
                          )}
                        </>
                      )}

                      {release.date && (
                        <span className="inline-flex items-center gap-1 tabular-mono text-[11px] text-muted-foreground">
                          <Calendar className="h-3 w-3" />
                          {release.date}
                        </span>
                      )}
                    </div>

                    <div className="mt-2.5 space-y-3.5 rounded-md border border-border/75 bg-muted/20 px-4 py-3.5 dark:bg-muted/25">
                      {release.looseItems.length > 0 && (
                        <ul className="space-y-1.5 select-text">
                          {release.looseItems.map((item, itemIdx) => (
                            <li
                              key={itemIdx}
                              className="flex items-start gap-2.5 text-xs leading-[1.65] text-foreground/85"
                            >
                              <span
                                className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/65"
                                aria-hidden="true"
                              />
                              <span className="min-w-0 flex-1 break-words">
                                <InlineFormattedText text={item} />
                              </span>
                            </li>
                          ))}
                        </ul>
                      )}

                      {release.sections.map((section, sectionIdx) => (
                        <div key={`${section.title}-${sectionIdx}`}>
                          <div className="flex items-center gap-2">
                            <span
                              className={cn(
                                'h-1.5 w-1.5 shrink-0 rounded-full',
                                getSectionAccentDotClass(section.title)
                              )}
                              aria-hidden="true"
                            />
                            <h3 className="text-xs font-semibold text-foreground">
                              {section.title}
                            </h3>
                          </div>
                          <ul className="mt-2 space-y-1.5 select-text">
                            {section.items.map((item, itemIdx) => (
                              <li
                                key={itemIdx}
                                className="flex items-start gap-2.5 text-xs leading-[1.65] text-foreground/85"
                              >
                                <span
                                  className="mt-[8px] h-1 w-1 shrink-0 rounded-full bg-muted-foreground/65"
                                  aria-hidden="true"
                                />
                                <span className="min-w-0 flex-1 break-words">
                                  <InlineFormattedText text={item} />
                                </span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </Card>
    </div>
  )
}
