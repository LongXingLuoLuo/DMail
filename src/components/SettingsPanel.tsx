import { SettingsShortcutsTab } from '@/components/SettingsShortcutsTab'
import { SettingsUpdatesTab } from '@/components/SettingsUpdatesTab'
import { WindowControls } from '@/components/WindowControls'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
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
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { formatDateTimeSec } from '@/lib/dmail-utils'
import { usePrivacy } from '@/lib/privacy'
import { cn } from '@/lib/utils'
import type {
  AppSettings,
  AvailableUpdateSummary,
  EngineStatus,
  SettingsTab,
  ThemeMode
} from '@/types/dmail'
import {
  Monitor,
  Moon,
  RefreshCw,
  Sun
} from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

interface SettingsPanelProps {
  activeTab: SettingsTab
  onTabChange: (tab: SettingsTab) => void
  settings: AppSettings
  engineStatus: EngineStatus
  engineChecking: boolean
  onRecheckEngine: () => Promise<void>
  onUpdateSettings: (patch: Partial<AppSettings>) => Promise<void>
  appVersion: string
  checkingUpdate: boolean
  updateBusy: boolean
  updateStatusText: string | null
  hasAvailableUpdate: boolean
  availableUpdateSummary?: AvailableUpdateSummary | null
  onCheckUpdate: () => void
  onOpenUpdateDialog: () => void
}

export function SettingsPanel({
  activeTab,
  onTabChange,
  settings,
  engineStatus,
  engineChecking,
  onRecheckEngine,
  onUpdateSettings,
  appVersion,
  checkingUpdate,
  updateBusy,
  updateStatusText,
  hasAvailableUpdate,
  availableUpdateSummary = null,
  onCheckUpdate,
  onOpenUpdateDialog,
}: SettingsPanelProps) {
  const { privacyMode, setPrivacyMode } = usePrivacy()
  // Missed grace threshold input state (1-300 seconds)
  const [graceSecondsInput, setGraceSecondsInput] = React.useState(
    String(settings.missedGraceSeconds)
  )

  const closeBehaviorValue: 'always' | 'when_active' | 'exit' =
    settings.alwaysMinimizeToTray
      ? 'always'
      : settings.closeToTray
        ? 'when_active'
        : 'exit'

  React.useEffect(() => {
    setGraceSecondsInput(String(settings.missedGraceSeconds))
  }, [settings.missedGraceSeconds])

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

  return (
    <div className="flex h-full flex-col bg-surface">
      {/* Header — drag-enabled, borderless, 22px SemiBold + WindowControls */}
      <header
        data-tauri-drag-region
        className="flex h-14 shrink-0 items-center justify-between gap-4 px-6 pt-1"
      >
        <h1
          data-tauri-drag-region
          className="truncate text-[22px] font-semibold tracking-tight text-foreground"
        >
          设置
        </h1>
        <WindowControls className="-mr-2 shrink-0" />
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-4xl px-6 pb-10 pt-3">
          <Tabs
            value={activeTab}
            onValueChange={(v) => onTabChange(v as SettingsTab)}
          >
            <TabsList className="h-auto max-w-full flex-wrap justify-start gap-0.5">
              <TabsTrigger value="appearance">运行与外观</TabsTrigger>
              <TabsTrigger value="updates">
                软件更新
                {hasAvailableUpdate && (
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full bg-cobalt"
                    aria-label="发现可用更新"
                  />
                )}
              </TabsTrigger>
              <TabsTrigger value="shortcuts">快捷键</TabsTrigger>
            </TabsList>

            {/* Tab 3: Runtime & Appearance */}
            <TabsContent value="appearance" className="mt-6 space-y-5">
              {/* Theme Switcher & Screenshot Privacy Mode */}
              <Card className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <h2 className="text-sm font-semibold text-foreground">外观主题</h2>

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

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>脱敏模式</span>
                      {privacyMode && <Badge variant="success">已开启</Badge>}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      隐藏邮箱前缀、显示名称、登录账号、附件名及邮件主题和正文，仅影响界面显示，不影响实际发信（Ctrl + Shift + H）
                    </p>
                  </div>
                  <Switch
                    checked={privacyMode}
                    onCheckedChange={(checked) => setPrivacyMode(checked)}
                  />
                </div>
              </Card>

              {/* Windows Runtime Protection */}
              <Card className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                <div className="px-5 py-3.5">
                  <h2 className="mb-2 text-sm font-semibold text-foreground">Windows 运行保护</h2>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
                      <span className="font-medium text-foreground">本地发信引擎</span>
                      <Badge variant={engineStatus.ready ? 'success' : 'destructive'}>
                        {engineStatus.ready ? '就绪' : '异常'}
                      </Badge>
                      <span className="tabular-nums text-zinc-500 dark:text-zinc-400">
                        待发 {engineStatus.scheduledCount} 条 · 发送中 {engineStatus.sendingCount} 条
                      </span>
                      <span className="tabular-nums text-zinc-400 dark:text-zinc-500">
                        上次检查：{formatDateTimeSec(engineStatus.lastCheckedAt)}
                      </span>
                    </div>
                    <Button
                      variant="ghost"
                      size="sm"
                      disabled={engineChecking}
                      onClick={() => void onRecheckEngine()}
                    >
                      <RefreshCw className={cn('h-3.5 w-3.5', engineChecking && 'animate-spin')} />
                      {engineChecking ? '检查中…' : '重新检查'}
                    </Button>
                  </div>
                  {!engineStatus.ready && engineStatus.errorReason && (
                    <p className="mt-1 break-words text-xs text-danger-foreground">
                      {engineStatus.errorReason}
                    </p>
                  )}
                </div>
                {/* Auto-Start on Windows Login */}
                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>开机自动启动</span>
                      {settings.autoStartEnabled && (
                        <Badge variant="success">已开启</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      Windows 登录时自动静默启动并驻留系统托盘，避免重启电脑后错过跨天预约
                    </p>
                  </div>
                  <Switch
                    aria-label="开机自动启动"
                    checked={settings.autoStartEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ autoStartEnabled: checked })
                    }
                  />
                </div>

                {/* Close Main Window Behavior */}
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <Label
                      htmlFor="settings-close-behavior"
                      className="text-[13px] font-medium text-foreground"
                    >
                      关闭主窗口时
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      选择点击窗口关闭按钮后的托盘驻留策略；托盘菜单可随时「彻底退出」
                    </p>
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

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      防休眠保护
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      队列存在待发任务时阻止系统休眠
                    </p>
                  </div>
                  <Switch
                    checked={settings.wakeLockEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ wakeLockEnabled: checked })
                    }
                  />
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-foreground">
                      Windows 桌面通知
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      发送完成、投递失败或错过触发窗口时推送桌面提醒
                    </p>
                  </div>
                  <Switch
                    checked={settings.desktopNotifications}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ desktopNotifications: checked })
                    }
                  />
                </div>

                {/* Missed Grace Threshold (seconds) */}
                <div className="flex flex-wrap items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <Label
                      htmlFor="missed-grace-seconds"
                      className="text-[13px] font-medium text-foreground"
                    >
                      触发迟到宽限阈值
                    </Label>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      超过预约时刻该秒数仍未触发时判定为已错过且不自动补发，范围 1–300 秒
                    </p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Input
                      id="missed-grace-seconds"
                      type="text"
                      inputMode="numeric"
                      value={graceSecondsInput}
                      onChange={(e) => setGraceSecondsInput(e.target.value.replace(/\D/g, ''))}
                      onBlur={() => void commitGraceSeconds()}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault()
                          void commitGraceSeconds()
                        }
                      }}
                      className="h-8 w-24 tabular-nums text-right text-xs"
                    />
                    <span className="text-xs text-muted-foreground">秒</span>
                  </div>
                </div>

                {/* SMTP Preconnect Warmup */}
                <div className="px-5 py-4">
                  <div className="flex items-center justify-between gap-4">
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                        <span>SMTP 提前建连预热</span>
                        {settings.smtpPreconnectEnabled && (
                          <Badge variant="success">已开启</Badge>
                        )}
                      </div>
                      <p className="mt-0.5 text-xs text-muted-foreground">
                        定时触发前提前完成 TCP / TLS 握手与 SMTP 认证，到点立即提交发信；连接异常时自动无缝回退重新建连
                      </p>
                    </div>
                    <Switch
                      aria-label="SMTP 提前建连预热"
                      checked={settings.smtpPreconnectEnabled}
                      onCheckedChange={(checked) =>
                        void onUpdateSettings({ smtpPreconnectEnabled: checked })
                      }
                    />
                  </div>

                  {settings.smtpPreconnectEnabled && (
                    <div className="mt-3 flex flex-wrap items-center justify-between gap-3 rounded-[8px] bg-zinc-50/90 px-3.5 py-2.5 dark:bg-white/[0.03]">
                      <div className="min-w-0 flex-1">
                        <Label
                          htmlFor="settings-smtp-preconnect-lead"
                          className="text-xs font-medium text-foreground"
                        >
                          提前建连时间
                        </Label>
                        <p className="mt-0.5 text-[11px] text-muted-foreground">
                          到达预约时刻前发起预热建连，兼容 1–10 秒提前量
                        </p>
                      </div>
                      <Select
                        value={String(settings.smtpPreconnectLeadSeconds)}
                        onValueChange={(value) => {
                          const parsed = Number(value)
                          if (
                            !Number.isFinite(parsed) ||
                            parsed === settings.smtpPreconnectLeadSeconds
                          ) {
                            return
                          }
                          void onUpdateSettings({ smtpPreconnectLeadSeconds: parsed })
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
                          {![2, 3, 5].includes(settings.smtpPreconnectLeadSeconds) && (
                            <SelectItem value={String(settings.smtpPreconnectLeadSeconds)}>
                              提前 {settings.smtpPreconnectLeadSeconds} 秒（自定义）
                            </SelectItem>
                          )}
                        </SelectContent>
                      </Select>
                    </div>
                  )}
                </div>
              </Card>

              {/* Attachments & Image Compression */}
              <Card className="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
                <div className="px-5 py-3.5">
                  <h2 className="text-sm font-semibold text-foreground">
                    附件与图片压缩
                  </h2>
                </div>

                <div className="flex items-center justify-between gap-4 px-5 py-4">
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 text-[13px] font-medium text-foreground">
                      <span>发送时自动调整图片大小并压缩</span>
                      {settings.imageCompressEnabled && (
                        <Badge variant="success">已开启</Badge>
                      )}
                    </div>
                    <p className="mt-0.5 text-xs text-muted-foreground">
                      放入图片附件后立即自动处理 JPG/PNG/WebP/BMP，保留透明 PNG 与 GIF/APNG/动画 WebP 原件并自动纠正手机竖拍方向，不影响 100ms 定时触发精度
                    </p>
                  </div>
                  <Switch
                    aria-label="发送时自动调整图片大小并压缩"
                    checked={settings.imageCompressEnabled}
                    onCheckedChange={(checked) =>
                      void onUpdateSettings({ imageCompressEnabled: checked })
                    }
                  />
                </div>

                {settings.imageCompressEnabled && (
                  <div className="grid gap-4 px-5 py-4 sm:grid-cols-2">
                    <div className="space-y-1.5">
                      <Label
                        htmlFor="settings-image-max-dimension"
                        className="text-xs font-medium text-foreground"
                      >
                        最大边长
                      </Label>
                      <Select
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
                          className="h-8 text-xs"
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
                              <SelectItem value={String(settings.imageMaxDimension)}>
                                {settings.imageMaxDimension} px（自定义）
                              </SelectItem>
                            )}
                        </SelectContent>
                      </Select>
                    </div>

                    <div className="space-y-1.5">
                      <Label
                        htmlFor="settings-image-quality"
                        className="text-xs font-medium text-foreground"
                      >
                        压缩画质
                      </Label>
                      <Select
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
                          className="h-8 text-xs"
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
                )}

                <div className="bg-zinc-50/70 px-5 py-2.5 text-[11px] text-zinc-500 dark:bg-white/[0.02] dark:text-zinc-400">
                  单封最多 10 个附件，压缩后总大小不超过 25 MB，本地快照随历史记录保留并在删除记录时自动清理。
                </div>
              </Card>
            </TabsContent>

            {/* Tab 4: Software Updates & Changelog */}
            <TabsContent value="updates" className="mt-6">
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
                onOpenUpdateDialog={onOpenUpdateDialog}
              />
            </TabsContent>

            {/* Tab 5: Keyboard Shortcuts */}
            <TabsContent value="shortcuts" className="mt-6">
              <SettingsShortcutsTab />
            </TabsContent>
          </Tabs>
        </div>
      </ScrollArea>
    </div>
  )
}
