import { readFileSync, readdirSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import type { IncomingMessage, Server, ServerResponse } from 'node:http';
import { extname, join, relative, sep } from 'node:path';
import type { DatabaseSync } from 'node:sqlite';

import { buildCharts, listDetail } from './charts.ts';
import type { Breakdown } from './charts.ts';
import { VisibleError } from './errors.ts';
import { overview } from './queries.ts';
import type { SyncService } from './sync.ts';
import type { YnabAuth } from './ynab/oauth.ts';

export interface AppParts {
  reader: DatabaseSync;
  sync: SyncService;
  auth: YnabAuth | null;
  allowedHosts: string[];
  webDir: string;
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
        console.error('Error al responder:', error);
        sendText(response, 500, 'Error interno. El detalle está en el registro del contenedor.');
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
  // La app no tiene ninguna función que reciba datos para guardar.
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendText(response, 405, 'Esta app solo permite consultar.');
  }

  const url = new URL(request.url ?? '/', 'http://app.invalid');
  if (url.pathname === '/healthz') return sendText(response, 200, 'ok');

  const host = (request.headers.host ?? '').toLowerCase();
  if (parts.allowedHosts.length > 0 && !parts.allowedHosts.includes(host)) {
    return sendText(response, 421, 'Dirección no permitida. Revisa ALLOWED_HOSTS.');
  }

  switch (url.pathname) {
    case '/api/overview':
      parts.sync.syncIfStale();
      return sendJson(response, {
        mode: parts.auth === null ? 'demo' : 'ynab',
        connected: parts.auth?.connected ?? true,
        sync: parts.sync.status(),
        ...overview(parts.reader),
      });

    case '/api/charts':
      return sendJson(
        response,
        buildCharts(parts.reader, localDate(), {
          months: readMonths(url.searchParams.get('months')),
          groupId: url.searchParams.get('group') || null,
          by: readBreakdown(url.searchParams.get('by')),
        }),
      );

    case '/api/detail': {
      const month = url.searchParams.get('month') ?? '';
      if (!/^\d{4}-\d{2}$/.test(month)) throw new VisibleError('El mes no es válido.');
      return sendJson(
        response,
        listDetail(parts.reader, localDate(), {
          month,
          groupId: url.searchParams.get('group') || null,
          by: readBreakdown(url.searchParams.get('by')),
          seriesId: url.searchParams.get('series') ?? '',
        }),
      );
    }

    // Lee los cambios de YNAB y actualiza la copia local. No envía nada a YNAB.
    case '/api/sync':
      return sendJson(response, await parts.sync.sync(url.searchParams.get('full') === '1'));

    case '/oauth/start':
      if (parts.auth === null) return sendText(response, 404, 'No disponible en modo de demostración.');
      if (parts.auth.connected) return sendText(response, 409, 'La app ya está conectada a YNAB.');
      return redirect(response, parts.auth.startLogin());

    case '/oauth/callback': {
      if (parts.auth === null) return sendText(response, 404, 'No disponible en modo de demostración.');
      const code = url.searchParams.get('code');
      const state = url.searchParams.get('state');
      if (code === null || state === null) return sendText(response, 400, 'YNAB no ha concedido el acceso.');
      await parts.auth.finishLogin(code, state);
      void parts.sync.sync();
      return redirect(response, '/');
    }

    default: {
      const file = files.get(url.pathname === '/' ? '/index.html' : url.pathname);
      if (file === undefined) return sendText(response, 404, 'No encontrado.');
      response.writeHead(200, { 'Content-Type': file.type });
      response.end(file.content);
    }
  }
}

// Fecha de hoy en la zona horaria del equipo (en Docker, la variable TZ).
function localDate(): string {
  const now = new Date();
  const two = (n: number): string => String(n).padStart(2, '0');
  return `${now.getFullYear()}-${two(now.getMonth() + 1)}-${two(now.getDate())}`;
}

function readMonths(value: string | null): number | null {
  if (value === null || value === 'all') return null;
  const months = Number(value);
  if (!Number.isInteger(months) || months < 1) throw new VisibleError('El periodo no es válido.');
  return months;
}

function readBreakdown(value: string | null): Breakdown {
  if (value === null) return 'group';
  if (value === 'group' || value === 'category' || value === 'payee') return value;
  throw new VisibleError('El desglose no es válido.');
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
