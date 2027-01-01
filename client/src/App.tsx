import { LogIn } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import { ApiError, getMe, listPages, message, whenSignedOut } from './api.ts'
import { Composer } from './Composer.tsx'
import { Detail } from './Detail.tsx'
import { Library } from './Library.tsx'
import { HOST, pageLabel } from './lib.ts'
import type { Me, Page, Status } from './types.ts'
import { ErrorNote, Mark } from './ui.tsx'

const SIGN_OUT = 'https://auth.4mn.org'
const shell = 'mx-auto w-full max-w-5xl pr-[max(1rem,env(safe-area-inset-right))] pl-[max(1rem,env(safe-area-inset-left))] sm:px-8'

export function App() {
  const [me, setMe] = useState<Me | null>(null)
  const [ended, setEnded] = useState(false)
  const [failed, setFailed] = useState('')

  const load = useCallback(async () => {
    setFailed('')
    try {
      setMe(await getMe())
    } catch (e) {
      setFailed(message(e))
    }
  }, [])
  useEffect(() => {
    whenSignedOut(() => {
      setEnded(true)
      setMe((m) => m && { ...m, signedIn: false })
    })
    void load()
  }, [load])

  if (me?.signedIn) return <Home />
  if (me) return <SignIn url={me.signInUrl} ended={ended} />
  return (
    <main className="on-band min-h-dvh pt-[env(safe-area-inset-top)]">
      <div className={`${shell} py-5`}>
        <Mark />
        {failed && (
          <div className="mt-16">
            <ErrorNote className="text-lg">{failed}</ErrorNote>
            <button type="button" className="btn btn-main mt-5" onClick={() => void load()}>Try again</button>
          </div>
        )}
        <span className="sr-only" role="status">{failed ? '' : 'Loading'}</span>
      </div>
    </main>
  )
}

function SignIn({ url, ended }: { url: string; ended: boolean }) {
  return (
    <main className="on-band grid min-h-dvh content-center pt-[env(safe-area-inset-top)] pb-[env(safe-area-inset-bottom)]">
      <div className={`${shell} py-12`}>
        <Mark className="size-14" />
        <h1 className="address mt-7 text-[2.25rem] sm:text-[3.5rem]">{HOST}</h1>
        <p className="mt-3 max-w-[34rem] text-lg">
          {ended ? 'Your session ended. Sign in again to manage pages.' : 'Ben publishes web pages here.'} Links to published
          pages work without signing in.
        </p>
        <a className="btn btn-main mt-8 min-h-13 w-full text-lg sm:w-auto sm:px-7" href={url}>
          <LogIn className="size-5" aria-hidden="true" />
          Sign in with Face ID
        </a>
      </div>
    </main>
  )
}

function Home() {
  const [pages, setPages] = useState<Page[] | null>(null)
  const [error, setError] = useState('')
  const [filter, setFilter] = useState<Status>('live')
  const [editing, setEditing] = useState<string | null>(null)
  const [said, setSaid] = useState('')
  const loadedAt = useRef(0)
  const changes = useRef(0)

  const load = useCallback(async () => {
    const before = changes.current
    loadedAt.current = Date.now()
    try {
      const next = await listPages()
      // A page edited while this was in flight is newer than the answer.
      if (changes.current === before) setPages(next)
      setError('')
    } catch (e) {
      if (!(e instanceof ApiError && e.status === 401)) setError(message(e))
    }
  }, [])

  useEffect(() => {
    void load()
    const refresh = () => {
      if (document.visibilityState === 'visible' && Date.now() - loadedAt.current > 30_000) void load()
    }
    document.addEventListener('visibilitychange', refresh)
    return () => document.removeEventListener('visibilitychange', refresh)
  }, [load])

  const change = (update: (pages: Page[]) => Page[]) => {
    changes.current++
    if (pages) setPages((list) => list && update(list))
    else void load()
  }

  function closeDetail(slug: string) {
    setEditing(null)
    // The browser returns focus to the row's button unless that row has gone or been renamed.
    requestAnimationFrame(() => {
      if (document.activeElement && document.activeElement !== document.body) return
      const row = document.querySelector<HTMLElement>(`[data-page="${slug}"]`)
      ;(row ?? document.getElementById('library-title'))?.focus()
    })
  }

  const open = pages?.find((p) => p.slug === editing)

  return (
    <>
      <div className="on-band pt-[env(safe-area-inset-top)]">
        <div className={shell}>
          <header className="flex items-center gap-2.5 py-4">
            <Mark />
            <span className="text-xl font-bold">HTML</span>
            <a href={SIGN_OUT} className="btn-text ml-auto flex items-center">Sign out</a>
          </header>
          <div className="pt-6 pb-10 sm:pt-10 sm:pb-14">
            <Composer
              active={editing === null}
              onPublished={(page) => {
                change((list) => [page, ...list.filter((p) => p.slug !== page.slug)])
                setFilter('live')
                setSaid('')
              }}
            />
          </div>
        </div>
      </div>
      <main className={`${shell} pt-6 pb-[max(4rem,env(safe-area-inset-bottom))] sm:pt-8`}>
        <p role="status" className="font-semibold text-ok not-empty:mb-4">{said}</p>
        <Library
          pages={pages} error={error} filter={filter} onRetry={() => void load()}
          onFilter={(f) => { setFilter(f); setSaid('') }}
          onEdit={(slug) => { setEditing(slug); setSaid('') }}
        />
      </main>
      {open && (
        <Detail
          page={open}
          onClose={() => closeDetail(open.slug)}
          onChange={(old, page) => {
            change((list) => list.map((p) => (p.slug === old ? page : p)))
            setEditing(page.slug)
          }}
          onDeleted={(page) => {
            change((list) => list.filter((p) => p.slug !== page.slug))
            setSaid(`Deleted ${pageLabel(page).title}`)
            closeDetail(page.slug)
          }}
        />
      )}
    </>
  )
}
