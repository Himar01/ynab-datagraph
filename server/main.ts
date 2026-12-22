import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { loadConfig } from './config.ts';
import { openReader, openWriter } from './db.ts';
import { DemoSource } from './demo.ts';
import { createApp } from './http.ts';
import { SettingsStore } from './settings.ts';
import { SyncService, YnabSource } from './sync.ts';
import { readVersion } from './version.ts';
import { YnabAuth } from './ynab/oauth.ts';
import { YnabReader } from './ynab/read-client.ts';

const SYNC_EVERY_MS = 60 * 60_000;

const config = loadConfig(process.env);
checkDataDir(config.dataDir);

// Los datos ficticios y los reales van en archivos distintos y nunca se mezclan.
const dbPath = join(config.dataDir, config.ynab === null ? 'demo.sqlite' : 'ynab.sqlite');
if (config.ynab === null) rmSync(dbPath, { force: true });
const writer = openWriter(dbPath);
const reader = openReader(dbPath);
const settings = new SettingsStore(join(config.dataDir, config.ynab === null ? 'ajustes-demo.sqlite' : 'ajustes.sqlite'));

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

const version = readVersion();
const server = createApp({ reader, sync, auth, settings, allowedHosts: config.allowedHosts, webDir: config.webDir, version });
server.listen(config.port, config.host, () => {
  console.log(`YNAB Datagraph ${version ?? 'en desarrollo'}`);
  console.log(`Escuchando en http://${config.host}:${config.port} (${config.ynab === null ? 'datos ficticios' : 'YNAB'})`);
});

void sync.sync();
const timer = setInterval(() => void sync.sync(), SYNC_EVERY_MS);

// Sin esta comprobación, SQLite solo diría «unable to open database file».
function checkDataDir(folder: string): void {
  const probe = join(folder, '.prueba-de-escritura');
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(probe, '');
    rmSync(probe);
  } catch (error) {
    console.error(`No se puede escribir en la carpeta de datos (${folder}): ${(error as Error).message}`);
    console.error('En Docker, la carpeta data del servidor debe pertenecer al usuario 1000: sudo chown -R 1000:1000 data');
    process.exit(1);
  }
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    clearInterval(timer);
    server.close(() => {
      reader.close();
      writer.close();
      settings.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
