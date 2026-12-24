import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { tr } from './language.ts';
import { loadConfig } from './config.ts';
import { openReader, openWriter } from './db.ts';
import { DemoSource } from './demo.ts';
import { HistoryStore } from './history.ts';
import { createApp } from './http.ts';
import { SettingsStore } from './settings.ts';
import { SyncService, YnabSource } from './sync.ts';
import { readVersion, testVersion } from './version.ts';
import { YnabAuth } from './ynab/oauth.ts';
import { YnabReader } from './ynab/read-client.ts';

const HOUR_MS = 60 * 60_000;

const config = loadConfig(process.env);
checkDataDir(config.dataDir);

// Los datos ficticios y los reales van en archivos distintos y nunca se mezclan.
const dbPath = join(config.dataDir, config.ynab === null ? 'demo.sqlite' : 'ynab.sqlite');
if (config.ynab === null) rmSync(dbPath, { force: true });
const writer = openWriter(dbPath);
const reader = openReader(dbPath);
const ownPath = join(config.dataDir, config.ynab === null ? 'ajustes-demo.sqlite' : 'ajustes.sqlite');
const settings = new SettingsStore(ownPath);
const history = new HistoryStore(ownPath);

const auth = config.ynab === null ? null : new YnabAuth(config.ynab, join(config.dataDir, 'ynab-token.json'));
const demo = auth === null ? new DemoSource() : null;
const source =
  auth === null
    ? demo!
    : new YnabSource(
        new YnabReader(() => auth.accessToken()),
        () => auth.connected,
        config.ynab?.planId ?? null,
      );
const sync = new SyncService(writer, source, (changes, at, weekly) => history.add(changes, at, weekly), demo?.now);
// Los datos ficticios empiezan de cero cada vez. Los de YNAB se piden al pulsar «Actualizar» y en la revisión semanal.
if (demo) {
  history.clear();
  await demo.prepare(sync);
} else {
  // Cada hora se mira la fecha de la última descarga completa. Solo se pide algo a YNAB si han pasado 7 días (ACT-9).
  setInterval(() => {
    sync.reviewIfDue().catch((error: unknown) => console.error(tr('Error en la revisión semanal:', 'Weekly review failed:'), error));
  }, HOUR_MS).unref();
}

const version = readVersion() ?? testVersion(process.env.ULTIMA_ENTREGA);
const server = createApp({ reader, sync, auth, settings, history, allowedHosts: config.allowedHosts, currency: config.currency, webDir: config.webDir, version });
server.listen(config.port, config.host, () => {
  console.log(`YNAB Datagraph ${version}`);
  console.log(`${tr('Escuchando en', 'Listening on')} http://${config.host}:${config.port} (${config.ynab === null ? tr('datos ficticios', 'sample data') : 'YNAB'})`);
});

// Sin esta comprobación, SQLite solo diría «unable to open database file».
function checkDataDir(folder: string): void {
  const probe = join(folder, '.prueba-de-escritura');
  try {
    mkdirSync(folder, { recursive: true });
    writeFileSync(probe, '');
    rmSync(probe);
  } catch (error) {
    console.error(tr(`No se puede escribir en la carpeta de datos (${folder}): ${(error as Error).message}`, `Cannot write to the data folder (${folder}): ${(error as Error).message}`));
    console.error(tr('En Docker, la carpeta data del servidor debe pertenecer al usuario 1000: sudo chown -R 1000:1000 data', 'With Docker, the data folder on the server must belong to user 1000: sudo chown -R 1000:1000 data'));
    process.exit(1);
  }
}

for (const signal of ['SIGTERM', 'SIGINT'] as const) {
  process.on(signal, () => {
    server.close(() => {
      reader.close();
      writer.close();
      settings.close();
      history.close();
      process.exit(0);
    });
    server.closeAllConnections();
  });
}
