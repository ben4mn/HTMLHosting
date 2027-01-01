# HTML Hosting

[html.4mn.org](https://html.4mn.org): drop in an HTML file, a ZIP or pasted code and get a link to share.

- Custom or random links, expiry dates, passwords, and a way to replace a page without changing its link
- A JSON API for AI agents (`GET /api/v2` documents itself)
- Uploaded pages run sandboxed, so they can't touch the site that hosts them

React 19, Vite and Tailwind on the front; Node, Express 5 and SQLite behind it.
How it behaves is written down in [docs/SPEC.md](docs/SPEC.md).

## Develop

```bash
cd server && npm install && npm run dev    # API on :3000, signed in automatically
cd client && npm install && npm run dev    # UI, proxied to the API
cd server && npm test
```

## Deploy

On the Debian server, in `~/HTMLHosting`:

```bash
git pull && docker compose up -d --build
```

`.env` holds `API_KEYS`; `data/` holds the database, the uploaded files and the token key. Back up `data/`.
