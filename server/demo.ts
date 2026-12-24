// Datos ficticios con la misma forma que los de YNAB, para probar la app sin conectar ninguna cuenta.

import { tr } from './language.ts';
import type { PlanSource } from './sync.ts';
import type {
  Account,
  Category,
  CategoryGroup,
  Month,
  Payee,
  Plan,
  PlanExport,
  ScheduledTransaction,
  SubTransaction,
  Transaction,
} from './ynab/types.ts';

const MONTHS = 24;
const PLAN_ID = demoId(1);

const CHECKING = demoId(10);
const SAVINGS = demoId(11);
const CARD = demoId(12);
const INVESTMENTS = demoId(13);

const INFLOW = demoId(100);
const RENT = demoId(101);
const UTILITIES = demoId(102);
const SUBSCRIPTIONS = demoId(103);
const GROCERIES = demoId(104);
const RESTAURANTS = demoId(105);
const TRANSPORT = demoId(106);
const LEISURE = demoId(107);
const CLOTHES = demoId(108);
const TRAVEL = demoId(109);
const INVESTING = demoId(110);

const ACCOUNTS: [string, string, string, boolean][] = [
  [CHECKING, tr('Cuenta corriente', 'Checking account'), 'checking', true],
  [SAVINGS, tr('Ahorro', 'Savings'), 'savings', true],
  [CARD, tr('Tarjeta de crédito', 'Credit card'), 'creditCard', true],
  [INVESTMENTS, tr('Inversiones', 'Investments'), 'otherAsset', false],
];

const GROUPS: [string, string, boolean, [string, string][]][] = [
  [demoId(50), 'Internal Master Category', true, [[INFLOW, 'Inflow: Ready to Assign']]],
  [demoId(51), tr('A - Gastos fijos', 'A - Fixed costs'), false, [[RENT, tr('Alquiler', 'Rent')], [UTILITIES, tr('Suministros', 'Utilities')], [SUBSCRIPTIONS, tr('Suscripciones', 'Subscriptions')]]],
  [demoId(52), tr('B - Día a día', 'B - Day to day'), false, [[GROCERIES, tr('Supermercado', 'Groceries')], [RESTAURANTS, tr('Restaurantes', 'Eating out')], [TRANSPORT, tr('Transporte', 'Transport')]]],
  [demoId(53), tr('B - Gastos variables - Ocasionales', 'B - Variable costs - Occasional'), false, [[LEISURE, tr('Ocio', 'Leisure')], [CLOTHES, tr('Ropa', 'Clothing')], [TRAVEL, tr('Viajes', 'Travel')]]],
  [demoId(54), tr('A - Ahorro e inversión', 'A - Savings and investing'), false, [[INVESTING, tr('Aportación a inversiones', 'Investment contributions')]]],
];

export function demoId(n: number): string {
  return `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
}

export function buildDemoPlan(today: Date): Plan {
  const random = seededRandom(7);
  const lastDay = isoDate(today);
  const payees = new Map<string, Payee>();
  const transactions: Transaction[] = [];
  const subtransactions: SubTransaction[] = [];
  let nextId = 10_000;

  const newId = (): string => demoId(nextId++);
  const euros = (min: number, max: number): number => Math.round((min + random() * (max - min)) * 100) * 10;

  function payeeId(name: string, transferTo: string | null = null): string {
    const known = payees.get(name);
    if (known !== undefined) return known.id;
    const payee = { id: newId(), name, transfer_account_id: transferTo, deleted: false };
    payees.set(name, payee);
    return payee.id;
  }

  function add(date: string, account: string, payee: string, category: string | null, amount: number): Transaction {
    const transaction: Transaction = {
      id: newId(),
      date,
      amount,
      memo: null,
      cleared: 'cleared',
      approved: true,
      flag_color: null,
      account_id: account,
      payee_id: payeeId(payee),
      category_id: category,
      transfer_account_id: null,
      transfer_transaction_id: null,
      deleted: false,
    };
    // Lo que caería después de hoy se descarta: YNAB no lo mostraría todavía.
    if (date <= lastDay) transactions.push(transaction);
    return transaction;
  }

  function transfer(date: string, from: string, to: string, category: string | null, amount: number): void {
    const nameOf = (id: string): string => `Transfer : ${ACCOUNTS.find((account) => account[0] === id)?.[1]}`;
    payeeId(nameOf(from), from);
    payeeId(nameOf(to), to);
    const out = add(date, from, nameOf(to), category, -amount);
    const into = add(date, to, nameOf(from), null, amount);
    out.transfer_account_id = to;
    out.transfer_transaction_id = into.id;
    into.transfer_account_id = from;
    into.transfer_transaction_id = out.id;
  }

  function split(date: string, account: string, payee: string, parts: [string, number][]): void {
    const total = parts.reduce((sum, [, amount]) => sum + amount, 0);
    const parent = add(date, account, payee, null, total);
    if (date > lastDay) return;
    for (const [category, amount] of parts) {
      subtransactions.push({
        id: newId(),
        transaction_id: parent.id,
        amount,
        memo: null,
        payee_id: null,
        category_id: category,
        transfer_account_id: null,
        deleted: false,
      });
    }
  }

  const months: string[] = [];
  for (let back = MONTHS - 1; back >= 0; back--) {
    months.push(isoDate(new Date(Date.UTC(today.getUTCFullYear(), today.getUTCMonth() - back, 1))));
  }

  months.forEach((month, index) => {
    const day = (n: number): string => `${month.slice(0, 8)}${String(n).padStart(2, '0')}`;
    if (index === 0) {
      add(day(1), CHECKING, 'Starting Balance', INFLOW, 2_400_000);
      add(day(1), SAVINGS, 'Starting Balance', INFLOW, 6_000_000);
      add(day(1), INVESTMENTS, 'Starting Balance', null, 3_500_000);
    }
    const inflation = 1 + index * 0.004;
    const summer = ['07', '08'].includes(month.slice(5, 7));

    add(day(1), CHECKING, tr('Empresa S.L.', 'Employer Ltd.'), INFLOW, index < 12 ? 2_150_000 : 2_280_000);
    add(day(2), CHECKING, tr('Casero', 'Landlord'), RENT, index < 12 ? -780_000 : -805_000);
    add(day(5), CHECKING, tr('Compañía eléctrica', 'Electricity company'), UTILITIES, -euros(45, 95));
    add(day(8), CARD, 'Streaming', SUBSCRIPTIONS, index < 15 ? -12_990 : -14_990);
    add(day(12), CARD, tr('Gimnasio', 'Gym'), SUBSCRIPTIONS, -34_900);
    for (const n of [3, 10, 17, 24]) add(day(n), CARD, tr('Supermercado', 'Supermarket'), GROCERIES, -Math.round(euros(48, 92) * inflation / 10) * 10);
    for (const n of [6, 14, 21, 27]) add(day(n), CARD, tr('Restaurante', 'Restaurant'), RESTAURANTS, -euros(14, 46));
    for (const n of [4, 18]) add(day(n), CHECKING, tr('Gasolinera', 'Petrol station'), TRANSPORT, -euros(35, 60));
    add(day(20), CARD, tr('Cine y conciertos', 'Cinema and concerts'), LEISURE, -euros(15, 70));
    split(day(15), CARD, tr('Centro comercial', 'Shopping centre'), [[CLOTHES, -euros(20, 80)], [GROCERIES, -euros(10, 30)]]);
    if (index % 4 === 2) add(day(22), CARD, tr('Centro comercial', 'Shopping centre'), CLOTHES, 25_000);
    if (summer) add(day(9), CARD, tr('Agencia de viajes', 'Travel agency'), TRAVEL, -euros(420, 760));
    transfer(day(25), CHECKING, SAVINGS, null, 200_000);
    transfer(day(26), CHECKING, INVESTMENTS, INVESTING, 100_000);
    transfer(day(28), CHECKING, CARD, null, summer ? 1_100_000 : 560_000);
  });

  const accounts: Account[] = ACCOUNTS.map(([id, name, type, onBudget]) => {
    const balance = transactions
      .filter((transaction) => transaction.account_id === id)
      .reduce((sum, transaction) => sum + transaction.amount, 0);
    return {
      id,
      name,
      type,
      on_budget: onBudget,
      closed: false,
      balance,
      cleared_balance: balance,
      uncleared_balance: 0,
      deleted: false,
    };
  });

  const groups: CategoryGroup[] = GROUPS.map(([id, name, internal]) => ({ id, name, hidden: false, internal, deleted: false }));
  const scheduled = buildScheduled(today, payeeId);
  const monthRows = buildMonths(months, transactions, subtransactions);

  return {
    id: PLAN_ID,
    name: tr('Plan de demostración', 'Demo plan'),
    currency_format: {
      iso_code: 'EUR',
      decimal_digits: 2,
      decimal_separator: ',',
      group_separator: '.',
      currency_symbol: '€',
      symbol_first: false,
      display_symbol: true,
    },
    accounts,
    category_groups: groups,
    categories: monthRows.at(-1)?.categories ?? [],
    payees: [...payees.values()],
    months: monthRows,
    transactions,
    subtransactions,
    scheduled_transactions: scheduled,
  };
}

// Pagos programados con varias frecuencias.
function buildScheduled(today: Date, payeeId: (name: string) => string): ScheduledTransaction[] {
  const rows: [string, string | null, string, number, number][] = [
    [tr('Casero', 'Landlord'), RENT, 'monthly', 10, -805_000],
    [tr('Compañía eléctrica', 'Electricity company'), UTILITIES, 'monthly', 13, -68_000],
    ['Streaming', SUBSCRIPTIONS, 'monthly', 16, -14_990],
    [tr('Gimnasio', 'Gym'), SUBSCRIPTIONS, 'monthly', 20, -34_900],
    [tr('Supermercado', 'Supermarket'), GROCERIES, 'everyOtherWeek', 3, -75_000],
    [tr('Aseguradora', 'Insurance company'), TRANSPORT, 'yearly', 25, -312_000],
    [tr('Empresa S.L.', 'Employer Ltd.'), INFLOW, 'monthly', 9, 2_280_000],
  ];
  return rows.map(([payee, category, frequency, daysAhead, amount], index) => {
    const date = isoDate(new Date(today.getTime() + daysAhead * 86_400_000));
    return {
      id: demoId(800_000 + index), date_first: date, date_next: date, frequency, amount, memo: null,
      account_id: CHECKING, payee_id: payeeId(payee), category_id: category, transfer_account_id: null, deleted: false,
    };
  });
}

// Lo que se asigna cada mes. En los viajes se guarda poco a poco; el ocio se queda corto.
const ASSIGNED: Record<string, number> = {
  [RENT]: 805_000, [UTILITIES]: 75_000, [SUBSCRIPTIONS]: 50_000, [GROCERIES]: 330_000, [RESTAURANTS]: 115_000,
  [TRANSPORT]: 100_000, [LEISURE]: 40_000, [CLOTHES]: 45_000, [TRAVEL]: 100_000, [INVESTING]: 100_000,
};

function buildMonths(
  months: string[], transactions: Transaction[], subtransactions: SubTransaction[], assigned = new Map<string, number>(),
): Month[] {
  const dates = new Map(transactions.map((transaction) => [transaction.id, transaction.date]));
  const activity = new Map<string, number>();
  const lines = [
    ...transactions,
    ...subtransactions.map((part) => ({ ...part, date: dates.get(part.transaction_id) ?? '' })),
  ];
  for (const line of lines) {
    if (!line.category_id) continue;
    const key = `${line.date.slice(0, 7)} ${line.category_id}`;
    activity.set(key, (activity.get(key) ?? 0) + line.amount);
  }

  let available = 0;
  const balances = new Map<string, number>();
  return months.map((month, index) => {
    const amountOf = (category: string): number => activity.get(`${month.slice(0, 7)} ${category}`) ?? 0;
    const categories: Category[] = GROUPS.flatMap(([groupId, , internal, items]) =>
      items.map(([id, name]) => {
        const budgeted = internal ? 0 : (assigned.get(`${month} ${id}`) ?? ASSIGNED[id]!);
        // Como en YNAB, lo que sobra pasa al mes siguiente y lo que falta no.
        const balance = internal ? 0 : Math.max(0, balances.get(id) ?? 0) + budgeted + amountOf(id);
        balances.set(id, balance);
        return { id, category_group_id: groupId, name, hidden: false, internal, budgeted, activity: amountOf(id), balance, deleted: false };
      }),
    );
    const budgeted = categories.reduce((sum, category) => sum + category.budgeted, 0);
    const income = amountOf(INFLOW);
    available += income - budgeted;
    return {
      month,
      income,
      budgeted,
      activity: categories.reduce((sum, category) => sum + (category.internal ? 0 : category.activity), 0),
      to_be_budgeted: available,
      age_of_money: 34 + index * 2 + (index % 3) * 3,
      deleted: false,
      categories,
    };
  });
}

const HOUR_MS = 60 * 60_000;

// Imita las respuestas de YNAB: con todo, o solo con lo que cambia.
// Por turnos: altas, una edición y asignaciones; nada; un traspaso nuevo con un borrado; y un movimiento emparejado, que obliga a descargarlo todo.
export class DemoSource implements PlanSource {
  readonly ready = true;
  readonly minIntervalMs = 0;
  readonly #plan: Plan;
  readonly #today: string;
  readonly #assigned = new Map<string, number>();
  #knowledge = 1;
  #behindMs = 0;
  // Lo que tarda una descarga completa: así se ve el recuadro de carga (ACT-11).
  readonly #slowMs: number;

  constructor(today: Date = new Date(), slowMs = 4_000) {
    this.#slowMs = slowMs;
    this.#plan = buildDemoPlan(today);
    this.#today = isoDate(today);
  }

  async choosePlan(): Promise<string> {
    return this.#plan.id;
  }

  // Con el reloj atrasado: deja la app como si llevara días en marcha y el servidor hubiera hecho la revisión semanal hace unas horas (ACT-12).
  now = (): number => Date.now() - this.#behindMs;

  async prepare(sync: { sync(): Promise<unknown>; reviewIfDue(): Promise<unknown> }): Promise<void> {
    this.#behindMs = 8 * 24 * HOUR_MS;
    await sync.sync();
    this.#behindMs = 5 * HOUR_MS;
    // YNAB quita a veces movimientos sin avisar: solo se nota en una descarga completa.
    this.#remove(RESTAURANTS);
    this.#balance();
    await sync.reviewIfDue();
    this.#behindMs = 0;
  }

  async load(_planId: string, knowledge: number | null): Promise<PlanExport> {
    if (knowledge === null) {
      // Al arrancar no se espera.
      if (this.#knowledge > 1) await new Promise((resolve) => setTimeout(resolve, this.#slowMs));
      return { plan: this.#plan, server_knowledge: this.#knowledge };
    }
    const changed = [() => this.#matchOne(), () => this.#editSome(), () => [], () => this.#moveSome()][this.#knowledge++ % 4]!();
    if (changed.length === 0) return { plan: { id: PLAN_ID, name: this.#plan.name }, server_knowledge: this.#knowledge };

    this.#balance();
    const { accounts } = this.#plan;
    return {
      plan: { id: PLAN_ID, name: this.#plan.name, accounts, months: this.#plan.months, transactions: changed },
      server_knowledge: this.#knowledge,
    };
  }

  // Los saldos y los meses, al día.
  #balance(): void {
    const { transactions, subtransactions, accounts, months } = this.#plan;
    for (const account of accounts!) {
      account.balance = transactions!.filter((item) => item.account_id === account.id).reduce((sum, item) => sum + item.amount, 0);
      account.cleared_balance = account.balance;
    }
    this.#plan.months = buildMonths(months!.map((month) => month.month), transactions!, subtransactions!, this.#assigned);
  }

  #remove(category: string): Transaction {
    const position = this.#plan.transactions!.findLastIndex((item) => item.category_id === category);
    return this.#plan.transactions!.splice(position, 1)[0]!;
  }

  // El movimiento bueno y la copia del banco, que YNAB no enseña y solo manda al pedir los cambios (ACT-6).
  #matchOne(): Transaction[] {
    const kept = this.#add(CHECKING, GROCERIES, -36_400, GROCERIES);
    const copy = { ...kept, id: demoId(980_000 + this.#knowledge), payee_id: null, category_id: null, approved: false, matched_transaction_id: kept.id };
    kept.matched_transaction_id = copy.id;
    return [kept, copy];
  }

  #add(account: string, category: string | null, amount: number, like: string): Transaction {
    const model = this.#plan.transactions!.findLast((item) => item.category_id === like)!;
    const added: Transaction = {
      ...model, id: demoId(900_000 + this.#plan.transactions!.length), date: this.#today, amount, account_id: account, category_id: category,
    };
    this.#plan.transactions!.push(added);
    return added;
  }

  #editSome(): Transaction[] {
    const edited = this.#plan.transactions!.findLast((item) => item.category_id === GROCERIES && !item.matched_transaction_id)!;
    edited.amount -= 5_000;
    const month = `${this.#today.slice(0, 7)}-01`;
    for (const [category, extra] of [[TRAVEL, 50_000], [LEISURE, 20_000]] as const) {
      const key = `${month} ${category}`;
      this.#assigned.set(key, (this.#assigned.get(key) ?? ASSIGNED[category]!) + extra);
    }
    return [
      edited, this.#add(CARD, RESTAURANTS, -18_500, RESTAURANTS), this.#add(CHECKING, TRANSPORT, -42_300, TRANSPORT), this.#add(CARD, LEISURE, -9_900, LEISURE),
    ];
  }

  #moveSome(): Transaction[] {
    const [out, into] = this.#plan.transactions!.filter((item) => item.transfer_account_id === SAVINGS || item.account_id === SAVINGS).slice(-2);
    const removed = this.#remove(LEISURE);
    const id = 950_000 + this.#knowledge * 2;
    const pair: Transaction[] = [
      { ...out!, id: demoId(id), date: this.#today, amount: -60_000, transfer_transaction_id: demoId(id + 1) },
      { ...into!, id: demoId(id + 1), date: this.#today, amount: 60_000, transfer_transaction_id: demoId(id) },
    ];
    this.#plan.transactions!.push(...pair);
    return [...pair, { ...removed, deleted: true }];
  }
}

function isoDate(date: Date): string {
  return date.toISOString().slice(0, 10);
}

// Generador con semilla: los datos ficticios son siempre los mismos.
function seededRandom(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state + 0x6d2b79f5) | 0;
    let mixed = Math.imul(state ^ (state >>> 15), 1 | state);
    mixed = (mixed + Math.imul(mixed ^ (mixed >>> 7), 61 | mixed)) ^ mixed;
    return ((mixed ^ (mixed >>> 14)) >>> 0) / 4_294_967_296;
  };
}
