import { Archive, ArchiveRestore, ExternalLink, RotateCcw, Trash2, Upload, X } from 'lucide-react'
import { type FormEvent, useEffect, useRef, useState } from 'react'
import { deletePage, getSource, isAbort, message, patchPage, replaceContent } from './api.ts'
import { useSlugCheck, useUpload, useWindowDrop } from './hooks.ts'
import { DURATIONS, expiryWords, fileProblem, formatSize, HOST, HTML_LIMIT, isPast, pageLabel, typeSlug, viewWords } from './lib.ts'
import type { Content, Duration, Page, PagePatch } from './types.ts'
import {
  Confirm, CopyButton, Dialog, DurationPills, ErrorNote, Field, FilePick, passwordProps, Progress, Select, slugProps, slugWords,
  StorageSwitch,
} from './ui.tsx'

type Ask = { kind: 'delete' } | { kind: 'discard' } | { kind: 'replace'; file: File }

export function Detail({ page, onChange, onDeleted, onClose }: {
  page: Page
  onChange: (oldSlug: string, page: Page) => void
  onDeleted: (page: Page) => void
  onClose: () => void
}) {
  const { title } = pageLabel(page)
  const [slug, setSlug] = useState(page.slug)
  const [description, setDescription] = useState(page.description)
  const [duration, setDuration] = useState<Duration | ''>('')
  const [password, setPassword] = useState<string | null>(null) // null: unchanged
  const [dropPassword, setDropPassword] = useState(false)
  const [allowStorage, setAllowStorage] = useState(page.allowStorage)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [ask, setAsk] = useState<Ask | null>(null)
  const [askError, setAskError] = useState('')

  const [pane, setPane] = useState<'preview' | 'source'>('preview')
  const [version, setVersion] = useState(0)
  const [source, setSource] = useState<{ saved: string; text: string } | null>(null)
  const [contentError, setContentError] = useState('')
  const [contentNotice, setContentNotice] = useState('')
  const { progress, run, cancel } = useUpload()
  const picker = useRef<HTMLInputElement>(null)

  const check = useSlugCheck(slug, page.slug)
  const slugBad = slug === '' || check.state === 'taken'
  const patch: PagePatch = {}
  if (slug !== page.slug) patch.slug = slug
  if (description.trim() !== page.description) patch.description = description.trim()
  if (duration) patch.duration = duration
  if (dropPassword) patch.password = null
  else if (password?.trim()) patch.password = password.trim()
  if (allowStorage !== page.allowStorage) patch.allowStorage = allowStorage
  const dirty = Object.keys(patch).length > 0
  const sourceDirty = source !== null && source.text !== source.saved
  const manyFiles = page.kind === 'zip' && page.fileCount > 1
  const locked = busy || progress !== null

  const close = () => (locked ? undefined : dirty || sourceDirty ? setAsk({ kind: 'discard' }) : onClose())

  async function apply(change: PagePatch, said: string): Promise<boolean> {
    setBusy(true)
    setError('')
    setNotice('')
    try {
      onChange(page.slug, await patchPage(page.slug, change))
      setNotice(said)
      return true
    } catch (e) {
      setError(message(e))
      return false
    } finally {
      setBusy(false)
    }
  }

  async function save(e: FormEvent) {
    e.preventDefault()
    if (!dirty || slugBad || locked) return
    if (await apply(patch, 'Saved')) {
      setDescription((d) => d.trim())
      setDuration('')
      setPassword(null)
      setDropPassword(false)
    }
  }

  async function replace(content: Content, said: string) {
    setContentError('')
    setContentNotice('')
    try {
      const next = await run((opts) => replaceContent(page.slug, content, opts))
      setSource('html' in content ? { saved: content.html, text: content.html } : null)
      setVersion((v) => v + 1)
      setPane('preview')
      setContentNotice(said)
      onChange(page.slug, next)
    } catch (e) {
      if (!isAbort(e)) setContentError(message(e))
    }
  }

  function offerFile(file: File, count = 1) {
    const problem = count > 1 ? 'Use one file at a time. Put several files in a ZIP.' : fileProblem(file)
    setContentNotice('')
    setContentError(problem ?? '')
    if (!problem) setAsk({ kind: 'replace', file })
  }
  const over = useWindowDrop(offerFile, !ask && !locked)

  const needSource = pane === 'source' && source === null && progress === null
  useEffect(() => {
    if (!needSource) return
    let stale = false
    getSource(page.slug).then(
      (html) => { if (!stale) setSource({ saved: html, text: html }) },
      (e) => {
        if (stale) return
        setContentError(message(e))
        setPane('preview')
      },
    )
    return () => { stale = true }
  }, [needSource, page.slug])

  function saveSource() {
    if (!source) return
    if (!source.text.trim()) return setContentError('The page is empty. Add some HTML first.')
    if (new Blob([source.text]).size > HTML_LIMIT) return setContentError(`The limit is ${formatSize(HTML_LIMIT)}.`)
    void replace({ html: source.text }, 'Source saved')
  }

  async function remove() {
    setBusy(true)
    setAskError('')
    try {
      await deletePage(page.slug)
      onDeleted(page)
    } catch (e) {
      setAskError(message(e))
      setBusy(false)
    }
  }

  return (
    <Dialog label={`Edit ${title}`} className="sheet" onClose={close}>
      <div className="flex h-full flex-col">
        <header className="flex items-center gap-1 border-b border-line py-2 pr-2 pl-4 sm:pl-6">
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-bold" tabIndex={-1} data-autofocus>{title}</h2>
            <p className="truncate text-[0.9375rem] text-muted">
              {viewWords(page.views)}, {formatSize(page.size)}{manyFiles && `, ${page.fileCount} files`}, added{' '}
              {new Date(page.createdAt).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })}
              {page.viaApi && ' through the API'}
            </p>
          </div>
          <CopyButton text={page.url} label="Copy link" className="btn btn-icon" />
          <a className="btn btn-icon" href={page.url} target="_blank" rel="noreferrer" aria-label="Open page" title="Open page">
            <ExternalLink className="size-5" aria-hidden="true" />
          </a>
          <button type="button" className="btn btn-icon" aria-label="Close" title="Close" onClick={close}>
            <X className="size-5" aria-hidden="true" />
          </button>
        </header>

        <div
          className={`min-h-0 flex-1 overflow-y-auto overscroll-contain min-[56rem]:grid min-[56rem]:grid-cols-[minmax(0,1fr)_25rem] min-[56rem]:overflow-hidden ${
            page.status === 'live' ? 'min-[56rem]:grid-rows-[minmax(0,1fr)]' : 'min-[56rem]:grid-rows-[auto_minmax(0,1fr)]'
          }`}
        >
          {page.status !== 'live' && (
            <Revive key={page.status} page={page} busy={locked} onRevive={(change) => void apply(change, 'The link works again')} />
          )}

          <section aria-label="Content" className="flex min-h-0 flex-col p-4 sm:p-6 min-[56rem]:col-start-1">
            <FilePick inputRef={picker} onFile={offerFile} />
            <div className="mb-3 flex flex-wrap items-center gap-x-5 gap-y-1">
              <fieldset className="flex gap-5">
                <legend className="sr-only">Show</legend>
                {(['preview', 'source'] as const).map((p) => (
                  <label key={p} className="flex min-h-11 cursor-pointer items-center font-semibold text-muted decoration-2 underline-offset-[0.35em] hover:text-ink has-checked:text-ink has-checked:underline has-focus-visible:outline-3 has-focus-visible:outline-link">
                    <input type="radio" name="pane" className="sr-only" checked={pane === p} onChange={() => { setPane(p); setContentError('') }} />
                    {p === 'preview' ? 'Preview' : 'Source'}
                  </label>
                ))}
              </fieldset>
              <button type="button" className="btn btn-line ml-auto" disabled={locked} onClick={() => picker.current?.click()}>
                <Upload className="size-5" aria-hidden="true" />
                Replace file
              </button>
            </div>
            {pane === 'preview' ? (
              <iframe
                key={`${page.slug}-${version}`} src={`/${page.slug}/?preview=1`} title={`Preview of ${title}`}
                sandbox="allow-scripts allow-forms allow-popups"
                className={`h-[46dvh] w-full rounded-lg border border-line bg-white min-[56rem]:h-auto min-[56rem]:min-h-0 min-[56rem]:flex-1 ${over ? 'pointer-events-none' : ''}`}
              />
            ) : source ? (
              <textarea
                aria-label={manyFiles ? 'Source of index.html, read only' : 'Source'} className="field block h-[46dvh] resize-none font-mono leading-normal min-[56rem]:h-auto min-[56rem]:min-h-0 min-[56rem]:flex-1"
                spellCheck={false} autoCapitalize="none" autoCorrect="off" wrap="off" readOnly={manyFiles} disabled={locked}
                value={source.text} onChange={(e) => setSource({ ...source, text: e.target.value })}
              />
            ) : (
              <p role="status" className="h-[46dvh] rounded-lg bg-fill p-4 text-muted min-[56rem]:h-auto min-[56rem]:flex-1">Loading source…</p>
            )}
            <div className="mt-3 empty:hidden">
              {progress !== null ? (
                <Progress value={progress} label="Uploading" onCancel={cancel} />
              ) : contentError ? (
                <ErrorNote>{contentError}</ErrorNote>
              ) : pane === 'source' && manyFiles ? (
                <p className="text-[0.9375rem] text-muted">This is index.html from a ZIP of {page.fileCount} files. To change it, replace the ZIP.</p>
              ) : pane === 'source' ? (
                <button type="button" className="btn btn-main" disabled={!sourceDirty || locked} onClick={saveSource}>Save source</button>
              ) : contentNotice ? (
                <p role="status" className="font-semibold text-ok">{contentNotice}</p>
              ) : page.allowStorage ? (
                <p className="text-[0.9375rem] text-muted">The preview runs without browser storage, so it may look different from the real page.</p>
              ) : null}
            </div>
          </section>

          <form
            onSubmit={save} noValidate aria-label="Settings"
            className="flex min-h-0 flex-col border-line max-[56rem]:border-t min-[56rem]:col-start-2 min-[56rem]:border-l"
          >
            <fieldset disabled={locked} className="min-w-0 flex-1 space-y-6 p-4 sm:p-6 min-[56rem]:overflow-y-auto">
              <legend className="sr-only">Settings</legend>
              <Field
                label="Link name"
                hint={
                  <>
                    <span role="status" className={slugBad ? 'font-semibold text-danger' : ''}>
                      {slug === '' ? 'Enter a link name.' : slugWords(check.state, check.reason) || <span className="wrap-anywhere">{HOST}/{slug}</span>}
                    </span>
                    {slug !== page.slug && !slugBad && (
                      <span className="mt-1 block font-semibold text-danger">
                        The old link, <span className="wrap-anywhere">/{page.slug}</span>, will stop working when you save.
                      </span>
                    )}
                  </>
                }
              >
                {(ids) => (
                  <input {...ids} {...slugProps} className="field" value={slug} aria-invalid={slugBad} onChange={(e) => setSlug(typeSlug(e.target.value))} />
                )}
              </Field>
              <Field label="Description">
                {(ids) => (
                  <textarea {...ids} className="field block field-sizing-content max-h-40 min-h-11 resize-none" rows={2} maxLength={500} value={description}
                    onChange={(e) => setDescription(e.target.value)} />
                )}
              </Field>
              {page.status === 'live' && (
                <Field label="Expiry">
                  {(ids) => (
                    <Select {...ids} value={duration} onChange={(e) => setDuration(e.target.value as Duration | '')}>
                      <option value="">{expiryWords(page.expiresAt)}</option>
                      {DURATIONS.map((d) => (
                        <option key={d.value} value={d.value}>
                          {d.value === 'permanent' ? 'Change to no expiry' : `Change to ${d.label} from now`}
                        </option>
                      ))}
                    </Select>
                  )}
                </Field>
              )}
              {page.passwordProtected && password === null ? (
                <div>
                  <p className="font-semibold">Password</p>
                  <p className="mt-0.5 text-muted">{dropPassword ? 'The password goes away when you save.' : 'This page asks for a password.'}</p>
                  <div className="flex gap-5">
                    {dropPassword ? (
                      <button type="button" className="btn-text" onClick={() => setDropPassword(false)}>Keep it</button>
                    ) : (
                      <>
                        <button type="button" className="btn-text" onClick={() => setPassword('')}>Change</button>
                        <button type="button" className="btn-text" onClick={() => setDropPassword(true)}>Remove</button>
                      </>
                    )}
                  </div>
                </div>
              ) : (
                <Field label={page.passwordProtected ? 'New password' : 'Password'}>
                  {(ids) => (
                    <div className="flex gap-2">
                      <input {...ids} {...passwordProps} className="field" autoFocus={page.passwordProtected} placeholder={page.passwordProtected ? '' : 'None'}
                        value={password ?? ''} onChange={(e) => setPassword(e.target.value)} />
                      {page.passwordProtected && (
                        <button type="button" className="btn btn-line" onClick={() => setPassword(null)}>Cancel</button>
                      )}
                    </div>
                  )}
                </Field>
              )}
              <StorageSwitch checked={allowStorage} onChange={setAllowStorage} />
              <div className="flex flex-wrap gap-3 border-t border-line pt-6">
                {page.status !== 'archived' && (
                  <button type="button" className="btn btn-line" onClick={() => void apply({ archived: true }, 'Archived')}>
                    <Archive className="size-5" aria-hidden="true" />
                    Archive
                  </button>
                )}
                <button type="button" className="btn btn-danger" onClick={() => { setAskError(''); setAsk({ kind: 'delete' }) }}>
                  <Trash2 className="size-5" aria-hidden="true" />
                  Delete
                </button>
              </div>
            </fieldset>
            <div className="sticky bottom-0 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-line bg-raised px-4 pt-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] sm:px-6">
              <button type="submit" className="btn btn-main" disabled={!dirty || slugBad || locked}>Save changes</button>
              {error ? <ErrorNote className="min-w-0 flex-1">{error}</ErrorNote> : (
                <p role="status" className="font-semibold text-ok">{dirty ? '' : notice}</p>
              )}
            </div>
          </form>
        </div>
      </div>

      {over && (
        <div className="on-band absolute inset-0 z-10 grid place-items-center p-6">
          <p className="text-3xl font-bold tracking-tight">Drop it to replace this page</p>
        </div>
      )}

      {ask?.kind === 'delete' && (
        <Confirm title="Delete this page?" action="Delete for good" danger busy={busy} error={askError}
          onCancel={() => { if (!busy) setAsk(null) }} onConfirm={() => void remove()}>
          <p className="wrap-anywhere">{title} and its link will be gone. You can't undo this.</p>
        </Confirm>
      )}
      {ask?.kind === 'discard' && (
        <Confirm title="Close without saving?" action="Discard changes" danger onCancel={() => setAsk(null)} onConfirm={onClose}>
          <p>Your changes to this page will be lost.</p>
        </Confirm>
      )}
      {ask?.kind === 'replace' && (
        <Confirm title="Replace this page's content?" action="Replace" onCancel={() => setAsk(null)}
          onConfirm={() => { setAsk(null); void replace({ file: ask.file }, 'Content replaced') }}>
          <p className="wrap-anywhere">
            {ask.file.name} ({formatSize(ask.file.size)}) takes its place. The link, views and settings stay the same. The current
            content can't be recovered.
          </p>
        </Confirm>
      )}
    </Dialog>
  )
}

/** The way back for an expired or archived page. */
function Revive({ page, busy, onRevive }: { page: Page; busy: boolean; onRevive: (change: PagePatch) => void }) {
  const [duration, setDuration] = useState<Duration>('30days')
  const archived = page.status === 'archived'
  const past = isPast(page.expiresAt)
  const Icon = archived ? ArchiveRestore : RotateCcw
  return (
    <section aria-label={archived ? 'Archived' : 'Expired'} className="bg-fill p-4 sm:px-6 min-[56rem]:col-span-2">
      <div className="flex flex-wrap items-end gap-x-8 gap-y-4">
        <div className="min-w-0 flex-1 basis-60">
          <p className="text-lg font-bold">{archived ? 'This page is archived' : expiryWords(page.expiresAt)}</p>
          <p className="text-muted">{archived ? 'Its link is off until you restore it.' : 'The link is off, but the page is still here.'}</p>
        </div>
        {past && <DurationPills legend="Bring it back for" value={duration} onChange={setDuration} />}
        <button
          type="button" className="btn btn-main" disabled={busy}
          onClick={() => onRevive({ ...(archived && { archived: false }), ...(past && { duration }) })}
        >
          <Icon className="size-5" aria-hidden="true" />
          {archived ? 'Restore' : 'Bring it back'}
        </button>
      </div>
    </section>
  )
}
