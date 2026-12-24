// Movimientos repetidos (etapa 3.5): YNAB esconde la copia importada de un movimiento emparejado,
// pero al pedir solo los cambios la manda como si fuera uno más.

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { countChanges } from '../server/changes.ts';
import type { Changes } from '../server/changes.ts';
import { openWriter } from '../server/db.ts';
import { VisibleError } from '../server/errors.ts';
import { loadRegister } from '../server/movements.ts';
import { overview } from '../server/queries.ts';
import { SyncService } from '../server/sync.ts';
import type { PlanSource } from '../server/sync.ts';
import type { Payee, PlanExport, Transaction } from '../server/ynab/types.ts';
import { account, category, move } from './helpers-plan.ts';
import { temporaryFolder } from './helpers.ts';

const HOUR = 60 * 60_000;
const DAY = 24 * HOUR;

// Se comporta como YNAB: `real` es lo que enseña, y `news` lo que manda al pedir solo los cambios.
class FakeYnab implements PlanSource {
  readonly ready = true;
  readonly minIntervalMs = 0;
  readonly asked: ('todo' | 'cambios')[] = [];
  real: Transaction[];
  news: Transaction[] = [];
  payees: Payee[] = [{ id: 'tienda', name: 'Tienda', deleted: false }];
  failing: 'todo' | 'cambios' | null = null;
  #knowledge = 1;

  constructor(real: Transaction[]) {
    this.real = real;
  }

  choosePlan = async (): Promise<string> => 'plan';

  // Lo que cambia el usuario: queda en YNAB y sale entre los cambios.
  change(...items: Transaction[]): void {
    for (const item of items) {
      this.real = this.real.filter((other) => other.id !== item.id);
      if (!item.deleted) this.real.push(item);
      this.news.push(item);
    }
  }

  async load(_plan: string, knowledge: number | null): Promise<PlanExport> {
    const kind = knowledge === null ? 'todo' : 'cambios';
    this.asked.push(kind);
    if (this.failing === kind) throw new VisibleError('YNAB no responde.');
    const balance = this.real.reduce((sum, item) => sum + item.amount, 0);
    const base = { id: 'plan', name: 'P', accounts: [{ ...account('banco'), balance, cleared_balance: balance }], payees: this.payees };
    const transactions = kind === 'todo' ? this.real : this.news;
    this.news = [];
    return { plan: { ...base, transactions, ...(kind === 'todo' && { categories: [category('comida', 'casa')] }) }, server_knowledge: ++this.#knowledge };
  }
}

const buy = (id: string, amount: number, extra: Partial<Transaction> = {}): Transaction => move('2026-11-28', amount, { id, payee_id: 'tienda', category_id: 'comida', ...extra });

// El que se queda y su copia del banco. Los dos llevan la marca.
const pair = (id: string, amount: number): [Transaction, Transaction] => [
  buy(id, amount, { matched_transaction_id: `${id}-banco` }),
  buy(`${id}-banco`, amount, { date: '2026-11-29', payee_id: null, category_id: null, approved: false, matched_transaction_id: id }),
];

async function withYnab(real: Transaction[], work: (tools: {
  ynab: FakeYnab; sync: SyncService; recorded: Changes[]; clock: { now: number }; ids: () => string[]; gap: () => number;
}) => Promise<void>) {
  const folder = temporaryFolder();
  const writer = openWriter(folder.path('copia.sqlite'));
  const ynab = new FakeYnab(real);
  const recorded: Changes[] = [];
  const clock = { now: Date.UTC(2027, 0, 4, 9) };
  const sync = new SyncService(writer, ynab, (changes) => recorded.push(changes), () => clock.now);
  try {
    await sync.sync();
    await work({
      ynab, sync, recorded, clock,
      ids: () => loadRegister(writer, 'banco').map((item) => item.id).sort(),
      gap: () => overview(writer).accounts.reduce((sum, item) => sum + Math.abs(item.balance - item.computedBalance), 0),
    });
  } finally {
    writer.close();
    folder.remove();
  }
}

test('ACT-6: la copia del banco de un movimiento emparejado no se cuenta', async () => {
  const [mine, copy] = pair('traspaso', 353_000);
  await withYnab([buy('a', -20_000), buy('traspaso', 353_000)], async ({ ynab, sync, ids, gap }) => {
    ynab.change(mine);
    ynab.news.push(copy);
    assert.equal((await sync.sync()).error, null);
    assert.deepEqual([ids(), gap()], [['a', 'traspaso'], 0]);
    assert.deepEqual(ynab.asked, ['todo', 'cambios', 'todo']);
  });
});

test('ACT-6: tampoco si las copias se compensan y el saldo cuadra', async () => {
  const [[mine, copy], [other, otherCopy]] = [pair('entra', 50_000), pair('sale', -50_000)];
  await withYnab([mine, other], async ({ ynab, sync, ids }) => {
    ynab.news.push(copy, otherCopy);
    await sync.sync();
    assert.deepEqual(ids(), ['entra', 'sale']);
  });
});

test('ACT-6: dos compras iguales el mismo día, sin emparejar, cuentan las dos', async () => {
  await withYnab([buy('a', -3_000)], async ({ ynab, sync, ids, gap }) => {
    ynab.change(buy('b', -3_000));
    await sync.sync();
    assert.deepEqual([ids(), gap()], [['a', 'b'], 0]);
    assert.deepEqual(ynab.asked, ['todo', 'cambios'], 'si todo cuadra, una sola petición');
  });
});

test('ACT-7: si algo no cuadra, se descarga todo y se arregla', async () => {
  await withYnab([buy('a', -20_000), buy('b', -5_000)], async ({ ynab, sync, ids, gap }) => {
    // YNAB lo quita sin avisar.
    ynab.real = ynab.real.filter((item) => item.id !== 'b');
    await sync.sync();
    assert.deepEqual([ids(), gap()], [['a'], 0]);
    assert.deepEqual(ynab.asked, ['todo', 'cambios', 'todo']);
  });
});

test('ACT-7: si ni así cuadra, se guarda lo de YNAB y no se repite', async () => {
  await withYnab([buy('a', -20_000)], async ({ ynab, sync, gap }) => {
    const load = ynab.load.bind(ynab);
    ynab.load = async (plan, knowledge) => {
      const data = await load(plan, knowledge);
      data.plan.accounts![0]!.balance += 1_000;
      return data;
    };
    const { error, reason } = await sync.sync();
    assert.deepEqual([error, reason, gap()], [null, 'gap', 1_000]);
    assert.deepEqual(ynab.asked, ['todo', 'cambios', 'todo']);
  });
});

test('si falla la descarga completa, se queda la copia que había y se vuelve a pedir', async () => {
  const [mine, copy] = pair('traspaso', 353_000);
  await withYnab([buy('a', -20_000)], async ({ ynab, sync, recorded, ids }) => {
    ynab.change(mine);
    ynab.news.push(copy);
    ynab.failing = 'todo';
    const { error, changes, syncedAt } = await sync.sync();
    assert.deepEqual([error, changes, syncedAt, ids(), recorded.length], ['YNAB no responde.', null, '2027-01-04T09:00:00.000Z', ['a'], 1]);
    assert.equal(sync.status().downloading, null);
    // YNAB vuelve a mandar esos cambios, porque la app no se los ha apuntado como recibidos.
    ynab.failing = null;
    ynab.news.push(mine, copy);
    await sync.sync();
    assert.deepEqual(ids(), ['a', 'traspaso']);
  });
});

test('ACT-8: tras descargar todo, el historial solo enseña lo que ha cambiado', async () => {
  const [mine, copy] = pair('nuevo', -9_000);
  await withYnab([buy('a', -20_000), buy('b', -5_000), buy('c', -7_000)], async ({ ynab, sync, recorded }) => {
    ynab.change(mine, buy('a', -21_000));
    ynab.news.push(copy);
    ynab.real = ynab.real.filter((item) => item.id !== 'b');
    const { changes, reason } = await sync.sync();
    assert.deepEqual(changes, { added: 1, edited: 1, removed: 1, assigned: 0, downloaded: 0 });
    assert.equal(reason, 'matched');
    const last = recorded.at(-1)!;
    assert.deepEqual([last.added[0]!.id, last.edited[0]!.after.amount, last.removed[0]!.id], ['nuevo', -21_000, 'b']);
  });
});

test('ACT-8: un beneficiario con otro nombre no convierte en editados todos sus movimientos', async () => {
  await withYnab([buy('a', -20_000), buy('b', -5_000)], async ({ ynab, sync, recorded }) => {
    ynab.payees = [{ id: 'tienda', name: 'La tienda de siempre', deleted: false }];
    const { changes } = await sync.sync(true);
    assert.equal(Object.values(changes!).some((count) => count > 0), false);
    assert.equal(recorded.length, 1);
  });
});

test('ACT-8: un traspaso que desaparece cuenta como un solo borrado', async () => {
  const out = buy('sale', -60_000, { transfer_account_id: 'banco', transfer_transaction_id: 'entra' });
  const into = buy('entra', 60_000, { transfer_account_id: 'banco', transfer_transaction_id: 'sale' });
  await withYnab([buy('a', -20_000), out, into], async ({ ynab, sync }) => {
    ynab.real = ynab.real.filter((item) => item.id === 'a');
    assert.equal((await sync.sync(true)).changes!.removed, 1);
  });
});

test('ACT-9: la revisión semanal espera 7 días, y cualquier descarga completa vuelve a empezar la cuenta', async () => {
  await withYnab([buy('a', -20_000), buy('b', -5_000)], async ({ ynab, sync, clock, ids }) => {
    // Desaparecen sin aviso, y entre los dos no cambian el saldo.
    ynab.real.push(buy('x', -1_000), buy('y', 1_000));
    await sync.sync(true);
    ynab.real = ynab.real.filter((item) => !['x', 'y'].includes(item.id));
    ynab.asked.length = 0;

    clock.now += 6 * DAY;
    await sync.reviewIfDue();
    assert.deepEqual([ynab.asked, sync.status().weekly], [[], null]);
    await sync.sync();
    assert.deepEqual([ynab.asked, ids().length], [['cambios'], 4], 'pidiendo solo los cambios no se nota');

    clock.now += DAY;
    await sync.reviewIfDue();
    assert.deepEqual(ids(), ['a', 'b']);
    const { weekly } = sync.status();
    assert.deepEqual([weekly!.at, weekly!.changes.removed], [new Date(clock.now).toISOString(), 2]);
    clock.now += 6 * DAY;
    await sync.reviewIfDue();
    assert.deepEqual(ynab.asked, ['cambios', 'todo']);
  });
});

test('ACT-9: si falla, se queda todo igual y lo intenta a la hora siguiente', async () => {
  await withYnab([buy('a', -20_000)], async ({ ynab, sync, clock }) => {
    clock.now += 7 * DAY;
    ynab.failing = 'todo';
    await sync.reviewIfDue();
    assert.deepEqual([sync.status().weekly, sync.status().syncedAt], [null, '2027-01-04T09:00:00.000Z']);
    ynab.failing = null;
    clock.now += HOUR;
    await sync.reviewIfDue();
    assert.notEqual(sync.status().weekly, null);
    assert.equal(sync.status().error, null);
  });
});

test('ACT-9: al pulsar «Actualizar» con la semanal pendiente, ya se descarga todo', async () => {
  await withYnab([buy('a', -20_000)], async ({ ynab, sync, clock }) => {
    clock.now += 8 * DAY;
    assert.equal((await sync.sync()).reason, 'weekly');
    assert.deepEqual([ynab.asked, sync.status().weekly], [['todo', 'todo'], null], 'no la ha hecho el servidor solo');
  });
});

test('ACT-9: una copia anterior a la v1.5 no se revisa sola al estrenarla', async () => {
  const folder = temporaryFolder();
  const writer = openWriter(folder.path('copia.sqlite'));
  const ynab = new FakeYnab([buy('a', -20_000)]);
  const clock = { now: Date.UTC(2027, 0, 4) };
  const sync = new SyncService(writer, ynab, () => {}, () => clock.now);
  await sync.sync();
  writer.exec("DELETE FROM meta WHERE key = 'full_at'");
  clock.now += DAY;
  await sync.reviewIfDue();
  assert.deepEqual(ynab.asked, ['todo']);
  assert.equal((await sync.sync()).reason, 'weekly', 'pero al pulsar el botón se comprueba todo');
  writer.close();
  folder.remove();
});

test('ACT-11: mientras se descarga todo, el estado dice por qué', async () => {
  const [mine, copy] = pair('traspaso', 353_000);
  await withYnab([buy('a', -20_000)], async ({ ynab, sync }) => {
    ynab.change(mine);
    ynab.news.push(copy);
    const seen: unknown[] = [];
    const load = ynab.load.bind(ynab);
    ynab.load = async (plan, knowledge) => {
      seen.push([knowledge === null, sync.status().running, sync.status().downloading]);
      return load(plan, knowledge);
    };
    await sync.sync();
    assert.deepEqual(seen, [[false, true, null], [true, true, 'matched']]);
    assert.deepEqual([sync.status().running, sync.status().downloading], [false, null]);
  });
});
