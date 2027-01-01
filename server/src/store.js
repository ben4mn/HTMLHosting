// Pages: rows in SQLite plus a folder of files per page.
import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { MAX_HTML, MAX_ZIP, UserError, isReservedSlug, isValidSlug, randomSlug } from './rules.js';
import { readZip, writeFiles } from './zip.js';

export function createStore(db, uploadsDir) {
  const bySlug = db.prepare('SELECT * FROM hosted_files WHERE slug = ?');
  const dirFor = (id) => path.join(uploadsDir, id);
  const get = (slug) => (isValidSlug(slug) ? bySlug.get(slug.toLowerCase()) : undefined);

  /** Writes content to a fresh folder. content: { html: Buffer } or { zip: Buffer }. */
  async function writeContent({ html, zip }) {
    let files;
    let size;
    if (zip) {
      if (zip.length > MAX_ZIP) throw new UserError('ZIP file exceeds 50MB limit');
      ({ files, size } = await readZip(zip));
    } else {
      if (html.length > MAX_HTML) throw new UserError('HTML content exceeds 10MB limit');
      files = [{ name: 'index.html', data: html }];
      size = html.length;
    }
    const id = randomUUID();
    const dir = dirFor(id);
    try {
      fs.mkdirSync(dir, { recursive: true });
      writeFiles(dir, files);
    } catch (err) {
      fs.rmSync(dir, { recursive: true, force: true });
      throw err;
    }
    return { id, size, count: files.length, type: zip ? 'zip' : 'html' };
  }

  const removeDir = (id) => fs.rmSync(dirFor(id), { recursive: true, force: true });

  function slugProblem(slug) {
    if (!isValidSlug(slug)) return 'Invalid format';
    if (isReservedSlug(slug)) return 'Reserved';
    return get(slug) ? 'Already taken' : null;
  }

  function setFields(slug, fields) {
    const keys = Object.keys(fields);
    if (!keys.length) return;
    try {
      db.prepare(`UPDATE hosted_files SET ${keys.map((k) => `${k} = @${k}`).join(', ')} WHERE slug = @where`)
        .run({ ...fields, where: slug });
    } catch (err) {
      if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new UserError('That link is already taken', 409);
      throw err;
    }
  }

  return {
    get,
    dirFor,
    slugProblem,
    setFields,
    all: () => db.prepare('SELECT * FROM hosted_files ORDER BY upload_time DESC, rowid DESC').all(),
    countView: (id) => db.prepare('UPDATE hosted_files SET access_count = access_count + 1 WHERE id = ?').run(id),

    async create({ slug, name, content, ...meta }) {
      const saved = await writeContent(content);
      let finalSlug = slug;
      while (!finalSlug || (!slug && get(finalSlug))) finalSlug = randomSlug();
      try {
        db.prepare(`
          INSERT INTO hosted_files (id, slug, filename, original_name, description, expiry_time, file_path, file_size,
            upload_ip, user_agent, upload_type, file_count, password_hash, api_key_hash, allow_storage)
          VALUES (@id, @slug, 'index.html', @name, @description, @expiry, @path, @size,
            @ip, @userAgent, @type, @count, @passwordHash, @apiKeyHash, @allowStorage)`)
          .run({
            ip: null, userAgent: null, passwordHash: null, apiKeyHash: null, description: '', allowStorage: 0,
            ...meta,
            id: saved.id, slug: finalSlug, name: (typeof name === 'function' ? name(finalSlug) : name) || (saved.type === 'zip' ? 'project.zip' : 'page.html'),
            path: path.join(dirFor(saved.id), 'index.html'), size: saved.size, type: saved.type, count: saved.count,
          });
      } catch (err) {
        removeDir(saved.id);
        if (err.code === 'SQLITE_CONSTRAINT_UNIQUE') throw new UserError('That link is already taken', 409);
        throw err;
      }
      return get(finalSlug);
    },

    /** New content goes live only once it is fully written; the old files go last. */
    async replace(slug, content, fields = {}) {
      const saved = await writeContent(content);
      const old = get(slug);
      if (!old) {
        removeDir(saved.id);
        throw new UserError('Page not found', 404);
      }
      setFields(old.slug, {
        ...fields,
        id: saved.id, file_path: path.join(dirFor(saved.id), 'index.html'), file_size: saved.size,
        upload_type: saved.type, file_count: saved.count, updated_at: new Date().toISOString(),
      });
      removeDir(old.id);
      return get(old.slug);
    },

    remove(row) {
      db.prepare('DELETE FROM hosted_files WHERE id = ?').run(row.id);
      removeDir(row.id);
    },
  };
}
