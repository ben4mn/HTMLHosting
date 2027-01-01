import type { Content, Me, Page, PagePatch } from './types.ts'

export class ApiError extends Error {
  status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

const OFFLINE = "Couldn't reach the server. Check your connection and try again."
const HEADERS = { 'X-Requested-With': 'html-hosting' }

let onSignedOut = () => {}
/** Called whenever a request comes back 401. */
export function whenSignedOut(fn: () => void) {
  onSignedOut = fn
}

function failure(status: number, body: unknown): ApiError {
  if (status === 401) onSignedOut()
  const said =
    typeof body === 'object' && body !== null && 'error' in body && typeof body.error === 'string'
      ? body.error
      : null
  if (said) return new ApiError(status, said)
  if (status === 413) return new ApiError(status, 'That file is too big.')
  return new ApiError(status, `The server had a problem (error ${status}). Try again.`)
}

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
  let res: Response
  try {
    res = await fetch(path, { ...init, headers: { ...HEADERS, ...init.headers } })
  } catch (e) {
    if (e instanceof DOMException && e.name === 'AbortError') throw e
    throw new ApiError(0, OFFLINE)
  }
  const body: unknown = await res.json().catch(() => null)
  if (!res.ok || body === null) throw failure(res.status, body)
  return body as T
}

const at = (slug: string) => `/api/pages/${encodeURIComponent(slug)}`

export const getMe = () => request<Me>('/api/me', { cache: 'no-store' })

export const listPages = async () =>
  (await request<{ pages: Page[] }>('/api/pages', { cache: 'no-store' })).pages

export const patchPage = async (slug: string, patch: PagePatch) =>
  (
    await request<{ page: Page }>(at(slug), {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(patch),
    })
  ).page

export const getSource = async (slug: string) =>
  (await request<{ html: string }>(`${at(slug)}/source`, { cache: 'no-store' })).html

export const deletePage = (slug: string) => request<{ ok: true }>(at(slug), { method: 'DELETE' })

export const checkSlug = (slug: string, signal: AbortSignal) =>
  request<{ available: boolean; reason: string | null }>(`/api/slug/${encodeURIComponent(slug)}`, { signal })

export type UploadOptions = { onProgress: (fraction: number) => void; signal: AbortSignal }

/** XHR, because fetch can't report upload progress. */
function upload(method: 'POST' | 'PUT', path: string, form: FormData, opts: UploadOptions): Promise<Page> {
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest()
    xhr.open(method, path)
    xhr.responseType = 'json'
    for (const [k, v] of Object.entries(HEADERS)) xhr.setRequestHeader(k, v)
    xhr.upload.onprogress = (e) => {
      if (e.lengthComputable) opts.onProgress(e.loaded / e.total)
    }
    xhr.onload = () => {
      const body = xhr.response as { page?: Page } | null
      if (xhr.status >= 200 && xhr.status < 300 && body?.page) resolve(body.page)
      else reject(failure(xhr.status, body))
    }
    xhr.onerror = () => reject(new ApiError(0, OFFLINE))
    xhr.onabort = () => reject(new DOMException('Cancelled', 'AbortError'))
    opts.signal.addEventListener('abort', () => xhr.abort(), { once: true })
    xhr.send(form)
  })
}

function contentForm(content: Content): FormData {
  const form = new FormData()
  if ('file' in content) form.append('file', content.file)
  else form.append('html', content.html)
  return form
}

export function createPage(content: Content, fields: Record<string, string>, opts: UploadOptions) {
  const form = new FormData()
  // Text fields first, so the server has them before it starts on the file.
  for (const [k, v] of Object.entries(fields)) if (v) form.append(k, v)
  for (const [k, v] of contentForm(content)) form.append(k, v)
  return upload('POST', '/api/pages', form, opts)
}

export const replaceContent = (slug: string, content: Content, opts: UploadOptions) =>
  upload('PUT', `${at(slug)}/content`, contentForm(content), opts)

export const isAbort = (e: unknown) => e instanceof DOMException && e.name === 'AbortError'

export const message = (e: unknown) => (e instanceof Error ? e.message : 'Something went wrong. Try again.')
