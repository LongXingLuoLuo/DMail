import { ClockTimeInput } from '@/components/ClockTimeInput'
import { SettingsShortcutsTab } from '@/components/SettingsShortcutsTab'
import { SettingsUpdatesTab } from '@/components/SettingsUpdatesTab'
import type { UpdateDialogPhase } from '@/components/UpdateDialog'
import {
  searchSettings,
  type SettingsSearchItem,
} from '@/components/settings/settings-search'
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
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
import { Separator } from '@/components/ui/separator'
import { Switch } from '@/components/ui/switch'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Tooltip,
  TooltipContent,
  TooltipProvider,
  TooltipTrigger,
} from '@/components/ui/tooltip'
import {
  deleteHistoryTasks,
  extractErrorMessage,
  getLocalStorageSummary,
  isTauriRuntime,
  purgeHistoryAttachments,
} from '@/lib/backend'
import { formatFileSize } from '@/lib/dmail-utils'
import { usePrivacy } from '@/lib/privacy'
import {
  DEFAULT_QUICK_TIME_PRESETS,
  MAX_QUICK_TIME_PRESETS,
  RELATIVE_UNIT_LABELS,
  RELATIVE_UNIT_MAX,
  WEEKDAY_LABELS,
  createClockPresetItem,
  createRelativePresetItem,
  formatQuickTimeConfigLabel,
  getQuickTimePresetKey,
  isDefaultQuickTimePresets,
  isValidClockHHmm,
  normalizeQuickTimePresets,
} from '@/lib/quick-time'
import type { UpdateDownloadProgress } from '@/lib/updater'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  AvailableUpdateSummary,
  LocalStorageSummary,
  QuickTimePresetItem,
  QuickTimeRelativeUnit,
  SettingsTab,
  ThemeMode,
  ThemePalette,
} from '@/types/dmail'
import {
  Clock,
  HardDrive,
  HelpCircle,
  History,
  Image,
  Keyboard,
  Monitor,
  Moon,
  Palette,
  Paperclip,
  Plus,
  RefreshCw,
  Search,
  ShieldCheck,
  Sun,
  Trash2,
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
  onStorageCleaned?: () => void | Promise<void>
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

interface PaletteOptionConfig {
  id: ThemePalette
  label: string
  light: { rail: string; canvas: string; border: string; text: string }
  dark: { rail: string; canvas: string; border: string; text: string }
}

const PALETTE_OPTIONS: PaletteOptionConfig[] = [
  {
    id: 'default',
    label: '默认',
    light: {
      rail: 'hsl(240 6% 97%)',
      canvas: 'hsl(0 0% 100%)',
      border: 'hsl(240 4% 88%)',
      text: 'hsl(240 5.9% 10%)',
    },
    dark: {
      rail: 'hsl(240 6% 11%)',
      canvas: 'hsl(240 5% 17%)',
      border: 'hsl(240 5% 27%)',
      text: 'hsl(0 0% 96%)',
    },
  },
  {
    id: 'warm',
    label: '暖纸',
    light: {
      rail: 'hsl(36 30% 91%)',
      canvas: 'hsl(39 38% 96.5%)',
      border: 'hsl(34 20% 82%)',
      text: 'hsl(28 18% 15%)',
    },
    dark: {
      rail: 'hsl(28 24% 15%)',
      canvas: 'hsl(30 22% 22%)',
      border: 'hsl(30 18% 32%)',
      text: 'hsl(36 30% 90%)',
    },
  },
  {
    id: 'sage',
    label: '柔绿',
    light: {
      rail: 'hsl(130 18% 90.5%)',
      canvas: 'hsl(125 22% 96%)',
      border: 'hsl(132 13% 81.5%)',
      text: 'hsl(145 18% 14%)',
    },
    dark: {
      rail: 'hsl(150 24% 14%)',
      canvas: 'hsl(148 22% 21%)',
      border: 'hsl(148 18% 31%)',
      text: 'hsl(135 24% 90%)',
    },
  },
  {
    id: 'slate',
    label: '柔灰',
    light: {
      rail: 'hsl(220 12% 91%)',
      canvas: 'hsl(220 15% 96%)',
      border: 'hsl(220 11% 82.5%)',
      text: 'hsl(222 18% 14%)',
    },
    dark: {
      rail: 'hsl(220 22% 16%)',
      canvas: 'hsl(220 20% 24%)',
      border: 'hsl(220 18% 34%)',
      text: 'hsl(220 24% 91%)',
    },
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
  onStorageCleaned,
}: SettingsDialogProps) {
  const { privacyMode, setPrivacyMode } = usePrivacy()
  const tauriRuntime = isTauriRuntime()

  const [isDarkPreview, setIsDarkPreview] = React.useState(() => {
    if (settings.theme === 'dark') return true
    if (settings.theme === 'light') return false
    return (
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-color-scheme: dark)').matches
    )
  })
  const paletteButtonRefs = React.useRef<Array<HTMLButtonElement | null>>([])

  React.useEffect(() => {
    if (settings.theme === 'dark') {
      setIsDarkPreview(true)
      return
    }
    if (settings.theme === 'light') {
      setIsDarkPreview(false)
      return
    }
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const sync = () => setIsDarkPreview(media.matches)
    sync()
    media.addEventListener('change', sync)
    return () => media.removeEventListener('change', sync)
  }, [settings.theme])

  // Missed grace threshold input state (1-300 seconds)
  const [graceSecondsInput, setGraceSecondsInput] = React.useState(
    String(settings.missedGraceSeconds)
  )
  const quickTimeConfig = React.useMemo(
    () => normalizeQuickTimePresets(settings.quickTimePresets),
    [settings.quickTimePresets]
  )
  const isQuickTimeDefault = React.useMemo(
    () => isDefaultQuickTimePresets(quickTimeConfig),
    [quickTimeConfig]
  )
  const [draftRule, setDraftRule] = React.useState<
    | 'relative'
    | 'daily'
    | 'weekday'
  >('relative')
  const [draftWeekday, setDraftWeekday] = React.useState('6')
  const [draftRelativeAmount, setDraftRelativeAmount] = React.useState('10')
  const [draftRelativeUnit, setDraftRelativeUnit] =
    React.useState<QuickTimeRelativeUnit>('minutes')
  const [draftClockTime, setDraftClockTime] = React.useState('09:00')

  const draftPresetCandidate = React.useMemo<QuickTimePresetItem | null>(() => {
    if (draftRule === 'relative') {
      const parsed = Number.parseInt(draftRelativeAmount.trim(), 10)
      const max = RELATIVE_UNIT_MAX[draftRelativeUnit]
      if (!Number.isInteger(parsed) || parsed < 1 || parsed > max) {
        return null
      }
      return createRelativePresetItem(parsed, draftRelativeUnit)
    }
    if (!isValidClockHHmm(draftClockTime)) {
      return null
    }
    if (draftRule === 'daily') {
      return createClockPresetItem(draftRule, draftClockTime)
    }
    return createClockPresetItem('weekday', draftClockTime, Number(draftWeekday))
  }, [draftRule, draftWeekday, draftRelativeAmount, draftRelativeUnit, draftClockTime])

  const existingPresetKeys = React.useMemo(
    () =>
      new Set(quickTimeConfig.items.map((item) => getQuickTimePresetKey(item))),
    [quickTimeConfig.items]
  )
  const isPresetLimitReached =
    quickTimeConfig.items.length >= MAX_QUICK_TIME_PRESETS
  const isDraftDuplicate =
    draftPresetCandidate !== null &&
    existingPresetKeys.has(getQuickTimePresetKey(draftPresetCandidate))
  const addQuickTimeDisabledReason = isPresetLimitReached
    ? `最多支持 ${MAX_QUICK_TIME_PRESETS} 项`
    : draftPresetCandidate === null
      ? draftRule === 'relative'
        ? `请输入 1–${RELATIVE_UNIT_MAX[draftRelativeUnit]} 的整数`
        : '请输入有效时刻'
      : isDraftDuplicate
        ? '该快捷时间已存在'
        : undefined
  const canAddQuickTimePreset = addQuickTimeDisabledReason === undefined
  const [searchQuery, setSearchQuery] = React.useState('')
  const [highlightedSettingId, setHighlightedSettingId] = React.useState<string | null>(
    null
  )

  // Local storage summary & cleanup state (Attachments tab)
  const [cleanupRangeDays, setCleanupRangeDays] = React.useState<number | null>(90)
  const [storageSummary, setStorageSummary] =
    React.useState<LocalStorageSummary | null>(null)
  const [storageLoading, setStorageLoading] = React.useState(false)
  const [storageError, setStorageError] = React.useState<string | null>(null)
  const [cleanupConfirmKind, setCleanupConfirmKind] = React.useState<
    'purge' | 'delete' | null
  >(null)
  const [cleanupBusy, setCleanupBusy] = React.useState(false)

  const storageRequestSeqRef = React.useRef(0)

  const contentContainerRef = React.useRef<HTMLDivElement | null>(null)
  const pendingScrollTargetRef = React.useRef<{
    id: string
    fallbackId?: string
  } | null>(null)
  const highlightTimerRef = React.useRef<number | null>(null)

  const preventClose =
    updatePhase === 'downloading' ||
    updatePhase === 'ready-to-install' ||
    updatePhase === 'installing' ||
    cleanupConfirmKind !== null ||
    cleanupBusy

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

  const loadStorageSummary = React.useCallback(
    async (olderThanDays: number | null) => {
      if (!tauriRuntime) return
      const seq = ++storageRequestSeqRef.current
      setStorageLoading(true)
      setStorageError(null)
      try {
        const result = await getLocalStorageSummary(olderThanDays)
        if (seq !== storageRequestSeqRef.current) return
        setStorageSummary(result)
      } catch (err) {
        if (seq !== storageRequestSeqRef.current) return
        setStorageError(extractErrorMessage(err, '无法读取本地存储统计'))
      } finally {
        if (seq === storageRequestSeqRef.current) {
          setStorageLoading(false)
        }
      }
    },
    [tauriRuntime]
  )

  React.useEffect(() => {
    if (!open || activeTab !== 'attachments' || !tauriRuntime) return
    void loadStorageSummary(cleanupRangeDays)
  }, [open, activeTab, cleanupRangeDays, tauriRuntime, loadStorageSummary])

  const cleanupRangeLabel =
    cleanupRangeDays === null ? '全部已终结任务' : `${cleanupRangeDays} 天前`

  const handleConfirmCleanup = async () => {
    if (!cleanupConfirmKind || !tauriRuntime || cleanupBusy) return
    const kind = cleanupConfirmKind
    setCleanupBusy(true)
    try {
      if (kind === 'purge') {
        const res = await purgeHistoryAttachments(cleanupRangeDays)
        const skippedFiles = res.skippedFiles ?? 0
        const skippedSuffix =
          skippedFiles > 0
            ? `；另有 ${skippedFiles} 个附件文件正被占用，将在下次启动时自动回收`
            : ''
        toast.success('已清理本地附件副本', {
          description: `处理 ${res.affectedTasks} 条历史任务，清理 ${res.purgedAttachments} 个附件副本，释放 ${formatFileSize(res.freedBytes)}${skippedSuffix}`,
        })
      } else {
        const res = await deleteHistoryTasks(cleanupRangeDays)
        const skippedFiles = res.skippedFiles ?? 0
        const skippedSuffix =
          skippedFiles > 0
            ? `；另有 ${skippedFiles} 个附件文件正被占用，将在下次启动时自动回收`
            : ''
        toast.success('已批量删除本地历史记录', {
          description: `删除 ${res.affectedTasks} 条本地记录，移除 ${res.removedFiles} 个孤立附件文件，释放 ${formatFileSize(res.freedBytes)}${skippedSuffix}`,
        })
      }
      setCleanupConfirmKind(null)
      await loadStorageSummary(cleanupRangeDays)
      await onStorageCleaned?.()
    } catch (err) {
      toast.error(kind === 'purge' ? '清理附件副本失败' : '删除本地记录失败', {
        description: extractErrorMessage(err, '请稍后重试'),
      })
    } finally {
      setCleanupBusy(false)
    }
  }

  // Clear transient search & highlight state when dialog closes
  React.useEffect(() => {
    if (!open) {
      setSearchQuery('')
      setHighlightedSettingId(null)
      setCleanupConfirmKind(null)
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

  const handleAddQuickTimePreset = () => {
    if (!draftPresetCandidate || !canAddQuickTimePreset) return
    void onUpdateSettings({
      quickTimePresets: {
        ...quickTimeConfig,
        items: [...quickTimeConfig.items, draftPresetCandidate],
      },
    })
  }

  const handleRemoveQuickTimePreset = (itemId: string) => {
    void onUpdateSettings({
      quickTimePresets: {
        ...quickTimeConfig,
        items: quickTimeConfig.items.filter((item) => item.id !== itemId),
      },
    })
  }

  const handleResetQuickTimePresets = () => {
    if (isQuickTimeDefault) return
    void onUpdateSettings({
      quickTimePresets: {
        ...DEFAULT_QUICK_TIME_PRESETS,
        items: DEFAULT_QUICK_TIME_PRESETS.items.map((item) => ({ ...item })),
      },
    })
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
            className="flex w-full flex-col items-start rounded-md px-2.5 py-1.5 text-left transition-colors hover:bg-accent/70"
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
    <>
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
                          ? 'bg-accent font-medium text-foreground'
                          : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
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
                                  ? 'bg-accent font-medium text-foreground'
                                  : 'text-muted-foreground hover:bg-accent/60 hover:text-foreground'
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
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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

                        <Separator className="my-1 bg-border/60" />

                        <div
                          data-setting-id="appearance-palette"
                          className={cn(
                            'space-y-2.5 py-2.5',
                            settingHighlightClass('appearance-palette')
                          )}
                        >
                          <div className="text-[13px] font-medium text-foreground">
                            背景配色
                          </div>

                          <div
                            role="radiogroup"
                            aria-label="背景配色选择"
                            className="grid grid-cols-4 gap-2"
                          >
                            {PALETTE_OPTIONS.map((option, index) => {
                              const selected = settings.themePalette === option.id
                              const swatch = isDarkPreview ? option.dark : option.light
                              return (
                                <button
                                  key={option.id}
                                  ref={(el) => {
                                    paletteButtonRefs.current[index] = el
                                  }}
                                  type="button"
                                  role="radio"
                                  aria-checked={selected}
                                  tabIndex={selected ? 0 : -1}
                                  onClick={() => {
                                    if (selected) return
                                    void onUpdateSettings({ themePalette: option.id })
                                  }}
                                  onKeyDown={(e) => {
                                    let nextIndex: number | null = null
                                    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
                                      nextIndex = (index + 1) % PALETTE_OPTIONS.length
                                    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
                                      nextIndex =
                                        (index - 1 + PALETTE_OPTIONS.length) %
                                        PALETTE_OPTIONS.length
                                    }
                                    if (nextIndex === null) return
                                    e.preventDefault()
                                    const nextOption = PALETTE_OPTIONS[nextIndex]
                                    paletteButtonRefs.current[nextIndex]?.focus()
                                    if (nextOption.id !== settings.themePalette) {
                                      void onUpdateSettings({ themePalette: nextOption.id })
                                    }
                                  }}
                                  className={cn(
                                    'group flex flex-col items-center gap-1.5 rounded-lg border p-1.5 text-center transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-1 focus-visible:ring-offset-surface',
                                    selected
                                      ? 'border-cobalt bg-surface text-foreground ring-1 ring-cobalt/40'
                                      : 'border-border/80 bg-surface/60 text-muted-foreground hover:border-border hover:bg-surface hover:text-foreground'
                                  )}
                                >
                                  <span
                                    aria-hidden="true"
                                    className="flex h-8 w-full overflow-hidden rounded-[5px] border"
                                    style={{
                                      backgroundColor: swatch.rail,
                                      borderColor: swatch.border,
                                    }}
                                  >
                                    <span
                                      className="h-full w-[30%] shrink-0 border-r"
                                      style={{
                                        backgroundColor: swatch.rail,
                                        borderColor: swatch.border,
                                      }}
                                    />
                                    <span
                                      className="flex flex-1 flex-col justify-center gap-1 px-1.5"
                                      style={{ backgroundColor: swatch.canvas }}
                                    >
                                      <span
                                        className="h-[2.5px] w-3/4 rounded-full opacity-75"
                                        style={{ backgroundColor: swatch.text }}
                                      />
                                      <span
                                        className="h-[2.5px] w-1/2 rounded-full opacity-30"
                                        style={{ backgroundColor: swatch.text }}
                                      />
                                    </span>
                                  </span>
                                  <span
                                    className={cn(
                                      'text-[11px] leading-none',
                                      selected ? 'font-medium text-foreground' : 'font-normal'
                                    )}
                                  >
                                    {option.label}
                                  </span>
                                </button>
                              )
                            })}
                          </div>
                        </div>
                      </div>
                    </div>

                    <div>
                      <h3 className="mb-2 px-1 text-xs font-medium text-muted-foreground">
                        隐私
                      </h3>
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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
                      <div className="rounded-xl bg-muted/70 px-4 py-1">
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

                    <div>
                      <div className="mb-2 flex items-center justify-between px-1">
                        <h3 className="text-xs font-medium text-muted-foreground">
                          快捷时间预设
                        </h3>
                        <button
                          type="button"
                          disabled={isQuickTimeDefault}
                          onClick={handleResetQuickTimePresets}
                          className={cn(
                            'rounded-sm text-xs font-medium transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring',
                            isQuickTimeDefault
                              ? 'cursor-default text-muted-foreground/40'
                              : 'text-muted-foreground hover:text-foreground'
                          )}
                        >
                          恢复默认
                        </button>
                      </div>
                      <div className="divide-y divide-border/60 rounded-xl bg-muted/70 px-4 py-1">
                        <div className="py-1">
                          <div
                            data-setting-id="scheduling-quick-presets"
                            className={cn(
                              'py-2',
                              settingHighlightClass('scheduling-quick-presets')
                            )}
                          >
                            <div className="flex min-w-0 items-center gap-1.5">
                              <span className="text-[13px] font-medium text-foreground">
                                自定义快捷时间
                              </span>
                              <SettingHelpTip content="支持相对偏移、每日或每周指定时刻，已过的时刻自动顺延，最多 12 项" />
                            </div>

                            {quickTimeConfig.items.length > 0 ? (
                              <div className="mt-2.5 flex flex-wrap gap-1.5">
                                {quickTimeConfig.items.map((item) => {
                                  const label = formatQuickTimeConfigLabel(item)
                                  return (
                                    <span
                                      key={item.id}
                                      className="inline-flex h-7 items-center gap-1 rounded-md border border-border/80 bg-surface pl-2.5 pr-1 text-xs font-medium text-foreground tabular-nums"
                                    >
                                      <span>{label}</span>
                                      <button
                                        type="button"
                                        aria-label={`删除 ${label}`}
                                        title={`删除 ${label}`}
                                        onClick={() =>
                                          handleRemoveQuickTimePreset(item.id)
                                        }
                                        className="inline-flex h-5 w-5 items-center justify-center rounded-sm text-muted-foreground transition-colors hover:bg-accent hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
                                      >
                                        <X
                                          className="h-3 w-3"
                                          aria-hidden="true"
                                        />
                                      </button>
                                    </span>
                                  )
                                })}
                              </div>
                            ) : (
                              <p className="mt-2.5 text-xs text-muted-foreground">
                                暂无自定义项，可从下方添加
                              </p>
                            )}

                            <div className="mt-1 flex items-center justify-between gap-2 pt-2">
                              <div className="flex min-w-0 flex-wrap items-center gap-1.5">
                              <Select
                                value={draftRule}
                                onValueChange={(v) =>
                                  setDraftRule(v as typeof draftRule)
                                }
                              >
                                <SelectTrigger
                                  aria-label="快捷时间规则类型"
                                  className="h-8 w-[96px] shrink-0 bg-surface text-xs"
                                >
                                  <SelectValue />
                                </SelectTrigger>
                                <SelectContent className="w-[96px] min-w-[96px]">
                                  <SelectItem
                                    value="relative"
                                    className="justify-start pl-1.5 pr-2 [&>span:first-child]:hidden data-[state=checked]:bg-info-subtle data-[state=checked]:font-medium data-[state=checked]:text-info-foreground"
                                  >
                                    相对偏移
                                  </SelectItem>
                                  <SelectItem
                                    value="daily"
                                    className="justify-start pl-1.5 pr-2 [&>span:first-child]:hidden data-[state=checked]:bg-info-subtle data-[state=checked]:font-medium data-[state=checked]:text-info-foreground"
                                  >
                                    每日
                                  </SelectItem>
                                  <SelectItem
                                    value="weekday"
                                    className="justify-start pl-1.5 pr-2 [&>span:first-child]:hidden data-[state=checked]:bg-info-subtle data-[state=checked]:font-medium data-[state=checked]:text-info-foreground"
                                  >
                                    每周
                                  </SelectItem>
                                </SelectContent>
                              </Select>

                              {draftRule === 'weekday' && (
                                <Select value={draftWeekday} onValueChange={setDraftWeekday}>
                                  <SelectTrigger aria-label="星期几" className="h-8 w-[78px] bg-surface text-xs">
                                    <SelectValue />
                                  </SelectTrigger>
                                  <SelectContent className="w-[78px] min-w-[78px]">
                                    {Object.entries(WEEKDAY_LABELS).map(([day, label]) => (
                                      <SelectItem
                                        key={day}
                                        value={day}
                                        className="justify-start pl-1.5 pr-2 [&>span:first-child]:hidden data-[state=checked]:bg-info-subtle data-[state=checked]:font-medium data-[state=checked]:text-info-foreground"
                                      >
                                        {label}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              )}

                              {draftRule === 'relative' ? (
                                <>
                                  <span
                                    aria-hidden="true"
                                    className="select-none text-xs font-medium text-muted-foreground"
                                  >
                                    +
                                  </span>
                                  <Input
                                    type="text"
                                    inputMode="numeric"
                                    aria-label="相对偏移数值"
                                    value={draftRelativeAmount}
                                    onChange={(e) =>
                                      setDraftRelativeAmount(
                                        e.target.value
                                          .replace(/\D/g, '')
                                          .slice(0, 4)
                                      )
                                    }
                                    onKeyDown={(e) => {
                                      if (
                                        e.key === 'Enter' &&
                                        canAddQuickTimePreset
                                      ) {
                                        e.preventDefault()
                                        handleAddQuickTimePreset()
                                      }
                                    }}
                                    className="h-8 w-16 bg-surface text-right text-xs tabular-nums"
                                  />
                                  <Select
                                    value={draftRelativeUnit}
                                    onValueChange={(v) =>
                                      setDraftRelativeUnit(
                                        v as QuickTimeRelativeUnit
                                      )
                                    }
                                  >
                                    <SelectTrigger
                                      aria-label="相对偏移单位"
                                      className="h-8 w-[76px] bg-surface text-xs"
                                    >
                                      <SelectValue />
                                    </SelectTrigger>
                                    <SelectContent className="w-[76px] min-w-[76px]">
                                      {(
                                        [
                                          'seconds',
                                          'minutes',
                                          'hours',
                                          'days',
                                        ] as const
                                      ).map((unit) => (
                                        <SelectItem
                                          key={unit}
                                          value={unit}
                                          className="justify-start pl-1.5 pr-2 [&>span:first-child]:hidden data-[state=checked]:bg-info-subtle data-[state=checked]:font-medium data-[state=checked]:text-info-foreground"
                                        >
                                          {RELATIVE_UNIT_LABELS[unit]}
                                        </SelectItem>
                                      ))}
                                    </SelectContent>
                                  </Select>
                                </>
                              ) : (
                                <ClockTimeInput
                                  value={draftClockTime}
                                  onChange={setDraftClockTime}
                                  aria-label="指定时刻"
                                />
                              )}
                              </div>

                              <span
                                className="inline-flex shrink-0"
                                title={addQuickTimeDisabledReason}
                              >
                                <Button
                                  type="button"
                                  variant="outline"
                                  size="sm"
                                  disabled={!canAddQuickTimePreset}
                                  onClick={handleAddQuickTimePreset}
                                  className="h-8 gap-1 border-cobalt/35 bg-info-subtle px-2.5 text-xs font-medium text-info-foreground hover:border-cobalt/50 hover:bg-cobalt/15 hover:text-info-foreground disabled:border-border/70 disabled:bg-transparent disabled:text-muted-foreground"
                                >
                                  <Plus
                                    className="h-3.5 w-3.5"
                                    aria-hidden="true"
                                  />
                                  <span>添加</span>
                                </Button>
                              </span>
                            </div>
                          </div>
                        </div>

                        <div className="py-1">
                          <div
                            data-setting-id="scheduling-quick-tools"
                            className={cn(
                              'divide-y divide-border/50',
                              settingHighlightClass('scheduling-quick-tools')
                            )}
                          >
                            <div className="flex items-center justify-between gap-4 py-2">
                              <span className="text-[13px] font-medium text-foreground">
                                显示「下个整点」
                              </span>
                              <Switch
                                aria-label="显示「下个整点」"
                                checked={quickTimeConfig.showNextHour}
                                onCheckedChange={(checked) =>
                                  void onUpdateSettings({
                                    quickTimePresets: {
                                      ...quickTimeConfig,
                                      showNextHour: checked,
                                    },
                                  })
                                }
                              />
                            </div>

                            <div className="flex items-center justify-between gap-4 py-2">
                              <span className="text-[13px] font-medium text-foreground">
                                显示「.000 毫秒归零」
                              </span>
                              <Switch
                                aria-label="显示「.000 毫秒归零」"
                                checked={quickTimeConfig.showZeroMs}
                                onCheckedChange={(checked) =>
                                  void onUpdateSettings({
                                    quickTimePresets: {
                                      ...quickTimeConfig,
                                      showZeroMs: checked,
                                    },
                                  })
                                }
                              />
                            </div>

                            <div
                              data-setting-id="scheduling-remember-last"
                              className={cn(
                                'flex items-center justify-between gap-4 py-2',
                                settingHighlightClass(
                                  'scheduling-remember-last'
                                )
                              )}
                            >
                              <div className="flex min-w-0 flex-1 items-center gap-1.5">
                                <span className="text-[13px] font-medium text-foreground">
                                  记住上次定时时间
                                </span>
                                <SettingHelpTip content="在快捷菜单顶部提供上一次成功预约的未来时间，方便连续预约同一时刻" />
                              </div>
                              <Switch
                                aria-label="记住上次定时时间"
                                checked={quickTimeConfig.rememberLastScheduled}
                                onCheckedChange={(checked) =>
                                  void onUpdateSettings({
                                    quickTimePresets: {
                                      ...quickTimeConfig,
                                      rememberLastScheduled: checked,
                                    },
                                  })
                                }
                              />
                            </div>
                          </div>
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
                    <div className="rounded-xl bg-muted/70 px-4 py-1">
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

                    <h3 className="mb-2 mt-6 px-1 text-xs font-medium text-muted-foreground">
                      本地存储与清理
                    </h3>
                    <div className="rounded-xl bg-muted/70 px-4 py-1">
                      {/* Storage Overview */}
                      <div
                        data-setting-id="attachments-local-storage"
                        className={cn(
                          'py-3',
                          settingHighlightClass('attachments-local-storage')
                        )}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="text-[13px] font-medium text-foreground">
                            数据概览
                          </span>
                          {tauriRuntime && (
                            <Button
                              type="button"
                              variant="ghost"
                              size="icon-sm"
                              disabled={storageLoading || cleanupBusy}
                              onClick={() => void loadStorageSummary(cleanupRangeDays)}
                              title="刷新统计"
                              aria-label="刷新统计"
                              className="h-6 w-6 text-muted-foreground hover:text-foreground"
                            >
                              <RefreshCw
                                className={cn(
                                  'h-3.5 w-3.5',
                                  storageLoading && 'animate-spin'
                                )}
                              />
                            </Button>
                          )}
                        </div>

                        {!tauriRuntime ? (
                          <p className="mt-2 text-xs text-muted-foreground">
                            当前为浏览器预览环境，仅桌面端支持读取本地存储占用与执行清理。
                          </p>
                        ) : storageError ? (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-2 text-xs text-danger-foreground">
                            <span>{storageError}</span>
                            <Button
                              type="button"
                              variant="outline"
                              size="xs"
                              onClick={() => void loadStorageSummary(cleanupRangeDays)}
                            >
                              重试
                            </Button>
                          </div>
                        ) : (() => {
                          const dbBytes = storageSummary?.databaseBytes ?? 0
                          const reclaimableBytes =
                            storageSummary?.reclaimableAttachmentBytes ?? 0
                          const protectedBytes =
                            storageSummary?.protectedAttachmentBytes ?? 0
                          const otherBytes = storageSummary?.otherBytes ?? 0
                          const totalLocalBytes =
                            dbBytes + (storageSummary?.totalAttachmentBytes ?? 0)
                          const barTotalBytes =
                            dbBytes + reclaimableBytes + protectedBytes + otherBytes
                          const segments = [
                            {
                              key: 'db',
                              bytes: dbBytes,
                              barClass: 'bg-cobalt',
                            },
                            {
                              key: 'reclaimable',
                              bytes: reclaimableBytes,
                              barClass: 'bg-sky-500',
                            },
                            {
                              key: 'protected',
                              bytes: protectedBytes,
                              barClass: 'bg-emerald-500',
                            },
                            {
                              key: 'other',
                              bytes: otherBytes,
                              barClass: 'bg-muted-foreground/60',
                            },
                          ].filter((seg) => seg.bytes > 0)

                          return (
                            <>
                              <div className="mt-3 grid grid-cols-2 gap-x-4 gap-y-3 sm:grid-cols-4">
                                <div className="min-w-0">
                                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                    <History className="h-3 w-3 shrink-0 opacity-75" />
                                    <span className="truncate">历史记录</span>
                                  </div>
                                  <div className="mt-1 tabular-nums text-[15px] font-semibold leading-none tracking-tight text-foreground">
                                    {storageSummary
                                      ? storageSummary.terminalTaskCount
                                      : '—'}
                                  </div>
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                    <Paperclip className="h-3 w-3 shrink-0 opacity-75" />
                                    <span className="truncate">附件文件</span>
                                  </div>
                                  <div className="mt-1 tabular-nums text-[15px] font-semibold leading-none tracking-tight text-foreground">
                                    {storageSummary
                                      ? storageSummary.totalAttachmentFiles
                                      : '—'}
                                  </div>
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                    <Trash2 className="h-3 w-3 shrink-0 opacity-75" />
                                    <span className="truncate">可释放</span>
                                  </div>
                                  <div
                                    className={cn(
                                      'mt-1 tabular-nums text-[15px] font-semibold leading-none tracking-tight',
                                      reclaimableBytes > 0
                                        ? 'text-cobalt'
                                        : 'text-foreground'
                                    )}
                                  >
                                    {storageSummary
                                      ? formatFileSize(reclaimableBytes)
                                      : '—'}
                                  </div>
                                </div>

                                <div className="min-w-0">
                                  <div className="flex items-center gap-1 text-[11px] text-muted-foreground">
                                    <HardDrive className="h-3 w-3 shrink-0 opacity-75" />
                                    <span className="truncate">存储占用</span>
                                  </div>
                                  <div className="mt-1 tabular-nums text-[15px] font-semibold leading-none tracking-tight text-foreground">
                                    {storageSummary
                                      ? formatFileSize(totalLocalBytes)
                                      : storageLoading
                                        ? '统计中…'
                                        : '—'}
                                  </div>
                                </div>
                              </div>

                              <div
                                className="mt-3.5 flex h-1.5 w-full overflow-hidden rounded-full bg-muted"
                                role="img"
                                aria-label="本地存储占比分布"
                              >
                                {barTotalBytes > 0 &&
                                  segments.map((seg) => (
                                    <div
                                      key={seg.key}
                                      className={cn(
                                        'h-full min-w-[3px] transition-all duration-300',
                                        seg.barClass
                                      )}
                                      style={{
                                        width: `${(seg.bytes / barTotalBytes) * 100}%`,
                                      }}
                                    />
                                  ))}
                              </div>

                              <div className="mt-2.5 flex flex-wrap items-center gap-x-4 gap-y-1 tabular-nums text-[11px] text-muted-foreground">
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-cobalt" />
                                  <span>
                                    数据库{' '}
                                    {storageSummary ? formatFileSize(dbBytes) : '—'}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-sky-500" />
                                  <span>
                                    可释放附件{' '}
                                    {storageSummary
                                      ? formatFileSize(reclaimableBytes)
                                      : '—'}
                                  </span>
                                </span>
                                <span className="inline-flex items-center gap-1.5">
                                  <span className="h-2 w-2 shrink-0 rounded-full bg-emerald-500" />
                                  <span>
                                    受保护附件{' '}
                                    {storageSummary
                                      ? formatFileSize(protectedBytes)
                                      : '—'}
                                  </span>
                                </span>
                                {otherBytes > 0 && (
                                  <span className="inline-flex items-center gap-1.5">
                                    <span className="h-2 w-2 shrink-0 rounded-full bg-muted-foreground/60" />
                                    <span>其他 {formatFileSize(otherBytes)}</span>
                                  </span>
                                )}
                              </div>
                            </>
                          )
                        })()}
                      </div>

                      <Separator className="my-1 bg-border/60" />

                      {/* Auto Purge Strategy (Option A) */}
                      <div
                        data-setting-id="attachments-auto-purge"
                        className={cn(
                          'py-2.5',
                          settingHighlightClass('attachments-auto-purge')
                        )}
                      >
                        <div className="flex items-center justify-between gap-4">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              启动时自动清理历史附件副本
                            </span>
                            <SettingHelpTip content="启动时自动清理超过所选天数的本机历史附件副本，保留邮件正文与投递时序，不会影响原邮箱服务器中的邮件记录" />
                          </div>
                          <Switch
                            aria-label="启动时自动清理历史附件副本"
                            checked={settings.autoPurgeAttachmentsEnabled}
                            onCheckedChange={(checked) =>
                              void onUpdateSettings({
                                autoPurgeAttachmentsEnabled: checked,
                              })
                            }
                          />
                        </div>

                        {settings.autoPurgeAttachmentsEnabled && (
                          <div className="mt-2 flex flex-wrap items-center justify-between gap-3 pt-0.5">
                            <Label
                              htmlFor="settings-auto-purge-days"
                              className="min-w-0 flex-1 text-xs font-medium text-foreground"
                            >
                              自动清理范围
                            </Label>
                            <Select
                              value={String(settings.autoPurgeAttachmentsDays)}
                              onValueChange={(value) => {
                                const parsed = Number(value)
                                if (
                                  !Number.isFinite(parsed) ||
                                  parsed === settings.autoPurgeAttachmentsDays
                                ) {
                                  return
                                }
                                void onUpdateSettings({
                                  autoPurgeAttachmentsDays: parsed,
                                })
                              }}
                            >
                              <SelectTrigger
                                id="settings-auto-purge-days"
                                className="h-8 w-[144px] shrink-0 text-xs"
                              >
                                <SelectValue />
                              </SelectTrigger>
                              <SelectContent>
                                <SelectItem value="30">30 天前</SelectItem>
                                <SelectItem value="90">90 天前（推荐）</SelectItem>
                                <SelectItem value="180">180 天前</SelectItem>
                                {![30, 90, 180].includes(
                                  settings.autoPurgeAttachmentsDays
                                ) && (
                                  <SelectItem
                                    value={String(settings.autoPurgeAttachmentsDays)}
                                  >
                                    {settings.autoPurgeAttachmentsDays} 天前（自定义）
                                  </SelectItem>
                                )}
                              </SelectContent>
                            </Select>
                          </div>
                        )}
                      </div>

                      <Separator className="my-1 bg-border/60" />

                      {/* Manual Cleanup (Option A & Option B) */}
                      <div
                        data-setting-id="attachments-manual-cleanup"
                        className={cn(
                          'divide-y divide-border/50',
                          settingHighlightClass('attachments-manual-cleanup')
                        )}
                      >
                        {/* Row 1: Range Filter */}
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5">
                              <Label
                                htmlFor="settings-manual-cleanup-range"
                                className="text-[13px] font-medium text-foreground"
                              >
                                手动清理范围
                              </Label>
                              <SettingHelpTip content="仅清理或删除 DMail 保存在本机的记录与附件副本，不会影响原邮箱服务器中已发送或已接收的邮件；草稿与预约中任务自动保留" />
                            </div>
                            <p className="mt-0.5 tabular-nums text-[11px] text-muted-foreground">
                              {!tauriRuntime
                                ? '仅桌面端支持按时间范围清理'
                                : storageLoading && !storageSummary
                                  ? '正在统计命中范围…'
                                  : !storageSummary
                                    ? '暂无统计数据'
                                    : storageSummary.matchingTaskCount === 0
                                      ? '当前范围无可清理项'
                                      : `命中 ${storageSummary.matchingTaskCount} 条记录 · 预计可释放 ${formatFileSize(storageSummary.matchingReclaimableBytes)}`}
                            </p>
                          </div>
                          <Select
                            disabled={!tauriRuntime || cleanupBusy}
                            value={
                              cleanupRangeDays === null
                                ? 'all'
                                : String(cleanupRangeDays)
                            }
                            onValueChange={(value) => {
                              setCleanupRangeDays(
                                value === 'all' ? null : Number(value)
                              )
                            }}
                          >
                            <SelectTrigger
                              id="settings-manual-cleanup-range"
                              className="h-8 w-[120px] shrink-0 text-xs"
                            >
                              <SelectValue />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="30">30 天前</SelectItem>
                              <SelectItem value="90">90 天前</SelectItem>
                              <SelectItem value="180">180 天前</SelectItem>
                              <SelectItem value="all">全部</SelectItem>
                            </SelectContent>
                          </Select>
                        </div>

                        {/* Row 2: Option A - Purge attachment copies only */}
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              仅清理附件副本
                            </span>
                            <SettingHelpTip content="仅清理所选范围内历史任务的本机附件副本，完整保留本机邮件正文与投递时序，不会影响原邮箱服务器中的邮件" />
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                              !tauriRuntime ||
                              storageLoading ||
                              cleanupBusy ||
                              !storageSummary ||
                              storageSummary.matchingPurgeableAttachmentCount === 0
                            }
                            onClick={() => setCleanupConfirmKind('purge')}
                            className="shrink-0"
                          >
                            清理副本
                          </Button>
                        </div>

                        {/* Row 3: Option B - Delete local history records */}
                        <div className="flex items-center justify-between gap-4 py-2.5">
                          <div className="flex min-w-0 flex-1 items-center gap-1.5">
                            <span className="text-[13px] font-medium text-foreground">
                              批量删除本地记录
                            </span>
                            <SettingHelpTip content="永久移除所选范围内的本机历史任务记录、时序日志与不再被引用的附件文件；草稿与预约中任务受保护，不会影响原邮箱服务器中的邮件" />
                          </div>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={
                              !tauriRuntime ||
                              storageLoading ||
                              cleanupBusy ||
                              !storageSummary ||
                              storageSummary.matchingTaskCount === 0
                            }
                            onClick={() => setCleanupConfirmKind('delete')}
                            className="shrink-0 border-danger/35 text-danger-foreground hover:border-danger/55 hover:bg-danger-subtle hover:text-danger-foreground"
                          >
                            删除记录
                          </Button>
                        </div>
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

      <AlertDialog
        open={cleanupConfirmKind !== null}
        onOpenChange={(nextOpen) => {
          if (!nextOpen && !cleanupBusy) {
            setCleanupConfirmKind(null)
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {cleanupConfirmKind === 'purge'
                ? '仅清理本地附件副本？'
                : '批量删除本地历史记录？'}
            </AlertDialogTitle>
            <AlertDialogDescription asChild>
              <div className="space-y-2 text-xs leading-relaxed text-muted-foreground">
                {cleanupConfirmKind === 'purge' ? (
                  <>
                    <p className="tabular-nums">
                      将清理「{cleanupRangeLabel}」的{' '}
                      <strong className="font-medium text-foreground">
                        {storageSummary?.matchingTasksWithAttachmentsCount ?? 0}
                      </strong>{' '}
                      条历史任务的{' '}
                      <strong className="font-medium text-foreground">
                        {storageSummary?.matchingPurgeableAttachmentCount ?? 0}
                      </strong>{' '}
                      个本地附件副本，预计释放{' '}
                      <strong className="font-medium text-foreground">
                        {formatFileSize(storageSummary?.matchingReclaimableBytes ?? 0)}
                      </strong>
                      。
                    </p>
                    <p>
                      本地邮件正文、收发件信息与投递时序将完整保留；此操作仅清理本机副本，不会影响原邮箱服务器里的邮件记录。
                    </p>
                  </>
                ) : (
                  <>
                    <p className="tabular-nums">
                      将永久删除「{cleanupRangeLabel}」的{' '}
                      <strong className="font-medium text-foreground">
                        {storageSummary?.matchingTaskCount ?? 0}
                      </strong>{' '}
                      条本地已终结历史任务记录、时序日志与关联孤立附件，预计释放{' '}
                      <strong className="font-medium text-foreground">
                        {formatFileSize(storageSummary?.matchingReclaimableBytes ?? 0)}
                      </strong>
                      。
                    </p>
                    <p>
                      草稿与预约中任务不受影响，且不会影响原邮箱服务器里的邮件记录。本地记录删除后无法恢复。
                    </p>
                  </>
                )}
              </div>
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={cleanupBusy}>取消</AlertDialogCancel>
            {cleanupConfirmKind === 'purge' ? (
              <Button
                type="button"
                variant="cobalt"
                size="sm"
                disabled={cleanupBusy}
                onClick={() => void handleConfirmCleanup()}
              >
                {cleanupBusy ? '正在清理…' : '确认清理副本'}
              </Button>
            ) : (
              <Button
                type="button"
                variant="destructive"
                size="sm"
                disabled={cleanupBusy}
                onClick={() => void handleConfirmCleanup()}
              >
                {cleanupBusy ? '正在删除…' : '确认永久删除'}
              </Button>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  )
}
