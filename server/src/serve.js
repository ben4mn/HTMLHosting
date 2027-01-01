// Public side: /:slug/ and everything under it.
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import { ipKeyGenerator, rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { clientIp, isBen } from './auth.js';
import { isExpired } from './rules.js';
import { injectShim } from './shim.js';
import { errorPage, passwordPage } from './screens.js';

const UNLOCK_SECONDS = 12 * 60 * 60;
const PREVIEW_SECONDS = 60 * 60;

// No allow-same-origin: an uploaded page gets its own opaque origin, so its scripts can't use
// Ben's sign-in on this site or on any other 4mn.org app.
const SANDBOX =
  'sandbox allow-scripts allow-forms allow-popups allow-popups-to-escape-sandbox allow-modals allow-downloads ' +
  'allow-pointer-lock allow-top-navigation-by-user-activation';
// frame-ancestors only works unsandboxed: 'self' never matches a sandboxed page framing its own files.
const TRUSTED_CSP = "object-src 'none'; frame-ancestors 'self'";

/** Missing, or a name no file could have. */
function statOrNull(file) {
  try {
    return fs.statSync(file);
  } catch {
    return null;
  }
}

export function servePages(config, store, tokens) {
  const router = Router();
  const attempts = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 10,
    skipSuccessfulRequests: true,
    keyGenerator: (req) => `${ipKeyGenerator(clientIp(req))}:${req.params.slug.toLowerCase()}`,
    validate: false,
    handler: (req, res) => errorPage(res, 429, 'Too many tries', 'Wait 15 minutes, then try the password again.'),
  });
  const notFound = (res) => errorPage(res, 404, 'Page not found', 'Check the link, or ask whoever sent it to you.');

  function sendFile(req, res, row, rest, { isPreview = false, isPrivate = false } = {}) {
    const dir = store.dirFor(row.id);
    const file = path.resolve(dir, rest || 'index.html');
    if (!file.startsWith(dir + path.sep) || rest.split('/').some((p) => p.startsWith('.'))) return notFound(res);
    const stat = statOrNull(file);
    if (stat?.isDirectory()) {
      if (!fs.existsSync(path.join(file, 'index.html'))) return notFound(res);
      if (!rest.endsWith('/')) return res.redirect(302, `${path.posix.basename(rest)}/`);
      return sendFile(req, res, row, `${rest}index.html`, { isPreview, isPrivate });
    }
    if (!stat) return notFound(res);

    const ext = path.extname(file).toLowerCase();
    const sandboxed = isPreview || !row.allow_storage;
    res.set({
      'Cache-Control': isPrivate ? 'private, no-cache' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      // Sandboxed pages have a null origin, so their own modules, fonts and fetches need this.
      'Access-Control-Allow-Origin': '*',
      'Cross-Origin-Resource-Policy': 'cross-origin',
    });
    if (isPrivate) res.set({ 'Referrer-Policy': 'no-referrer', 'X-Robots-Tag': 'noindex' });
    // Chrome won't open a PDF in a sandbox, and a PDF can't script the site anyway.
    if (ext !== '.pdf') res.set('Content-Security-Policy', sandboxed ? `${SANDBOX}; object-src 'none'` : TRUSTED_CSP);

    if (ext === '.html' || ext === '.htm') {
      const html = fs.readFileSync(file);
      return res.type('html').send(sandboxed ? injectShim(html) : html);
    }
    res.sendFile(path.relative(dir, file), { root: dir, cacheControl: false });
  }

  router.get('/:slug', (req, res, next) => {
    // Express matches /x and /x/ alike; the slash matters for relative links.
    if (req.path.endsWith('/')) return next();
    const row = store.get(req.params.slug);
    if (!row) return notFound(res);
    const query = req.originalUrl.slice(req.path.length);
    res.redirect(301, `/${row.slug}/${query}`);
  });

  router.post('/:slug/~unlock', attempts, express.urlencoded({ extended: false, limit: '10kb' }), async (req, res) => {
    const row = store.get(req.params.slug);
    if (!row || row.archived || isExpired(row)) return notFound(res);
    const password = typeof req.body?.password === 'string' ? req.body.password.trim() : '';
    if (row.password_hash && !(await bcrypt.compare(password, row.password_hash))) {
      return passwordPage(res.status(401), row, true);
    }
    store.countView(row.id);
    res.redirect(303, `/${row.slug}/~${tokens.make(row, 'u', UNLOCK_SECONDS)}/`);
  });

  router.get(['/:slug/', '/:slug/*rest'], (req, res) => {
    const row = store.get(req.params.slug);
    if (!row) return notFound(res);
    let rest = (req.params.rest || []).join('/');

    if (!rest && req.query.preview === '1' && isBen(req, config)) {
      res.set('Cache-Control', 'no-store');
      return res.redirect(302, `/${row.slug}/~${tokens.make(row, 'p', PREVIEW_SECONDS)}/`);
    }

    let access = null;
    const ticket = /^~([up]\.\d+\.[\w-]{43})(?:\/(.*))?$/s.exec(rest);
    if (ticket) {
      access = tokens.check(row, ticket[1]);
      if (!access) return res.redirect(302, `/${row.slug}/`);
      rest = ticket[2] || '';
    }
    if (access !== 'p') {
      if (row.archived) return errorPage(res, 410, 'Page archived', 'This page has been taken down.');
      if (isExpired(row)) return errorPage(res, 410, 'Page expired', 'This link was temporary and has run out.');
      if (row.password_hash && !access) return passwordPage(res, row, false);
    }
    if (!rest && !access && req.method === 'GET') store.countView(row.id);
    sendFile(req, res, row, rest, { isPreview: access === 'p', isPrivate: !!access });
  });

  router.use((req, res) => notFound(res));
  return router;
}
