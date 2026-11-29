export interface ChangelogSection {
  title: string
  items: string[]
}

export interface ChangelogRelease {
  version: string
  isUnreleased: boolean
  date?: string
  sections: ChangelogSection[]
  looseItems: string[]
}

export type InlineMarkdownToken =
  | { type: 'text'; value: string }
  | { type: 'bold'; value: string }
  | { type: 'code'; value: string }

export type ReleaseNoteBlock =
  | { type: 'heading'; text: string }
  | { type: 'bullet'; text: string }
  | { type: 'paragraph'; text: string }

/**
 * Normalize a version string by stripping optional leading "v"/"V" and whitespace.
 */
export function normalizeVersionCore(version: string): string {
  return version.trim().replace(/^[vV]/, '')
}

/**
 * Format a version string with a leading "v" prefix (unless empty).
 */
export function formatVersionTag(version: string): string {
  const core = normalizeVersionCore(version)
  return core ? `v${core}` : 'v0.0.0'
}

/**
 * Format an ISO or YYYY-MM-DD release date into a crisp YYYY-MM-DD display string.
 */
export function formatChangelogDate(raw?: string): string | null {
  const trimmed = raw?.trim()
  if (!trimmed) return null
  if (/^\d{4}-\d{2}-\d{2}$/.test(trimmed)) {
    return trimmed
  }
  const parsed = new Date(trimmed)
  if (Number.isNaN(parsed.getTime())) {
    return trimmed
  }
  const yyyy = parsed.getFullYear()
  const mm = String(parsed.getMonth() + 1).padStart(2, '0')
  const dd = String(parsed.getDate()).padStart(2, '0')
  return `${yyyy}-${mm}-${dd}`
}

/**
 * Parse inline **bold** and `code` spans into structured React-safe tokens.
 */
export function parseInlineMarkdown(text: string): InlineMarkdownToken[] {
  const tokens: InlineMarkdownToken[] = []
  const pattern = /(`[^`]+`|\*\*[^*]+\*\*)/g
  let lastIndex = 0
  let match: RegExpExecArray | null

  while ((match = pattern.exec(text)) !== null) {
    if (match.index > lastIndex) {
      tokens.push({
        type: 'text',
        value: text.slice(lastIndex, match.index),
      })
    }

    const matched = match[0]
    if (matched.startsWith('`') && matched.endsWith('`') && matched.length >= 2) {
      tokens.push({
        type: 'code',
        value: matched.slice(1, -1),
      })
    } else if (
      matched.startsWith('**') &&
      matched.endsWith('**') &&
      matched.length >= 4
    ) {
      tokens.push({
        type: 'bold',
        value: matched.slice(2, -2),
      })
    } else {
      tokens.push({ type: 'text', value: matched })
    }

    lastIndex = pattern.lastIndex
  }

  if (lastIndex < text.length) {
    tokens.push({
      type: 'text',
      value: text.slice(lastIndex),
    })
  }

  return tokens
}

/**
 * Parse a Keep a Changelog formatted markdown document into structured releases.
 * Supports:
 * - ## [Unreleased]
 * - ## [x.y.z] - YYYY-MM-DD
 * - ### Section Title
 * - - List item (with optional indented continuation lines)
 */
export function parseKeepAChangelog(raw: string): ChangelogRelease[] {
  const lines = raw.replace(/\r\n/g, '\n').split('\n')
  const releases: ChangelogRelease[] = []

  let currentRelease: ChangelogRelease | null = null
  let currentSection: ChangelogSection | null = null

  const flushRelease = () => {
    if (!currentRelease) return
    const nonEmptySections = currentRelease.sections.filter(
      (section) => section.items.length > 0
    )
    if (nonEmptySections.length > 0 || currentRelease.looseItems.length > 0) {
      releases.push({
        ...currentRelease,
        sections: nonEmptySections,
      })
    }
    currentRelease = null
    currentSection = null
  }

  for (const rawLine of lines) {
    const trimmed = rawLine.trim()
    if (!trimmed) continue

    // Release heading: ## [Unreleased] or ## [0.1.0] - 2026-11-28
    const releaseMatch = trimmed.match(
      /^##\s+\[([^\]]+)\](?:\s*-\s*(.+))?\s*$/
    )
    if (releaseMatch) {
      flushRelease()
      const version = releaseMatch[1].trim()
      const isUnreleased = version.toLowerCase() === 'unreleased'
      const rawDate = releaseMatch[2]?.trim()
      currentRelease = {
        version,
        isUnreleased,
        date: rawDate ? (formatChangelogDate(rawDate) ?? rawDate) : undefined,
        sections: [],
        looseItems: [],
      }
      currentSection = null
      continue
    }

    if (!currentRelease) continue

    // Section heading: ### 新增功能 / 体验优化 / 问题修复
    const sectionMatch = trimmed.match(/^###\s+(.+)$/)
    if (sectionMatch) {
      currentSection = {
        title: sectionMatch[1].trim(),
        items: [],
      }
      currentRelease.sections.push(currentSection)
      continue
    }

    // Bullet item: - ... / * ... / • ...
    const bulletMatch = trimmed.match(/^[-*•]\s+(.+)$/)
    if (bulletMatch) {
      const content = bulletMatch[1].trim()
      if (currentSection) {
        currentSection.items.push(content)
      } else {
        currentRelease.looseItems.push(content)
      }
      continue
    }

    // Indented continuation line for previous bullet item
    if (/^\s{2,}/.test(rawLine)) {
      const targetList = currentSection
        ? currentSection.items
        : currentRelease.looseItems
      if (targetList.length > 0) {
        targetList[targetList.length - 1] = `${targetList[targetList.length - 1]} ${trimmed}`
      }
    }
  }

  flushRelease()
  return releases
}

/**
 * Parse free-form GitHub Release notes markdown body into structured blocks.
 */
export function parseReleaseNotesBody(body?: string): ReleaseNoteBlock[] {
  const trimmed = body?.trim()
  if (!trimmed) return []

  const blocks: ReleaseNoteBlock[] = []
  const lines = trimmed.replace(/\r\n/g, '\n').split('\n')

  for (const rawLine of lines) {
    const line = rawLine.trim()
    if (!line) continue

    const headingMatch = line.match(/^#{1,4}\s+(.+)$/)
    if (headingMatch) {
      blocks.push({ type: 'heading', text: headingMatch[1].trim() })
      continue
    }

    const bulletMatch = line.match(/^[-*•]\s+(.+)$/)
    if (bulletMatch) {
      blocks.push({ type: 'bullet', text: bulletMatch[1].trim() })
      continue
    }

    blocks.push({ type: 'paragraph', text: line })
  }

  return blocks
}
