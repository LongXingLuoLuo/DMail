export type MailCredentialProtocol = 'smtp' | 'imap'

export type MailProviderGuideId =
  | 'qq'
  | 'netease'
  | 'gmail'
  | 'outlook'
  | 'icloud'
  | 'aliyun'
  | 'sina'
  | 'custom'

export interface MailProviderGuide {
  id: MailProviderGuideId
  label: string
  credentialTerm: string
  prerequisite?: string
  steps: string[]
  protocolNotes?: Partial<Record<MailCredentialProtocol, string>>
  warning?: string
  helpUrl?: string
  helpLabel?: string
}

export const MAIL_PROVIDER_GUIDES: readonly MailProviderGuide[] = [
  {
    id: 'qq',
    label: 'QQ 邮箱',
    credentialTerm: '授权码',
    steps: [
      '登录网页版 QQ 邮箱，进入「账号与安全 → 安全设置」。',
      '下滑找到「POP3/IMAP/SMTP/Exchange/CardDAV 服务」并开启服务。',
      '点击「生成授权码」（或进入「授权码管理」），按提示完成验证后复制授权码。',
    ],
    protocolNotes: {
      imap: '请确认已开启「POP3/IMAP/SMTP/Exchange/CardDAV 服务」（旧版页面需单独开启 IMAP/SMTP 服务）。',
    },
    helpUrl: 'https://mail.qq.com',
    helpLabel: '打开 QQ 邮箱网页版',
  },
  {
    id: 'netease',
    label: '网易邮箱',
    credentialTerm: '授权密码（授权码）',
    steps: [
      '登录网页版网易邮箱。',
      '进入「设置 → POP3/SMTP/IMAP」。',
      '开启对应服务并新增授权密码。',
    ],
    protocolNotes: {
      smtp: '授权密码仅在生成时展示一次，请及时复制保存，并确认 SMTP 开关已开启。',
      imap: '授权密码仅在生成时展示一次，请及时复制保存，并确认 IMAP 开关已开启。',
    },
    helpUrl: 'https://mail.163.com',
    helpLabel: '打开网易邮箱网页版',
  },
  {
    id: 'gmail',
    label: 'Gmail',
    credentialTerm: '应用专用密码（App Password）',
    steps: [
      '登录 Google 账号，进入「安全性」。',
      '打开「应用专用密码」，输入应用名称 DMail。',
      '点击「创建」并复制生成的密码。',
    ],
    prerequisite: '需先在 Google 账号中开启两步验证（2FA），否则不会显示应用专用密码入口。',
    protocolNotes: {
      imap: '请确认 Gmail 网页版设置中已启用 IMAP 访问。',
    },
    helpUrl: 'https://myaccount.google.com/apppasswords',
    helpLabel: '打开 Google 应用密码页',
  },
  {
    id: 'icloud',
    label: 'iCloud 邮箱',
    credentialTerm: 'App 专用密码',
    steps: [
      '登录 Apple 账户。',
      '进入「登录和安全性 → App 专用密码」。',
      '生成新密码并复制保存。',
    ],
    prerequisite: 'Apple ID 需已开启双重认证。',
    helpUrl: 'https://account.apple.com',
    helpLabel: '打开 Apple 账户安全页',
  },
  {
    id: 'aliyun',
    label: '阿里邮箱',
    credentialTerm: '三方客户端安全密码 / 邮箱密码',
    steps: [
      '登录阿里邮箱网页版。',
      '进入「设置 → 账户与安全 → 三方客户端安全密码」。',
      '开启服务并生成密码。',
    ],
    helpUrl: 'https://mail.aliyun.com',
    helpLabel: '打开阿里邮箱网页版',
  },
  {
    id: 'sina',
    label: '新浪邮箱',
    credentialTerm: '客户端授权码',
    steps: [
      '登录新浪邮箱网页版。',
      '进入「设置 → 账户 → POP/IMAP/SMTP 服务」。',
      '开启对应服务并生成客户端授权码。',
    ],
    helpUrl: 'https://mail.sina.com.cn',
    helpLabel: '打开新浪邮箱网页版',
  },
  {
    id: 'outlook',
    label: 'Outlook / Hotmail',
    credentialTerm: '应用密码 / 现代认证',
    steps: [
      '进入 Microsoft 账户安全设置。',
      '检查两步验证状态，查看应用密码与现代认证说明。',
    ],
    warning: '微软已对个人版 Outlook / Hotmail 限制基础认证（Basic Auth），企业版 Microsoft 365 默认关闭 SMTP AUTH；普通密码或应用密码可能无法直连，请核对管理员策略或改用支持授权码的邮箱。',
    helpUrl: 'https://account.microsoft.com/security',
    helpLabel: '打开 Microsoft 账户安全页',
  },
  {
    id: 'custom',
    label: '企业邮箱 / 自建邮局',
    credentialTerm: '客户端专用密码或登录密码',
    steps: [
      '登录邮箱网页版，查看安全或客户端设置。',
      '腾讯、阿里、飞书等企业邮箱通常需生成客户端专用密码。',
      '自建邮局请确认管理员已开启 SMTP/IMAP 端口与认证。',
    ],
  },
]

const domains = new Map<string, MailProviderGuideId>([
  ['qq.com', 'qq'],
  ['foxmail.com', 'qq'],
  ['163.com', 'netease'],
  ['126.com', 'netease'],
  ['yeah.net', 'netease'],
  ['gmail.com', 'gmail'],
  ['icloud.com', 'icloud'],
  ['me.com', 'icloud'],
  ['aliyun.com', 'aliyun'],
  ['sina.com', 'sina'],
  ['sina.cn', 'sina'],
  ['outlook.com', 'outlook'],
  ['hotmail.com', 'outlook'],
  ['live.com', 'outlook'],
])

export function getMailProviderGuideById(id: MailProviderGuideId): MailProviderGuide {
  return MAIL_PROVIDER_GUIDES.find(guide => guide.id === id)!
}

export function extractNormalizedEmailDomain(email: string): string {
  return /^[^\s@]+@([^\s@]+)$/.exec(email.trim().toLowerCase())?.[1] ?? ''
}

export function getMailProviderGuideForEmail(email: string): {
  guide: MailProviderGuide
  matched: boolean
} {
  const domain = extractNormalizedEmailDomain(email)
  const id = domain ? domains.get(domain) : undefined
  return { guide: getMailProviderGuideById(id ?? 'custom'), matched: !!id }
}

export function isLikelyAuthFailureMessage(message?: string | null): boolean {
  if (!message) return false
  if (/\b53[45]\b|\[authenticationfailed\]/i.test(message)) return true
  if (/\b(?:tls|ssl|dns|timeout|timed out|connection refused|network unreachable)\b|certificate|handshake/i.test(message)) return false

  return (
    /(?<!peer )(?<!tls )(?<!certificate )\bauthentication failed\b|\b(?:smtp auth|sasl|auth (?:plain|login|cram-md5)\b).*fail/i.test(message) ||
    /\b(?:(?:invalid|bad) credentials|invalid user(?:name)? or password|username and password not accepted|login failed|application-specific password|app[- ]specific password|authorization code (?:is )?(?:invalid|required|expired))\b/i.test(message) ||
    /认证失败|身份验证失败|登录失败|用户名或密码错误|账号或密码错误|密码错误|授权码错误|授权码无效|凭据无效|请使用授权码/.test(message)
  )
}
