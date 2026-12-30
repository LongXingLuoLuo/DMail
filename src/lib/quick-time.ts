import type { QuickTimeAnchor, QuickTimePresetItem, QuickTimePresetsConfig, QuickTimeRelativeUnit } from '@/types/dmail'

export const MAX_QUICK_TIME_PRESETS = 12
export const WEEKDAY_LABELS: Record<number, string> = {
  1: '周一', 2: '周二', 3: '周三', 4: '周四', 5: '周五', 6: '周六', 7: '周日',
}
export const RELATIVE_UNIT_LABELS: Record<QuickTimeRelativeUnit, string> = {
  seconds: '秒', minutes: '分钟', hours: '小时', days: '天',
}
export const RELATIVE_UNIT_MAX: Record<QuickTimeRelativeUnit, number> = {
  seconds: 86400, minutes: 10080, hours: 720, days: 365,
}
const unitMs = { seconds: 1000, minutes: 60000, hours: 3600000, days: 86400000 }

export function createRelativePresetItem(amount: number, unit: QuickTimeRelativeUnit): QuickTimePresetItem {
  return { id: crypto.randomUUID(), kind: 'relative', amount, unit }
}

export function createClockPresetItem(anchor: QuickTimeAnchor, time: string, weekday?: number): QuickTimePresetItem {
  return { id: crypto.randomUUID(), kind: 'clock', anchor, time, weekday: anchor === 'weekday' ? weekday ?? 1 : undefined }
}

export const DEFAULT_QUICK_TIME_PRESETS: QuickTimePresetsConfig = {
  items: [
    { id: 'rel-15s', kind: 'relative', amount: 15, unit: 'seconds' },
    { id: 'rel-1m', kind: 'relative', amount: 1, unit: 'minutes' },
    { id: 'clk-wd6-1930', kind: 'clock', anchor: 'weekday', weekday: 6, time: '19:30' },
  ],
  showNextHour: true,
  showZeroMs: true,
  rememberLastScheduled: true,
}

export function getQuickTimePresetKey(item: QuickTimePresetItem): string {
  return item.kind === 'relative'
    ? 'relative:' + item.unit + ':' + item.amount
    : [item.anchor, item.anchor === 'weekday' ? item.weekday ?? 1 : '', item.time].join(':')
}

export function formatQuickTimeConfigLabel(item: QuickTimePresetItem): string {
  if (item.kind === 'relative') return '+' + item.amount + ' ' + RELATIVE_UNIT_LABELS[item.unit]
  const day = item.anchor === 'weekday' ? WEEKDAY_LABELS[item.weekday ?? 1]
    : '每日'
  return day + ' ' + item.time
}

export function isValidClockHHmm(value: string): boolean {
  return typeof value === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(value)
}

export function normalizeQuickTimePresets(input?: Partial<QuickTimePresetsConfig> | null): QuickTimePresetsConfig {
  const items: QuickTimePresetItem[] = []
  const keys = new Set<string>()
  const ids = new Set<string>()
  for (const item of Array.isArray(input?.items) ? input.items : DEFAULT_QUICK_TIME_PRESETS.items) {
    if (item?.kind === 'relative') {
      if (!Object.prototype.hasOwnProperty.call(RELATIVE_UNIT_MAX, item.unit) || !Number.isInteger(item.amount) ||
          item.amount < 1 || item.amount > RELATIVE_UNIT_MAX[item.unit]) continue
    } else if (item?.kind === 'clock') {
      if (!isValidClockHHmm(item.time) || !['daily', 'weekday'].includes(item.anchor)) continue
      if (item.anchor === 'weekday' && !Number.isInteger(item.weekday)) continue
      if (item.anchor === 'weekday' && !WEEKDAY_LABELS[item.weekday!]) continue
    } else continue
    const key = getQuickTimePresetKey(item)
    if (keys.has(key)) continue
    keys.add(key)
    const id = typeof item.id === 'string' && item.id.trim() && !ids.has(item.id) ? item.id : crypto.randomUUID()
    ids.add(id)
    items.push({ ...item, id })
    if (items.length === MAX_QUICK_TIME_PRESETS) break
  }
  return {
    items,
    showNextHour: input?.showNextHour !== false,
    showZeroMs: input?.showZeroMs !== false,
    rememberLastScheduled: input?.rememberLastScheduled !== false,
  }
}

export function isDefaultQuickTimePresets(config: QuickTimePresetsConfig): boolean {
  const defaults = DEFAULT_QUICK_TIME_PRESETS.items
  return config.showNextHour && config.showZeroMs && config.rememberLastScheduled &&
    config.items.length === defaults.length &&
    config.items.every((item, i) => getQuickTimePresetKey(item) === getQuickTimePresetKey(defaults[i]))
}

function validTimestamp(ts: unknown): ts is number {
  return typeof ts === 'number' && Number.isInteger(ts) && ts > 0 && ts <= 8.64e15
}

export function resolveQuickTimeItem(item: QuickTimePresetItem, nowMs = Date.now()): {
  ts: number
  label: string
  preview?: string
} {
  if (item.kind === 'relative') {
    const ts = Math.floor((nowMs + item.amount * unitMs[item.unit]) / 1000) * 1000
    return { ts, label: formatQuickTimeConfigLabel(item) }
  }
  const date = new Date(nowMs)
  const [hour, minute] = item.time.split(':').map(Number)
  const weekday = item.weekday ?? 1
  const weekly = item.anchor === 'weekday'
  if (weekly) date.setDate(date.getDate() + weekday - (date.getDay() || 7))
  date.setHours(hour, minute, 0, 0)
  const advance = date.getTime() <= nowMs + 1000
  if (advance) date.setDate(date.getDate() + (weekly ? 7 : 1))
  const label = weekly ? (advance ? '下' : '本') + WEEKDAY_LABELS[weekday]
    : advance ? '明天' : '今天'
  return { ts: date.getTime(), label, preview: item.time }
}

export function resolveNextHourTs(nowMs = Date.now()): number {
  const date = new Date(nowMs)
  date.setMinutes(0, 0, 0)
  date.setHours(date.getHours() + 1)
  if (date.getTime() <= nowMs + 1000) date.setHours(date.getHours() + 1)
  return date.getTime()
}

export function resolveZeroMsTs(currentInputTs: number | null, nowMs = Date.now()): number {
  return Math.floor((validTimestamp(currentInputTs) ? currentInputTs : nowMs + 60000) / 1000) * 1000
}

export function formatQuickTimePreview(ts: number, nowMs = Date.now()): string {
  const d = new Date(ts)
  const pad = (n: number) => String(n).padStart(2, '0')
  const time = pad(d.getHours()) + ':' + pad(d.getMinutes())
  return d.toDateString() === new Date(nowMs).toDateString()
    ? time + ':' + pad(d.getSeconds())
    : pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + ' ' + time
}

const storageKey = 'dmail.lastScheduledAt'

export function readLastScheduledAt(): number | null {
  try {
    const ts = Number(localStorage.getItem(storageKey))
    return validTimestamp(ts) ? ts : null
  } catch {
    return null
  }
}

export function writeLastScheduledAt(ts: number): void {
  if (!validTimestamp(ts)) return
  try {
    localStorage.setItem(storageKey, String(ts))
  } catch {
    // 存储不可用时仍允许正常提交。
  }
}
