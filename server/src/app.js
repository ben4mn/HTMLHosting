import path from 'node:path';
import express from 'express';
import helmet from 'helmet';
import { createPageTokens } from './auth.js';
import { consumeTicket } from './fleet-auth-client.mjs';
import { manageApi } from './manage.js';
import { servePages } from './serve.js';
import { agentApi } from './v2.js';

export function createApp({ config, store, secret }) {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);

  app.get('/health', (req, res) => res.json({ status: 'healthy', timestamp: new Date().toISOString() }));

  // Links shared on the old domain keep working. Its agent API answers in place, since not every
  // client follows redirects on a POST.
  app.use((req, res, next) => {
    if (!config.oldHosts.includes(req.hostname?.toLowerCase()) || /^\/api\/v2(\/|$)/.test(req.path)) return next();
    res.redirect(['GET', 'HEAD'].includes(req.method) ? 301 : 308, config.baseUrl + req.originalUrl);
  });

  app.use('/api/v2', agentApi(config, store));
  app.use('/api', manageApi(config, store));

  app.get('/__fleet-auth/callback', (req, res) => {
    // The shared fa cookie is the session, so the ticket only has to be used up.
    consumeTicket(String(req.query.ticket || ''), config.host);
    const target = URL.parse(String(req.query.return || '/'), config.baseUrl);
    res.redirect(302, target?.origin === config.baseUrl ? target.pathname.replace(/^\/+/, '/') + target.search : '/');
  });

  const ui = helmet({
    contentSecurityPolicy: {
      useDefaults: false,
      directives: {
        defaultSrc: ["'self'"],
        styleSrc: ["'self'", "'unsafe-inline'"],
        imgSrc: ["'self'", 'data:', 'blob:'],
        objectSrc: ["'none'"],
        baseUri: ["'none'"],
        formAction: ["'self'"],
        frameAncestors: ["'none'"],
      },
    },
  });
  app.get('/list', (req, res) => res.redirect(301, '/'));
  app.get('/', ui, (req, res) => {
    res.set('Cache-Control', 'no-cache').sendFile('index.html', { root: config.clientDir, cacheControl: false });
  });
  app.use('/_app', ui, express.static(path.join(config.clientDir, '_app'), { maxAge: '1h', index: false }));
  app.get('/favicon.ico', (req, res) => res.redirect(302, '/_app/favicon.svg'));

  app.use(servePages(config, store, createPageTokens(secret)));

  app.use((err, req, res, next) => {
    const status = err.status >= 400 && err.status < 500 ? err.status : 500;
    if (status === 500) console.error('Error:', err);
    if (res.headersSent) return next(err);
    res.status(status).type('text').send(status === 500 ? 'Something went wrong' : 'Bad request');
  });
  return app;
}
