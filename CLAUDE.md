# HTML Hosting

Read `docs/SPEC.md` first: it is the contract between `client/` and `server/`.

- Management (`/api`) is Ben only, through fleet-auth. `server/src/fleet-auth-client.mjs` is a copy
  from ben4mn/fleet-auth; don't edit it here.
- `/api/v2` is used by agents, including Edward. Don't change its paths, fields or status codes.
- Never add `allow-same-origin` to the page sandbox by default. Uploaded pages share a parent domain
  with every other 4mn.org app.
- The repo is public and `data/` is not: never commit uploads, the database or `.env`.
- Tests: `cd server && npm test`, `cd client && npm test && npm run build`.
- Deploy: Debian `~/HTMLHosting`, `git pull && docker compose up -d --build`, port 3011, tunnel `debian-sites`.
