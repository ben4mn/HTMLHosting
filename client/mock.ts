import type { IncomingMessage, ServerResponse } from 'node:http'
import { randomUUID } from 'node:crypto'
import type { Plugin } from 'vite'
import type { Duration, Page } from './src/types.ts'

// A small in-memory stand-in for server/, for working on the client alone: MOCK=1 npm run dev.
// Force a state with GET /api/__mock/<signedout|error|empty|slow|ok>.

const DAY = 86_400_000
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString()
const SPAN: Record<Duration, number | null> = { '1day': 1, '7days': 7, '30days': 30, '6months': 182, permanent: null }

type Entry = Page & { html: string; archived: boolean }

const sample = (title: string, hue: number) => `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>${title}</title>
  <style>
    body { margin: 0; font: 17px/1.55 Georgia, serif; color: #222; background: hsl(${hue} 45% 96%); }
    header { background: hsl(${hue} 45% 32%); color: #fff; padding: 48px 24px; }
    main { padding: 24px; max-width: 60ch; }
  </style>
</head>
<body>
  <header><h1>${title}</h1></header>
  <main>
    <p>This is a sample page from the mock server.</p>
    <ul><li>First thing</li><li>Second thing</li><li>Third thing</li></ul>
  </main>
</body>
</html>
`

function entry(slug: string, name: string, description: string, over: Partial<Entry> = {}): Entry {
  const html = over.html ?? sample(description || name, (slug.length * 47) % 360)
  return {
    slug, name, description, url: `https://html.4mn.org/${slug}/`, kind: 'html', fileCount: 1,
    size: html.length, views: 0, createdAt: iso(-1), updatedAt: null, expiresAt: iso(29),
    status: 'live', passwordProtected: false, allowStorage: false, viaApi: false, html, archived: false, ...over,
  }
}

const seed = (): Entry[] => [
  entry('port-a-itinerary', 'port-a-itinerary.html', 'Port Aransas trip plan', { views: 42, createdAt: iso(-0.1), expiresAt: iso(6.4), size: 38_200 }),
  entry('3f2a91c0-5b1d-4c6e-9a77-0d1e2f3a4b5c', 'lease-comparison.html', '', { views: 3, createdAt: iso(-1), size: 12_400 }),
  entry('calc-2-review', 'calc-2-review.zip', 'Integration practice with worked answers', { kind: 'zip', fileCount: 14, size: 7_340_000, views: 318, createdAt: iso(-3), expiresAt: null, allowStorage: true }),
  entry('sushi-junai-menu-concept-with-online-ordering-and-private-dining-pages-revision-three-final', 'index.html', 'Third round of the menu concept, with the longer tasting section, private dining and the ordering flow all on one page', { views: 1204, createdAt: iso(-6), expiresAt: iso(160), size: 2_480_000, kind: 'zip', fileCount: 63 }),
  entry('budget-2027', 'budget.html', 'Household budget', { passwordProtected: true, views: 7, createdAt: iso(-9), expiresAt: null, size: 51_000 }),
  entry('b81d4fae-7dec-41d0-a765-00a0c91e6bf6', 'index.html', 'Birthday invite for Hanna', { views: 26, createdAt: iso(-12), expiresAt: iso(0.4), size: 9_800 }),
  entry('standup-notes', 'standup-notes.html', '', { views: 0, createdAt: iso(-15), expiresAt: iso(1.9), viaApi: true, size: 4_100 }),
  entry('mirror-wiring', 'mirror-wiring.html', 'Looking Glass wiring diagram', { passwordProtected: true, allowStorage: true, views: 88, createdAt: iso(-40), expiresAt: null, size: 640_000 }),
  entry('packing-list', 'packing-list.html', 'Packing list', { status: 'expired', views: 15, createdAt: iso(-33), expiresAt: iso(-3), size: 6_200 }),
  entry('9c5b94b1-35ad-49bb-b118-8e8fc24abf80', 'untitled.html', '', { status: 'expired', views: 1, createdAt: iso(-60), expiresAt: iso(-30), size: 1_900 }),
  entry('secret-santa', 'secret-santa.html', 'Gift exchange draw', { archived: true, status: 'archived', views: 54, createdAt: iso(-45), expiresAt: iso(-15), size: 22_000 }),
  entry('old-portfolio', 'portfolio.zip', 'Portfolio from 2024', { archived: true, status: 'archived', kind: 'zip', fileCount: 120, views: 2310, createdAt: iso(-700), expiresAt: null, size: 31_000_000 }),
]

export function mockApi(): Plugin {
  let pages = seed()
  let mode = 'ok'

  const view = ({ html: _html, archived: _archived, ...p }: Entry): Page => p
  const restate = (p: Entry) => {
    p.status = p.archived ? 'archived' : p.expiresAt && Date.parse(p.expiresAt) < Date.now() ? 'expired' : 'live'
  }
  const expiry = (d: Duration) => (SPAN[d] === null ? null : iso(SPAN[d]))

  async function handle(req: IncomingMessage, res: ServerResponse, next: () => void) {
    const url = new URL(req.url ?? '/', 'http://localhost')
    const json = (status: number, body: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(body))
    }
    if (!url.pathname.startsWith('/api/')) {
      const slug = /^\/([a-z0-9_-]+)\/$/.exec(url.pathname)?.[1]
      const page = pages.find((p) => p.slug === slug)
      if (!page) return next()
      res.writeHead(200, { 'Content-Type': 'text/html', 'Content-Security-Policy': 'sandbox allow-scripts allow-forms allow-popups' })
      return res.end(page.html)
    }
    const chunks: Buffer[] = []
    for await (const c of req) chunks.push(c as Buffer)
    const raw = Buffer.concat(chunks)
    const [, , area, rawSlug, sub] = url.pathname.split('/')
    const slug = decodeURIComponent(rawSlug ?? '')

    if (area === '__mock') {
      mode = slug
      pages = slug === 'empty' ? [] : seed()
      return json(200, { mode })
    }
    await new Promise((r) => setTimeout(r, mode === 'slow' ? 4000 : 120))
    if (area === 'me') return json(200, { signedIn: mode !== 'signedout', signInUrl: 'https://auth.4mn.org/sso?rd=https%3A%2F%2Fhtml.4mn.org%2F' })
    if (mode === 'signedout') return json(401, { error: 'Sign in to manage pages.' })
    if (mode === 'error') return json(500, { error: 'The database is not available.' })
    if (req.method !== 'GET' && req.headers['x-requested-with'] !== 'html-hosting') return json(403, { error: 'Missing X-Requested-With.' })

    if (area === 'slug') {
      const taken = pages.some((p) => p.slug === slug)
      return json(200, { available: !taken, reason: taken ? 'That link name is taken.' : null })
    }
    const form = async () =>
      new Response(new Uint8Array(raw), { headers: { 'Content-Type': String(req.headers['content-type']) } }).formData()
    const content = async (f: FormData) => {
      const file = f.get('file')
      if (file instanceof File) {
        const zip = /\.zip$/i.test(file.name)
        const html = zip ? sample(file.name, 200) : await file.text()
        return { html, name: file.name, size: file.size, kind: zip ? ('zip' as const) : ('html' as const), fileCount: zip ? 9 : 1 }
      }
      const html = String(f.get('html') ?? '')
      return { html, name: 'index.html', size: Buffer.byteLength(html), kind: 'html' as const, fileCount: 1 }
    }

    if (area === 'pages' && !slug) {
      if (req.method === 'GET') return json(200, { pages: pages.map(view) })
      const f = await form()
      const wanted = String(f.get('slug') ?? '') || randomUUID()
      if (pages.some((p) => p.slug === wanted)) return json(409, { error: 'That link name is taken.' })
      const c = await content(f)
      const page = entry(wanted, c.name, String(f.get('description') ?? ''), {
        ...c, createdAt: iso(0), expiresAt: expiry((f.get('duration') ?? '30days') as Duration),
        passwordProtected: Boolean(f.get('password')), allowStorage: f.get('allowStorage') === 'true',
      })
      pages.unshift(page)
      return json(201, { page: view(page) })
    }
    const page = pages.find((p) => p.slug === slug)
    if (area !== 'pages' || !page) return json(404, { error: "That page doesn't exist." })
    if (sub === 'source') return json(200, { html: page.html })
    if (sub === 'content') {
      Object.assign(page, await content(await form()), { updatedAt: iso(0) })
      return json(200, { page: view(page) })
    }
    if (req.method === 'DELETE') {
      pages = pages.filter((p) => p !== page)
      return json(200, { ok: true })
    }
    if (req.method === 'PATCH') {
      const patch = JSON.parse(raw.toString()) as Record<string, unknown>
      if (typeof patch.slug === 'string' && patch.slug !== page.slug) {
        if (pages.some((p) => p.slug === patch.slug)) return json(409, { error: 'That link name is taken.' })
        page.slug = patch.slug
        page.url = `https://html.4mn.org/${patch.slug}/`
      }
      if (typeof patch.description === 'string') page.description = patch.description
      if (patch.duration) page.expiresAt = expiry(patch.duration as Duration)
      if ('password' in patch) page.passwordProtected = patch.password !== null
      if (typeof patch.allowStorage === 'boolean') page.allowStorage = patch.allowStorage
      if (typeof patch.archived === 'boolean') page.archived = patch.archived
      restate(page)
      return json(200, { page: view(page) })
    }
    json(405, { error: 'Not supported.' })
  }

  // A cancelled upload ends its request early; that must not take the dev server down.
  const answer = (req: IncomingMessage, res: ServerResponse, next: () => void) =>
    void handle(req, res, next).catch(() => res.destroy())

  const CSP =
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; font-src 'self'; img-src 'self' data: blob:; frame-src 'self'; connect-src 'self'"
  return {
    name: 'mock-api',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use(answer)
    },
    configurePreviewServer(server) {
      // The built app runs under the real server's CSP here.
      server.middlewares.use((req, res, next) => {
        res.setHeader('Content-Security-Policy', CSP)
        answer(req, res, next)
      })
    },
  }
}
