# HTML Hosting v3

`html.4mn.org`: drop in an HTML file, a ZIP or pasted code and get a link. Ben signs in with
fleet-auth (Face ID) to manage pages; anyone with a link can view one.

Layout: `server/` (Node 24, Express 5, better-sqlite3, ESM JavaScript, Vitest) and `client/`
(React 19, Vite, Tailwind v4, TypeScript). The server serves `client/dist`. Vite assets go under
`/_app/` (`build.assetsDir = "_app"`), so they can never collide with a page slug.

## Management API (`/api`, JSON, same origin)

Everything except `GET /api/me` needs Ben's session and answers 401 `{error}` without it.
Errors are always `{ "error": "human sentence" }`. Writes need the header `X-Requested-With: html-hosting`.

`GET /api/me` -> `{ signedIn: boolean, signInUrl: string }`

Page object:
```ts
type Page = {
  slug: string; url: string; name: string; description: string;
  kind: 'html' | 'zip'; fileCount: number; size: number; views: number;
  createdAt: string; updatedAt: string | null;   // ISO UTC
  expiresAt: string | null;                      // null = permanent
  status: 'live' | 'expired' | 'archived';
  passwordProtected: boolean;
  allowStorage: boolean;                          // see "Serving pages"
  viaApi: boolean;
}
```
- `GET /api/pages` -> `{ pages: Page[] }` newest first, all of them (filter and search client-side)
- `POST /api/pages` multipart: `file` (.html/.htm/.zip) OR text field `html`; optional `slug`,
  `description`, `name`, `duration`, `password`, `allowStorage` ("true") -> 201 `{ page }`; 409 if the slug is taken
- `PATCH /api/pages/:slug` JSON, any of `slug`, `description`, `duration`, `password` (null removes),
  `allowStorage`, `archived` -> `{ page }`
- `PUT /api/pages/:slug/content` multipart `file` or `html`: replaces content, keeps link, views and settings -> `{ page }`
- `GET /api/pages/:slug/source` -> `{ html }` the index.html text
- `DELETE /api/pages/:slug` -> `{ ok: true }` permanent
- `GET /api/slug/:slug` -> `{ available: boolean, reason: string | null }`

`duration`: `1day | 7days | 30days | 6months | permanent` (default 30days). In PATCH it counts from now.
Limits: HTML 10 MB, ZIP 50 MB (also 50 MB extracted). Slugs: `[a-zA-Z0-9_-]{1,100}`, lowercased.

Sign in: link to `signInUrl`. Sign out happens at https://auth.4mn.org.

## Agent API (`/api/v2`, API key)

Unchanged from v2: same paths, fields and status codes. `GET /api/v2` documents itself.

## Serving pages

- `/:slug` -> 301 `/:slug/`; `/:slug/` is the index; `/:slug/path` is an asset.
- Pages are sent with a CSP `sandbox` that omits `allow-same-origin`, so an uploaded page runs in
  its own opaque origin and can't act as Ben on html.4mn.org or any other 4mn.org app.
  `allowStorage` lifts that for one page that Ben trusts and that needs localStorage.
- Password pages: a prompt at `/:slug/`, then a signed 12-hour path token (`/:slug/~token/`), since
  sandboxed pages send no cookies with their assets.
- Ben's preview: the management UI may frame `/:slug/?preview=1`, which doesn't count as a view
  and skips the password prompt and archived/expired states for a signed-in Ben.
- `html.zyroi.com` page links 301 to the same path here; its `/api/v2` keeps working.
