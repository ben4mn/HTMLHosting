// Slugs, durations and the other small rules both APIs share.
import { randomInt } from 'node:crypto';
import bcrypt from 'bcryptjs';

export class UserError extends Error {
  constructor(message, status = 400) {
    super(message);
    this.status = status;
  }
}

export const MAX_HTML = 10 * 1024 * 1024;
export const MAX_ZIP = 50 * 1024 * 1024;

const RESERVED = new Set([
  'api', 'health', 'list', 'admin', 'static', 'assets', 'css', 'js', 'images', '_app', '__fleet-auth',
]);

export const isValidSlug = (slug) => typeof slug === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(slug);
export const isReservedSlug = (slug) => RESERVED.has(slug.toLowerCase());

export function randomSlug() {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  return Array.from({ length: 8 }, () => chars[randomInt(chars.length)]).join('');
}

export const DURATIONS = ['1day', '7days', '30days', '6months', 'permanent'];

export function expiryFor(duration, now = new Date()) {
  if (duration === 'permanent') return null;
  const d = new Date(now);
  if (duration === '6months') d.setMonth(d.getMonth() + 6);
  else d.setDate(d.getDate() + (duration === '1day' ? 1 : duration === '7days' ? 7 : 30));
  return d.toISOString();
}

export const isExpired = (row) => row.expiry_time !== null && new Date(row.expiry_time) <= new Date();

/** null (or '') means no password. Anything else unusable is refused, never read as "remove it". */
export async function hashPassword(value) {
  if (value === undefined || value === null || value === '') return null;
  const password = typeof value === 'string' ? value.trim() : '';
  if (!password) throw new UserError("The password can't be blank");
  if (Buffer.byteLength(password) > 72) throw new UserError('Passwords can be up to 72 characters');
  return bcrypt.hash(password, 12);
}

/** v2's check: a whole document, not a fragment. */
export const looksLikeDocument = (html) => /<html|<!doctype/i.test(html);
/** The web UI also takes fragments, but not plain text. */
export const looksLikeHtml = (html) => /<[a-z!]/i.test(html);
