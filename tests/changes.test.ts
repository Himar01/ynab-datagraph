// Detección de cambios al actualizar, con casos hechos a mano.

import './spanish.ts';

import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { test } from 'node:test';

import { countChanges } from '../server/changes.ts';
import type { Changes } from '../server/changes.ts';
import { openWriter } from '../server/db.ts';
import { HistoryStore } from '../server/history.ts';
import { loadRegister } from '../server/movements.ts';
import { SyncService } from '../server/sync.ts';
import type { Category, Plan, Transaction } from '../server/ynab/types.ts';
import { account, category, move } from './helpers-plan.ts';
import { temporaryFolder } from './helpers.ts';

const month = (name: string, budgeted: Record<string, number>) => ({
  month: `${name}-01`, income: 0, budgeted: 0, activity: 0, to_be_budgeted: 0, deleted: false,
  categories: Object.entries(budgeted).map(([id, amount]): Category => ({ ...category(id, 'casa'), budgeted: amount })),
});
const item = (id: string, amount: number, extra: Partial<Transaction> = {}): Transaction => move('2026-12-10', amount, { id, category_id: 'comida', ...extra });

const START: Partial<Plan> = {
  accounts: [account('banco'), account('ahorro')],
  category_groups: [{ id: 'casa', name: 'Casa', hidden: false, internal: false, deleted: false }],
  categories: [category('comida', 'casa'), category('luz', 'casa')],
  payees: [{ id: 'tienda', name: 'Tienda', deleted: false }],
  transactions: [item('a', -20_000), item('b', -5_000), item('c', -7_000), item('d', -30_000, { category_id: null })],
  subtransactions: [
    { id: 'd1', transaction_id: 'd', amount: -10_000, category_id: 'comida', deleted: false },
    { id: 'd2', transaction_id: 'd', amount: -20_000, category_id: 'luz', deleted: false },
  ],
  months: [month('2026-12', { comida: 100_000, luz: 50_000 })],
};

// Descarga `START` y después cada una de las respuestas. Devuelve los cambios anotados.
async function run(replies: Partial<Plan>[], work: (recorded: Changes[], tools: { path: string; sync: SyncService }) => void | Promise<void>) {
  const folder = temporaryFolder();
  const writer = openWriter(folder.path('copia.sqlite'));
  const recorded: Changes[] = [];
  const queue = [START, ...replies];
  const kept = new Map<string, Transaction>();
  let knowledge = 0;
  // Los saldos van siempre al día, como en YNAB: si no cuadraran, se descargaría todo (ACT-7).
  const next = (): Partial<Plan> => {
    const reply = queue.shift()!;
    for (const one of reply.transactions ?? []) kept.set(one.id, one);
    const balance = (id: string) => [...kept.values()].filter((one) => one.account_id === id && !one.deleted).reduce((sum, one) => sum + one.amount, 0);
    return { ...reply, accounts: START.accounts!.map((one) => ({ ...one, balance: balance(one.id) })) };
  };
  const source = {
    ready: true, minIntervalMs: 0, choosePlan: async () => 'plan',
    load: async () => ({ plan: { id: 'plan', name: 'P', ...next() }, server_knowledge: ++knowledge }),
  };
  const sync = new SyncService(writer, source, (changes) => recorded.push(changes));
  try {
    for (let count = queue.length; count > 0; count--) assert.equal((await sync.sync()).error, null);
    await work(recorded, { path: folder.path('copia.sqlite'), sync });
  } finally {
    writer.close();
    folder.remove();
  }
}

test('ACT-4: la primera descarga se anota con su total', async () => {
  await run([], (recorded) => assert.deepEqual(recorded.map(countChanges), [{ added: 0, edited: 0, removed: 0, assigned: 0, downloaded: 4 }]));
});

test('ACT-3 y ACT-4: altas, ediciones con su antes y después, borrados y asignaciones', async () => {
  const reply = {
    transactions: [item('a', -25_000), item('b', -5_000, { deleted: true }), item('n', -1_000, { payee_id: 'tienda' }), item('m', -2_000)],
    months: [month('2026-12', { comida: 120_000, luz: 50_000 }), month('2027-01', { comida: 0, luz: 60_000 })],
  };
  await run([reply], ([, changes]) => {
    assert.deepEqual(changes!.added.map((one) => [one.id, one.payee]), [['m', 'Sin beneficiario'], ['n', 'Tienda']]);
    assert.deepEqual(changes!.edited.map(({ before, after }) => [before.amount, after.amount]), [[-20_000, -25_000]]);
    assert.deepEqual(changes!.removed.map((one) => one.id), ['b']);
    assert.deepEqual(changes!.assigned, [
      { month: '2027-01', category: 'luz', before: 0, after: 60_000 }, { month: '2026-12', category: 'comida', before: 100_000, after: 120_000 },
    ]);
  });
});

test('ACT-3: conciliar, aprobar o repetir lo mismo no es un cambio', async () => {
  const reply = { transactions: [item('a', -20_000, { cleared: 'reconciled', approved: false, flag_color: 'red' })], months: START.months };
  await run([reply, {}], (recorded) => assert.equal(recorded.length, 1));
});

test('ACT-4: cambiar el reparto de un movimiento dividido es una edición, aunque solo lleguen sus partes', async () => {
  const subtransactions = [
    { id: 'd1', transaction_id: 'd', amount: -12_000, category_id: 'comida', deleted: false },
    { id: 'd2', transaction_id: 'd', amount: -18_000, category_id: 'luz', deleted: false },
  ];
  await run([{ subtransactions }], ([, changes]) => {
    assert.equal(countChanges(changes!).edited, 1);
    const [{ before, after }] = changes!.edited as [Changes['edited'][number]];
    assert.deepEqual([before.category, before.parts!.map((part) => part.amount), after.parts!.map((part) => part.amount)], ['comida + luz', [-10_000, -20_000], [-12_000, -18_000]]);
  });
});

test('ACT-3: un traspaso son dos movimientos, pero cuenta como uno', async () => {
  const pair = (deleted: boolean, amount: number) => [
    item('t1', -amount, { category_id: null, transfer_account_id: 'ahorro', transfer_transaction_id: 't2', deleted }),
    item('t2', amount, { category_id: null, account_id: 'ahorro', transfer_account_id: 'banco', transfer_transaction_id: 't1', deleted }),
  ];
  await run([{ transactions: pair(false, 100) }, { transactions: pair(false, 200) }, { transactions: pair(true, 200) }], ([, first, second, third]) => {
    assert.deepEqual(first!.added.map((one) => [one.payee, one.category, one.amount]), [['Traspaso a ahorro', 'Traspaso', -100]]);
    assert.equal(second!.edited.length, 1);
    assert.equal(third!.removed.length, 1);
  });
});

test('ACT-5: el historial está en otro archivo y sigue igual si se reconstruye la copia', async () => {
  const folder = temporaryFolder();
  const history = new HistoryStore(folder.path('ajustes.sqlite'));
  await run([{ transactions: [item('n', -1_000)] }], (recorded) => {
    recorded.forEach((changes, index) => history.add(changes, new Date(Date.UTC(2026, 11, index + 1))));
  });
  history.close();
  const again = new HistoryStore(folder.path('ajustes.sqlite'));
  assert.deepEqual(again.list().map((entry) => [entry.at.slice(0, 10), entry.counts.added, entry.counts.downloaded]), [['2026-12-02', 1, 0], ['2026-12-01', 0, 4]]);
  assert.equal(again.read(2)!.added[0]!.amount, -1_000);
  again.close();
  folder.remove();
});

test('ACT-5: un historial anterior a la v1.5 se conserva y admite entradas de la revisión semanal', () => {
  const folder = temporaryFolder();
  const old = new DatabaseSync(folder.path('ajustes.sqlite'));
  old.exec('CREATE TABLE history (id INTEGER PRIMARY KEY, at TEXT NOT NULL, counts TEXT NOT NULL, changes TEXT NOT NULL)');
  const none = { added: [], edited: [], removed: [], assigned: [], downloaded: 3 };
  old.prepare('INSERT INTO history (at, counts, changes) VALUES (?, ?, ?)').run('2026-12-01T00:00:00.000Z', JSON.stringify(countChanges(none)), JSON.stringify(none));
  old.close();
  const history = new HistoryStore(folder.path('ajustes.sqlite'));
  assert.equal(history.add(none, new Date('2026-12-08T00:00:00Z'), true), 2);
  assert.deepEqual(history.list().map((entry) => [entry.id, entry.weekly, entry.counts.downloaded]), [[2, true, 3], [1, false, 3]]);
  history.close();
  folder.remove();
});

test('ACT-4: si no se puede anotar el cambio, tampoco se guardan los datos', async () => {
  const folder = temporaryFolder();
  const writer = openWriter(folder.path('copia.sqlite'));
  const source = { ready: true, minIntervalMs: 0, choosePlan: async () => 'plan', load: async () => ({ plan: { id: 'plan', name: 'P', ...START }, server_knowledge: 1 }) };
  const sync = new SyncService(writer, source, () => {
    throw new Error('disco lleno');
  });
  const log = console.error;
  console.error = () => {};
  const { error, changes, syncedAt } = await sync.sync();
  console.error = log;
  assert.deepEqual([typeof error, changes, syncedAt], ['string', null, null]);
  writer.close();
  folder.remove();
});

test('MOV-6: el registro enseña traspasos, repartos y notas', async () => {
  const transactions = [
    item('t1', -100, { category_id: null, transfer_account_id: 'ahorro', transfer_transaction_id: 't2', memo: 'Para luego', date: '2026-12-20' }),
    item('t2', 100, { category_id: null, account_id: 'ahorro', transfer_account_id: 'banco', transfer_transaction_id: 't1', date: '2026-12-20' }),
  ];
  await run([{ transactions }], (_, { path }) => {
    const db = openWriter(path);
    const [first, ...rest] = loadRegister(db, 'banco');
    assert.deepEqual([first!.payee, first!.memo, rest.length], ['Traspaso a ahorro', 'Para luego', 4]);
    assert.deepEqual(loadRegister(db, 'ahorro').map((one) => [one.payee, one.amount]), [['Traspaso desde banco', 100]]);
    assert.equal(rest.find((one) => one.id === 'd')!.category, 'comida + luz');
    db.close();
  });
});

test('ACT-1 y ACT-9: el único temporizador es el de la revisión semanal, y solo con YNAB', () => {
  const read = (path: string): string => readFileSync(path, 'utf8');
  for (const path of ['server/sync.ts', 'server/http.ts']) assert.doesNotMatch(read(path), /setInterval|setTimeout/, path);
  assert.equal([...read('server/main.ts').matchAll(/setInterval|setTimeout/g)].length, 1);
  assert.match(read('server/main.ts'), /\} else \{\n.*\n  setInterval\(\(\) => \{\n    sync\.reviewIfDue\(\)/);
  assert.equal([...read('server/http.ts').matchAll(/reviewIfDue/g)].length, 0);
  assert.equal([...read('server/http.ts').matchAll(/sync\.sync\(/g)].length, 1);
  assert.match(read('server/main.ts'), /if \(demo\) \{\n  history\.clear\(\);\n  await demo\.prepare\(sync\);\n\} else/);
  assert.equal([...read('server/main.ts').matchAll(/sync\.sync\(/g)].length, 0);
});
