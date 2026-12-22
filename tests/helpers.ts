import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export interface Call {
  url: string;
  method: string;
  body: string;
}

// Sustituye a la red: guarda cada petición y contesta con las respuestas preparadas, en orden.
export function fakeNetwork(responses: [number, unknown][]): { calls: Call[]; request: typeof fetch } {
  const calls: Call[] = [];
  const request = (async (url: unknown, init: unknown) => {
    const { method, body } = init as { method: string; body?: unknown };
    calls.push({ url: String(url), method, body: String(body ?? '') });
    const next = responses.shift();
    if (next === undefined) throw new Error('Petición inesperada');
    return new Response(JSON.stringify(next[1]), { status: next[0] });
  }) as unknown as typeof fetch;
  return { calls, request };
}

export function temporaryFolder(): { path: (name: string) => string; remove: () => void } {
  const root = mkdtempSync(join(tmpdir(), 'ynab-datagraph-'));
  return {
    path: (name: string) => join(root, name),
    remove: () => rmSync(root, { recursive: true, force: true }),
  };
}
