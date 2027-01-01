import { Alert, AlertDescription } from '@/components/ui/alert'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import { extractErrorMessage, openExternalUrl } from '@/lib/backend'
import {
  MAIL_PROVIDER_GUIDES,
  extractNormalizedEmailDomain,
  getMailProviderGuideById,
  getMailProviderGuideForEmail,
  type MailCredentialProtocol,
  type MailProviderGuideId,
} from '@/lib/mail-provider-guides'
import { cn } from '@/lib/utils'
import { AlertTriangle, ExternalLink, HelpCircle, Info, Lock } from 'lucide-react'
import * as React from 'react'
import { toast } from 'sonner'

export interface MailCredentialGuidePopoverProps {
  protocol: MailCredentialProtocol
  email: string
  open: boolean
  onOpenChange: (open: boolean) => void
  focusSignal?: number
  className?: string
}

export function MailCredentialGuidePopover({
  protocol,
  email,
  open,
  onOpenChange,
  focusSignal = 0,
  className,
}: MailCredentialGuidePopoverProps): React.JSX.Element {
  const { guide: matchedGuide, matched } = React.useMemo(
    () => getMailProviderGuideForEmail(email),
    [email]
  )

  const [manualProviderId, setManualProviderId] =
    React.useState<MailProviderGuideId | null>(null)
  const [openingUrl, setOpeningUrl] = React.useState(false)
  const domain = extractNormalizedEmailDomain(email)

  React.useEffect(() => {
    setManualProviderId(null)
  }, [domain])

  React.useEffect(() => {
    if (focusSignal <= 0) return
    setManualProviderId(null)
  }, [focusSignal])

  const activeGuide = React.useMemo(() => {
    if (manualProviderId) {
      return getMailProviderGuideById(manualProviderId) ?? matchedGuide
    }
    return matchedGuide
  }, [manualProviderId, matchedGuide])

  const isAutoMatched = matched && manualProviderId === null
  const protocolNote = activeGuide.protocolNotes?.[protocol]

  const handleProviderChange = React.useCallback(
    (value: string) => {
      const nextId = value as MailProviderGuideId
      if (matched && nextId === matchedGuide.id) {
        setManualProviderId(null)
      } else {
        setManualProviderId(nextId)
      }
    },
    [matched, matchedGuide.id]
  )

  const handleOpenHelpUrl = React.useCallback(async (url: string) => {
    setOpeningUrl(true)
    try {
      await openExternalUrl(url)
    } catch (err) {
      toast.error('无法打开官方帮助页面', {
        description: extractErrorMessage(err, '请检查系统默认浏览器设置后重试'),
      })
    } finally {
      setOpeningUrl(false)
    }
  }, [])

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <PopoverTrigger asChild>
        <button
          type="button"
          className={cn(
            'inline-flex shrink-0 items-center gap-1 rounded px-1 py-0.5 text-[11px] font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring/60 focus-visible:ring-offset-1 focus-visible:ring-offset-background',
            open
              ? 'bg-cobalt/10 text-cobalt'
              : 'text-muted-foreground hover:bg-accent hover:text-foreground',
            className
          )}
        >
          <HelpCircle className="h-3 w-3 shrink-0" aria-hidden="true" />
          <span>如何获取</span>
        </button>
      </PopoverTrigger>

      <PopoverContent
        side="top"
        align="end"
        sideOffset={8}
        collisionPadding={16}
        className="w-[360px] max-w-[calc(100vw-2rem)] border-border bg-popover p-3.5 text-xs text-popover-foreground shadow-lg"
      >
        {/* Header: Credential Term + Auto-Match Badge + Provider Switcher */}
        <div className="flex items-start justify-between gap-2 border-b border-border/60 pb-2.5">
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-1.5 pt-0.5">
            <span className="text-xs font-semibold leading-snug text-foreground">
              获取{activeGuide.credentialTerm}
            </span>
            {isAutoMatched && (
              <Badge variant="cobalt" className="h-[18px] px-1.5 text-[10px]">
                已匹配
              </Badge>
            )}
          </div>

          <Select value={activeGuide.id} onValueChange={handleProviderChange}>
            <SelectTrigger
              aria-label="切换邮箱服务商指引"
              className="h-7 w-[132px] shrink-0 bg-surface px-2 text-[11px]"
            >
              <SelectValue placeholder="选择服务商" />
            </SelectTrigger>
            <SelectContent className="z-[80]">
              {MAIL_PROVIDER_GUIDES.map((item) => (
                <SelectItem
                  key={item.id}
                  value={item.id}
                  className="text-[11px]"
                >
                  {item.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        {/* Body: Warning, Prerequisite, Steps, Protocol Note */}
        <div className="mt-2.5 space-y-2.5">
          {activeGuide.warning && (
            <Alert
              variant="warning"
              className="px-2.5 py-2 [&>svg]:left-2.5 [&>svg]:top-2 [&>svg]:size-3.5 [&>svg~*]:pl-5"
            >
              <AlertTriangle aria-hidden="true" />
              <AlertDescription className="text-[11px] leading-relaxed">
                {activeGuide.warning}
              </AlertDescription>
            </Alert>
          )}

          {activeGuide.prerequisite && (
            <div className="flex items-start gap-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Info
                className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cobalt"
                aria-hidden="true"
              />
              <span>
                <span className="font-medium text-foreground">前提条件：</span>
                {activeGuide.prerequisite}
              </span>
            </div>
          )}

          <ol className="space-y-1.5">
            {activeGuide.steps.map((step, index) => (
              <li
                key={`${activeGuide.id}-step-${index}`}
                className="flex items-start gap-2 text-[11px] leading-relaxed text-foreground/90"
              >
                <span
                  aria-hidden="true"
                  className="tabular-nums mt-[1px] inline-flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-muted text-[10px] font-medium text-muted-foreground"
                >
                  {index + 1}
                </span>
                <span className="min-w-0 flex-1">{step}</span>
              </li>
            ))}
          </ol>

          {protocolNote && (
            <div className="flex items-start gap-1.5 rounded bg-muted/60 px-2 py-1.5 text-[11px] leading-relaxed text-muted-foreground">
              <Info
                className="mt-0.5 h-3 w-3 shrink-0 text-muted-foreground"
                aria-hidden="true"
              />
              <span>
                <span className="font-medium text-foreground">
                  {protocol === 'smtp' ? 'SMTP 说明：' : 'IMAP 说明：'}
                </span>
                {protocolNote}
              </span>
            </div>
          )}
        </div>

        {/* Footer: Local Credential Note + External Help Link */}
        <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-border/60 pt-2.5">
          <div className="flex min-w-0 items-center gap-1.5 text-[11px] text-muted-foreground">
            <Lock
              className="h-3 w-3 shrink-0 text-muted-foreground/80"
              aria-hidden="true"
            />
            <span>仅加密保存于本地系统凭据</span>
          </div>

          {activeGuide.helpUrl && (
            <Button
              type="button"
              variant="outline"
              size="sm"
              className="h-7 px-2.5 text-[11px]"
              disabled={openingUrl}
              onClick={() => void handleOpenHelpUrl(activeGuide.helpUrl!)}
            >
              <span>{activeGuide.helpLabel || '查看官方帮助'}</span>
              <ExternalLink className="h-3 w-3" aria-hidden="true" />
            </Button>
          )}
        </div>
      </PopoverContent>
    </Popover>
  )
}
