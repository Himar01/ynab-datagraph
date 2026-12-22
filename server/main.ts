import { mkdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig } from './config.ts';
import { openReader, openWriter } from './db.ts';
import { DemoSource } from './demo.ts';
import { createApp } from './http.ts';
import { SyncService, YnabSource } from './sync.ts';
import { YnabAuth } from './ynab/oauth.ts';
import { YnabReader } from './ynab/read-client.ts';

const SYNC_EVERY_MS = 60 * 60_000;

const config = loadConfig(process.env);
mkdirSync(config.dataDir, { recursive: true });

// Los datos ficticios y los reales van en archivos distintos y nunca se mezclan.
const dbPath = join(config.dataDir, config.ynab === null ? 'demo.sqlite' : 'ynab.sqlite');
if (config.ynab === null) rmSync(dbPath, { force: true });
const writer = openWriter(dbPath);
const reader = openReader(dbPath);

const auth = config.ynab === null ? null : new YnabAuth(config.ynab, join(config.dataDir, 'ynab-token.json'));
const source =
  auth === null
    ? new DemoSource()
    : new YnabSource(
        new YnabReader(() => auth.accessToken()),
        () => auth.connected,
        config.ynab?.planId ?? null,
      );
const sync = new SyncService(writer, source);

const server = createApp({ reader, sync, auth, allowedHosts: config.allowedHosts, webDir: config.webDir });
server.listen(config.port, config.host, () => {
  console.log(`Escuchando en http://${config.host}:${config.port} (${config.ynab === null ? 'datos ficticios' : 'YNAB'})`);
});

void sync.sync();
const timer = setInterval(() => void sync.sync(), SYNC_EVERY_MS);

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => {
      reader.close();
      writer.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
