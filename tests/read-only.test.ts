// Requisito principal del proyecto: nada puede modificar datos en YNAB.
// Estas pruebas fallan si aparece otra vía de acceso a la red o un método que no sea de lectura.

import './spanish.ts';

import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { test } from 'node:test';

import { YnabReader } from '../server/ynab/read-client.ts';
import { fakeNetwork } from './helpers.ts';

const READ_CLIENT = 'server/ynab/read-client.ts';
const OAUTH = 'server/ynab/oauth.ts';
const PLAN_ID = '00000000-0000-4000-8000-000000000001';

function sources(folder: string): string[] {
  return readdirSync(folder).flatMap((name) => {
    const path = `${folder}/${name}`;
    return statSync(join(path)).isDirectory() ? sources(path) : [path];
  });
}

const read = (path: string): string => readFileSync(path, 'utf8');

test('solo dos módulos pueden usar la red', () => {
  const network = /\bfetch\b|\bWebSocket\b|\bEventSource\b|node:(https|http2|net|tls|dgram|child_process)|\brequest\s*\(\s*['"`]/;
  const found = sources('server').filter((path) => network.test(read(path)));
  assert.deepEqual(found.sort(), [OAUTH, READ_CLIENT]);
});

test('el servidor web solo importa de node:http lo necesario para escuchar', () => {
  for (const path of sources('server')) {
    for (const line of read(path).split('\n')) {
      if (line.includes("'node:http'") && !line.startsWith('import type')) {
        assert.equal(line, "import { createServer } from 'node:http';", path);
      }
    }
  }
});

test('el cliente de datos solo contiene peticiones GET a la API de YNAB', () => {
  const code = read(READ_CLIENT);
  assert.deepEqual([...code.matchAll(/method:\s*(.+),/g)].map((match) => match[1]), ["'GET'"]);
  assert.doesNotMatch(code, /POST|PUT|PATCH|DELETE|body:/);
  assert.deepEqual([...code.matchAll(/https?:\/\/[^'"`]+/g)].map((match) => match[0]), ['https://api.ynab.com/v1']);
});

test('la autorización pide solo lectura y su único POST va a la dirección de autenticación', () => {
  const code = read(OAUTH);
  assert.deepEqual([...code.matchAll(/method:\s*(.+),/g)].map((match) => match[1]), ["'POST'"]);
  assert.equal([...code.matchAll(/await request\(TOKEN_URL,/g)].length, 1);
  assert.equal([...code.matchAll(/\brequest\(/g)].length, 1);
  assert.match(code, /const READ_ONLY = 'read-only';/);
  assert.deepEqual([...code.matchAll(/https?:\/\/[^'"`]+/g)].map((match) => match[0]).sort(), [
    'https://app.ynab.com/oauth/authorize',
    'https://app.ynab.com/oauth/token',
  ]);
});

test('todas las funciones del cliente hacen GET', async () => {
  const { calls, request } = fakeNetwork([
    [200, { data: { plans: [] } }],
    [200, { data: { plan: { id: PLAN_ID, name: 'x' }, server_knowledge: 5 } }],
    [200, { data: { plan: { id: PLAN_ID, name: 'x' }, server_knowledge: 6 } }],
  ]);
  const reader = new YnabReader(async () => 'token', request);
  await reader.listPlans();
  await reader.exportPlan(PLAN_ID, null);
  await reader.exportPlan(PLAN_ID, 5);

  assert.deepEqual(calls.map((call) => [call.method, call.body]), [['GET', ''], ['GET', ''], ['GET', '']]);
  assert.deepEqual(calls.map((call) => call.url), [
    'https://api.ynab.com/v1/plans',
    `https://api.ynab.com/v1/plans/${PLAN_ID}`,
    `https://api.ynab.com/v1/plans/${PLAN_ID}?last_knowledge_of_server=5`,
  ]);
  const functions = Object.getOwnPropertyNames(YnabReader.prototype).filter((name) => name !== 'constructor');
  assert.deepEqual(functions.sort(), ['exportPlan', 'listPlans']);
});

test('un identificador de plan manipulado no llega a la red', async () => {
  const { calls, request } = fakeNetwork([]);
  const reader = new YnabReader(async () => 'token', request);
  await assert.rejects(reader.exportPlan('../user', null));
  assert.equal(calls.length, 0);
});
