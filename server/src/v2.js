// /api/v2: the API-key interface agents use. Paths, fields and status codes are v2's; keep them.
import express, { Router } from 'express';
import { rateLimit } from 'express-rate-limit';
import bcrypt from 'bcryptjs';
import { clientIp, findApiKey, hashApiKey } from './auth.js';
import { MAX_HTML, MAX_ZIP, UserError, expiryFor, isExpired, isReservedSlug, isValidSlug, looksLikeDocument } from './rules.js';
import { discovery } from './v2-discovery.js';

const fail = (message, status = 400) => {
  throw new UserError(message, status);
};

function contentFrom({ html, zip } = {}) {
  if (!html && !zip) fail('Missing required field: html (string) or zip (base64 string)');
  if (html && zip) fail('Provide either html or zip, not both');
  if (html) {
    if (typeof html !== 'string') fail('html must be a string');
    if (!looksLikeDocument(html)) fail('Invalid HTML content. Must contain valid HTML structure.');
    const buffer = Buffer.from(html, 'utf8');
    if (buffer.length > MAX_HTML) fail('HTML content exceeds 10MB limit');
    return { html: buffer };
  }
  if (typeof zip !== 'string') fail('zip must be a base64-encoded string');
  const buffer = Buffer.from(zip, 'base64');
  if (buffer.length > MAX_ZIP) fail('ZIP file exceeds 50MB limit');
  return { zip: buffer };
}

const hashPassword = (password) => {
  if (password === undefined || password === null || password === '') return null;
  if (typeof password !== 'string') fail('password must be a string');
  return password.trim() ? bcrypt.hash(password.trim(), 12) : null;
};

export function agentApi(config, store) {
  const router = Router();
  const urlOf = (slug) => `${config.baseUrl}/${slug}/`;

  router.get('/', (req, res) => res.json(discovery(config)));

  router.use((req, res, next) => {
    const { given, valid, key } = findApiKey(req, config.apiKeys);
    if (!given) fail('API key required. Use X-API-Key header or Authorization: Bearer <key>', 401);
    if (!config.apiKeys.length) fail('API not configured. Set API_KEYS environment variable.', 503);
    if (!valid) fail('Invalid API key', 403);
    req.apiKeyHash = hashApiKey(key);
    next();
  });
  router.use(rateLimit({
    windowMs: config.apiRateWindow,
    limit: config.apiRateLimit,
    keyGenerator: (req) => req.apiKeyHash,
    message: { success: false, error: 'Rate limit exceeded. Try again later.' },
    standardHeaders: true,
    legacyHeaders: false,
  }));
  router.use(express.json({ limit: '70mb' })); // a 50 MB ZIP in base64

  const find = (req) => store.get(req.params.slug) || fail('File not found', 404);
  const findOwned = (req) => {
    const row = find(req);
    // Pages from the web UI have no key and any key may change them.
    if (row.api_key_hash && row.api_key_hash !== req.apiKeyHash) fail('Not authorized to modify this file', 403);
    return row;
  };
  const summary = (row) => ({
    success: true,
    id: row.id,
    slug: row.slug,
    url: urlOf(row.slug),
    size: row.file_size,
    expiresAt: row.expiry_time,
    permanent: row.expiry_time === null,
    passwordProtected: !!row.password_hash,
    uploadType: row.upload_type,
    fileCount: row.file_count,
  });

  router.post('/upload', async (req, res) => {
    const body = req.body || {};
    const content = contentFrom(body);
    const slug = typeof body.slug === 'string' ? body.slug.trim().toLowerCase() : '';
    if (slug) {
      if (!isValidSlug(slug)) fail('Invalid slug format. Use only letters, numbers, hyphens, and underscores (max 100 chars)');
      if (isReservedSlug(slug)) fail('This slug is reserved. Choose a different one.');
      if (store.get(slug)) fail('Slug already exists. Choose a different one or use PUT to update.', 409);
    }
    const row = await store.create({
      slug: slug || null,
      name: `api-upload${slug ? `-${slug}` : ''}.${content.zip ? 'zip' : 'html'}`,
      content,
      description: typeof body.description === 'string' ? body.description : '',
      expiry: expiryFor(body.duration || '30days'),
      passwordHash: await hashPassword(body.password),
      apiKeyHash: req.apiKeyHash,
      ip: clientIp(req),
      userAgent: req.headers['user-agent'] || 'API Client',
    });
    res.status(201).json(summary(row));
  });

  router.put('/upload/:slug', async (req, res) => {
    const row = findOwned(req);
    const body = req.body || {};
    const content = contentFrom(body);
    const fields = {};
    if (typeof body.description === 'string') fields.description = body.description;
    if (body.duration) fields.expiry_time = expiryFor(body.duration);
    if (body.password !== undefined) fields.password_hash = await hashPassword(body.password);
    res.json(summary(await store.replace(row.slug, content, fields)));
  });

  router.get('/file/:slug', (req, res) => {
    const row = find(req);
    res.json({
      success: true,
      file: {
        id: row.id,
        slug: row.slug,
        url: urlOf(row.slug),
        originalName: row.original_name,
        description: row.description,
        size: row.file_size,
        uploadTime: row.upload_time,
        expiryTime: row.expiry_time,
        permanent: row.expiry_time === null,
        expired: isExpired(row),
        accessCount: row.access_count,
        archived: !!row.archived,
        passwordProtected: !!row.password_hash,
        isOwner: row.api_key_hash === req.apiKeyHash,
      },
    });
  });

  router.delete('/file/:slug', (req, res) => {
    store.remove(findOwned(req));
    res.json({ success: true, message: 'File deleted successfully' });
  });

  router.get('/check-slug/:slug', (req, res) => {
    const reason = store.slugProblem(req.params.slug);
    res.json({ available: !reason, reason });
  });

  router.use((req, res) => res.status(404).json({ success: false, error: 'Not found' }));
  router.use((err, req, res, next) => {
    const status = err.status >= 400 && err.status < 500 || err instanceof UserError ? err.status : 500;
    if (status === 500) console.error('API v2 error:', err);
    res.status(status).json({ success: false, error: status === 500 ? 'Something went wrong on the server' : err.message });
  });
  return router;
}
