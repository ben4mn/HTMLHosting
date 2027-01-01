import { Check, ClipboardPaste, ExternalLink, FileArchive, FileCode2, Upload, X } from 'lucide-react'
import { type FormEvent, useEffect, useEffectEvent, useRef, useState } from 'react'
import { createPage, isAbort, message } from './api.ts'
import { isConflict, useSlugCheck, useUpload, useWindowDrop } from './hooks.ts'
import { fileProblem, formatSize, HOST, HTML_LIMIT, looksLikeHtml, suggestSlug, typeSlug } from './lib.ts'
import type { Duration, Page } from './types.ts'
import {
  CopyButton, DurationPills, ErrorNote, Field, FilePick, passwordProps, Progress, slugProps, slugWords, StorageSwitch,
} from './ui.tsx'

type Draft = { kind: 'file'; file: File } | { kind: 'paste'; html: string; typing: boolean }

export function Composer({ active, onPublished }: { active: boolean; onPublished: (page: Page) => void }) {
  const [draft, setDraft] = useState<Draft | null>(null)
  const [done, setDone] = useState<Page | null>(null)
  const [error, setError] = useState('')
  const [suggestion, setSuggestion] = useState('')
  const [slug, setSlug] = useState('')
  const [takenSlug, setTakenSlug] = useState('')
  const [description, setDescription] = useState('')
  const [duration, setDuration] = useState<Duration>('30days')
  const [password, setPassword] = useState('')
  const [allowStorage, setAllowStorage] = useState(false)
  const picker = useRef<HTMLInputElement>(null)
  const chooseButton = useRef<HTMLButtonElement>(null)
  const publishButton = useRef<HTMLButtonElement>(null)
  const pasteBox = useRef<HTMLTextAreaElement>(null)
  const copyButton = useRef<HTMLButtonElement>(null)
  const { progress, run, cancel } = useUpload()
  const busy = progress !== null

  const check = useSlugCheck(slug)
  const slugBad = check.state === 'taken' || (slug !== '' && slug === takenSlug)

  function start(next: Draft) {
    setError('')
    setDone(null)
    setDraft(next)
  }

  async function useFile(file: File, count = 1) {
    if (busy) return
    const problem = count > 1 ? 'Add one file at a time. Put several files in a ZIP.' : fileProblem(file)
    if (problem) return setError(problem)
    start({ kind: 'file', file })
    setSuggestion(suggestSlug(file.name, null))
    requestAnimationFrame(() => publishButton.current?.focus({ preventScroll: true }))
    if (/\.html?$/i.test(file.name)) {
      const head = await file.slice(0, 20_000).text().catch(() => '')
      setSuggestion(suggestSlug(file.name, head))
    }
  }

  const over = useWindowDrop((file, count) => void useFile(file, count), active && !busy)

  const onPaste = useEffectEvent((e: ClipboardEvent) => {
    const target = e.target
    if (!active || busy) return
    if (target instanceof HTMLElement && target.closest('input, textarea, select, [contenteditable]')) return
    const file = e.clipboardData?.files[0]
    const text = e.clipboardData?.getData('text/plain') ?? ''
    if (!file && !text.trim()) return
    e.preventDefault()
    window.scrollTo({ top: 0 })
    if (file) return void useFile(file, e.clipboardData?.files.length)
    if (!looksLikeHtml(text)) return setError("What you pasted doesn't look like HTML.")
    start({ kind: 'paste', html: text, typing: false })
    setSuggestion(suggestSlug(null, text))
    requestAnimationFrame(() => publishButton.current?.focus({ preventScroll: true }))
  })
  useEffect(() => {
    const listen = (e: ClipboardEvent) => onPaste(e)
    window.addEventListener('paste', listen)
    return () => window.removeEventListener('paste', listen)
  }, [])

  useEffect(() => {
    if (draft?.kind === 'paste' && draft.typing) pasteBox.current?.focus()
  }, [draft?.kind, draft?.kind === 'paste' && draft.typing])
  useEffect(() => {
    if (done) copyButton.current?.focus({ preventScroll: true })
  }, [done])

  function reset() {
    setDraft(null)
    setDone(null)
    setError('')
    setSuggestion('')
    setSlug('')
    setTakenSlug('')
    setDescription('')
    setDuration('30days')
    setPassword('')
    setAllowStorage(false)
    requestAnimationFrame(() => chooseButton.current?.focus())
  }

  const size = draft?.kind === 'file' ? draft.file.size : draft ? new Blob([draft.html]).size : 0
  const empty = draft?.kind === 'paste' && !draft.html.trim()

  async function publish(e: FormEvent) {
    e.preventDefault()
    if (!draft || busy || empty || slugBad) return
    if (draft.kind === 'paste' && size > HTML_LIMIT) {
      return setError(`That HTML is ${formatSize(size)}. The limit is ${formatSize(HTML_LIMIT)}.`)
    }
    setError('')
    try {
      const page = await run((opts) =>
        createPage(
          draft.kind === 'file' ? { file: draft.file } : { html: draft.html },
          { slug, description: description.trim(), duration, password: password.trim(), allowStorage: allowStorage ? 'true' : '' },
          opts,
        ),
      )
      reset()
      setDone(page)
      onPublished(page)
    } catch (err) {
      if (isAbort(err)) return
      if (isConflict(err)) setTakenSlug(slug)
      setError(message(err))
    }
  }

  const fileButtons = (
    <div className="flex flex-wrap gap-3">
      <button ref={chooseButton} type="button" className="btn btn-main" onClick={() => picker.current?.click()}>
        <Upload className="size-5" aria-hidden="true" />
        Choose file
      </button>
      <button type="button" className="btn btn-line" onClick={() => { setSuggestion(''); start({ kind: 'paste', html: '', typing: true }) }}>
        <ClipboardPaste className="size-5" aria-hidden="true" />
        Paste HTML
      </button>
    </div>
  )

  return (
    <section aria-label="Publish a page">
      <FilePick inputRef={picker} onFile={(f) => void useFile(f)} />
      {over && (
        <div className="on-band fixed inset-0 z-50 grid place-items-center p-8">
          <div className="grid size-full place-items-center rounded-3xl border-4 border-dashed border-line">
            <p className="text-4xl font-bold tracking-tight">Drop it to add it</p>
          </div>
        </div>
      )}

      {done ? (
        <div>
          <p className="flex items-start gap-2 font-semibold" role="status">
            <Check className="mt-0.5 size-5 flex-none" aria-hidden="true" />
            Published. Anyone with the link {done.passwordProtected ? 'and the password ' : ''}can open it.
          </p>
          <a
            href={done.url} target="_blank" rel="noreferrer"
            className="address mt-3 block text-[1.75rem] wrap-anywhere underline decoration-[3px] underline-offset-[0.18em] sm:text-[2.75rem]"
          >
            {done.url.replace(/^https?:\/\//, '').replace(/\/$/, '')}
          </a>
          <div className="mt-7 flex flex-wrap gap-3">
            <CopyButton buttonRef={copyButton} text={done.url} label="Copy link" showLabel className="btn btn-main min-w-36" />
            <a className="btn btn-line" href={done.url} target="_blank" rel="noreferrer">
              <ExternalLink className="size-5" aria-hidden="true" />
              Open
            </a>
            <button type="button" className="btn btn-line" onClick={reset}>Publish another</button>
          </div>
          {error && <ErrorNote className="mt-5">{error}</ErrorNote>}
        </div>
      ) : !draft ? (
        <div>
          <h1 className="text-[2rem] leading-[1.1] font-bold tracking-[-0.02em] sm:text-[2.75rem]">
            <span className="pointer-coarse:hidden">Drop an HTML file or ZIP here</span>
            <span className="hidden pointer-coarse:inline">Add an HTML file or ZIP</span>
          </h1>
          <div className="mt-6">{fileButtons}</div>
          {error ? (
            <ErrorNote className="mt-5">{error}</ErrorNote>
          ) : (
            <p className="mt-5 text-muted">
              <span className="pointer-coarse:hidden">You can also paste code anywhere on this page. </span>
              HTML up to 10 MB, ZIP up to 50 MB.
            </p>
          )}
        </div>
      ) : (
        <form onSubmit={publish} noValidate>
          <div className="address items-baseline text-[1.75rem] sm:flex sm:text-[2.75rem]">
            <label htmlFor="new-slug" className="block text-xl text-muted sm:text-[length:inherit]">
              <span className="sr-only">Link name, after </span>{HOST}/
            </label>
            <input
              id="new-slug" value={slug} placeholder="random-name" aria-invalid={slugBad} aria-describedby="new-slug-hint"
              {...slugProps} disabled={busy} onChange={(e) => setSlug(typeSlug(e.target.value))}
            />
          </div>
          <div id="new-slug-hint" className="mt-2 flex min-h-11 flex-wrap items-center gap-x-4">
            <span role="status" className={slugBad ? 'font-semibold text-danger' : 'text-muted'}>
              {slugBad && check.state !== 'taken'
                ? 'Not available: already taken'
                : slugWords(check.state, check.reason) || 'Leave it blank for a random link.'}
            </span>
            {!slug && suggestion && (
              <button type="button" className="btn-text max-w-full truncate text-left" onClick={() => setSlug(suggestion)}>
                Use {suggestion}
              </button>
            )}
          </div>

          <div className="mt-4">
            {draft.kind === 'file' ? (
              <div className="flex items-center gap-3 rounded-xl bg-fill py-2 pr-2 pl-4">
                {/\.zip$/i.test(draft.file.name)
                  ? <FileArchive className="size-6 flex-none" aria-hidden="true" />
                  : <FileCode2 className="size-6 flex-none" aria-hidden="true" />}
                <span className="min-w-0 flex-1 truncate font-semibold">{draft.file.name}</span>
                <span className="flex-none text-muted">{formatSize(draft.file.size)}</span>
                <button type="button" className="btn btn-icon" aria-label="Remove file" title="Remove file" disabled={busy} onClick={reset}>
                  <X className="size-5" aria-hidden="true" />
                </button>
              </div>
            ) : (
              <div>
                <div className="flex items-center justify-between gap-3">
                  <label htmlFor="paste" className="font-semibold">HTML</label>
                  <button type="button" className="btn btn-icon -mr-2" aria-label="Discard this HTML" title="Discard" disabled={busy} onClick={reset}>
                    <X className="size-5" aria-hidden="true" />
                  </button>
                </div>
                <textarea
                  ref={pasteBox} id="paste" className="field block h-44 resize-y font-mono" spellCheck={false}
                  autoCapitalize="none" autoCorrect="off" placeholder="Paste your code here" disabled={busy}
                  value={draft.html}
                  onChange={(e) => {
                    setDraft({ ...draft, html: e.target.value })
                    setSuggestion(suggestSlug(null, e.target.value.slice(0, 20_000)))
                  }}
                />
              </div>
            )}
          </div>

          <fieldset disabled={busy} className="mt-6 grid min-w-0 gap-x-10 gap-y-6 md:grid-cols-2">
            <legend className="sr-only">Options</legend>
            <Field label="Description">
              {(ids) => (
                <input {...ids} className="field" maxLength={500} placeholder="Optional, only you see it" value={description}
                  onChange={(e) => setDescription(e.target.value)} />
              )}
            </Field>
            <DurationPills legend="Keep it up for" value={duration} onChange={setDuration} />
            <Field label="Password">
              {(ids) => (
                <input {...ids} {...passwordProps} className="field" placeholder="Optional" value={password}
                  onChange={(e) => setPassword(e.target.value)} />
              )}
            </Field>
            <div className="md:pt-7"><StorageSwitch checked={allowStorage} onChange={setAllowStorage} /></div>
          </fieldset>

          {error && <ErrorNote className="mt-6">{error}</ErrorNote>}
          <div className="mt-7">
            {progress !== null ? (
              <Progress value={progress} label="Uploading" onCancel={cancel} />
            ) : (
              <button ref={publishButton} type="submit" className="btn btn-main min-h-13 w-full text-lg sm:w-auto sm:min-w-52" disabled={empty || slugBad}>
                Publish
              </button>
            )}
          </div>
        </form>
      )}
    </section>
  )
}
