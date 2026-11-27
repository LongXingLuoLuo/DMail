import * as React from 'react'
import {
  Activity,
  ArrowRight,
  Clock,
  RefreshCw,
  RotateCcw,
  Server,
  ShieldCheck,
  ShieldOff,
  Zap,
} from 'lucide-react'
import { toast } from 'sonner'
import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Switch } from '@/components/ui/switch'
import { RecipientCombobox } from '@/components/RecipientCombobox'
import {
  createIdleProbeSteps,
  createRunningProbeSteps,
  mapProbeStepsToDisplay,
  ProbeStepsView,
  type ProbeDisplayStep,
} from '@/components/SmtpProbeRunner'
import {
  formatClockHMS,
  formatDirectOverride,
  formatSignedMs,
  isValidEmail,
  normalizeEmail,
} from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type {
  EngineStatus,
  NtpStatus,
  RecipientRecord,
  SmtpProbeInput,
  SmtpProbeRecord,
} from '@/types/dmail'

interface DiagnosticsPanelProps {
  engineStatus: EngineStatus
  engineChecking: boolean
  onRecheckEngine: () => Promise<void>
  ntpStatus: NtpStatus
  ntpChecking: boolean
  onRefreshNtp: () => Promise<void>
  wakeLockEnabled: boolean
  onToggleWakeLock: (checked: boolean) => Promise<void>
  recipients: RecipientRecord[]
  probeHistory: SmtpProbeRecord[]
  onRunProbe: (input: SmtpProbeInput) => Promise<SmtpProbeRecord | null>
  onGoSenderSettings?: () => void
}

export function DiagnosticsPanel({
  engineStatus,
  engineChecking,
  onRecheckEngine,
  ntpStatus,
  ntpChecking,
  onRefreshNtp,
  wakeLockEnabled,
  onToggleWakeLock,
  recipients,
  probeHistory,
  onRunProbe,
  onGoSenderSettings,
}: DiagnosticsPanelProps) {
  const [targetEmail, setTargetEmail] = React.useState(recipients[0]?.email ?? '')
  const [running, setRunning] = React.useState(false)
  const [steps, setSteps] = React.useState<ProbeDisplayStep[]>(() =>
    createIdleProbeSteps()
  )
  const [lastSummary, setLastSummary] = React.useState<{
    ok: boolean
    text: string
    totalMs: number
  } | null>(null)

  React.useEffect(() => {
    if (!targetEmail && recipients.length > 0) {
      setTargetEmail(recipients[0].email)
    }
  }, [recipients, targetEmail])

  const matchedRecipient = React.useMemo(
    () =>
      recipients.find(
        (r) => normalizeEmail(r.email) === normalizeEmail(targetEmail)
      ),
    [recipients, targetEmail]
  )

  const matchedOverride = formatDirectOverride(
    matchedRecipient?.directHost,
    matchedRecipient?.directPort
  )

  const executeProbe = async (
    emailToTest: string,
    override?: { directHost?: string; directPort?: number; allowInvalidTls?: boolean }
  ) => {
    const cleaned = emailToTest.trim()
    if (!isValidEmail(cleaned)) {
      toast.error('请输入有效的目标收件邮箱')
      return
    }
    const saved = recipients.find(
      (r) => normalizeEmail(r.email) === normalizeEmail(cleaned)
    )
    const directHost = override?.directHost ?? saved?.directHost
    const directPort = override?.directPort ?? saved?.directPort
    const allowInvalidTls = override?.allowInvalidTls ?? saved?.allowInvalidTls

    setTargetEmail(cleaned)
    setRunning(true)
    setLastSummary(null)
    setSteps(createRunningProbeSteps(cleaned, directHost, directPort))

    try {
      const record = await onRunProbe({
        targetEmail: cleaned,
        directHost: directHost || undefined,
        directPort: directPort || undefined,
        allowInvalidTls,
      })
      if (record) {
        setSteps(mapProbeStepsToDisplay(record.steps))
        setLastSummary({
          ok: record.ok,
          text: record.summary,
          totalMs: record.totalMs,
        })
      } else {
        setSteps(createIdleProbeSteps())
      }
    } finally {
      setRunning(false)
    }
  }

  const ntpBadgeVariant =
    ntpStatus.status === 'ok'
      ? 'success'
      : ntpStatus.status === 'warning'
        ? 'warning'
        : 'destructive'
  const ntpBadgeLabel =
    ntpStatus.status === 'ok'
      ? '偏移正常'
      : ntpStatus.status === 'warning'
        ? '建议校时'
        : '校对失败'

  return (
    <div className="flex h-full flex-col bg-surface">
      <header className="flex h-12 shrink-0 items-center justify-between border-b border-border px-6">
        <div className="flex min-w-0 items-baseline gap-2.5">
          <h1 className="shrink-0 text-[14px] font-semibold tracking-tight text-foreground">
            连接诊断
          </h1>
          <span className="truncate text-xs text-muted-foreground">
            本机运行环境体检与本机直投（Direct MX）模式连通性测试
          </span>
        </div>
      </header>

      <ScrollArea className="min-h-0 flex-1">
        <div className="mx-auto max-w-5xl space-y-6 px-6 py-6">
          {/* Top 3 Environment Health Cards */}
          <section className="grid grid-cols-1 gap-3.5 lg:grid-cols-3">
            {/* Card 1: Local Mail Dispatch Engine Status */}
            <div className="flex flex-col rounded-md border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <Server className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>本地发信调度引擎</span>
                </div>
                <Badge variant={engineStatus.ready ? 'success' : 'destructive'}>
                  <span
                    className={cn(
                      'h-1.5 w-1.5 rounded-full',
                      engineStatus.ready ? 'bg-emerald-500' : 'bg-red-500'
                    )}
                  />
                  {engineStatus.ready ? '本地引擎就绪' : '本地引擎异常'}
                </Badge>
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-2">
                <span className="text-lg font-semibold text-foreground">
                  {engineStatus.ready ? '本地发信引擎就绪' : '本地发信引擎异常'}
                </span>
                <span className="tabular-mono text-[11px] text-muted-foreground">
                  支持认证 SMTP 与本机直投 · 待发 {engineStatus.scheduledCount}
                  {engineStatus.sendingCount > 0
                    ? ` · 发送中 ${engineStatus.sendingCount}`
                    : ''}
                </span>
              </div>

              <p
                className={cn(
                  'mt-1.5 break-words text-[11px] leading-relaxed',
                  engineStatus.ready
                    ? 'text-muted-foreground'
                    : 'text-red-600 dark:text-red-400'
                )}
              >
                {engineStatus.ready
                  ? '支持认证 SMTP 提交与本机直投（Direct MX）。就绪仅代表本地调度引擎正常，各认证 SMTP 账号连通性请在「设置 → 发件人」单独测试。'
                  : engineStatus.errorReason || '本地发信调度引擎当前不可用，请点击重新检查或排查网络与运行环境。'}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 pt-3.5">
                <span className="tabular-mono text-[10px] text-muted-foreground">
                  检查于 {formatClockHMS(engineStatus.lastCheckedAt)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={engineChecking}
                  onClick={() => void onRecheckEngine()}
                >
                  <RefreshCw className={cn('h-3 w-3', engineChecking && 'animate-spin')} />
                  {engineChecking ? '检查中…' : '重新检查'}
                </Button>
              </div>
            </div>

            {/* Card 2: NTP Clock Offset */}
            <div className="flex flex-col rounded-md border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  <Clock className="h-3.5 w-3.5 text-muted-foreground" />
                  <span>系统时钟 NTP 对照</span>
                </div>
                <Badge variant={ntpBadgeVariant}>{ntpBadgeLabel}</Badge>
              </div>

              <div className="mt-3 flex items-baseline gap-2">
                <span className="tabular-mono text-lg font-semibold text-foreground">
                  {typeof ntpStatus.offsetMs === 'number'
                    ? formatSignedMs(ntpStatus.offsetMs)
                    : '不可用'}
                </span>
                <span className="text-[11px] text-muted-foreground">只读对照</span>
              </div>

              <p
                className={cn(
                  'mt-1.5 break-words text-[11px] leading-relaxed',
                  ntpStatus.status === 'error'
                    ? 'text-red-600 dark:text-red-400'
                    : 'text-muted-foreground'
                )}
              >
                {ntpStatus.status === 'error' ? (
                  ntpStatus.errorReason || 'NTP 只读校对失败，请检查网络连接或 UDP 123 端口。'
                ) : (
                  <>
                    参考源{' '}
                    <span className="tabular-mono">
                      {ntpStatus.server || '默认 NTP 源'}
                    </span>
                    。仅用于 100 ms 定时精度自检，不会修改 Windows 系统时间。
                  </>
                )}
              </p>

              <div className="mt-auto flex items-center justify-between gap-2 pt-3.5">
                <span className="tabular-mono text-[10px] text-muted-foreground">
                  校对于 {formatClockHMS(ntpStatus.checkedAt)}
                </span>
                <Button
                  type="button"
                  variant="outline"
                  size="xs"
                  disabled={ntpChecking}
                  onClick={() => void onRefreshNtp()}
                >
                  <RefreshCw className={cn('h-3 w-3', ntpChecking && 'animate-spin')} />
                  {ntpChecking ? '校对中…' : '刷新校对'}
                </Button>
              </div>
            </div>

            {/* Card 3: Wake Lock */}
            <div className="flex flex-col rounded-md border border-border bg-surface p-4">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                  {wakeLockEnabled ? (
                    <ShieldCheck
                      className={cn(
                        'h-3.5 w-3.5',
                        engineStatus.wakeLockActive
                          ? 'text-cobalt'
                          : 'text-muted-foreground'
                      )}
                    />
                  ) : (
                    <ShieldOff className="h-3.5 w-3.5 text-muted-foreground" />
                  )}
                  <span>防休眠保护 (Wake Lock)</span>
                </div>
                <Switch
                  checked={wakeLockEnabled}
                  onCheckedChange={(checked) => void onToggleWakeLock(checked)}
                  aria-label="防休眠保护开关"
                />
              </div>

              <div className="mt-3 flex flex-wrap items-baseline gap-2">
                <span className="text-lg font-semibold text-foreground">
                  {engineStatus.wakeLockActive
                    ? '防休眠已激活'
                    : wakeLockEnabled
                      ? '保护已开启'
                      : '未开启'}
                </span>
                <span className="tabular-mono text-[11px] text-muted-foreground">
                  待发 {engineStatus.scheduledCount} 条
                </span>
              </div>

              <p className="mt-1.5 text-[11px] leading-relaxed text-muted-foreground">
                开启后，只要待发队列非空，DMail 将向系统声明保持清醒以防止休眠导致错过触发窗口。与「发件人与设置」实时同步。
              </p>

              <div className="mt-auto pt-3.5 text-[10px] text-muted-foreground">
                {engineStatus.wakeLockActive
                  ? '● 当前持有防休眠锁（存在待发或发送中任务）'
                  : wakeLockEnabled
                    ? '○ 待命中（队列新增任务时自动激活）'
                    : '○ 系统休眠可能导致预约标记为「已错过」'}
              </div>
            </div>
          </section>

          {/* Direct SMTP Handshake Probe Workbench */}
          <section className="rounded-md border border-border bg-surface">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-border px-5 py-3.5">
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h2 className="flex items-center gap-2 text-[13px] font-semibold text-foreground">
                    <Activity className="h-4 w-4 text-cobalt" />
                    目标直投探针
                  </h2>
                  <Badge variant="secondary" className="text-[10px]">
                    仅用于本机直投（Direct MX）模式
                  </Badge>
                </div>
                <p className="mt-0.5 text-[11px] text-muted-foreground">
                  用于检测「本机直投（Direct MX）」模式下的 MX 解析、TCP 建连与 SMTP 协议握手，全程不发送实际邮件。若发件人使用「认证 SMTP」模式，请前往「设置 → 发件人」测试认证连接。
                </p>
              </div>
              <div className="flex items-center gap-2">
                {lastSummary && (
                  <Badge variant={lastSummary.ok ? 'success' : 'destructive'}>
                    {lastSummary.ok ? '握手通过' : '握手失败'} ·{' '}
                    <span className="tabular-mono">{lastSummary.totalMs} ms</span>
                  </Badge>
                )}
                {onGoSenderSettings && (
                  <Button
                    type="button"
                    variant="outline"
                    size="xs"
                    onClick={onGoSenderSettings}
                  >
                    测试认证 SMTP
                    <ArrowRight className="h-3 w-3" />
                  </Button>
                )}
              </div>
            </div>

            <div className="space-y-4 p-5">
              {!engineStatus.ready && (
                <Alert variant="warning">
                  <AlertDescription>
                    当前本地发信调度引擎处于异常状态（{engineStatus.errorReason || '未就绪'}），请先排查引擎状态。
                  </AlertDescription>
                </Alert>
              )}

              <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
                <RecipientCombobox
                  value={targetEmail}
                  onChange={setTargetEmail}
                  recipients={recipients}
                  placeholder="选择已保存收件人（含仅发信）或手动输入任意邮箱…"
                  disabled={running}
                />
                <Button
                  type="button"
                  variant="default"
                  disabled={running || !targetEmail.trim()}
                  onClick={() => void executeProbe(targetEmail)}
                  className="shrink-0"
                >
                  <Zap className="h-3.5 w-3.5" />
                  {running ? '正在测通…' : '开始直投测通'}
                </Button>
              </div>

              {matchedOverride && (
                <div className="flex flex-wrap items-center gap-2 text-[11px] text-muted-foreground">
                  <span>已命中该收件人的直投覆盖配置：</span>
                  <Badge variant="outline" className="tabular-mono text-[10px]">
                    直投 {matchedOverride}
                  </Badge>
                  {matchedRecipient?.allowInvalidTls && (
                    <Badge variant="warning" className="text-[10px]">
                      忽略自签名 TLS
                    </Badge>
                  )}
                </div>
              )}

              <ProbeStepsView steps={steps} />
            </div>
          </section>

          {/* Recent 20 Probe Records */}
          <section className="rounded-md border border-border bg-surface">
            <div className="flex items-center justify-between border-b border-border px-5 py-3">
              <h3 className="text-xs font-semibold text-foreground">
                最近测通记录（保留最新 20 条）
              </h3>
              <span className="tabular-mono text-[11px] text-muted-foreground">
                {probeHistory.length} / 20
              </span>
            </div>

            {probeHistory.length === 0 ? (
              <div className="px-5 py-8 text-center text-xs text-muted-foreground">
                暂无测通记录，请在上方选择收件人或输入邮箱执行测试
              </div>
            ) : (
              <div className="divide-y divide-border">
                {probeHistory.map((item) => {
                  const overrideText = formatDirectOverride(
                    item.directHost,
                    item.directPort
                  )
                  return (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center justify-between gap-3 px-5 py-3 text-xs"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <span
                          className={cn(
                            'h-2 w-2 shrink-0 rounded-full',
                            item.ok ? 'bg-emerald-500' : 'bg-red-500'
                          )}
                        />
                        <div className="min-w-0">
                          <div className="flex flex-wrap items-center gap-2">
                            <span className="select-text tabular-mono font-medium text-foreground">
                              {item.targetEmail}
                            </span>
                            {overrideText && (
                              <Badge
                                variant="outline"
                                className="tabular-mono text-[10px]"
                              >
                                直投 {overrideText}
                              </Badge>
                            )}
                            <Badge
                              variant={item.ok ? 'success' : 'destructive'}
                              className="text-[10px]"
                            >
                              {item.ok
                                ? '通过'
                                : item.failedStage === 'mx'
                                  ? 'MX 失败'
                                  : item.failedStage === 'tcp'
                                    ? 'TCP 失败'
                                    : item.failedStage
                                      ? `${item.failedStage.toUpperCase()} 失败`
                                      : '握手失败'}
                            </Badge>
                          </div>
                          <p className="mt-0.5 break-words text-[11px] text-muted-foreground">
                            {item.summary}
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-3 shrink-0">
                        <span className="tabular-mono text-[11px] text-muted-foreground">
                          {item.totalMs} ms · {formatClockHMS(item.checkedAt)}
                        </span>
                        <Button
                          type="button"
                          variant="outline"
                          size="xs"
                          disabled={running}
                          onClick={() =>
                            void executeProbe(item.targetEmail, {
                              directHost: item.directHost,
                              directPort: item.directPort,
                            })
                          }
                        >
                          <RotateCcw className="h-3 w-3" />
                          复测
                        </Button>
                      </div>
                    </div>
                  )
                })}
              </div>
            )}
          </section>
        </div>
      </ScrollArea>
    </div>
  )
}
