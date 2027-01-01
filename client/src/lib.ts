import type { Duration, Page, Status } from './types.ts'

export const HOST = 'html.4mn.org'
export const HTML_LIMIT = 10 * 1024 * 1024
export const ZIP_LIMIT = 50 * 1024 * 1024

export const DURATIONS: { value: Duration; label: string }[] = [
  { value: '1day', label: '1 day' },
  { value: '7days', label: '7 days' },
  { value: '30days', label: '30 days' },
  { value: '6months', label: '6 months' },
  { value: 'permanent', label: 'No expiry' },
]

const HOUR = 3_600_000
const DAY = 24 * HOUR

/** Cleans a link name as it is typed. Keeps a trailing hyphen so typing "my-page" works. */
export function typeSlug(input: string): string {
  return input
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+/, '')
    .slice(0, 100)
}

const GENERIC = /^(index|untitled|document|page|download|new|main|home)?$/

/** A link name worth suggesting, from the file name or else the page's <title>. */
export function suggestSlug(fileName: string | null, html: string | null): string {
  const tidy = (s: string) => typeSlug(s).replace(/-{2,}/g, '-').slice(0, 60).replace(/-+$/, '')
  const fromName = fileName ? tidy(fileName.replace(/\.(html?|zip)$/i, '')) : ''
  if (!GENERIC.test(fromName)) return fromName
  const title = html ? /<title[^>]*>([^<]*)<\/title>/i.exec(html)?.[1] : undefined
  const fromTitle = title ? tidy(title.replace(/&[a-z#0-9]+;/gi, ' ').trim()) : ''
  return GENERIC.test(fromTitle) ? '' : fromTitle
}

export function looksLikeHtml(text: string): boolean {
  return /<(!doctype|html|head|body|[a-z][a-z0-9-]*[\s>/])/i.test(text)
}

export function formatSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${Math.round(bytes / 1024)} KB`
  const mb = bytes / (1024 * 1024)
  return `${mb < 10 ? mb.toFixed(1) : Math.round(mb)} MB`
}

/** A sentence saying why a file can't be used, or null when it can. */
export function fileProblem(file: { name: string; size: number }): string | null {
  const ext = /\.(html?|zip)$/i.exec(file.name)?.[1]?.toLowerCase()
  if (!ext) return `${file.name} isn't an HTML file or a ZIP.`
  if (file.size === 0) return `${file.name} is empty.`
  const limit = ext === 'zip' ? ZIP_LIMIT : HTML_LIMIT
  if (file.size > limit) {
    return `${file.name} is ${formatSize(file.size)}. The limit is ${formatSize(limit)}.`
  }
  return null
}

const plural = (n: number, word: string) => `${n.toLocaleString('en-US')} ${word}${n === 1 ? '' : 's'}`

export const viewWords = (n: number) => (n === 0 ? 'No views' : plural(n, 'view'))

const date = (ms: number) =>
  new Date(ms).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })

export function isPast(expiresAt: string | null, now = Date.now()): boolean {
  return expiresAt !== null && Date.parse(expiresAt) <= now
}

export function expiryWords(expiresAt: string | null, now = Date.now()): string {
  if (expiresAt === null) return 'No expiry'
  const left = Date.parse(expiresAt) - now
  if (left > 0) {
    if (left < HOUR) return 'Under an hour left'
    if (left < DAY) return `${plural(Math.floor(left / HOUR), 'hour')} left`
    if (left < 60 * DAY) return `${plural(Math.round(left / DAY), 'day')} left`
    return `Expires ${date(now + left)}`
  }
  const ago = Math.floor(-left / DAY)
  if (ago === 0) return 'Expired today'
  if (ago < 60) return `Expired ${plural(ago, 'day')} ago`
  return `Expired ${date(now + left)}`
}

export function expiresSoon(expiresAt: string | null, now = Date.now()): boolean {
  if (expiresAt === null) return false
  const left = Date.parse(expiresAt) - now
  return left > 0 && left < 3 * DAY
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i

/**
 * What to call a page in the list. A chosen slug is its name; a random one says nothing,
 * so those go by file name, then description.
 */
export function pageLabel(page: Pick<Page, 'slug' | 'name' | 'description'>): {
  title: string
  detail: string
} {
  const { slug, name, description } = page
  if (!UUID.test(slug)) return { title: slug, detail: description || (name !== slug ? name : '') }
  const short = `${slug.slice(0, 8)}…`
  if (!GENERIC.test(name.replace(/\.(html?|zip)$/i, '').toLowerCase())) {
    return { title: name, detail: description || short }
  }
  return description ? { title: description, detail: short } : { title: short, detail: name }
}

export type Sort = 'newest' | 'views'

export function searchPages(pages: Page[], query: string): Page[] {
  const words = query
    .toLowerCase()
    .replace(/^\s*https?:\/\/[^/\s]+\//, '')
    .replace(/\/\s*$/, '')
    .split(/\s+/)
    .filter(Boolean)
  if (words.length === 0) return pages
  return pages.filter((p) => {
    const text = `${p.slug} ${p.name} ${p.description}`.toLowerCase()
    return words.every((w) => text.includes(w))
  })
}

export function countByStatus(pages: Page[]): Record<Status, number> {
  const counts = { live: 0, expired: 0, archived: 0 }
  for (const p of pages) counts[p.status]++
  return counts
}

export function sortPages(pages: Page[], sort: Sort): Page[] {
  const newest = (a: Page, b: Page) => Date.parse(b.createdAt) - Date.parse(a.createdAt)
  return pages.toSorted(sort === 'views' ? (a, b) => b.views - a.views || newest(a, b) : newest)
}
