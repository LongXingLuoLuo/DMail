import { CheckCircle2, Circle, Loader2, MinusCircle, XCircle } from 'lucide-react'
import { PROBE_STAGE_TITLE } from '@/lib/dmail-utils'
import { cn } from '@/lib/utils'
import type { SmtpProbeStep } from '@/types/dmail'

export interface ProbeDisplayStep {
  stage: SmtpProbeStep['stage']
  title: string
  status: 'idle' | 'running' | 'ok' | 'failed' | 'skipped'
  detail: string
  durationMs?: number
}

export function createIdleProbeSteps(): ProbeDisplayStep[] {
  return [
    { stage: 'mx', title: PROBE_STAGE_TITLE.mx, status: 'idle', detail: '等待开始测试' },
    { stage: 'tcp', title: PROBE_STAGE_TITLE.tcp, status: 'idle', detail: '等待上一阶段完成' },
    {
      stage: 'smtp',
      title: PROBE_STAGE_TITLE.smtp,
      status: 'idle',
      detail: 'EHLO / MAIL FROM / RCPT TO（不发信）',
    },
  ]
}

export function createRunningProbeSteps(
  targetEmail: string,
  directHost?: string,
  directPort?: number
): ProbeDisplayStep[] {
  const domain = targetEmail.trim().split('@')[1] || targetEmail.trim()
  const port = directPort ?? 25
  return [
    {
      stage: 'mx',
      title: PROBE_STAGE_TITLE.mx,
      status: 'running',
      detail: directHost
        ? `使用直投覆盖目标 ${directHost}:${port}…`
        : `正在解析 ${domain} 的 MX 记录…`,
    },
    {
      stage: 'tcp',
      title: PROBE_STAGE_TITLE.tcp,
      status: 'running',
      detail: `准备建立 TCP :${port} 连接…`,
    },
    {
      stage: 'smtp',
      title: PROBE_STAGE_TITLE.smtp,
      status: 'running',
      detail: '准备执行 SMTP 协议握手（不发送邮件）…',
    },
  ]
}

export function mapProbeStepsToDisplay(steps: SmtpProbeStep[]): ProbeDisplayStep[] {
  return steps.map((step) => ({
    stage: step.stage,
    title: PROBE_STAGE_TITLE[step.stage] ?? step.stage.toUpperCase(),
    status: step.status,
    detail: step.detail,
    durationMs: step.durationMs,
  }))
}

export function ProbeStepsView({
  steps,
  compact = false,
}: {
  steps: ProbeDisplayStep[]
  compact?: boolean
}) {
  return (
    <div className={cn(compact ? 'space-y-1.5' : 'grid grid-cols-1 gap-2.5 md:grid-cols-3')}>
      {steps.map((step) => {
        const Icon =
          step.status === 'running'
            ? Loader2
            : step.status === 'ok'
              ? CheckCircle2
              : step.status === 'failed'
                ? XCircle
                : step.status === 'skipped'
                  ? MinusCircle
                  : Circle

        const iconColor =
          step.status === 'running'
            ? 'text-cobalt animate-spin'
            : step.status === 'ok'
              ? 'text-emerald-600 dark:text-emerald-400'
              : step.status === 'failed'
                ? 'text-red-600 dark:text-red-400'
                : 'text-muted-foreground/50'

        const borderClass =
          step.status === 'failed'
            ? 'border-red-500/35 bg-red-500/[0.04]'
            : step.status === 'ok'
              ? 'border-emerald-500/25 bg-emerald-500/[0.03]'
              : step.status === 'running'
                ? 'border-cobalt/40 bg-blue-500/[0.04]'
                : 'border-border bg-surface'

        if (compact) {
          return (
            <div
              key={step.stage}
              className={cn(
                'flex items-center gap-2 rounded border px-2.5 py-1.5 text-[11px]',
                borderClass
              )}
            >
              <Icon className={cn('h-3.5 w-3.5 shrink-0', iconColor)} />
              <span className="shrink-0 font-medium text-foreground">{step.title}</span>
              <span className="min-w-0 flex-1 truncate text-muted-foreground" title={step.detail}>
                {step.detail}
              </span>
              {typeof step.durationMs === 'number' && (
                <span className="shrink-0 tabular-mono text-[10px] text-muted-foreground">
                  {step.durationMs} ms
                </span>
              )}
            </div>
          )
        }

        return (
          <div key={step.stage} className={cn('rounded-md border p-3.5', borderClass)}>
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-medium text-foreground">
                <Icon className={cn('h-4 w-4 shrink-0', iconColor)} />
                <span>{step.title}</span>
              </div>
              {typeof step.durationMs === 'number' && (
                <span className="tabular-mono text-[11px] text-muted-foreground">
                  {step.durationMs} ms
                </span>
              )}
            </div>
            <p className="mt-2 select-text break-words text-[11px] leading-relaxed text-muted-foreground">
              {step.detail}
            </p>
          </div>
        )
      })}
    </div>
  )
}
