import fs from 'node:fs';
import path from 'node:path';
import { promisify } from 'node:util';
import { buffer as readAll } from 'node:stream/consumers';
import yauzl from 'yauzl';
import { MAX_ZIP, UserError } from './rules.js';

const MAX_FILES = 2000;

const BLOCKED = new Set([
  '.exe', '.dll', '.bat', '.cmd', '.sh', '.ps1', '.msi',
  '.php', '.py', '.rb', '.pl', '.cgi', '.asp', '.aspx', '.jsp',
  '.jar', '.class', '.war', '.config', '.ini',
  '.sql', '.db', '.sqlite', '.mdb', '.pem', '.key', '.crt', '.pfx',
]);

// Finder junk, and dotfiles such as .env and .git that should never be published by accident.
const isSkipped = (name) => name.split('/').some((part) => part === '__MACOSX' || part.startsWith('.'));

const openZip = promisify(yauzl.fromBuffer);

/** Reads a ZIP into [{ name, data }] with one wrapping folder removed and index.html guaranteed. */
export async function readZip(buffer) {
  let zip;
  try {
    // yauzl rejects absolute and ../ names, and entries bigger than they claim to be.
    zip = await openZip(buffer, { lazyEntries: true });
  } catch {
    throw new UserError("That ZIP file can't be read");
  }
  const openEntry = promisify(zip.openReadStream.bind(zip));
  const files = [];
  let total = 0;

  await new Promise((resolve, reject) => {
    zip.on('error', (err) => reject(new UserError(`That ZIP file can't be used: ${err.message}`)));
    zip.on('end', resolve);
    zip.on('entry', async (entry) => {
      try {
        const name = entry.fileName;
        if (!name.endsWith('/') && !isSkipped(name)) {
          if (BLOCKED.has(path.extname(name).toLowerCase())) throw new UserError(`Blocked file type: ${name}`);
          total += entry.uncompressedSize;
          if (total > MAX_ZIP) throw new UserError('Total extracted size exceeds 50MB limit');
          if (files.length >= MAX_FILES) throw new UserError(`ZIP has more than ${MAX_FILES} files`);
          files.push({ name, data: await readAll(await openEntry(entry)) });
        }
        zip.readEntry();
      } catch (err) {
        zip.close();
        reject(err instanceof UserError ? err : new UserError(`That ZIP file can't be used: ${err.message}`));
      }
    });
    zip.readEntry();
  });

  const top = files[0]?.name.split('/')[0];
  if (files.length && files.every((f) => f.name.startsWith(`${top}/`))) {
    for (const f of files) f.name = f.name.slice(top.length + 1);
  }

  if (!files.some((f) => f.name === 'index.html')) {
    const rootPages = files.filter((f) => /^[^/]+\.html?$/i.test(f.name));
    const index = rootPages.find((f) => /^index\.html?$/i.test(f.name)) ?? (rootPages.length === 1 ? rootPages[0] : null);
    if (!index) throw new UserError('ZIP must contain index.html at the root level');
    // A second copy, so links to the original file name still work.
    if (index.name.toLowerCase() === 'index.html') index.name = 'index.html';
    else files.push({ name: 'index.html', data: index.data });
  }
  return { files, size: total };
}

export function writeFiles(dir, files) {
  for (const { name, data } of files) {
    const target = path.resolve(dir, name);
    if (name.includes('\0') || !target.startsWith(dir + path.sep)) throw new UserError(`Invalid path: ${name}`);
    try {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data);
    } catch (err) {
      if (['EEXIST', 'ENOTDIR', 'EISDIR', 'ENAMETOOLONG'].includes(err.code)) throw new UserError(`Invalid path: ${name}`);
      throw err;
    }
  }
}
