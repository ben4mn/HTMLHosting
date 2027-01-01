import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { generateKeyPairSync, sign } from 'node:crypto';
import AdmZip from 'adm-zip';
import request from 'supertest';
import { beforeAll, beforeEach, expect, test } from 'vitest';

import { injectShim } from '../src/shim.js';

const keys = generateKeyPairSync('ed25519');
process.env.FLEET_AUTH_PUBKEY = keys.publicKey.export({ format: 'jwk' }).x;

const BASE = 'https://html.4mn.org';
const DOC = '<!doctype html><html><head><title>My page</title></head><body>hi</body></html>';
let createApp, loadConfig, openDb, createStore;
let app, store, ben;

function cookie(overrides = {}) {
  const payload = Buffer.from(JSON.stringify({ v: 1, sub: 'ben', exp: Date.now() / 1000 + 600 | 0, aud: '*.4mn.org', ...overrides })).toString('base64url');
  return `fa=fa1.${payload}.${sign(null, Buffer.from(`fa1.${payload}`), keys.privateKey).toString('base64url')}`;
}
const zipOf = (files) => {
  const zip = new AdmZip();
  for (const [name, body] of Object.entries(files)) zip.addFile(name, Buffer.from(body));
  return zip.toBuffer();
};

beforeAll(async () => {
  ({ createApp } = await import('../src/app.js'));
  ({ loadConfig } = await import('../src/config.js'));
  ({ openDb } = await import('../src/db.js'));
  ({ createStore } = await import('../src/store.js'));
});

beforeEach(() => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'html-hosting-'));
  const config = loadConfig({ DATA_DIR: dir, BASE_URL: BASE, OLD_HOSTS: 'html.zyroi.com', API_KEYS: 'key-one,key-two', CLIENT_DIR: dir });
  store = createStore(openDb(config.dbPath), config.uploadsDir);
  app = createApp({ config, store, secret: 'test' });
  const as = (method) => (url) => request(app)[method](url).set('Cookie', cookie()).set('X-Requested-With', 'html-hosting');
  ben = { get: as('get'), post: as('post'), patch: as('patch'), put: as('put'), delete: as('delete') };
});

const publish = async (fields = {}, file) => {
  let r = ben.post('/api/pages');
  if (file) r = r.attach('file', file.data, file.name);
  for (const [k, v] of Object.entries(file ? fields : { html: DOC, ...fields })) r = r.field(k, v);
  return r;
};

test('management needs Ben, his header and his origin', async () => {
  expect((await request(app).get('/api/pages')).status).toBe(401);
  expect((await request(app).delete('/api/pages/x')).status).toBe(401);
  expect((await request(app).get('/api/pages').set('Cookie', cookie({ sub: 'eve' }))).status).toBe(401);
  expect((await request(app).get('/api/pages').set('Cookie', cookie({ exp: 1 }))).status).toBe(401);
  expect((await request(app).delete('/api/pages/x').set('Cookie', cookie())).status).toBe(403);
  expect((await ben.delete('/api/pages/x').set('Origin', 'null')).status).toBe(403);
  expect((await request(app).get('/api/me')).body).toMatchObject({ signedIn: false });
  expect((await ben.get('/api/me')).body.signedIn).toBe(true);
});

test('publish, view, replace, edit and delete', async () => {
  const made = await publish({ slug: 'Demo', duration: 'permanent' });
  expect(made.status).toBe(201);
  expect(made.body.page).toMatchObject({ slug: 'demo', url: `${BASE}/demo/`, name: 'My page', expiresAt: null, status: 'live' });
  expect((await publish({ slug: 'demo' })).status).toBe(409);
  expect((await publish({ slug: 'api' })).status).toBe(400);

  const bare = await request(app).get('/demo?x=1');
  expect([bare.status, bare.headers.location]).toEqual([301, '/demo/?x=1']);
  const view = await request(app).get('/demo/');
  expect(view.text).toContain('hi</body>');
  expect(view.headers['content-security-policy']).toMatch(/^sandbox (?!.*allow-same-origin)/);

  const oldId = store.get('demo').id;
  await ben.put('/api/pages/demo/content').field('html', '<p>new</p>').expect(200);
  expect(fs.existsSync(store.dirFor(oldId))).toBe(false);
  expect((await ben.get('/api/pages/demo/source')).body.html).toBe('<p>new</p>');

  const moved = await ben.patch('/api/pages/demo').send({ slug: 'moved', allowStorage: true, description: 'd' });
  expect(moved.body.page).toMatchObject({ slug: 'moved', views: 1, description: 'd', allowStorage: true });
  const trusted = await request(app).get('/moved/');
  expect(trusted.headers['content-security-policy']).not.toContain('sandbox');
  expect(trusted.text).toBe('<p>new</p>');

  await ben.delete('/api/pages/moved').expect(200);
  await request(app).get('/moved/').expect(404);
});

test('a bad replacement leaves the live page alone', async () => {
  await publish({ slug: 'safe' });
  await ben.put('/api/pages/safe/content').attach('file', zipOf({ 'a.txt': 'x' }), 'a.zip').expect(400);
  await request(app).put('/api/v2/upload/safe').set('X-API-Key', 'key-one').send({ zip: 'bm90IGEgemlw' }).expect(400);
  expect((await request(app).get('/safe/')).text).toContain('hi</body>');
});

test('archived and expired pages are gone for visitors but Ben can preview them', async () => {
  await publish({ slug: 'old' }, { name: 'p.zip', data: zipOf({ 'site/index.html': DOC, 'site/a.css': 'b{}' }) });
  await ben.patch('/api/pages/old').send({ archived: true });
  await request(app).get('/old/').expect(410);
  await request(app).get('/old/a.css').expect(410);
  await request(app).get('/old/?preview=1').expect(410);
  const go = await ben.get('/old/?preview=1').expect(302);
  await request(app).get(go.headers.location).expect(200);
  await request(app).get(`${go.headers.location}a.css`).expect(200);
  await ben.patch('/api/pages/old').send({ archived: false });
  store.setFields('old', { expiry_time: new Date(Date.now() - 1000).toISOString() });
  await request(app).get('/old/').expect(410);
  await ben.patch('/api/pages/old').send({ duration: '7days' });
  await request(app).get('/old/').expect(200);
});

test('passwords guard the page and its assets', async () => {
  await publish({ slug: 'priv', password: 'open sesame' }, { name: 'p.zip', data: zipOf({ 'index.html': DOC, 'js/a.js': 'secret' }) });
  expect((await request(app).get('/priv/')).text).toContain('Password needed');
  expect((await request(app).get('/priv/js/a.js')).text).not.toContain('secret');
  await request(app).post('/priv/~unlock').type('form').send({ password: 'nope' }).expect(401);
  const ok = await request(app).post('/priv/~unlock').type('form').send({ password: 'open sesame' }).expect(303);
  const inside = ok.headers.location;
  expect((await request(app).get(inside)).text).toContain('hi</body>');
  expect((await request(app).get(`${inside}js/a.js`)).text).toBe('secret');
  await publish({ slug: 'other', password: 'x' });
  await request(app).get(inside.replace('/priv/', '/other/')).expect(302);
  await ben.patch('/api/pages/priv').send({ password: 'changed' });
  await request(app).get(inside).expect(302);
  for (let i = 0; i < 9; i++) await request(app).post('/priv/~unlock').type('form').send({ password: 'nope' });
  await request(app).post('/priv/~unlock').type('form').send({ password: 'changed' }).expect(429);
});

test('ZIPs: one folder is unwrapped, secrets are skipped, bad files are refused', async () => {
  const name = 'p.zip';
  const made = await publish({ slug: 'z' }, {
    name,
    data: zipOf({ 'app/home.html': DOC, 'app/.env': 'KEY=1', 'app/img/a.svg': '<svg/>', '__MACOSX/app/._home.html': 'x', 'app/docs/index.html': DOC }),
  });
  expect(made.body.page).toMatchObject({ kind: 'zip' });
  await request(app).get('/z/').expect(200);
  await request(app).get('/z/home.html').expect(200);
  await request(app).get('/z/.env').expect(404);
  await request(app).get('/z/%2e%2e%2f%2e%2e%2fdatabase%2fhosting.db').expect(404);
  expect((await request(app).get('/z/docs')).headers.location).toBe('docs/');
  await request(app).get('/z/docs/').expect(200);
  expect((await request(app).get('/z/img/a.svg')).headers['content-security-policy']).toContain('sandbox');
  expect((await publish({}, { name, data: zipOf({ 'index.html': DOC, 'x.php': '' }) })).body.error).toContain('x.php');
  const evil = zipOf({ 'index.html': DOC, 'aa/evil.html': DOC });
  for (let i = evil.indexOf('aa/evil'); i !== -1; i = evil.indexOf('aa/evil', i)) evil.write('../evil', i);
  expect((await publish({}, { name, data: evil })).status).toBe(400);
});

test('agent API keeps the v2 contract', async () => {
  const v2 = (method, url, key = 'key-one') => request(app)[method](`/api/v2${url}`).set('X-API-Key', key);
  expect((await request(app).get('/api/v2')).body.name).toBe('HTMLHosting API v2');
  await request(app).get('/api/v2/file/x').expect(401);
  await v2('get', '/file/x', 'wrong').expect(403);
  const made = await v2('post', '/upload').send({ html: DOC, slug: 'bot', duration: 'permanent' }).expect(201);
  expect(made.body).toMatchObject({ success: true, slug: 'bot', url: `${BASE}/bot/`, permanent: true, uploadType: 'html', fileCount: 1, passwordProtected: false });
  await v2('post', '/upload').send({ html: DOC, slug: 'bot' }).expect(409);
  await v2('put', '/upload/bot', 'key-two').send({ html: DOC }).expect(403);
  await v2('put', '/upload/bot').send({ zip: zipOf({ 'index.html': DOC }).toString('base64'), description: 'n' }).expect(200);
  expect((await request(app).get('/api/v2/file/bot').set('Authorization', 'Bearer key-two')).body.file).toMatchObject({ isOwner: false, permanent: true, description: 'n' });
  expect((await v2('get', '/check-slug/bot')).body).toEqual({ available: false, reason: 'Already taken' });
  await v2('post', '/upload').send({ html: DOC + 'x'.repeat(3e6) }).expect(201);
  await v2('delete', '/file/bot').expect(200);
});

test('password values that are blank or not text never unlock a page', async () => {
  await publish({ slug: 'keep', password: 'x' });
  for (const password of ['   ', 12345, {}]) {
    await ben.patch('/api/pages/keep').send({ password }).expect(400);
    await request(app).put('/api/v2/upload/keep').set('X-API-Key', 'key-one').send({ html: DOC, password }).expect(400);
  }
  expect((await request(app).get('/keep/')).text).toContain('Password needed');
  await ben.patch('/api/pages/keep').send({ password: null }).expect(200);
  expect((await request(app).get('/keep/')).text).toContain('hi</body>');
});

test('password limit counts only failures, and a whole IPv6 network as one visitor', async () => {
  await publish({ slug: 'lim', password: 'x' });
  const tryIt = (password, ip) => request(app).post('/lim/~unlock').set('CF-Connecting-IP', ip).type('form').send({ password });
  for (let i = 0; i < 12; i++) await tryIt('x', '203.0.113.5').expect(303);
  for (let i = 0; i < 10; i++) await tryIt('no', `2001:db8:1:2::${i}`).expect(401);
  await tryIt('no', '2001:db8:1:2::ff').expect(429);
}, 20000);

test('odd names and values', async () => {
  await publish({ slug: 'odd' }, { name: 'p.zip', data: zipOf({ 'index.html': DOC, '~a.css': 'b{}' }) });
  await request(app).get('/odd/~a.css').expect(200);
  await request(app).get('/odd/%00').expect(404);
  await request(app).get(`/odd/${'a'.repeat(300)}`).expect(404);
  const made = await request(app).post('/api/v2/upload').set('X-API-Key', 'key-one').send({ html: DOC, duration: 'constructor' }).expect(201);
  expect(store.get(made.body.slug).original_name).toBe(`api-upload-${made.body.slug}.html`);
  const nul = zipOf({ 'index.html': DOC, 'aQa.txt': '' });
  for (let i = nul.indexOf('aQa'); i !== -1; i = nul.indexOf('aQa', i)) nul.write('a\0a', i);
  expect((await publish({}, { name: 'p.zip', data: nul })).status).toBe(400);
});

test('the storage shim goes before page scripts and nowhere else', () => {
  const at = (html) => injectShim(Buffer.from(html, 'latin1')).toString('latin1').split(/<script>\(function\(\)\{function S.*?remove\(\)<\/script>/)[0];
  expect(at('<!doctype html>\n<!-- <head> --><html lang="en">\n<head><script>')).toBe('<!doctype html>\n<!-- <head> --><html lang="en">\n<head>');
  expect(at('<!doctype html><script>var t="<html><head>"</script>')).toBe('<!doctype html>');
  expect(at('<p>x</p>')).toBe('');
  const utf16 = Buffer.from('\ufeff<html>', 'utf16le');
  expect(injectShim(utf16)).toBe(utf16);
});

test('the old domain redirects pages and still answers the agent API', async () => {
  const old = (r) => r.set('Host', 'html.zyroi.com');
  const page = await old(request(app).get('/demo/?a=1'));
  expect([page.status, page.headers.location]).toEqual([301, `${BASE}/demo/?a=1`]);
  await old(request(app).get('/api/v2')).expect(200);
  await old(request(app).post('/api/v2/upload')).set('X-API-Key', 'key-one').send({ html: DOC }).expect(201);
});

test('sign-in callback only returns to this site', async () => {
  const to = async (ret) => (await request(app).get('/__fleet-auth/callback').query({ return: ret })).headers.location;
  expect(await to('/?a=1')).toBe('/?a=1');
  expect(await to('https://evil.example/')).toBe('/');
  expect(await to('//evil.example/')).toBe('/');
  expect(await to('/x/..//evil.example')).toBe('/evil.example');
});
