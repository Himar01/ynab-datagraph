// Todos los cálculos de la pantalla. Cada sección usa estas funciones, así que sus totales coinciden (CAL-7).
// No depende del navegador: se prueba con Node.

import type { AccountData, Dataset } from '../server/dataset.ts';

export type By = 'group' | 'category' | 'payee';

export interface Flow {
  date: string;
  month: string;
  day: number;
  isIncome: boolean;
  amount: number;
  memo: string | null;
  accountId: string;
  accountName: string;
  groupId: string;
  categoryId: string;
  categoryName: string;
  payeeId: string;
  payeeName: string;
}

export interface Group {
  id: string;
  name: string;
  short: string;
}

export interface Category {
  id: string;
  name: string;
  groupId: string;
}

export interface Model {
  today: string;
  current: string;
  months: string[];
  accounts: AccountData[];
  // Solo los que tienen algún gasto.
  groups: Group[];
  categories: Category[];
  payees: Map<string, string>;
  flows: Flow[];
}

export interface Path {
  group: string;
  category: string;
  payee: string;
}

export interface Series {
  id: string;
  name: string;
  // Posición en la paleta. `null` en «Otros».
  color: number | null;
  values: number[];
  total: number;
}

export const OTHER = 'other';
export const PALETTE_SIZE = 7;
const AVERAGE_MONTHS = 6;

const add = (a: number, b: number): number => a + b;
export const sum = (values: number[]): number => values.reduce(add, 0);

// Parte del total de lo positivo. Una deuda o un reembolso no tienen porcentaje, ni hacen que los demás pasen del 100 %.
export function shareOf(amount: number, amounts: number[]): number | null {
  return amount > 0 ? amount / sum(amounts.filter((item) => item > 0)) : null;
}

export function openDataset(data: Dataset): Model {
  const flows = data.flows.map(([date, isIncome, amount, memo, account, category, payee]): Flow => {
    const { id: categoryId, name: categoryName, groupId } = data.categories[category]!;
    return {
      date,
      month: date.slice(0, 7),
      day: Number(date.slice(8, 10)),
      isIncome: isIncome === 1,
      amount,
      memo,
      accountId: data.accounts[account]!.id,
      accountName: data.accounts[account]!.name,
      groupId,
      categoryId,
      categoryName,
      payeeId: data.payees[payee]!.id,
      payeeName: data.payees[payee]!.name,
    };
  });
  const spent = new Set(flows.filter((flow) => !flow.isIncome).map((flow) => flow.categoryId));
  const categories = data.categories.filter((category) => spent.has(category.id)).sort(byName);
  const used = new Set(categories.map((category) => category.groupId));
  const current = data.today.slice(0, 7);
  const first = data.accounts.flatMap((account) => Object.keys(account.changes)).reduce((a, b) => (b < a ? b : a), current);
  return {
    today: data.today,
    current,
    months: monthsBetween(first, current),
    accounts: data.accounts,
    groups: withShortNames(data.groups.filter((group) => used.has(group.id))).sort(byName),
    categories,
    payees: new Map(data.payees.map((payee) => [payee.id, payee.name])),
    flows,
  };
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, 'es');

// «C - Gastos recurrentes - Suscripciones» se muestra como «Suscripciones» (INT-11).
export function withShortNames(groups: { id: string; name: string }[]): Group[] {
  const shorten = (name: string): string => name.split(' - ').at(-1)!.trim() || name;
  const times = new Map<string, number>();
  for (const { name } of groups) times.set(shorten(name), (times.get(shorten(name)) ?? 0) + 1);
  return groups.map(({ id, name }) => ({ id, name, short: times.get(shorten(name)) === 1 ? shorten(name) : name }));
}

// ---------- Filtros globales (INT-6) ----------

export interface Exclusions {
  accounts: string[];
  // Grupos o categorías.
  categories: string[];
}

export function applyFilters(flows: Flow[], excluded: Exclusions): Flow[] {
  if (excluded.accounts.length === 0 && excluded.categories.length === 0) return flows;
  const accounts = new Set(excluded.accounts);
  const categories = new Set(excluded.categories);
  return flows.filter(
    (flow) =>
      !accounts.has(flow.accountId) &&
      (flow.isIncome || !(categories.has(flow.groupId) || categories.has(flow.categoryId))),
  );
}

export const toggle = (list: string[], id: string): string[] =>
  list.includes(id) ? list.filter((item) => item !== id) : [...list, id];

// Quitar un grupo quita todas sus categorías. Devolver una sola deja fuera las demás.
export function toggleGroup(excluded: string[], groupId: string, categories: Category[]): string[] {
  const own = new Set(categories.filter((category) => category.groupId === groupId).map((category) => category.id));
  const rest = excluded.filter((id) => id !== groupId && !own.has(id));
  return isGroupExcluded(excluded, groupId, categories) ? rest : [...rest, groupId];
}

export function toggleCategory(excluded: string[], category: Category, categories: Category[]): string[] {
  if (!excluded.includes(category.groupId)) return toggle(excluded, category.id);
  const siblings = categories.filter((item) => item.groupId === category.groupId && item.id !== category.id);
  return [...excluded.filter((id) => id !== category.groupId), ...siblings.map((item) => item.id)];
}

export function isGroupExcluded(excluded: string[], groupId: string, categories: Category[]): boolean {
  const own = categories.filter((category) => category.groupId === groupId);
  return excluded.includes(groupId) || (own.length > 0 && own.every((category) => excluded.includes(category.id)));
}

// ---------- Periodos ----------

// Los meses que acaban en `end`. Con `length` 0, todos.
export function periodMonths(model: Model, end: string, length: number): string[] {
  const until = model.months.filter((month) => month <= end);
  return length === 0 ? until : until.slice(-length);
}

// Tramo visible de un gráfico, con los dos extremos incluidos (INT-13).
export interface Span {
  from: number;
  to: number;
}

const spanLength = (span: Span): number => span.to - span.from + 1;

// Cambia la longitud del tramo dejando quieto el punto `anchor` (0 es el borde izquierdo y 1, el derecho).
export function resizeSpan(span: Span, size: number, length: number, anchor: number, min: number): Span {
  const next = Math.max(Math.min(min, size), Math.min(size, Math.round(length)));
  const from = Math.round(span.from + anchor * spanLength(span) - anchor * next);
  return moveSpan({ from, to: from + next - 1 }, size, 0);
}

export function zoomSpan(span: Span, size: number, direction: 'in' | 'out', anchor: number, min: number): Span {
  const length = spanLength(span);
  const next = direction === 'in' ? Math.min(length - 1, Math.round(length / 1.5)) : Math.max(length + 1, Math.round(length * 1.5));
  return resizeSpan(span, size, next, anchor, min);
}

export function moveSpan(span: Span, size: number, steps: number): Span {
  const length = spanLength(span);
  const from = Math.max(0, Math.min(size - length, span.from + steps));
  return { from, to: from + length - 1 };
}

// Los meses de un tramo escrito como «2026-03.2026-06». Vacío si no hay o si no toca ningún mes con datos.
export function zoomedMonths(model: Model, zoom: string): string[] {
  const [first, last] = zoom.split('.');
  return last ? model.months.filter((month) => month >= first! && month <= last) : [];
}

export function sumByMonth(flows: Flow[], months: string[]): number[] {
  const position = new Map(months.map((month, index) => [month, index]));
  const totals = months.map(() => 0);
  for (const flow of flows) {
    const index = position.get(flow.month);
    if (index !== undefined) totals[index]! += flow.amount;
  }
  return totals;
}

// ---------- Desglose del gasto ----------

export const spendingIn = (flows: Flow[], path: Path): Flow[] =>
  flows.filter(
    (flow) =>
      !flow.isIncome &&
      (path.group === '' || flow.groupId === path.group) &&
      (path.category === '' || flow.categoryId === path.category) &&
      (path.payee === '' || flow.payeeId === path.payee),
  );

const idOf = (flow: Flow, by: By): string =>
  by === 'group' ? flow.groupId : by === 'category' ? flow.categoryId : flow.payeeId;

export interface Breakdown {
  series: Series[];
  // Elementos que existen pero no tienen movimientos en estos meses (INT-12).
  empty: number;
}

// `page` es el tramo de siete elementos que se dibuja: 0 al entrar, y uno más cada vez que se abre «Otros».
export function breakdown(model: Model, flows: Flow[], path: Path, by: By, months: string[], page: number): Breakdown {
  // El orden sale de todo el histórico sin filtrar: así cada elemento conserva su color (INT-10).
  const history = new Map<string, number>();
  for (const flow of spendingIn(model.flows, path)) {
    history.set(idOf(flow, by), (history.get(idOf(flow, by)) ?? 0) + flow.amount);
  }
  const ranked = [...history]
    .sort(([a, amountA], [b, amountB]) => amountB - amountA || a.localeCompare(b))
    .map(([id]) => id)
    .slice(page * PALETTE_SIZE);
  const main = ranked.slice(0, PALETTE_SIZE);
  const others = new Set(ranked.slice(PALETTE_SIZE));

  const position = new Map(months.map((month, index) => [month, index]));
  const values = new Map<string, number[]>();
  const seen = new Set<string>();
  for (const flow of spendingIn(flows, path)) {
    const index = position.get(flow.month);
    const own = idOf(flow, by);
    const id = others.has(own) ? OTHER : own;
    if (index === undefined || (id !== OTHER && !main.includes(id))) continue;
    seen.add(own);
    const row = values.get(id) ?? months.map(() => 0);
    row[index]! += flow.amount;
    values.set(id, row);
  }

  const series = [...main, OTHER].flatMap((id, index): Series[] => {
    const row = values.get(id);
    if (row === undefined) return [];
    const other = id === OTHER;
    return [{ id, name: other ? 'Otros' : nameOf(model, by, id), color: other ? null : index, values: row, total: sum(row) }];
  });
  return { series, empty: ranked.filter((id) => !seen.has(id)).length };
}

export function nameOf(model: Model, by: By, id: string): string {
  const name =
    by === 'group'
      ? model.groups.find((group) => group.id === id)?.short
      : by === 'category'
        ? model.categories.find((category) => category.id === id)?.name
        : model.payees.get(id);
  return name ?? 'Ya no existe';
}

// ---------- Ritmo y cifras del mes ----------

export interface Pace {
  // Gasto acumulado por día. El mes en curso llega hasta hoy; la media, hasta fin de mes.
  current: number[];
  average: number[];
  averageMonths: number;
}

export interface MonthSummary {
  income: number;
  spending: number;
  averageIncome: number | null;
  averageSpending: number | null;
  // Lo que se suele llevar gastado al llegar a este día del mes.
  typicalSpending: number | null;
  pace: Pace;
}

export function monthSummary(model: Model, flows: Flow[], month: string): MonthSummary {
  const previous = model.months.filter((item) => item < month).slice(-AVERAGE_MONTHS);
  const income = flows.filter((flow) => flow.isIncome);
  const spending = flows.filter((flow) => !flow.isIncome);
  const average = (items: Flow[]): number | null =>
    previous.length === 0 ? null : Math.round(sum(sumByMonth(items, previous)) / previous.length);
  const pace = buildPace(model, spending, month, previous);
  return {
    income: sumByMonth(income, [month])[0]!,
    spending: sumByMonth(spending, [month])[0]!,
    averageIncome: average(income),
    averageSpending: average(spending),
    typicalSpending: previous.length === 0 ? null : pace.average[pace.current.length - 1]!,
    pace,
  };
}

function buildPace(model: Model, spending: Flow[], month: string, previous: string[]): Pace {
  const days = daysInMonth(month);
  const accumulated = (when: string, length: number): number[] => {
    const daily = new Array<number>(length).fill(0);
    for (const flow of spending) {
      // En un mes más corto que el comparado, los últimos días se suman al último.
      if (flow.month === when) daily[Math.min(flow.day, length) - 1]! += flow.amount;
    }
    let total = 0;
    return daily.map((amount) => (total += amount));
  };
  const history = previous.map((when) => accumulated(when, days));
  return {
    current: accumulated(month, month === model.current ? Number(model.today.slice(8, 10)) : days),
    average:
      history.length === 0
        ? []
        : Array.from({ length: days }, (_, day) => Math.round(sum(history.map((values) => values[day]!)) / history.length)),
    averageMonths: history.length,
  };
}

// ---------- Patrimonio ----------

export interface AccountSeries {
  id: string;
  name: string;
  type: string;
  onBudget: boolean;
  // Saldo al final de cada mes.
  values: number[];
}

export function netWorth(model: Model, months: string[], excludedAccounts: string[]): AccountSeries[] {
  return model.accounts
    .filter((account) => !excludedAccounts.includes(account.id))
    .map(({ id, name, type, onBudget, changes }) => ({
      id,
      name,
      type,
      onBudget,
      values: months.map((month) => sum(Object.keys(changes).filter((when) => when <= month).map((when) => changes[when]!))),
    }));
}

export const totals = (series: { values: number[] }[], length: number): number[] =>
  Array.from({ length }, (_, index) => sum(series.map((item) => item.values[index]!)));

// ---------- Movimientos ----------

export type Kind = '' | 'in' | 'out';

export function movements(flows: Flow[], path: Path, kind: Kind, months: string[]): { list: Flow[]; total: number } {
  const wanted = new Set(months);
  const inPath = path.group + path.category + path.payee !== '';
  const outgoing = kind === 'in' ? [] : spendingIn(flows, path);
  // Al venir de un gasto solo se ven gastos.
  const incoming = kind === 'out' || inPath ? [] : flows.filter((flow) => flow.isIncome);
  const list = [...incoming, ...outgoing]
    .filter((flow) => wanted.has(flow.month))
    .sort((a, b) => b.date.localeCompare(a.date));
  return { list, total: sum(list.map(signed)) };
}

// Con el signo que se ve en el banco: los gastos restan.
export const signed = (flow: Flow): number => (flow.isIncome ? flow.amount : 0 - flow.amount);

// ---------- Fechas ----------

export function monthsBetween(first: string, last: string): string[] {
  const months: string[] = [];
  let [year, month] = first.split('-').map(Number) as [number, number];
  for (;;) {
    const current = `${year}-${String(month).padStart(2, '0')}`;
    if (current > last) return months;
    months.push(current);
    month += 1;
    if (month === 13) [year, month] = [year + 1, 1];
  }
}

export function daysInMonth(month: string): number {
  const [year, number] = month.split('-').map(Number) as [number, number];
  return new Date(Date.UTC(year, number, 0)).getUTCDate();
}
