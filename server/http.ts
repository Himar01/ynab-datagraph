import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { LANGUAGE, tr } from './language.ts';
import { loadDataset } from './dataset.ts';
import { VisibleError } from './errors.ts';
import type { HistoryStore } from './history.ts';
import { loadRegister } from './movements.ts';
import { overview } from './queries.ts';
import type { Overview } from './queries.ts';
import type { SettingsStore } from './settings.ts';
import type { SyncService } from './sync.ts';
import type { YnabAuth } from './ynab/oauth.ts';
import type { CurrencyFormat } from './ynab/types.ts';

export interface AppParts {
  reader: DatabaseSync;
  sync: SyncService;
  auth: YnabAuth | null;
  settings: SettingsStore;
  history: HistoryStore;
  allowedHosts: string[];
  currency?: string | null;
  webDir: string;
  version: string;
}

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json',
};

// El navegador solo puede conectarse con este servidor: una librería no podría enviar datos a otro sitio.
const SECURITY_HEADERS: Record<string, string> = {
  'Content-Security-Policy': [
    "default-src 'none'",
    "script-src 'self'",
    "style-src 'self' 'unsafe-inline'",
    "img-src 'self' data:",
    "connect-src 'self'",
    "manifest-src 'self'",
    "base-uri 'none'",
    "form-action 'none'",
    "frame-ancestors 'none'",
  ].join('; '),
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'no-referrer',
  'Cache-Control': 'no-store',
};

export function createApp(parts: AppParts): Server {
  const files = loadStaticFiles(parts.webDir);
  return createServer((request, response) => {
    for (const [name, value] of Object.entries(SECURITY_HEADERS)) response.setHeader(name, value);
    handle(parts, files, request, response).catch((error: unknown) => {
      if (error instanceof VisibleError) {
        sendText(response, 400, error.message);
      } else {
        console.error(tr('Error al responder:', 'Failed to respond:'), error);
        sendText(response, 500, tr('Error interno. El detalle está en el registro del contenedor.', 'Internal error. The details are in the container log.'));
      }
    });
  });
}

async function handle(
  parts: AppParts,
  files: Map<string, StaticFile>,
  request: IncomingMessage,
  response: ServerResponse,
): Promise<void> {
  const url = new URL(request.url ?? '/', 'http://app.invalid');
  // Lo único que se puede guardar son los ajustes propios de la app. No llegan a YNAB.
  const saving = request.method === 'PUT' && url.pathname === '/api/settings';
  if (request.method !== 'GET' && !saving) {
    response.setHeader('Allow', 'GET');
    return sendText(response, 405, tr('Esta app solo permite consultar.', 'This app is read-only.'));
  }

  if (url.pathname === '/healthz') return sendText(response, 200, 'ok');

  const host = (request.headers.host ?? '').toLowerCase();
  if (parts.allowedHosts.length > 0 && !parts.allowedHosts.includes(host)) {
    return sendText(response, 421, tr('Dirección no permitida. Revisa ALLOWED_HOSTS.', 'Address not allowed. Check ALLOWED_HOSTS.'));
  }

  if (saving) {
    // Otra página abierta en el mismo navegador no puede cambiar los ajustes.
    const origin = request.headers.origin;
    if (request.headers['content-type'] !== 'application/json' || origin?.toLowerCase().replace(/^https?:\/\//, '') !== host) {
      return sendText(response, 403, tr('Los ajustes solo se cambian desde la propia app.', 'Settings can only be changed from the app itself.'));
    }
    return sendJson(response, parts.settings.save(await readJson(request)));
  }

  switch (url.pathname) {
    case '/api/overview':
      return sendJson(response, {
        mode: parts.auth === null ? 'demo' : 'ynab',
        connected: parts.auth?.connected ?? true,
        version: parts.version,
        sync: parts.sync.status(),
        ...withCurrency(overview(parts.reader), parts.currency ?? null),
      });

    case '/api/data':
      return sendJson(response, { ...loadDataset(parts.reader, localDate()), settings: parts.settings.read() });

    // Todos los movimientos de una cuenta, como en YNAB.
    case '/api/register':
      return sendJson(response, loadRegister(parts.reader, url.searchParams.get('account') ?? ''));

    // Sin `id`, la lista de actualizaciones con cambios; con él, el detalle de una.
    case '/api/history': {
      const id = url.searchParams.get('id');
      if (id === null) return sendJson(response, parts.history.list());
      const changes = parts.history.read(Number(id));
      return changes === null ? sendText(response, 404, tr('No encontrado.', 'Not found.')) : sendJson(response, changes);
    }

    // Cómo va la actualización. La página lo pregunta mientras espera (ACT-11).
    case '/api/status':
      return sendJson(response, parts.sync.status());

    // Lee los cambios de YNAB y actualiza la copia local. No envía nada a YNAB. Solo esto y la revisión semanal piden datos a YNAB.
    case '/api/sync':
      return sendJson(response, await parts.sync.sync(url.searchParams.get('full') === '1'));

    case '/oauth/start':
      if (parts.auth === null) return sendText(response, 404, tr('No disponible en modo de demostración.', 'Not available in demo mode.'));
      if (parts.auth.connected) return sendText(response, 409, tr('La app ya está conectada a YNAB.', 'The app is already connected to YNAB.'));
      return redirect(response, parts.auth.startLogin());

    case '/oauth/callback': {
      if (parts.auth === null) return sendText(response, 404, tr('No disponible en modo de demostración.', 'Not available in demo mode.'));
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      if (code === null || state === null) return sendText(response, 400, tr('YNAB no ha concedido el acceso.', 'YNAB did not grant access.'));
      await parts.auth.finishLogin(code, state);
      return redirect(response, '/');
    }

    default: {
      const file = files.get(url.pathname === '/' ? '/index.html' : url.pathname);
      if (file === undefined) return sendText(response, 404, tr('No encontrado.', 'Not found.'));
      response.writeHead(200, { 'Content-Type': file.type });
      response.end(file.content);
    }
  }
}

// Solo cambia el símbolo: los importes no se convierten (IDI-4).
const withCurrency = (data: Overview, currency: string | null): Overview =>
  currency === null ? data : { ...data, currency: { ...data.currency, iso_code: currency } as CurrencyFormat };

const MAX_BODY = 20_000;

async function readJson(request: IncomingMessage): Promise<unknown> {
  let text = '';
  request.setEncoding('utf8');
  for await (const chunk of request) {
    text += chunk;
    if (text.length > MAX_BODY) throw new VisibleError(tr('Los ajustes son demasiado grandes.', 'The settings are too large.'));
  }
  try {
    return JSON.parse(text);
  } catch {
    throw new VisibleError(tr('Los ajustes no tienen el formato esperado.', 'The settings do not have the expected format.'));
  }
}

// Fecha de hoy en la zona horaria del equipo (en Docker, la variable TZ).
function localDate(): string {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

interface StaticFile {
  type: string;
  content: Buffer;
}

// Solo se sirven los archivos que existían al arrancar, así que una dirección manipulada no llega a otros.
function loadStaticFiles(root: string): Map<string, StaticFile> {
  const files = new Map<string, StaticFile>();
  const visit = (folder: string): void => {
    for (const name of readdirSync(folder)) {
      const path = join(folder, name);
      if (statSync(path).isDirectory()) {
        visit(path);
      } else {
        const type = CONTENT_TYPES[extname(name)] ?? 'application/octet-stream';
        files.set(`/${relative(root, path).split(sep).join('/')}`, { type, content: readFileSync(path) });
      }
    }
  };
  visit(root);
  // La página dice en qué idioma va: de ahí lo toma el navegador (IDI-1).
  const page = files.get('/index.html');
  if (page) page.content = Buffer.from(page.content.toString('utf8').replace('<html lang="en">', `<html lang="${LANGUAGE}">`));
  return files;
}

function sendJson(response: ServerResponse, body: unknown): void {
  response.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(body));
}

function sendText(response: ServerResponse, status: number, text: string): void {
  response.writeHead(status, { 'Content-Type': 'text/plain; charset=utf-8' });
  response.end(text);
}

function redirect(response: ServerResponse, location: string): void {
  response.writeHead(302, { Location: location });
  response.end();
}
