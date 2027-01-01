import { createApp } from './app.js';
import { loadConfig, loadSecret } from './config.js';
import { openDb } from './db.js';
import { createStore } from './store.js';

const config = loadConfig();
const db = openDb(config.dbPath);
const store = createStore(db, config.uploadsDir);
const server = createApp({ config, store, secret: loadSecret(config.secretPath) }).listen(config.port, () => {
  console.log(`HTML Hosting on port ${config.port}, serving ${config.baseUrl}`);
});

for (const signal of ['SIGTERM', 'SIGINT']) {
  process.on(signal, () => {
    server.close(() => {
      db.close();
      process.exit(0);
    });
    setTimeout(() => process.exit(0), 5000).unref();
  });
}
