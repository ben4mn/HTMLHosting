import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';

const list = (value) => (value || '').split(',').map((s) => s.trim()).filter(Boolean);

export function loadConfig(env = process.env) {
  const dataDir = path.resolve(env.DATA_DIR || './data');
  const baseUrl = (env.BASE_URL || 'http://localhost:3000').replace(/\/$/, '');
  return {
    port: Number(env.PORT) || 3000,
    baseUrl,
    host: new URL(baseUrl).hostname,
    oldHosts: list(env.OLD_HOSTS).map((h) => h.toLowerCase()),
    apiKeys: list(env.API_KEYS),
    apiRateLimit: Number(env.API_RATE_LIMIT) || 100,
    apiRateWindow: Number(env.API_RATE_WINDOW) || 15 * 60 * 1000,
    dbPath: path.join(dataDir, 'database', 'hosting.db'),
    uploadsDir: path.join(dataDir, 'uploads'),
    secretPath: path.join(dataDir, 'secret.key'),
    clientDir: path.resolve(env.CLIENT_DIR || path.join(import.meta.dirname, '../../client/dist')),
    // Local development only: treat every request as Ben.
    devAuth: env.DEV_AUTH === '1' && env.NODE_ENV !== 'production',
  };
}

/** Random key that signs page access tokens; made on first start and kept with the data. */
export function loadSecret(file) {
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, randomBytes(32).toString('hex'), { mode: 0o600 });
  }
  return fs.readFileSync(file, 'utf8').trim();
}
