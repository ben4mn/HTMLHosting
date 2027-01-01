import fs from 'node:fs';
import path from 'node:path';
import Database from 'better-sqlite3';

// The table predates v3, so the column names are v2's. file_path is kept for old rows but never
// used: files always live in <uploads>/<id>/.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS hosted_files (
  id TEXT PRIMARY KEY,
  slug TEXT UNIQUE NOT NULL,
  filename TEXT NOT NULL,
  original_name TEXT NOT NULL,
  description TEXT DEFAULT '',
  upload_time DATETIME DEFAULT CURRENT_TIMESTAMP,
  expiry_time DATETIME,
  file_path TEXT NOT NULL,
  file_size INTEGER NOT NULL,
  access_count INTEGER DEFAULT 0,
  archived INTEGER DEFAULT 0,
  upload_ip TEXT,
  user_agent TEXT,
  upload_type TEXT DEFAULT 'html',
  file_count INTEGER DEFAULT 1,
  password_hash TEXT,
  password_hint TEXT,
  api_key_hash TEXT
);`;

export function openDb(file) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  const db = new Database(file);
  db.pragma('journal_mode = WAL');
  db.exec(SCHEMA);
  const columns = new Set(db.pragma('table_info(hosted_files)').map((c) => c.name));
  if (!columns.has('updated_at')) db.exec('ALTER TABLE hosted_files ADD COLUMN updated_at TEXT');
  if (!columns.has('allow_storage')) {
    db.exec('ALTER TABLE hosted_files ADD COLUMN allow_storage INTEGER NOT NULL DEFAULT 0');
  }
  return db;
}
