// /api: what the web UI uses. Ben only.
import fs from 'node:fs';
import path from 'node:path';
import express, { Router } from 'express';
import multer from 'multer';
import bcrypt from 'bcryptjs';
import { isBen, clientIp } from './auth.js';
import { ssoUrl } from './fleet-auth-client.mjs';
import { DURATIONS, MAX_ZIP, UserError, expiryFor, isExpired, looksLikeHtml } from './rules.js';

const utc = (sqlTime) => (/[TZ]/.test(sqlTime) ? sqlTime : `${sqlTime.replace(' ', 'T')}Z`);

const toPage = (row, baseUrl) => ({
  slug: row.slug,
  url: `${baseUrl}/${row.slug}/`,
  name: row.original_name,
  description: row.description || '',
  kind: row.upload_type === 'zip' ? 'zip' : 'html',
  fileCount: row.file_count,
  size: row.file_size,
  views: row.access_count,
  createdAt: utc(row.upload_time),
  updatedAt: row.updated_at,
  expiresAt: row.expiry_time,
  status: row.archived ? 'archived' : isExpired(row) ? 'expired' : 'live',
  passwordProtected: !!row.password_hash,
  allowStorage: !!row.allow_storage,
  viaApi: !!row.api_key_hash,
});

const text = (value, max) => (typeof value === 'string' ? value.trim().slice(0, max) : '');

async function hashPassword(value) {
  if (typeof value !== 'string' || !value.trim()) return null;
  const password = value.trim();
  if (Buffer.byteLength(password) > 72) throw new UserError('Passwords can be up to 72 characters');
  return bcrypt.hash(password, 12);
}

function checkDuration(value) {
  if (!DURATIONS.includes(value)) throw new UserError('Unknown expiry');
  return expiryFor(value);
}

function contentFrom(req) {
  const { file } = req;
  if (file && /\.zip$/i.test(file.originalname)) return { zip: file.buffer };
  if (file && !/\.html?$/i.test(file.originalname)) throw new UserError('Use an .html, .htm or .zip file');
  const html = file ? file.buffer : Buffer.from(req.body?.html || '', 'utf8');
  if (!html.length) throw new UserError('Add a file or some HTML');
  if (!looksLikeHtml(html.toString('latin1'))) throw new UserError("That doesn't look like HTML");
  return { html };
}

function titleOf({ html }) {
  const title = html && /<title[^>]*>([^<]{1,200})/i.exec(html.toString('utf8'))?.[1];
  return title ? title.replace(/\s+/g, ' ').trim() : '';
}

export function manageApi(config, store) {
  const router = Router();
  const upload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: MAX_ZIP, files: 1, fieldSize: 11 * 1024 * 1024 },
  }).single('file');

  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    next();
  });

  router.get('/me', (req, res) => {
    res.json({ signedIn: isBen(req, config), signInUrl: ssoUrl(`${config.baseUrl}/`) });
  });

  router.use((req, res, next) => {
    if (!isBen(req, config)) return res.status(401).json({ error: 'Sign in to manage pages' });
    if (!['GET', 'HEAD'].includes(req.method)) {
      const { origin } = req.headers;
      const sameOrigin = !origin || origin === config.baseUrl || config.devAuth;
      if (!sameOrigin || req.headers['x-requested-with'] !== 'html-hosting') {
        return res.status(403).json({ error: 'Request blocked' });
      }
    }
    next();
  });
  router.use(express.json({ limit: '100kb' }));

  const find = (req) => {
    const row = store.get(req.params.slug);
    if (!row) throw new UserError('Page not found', 404);
    return row;
  };
  const send = (res, row, status = 200) => res.status(status).json({ page: toPage(row, config.baseUrl) });

  function checkSlug(value) {
    const slug = text(value, 200).toLowerCase();
    const problem = store.slugProblem(slug);
    if (problem === 'Already taken') throw new UserError('That link is already taken', 409);
    if (problem === 'Reserved') throw new UserError('That link is reserved');
    if (problem) throw new UserError('Links can use letters, numbers, hyphens and underscores');
    return slug;
  }

  router.get('/pages', (req, res) => {
    res.json({ pages: store.all().map((row) => toPage(row, config.baseUrl)) });
  });

  router.post('/pages', upload, async (req, res) => {
    const body = req.body || {};
    const content = contentFrom(req);
    const slug = text(body.slug, 200) ? checkSlug(body.slug) : null;
    // Multer hands over latin1 file names.
    const fileName = req.file && Buffer.from(req.file.originalname, 'latin1').toString('utf8');
    const row = await store.create({
      slug,
      name: text(body.name, 200) || fileName || titleOf(content) || 'Pasted page',
      content,
      description: text(body.description, 500),
      expiry: checkDuration(body.duration || '30days'),
      passwordHash: await hashPassword(body.password),
      allowStorage: body.allowStorage === 'true' ? 1 : 0,
      ip: clientIp(req),
      userAgent: req.headers['user-agent'] || '',
    });
    send(res, row, 201);
  });

  router.patch('/pages/:slug', async (req, res) => {
    const row = find(req);
    const body = req.body || {};
    const fields = {};
    if (body.slug !== undefined && text(body.slug, 200).toLowerCase() !== row.slug) fields.slug = checkSlug(body.slug);
    if (body.description !== undefined) fields.description = text(body.description, 500);
    if (body.duration !== undefined) fields.expiry_time = checkDuration(body.duration);
    if (body.password !== undefined) fields.password_hash = await hashPassword(body.password);
    if (body.allowStorage !== undefined) fields.allow_storage = body.allowStorage ? 1 : 0;
    if (body.archived !== undefined) fields.archived = body.archived ? 1 : 0;
    store.setFields(row.slug, fields);
    send(res, store.get(fields.slug || row.slug));
  });

  router.put('/pages/:slug/content', upload, async (req, res) => {
    const row = find(req);
    send(res, await store.replace(row.slug, contentFrom(req)));
  });

  router.get('/pages/:slug/source', (req, res) => {
    const file = path.join(store.dirFor(find(req).id), 'index.html');
    if (!fs.existsSync(file)) throw new UserError("This page's file is missing", 404);
    res.json({ html: fs.readFileSync(file, 'utf8') });
  });

  router.delete('/pages/:slug', (req, res) => {
    store.remove(find(req));
    res.json({ ok: true });
  });

  router.get('/slug/:slug', (req, res) => {
    const reason = store.slugProblem(req.params.slug);
    res.json({ available: !reason, reason });
  });

  router.use((req, res) => res.status(404).json({ error: 'Not found' }));

  router.use((err, req, res, next) => {
    if (err instanceof UserError) return res.status(err.status).json({ error: err.message });
    if (err.code === 'LIMIT_FILE_SIZE') return res.status(413).json({ error: 'Files can be up to 50 MB' });
    if (err.code === 'LIMIT_FIELD_VALUE') return res.status(413).json({ error: 'HTML can be up to 10 MB' });
    if (err instanceof multer.MulterError || (err.status >= 400 && err.status < 500)) {
      return res.status(400).json({ error: "That request couldn't be read" });
    }
    console.error('API error:', err);
    res.status(500).json({ error: 'Something went wrong on the server' });
  });
  return router;
}
