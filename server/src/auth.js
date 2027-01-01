import { createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { readFleetCookie, verifyFleetToken } from './fleet-auth-client.mjs';

export const isBen = (req, config) =>
  config.devAuth || verifyFleetToken(readFleetCookie(req.headers.cookie), { aud: config.host }) !== null;

export const clientIp = (req) => req.headers['cf-connecting-ip'] || req.ip || 'unknown';

const sha256 = (value) => createHash('sha256').update(value).digest();
export const hashApiKey = (key) => sha256(key).toString('hex');

export function findApiKey(req, keys) {
  const bearer = /^bearer\s+(\S+)$/i.exec(req.headers.authorization || '');
  const given = req.headers['x-api-key'] || bearer?.[1];
  if (!given) return { given: false, valid: false };
  return { given: true, valid: keys.some((k) => timingSafeEqual(sha256(k), sha256(given))), key: given };
}

/**
 * Access tokens that ride in the page path. kind: "u" unlocked with the password, "p" Ben's preview.
 * They name the page and its current password, so changing either one ends them.
 */
export function createPageTokens(secret) {
  const sign = (row, kind, exp) =>
    createHmac('sha256', secret).update([row.slug, kind, exp, row.password_hash || ''].join('\n')).digest('base64url');
  return {
    make(row, kind, ttlSeconds) {
      const exp = Math.floor(Date.now() / 1000) + ttlSeconds;
      return `${kind}.${exp}.${sign(row, kind, exp)}`;
    },
    check(row, token) {
      const [kind, exp, sig] = token.split('.');
      if (!['u', 'p'].includes(kind) || !sig || !(Number(exp) > Date.now() / 1000)) return null;
      const want = Buffer.from(sign(row, kind, exp));
      const got = Buffer.from(sig);
      return want.length === got.length && timingSafeEqual(want, got) ? kind : null;
    },
  };
}
