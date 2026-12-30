import { SettingsShortcutsTab } from '@/components/SettingsShortcutsTab'
import { SettingsUpdatesTab } from '@/components/SettingsUpdatesTab'
import type { UpdateDialogPhase } from '@/components/UpdateDialog'
import {
  searchSettings,
  type SettingsSearchItem,
} from '@/components/settings/settings-search'
import { Button } from '@/components/ui/button'
import {
  Dialog,
  DialogClose,
  DialogContent,
  DialogDescription,
  DialogTitle,
} from '@/components/ui/dialog'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { ScrollArea } from '@/components/ui/scroll-area'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import { usePrivacy } from '@/lib/privacy'
import type { UpdateDownloadProgress } from '@/lib/updater'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  AvailableUpdateSummary,
  SettingsTab,
  ThemeMode,
} from '@/types/dmail'
import {
  Clock,
  HelpCircle,
  Image,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  X,
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

export interface SettingsDialogProps {
  open: boolean
  onOpenChange: (open: boolean) => void
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  settings: AppSettings
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  appVersion: string
  checkingUpdate: boolean
  updateBusy: boolean
  updateStatusText: string | null
  hasAvailableUpdate: boolean
  availableUpdateSummary?: AvailableUpdateSummary | null
  onCheckUpdate: () => void
  activeTaskCount: number
  scheduledCount: number
  sendingCount: number
  updatePhase: UpdateDialogPhase
  updateProgress: UpdateDownloadProgress
  updateErrorMessage: string | null
  onInstallUpdate: () => void
}

interface NavItemConfig {
  id: SettingsTab
  label: string
  icon: React.ComponentType<{ className?: string }>
}

interface NavGroupConfig {
  id: string
  title: string
  items: NavItemConfig[]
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
      <TooltipContent side="right" sideOffset={8} className="max-w-[260px] text-xs font-normal leading-relaxed">
        {content}
      </TooltipContent>
    </Tooltip>
  )
}

const NAV_GROUPS: NavGroupConfig[] = [
  {
    id: 'general',
    title: '常规与偏好',
    items: [
      {
        id: 'appearance',
        label: '外观与隐私',
        icon: Palette,
      },
      {
        id: 'runtime',
        label: '运行与通知',
        icon: ShieldCheck,
      },
      {
        id: 'scheduling',
        label: '定时发送',
        icon: Clock,
      },
      {
        id: 'attachments',
        label: '附件与压缩',
        icon: Image,
      },
    ],
  },
  {
    id: 'app',
    title: '应用',
    items: [
      {
        id: 'shortcuts',
        label: '快捷键',
        icon: Keyboard,
      },
      {
        id: 'updates',
        label: '更新与关于',
        icon: RefreshCw,
      },
    ],
  },
]

const ALL_NAV_ITEMS: NavItemConfig[] = NAV_GROUPS.flatMap((group) => group.items)

export function SettingsDialog({
  open,
  onOpenChange,
  activeTab,
  onTabChange,
  settings,
  onUpdateSettings,
  appVersion,
  checkingUpdate,
  updateBusy,
  updateStatusText,
  hasAvailableUpdate,
  availableUpdateSummary = null,
  onCheckUpdate,
  activeTaskCount,
  scheduledCount,
  sendingCount,
  updatePhase,
  updateProgress,
  updateErrorMessage,
  onInstallUpdate,
}: SettingsDialogProps) {
  const { privacyMode, setPrivacyMode } = usePrivacy()

  // Missed grace threshold input state (1-300 seconds)
  const [graceSecondsInput, setGraceSecondsInput] = React.useState(
    String(settings.missedGraceSeconds)
  )
  const [searchQuery, setSearchQuery] = React.useState('')
  const [highlightedSettingId, setHighlightedSettingId] = React.useState<string | null>(
    null
  )

  const contentContainerRef = React.useRef<HTMLDivElement | null>(null)
  const pendingScrollTargetRef = React.useRef<{
    id: string
    fallbackId?: string
  } | null>(null)
  const highlightTimerRef = React.useRef<number | null>(null)

  const preventClose =
    updatePhase === 'downloading' ||
    updatePhase === 'ready-to-install' ||
    updatePhase === 'installing'

  const closeBehaviorValue: 'always' | 'when_active' | 'exit' =
    settings.alwaysMinimizeToTray
      ? 'always'
      : settings.closeToTray
        ? 'when_active'
        : 'exit'

  const trimmedQuery = searchQuery.trim()
  const searchResults = React.useMemo(
    () => searchSettings(trimmedQuery),
    [trimmedQuery]
  )

  React.useEffect(() => {
    setGraceSecondsInput(String(settings.missedGraceSeconds))
  }, [settings.missedGraceSeconds])

  // Clear transient search & highlight state when dialog closes
  React.useEffect(() => {
    if (!open) {
      setSearchQuery('')
      setHighlightedSettingId(null)
      pendingScrollTargetRef.current = null
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
        highlightTimerRef.current = null
      }
    }
  }, [open])

  React.useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current)
      }
    }
  }, [])

  const scrollToSettingId = React.useCallback(
    (settingId: string, fallbackId?: string) => {
      window.requestAnimationFrame(() => {
        const container = contentContainerRef.current
        if (!container) return
        let resolvedId = settingId
        let target = container.querySelector<HTMLElement>(
          `[data-setting-id="${settingId}"]`
        )
        if (!target && fallbackId) {
          const fallbackTarget = container.querySelector<HTMLElement>(
            `[data-setting-id="${fallbackId}"]`
          )
          if (fallbackTarget) {
            target = fallbackTarget
            resolvedId = fallbackId
          }
        }
        if (target) {
          target.scrollIntoView({ behavior: 'smooth', block: 'center' })
        }
        setHighlightedSettingId(resolvedId)
        if (highlightTimerRef.current !== null) {
          window.clearTimeout(highlightTimerRef.current)
        }
        highlightTimerRef.current = window.setTimeout(() => {
          setHighlightedSettingId((prev) =>
            prev === resolvedId ? null : prev
          )
          highlightTimerRef.current = null
        }, 1500)
      })
    },
    []
  )

  React.useEffect(() => {
    const pendingTarget = pendingScrollTargetRef.current
    if (!pendingTarget || !open) return
    pendingScrollTargetRef.current = null
    scrollToSettingId(pendingTarget.id, pendingTarget.fallbackId)
  }, [activeTab, open, scrollToSettingId])

  const handleSelectSearchResult = (item: SettingsSearchItem) => {
    setSearchQuery('')
    if (item.tab === activeTab) {
      scrollToSettingId(item.id, item.fallbackId)
    } else {
      pendingScrollTargetRef.current = {
        id: item.id,
        fallbackId: item.fallbackId,
      }
      onTabChange(item.tab)
    }
  }

  const commitGraceSeconds = async () => {
    const parsed = Number.parseInt(graceSecondsInput.trim(), 10)
    if (Number.isNaN(parsed) || parsed < 1 || parsed > 300) {
      toast.error('触发迟到宽限阈值需为 1–300 之间的整数（秒）')
      setGraceSecondsInput(String(settings.missedGraceSeconds))
      return
    }
    if (parsed === settings.missedGraceSeconds) return
    await onUpdateSettings({ missedGraceSeconds: parsed })
  }

  const handleOpenChange = (nextOpen: boolean) => {
    if (!nextOpen && preventClose) return
    onOpenChange(nextOpen)
  }

  const settingHighlightClass = (id: string) =>
    cn(
      '-mx-2.5 rounded-lg px-2.5 transition-colors duration-300',
      highlightedSettingId === id &&
        'bg-cobalt/[0.08] ring-1 ring-cobalt/45 dark:bg-cobalt/[0.14]'
    )

  const renderSearchBox = (inputId: string) => (
    <div className="relative">
      <Search
        className="pointer-events-none absolute left-2.5 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-muted-foreground"
        aria-hidden="true"
      />
      <Input
        id={inputId}
        type="text"
        value={searchQuery}
        onChange={(e) => setSearchQuery(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Escape' && searchQuery.trim().length > 0) {
            e.preventDefault()
            e.stopPropagation()
            setSearchQuery('')
          } else if (e.key === 'Enter' && searchResults.length > 0) {
            e.preventDefault()
            handleSelectSearchResult(searchResults[0])
          }
        }}
        placeholder="搜索设置"
        aria-label="搜索设置"
        className="h-8 bg-surface pl-8 pr-7 text-xs shadow-none"
      />
      {searchQuery && (
        <button
          type="button"
          onClick={() => setSearchQuery('')}
          aria-label="清空搜索"
          className="absolute right-1.5 top-1/2 flex h-5 w-5 -translate-y-1/2 items-center justify-center rounded text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
        >
          <X className="h-3 w-3" />
        </button>
      )}
    </div>
  )

  const renderSearchResultList = () => {
    if (searchResults.length === 0) {
      return (
        <div className="px-2.5 py-6 text-center text-xs text-muted-foreground">
          未找到匹配的设置项
        </div>
      )
    }

    return (
      <div className="space-y-0.5 py-1" role="listbox" aria-label="设置搜索结果">
        {searchResults.map((item) => (
          <button
            key={item.id}
            type="button"
            role="option"
            aria-selected={false}
            onClick={() => handleSelectSearchResult(item)}
            className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-zinc-200/55 dark:hover:bg-zinc-800/70"
          >
            <span className="line-clamp-1 text-[13px] font-medium text-foreground">
              {item.title}
            </span>
            <span className="mt-0.5 text-[11px] text-muted-foreground">
              {item.tabLabel}
            </span>
          </button>
        ))}
      </div>
    )
  }

  return (
    <Dialog open={open} onOpenChange={handleOpenChange}>
      <DialogContent
        hideCloseButton
        onOpenAutoFocus={(e) => e.preventDefault()}
        onEscapeKeyDown={(e) => {
          if (preventClose) {
            e.preventDefault()
            return
          }
          if (searchQuery.trim().length > 0) {
            e.preventDefault()
            setSearchQuery('')
          }
        }}
        onPointerDownOutside={(e) => {
          if (preventClose) e.preventDefault()
        }}
        onInteractOutside={(e) => {
          if (preventClose) e.preventDefault()
        }}
        className="flex h-[min(620px,84vh)] w-[calc(100vw-2rem)] max-w-[840px] flex-col gap-0 overflow-hidden rounded-xl border border-border/80 bg-surface p-0 shadow-2xl sm:flex-row"
      >
        <DialogTitle className="sr-only">设置</DialogTitle>
        <DialogDescription className="sr-only">
          管理外观、运行保护、定时发送、附件压缩、快捷键与软件更新
        </DialogDescription>

        {/* Mobile / Narrow Top Bar (< sm) */}
        <div className="shrink-0 border-b border-border/70 bg-panel px-3 pb-2.5 pt-3 sm:hidden">
          <div className="flex items-center gap-2">
            <div className="min-w-0 flex-1">
              {renderSearchBox('settings-search-mobile')}
            </div>
            {!preventClose && (
              <DialogClose
                aria-label="关闭"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-md text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring/60"
              >
                <X className="h-4 w-4" />
              </DialogClose>
            )}
          </div>

          {trimmedQuery ? (
            <div className="mt-2 max-h-44 overflow-y-auto rounded-md border border-border/60 bg-surface p-1">
              {renderSearchResultList()}
            </div>
          ) : (
            <div className="relative -mx-3 mt-2.5">
              <nav
                aria-label="设置分类"
                className="flex items-center gap-1 overflow-x-auto px-3 pb-0.5 pr-8"
              >
                {ALL_NAV_ITEMS.map((item) => {
                  const Icon = item.icon
                  const isActive = activeTab === item.id
                  return (
                    <button
                      key={item.id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => onTabChange(item.id)}
                      className={cn(
                        'inline-flex shrink-0 items-center gap-1.5 rounded-full px-2.5 py-1 text-xs transition-colors',
                        isActive
                          ? 'bg-zinc-200/75 font-medium text-foreground dark:bg-zinc-800/90'
                          : 'text-muted-foreground hover:bg-zinc-200/45 hover:text-foreground dark:hover:bg-zinc-800/50'
                      )}
                    >
                      <Icon className="h-3.5 w-3.5 shrink-0" />
                      <span>{item.label}</span>
                      {item.id === 'updates' && hasAvailableUpdate && (
                        <span
                          className="h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt"
                          aria-label="发现可用更新"
                        />
                      )}
                    </button>
                  )
                })}
              </nav>
              <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-y-0 right-0 w-8 bg-gradient-to-l from-panel via-panel/80 to-transparent"
              />
            </div>
          )}
        </div>

        {/* Desktop Left Sidebar (>= sm) */}
        <aside className="hidden w-[216px] shrink-0 flex-col border-r border-border/70 bg-panel sm:flex">
          <div className="shrink-0 px-3 pb-1.5 pt-3">
            {renderSearchBox('settings-search-desktop')}
          </div>

          <ScrollArea className="min-h-0 flex-1">
            <div className="px-2 pb-3">
              {trimmedQuery ? (
                renderSearchResultList()
              ) : (
                <nav aria-label="设置分类">
                  {NAV_GROUPS.map((group) => (
                    <div key={group.id}>
                      <div className="px-2.5 pb-1 pt-3 text-[11px] font-medium text-muted-foreground">
                        {group.title}
                      </div>
                      <div className="space-y-0.5">
                        {group.items.map((item) => {
                          const Icon = item.icon
                          const isActive = activeTab === item.id
                          return (
                            <button
                              key={item.id}
                              type="button"
                              aria-current={isActive ? 'page' : undefined}
                              onClick={() => onTabChange(item.id)}
                              className={cn(
                                'flex w-full items-center gap-2.5 rounded-md px-2.5 py-1.5 text-[13px] transition-colors',
                                isActive
                                  ? 'bg-zinc-200/75 font-medium text-foreground dark:bg-zinc-800/90'
                                  : 'text-muted-foreground hover:bg-zinc-200/45 hover:text-foreground dark:hover:bg-zinc-800/50'
                              )}
                            >
                              <Icon className="h-3.5 w-3.5 shrink-0 opacity-85" />
                              <span className="min-w-0 flex-1 truncate text-left">
                                {item.label}
                              </span>
                              {item.id === 'updates' && hasAvailableUpdate && (
                                <span
                                  className="h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt"
                                  aria-label="发现可用更新"
                                />
                              )}
                            </button>
                          )
                        })}
                      </div>
                    </div>
                  ))}
                </nav>
              )}
            </div>
          </ScrollArea>
        </aside>

        {/* Right Content Area */}
        <section className="relative flex min-h-0 min-w-0 flex-1 flex-col bg-surface">
          {!preventClose && (
            <DialogClose
              aria-label="关闭"
              className="absolute right-4 top-4 z-10 hidden h-7 w-7 items-center justify-center rounded-md text-muted-foreground/75 transition-colors hover:bg-accent hover:text-foreground focus:outline-none focus:ring-2 focus:ring-ring/60 sm:inline-flex"
            >
              <X className="h-4 w-4" />
            </DialogClose>
          )}

          {/* Scrollable Settings Body */}
          <TooltipProvider delayDuration={200}>
            <ScrollArea className="min-h-0 flex-1">
              <div
                ref={contentContainerRef}
                className="mx-auto w-full max-w-[500px] px-6 pb-8 pt-4 sm:px-4 sm:pt-10"
              >
                {/* 1. Appearance & Privacy */}
                {activeTab === 'appearance' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        外观
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="appearance-theme"
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('appearance-theme')
                          )}
                        >
                          <div className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
                            外观主题
                          </div>

                          <Tabs
                            value={settings.theme}
                            activationMode="manual"
                            onValueChange={(value) => {
                              if (value === settings.theme) return
                              void onUpdateSettings({ theme: value as ThemeMode })
                            }}
                            className="shrink-0"
                          >
                            <TabsList aria-label="外观主题选择">
                              <TabsTrigger value="system">
                                <Monitor className="h-3.5 w-3.5" />
                                跟随系统
                              </TabsTrigger>
                              <TabsTrigger value="light">
                                <Sun className="h-3.5 w-3.5" />
                                浅色
                              </TabsTrigger>
                              <TabsTrigger value="dark">
                                <Moon className="h-3.5 w-3.5" />
                                深色
                              </TabsTrigger>
                            </TabsList>
                          </Tabs>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        隐私
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="appearance-privacy"
                          className={cn(
                            'flex items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('appearance-privacy')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              脱敏模式
                            </span>
                            <SettingHelpTip content="隐藏列表、详情与附件名中的敏感信息，不影响实际发信" />
                          </div>
                          <Switch
                            aria-label="脱敏模式"
                            checked={privacyMode}
                            onCheckedChange={(checked) => setPrivacyMode(checked)}
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 2. Runtime & Notifications */}
                {activeTab === 'runtime' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        运行
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="runtime-autostart"
                          className={cn(
                            'flex items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('runtime-autostart')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              开机自动启动
                            </span>
                            <SettingHelpTip content="登录 Windows 后自动静默启动并驻留托盘" />
                          </div>
                          <Switch
                            aria-label="开机自动启动"
                            checked={settings.autoStartEnabled}
                            onCheckedChange={(checked) =>
                              void onUpdateSettings({ autoStartEnabled: checked })
                            }
                          />
                        </div>

                        <div
                          data-setting-id="runtime-close-behavior"
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('runtime-close-behavior')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <Label
                              htmlFor="settings-close-behavior"
                              className="text-[13px] font-medium text-foreground"
                            >
                              关闭主窗口时
                            </Label>
                            <SettingHelpTip content="右键系统托盘图标可随时彻底退出" />
                          </div>
                          <Select
                            value={closeBehaviorValue}
                            onValueChange={(value) => {
                              if (value === closeBehaviorValue) return
                              if (value === 'always') {
                                void onUpdateSettings({
                                  alwaysMinimizeToTray: true,
                                  closeToTray: true,
                                })
                              } else if (value === 'when_active') {
                                void onUpdateSettings({
                                  alwaysMinimizeToTray: false,
                                  closeToTray: true,
                                })
                              } else if (value === 'exit') {
                                void onUpdateSettings({
                                  alwaysMinimizeToTray: false,
                                  closeToTray: false,
                                })
                              }
                            }}
                          >
                            <SelectTrigger
                              id="settings-close-behavior"
                              className="h-8 w-[224px] shrink-0 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="always">始终常驻系统托盘</SelectItem>
                              <SelectItem value="when_active">
                                有待发任务时最小化到托盘
                              </SelectItem>
                              <SelectItem value="exit">直接退出应用</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        <div
                          data-setting-id="runtime-wakelock"
                          className={cn(
                            'flex items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('runtime-wakelock')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              防休眠保护
                            </span>
                            <SettingHelpTip content="存在待发定时任务时阻止系统进入休眠" />
                          </div>
                          <Switch
                            aria-label="防休眠保护"
                            checked={settings.wakeLockEnabled}
                            onCheckedChange={(checked) =>
                              void onUpdateSettings({ wakeLockEnabled: checked })
                            }
                          />
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        通知
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="runtime-notifications"
                          className={cn(
                            'flex items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('runtime-notifications')
                          )}
                        >
                          <div className="min-w-0 flex-1 text-[13px] font-medium text-foreground">
                            Windows 桌面通知
                          </div>
                          <Switch
                            aria-label="Windows 桌面通知"
                            checked={settings.desktopNotifications}
                            onCheckedChange={(checked) =>
                              void onUpdateSettings({ desktopNotifications: checked })
                            }
                          />
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 3. Scheduling */}
                {activeTab === 'scheduling' && (
                  <div className="space-y-5">
                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        触发宽限
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="scheduling-grace-seconds"
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('scheduling-grace-seconds')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <Label
                              htmlFor="missed-grace-seconds"
                              className="text-[13px] font-medium text-foreground"
                            >
                              触发迟到宽限阈值
                            </Label>
                            <SettingHelpTip content="超过预约时刻该秒数仍未触发则判为错过且不自动补发（范围 1–300 秒）" />
                          </div>
                          <div className="flex shrink-0 items-center gap-2">
                            <Input
                              id="missed-grace-seconds"
                              type="text"
                              inputMode="numeric"
                              value={graceSecondsInput}
                              onChange={(e) =>
                                setGraceSecondsInput(e.target.value.replace(/\D/g, ''))
                              }
                              onBlur={() => void commitGraceSeconds()}
                              onKeyDown={(e) => {
                                if (e.key === 'Enter') {
                                  e.preventDefault()
                                  void commitGraceSeconds()
                                }
                              }}
                              className="h-8 w-24 text-right text-xs tabular-nums"
                            />
                            <span className="text-xs text-muted-foreground">秒</span>
                          </div>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        连接预热
                      </h3>
                      <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                        <div
                          data-setting-id="scheduling-smtp-preconnect"
                          className={cn(
                            'flex items-center justify-between gap-4 py-2.5',
                            settingHighlightClass('scheduling-smtp-preconnect')
                          )}
                        >
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              SMTP 提前建连预热
                            </span>
                            <SettingHelpTip content="到点前提前完成 TCP/TLS 握手与 SMTP 认证，异常时自动回退重连" />
                          </div>
                          <Switch
                            aria-label="SMTP 提前建连预热"
                            checked={settings.smtpPreconnectEnabled}
                            onCheckedChange={(checked) =>
                              void onUpdateSettings({
                                smtpPreconnectEnabled: checked,
                              })
                            }
                          />
                        </div>

                        <div
                          data-setting-id="scheduling-smtp-preconnect-lead"
                          className={cn(
                            'flex flex-wrap items-center justify-between gap-3 py-2',
                            !settings.smtpPreconnectEnabled && 'opacity-45',
                            settingHighlightClass(
                              'scheduling-smtp-preconnect-lead'
                            )
                          )}
                        >
                          <Label
                            htmlFor="settings-smtp-preconnect-lead"
                            className="min-w-0 flex-1 text-xs font-medium text-foreground"
                          >
                            提前建连时间
                          </Label>
                          <Select
                            disabled={!settings.smtpPreconnectEnabled}
                            value={String(settings.smtpPreconnectLeadSeconds)}
                            onValueChange={(value) => {
                              const parsed = Number(value)
                              if (
                                !Number.isFinite(parsed) ||
                                parsed === settings.smtpPreconnectLeadSeconds
                              ) {
                                return
                              }
                              void onUpdateSettings({
                                smtpPreconnectLeadSeconds: parsed,
                              })
                            }}
                          >
                            <SelectTrigger
                              id="settings-smtp-preconnect-lead"
                              className="h-8 w-[164px] shrink-0 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="2">提前 2 秒</SelectItem>
                              <SelectItem value="3">提前 3 秒（推荐）</SelectItem>
                              <SelectItem value="5">提前 5 秒</SelectItem>
                              {![2, 3, 5].includes(
                                settings.smtpPreconnectLeadSeconds
                              ) && (
                                <SelectItem
                                  value={String(settings.smtpPreconnectLeadSeconds)}
                                >
                                  提前 {settings.smtpPreconnectLeadSeconds} 秒（自定义）
                                </SelectItem>
                              )}
                            </SelectContent>
                          </Select>
                        </div>
                      </div>
                    </div>
                  </div>
                )}

                {/* 4. Attachments & Image Compression */}
                {activeTab === 'attachments' && (
                  <div>
                    <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                      图片压缩
                    </h3>
                    <div className="rounded-xl bg-zinc-100/75 px-4 py-1 dark:bg-zinc-900/70">
                      <div
                        data-setting-id="attachments-compress-toggle"
                        className={cn(
                          'flex items-center justify-between gap-4 py-2.5',
                          settingHighlightClass('attachments-compress-toggle')
                        )}
                      >
                        <div className="flex min-w-0 flex-1 items-center gap-1.5">
                          <span className="text-[13px] font-medium text-foreground">
                            自动压缩图片
                          </span>
                          <SettingHelpTip content="自动缩放压缩 JPG/PNG/WebP/BMP 并纠正竖拍方向，保留透明 PNG 与动图原件" />
                        </div>
                        <Switch
                          aria-label="自动压缩图片"
                          checked={settings.imageCompressEnabled}
                          onCheckedChange={(checked) =>
                            void onUpdateSettings({ imageCompressEnabled: checked })
                          }
                        />
                      </div>

                      <div
                        data-setting-id="attachments-max-dimension"
                        className={cn(
                          'flex flex-wrap items-center justify-between gap-3 py-2',
                          !settings.imageCompressEnabled && 'opacity-45',
                          settingHighlightClass('attachments-max-dimension')
                        )}
                      >
                        <Label
                          htmlFor="settings-image-max-dimension"
                          className="min-w-0 flex-1 text-xs font-medium text-foreground"
                        >
                          最大边长
                        </Label>
                        <Select
                          disabled={!settings.imageCompressEnabled}
                          value={String(settings.imageMaxDimension)}
                          onValueChange={(value) => {
                            const parsed = Number(value)
                            if (
                              !Number.isFinite(parsed) ||
                              parsed === settings.imageMaxDimension
                            ) {
                              return
                            }
                            void onUpdateSettings({ imageMaxDimension: parsed })
                          }}
                        >
                          <SelectTrigger
                            id="settings-image-max-dimension"
                            className="h-8 w-[184px] shrink-0 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="1280">1280 px</SelectItem>
                            <SelectItem value="1920">1920 px（推荐）</SelectItem>
                            <SelectItem value="2560">2560 px</SelectItem>
                            <SelectItem value="0">仅压缩不缩放</SelectItem>
                            {![0, 1280, 1920, 2560].includes(
                              settings.imageMaxDimension
                            ) && (
                              <SelectItem
                                value={String(settings.imageMaxDimension)}
                              >
                                {settings.imageMaxDimension} px（自定义）
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>

                      <div
                        data-setting-id="attachments-quality"
                        className={cn(
                          'flex flex-wrap items-center justify-between gap-3 py-2',
                          !settings.imageCompressEnabled && 'opacity-45',
                          settingHighlightClass('attachments-quality')
                        )}
                      >
                        <Label
                          htmlFor="settings-image-quality"
                          className="min-w-0 flex-1 text-xs font-medium text-foreground"
                        >
                          压缩画质
                        </Label>
                        <Select
                          disabled={!settings.imageCompressEnabled}
                          value={String(settings.imageQuality)}
                          onValueChange={(value) => {
                            const parsed = Number(value)
                            if (
                              !Number.isFinite(parsed) ||
                              parsed === settings.imageQuality
                            ) {
                              return
                            }
                            void onUpdateSettings({ imageQuality: parsed })
                          }}
                        >
                          <SelectTrigger
                            id="settings-image-quality"
                            className="h-8 w-[184px] shrink-0 text-xs"
                          >
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            <SelectItem value="85">高画质（85%）</SelectItem>
                            <SelectItem value="78">均衡（78%，推荐）</SelectItem>
                            <SelectItem value="65">小体积（65%）</SelectItem>
                            {![85, 78, 65].includes(settings.imageQuality) && (
                              <SelectItem value={String(settings.imageQuality)}>
                                自定义（{settings.imageQuality}%）
                              </SelectItem>
                            )}
                          </SelectContent>
                        </Select>
                      </div>
                    </div>
                  </div>
                )}

                {/* 5. Keyboard Shortcuts */}
                {activeTab === 'shortcuts' && <SettingsShortcutsTab />}

                {/* 6. Software Updates & About */}
                {activeTab === 'updates' && (
                  <SettingsUpdatesTab
                    appVersion={appVersion}
                    autoCheckUpdates={settings.autoCheckUpdates}
                    checkingUpdate={checkingUpdate}
                    updateBusy={updateBusy}
                    updateStatusText={updateStatusText}
                    hasAvailableUpdate={hasAvailableUpdate}
                    availableUpdateSummary={availableUpdateSummary}
                    onToggleAutoCheckUpdates={(checked) =>
                      void onUpdateSettings({ autoCheckUpdates: checked })
                    }
                    onCheckUpdate={onCheckUpdate}
                    activeTaskCount={activeTaskCount}
                    scheduledCount={scheduledCount}
                    sendingCount={sendingCount}
                    updatePhase={updatePhase}
                    updateProgress={updateProgress}
                    updateErrorMessage={updateErrorMessage}
                    onInstallUpdate={onInstallUpdate}
                  />
                )}
              </div>
            </ScrollArea>
          </TooltipProvider>
        </section>
      </DialogContent>
    </Dialog>
  )
}
