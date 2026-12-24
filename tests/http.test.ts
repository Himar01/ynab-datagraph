import './spanish.ts';

import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import { request as send } from 'node:http';
import type { AddressInfo } from 'node:net';
import { test } from 'node:test';

import { openReader, openWriter } from '../server/db.ts';
import { DemoSource } from '../server/demo.ts';
import { createApp } from '../server/http.ts';
import { HistoryStore } from '../server/history.ts';
import { SettingsStore } from '../server/settings.ts';
import { SyncService } from '../server/sync.ts';
import { temporaryFolder } from './helpers.ts';

interface Reply {
  status: number;
  body: string;
  csp: string;
}

async function withApp(work: (call: (method: string, path: string, host?: string, extra?: { headers?: Record<string, string>; body?: string }) => Promise<Reply>) => Promise<void>) {
  const folder = temporaryFolder();
  const webDir = folder.path('web');
  mkdirSync(webDir);
  writeFileSync(`${webDir}/index.html`, 'hola');
  writeFileSync(folder.path('secreto.txt'), 'secreto');
  const writer = openWriter(folder.path('test.sqlite'));
  const reader = openReader(folder.path('test.sqlite'));
  const settings = new SettingsStore(folder.path('ajustes.sqlite'));
  const history = new HistoryStore(folder.path('ajustes.sqlite'));
  const sync = new SyncService(writer, new DemoSource(), (changes, at) => history.add(changes, at));
  await sync.sync();
  const server = createApp({ reader, sync, auth: null, settings, history, allowedHosts: ['app.test:8080'], webDir, version: 'v1.2' });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', () => resolve()));
  const { port } = server.address() as AddressInfo;

  const call = (method: string, path: string, host = 'app.test:8080', extra: { headers?: Record<string, string>; body?: string } = {}) =>
    new Promise<Reply>((resolve, reject) => {
      const outgoing = send({ host: '127.0.0.1', port, method, path, headers: { host, ...extra.headers }, agent: false }, (response) => {
        let body = '';
        response.setEncoding('utf8');
        response.on('data', (chunk: string) => (body += chunk));
        response.on('end', () =>
          resolve({
            status: response.statusCode ?? 0,
            body,
            csp: String(response.headers['content-security-policy']),
          }),
        );
      });
      outgoing.on('error', reject);
      outgoing.end(extra.body);
    });

  try {
    await work(call);
  } finally {
    await new Promise<void>((resolve) => server.close(() => resolve()));
    reader.close();
    writer.close();
    settings.close();
    history.close();
    folder.remove();
  }
}

test('sirve la página y el resumen con datos', async () => {
  await withApp(async (call) => {
    assert.equal((await call('GET', '/')).body, 'hola');
    const data = JSON.parse((await call('GET', '/api/overview')).body);
    assert.equal(data.mode, 'demo');
    assert.equal(data.accounts.length, 4);
    assert.equal(data.version, 'v1.2');
  });
});

test('AJU: solo la propia app puede guardar ajustes, y solo ajustes', async () => {
  await withApp(async (call) => {
    const own = { 'content-type': 'application/json', origin: 'http://app.test:8080' };
    const save = (body: string, headers: Record<string, string> = own) => call('PUT', '/api/settings', undefined, { headers, body });
    const good = JSON.stringify({ aside: ['g1'], classNames: { A: ' Necesario ', B: '' }, follow: ['c1', 'c1'], otro: 1 });

    assert.deepEqual(JSON.parse((await call('GET', '/api/data')).body).settings, { aside: [], classNames: {}, follow: [] });
    assert.equal((await save(good, { ...own, origin: 'http://otra.test' })).status, 403);
    assert.equal((await save(good, { 'content-type': 'application/json' })).status, 403);
    assert.equal((await save(good, { ...own, 'content-type': 'text/plain' })).status, 403);
    for (const bad of ['', '{}', 'null', '{"aside":["<b>"],"classNames":{}}', '{"aside":[],"classNames":{"A":7}}', '{"aside":[],"classNames":[]}', '{"aside":[],"classNames":{},"follow":[1]}']) {
      assert.equal((await save(bad)).status, 400, bad);
    }
    assert.equal((await save(`{"aside":[],"classNames":{},"x":"${'x'.repeat(30_000)}"}`)).status, 400);
    assert.deepEqual(JSON.parse((await call('GET', '/api/data')).body).settings, { aside: [], classNames: {}, follow: [] });

    const saved = { aside: ['g1'], classNames: { A: 'Necesario' }, follow: ['c1'] };
    assert.deepEqual(JSON.parse((await save(good)).body), saved);
    assert.deepEqual(JSON.parse((await call('GET', '/api/data')).body).settings, saved);
    for (const path of ['/api/data', '/api/overview', '/api/sync', '/']) {
      assert.equal((await call('PUT', path, undefined, { headers: own, body: good })).status, 405, path);
    }
    assert.equal((await call('POST', '/api/settings', undefined, { headers: own, body: good })).status, 405);
  });
});

test('CAL-1: entrega los datos de los gráficos y solo admite consultarlos', async () => {
  await withApp(async (call) => {
    const data = JSON.parse((await call('GET', '/api/data')).body);
    assert.equal(data.accounts.length, 4);
    assert.ok(data.flows.length > 300);
    assert.equal((await call('POST', '/api/data')).status, 405);
  });
});

test('ACT-3 y ACT-4: al actualizar se cuenta lo que cambia y queda en el historial', async () => {
  await withApp(async (call) => {
    const json = async (path: string) => JSON.parse((await call('GET', path)).body);
    assert.deepEqual((await json('/api/history')).map((entry: { counts: { downloaded: number } }) => entry.counts.downloaded > 300), [true]);

    const { changes } = await json('/api/sync');
    assert.deepEqual(changes, { added: 3, edited: 1, removed: 0, assigned: 2, downloaded: 0 });
    assert.deepEqual(Object.values((await json('/api/sync')).changes), [0, 0, 0, 0, 0]);
    // El traspaso nuevo cuenta una vez.
    assert.deepEqual((await json('/api/sync')).changes, { added: 1, edited: 0, removed: 1, assigned: 0, downloaded: 0 });

    const [last, middle, first] = await json('/api/history');
    assert.deepEqual([last.counts.removed, middle.counts, first.counts.added], [1, changes, 0]);
    const detail = await json(`/api/history?id=${middle.id}`);
    assert.equal(detail.edited[0].before.amount - detail.edited[0].after.amount, 5_000);
    assert.equal((await call('GET', '/api/history?id=99')).status, 404);
    assert.equal((await call('GET', '/api/history?id=x')).status, 404);
  });
});

test('ACT-1: abrir la página no pide datos a YNAB', async () => {
  await withApp(async (call) => {
    for (const path of ['/', '/api/overview', '/api/data', '/api/history', '/api/status']) await call('GET', path);
    assert.equal(JSON.parse((await call('GET', '/api/history')).body).length, 1);
  });
});

test('MOV-6: el registro de cada cuenta suma su saldo', async () => {
  await withApp(async (call) => {
    const { accounts } = JSON.parse((await call('GET', '/api/overview')).body);
    for (const account of accounts) {
      const register = JSON.parse((await call('GET', `/api/register?account=${account.id}`)).body);
      assert.equal(register.reduce((total: number, item: { amount: number }) => total + item.amount, 0), account.balance, account.name);
    }
    assert.deepEqual(JSON.parse((await call('GET', '/api/register?account=no')).body), []);
  });
});

test('rechaza cualquier método que no sea de consulta', async () => {
  await withApp(async (call) => {
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      assert.equal((await call(method, '/api/overview')).status, 405, method);
    }
  });
});

test('solo responde a su propia dirección', async () => {
  await withApp(async (call) => {
    assert.equal((await call('GET', '/api/overview', 'malicioso.test')).status, 421);
    assert.equal((await call('GET', '/healthz', 'localhost')).status, 200);
  });
});

test('no sirve archivos de fuera de la carpeta web', async () => {
  await withApp(async (call) => {
    for (const path of ['/../secreto.txt', '/%2e%2e/secreto.txt', '/..%2fsecreto.txt']) {
      assert.equal((await call('GET', path)).status, 404, path);
    }
  });
});

test('impide que la página se conecte con otros servidores', async () => {
  await withApp(async (call) => {
    assert.match((await call('GET', '/')).csp, /connect-src 'self'/);
  });
});
