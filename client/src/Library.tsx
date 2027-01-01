import { Database, ExternalLink, FileArchive, Lock, Pencil, Search } from 'lucide-react'
import { useId, useMemo, useState } from 'react'
import { countByStatus, expiresSoon, expiryWords, formatSize, pageLabel, searchPages, type Sort, sortPages, viewWords } from './lib.ts'
import type { Page, Status } from './types.ts'
import { CopyButton, ErrorNote, Select } from './ui.tsx'

const FILTERS: { value: Status; label: string }[] = [
  { value: 'live', label: 'Live' },
  { value: 'expired', label: 'Expired' },
  { value: 'archived', label: 'Archived' },
]

const NOTHING: Record<Status, string> = {
  live: 'No live pages. Add a file above to publish one.',
  expired: 'No expired pages. When a link runs out, its page waits here so you can bring it back.',
  archived: 'No archived pages. Archive a page to turn its link off without deleting it.',
}

export function Library({ pages, error, filter, onFilter, onRetry, onEdit }: {
  pages: Page[] | null
  error: string
  filter: Status
  onFilter: (s: Status) => void
  onRetry: () => void
  onEdit: (slug: string) => void
}) {
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<Sort>('newest')
  const name = useId()
  const found = useMemo(() => searchPages(pages ?? [], query), [pages, query])
  const counts = useMemo(() => countByStatus(found), [found])
  const shown = useMemo(() => sortPages(found.filter((p) => p.status === filter), sort), [found, filter, sort])
  const elsewhere = query.trim() ? FILTERS.filter((f) => f.value !== filter && counts[f.value] > 0) : []

  return (
    <section aria-labelledby="library-title">
      <h2 id="library-title" tabIndex={-1} className="sr-only">Your pages</h2>
      <div className="flex flex-wrap items-center gap-x-8 gap-y-4">
        <fieldset className="flex gap-x-5 sm:gap-x-6">
          <legend className="sr-only">Show</legend>
          {FILTERS.map((f) => (
            <label
              key={f.value}
              className="flex min-h-11 cursor-pointer items-center text-xl font-bold text-muted decoration-[3px] underline-offset-[0.35em] hover:text-ink has-checked:text-ink has-checked:underline has-focus-visible:outline-3 has-focus-visible:outline-offset-2 has-focus-visible:outline-link"
            >
              <input type="radio" name={name} className="sr-only" checked={filter === f.value} onChange={() => onFilter(f.value)} />
              <span>
                {f.label}
                {pages && <span className="font-normal tabular-nums"> {counts[f.value]}</span>}
              </span>
            </label>
          ))}
        </fieldset>
        <div className="flex min-w-0 flex-1 basis-80 gap-3">
          <div className="relative min-w-0 flex-1">
            <Search className="pointer-events-none absolute top-1/2 left-3 size-5 -translate-y-1/2 text-muted" aria-hidden="true" />
            <input
              type="search" aria-label="Search pages" placeholder="Search" className="field pl-10" value={query}
              autoCapitalize="none" autoCorrect="off" spellCheck={false} enterKeyHint="search"
              onChange={(e) => setQuery(e.target.value)}
            />
          </div>
          <div className="w-40 flex-none">
            <Select aria-label="Sort by" value={sort} onChange={(e) => setSort(e.target.value as Sort)}>
              <option value="newest">Newest</option>
              <option value="views">Most viewed</option>
            </Select>
          </div>
        </div>
      </div>

      <p className="sr-only" role="status">{pages && `${shown.length} ${filter} ${shown.length === 1 ? 'page' : 'pages'}`}</p>

      {error && (
        <div className="mt-8">
          <ErrorNote>{error}</ErrorNote>
          <button type="button" className="btn btn-line mt-4" onClick={onRetry}>Try again</button>
        </div>
      )}

      {!pages ? (
        !error && <Loading />
      ) : shown.length > 0 ? (
        <ul className="mt-5">
          {shown.map((p) => <Row key={p.slug} page={p} onEdit={onEdit} />)}
        </ul>
      ) : (
        <div className="mt-10 max-w-prose text-lg">
          <p>{query.trim() ? `No ${filter} pages match “${query.trim()}”.` : NOTHING[filter]}</p>
          <div className="mt-2 flex flex-wrap gap-x-5">
            {elsewhere.map((f) => (
              <button key={f.value} type="button" className="btn-text" onClick={() => onFilter(f.value)}>
                Show {counts[f.value]} {f.label.toLowerCase()}
              </button>
            ))}
            {query.trim() && <button type="button" className="btn-text" onClick={() => setQuery('')}>Clear search</button>}
          </div>
        </div>
      )}
    </section>
  )
}

function Row({ page, onEdit }: { page: Page; onEdit: (slug: string) => void }) {
  const { title, detail } = pageLabel(page)
  const soon = page.status === 'live' && expiresSoon(page.expiresAt)
  const color = page.status === 'live' ? 'text-link' : page.status === 'expired' ? 'text-visited' : 'text-muted'
  return (
    <li className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-4 border-b border-line py-3 md:grid-cols-[minmax(0,1fr)_24rem_auto] md:gap-x-6">
      <div className="col-span-2 min-w-0 md:col-span-1">
        <button
          type="button" data-page={page.slug} onClick={() => onEdit(page.slug)}
          className={`line-clamp-2 max-w-full text-left text-lg leading-snug font-semibold wrap-anywhere underline decoration-1 underline-offset-[0.2em] hover:decoration-2 md:line-clamp-1 ${color}`}
        >
          {title}
        </button>
        {detail && <p className="mt-0.5 line-clamp-2 text-muted md:line-clamp-1">{detail}</p>}
      </div>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3.5 gap-y-0.5 pt-0.5 text-[0.9375rem] text-muted md:grid md:grid-cols-[auto_minmax(0,1fr)_5.5rem_3.75rem] md:gap-x-2.5 md:pt-0">
        <span className={soon ? 'font-semibold text-danger' : ''}>
          {page.status === 'archived' ? 'Link is off' : expiryWords(page.expiresAt)}
        </span>
        <span className="order-last flex gap-x-2 empty:hidden md:order-none md:empty:flex"><Markers page={page} /></span>
        <span className="tabular-nums md:text-right">{viewWords(page.views)}</span>
        <span className="tabular-nums md:text-right">{formatSize(page.size)}</span>
      </div>
      <div className="-mr-2.5 flex">
        <CopyButton text={page.url} label={`Copy link to ${title}`} className="btn btn-icon" />
        <a className="btn btn-icon" href={page.url} target="_blank" rel="noreferrer" aria-label={`Open ${title}`} title="Open">
          <ExternalLink className="size-5" aria-hidden="true" />
        </a>
        <button type="button" className="btn btn-icon" aria-label={`Edit ${title}`} title="Edit" onClick={() => onEdit(page.slug)}>
          <Pencil className="size-5" aria-hidden="true" />
        </button>
      </div>
    </li>
  )
}

function Markers({ page }: { page: Page }) {
  const marks = [
    page.passwordProtected && { Icon: Lock, words: 'Has a password' },
    page.allowStorage && { Icon: Database, words: 'Can use browser storage' },
    page.kind === 'zip' && { Icon: FileArchive, words: `ZIP with ${page.fileCount} files` },
  ].filter((m) => m !== false)
  return marks.map(({ Icon, words }) => (
    <span key={words} title={words} className="text-muted">
      <Icon className="size-4" aria-hidden="true" />
      <span className="sr-only">{words}</span>
    </span>
  ))
}

function Loading() {
  return (
    <div className="mt-5" role="status">
      <span className="sr-only">Loading pages</span>
      {[58, 40, 72, 50, 64].map((w) => (
        <div key={w} className="animate-pulse border-b border-line py-4" aria-hidden="true">
          <div className="h-5 max-w-sm rounded bg-fill-strong" style={{ width: `${w}%` }} />
          <div className="mt-2.5 h-4 max-w-xs rounded bg-fill" style={{ width: `${w - 15}%` }} />
        </div>
      ))}
    </div>
  )
}
