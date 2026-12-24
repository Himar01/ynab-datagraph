import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { Changes } from '../server/changes.ts';
import { getMeta, openReader, openWriter } from '../server/db.ts';
import { DemoSource, buildDemoPlan } from '../server/demo.ts';
import { overview } from '../server/queries.ts';
import { SyncService } from '../server/sync.ts';
import type { PlanSource } from '../server/sync.ts';
import { YnabError } from '../server/ynab/read-client.ts';
import type { PlanExport } from '../server/ynab/types.ts';
import { temporaryFolder } from './helpers.ts';

const TODAY = new Date('2026-12-22T12:00:00Z');

function setup(source: PlanSource) {
  const folder = temporaryFolder();
  const path = folder.path('test.sqlite');
  const writer = openWriter(path);
  const reader = openReader(path);
  const clock = { now: TODAY.getTime() };
  const recorded: Changes[] = [];
  const sync = new SyncService(writer, source, (changes) => recorded.push(changes), () => clock.now);
  const close = () => {
    reader.close();
    writer.close();
    folder.remove();
  };
  return { writer, reader, sync, recorded, clock, close };
}

// Devuelve las respuestas preparadas y apunta con qué versión se pidió cada una.
function scripted(responses: (PlanExport | Error)[]) {
  const asked: (number | null)[] = [];
  const source: PlanSource = {
    ready: true,
    choosePlan: async () => 'plan',
    load: async (_planId: string, knowledge: number | null) => {
      asked.push(knowledge);
      const next = responses.shift();
      if (next === undefined || next instanceof Error) throw next ?? new Error('Sin respuesta');
      return next;
    },
  };
  return { asked, source };
}

const account = (balance: number) => ({
  id: 'c', name: 'Cuenta', type: 'checking', on_budget: true, closed: false,
  balance, cleared_balance: balance, uncleared_balance: 0, deleted: false,
});
const transaction = (id: string, amount: number, deleted = false) => ({
  id, date: '2026-12-01', amount, cleared: 'cleared', approved: true, account_id: 'c', deleted,
});

test('los datos ficticios cuadran: saldos, transacciones divididas y meses', async () => {
  const { reader, sync, close } = setup(new DemoSource(TODAY));
  await sync.sync();
  const data = overview(reader);
  assert.equal(sync.status().error, null);
  assert.equal(data.accounts.length, 4);
  for (const item of data.accounts) assert.equal(item.computedBalance, item.balance, item.name);
  assert.equal(data.brokenSplits, 0);
  assert.equal(data.lastDate !== null && data.lastDate <= '2026-12-22', true);
  close();
});

test('los datos ficticios son siempre los mismos', () => {
  assert.deepEqual(buildDemoPlan(TODAY), buildDemoPlan(TODAY));
});

test('la segunda sincronización pide solo los cambios y aplica altas, ediciones y borrados', async () => {
  const { asked, source } = scripted([
    { plan: { id: 'plan', name: 'P', accounts: [account(300)], transactions: [transaction('a', 100), transaction('b', 200)] }, server_knowledge: 10 },
    { plan: { id: 'plan', name: 'P', accounts: [account(157)], transactions: [transaction('a', 150), transaction('b', 200, true), transaction('d', 7)] }, server_knowledge: 11 },
  ]);
  const { reader, sync, clock, close } = setup(source);
  await sync.sync();
  clock.now += 60_000;
  await sync.sync();

  assert.deepEqual(asked, [null, 10]);
  const data = overview(reader);
  assert.equal(data.transactions, 2);
  assert.equal(data.accounts[0]?.balance, 157);
  assert.equal(data.accounts[0]?.computedBalance, 157);
  close();
});

test('si una respuesta falla a medias no se guarda nada y se vuelve a pedir lo mismo', async () => {
  const broken = { ...transaction('z', 1), account_id: null } as unknown as ReturnType<typeof transaction>;
  const { asked, source } = scripted([
    { plan: { id: 'plan', name: 'P', accounts: [account(100)], transactions: [transaction('a', 100)] }, server_knowledge: 10 },
    { plan: { id: 'plan', name: 'P', accounts: [account(999)], transactions: [broken] }, server_knowledge: 11 },
    { plan: { id: 'plan', name: 'P' }, server_knowledge: 12 },
  ]);
  const { writer, reader, sync, clock, close } = setup(source);
  const log = console.error;
  console.error = () => {};
  await sync.sync();
  clock.now += 60_000;
  await sync.sync();
  console.error = log;

  assert.notEqual(sync.status().error, null);
  assert.equal(overview(reader).accounts[0]?.balance, 100);
  assert.equal(getMeta(writer, 'server_knowledge'), '10');
  clock.now += 60_000;
  await sync.sync();
  assert.deepEqual(asked, [null, 10, 10]);
  assert.equal(sync.status().error, null);
  close();
});

test('nunca hay dos sincronizaciones a la vez', async () => {
  const { asked, source } = scripted([{ plan: { id: 'plan', name: 'P' }, server_knowledge: 1 }]);
  const { sync, close } = setup(source);
  await Promise.all([sync.sync(), sync.sync(), sync.sync()]);
  assert.equal(asked.length, 1);
  close();
});

test('si YNAB avisa de demasiadas peticiones, espera antes de volver a pedir', async () => {
  const { asked, source } = scripted([new YnabError(429, 'límite'), { plan: { id: 'plan', name: 'P' }, server_knowledge: 1 }]);
  const { sync, clock, close } = setup(source);
  await sync.sync();
  clock.now += 5 * 60_000;
  await sync.sync();
  assert.equal(asked.length, 1);
  clock.now += 11 * 60_000;
  await sync.sync();
  assert.equal(asked.length, 2);
  close();
});

test('la conexión de los gráficos no puede escribir', () => {
  const { reader, close } = setup(new DemoSource(TODAY));
  assert.throws(() => reader.exec("INSERT INTO meta (key, value) VALUES ('x', 'y')"), /readonly/);
  close();
});
