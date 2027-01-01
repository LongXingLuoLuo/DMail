import { normalizeQuickTimePresets } from '@/lib/quick-time'
import * as React from 'react'
import type { Update } from '@tauri-apps/plugin-updater'
import { AlertTriangle, Loader2, Mail, RefreshCw, Terminal, XCircle } from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Toaster } from '@/components/ui/sonner'
import { TooltipProvider } from '@/components/ui/tooltip'
import { ComposeDialog } from '@/components/ComposeDialog'
import { DraftsWorkbench } from '@/components/DraftsWorkbench'
import {
  ImagePreviewDialog,
  type ImagePreviewItem,
} from '@/components/ImagePreviewDialog'
import { MailWorkbench } from '@/components/MailWorkbench'
import { SendersPanel } from '@/components/SendersPanel'
import { RecipientsPanel } from '@/components/RecipientsPanel'
import { RecipientEditorSheet } from '@/components/RecipientEditorSheet'
import { SettingsDialog } from '@/components/SettingsDialog'
import { SidebarRail } from '@/components/SidebarRail'
import { UpdateDialog, type UpdateDialogPhase } from '@/components/UpdateDialog'
import { WindowControls } from '@/components/WindowControls'
import {
  cancelMailTask,
  checkEngineStatus,
  confirmForceExit,
  createMailTask,
  deleteDraft,
  deleteMailTask,
  deleteRecipient,
  deleteSender,
  extractErrorMessage,
  getBootstrapState,
  isTauriRuntime,
  openAttachmentSource,
  openDraftAttachment,
  openTaskAttachment,
  recheckTaskImap,
  saveDraft,
  setDefaultSender,
  subscribeDMailEvents,
  testImapConnection,
  testSenderSmtp,
  updateMailTask,
  updateSettings,
  upsertRecipient,
  upsertSender,
} from '@/lib/backend'
import {
  formatDateTimeSec,
  formatSignedSec,
  getTaskArrivalDriftSec,
  getTaskBaseTimestamp,
  normalizeEmail,
} from '@/lib/dmail-utils'
import {
  isPrivacyModeEnabled,
  maskEmail,
  maskFileName,
  maskSubject,
  maskTextEmails,
  PrivacyProvider,
  usePrivacy,
} from '@/lib/privacy'
import {
  checkForAppUpdate,
  disposeUpdateHandle,
  downloadAppUpdate,
  getAppVersion,
  installAndRelaunchUpdate,
  type UpdateDownloadProgress,
} from '@/lib/updater'
import type {
  AppSettings,
  AttachmentThumbnailSource,
  AvailableUpdateSummary,
  ComposeRequest,
  CreateTaskInput,
  EngineStatus,
  ExitConfirmPayload,
  ImapTestInput,
  ImapTestResult,
  MailAttachment,
  MailDraft,
  MailTask,
  NavView,
  RecipientInput,
  RecipientRecord,
  SaveDraftInput,
  SenderInput,
  SenderRecord,
  SenderSheetIntent,
  SenderSmtpTestInput,
  SenderSmtpTestResult,
  SettingsTab,
  TaskStatus,
  ThemeMode,
  ThemePalette,
  WorkbenchFilter,
} from '@/types/dmail'

function matchesDraftSearch(draft: MailDraft, query: string): boolean {
  const needle = query.trim().toLowerCase()
  return !needle || [draft.subject, draft.recipientEmail, draft.senderEmail, draft.body]
    .some((field) => field.toLowerCase().includes(needle)) ||
    draft.attachments.some(({ fileName, originalFileName }) =>
      fileName.toLowerCase().includes(needle) || originalFileName.toLowerCase().includes(needle)
    )
}

const THEME_CACHE_KEY = 'dmail-theme-cache'
const PALETTE_CACHE_KEY = 'dmail-palette-cache'
const SIDEBAR_COLLAPSED_KEY = 'dmail-sidebar-collapsed'
const RECOVERED_DRAFTS_TOAST_ID = 'recovered-drafts'
const NAV_VIEW_TITLES: Record<NavView, string> = {
  queue: '待发队列',
  drafts: '草稿箱',
  sent: '已发送',
  issues: '异常与取消',
  senders: '发件账号',
  recipients: '常用收件人',
}
const DEFAULT_FILTER: WorkbenchFilter = {
  issueStatus: 'all',
  imapFilter: 'all',
}
const EMPTY_UPDATE_PROGRESS: UpdateDownloadProgress = {
  downloaded: 0,
  total: null,
  percent: null,
}

function getViewForTaskStatus(status: TaskStatus): 'queue' | 'sent' | 'issues' {
  if (status === 'scheduled' || status === 'sending') return 'queue'
  if (status === 'accepted') return 'sent'
  return 'issues'
}

function loadCachedTheme(): ThemeMode {
  try {
    const saved = window.localStorage.getItem(THEME_CACHE_KEY)
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved
    }
  } catch {
    // ignore storage errors
  }
  return 'system'
}

function isValidThemePalette(value: unknown): value is ThemePalette {
  return (
    value === 'default' ||
    value === 'warm' ||
    value === 'sage' ||
    value === 'slate'
  )
}

function loadCachedPalette(): ThemePalette {
  try {
    const saved = window.localStorage.getItem(PALETTE_CACHE_KEY)
    if (isValidThemePalette(saved)) {
      return saved
    }
  } catch {
    // ignore storage errors
  }
  return 'default'
}

function createDefaultSettings(): AppSettings {
  return {
    quickTimePresets: normalizeQuickTimePresets(),
    theme: loadCachedTheme(),
    themePalette: loadCachedPalette(),
    autoStartEnabled: false,
    closeToTray: true,
    alwaysMinimizeToTray: false,
    wakeLockEnabled: true,
    desktopNotifications: true,
    missedGraceSeconds: 5,
    smtpPreconnectEnabled: true,
    smtpPreconnectLeadSeconds: 3,
    autoCheckUpdates: true,
    imageCompressEnabled: true,
    imageMaxDimension: 1920,
    imageQuality: 78,
    autoPurgeAttachmentsEnabled: false,
    autoPurgeAttachmentsDays: 90,
  }
}

function createInitialEngineStatus(): EngineStatus {
  return {
    ready: true,
    mode: 'smtp_relay',
    wakeLockActive: false,
    scheduledCount: 0,
    sendingCount: 0,
    lastCheckedAt: Date.now(),
  }
}

function upsertTaskById(list: MailTask[], incoming: MailTask): MailTask[] {
  const exists = list.some((t) => t.id === incoming.id)
  if (exists) {
    return list.map((t) => (t.id === incoming.id ? incoming : t))
  }
  return [incoming, ...list]
}

function BootstrapSkeleton() {
  return (
    <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground select-none">
      {/* Left rail placeholder */}
      <aside className="flex h-full w-[216px] shrink-0 flex-col bg-background">
        <div
          data-tauri-drag-region
          className="flex h-11 shrink-0 items-center gap-2.5 px-4"
        >
          <div className="h-6 w-6 animate-pulse rounded-md bg-muted" />
          <div className="h-4 w-16 animate-pulse rounded bg-muted" />
        </div>
        <div className="flex min-h-0 flex-1 flex-col px-3 pb-3 pt-1">
          <div className="h-9 w-full animate-pulse rounded-[8px] bg-muted/90" />
          <div className="mt-5 space-y-1.5">
            <div className="h-8 w-full animate-pulse rounded-[8px] bg-muted" />
            <div className="h-8 w-full animate-pulse rounded-[8px] bg-muted/70" />
            <div className="h-8 w-full animate-pulse rounded-[8px] bg-muted/70" />
          </div>
          <div className="mt-auto space-y-2 pt-3">
            <div className="h-3 w-24 animate-pulse rounded bg-muted/80" />
          </div>
        </div>
      </aside>

      {/* Right L-shell column: outer titlebar + floating workspace canvas */}
      <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
        <div
          data-tauri-drag-region
          className="flex h-11 shrink-0 items-center justify-between gap-4 pl-2 pr-0"
        >
          <div className="h-4 w-20 animate-pulse rounded bg-muted" />
          <WindowControls className="h-full shrink-0" />
        </div>

        <div className="min-h-0 flex-1 pb-2 pr-2">
          <div className="flex h-full w-full flex-col overflow-hidden rounded-[12px] border border-border bg-surface">
            <div className="grid min-h-0 flex-1 grid-cols-[40%_60%] divide-x divide-border">
              <div className="space-y-2.5 p-4">
                <div className="h-8 w-full animate-pulse rounded-[8px] bg-muted/80" />
                {[0, 1, 2, 3].map((i) => (
                  <div
                    key={i}
                    className="space-y-2 rounded-[8px] px-3.5 py-3"
                  >
                    <div className="h-3.5 w-3/4 animate-pulse rounded bg-muted" />
                    <div className="h-3 w-1/2 animate-pulse rounded bg-muted/70" />
                  </div>
                ))}
              </div>
              <div className="space-y-5 p-6">
                <div className="h-5 w-2/3 animate-pulse rounded bg-muted" />
                <div className="space-y-2.5">
                  <div className="h-3.5 w-1/2 animate-pulse rounded bg-muted/70" />
                  <div className="h-3.5 w-2/5 animate-pulse rounded bg-muted/70" />
                </div>
                <div className="h-48 animate-pulse rounded-[10px] bg-muted/50" />
              </div>
            </div>
          </div>
        </div>
      </div>
    </div>
  )
}

function AppContent() {
  const { privacyMode, setPrivacyMode } = usePrivacy()
  const [runtimeState, setRuntimeState] = React.useState<
    'checking' | 'non_tauri' | 'loading' | 'ready' | 'error'
  >('checking')
  const [bootstrapError, setBootstrapError] = React.useState<string | null>(null)

  const [activeView, setActiveView] = React.useState<NavView>('queue')
  const hasBootstrapped = React.useRef(false)
  const [userPrefCollapsed, setUserPrefCollapsed] = React.useState(() => {
    try {
      return window.localStorage.getItem(SIDEBAR_COLLAPSED_KEY) === 'true'
    } catch {
      return false
    }
  })
  const [isNarrowViewport, setIsNarrowViewport] = React.useState(
    () => window.matchMedia('(max-width: 959px)').matches
  )
  const [narrowCollapsed, setNarrowCollapsed] = React.useState(true)
  const sidebarCollapsed = isNarrowViewport ? narrowCollapsed : userPrefCollapsed
  const [settingsOpen, setSettingsOpen] = React.useState(false)
  const settingsOpenRef = React.useRef(false)
  React.useLayoutEffect(() => {
    settingsOpenRef.current = settingsOpen
  }, [settingsOpen])
  const [settingsTab, setSettingsTab] = React.useState<SettingsTab>('appearance')

  const [senders, setSenders] = React.useState<SenderRecord[]>([])
  const [recipients, setRecipients] = React.useState<RecipientRecord[]>([])
  const [tasks, setTasks] = React.useState<MailTask[]>([])
  const [drafts, setDrafts] = React.useState<MailDraft[]>([])
  const [recoveredDraftIds, setRecoveredDraftIds] = React.useState<string[]>([])
  const announcedRecovery = React.useRef(false)
  const [selectedDraftId, setSelectedDraftId] = React.useState<string | null>(null)
  const [draftSearchQuery, setDraftSearchQuery] = React.useState('')

  const [selectedTaskId, setSelectedTaskId] = React.useState<string | null>(null)
  const [searchQuery, setSearchQuery] = React.useState('')
  const [workbenchFilter, setWorkbenchFilter] = React.useState<WorkbenchFilter>(DEFAULT_FILTER)

  React.useEffect(() => {
    setWorkbenchFilter(DEFAULT_FILTER)
  }, [activeView])

  const [engineStatus, setEngineStatus] = React.useState<EngineStatus>(() =>
    createInitialEngineStatus()
  )

  const [settings, setSettings] = React.useState<AppSettings>(() =>
    createDefaultSettings()
  )
  const [resolvedTheme, setResolvedTheme] = React.useState<'light' | 'dark'>('light')

  // Dialogs & Intents
  const [composeRequest, setComposeRequest] = React.useState<ComposeRequest | null>(
    null
  )
  const viewFollowStateRef = React.useRef({
    activeView,
    selectedTaskId,
    searchQuery,
    composeOpen: Boolean(composeRequest),
    settingsOpen,
    tasks,
  })
  React.useLayoutEffect(() => {
    viewFollowStateRef.current = {
      activeView,
      selectedTaskId,
      searchQuery,
      composeOpen: Boolean(composeRequest),
      settingsOpen,
      tasks,
    }
  }, [activeView, selectedTaskId, searchQuery, composeRequest, settingsOpen, tasks])
  const [cancelTarget, setCancelTarget] = React.useState<MailTask | null>(null)
  const [cancellingTask, setCancellingTask] = React.useState(false)
  const [deleteTarget, setDeleteTarget] = React.useState<MailTask | null>(null)
  const [deletingTask, setDeletingTask] = React.useState(false)
  const [deleteTaskError, setDeleteTaskError] = React.useState<string | null>(null)
  const [exitConfirmPayload, setExitConfirmPayload] =
    React.useState<ExitConfirmPayload | null>(null)
  const [forcingExit, setForcingExit] = React.useState(false)
  const [requeryingTaskIds, setRequeryingTaskIds] = React.useState<
    Record<string, boolean>
  >({})
  const [imapTask, setImapTask] = React.useState<MailTask | null>(null)
  const imapRecipient = imapTask ? recipients.find(
    (recipient) => normalizeEmail(recipient.email) === normalizeEmail(imapTask.recipientEmail)
  ) : undefined
  const [senderSheetIntent, setSenderSheetIntent] =
    React.useState<SenderSheetIntent | null>(null)
  const [imagePreviewState, setImagePreviewState] = React.useState<{
    items: ImagePreviewItem[]
    initialIndex: number
  } | null>(null)

  // In-app Auto-Updater State
  const [appVersion, setAppVersion] = React.useState('0.1.0')
  const [pendingUpdate, setPendingUpdate] = React.useState<Update | null>(null)
  const [updateDialogOpen, setUpdateDialogOpen] = React.useState(false)
  const [checkingUpdate, setCheckingUpdate] = React.useState(false)
  const [updatePhase, setUpdatePhase] = React.useState<UpdateDialogPhase>('available')
  const [updateProgress, setUpdateProgress] =
    React.useState<UpdateDownloadProgress>(EMPTY_UPDATE_PROGRESS)
  const [updateError, setUpdateError] = React.useState<string | null>(null)
  const [updateStatusText, setUpdateStatusText] = React.useState<string | null>(null)

  const isMountedRef = React.useRef(true)
  const pendingUpdateRef = React.useRef<Update | null>(null)
  const updateOpRef = React.useRef<'idle' | 'checking' | 'downloading' | 'installing'>('idle')
  const startupAutoCheckEnabledRef = React.useRef<boolean | null>(null)
  const startupUpdateCheckStartedRef = React.useRef(false)

  const replacePendingUpdate = React.useCallback((next: Update | null) => {
    if (
      updateOpRef.current === 'downloading' ||
      updateOpRef.current === 'installing'
    ) {
      if (next && next !== pendingUpdateRef.current) {
        disposeUpdateHandle(next)
      }
      return
    }
    const previous = pendingUpdateRef.current
    if (previous && previous !== next) {
      disposeUpdateHandle(previous)
    }
    pendingUpdateRef.current = next
    setPendingUpdate(next)
  }, [])

  React.useEffect(() => {
    isMountedRef.current = true
    void getAppVersion().then((version) => {
      if (isMountedRef.current && version) {
        setAppVersion(version)
      }
    })
    return () => {
      isMountedRef.current = false
      disposeUpdateHandle(pendingUpdateRef.current)
      pendingUpdateRef.current = null
    }
  }, [])

  React.useEffect(() => {
    const media = window.matchMedia('(max-width: 959px)')
    const onChange = (event: MediaQueryListEvent) => {
      setIsNarrowViewport(event.matches)
      setNarrowCollapsed(true)
    }
    setIsNarrowViewport(media.matches)
    media.addEventListener('change', onChange)
    return () => media.removeEventListener('change', onChange)
  }, [])

  const handleToggleSidebar = () => {
    if (isNarrowViewport) {
      setNarrowCollapsed((collapsed) => !collapsed)
      return
    }
    const next = !userPrefCollapsed
    setUserPrefCollapsed(next)
    try {
      window.localStorage.setItem(SIDEBAR_COLLAPSED_KEY, String(next))
    } catch {
      // ignore storage errors
    }
  }

  // Theme application (System / Light / Dark)
  React.useEffect(() => {
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const apply = () => {
      const dark =
        settings.theme === 'dark' ||
        (settings.theme === 'system' && media.matches)
      document.documentElement.classList.toggle('dark', dark)
      setResolvedTheme(dark ? 'dark' : 'light')
    }
    apply()
    try {
      window.localStorage.setItem(THEME_CACHE_KEY, settings.theme)
    } catch {
      // ignore storage errors
    }
    media.addEventListener('change', apply)
    return () => media.removeEventListener('change', apply)
  }, [settings.theme])

  // Theme palette application (default / warm / sage / slate)
  React.useEffect(() => {
    document.documentElement.dataset.palette = settings.themePalette
    try {
      window.localStorage.setItem(PALETTE_CACHE_KEY, settings.themePalette)
    } catch {
      // ignore storage errors
    }
  }, [settings.themePalette])

  // Load initial state from Tauri v2 backend
  const loadBootstrap = React.useCallback(async (options?: { silent?: boolean }) => {
    if (!isTauriRuntime()) {
      setRuntimeState('non_tauri')
      return
    }
    if (!options?.silent) {
      setRuntimeState('loading')
    }
    setBootstrapError(null)
    try {
      const state = await getBootstrapState()
      if (!hasBootstrapped.current) {
        hasBootstrapped.current = true
        const hasQueue = state.tasks.some((task) => getViewForTaskStatus(task.status) === 'queue')
        const hasSent = state.tasks.some((task) => task.status === 'accepted')
        const hasIssues = state.tasks.some((task) => getViewForTaskStatus(task.status) === 'issues')
        if (!hasQueue && (hasSent || hasIssues)) {
          setActiveView((view) => view === 'queue' ? (hasSent ? 'sent' : 'issues') : view)
        }
      }
      setEngineStatus(state.engineStatus)
      const hydratedSettings: AppSettings = {
        ...state.settings,
        themePalette: isValidThemePalette(state.settings.themePalette)
          ? state.settings.themePalette
          : 'default',
        quickTimePresets: normalizeQuickTimePresets(state.settings.quickTimePresets),
        autoStartEnabled: state.settings.autoStartEnabled ?? false,
        alwaysMinimizeToTray: state.settings.alwaysMinimizeToTray ?? false,
        smtpPreconnectEnabled: state.settings.smtpPreconnectEnabled ?? true,
        smtpPreconnectLeadSeconds: state.settings.smtpPreconnectLeadSeconds ?? 3,
        autoCheckUpdates: state.settings.autoCheckUpdates ?? true,
        imageCompressEnabled: state.settings.imageCompressEnabled ?? true,
        imageMaxDimension: state.settings.imageMaxDimension ?? 1920,
        imageQuality: state.settings.imageQuality ?? 78,
        autoPurgeAttachmentsEnabled:
          state.settings.autoPurgeAttachmentsEnabled ?? false,
        autoPurgeAttachmentsDays: state.settings.autoPurgeAttachmentsDays ?? 90,
      }
      if (startupAutoCheckEnabledRef.current === null) {
        startupAutoCheckEnabledRef.current = hydratedSettings.autoCheckUpdates
      }
      settingsRef.current = hydratedSettings
      setSettings(hydratedSettings)
      setSenders(state.senders)
      setRecipients(state.recipients)
      setTasks(state.tasks)
      setDrafts([...(state.drafts ?? [])].sort((a, b) => b.updatedAt - a.updatedAt))
      setRecoveredDraftIds(state.recoveredDraftIds ?? [])
      setSelectedTaskId((prev) => {
        if (prev && state.tasks.some((t) => t.id === prev)) return prev
        const firstScheduled = state.tasks.find(
          (t) => t.status === 'scheduled' || t.status === 'sending'
        )
        return firstScheduled?.id ?? state.tasks[0]?.id ?? null
      })
      setRuntimeState('ready')
    } catch (err) {
      const msg = extractErrorMessage(err, '无法连接到 DMail 后端服务')
      setBootstrapError(msg)
      setRuntimeState('error')
      toast.error('初始化加载失败', {
        description: maskTextEmails(msg, isPrivacyModeEnabled()),
      })
    }
  }, [])

  React.useEffect(() => {
    void loadBootstrap()
  }, [loadBootstrap])

  React.useEffect(() => {
    if (runtimeState !== 'ready' || announcedRecovery.current || !recoveredDraftIds.length) return
    announcedRecovery.current = true
    toast.info(`已恢复 ${recoveredDraftIds.length} 封未保存草稿`, {
      id: RECOVERED_DRAFTS_TOAST_ID,
      action: {
        label: '查看草稿箱',
        onClick: () => {
          toast.dismiss(RECOVERED_DRAFTS_TOAST_ID)
          setDraftSearchQuery('')
          setSelectedDraftId(recoveredDraftIds[0])
          setActiveView('drafts')
        },
      },
    })
  }, [runtimeState, recoveredDraftIds])

  React.useEffect(() => {
    if (activeView === 'drafts') {
      toast.dismiss(RECOVERED_DRAFTS_TOAST_ID)
    }
  }, [activeView])

  // Subscribe to Tauri v2 backend events once ready
  React.useEffect(() => {
    if (runtimeState !== 'ready' || !isTauriRuntime()) return

    return subscribeDMailEvents({
      onTaskUpdated: (incoming) => {
        const snapshot = viewFollowStateRef.current
        const prevTask = snapshot.tasks.find((item) => item.id === incoming.id)

        setTasks((prev) => upsertTaskById(prev, incoming))

        const wasInQueue =
          prevTask?.status === 'scheduled' || prevTask?.status === 'sending'
        const isDeliveryOutcome =
          incoming.status === 'accepted' ||
          incoming.status === 'failed' ||
          incoming.status === 'missed' ||
          incoming.status === 'uncertain'

        if (!wasInQueue || !isDeliveryOutcome) return

        const targetView: NavView =
          incoming.status === 'accepted' ? 'sent' : 'issues'
        const subjectLabel = maskSubject(incoming.subject, isPrivacyModeEnabled())
        const outcomeTitle =
          incoming.status === 'accepted'
            ? '邮件已发送'
            : incoming.status === 'failed'
              ? '邮件发送失败'
              : incoming.status === 'missed'
                ? '邮件已错过触发窗口'
                : '邮件投递结果待确认'

        const shouldAutoFollow =
          snapshot.activeView === 'queue' &&
          snapshot.selectedTaskId === incoming.id &&
          !snapshot.composeOpen &&
          !snapshot.settingsOpen &&
          !snapshot.searchQuery.trim()

        if (shouldAutoFollow) {
          setWorkbenchFilter(DEFAULT_FILTER)
          setActiveView(targetView)
          setSelectedTaskId(incoming.id)
          if (incoming.status === 'accepted') {
            toast.success(outcomeTitle, { description: subjectLabel })
          } else {
            toast.warning(outcomeTitle, { description: subjectLabel })
          }
          return
        }

        const viewAction = {
          label: '查看',
          onClick: () => {
            setSettingsOpen(false)
            setWorkbenchFilter(DEFAULT_FILTER)
            setSearchQuery('')
            setActiveView(targetView)
            setSelectedTaskId(incoming.id)
          },
        }
        if (incoming.status === 'accepted') {
          toast.success(outcomeTitle, {
            description: subjectLabel,
            action: viewAction,
          })
        } else {
          toast.warning(outcomeTitle, {
            description: subjectLabel,
            action: viewAction,
          })
        }
      },
      onEngineUpdated: (status) => {
        setEngineStatus(status)
      },
      onExitConfirmRequired: (payload) => {
        setExitConfirmPayload(payload)
      },
    })
  }, [runtimeState])

  // Startup silent update check (runs at most once per session after bootstrap)
  React.useEffect(() => {
    if (runtimeState !== 'ready' || !isTauriRuntime()) return
    if (startupUpdateCheckStartedRef.current) return
    if (startupAutoCheckEnabledRef.current === false) return

    const timer = window.setTimeout(() => {
      if (startupUpdateCheckStartedRef.current || updateOpRef.current !== 'idle') return
      startupUpdateCheckStartedRef.current = true
      updateOpRef.current = 'checking'
      setCheckingUpdate(true)
      void (async () => {
        try {
          const found = await checkForAppUpdate()
          if (!isMountedRef.current || updateOpRef.current !== 'checking') {
            disposeUpdateHandle(found)
            return
          }
          if (found) {
            replacePendingUpdate(found)
            setUpdatePhase('available')
            setUpdateProgress(EMPTY_UPDATE_PROGRESS)
            setUpdateError(null)
            setUpdateStatusText(`发现新版本 v${found.version}`)
            if (!settingsOpenRef.current) setUpdateDialogOpen(true)
          } else {
            setUpdateStatusText('已是最新版本')
          }
        } catch {
          // Fail silently on startup automatic check
        } finally {
          if (updateOpRef.current === 'checking') {
            updateOpRef.current = 'idle'
          }
          if (isMountedRef.current) {
            setCheckingUpdate(false)
          }
        }
      })()
    }, 2500)

    return () => {
      window.clearTimeout(timer)
    }
  }, [runtimeState, replacePendingUpdate])

  // Computed lists
  const waitingScheduledCount = React.useMemo(
    () => tasks.filter((t) => t.status === 'scheduled').length,
    [tasks]
  )
  const sendingTaskCount = React.useMemo(
    () => tasks.filter((t) => t.status === 'sending').length,
    [tasks]
  )
  const activeTaskCount = waitingScheduledCount + sendingTaskCount
  const scheduledCount = activeTaskCount
  const dialogScheduledCount = Math.max(waitingScheduledCount, engineStatus.scheduledCount)
  const dialogSendingCount = Math.max(sendingTaskCount, engineStatus.sendingCount)
  const dialogActiveTaskCount = dialogScheduledCount + dialogSendingCount
  const updateBusy =
    checkingUpdate || updatePhase === 'downloading' || updatePhase === 'installing'
  const availableUpdateSummary = React.useMemo<AvailableUpdateSummary | null>(() => {
    if (!pendingUpdate) return null
    return {
      version: pendingUpdate.version,
      date: pendingUpdate.date,
      body: pendingUpdate.body,
    }
  }, [pendingUpdate])
  const sentCount = React.useMemo(
    () => tasks.filter((t) => t.status === 'accepted').length,
    [tasks]
  )
  const issuesCount = React.useMemo(
    () => tasks.filter((t) => getViewForTaskStatus(t.status) === 'issues').length,
    [tasks]
  )
  const abnormalCount = React.useMemo(
    () => tasks.filter((t) => t.status === 'failed' || t.status === 'missed' || t.status === 'uncertain').length,
    [tasks]
  )

  const visibleTasks = React.useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    return tasks
      .filter((t) => {
        if (getViewForTaskStatus(t.status) !== activeView) return false
        if (activeView === 'issues' && workbenchFilter.issueStatus !== 'all' &&
          t.status !== workbenchFilter.issueStatus) return false
        if (activeView === 'sent' && workbenchFilter.imapFilter !== 'all' &&
          (t.imapStatus === 'found') !== (workbenchFilter.imapFilter === 'found')) return false
        if (!q) return true
        return (
          t.subject.toLowerCase().includes(q) ||
          t.senderEmail.toLowerCase().includes(q) ||
          t.recipientEmail.toLowerCase().includes(q) ||
          (t.recipientLabel ?? '').toLowerCase().includes(q) ||
          (t.attachments ?? []).some(
            (att) =>
              att.fileName.toLowerCase().includes(q) ||
              att.originalFileName.toLowerCase().includes(q)
          )
        )
      })
      .sort((a, b) => {
        const ta = getTaskBaseTimestamp(a)
        const tb = getTaskBaseTimestamp(b)
        return activeView === 'queue' ? ta - tb : tb - ta
      })
  }, [tasks, activeView, workbenchFilter, searchQuery])

  // Ensure a valid task stays selected when switching views/filters
  React.useEffect(() => {
    if (activeView !== 'queue' && activeView !== 'sent' && activeView !== 'issues') return
    if (visibleTasks.length === 0) return
    if (!selectedTaskId || !visibleTasks.some((t) => t.id === selectedTaskId)) {
      setSelectedTaskId(visibleTasks[0].id)
    }
  }, [activeView, visibleTasks, selectedTaskId])

  const selectedTask = React.useMemo(
    () => tasks.find((t) => t.id === selectedTaskId) ?? null,
    [tasks, selectedTaskId]
  )

  const visibleDrafts = React.useMemo(
    () => drafts.filter((draft) => matchesDraftSearch(draft, draftSearchQuery)),
    [drafts, draftSearchQuery]
  )
  const selectedDraft = visibleDrafts.find((draft) => draft.id === selectedDraftId) ??
    visibleDrafts[0]

  React.useEffect(() => {
    if (activeView === 'drafts') setSelectedDraftId(selectedDraft?.id ?? null)
  }, [activeView, selectedDraft?.id])

  // Global keyboard shortcuts
  React.useEffect(() => {
    if (runtimeState !== 'ready') return

    const hasOpenModalLayer = () =>
      Boolean(
        composeRequest ||
          cancelTarget ||
          deleteTarget ||
          exitConfirmPayload ||
          updateDialogOpen ||
          imagePreviewState
      ) ||
      document.querySelector(
        '[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]'
      ) !== null

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.isComposing) return

      if (
        (e.ctrlKey || e.metaKey) &&
        e.shiftKey &&
        !e.altKey &&
        e.key.toLowerCase() === 'h'
      ) {
        e.preventDefault()
        const next = !privacyMode
        setPrivacyMode(next)
        toast.info(next ? '已开启脱敏模式' : '已关闭脱敏模式')
        return
      }

      const target = e.target as HTMLElement | null
      const isTextInput =
        target?.tagName === 'INPUT' ||
        target?.tagName === 'TEXTAREA' ||
        target?.tagName === 'SELECT' ||
        target?.isContentEditable

      if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.key === ',') {
        e.preventDefault()
        if (e.repeat) return
        if (settingsOpen) {
          if (document.querySelector('[role="alertdialog"][data-state="open"]')) return
          if (updatePhase === 'downloading' || updatePhase === 'ready-to-install' || updatePhase === 'installing') return
          setSettingsOpen(false)
        } else if (!hasOpenModalLayer()) {
          setSettingsOpen(true)
        }
        return
      }
      if (settingsOpen || hasOpenModalLayer()) return

      if (e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'n') {
        e.preventDefault()
        setComposeRequest({ mode: 'create' })
        return
      }

      if (e.ctrlKey && !e.altKey && !e.shiftKey && /^[1-6]$/.test(e.key)) {
        e.preventDefault()
        const views: NavView[] = ['queue', 'drafts', 'sent', 'issues', 'senders', 'recipients']
        setActiveView(views[Number(e.key) - 1])
        return
      }

      if (isTextInput) return

      if (activeView === 'drafts') {
        if (!selectedDraft || e.ctrlKey || e.metaKey || e.altKey) return
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault()
          const index = visibleDrafts.indexOf(selectedDraft)
          const step = e.key === 'ArrowDown' ? 1 : -1
          const nextIndex = Math.max(0, Math.min(visibleDrafts.length - 1, index + step))
          setSelectedDraftId(visibleDrafts[nextIndex].id)
        } else if (e.key.toLowerCase() === 'e') {
          e.preventDefault()
          setComposeRequest({ mode: 'draft', draft: selectedDraft })
        }
        return
      }

      if (
        (activeView === 'queue' || activeView === 'sent' || activeView === 'issues') &&
        (e.key === 'ArrowDown' || e.key === 'ArrowUp') &&
        visibleTasks.length > 0
      ) {
        e.preventDefault()
        const idx = visibleTasks.findIndex((t) => t.id === selectedTaskId)
        const nextIdx =
          idx < 0
            ? 0
            : e.key === 'ArrowDown'
              ? Math.min(visibleTasks.length - 1, idx + 1)
              : Math.max(0, idx - 1)
        setSelectedTaskId(visibleTasks[nextIdx].id)
        return
      }

      if (
        (activeView === 'queue' || activeView === 'sent' || activeView === 'issues') &&
        e.key.toLowerCase() === 'e' &&
        !e.ctrlKey && !e.metaKey && !e.altKey &&
        selectedTask?.status === 'scheduled'
      ) {
        e.preventDefault()
        setComposeRequest({ mode: 'edit', task: selectedTask })
      }
    }

    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [
    runtimeState,
    activeView,
    settingsOpen,
    updatePhase,
    composeRequest,
    cancelTarget,
    deleteTarget,
    exitConfirmPayload,
    updateDialogOpen,
    imagePreviewState,
    visibleTasks,
    visibleDrafts,
    selectedDraft,
    selectedTaskId,
    selectedTask,
    privacyMode,
    setPrivacyMode,
  ])

  // -------------------------------------------------------------------------
  // Backend Command Handlers
  // -------------------------------------------------------------------------

  const mergeSavedSender = React.useCallback((saved: SenderRecord) => {
    setSenders((prev) => {
      const exists = prev.some((s) => s.id === saved.id)
      const next = exists
        ? prev.map((s) => (s.id === saved.id ? saved : s))
        : [...prev, saved]
      if (saved.isDefault) {
        return next.map((s) => ({ ...s, isDefault: s.id === saved.id }))
      }
      return next
    })
  }, [])

  const handleQuickSaveRecipient = async (
    email: string
  ): Promise<RecipientRecord | null> => {
    const existing = recipients.find(
      (r) => normalizeEmail(r.email) === normalizeEmail(email)
    )
    if (existing) return existing
    try {
      const created = await upsertRecipient({
        email: email.trim(),
        imapEnabled: false,
        imapSecurity: 'ssl',
        imapUsername: email.trim(),
      })
      setRecipients((prev) => [
        created,
        ...prev.filter((r) => r.id !== created.id),
      ])
      toast.success('已存为常用收件人', {
        description: `${maskEmail(created.email, isPrivacyModeEnabled())}（默认未启用 IMAP，可随时在设置中开启）`,
      })
      return created
    } catch (err) {
      toast.error('保存常用收件人失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
      return null
    }
  }

  const handleSaveDraft = async (input: SaveDraftInput) => {
    const saved = await saveDraft(input)
    setDrafts((prev) => [saved, ...prev.filter((draft) => draft.id !== saved.id)]
      .sort((a, b) => b.updatedAt - a.updatedAt))
    if (activeView === 'drafts') {
      setDraftSearchQuery((prev) => matchesDraftSearch(saved, prev) ? prev : '')
      setSelectedDraftId(saved.id)
    }
    toast.success('已保存到草稿箱')
  }

  const handleDeleteDraft = async (draftId: string) => {
    await deleteDraft(draftId)
    setDrafts((prev) => prev.filter((draft) => draft.id !== draftId))
    toast.success('已删除草稿')
  }

  const handleOpenDraftAttachment = async (draftId: string, attachmentId: string) => {
    try {
      await openDraftAttachment(draftId, attachmentId)
    } catch (err) {
      toast.error('打开附件失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
    }
  }

  const handleSubmitMail = async (payload: CreateTaskInput & { editTaskId?: string }):
    Promise<{ ok: boolean; error?: string }> => {
    try {
      if (payload.editTaskId) {
        const updated = await updateMailTask(payload.editTaskId, {
          senderEmail: payload.senderEmail,
          recipientEmail: payload.recipientEmail,
          subject: payload.subject,
          body: payload.body,
          timezone: payload.timezone,
          scheduledAt: payload.scheduledAt ?? Date.now() + 60_000,
          attachments: payload.attachments,
          compressImages: payload.compressImages,
        })
        setTasks((prev) => upsertTaskById(prev, updated))
        setSelectedTaskId(updated.id)
        toast.success('预约已更新', {
          description: maskSubject(updated.subject, isPrivacyModeEnabled()),
        })
        return { ok: true }
      }

      const created = await createMailTask({
        mode: payload.mode,
        sourceDraftId: payload.sourceDraftId,
        senderEmail: payload.senderEmail,
        recipientEmail: payload.recipientEmail,
        subject: payload.subject,
        body: payload.body,
        timezone: payload.timezone,
        scheduledAt: payload.mode === 'scheduled' ? payload.scheduledAt : undefined,
        attachments: payload.attachments,
        compressImages: payload.compressImages,
      })
      setTasks((prev) => upsertTaskById(prev, created))
      setSelectedTaskId(created.id)
      if (payload.sourceDraftId) {
        setDrafts((prev) => prev.filter((draft) => draft.id !== payload.sourceDraftId))
      }

      const maskedSubject = maskSubject(created.subject, isPrivacyModeEnabled())
      if (payload.mode === 'immediate') {
        setActiveView(getViewForTaskStatus(created.status))
        setWorkbenchFilter(DEFAULT_FILTER)
        toast.info('已提交立即发送（认证 SMTP）', { description: maskedSubject })
      } else {
        setActiveView('queue')
        toast.success('定时预约已创建', {
          description: `${maskedSubject} · 已加入待发队列`,
        })
      }
      return { ok: true }
    } catch (err) {
      const msg = extractErrorMessage(err, '提交邮件任务失败')
      toast.error(payload.editTaskId ? '更新预约失败' : '创建任务失败', {
        description: maskTextEmails(msg, isPrivacyModeEnabled()),
      })
      return { ok: false, error: msg }
    }
  }

  const handleConfirmCancelTask = async () => {
    if (!cancelTarget || cancellingTask) return
    const target = cancelTarget
    setCancellingTask(true)
    try {
      const updated = await cancelMailTask(target.id)
      setTasks((prev) => upsertTaskById(prev, updated))
      toast.success('已取消该预约', {
        description: maskSubject(target.subject, isPrivacyModeEnabled()),
      })
      setCancelTarget(null)
    } catch (err) {
      toast.error('取消预约失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
    } finally {
      setCancellingTask(false)
    }
  }

  const handleConfirmDeleteTask = async () => {
    if (!deleteTarget || deletingTask) return
    const target = deleteTarget
    setDeletingTask(true)
    try {
      await deleteMailTask(target.id)
      const index = visibleTasks.findIndex((task) => task.id === target.id)
      const nextId = index < 0 ? null : (visibleTasks[index + 1] ?? visibleTasks[index - 1])?.id ?? null
      setTasks((prev) => prev.filter((task) => task.id !== target.id))
      setSelectedTaskId((prev) => prev === target.id ? nextId : prev)
      toast.success('已删除邮件记录', {
        description: maskSubject(target.subject, isPrivacyModeEnabled()),
      })
      setDeleteTarget(null)
      setDeleteTaskError(null)
    } catch (err) {
      const message = extractErrorMessage(err, '删除邮件记录失败')
      setDeleteTaskError(message)
      toast.error('删除邮件记录失败', {
        description: maskTextEmails(message, isPrivacyModeEnabled()),
      })
    } finally {
      setDeletingTask(false)
    }
  }

  const handleRequeryImap = async (task: MailTask) => {
    if (requeryingTaskIds[task.id]) return
    setRequeryingTaskIds((prev) => ({ ...prev, [task.id]: true }))
    try {
      const updated = await recheckTaskImap(task.id)
      setTasks((prev) => upsertTaskById(prev, updated))
      const privacy = isPrivacyModeEnabled()
      if (
        updated.imapStatus === 'found' &&
        typeof updated.imapReceivedAt === 'number'
      ) {
        const drift = getTaskArrivalDriftSec(updated)
        toast.success('已查到收件邮箱实到时间', {
          description: `${formatDateTimeSec(updated.imapReceivedAt)}${
            typeof drift === 'number' ? ` (${formatSignedSec(drift)})` : ''
          }${updated.imapFolder ? ` · ${updated.imapFolder}` : ''}`,
        })
      } else if (updated.imapStatus === 'polling') {
        toast.info('已开始轮询收件邮箱实到时间', {
          description: maskEmail(updated.recipientEmail, privacy),
        })
      } else if (updated.imapStatus === 'error') {
        toast.error('重查 IMAP 失败', {
          description: updated.imapReason
            ? maskTextEmails(updated.imapReason, privacy)
            : '无法连接或认证目标 IMAP 服务器',
        })
      } else {
        toast.info('暂未在目标邮箱中查到匹配邮件', {
          description: updated.imapReason
            ? maskTextEmails(updated.imapReason, privacy)
            : maskEmail(updated.recipientEmail, privacy),
        })
      }
    } catch (err) {
      toast.error('重查 IMAP 失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
    } finally {
      setRequeryingTaskIds((prev) => {
        const next = { ...prev }
        delete next[task.id]
        return next
      })
    }
  }

  const handleGoEnableImap = (task: MailTask) => {
    setImapTask(task)
  }

  const handleOpenAttachment = async (
    task: MailTask,
    attachment: MailAttachment
  ) => {
    if (attachment.purged || !attachment.storageKey) {
      toast.info('该附件的本地副本已清理')
      return
    }
    try {
      await openTaskAttachment(task.id, attachment.id)
    } catch (err) {
      const privacy = isPrivacyModeEnabled()
      const displayName = maskFileName(attachment.fileName, privacy)
      toast.error(`无法打开附件「${displayName}」`, {
        description: maskTextEmails(
          extractErrorMessage(err, '本地附件快照不存在或无法使用默认程序打开'),
          privacy
        ),
      })
    }
  }

  const handlePreviewImageAttachments = React.useCallback(
    (items: ImagePreviewItem[], initialIndex: number) => {
      if (items.length === 0) return
      setImagePreviewState({ items, initialIndex })
    },
    []
  )

  const handleOpenAttachmentSource = React.useCallback(
    async (fileName: string, source: AttachmentThumbnailSource) => {
      try {
        await openAttachmentSource(source)
      } catch (err) {
        const privacy = isPrivacyModeEnabled()
        const displayName = maskFileName(fileName, privacy)
        toast.error(`无法打开附件「${displayName}」`, {
          description: maskTextEmails(
            extractErrorMessage(err, '本地附件快照不存在或无法使用默认程序打开'),
            privacy
          ),
        })
      }
    },
    []
  )

  const handleOpenPreviewItemWithDefaultApp = async (item: ImagePreviewItem) => {
    await handleOpenAttachmentSource(item.fileName, item.source)
  }

  const handleSaveSender = async (input: SenderInput): Promise<boolean> => {
    try {
      const saved = await upsertSender(input)
      mergeSavedSender(saved)
      toast.success(input.id ? '发件人已更新' : '已新增发件人', {
        description: `${maskEmail(saved.email, isPrivacyModeEnabled())} · 认证 SMTP (${saved.smtpHost}:${saved.smtpPort})`,
      })
      return true
    } catch (err) {
      toast.error('保存发件人失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
      return false
    }
  }

  const handleTestSenderSmtp = async (
    input: SenderSmtpTestInput
  ): Promise<SenderSmtpTestResult> => {
    if (!isTauriRuntime()) {
      return {
        ok: false,
        message: '当前为非 Tauri 预览环境，无法执行真实 SMTP 认证连接测试',
        durationMs: 0,
      }
    }
    try {
      return await testSenderSmtp(input)
    } catch (err) {
      return {
        ok: false,
        message: extractErrorMessage(err, 'SMTP 连接测试失败'),
        durationMs: 0,
      }
    }
  }

  const handleSetDefaultSender = async (id: string) => {
    try {
      const updatedSenders = await setDefaultSender(id)
      setSenders(updatedSenders)
      const target = updatedSenders.find((s) => s.id === id)
      toast.success('已设为默认发件人', {
        description: target?.email
          ? maskEmail(target.email, isPrivacyModeEnabled())
          : undefined,
      })
    } catch (err) {
      toast.error('设置默认发件人失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
    }
  }

  const handleDeleteSender = async (
    id: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      await deleteSender(id)
      setSenders((prev) => {
        const filtered = prev.filter((s) => s.id !== id)
        if (filtered.length > 0 && !filtered.some((s) => s.isDefault)) {
          filtered[0] = { ...filtered[0], isDefault: true }
        }
        return filtered
      })
      toast.success('已删除发件人')
      return { ok: true }
    } catch (err) {
      const msg = extractErrorMessage(err, '删除发件人失败')
      toast.error('删除发件人失败', {
        description: maskTextEmails(msg, isPrivacyModeEnabled()),
      })
      return { ok: false, error: msg }
    }
  }

  const handleSaveRecipient = async (
    input: RecipientInput,
    imapTaskId?: string
  ): Promise<boolean> => {
    try {
      const saved = await upsertRecipient(input)
      setRecipients((prev) => {
        const exists = prev.some((r) => r.id === saved.id)
        if (exists) {
          return prev.map((r) => (r.id === saved.id ? saved : r))
        }
        return [saved, ...prev]
      })

      const maskedEmail = maskEmail(saved.email, isPrivacyModeEnabled())
      if (imapTaskId) {
        const task = tasks.find((task) => task.id === imapTaskId)
        setImapTask(null)
        toast.success(saved.imapEnabled ? '收件人已保存并启用 IMAP' : '收件人配置已保存', {
          description: maskedEmail,
          action: saved.imapEnabled && task && normalizeEmail(saved.email) === normalizeEmail(task.recipientEmail)
            ? { label: '立即重查 IMAP', onClick: () => void handleRequeryImap(task) }
            : undefined,
        })
      } else {
        toast.success(input.id ? '收件人配置已保存' : '已新增常用收件人', {
          description: saved.imapEnabled
            ? `${maskedEmail} · IMAP 已启用 (${saved.imapHost ?? ''})`
            : `${maskedEmail} · 仅发信`,
        })
      }
      return true
    } catch (err) {
      toast.error('保存收件人失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
      return false
    }
  }

  const handleDeleteRecipient = async (
    id: string
  ): Promise<{ ok: boolean; error?: string }> => {
    try {
      await deleteRecipient(id)
      setRecipients((prev) => prev.filter((r) => r.id !== id))
      toast.success('已删除常用收件人')
      return { ok: true }
    } catch (err) {
      const msg = extractErrorMessage(err, '删除收件人失败')
      toast.error('删除收件人失败', {
        description: maskTextEmails(msg, isPrivacyModeEnabled()),
      })
      return { ok: false, error: msg }
    }
  }

  const handleTestImap = async (
    input: ImapTestInput,
    options?: { silentErrorToast?: boolean }
  ): Promise<ImapTestResult | null> => {
    try {
      const result = await testImapConnection(input)
      const maskedMessage = maskTextEmails(result.message, isPrivacyModeEnabled())
      if (result.ok) {
        toast.success(`IMAP 连接测试通过 (${result.durationMs} ms)`, {
          description: maskedMessage,
        })
      } else if (!options?.silentErrorToast) {
        toast.error('IMAP 连接测试失败', { description: maskedMessage })
      }
      return result
    } catch (err) {
      if (options?.silentErrorToast) {
        return {
          ok: false,
          message: extractErrorMessage(err, 'IMAP 连接测试失败'),
          durationMs: 0,
          mailboxes: [],
        }
      }
      toast.error('IMAP 连接测试失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
      return null
    }
  }


  const settingsRef = React.useRef(settings)
  const settingsQueueRef = React.useRef(Promise.resolve())
  const pendingSettings = React.useRef<Partial<AppSettings>[]>([])

  const handleUpdateSettings = async (patch: Partial<AppSettings>) => {
    if (patch.theme && Object.keys(patch).length === 1 && patch.theme === settings.theme && !pendingSettings.current.length) {
      return
    }
    pendingSettings.current.push(patch)
    setSettings(current => ({ ...current, ...patch }))
    const save = async () => {
      try {
        const saved = await updateSettings({ ...settingsRef.current, ...patch })
        settingsRef.current = saved
        if (patch.theme) {
          const label =
            saved.theme === 'system'
              ? '跟随系统'
              : saved.theme === 'light'
                ? '浅色主题'
                : '深色主题'
          toast.success(`外观已切换为${label}`)
        } else if (patch.quickTimePresets) {
          toast.success('快捷时间预设已更新', { id: 'quick-time-presets-updated' })
        } else if (typeof patch.missedGraceSeconds === 'number') {
          toast.success(`触发迟到宽限阈值已更新为 ${saved.missedGraceSeconds} 秒`)
        }
      } catch (err) {
        toast.error('保存设置失败', {
          description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
        })
      } finally {
        pendingSettings.current.shift()
        setSettings(Object.assign({}, settingsRef.current, ...pendingSettings.current))
      }
    }
    settingsQueueRef.current = settingsQueueRef.current.then(save, save)
    return settingsQueueRef.current
  }

  const handleConfirmForceExit = async () => {
    if (forcingExit) return
    setForcingExit(true)
    try {
      await confirmForceExit()
      setExitConfirmPayload(null)
    } catch (err) {
      toast.error('退出应用失败', {
        description: maskTextEmails(extractErrorMessage(err), isPrivacyModeEnabled()),
      })
    } finally {
      setForcingExit(false)
    }
  }

  const handleCheckUpdate = async () => {
    if (updateOpRef.current !== 'idle') {
      return
    }
    if (!isTauriRuntime()) {
      toast.info('当前处于浏览器预览模式，仅桌面端支持检查更新')
      return
    }

    startupUpdateCheckStartedRef.current = true
    updateOpRef.current = 'checking'
    setCheckingUpdate(true)
    try {
      const found = await checkForAppUpdate()
      if (!isMountedRef.current || updateOpRef.current !== 'checking') {
        disposeUpdateHandle(found)
        return
      }
      if (found) {
        replacePendingUpdate(found)
        setUpdatePhase('available')
        setUpdateProgress(EMPTY_UPDATE_PROGRESS)
        setUpdateError(null)
        setUpdateStatusText(`发现新版本 v${found.version}`)
        if (!settingsOpenRef.current) setUpdateDialogOpen(true)
      } else {
        replacePendingUpdate(null)
        setUpdatePhase('available')
        setUpdateProgress(EMPTY_UPDATE_PROGRESS)
        setUpdateError(null)
        setUpdateStatusText('当前已是最新版本')
        toast.success('当前已是最新版本')
      }
    } catch (error) {
      if (isMountedRef.current) {
        setUpdateStatusText('检查更新失败')
      }
      toast.error(
        `检查更新失败：${maskTextEmails(extractErrorMessage(error), isPrivacyModeEnabled())}`
      )
    } finally {
      if (updateOpRef.current === 'checking') {
        updateOpRef.current = 'idle'
      }
      if (isMountedRef.current) {
        setCheckingUpdate(false)
      }
    }
  }

  const handleInstallUpdate = async () => {
    if (updateOpRef.current !== 'idle') {
      return
    }
    const targetUpdate = pendingUpdateRef.current
    if (!targetUpdate) {
      return
    }

    if (updatePhase === 'ready-to-install') {
      updateOpRef.current = 'installing'
      setUpdatePhase('installing')
      setUpdateError(null)
      try {
        await installAndRelaunchUpdate(targetUpdate)
      } catch (error) {
        if (isMountedRef.current) {
          setUpdatePhase('error')
          setUpdateError(
            extractErrorMessage(error, '安装更新失败，请稍后重试')
          )
        }
      } finally {
        if (updateOpRef.current === 'installing') {
          updateOpRef.current = 'idle'
        }
      }
      return
    }

    const acknowledgedActiveAtDownload = dialogActiveTaskCount > 0
    updateOpRef.current = 'downloading'
    setUpdatePhase('downloading')
    setUpdateProgress(EMPTY_UPDATE_PROGRESS)
    setUpdateError(null)
    try {
      await downloadAppUpdate(targetUpdate, (info) => {
        if (isMountedRef.current) {
          setUpdateProgress(info)
        }
      })
      if (!isMountedRef.current) return

      let liveScheduledCount = waitingScheduledCount
      let liveSendingCount = sendingTaskCount
      try {
        const liveStatus = await checkEngineStatus()
        if (isMountedRef.current) {
          setEngineStatus(liveStatus)
        }
        liveScheduledCount = liveStatus.scheduledCount
        liveSendingCount = liveStatus.sendingCount
      } catch {
        // Fall back to current React state if engine status check fails
      }
      if (!isMountedRef.current) return

      const liveActiveCount = liveScheduledCount + liveSendingCount
      if (liveActiveCount > 0 && !acknowledgedActiveAtDownload) {
        setUpdatePhase('ready-to-install')
        updateOpRef.current = 'idle'
        return
      }

      updateOpRef.current = 'installing'
      setUpdatePhase('installing')
      await installAndRelaunchUpdate(targetUpdate)
    } catch (error) {
      if (!isMountedRef.current) return
      setUpdatePhase('error')
      setUpdateError(extractErrorMessage(error, '下载或安装更新失败，请稍后重试'))
    } finally {
      if (
        updateOpRef.current === 'downloading' ||
        updateOpRef.current === 'installing'
      ) {
        updateOpRef.current = 'idle'
      }
    }
  }

  // -------------------------------------------------------------------------
  // Non-Tauri / Loading / Error Gates
  // -------------------------------------------------------------------------

  if (runtimeState === 'checking' || runtimeState === 'loading') {
    return (
      <>
        <BootstrapSkeleton />
        <Toaster theme={resolvedTheme} />
      </>
    )
  }

  if (runtimeState === 'non_tauri') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background p-6 text-foreground">
        <div
          data-tauri-drag-region
          className="fixed top-0 left-0 right-0 z-10 flex h-11 items-center justify-end pr-0"
        >
          <WindowControls className="h-full shrink-0" />
        </div>
        <div className="w-full max-w-md rounded-[12px] border border-border bg-surface p-6">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[8px] bg-muted text-foreground">
              <Mail className="h-4 w-4" />
            </div>
            <div>
              <h1 className="text-[16px] font-semibold tracking-tight text-foreground">
                DMail 桌面工作台
              </h1>
              <p className="text-xs text-muted-foreground">
                Tauri v2 原生桌面运行环境检测
              </p>
            </div>
          </div>

          <Alert variant="warning" className="mt-4">
            <AlertTriangle className="h-4 w-4" />
            <AlertDescription>
              请在 Tauri 桌面环境中运行 DMail（未检测到后端运行时）。
            </AlertDescription>
          </Alert>

          <p className="mt-3 text-xs leading-relaxed text-muted-foreground">
            定时调度引擎、认证 SMTP 发信、Windows 凭据库与 IMAP 追踪均由原生 Rust 后端托管，无法在纯浏览器标签页中运行。
          </p>

          <div className="mt-4 flex items-center gap-2 rounded-[8px] bg-muted px-3 py-2 font-mono text-[11px] text-foreground select-text">
            <Terminal className="h-3.5 w-3.5 shrink-0 text-muted-foreground" />
            <span>npm run tauri dev</span>
          </div>

          <div className="mt-5 flex justify-end">
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={() => void loadBootstrap()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重新检测
            </Button>
          </div>
        </div>
        <Toaster theme={resolvedTheme} />
      </div>
    )
  }

  if (runtimeState === 'error') {
    return (
      <div className="flex h-screen w-screen items-center justify-center bg-background p-6 text-foreground">
        <div
          data-tauri-drag-region
          className="fixed top-0 left-0 right-0 z-10 flex h-11 items-center justify-end pr-0"
        >
          <WindowControls className="h-full shrink-0" />
        </div>
        <div className="w-full max-w-md rounded-[12px] border border-border bg-surface p-6">
          <div className="flex items-center gap-2.5 text-danger-foreground">
            <AlertTriangle className="h-5 w-5 shrink-0" />
            <h1 className="text-[16px] font-semibold">无法加载 DMail 后端数据</h1>
          </div>
          <p className="mt-3 break-words text-xs leading-relaxed text-muted-foreground">
            {bootstrapError || '初始化请求未返回有效状态，请稍后重试。'}
          </p>
          <div className="mt-5 flex justify-end">
            <Button
              type="button"
              variant="default"
              size="sm"
              onClick={() => void loadBootstrap()}
            >
              <RefreshCw className="h-3.5 w-3.5" />
              重试加载
            </Button>
          </div>
        </div>
        <Toaster theme={resolvedTheme} />
      </div>
    )
  }

  // -------------------------------------------------------------------------
  // Main Ready Workbench
  // -------------------------------------------------------------------------

  return (
    <TooltipProvider delayDuration={250}>
      <div className="flex h-screen w-screen overflow-hidden bg-background text-foreground select-none">
        <SidebarRail
          activeView={activeView}
          settingsOpen={settingsOpen}
          onOpenSettings={() => setSettingsOpen(true)}
          onSelectView={setActiveView}
          collapsed={sidebarCollapsed}
          onToggleCollapse={handleToggleSidebar}
          onOpenCompose={() => setComposeRequest({ mode: 'create' })}
          scheduledCount={scheduledCount}
          draftsCount={drafts.length}
          sentCount={sentCount}
          issuesCount={issuesCount}
          sendersCount={senders.length}
          recipientsCount={recipients.length}
          abnormalCount={abnormalCount}
          engineStatus={engineStatus}
          wakeLockEnabled={settings.wakeLockEnabled}
        />

        <div className="flex min-w-0 flex-1 flex-col overflow-hidden">
          <header
            data-tauri-drag-region
            className="flex h-11 shrink-0 items-center justify-between gap-4 pl-2 pr-0"
          >
            <h1
              data-tauri-drag-region
              className="truncate text-[14px] font-semibold tracking-tight text-foreground"
            >
              {NAV_VIEW_TITLES[activeView]}
            </h1>
            <WindowControls className="h-full shrink-0" />
          </header>

          <main className="min-h-0 flex-1 pb-2 pr-2">
            <div className="flex h-full w-full min-w-0 flex-col overflow-hidden rounded-[12px] border border-border bg-surface">
            {(activeView === 'queue' || activeView === 'sent' || activeView === 'issues') && (
              <MailWorkbench
                mode={activeView}
                tasks={visibleTasks}
                allTasks={tasks}
                recipients={recipients}
                selectedTaskId={selectedTaskId}
                onSelectTask={setSelectedTaskId}
                searchQuery={searchQuery}
                onSearchChange={setSearchQuery}
                filter={workbenchFilter}
                onFilterChange={setWorkbenchFilter}
                onEditTask={(task) => setComposeRequest({ mode: 'edit', task })}
                onRequestCancelTask={setCancelTarget}
                onRequestDeleteTask={(task) => {
                  setDeleteTaskError(null)
                  setDeleteTarget(task)
                }}
                onCopyTask={(task) => setComposeRequest({ mode: 'copy', task })}
                onRequeryImap={(task) => void handleRequeryImap(task)}
                requeryingTaskIds={requeryingTaskIds}
                onGoEnableImap={handleGoEnableImap}
                onOpenAttachment={(task, att) => void handleOpenAttachment(task, att)}
                onPreviewImageAttachments={handlePreviewImageAttachments}
                onOpenCompose={() => setComposeRequest({ mode: 'create' })}
              />
            )}

            {activeView === 'drafts' && (
              <DraftsWorkbench
                drafts={visibleDrafts}
                selectedDraft={selectedDraft}
                searchQuery={draftSearchQuery}
                senders={senders}
                onSearchChange={setDraftSearchQuery}
                onSelectDraft={setSelectedDraftId}
                onEditDraft={(draft) => setComposeRequest({ mode: 'draft', draft })}
                onDeleteDraft={handleDeleteDraft}
                onOpenAttachment={handleOpenDraftAttachment}
                onPreviewImageAttachments={handlePreviewImageAttachments}
                onOpenCompose={() => setComposeRequest({ mode: 'create' })}
              />
            )}

            {activeView === 'senders' && (
              <SendersPanel
                senders={senders}
                senderSheetIntent={senderSheetIntent}
                onConsumeSenderSheetIntent={() => setSenderSheetIntent(null)}
                onSaveSender={handleSaveSender}
                onSetDefaultSender={handleSetDefaultSender}
                onDeleteSender={handleDeleteSender}
                onTestSenderSmtp={handleTestSenderSmtp}
              />
            )}
            {activeView === 'recipients' && (
              <RecipientsPanel
                recipients={recipients}
                onSaveRecipient={handleSaveRecipient}
                onDeleteRecipient={handleDeleteRecipient}
                onTestImap={handleTestImap}
              />
            )}
            </div>
          </main>
        </div>

        <RecipientEditorSheet
          open={Boolean(imapTask)}
          onOpenChange={(open) => { if (!open) setImapTask(null) }}
          recipients={recipients}
          recipient={imapRecipient}
          prefillEmail={imapTask?.recipientEmail}
          prefillLabel={imapTask?.recipientLabel ?? undefined}
          forceEnableImap
          onSaveRecipient={(input) => handleSaveRecipient(input, imapTask?.id)}
          onTestImap={handleTestImap}
        />

        {/* Centered Focus Composer Dialog */}
        <ComposeDialog
          open={Boolean(composeRequest)}
          request={composeRequest}
          senders={senders}
          recipients={recipients}
          tasks={tasks}
          settings={settings}
          imagePreviewOpen={Boolean(imagePreviewState)}
          onClose={() => setComposeRequest(null)}
          onGoAddSender={() => {
            setComposeRequest(null)
            setActiveView('senders')
            setSenderSheetIntent({ openCreate: true })
          }}
          onQuickSaveRecipient={handleQuickSaveRecipient}
          onSaveDraft={handleSaveDraft}
          onSubmitMail={handleSubmitMail}
          onPreviewImageAttachments={handlePreviewImageAttachments}
          onOpenAttachmentSource={handleOpenAttachmentSource}
        />

        {/* Cancel Scheduled Task Confirmation */}
        <AlertDialog
          open={Boolean(cancelTarget)}
          onOpenChange={(open) => {
            if (!open && !cancellingTask) setCancelTarget(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>确认取消这条定时预约？</AlertDialogTitle>
              <AlertDialogDescription>
                取消「{maskSubject(cancelTarget?.subject, privacyMode)}」后将不会在预约时刻发送，该记录会保留在「异常与取消」中作为已取消历史。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={cancellingTask}>保留预约</AlertDialogCancel>
              <AlertDialogAction
                disabled={cancellingTask}
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirmCancelTask()
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {cancellingTask ? '取消中…' : '确认取消预约'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Delete Historical Mail Task Confirmation */}
        <AlertDialog
          open={Boolean(deleteTarget)}
          onOpenChange={(open) => {
            if (!open && !deletingTask) {
              setDeleteTarget(null)
              setDeleteTaskError(null)
            }
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>删除这条邮件记录？</AlertDialogTitle>
              <AlertDialogDescription asChild>
                <div className="space-y-2.5 text-xs text-muted-foreground">
                  <p className="break-words">
                    将永久删除「
                    <span className="font-medium text-foreground">
                      {maskSubject(deleteTarget?.subject, privacyMode)}
                    </span>
                    」的投递记录与时序日志，删除后无法恢复。
                  </p>
                  {deleteTaskError && (
                    <Alert variant="destructive">
                      <XCircle />
                      <AlertDescription className="break-words">
                        {maskTextEmails(deleteTaskError, privacyMode)}
                      </AlertDescription>
                    </Alert>
                  )}
                </div>
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={deletingTask}>取消</AlertDialogCancel>
              <AlertDialogAction
                disabled={deletingTask}
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirmDeleteTask()
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {deletingTask && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                {deletingTask ? '删除中…' : '确认删除'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* Force Exit Confirmation (from Tauri dmail:exit-confirm-required event) */}
        <AlertDialog
          open={Boolean(exitConfirmPayload)}
          onOpenChange={(open) => {
            if (!open && !forcingExit) setExitConfirmPayload(null)
          }}
        >
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>仍有未完成的发信任务，确认退出 DMail？</AlertDialogTitle>
              <AlertDialogDescription>
                当前队列中还有{' '}
                <span className="tabular-mono font-medium text-foreground">
                  {exitConfirmPayload?.scheduledCount ?? 0}
                </span>{' '}
                条待发送预约
                {(exitConfirmPayload?.sendingCount ?? 0) > 0 ? (
                  <>
                    {' '}
                    与{' '}
                    <span className="tabular-mono font-medium text-foreground">
                      {exitConfirmPayload?.sendingCount}
                    </span>{' '}
                    条正在投递中的任务
                  </>
                ) : null}
                。强制退出将中断定时守护进程，可能错过后续预约窗口。
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel disabled={forcingExit}>留在后台继续运行</AlertDialogCancel>
              <AlertDialogAction
                disabled={forcingExit}
                onClick={(e) => {
                  e.preventDefault()
                  void handleConfirmForceExit()
                }}
                className="bg-destructive text-destructive-foreground hover:bg-destructive/90"
              >
                {forcingExit ? '正在退出…' : '仍然强制退出'}
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>

        {/* In-App Image Attachment Lightbox */}
        <ImagePreviewDialog
          open={Boolean(imagePreviewState)}
          items={imagePreviewState?.items ?? []}
          initialIndex={imagePreviewState?.initialIndex ?? 0}
          onOpenChange={(open) => {
            if (!open) setImagePreviewState(null)
          }}
          onOpenWithDefaultApp={(item) => {
            void handleOpenPreviewItemWithDefaultApp(item)
          }}
        />

        {/* In-App Auto-Updater Dialog */}
        <SettingsDialog
          open={settingsOpen}
          onOpenChange={setSettingsOpen}
          activeTab={settingsTab}
          onTabChange={setSettingsTab}
          settings={settings}
          onUpdateSettings={handleUpdateSettings}
          appVersion={appVersion}
          checkingUpdate={checkingUpdate}
          updateBusy={updateBusy}
          updateStatusText={updateStatusText}
          hasAvailableUpdate={Boolean(pendingUpdate)}
          availableUpdateSummary={availableUpdateSummary}
          onCheckUpdate={() => void handleCheckUpdate()}
          activeTaskCount={dialogActiveTaskCount}
          scheduledCount={dialogScheduledCount}
          sendingCount={dialogSendingCount}
          updatePhase={updatePhase}
          updateProgress={updateProgress}
          updateErrorMessage={updateError}
          onInstallUpdate={() => void handleInstallUpdate()}
          onStorageCleaned={() => loadBootstrap({ silent: true })}
        />
        <UpdateDialog
          open={updateDialogOpen}
          onOpenChange={setUpdateDialogOpen}
          currentVersion={appVersion}
          update={pendingUpdate}
          activeTaskCount={dialogActiveTaskCount}
          scheduledCount={dialogScheduledCount}
          sendingCount={dialogSendingCount}
          phase={updatePhase}
          progress={updateProgress}
          errorMessage={updateError}
          onInstall={() => void handleInstallUpdate()}
        />

        <Toaster theme={resolvedTheme} />
      </div>
    </TooltipProvider>
  )
}

export function App() {
  return (
    <PrivacyProvider>
      <AppContent />
    </PrivacyProvider>
  )
}

export default App
