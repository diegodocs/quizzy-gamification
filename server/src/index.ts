import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { openDb } from './db.js';
import { attachGame } from './game.js';
import { createMailer } from './mailer.js';

const config = loadConfig();
const db = openDb(config.dbPath);
const mailer = createMailer(config);
const deps = { db, config, mailer };

const app = await buildApp(deps);
await app.ready();
const game = attachGame(app.server, deps);

const shutdown = async () => {
  await game.close();
  await app.close();
  db.close();
  process.exit(0);
};
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

await app.listen({ port: config.port, host: '0.0.0.0' });
