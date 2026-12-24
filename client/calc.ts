// Todos los cálculos de la pantalla. Cada sección usa estas funciones, así que sus totales coinciden (CAL-7).
// No depende del navegador: se prueba con Node.

import type { AccountData, Dataset, Upcoming } from '../server/dataset.ts';
import type { Changes } from '../server/changes.ts';
import type { Movement } from '../server/movements.ts';
import type { Settings } from '../server/settings.ts';
import { LOCALE, tr } from '../server/language.ts';
import { addMonths, daysInMonth, monthOf, monthsBetween, wholeMonths } from './period.ts';
import type { Period } from './period.ts';

export type By = 'class' | 'group' | 'category' | 'payee';

export interface Flow {
  date: string;
  month: string;
  day: number;
  isIncome: boolean;
  // De un grupo que no cuenta como gasto (AJU-1).
  isAside: boolean;
  amount: number;
  memo: string | null;
  accountId: string;
  accountName: string;
  classId: string;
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
  // Letra inicial, como la C de «C - Caprichos», o NONE (AJU-2).
  classId: string;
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
  // Del primer mes con datos al final del actual.
  span: Period;
  accounts: AccountData[];
  // Solo los que tienen algún gasto.
  groups: Group[];
  categories: Category[];
  // Con los que no tienen movimientos: lo que ofrece el filtro.
  filterable: { groups: Group[]; categories: Category[] };
  // La clase de cada grupo, también de los que no tienen gasto.
  classIds: Map<string, string>;
  payees: Map<string, string>;
  flows: Flow[];
  settings: Settings;
  plan: PlanRow[];
  upcoming: Upcoming[];
  ageOfMoney: Record<string, number>;
}

export interface PlanRow {
  month: string;
  categoryId: string;
  categoryName: string;
  groupId: string;
  groupName: string;
  assigned: number;
  // En positivo.
  spent: number;
  available: number;
}

export interface Path {
  // Solo si se ha entrado desde una clase.
  klass?: string;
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
export const NONE = 'none';
export const PALETTE_SIZE = 7;
const AVERAGE_MONTHS = 6;

const add = (a: number, b: number): number => a + b;
export const sum = (values: number[]): number => values.reduce(add, 0);

// Parte del total de lo positivo. Una deuda o un reembolso no tienen porcentaje, ni hacen que los demás pasen del 100 %.
export function shareOf(amount: number, amounts: number[]): number | null {
  return amount > 0 ? amount / sum(amounts.filter((item) => item > 0)) : null;
}

const NO_SETTINGS: Settings = { aside: [], classNames: {}, follow: [] };

export function openDataset(data: Dataset, settings: Settings = NO_SETTINGS): Model {
  const aside = new Set(settings.aside);
  const named = withShortNames(data.groups).sort(byName);
  const allGroups = new Map(named.map((group) => [group.id, group]));
  const flows = data.flows.map(([date, isIncome, amount, memo, account, category, payee]): Flow => {
    const { id: categoryId, name: categoryName, groupId } = data.categories[category]!;
    return {
      date,
      month: monthOf(date),
      day: Number(date.slice(8, 10)),
      isIncome: isIncome === 1,
      isAside: isIncome === 0 && aside.has(groupId),
      amount,
      memo,
      accountId: data.accounts[account]!.id,
      accountName: data.accounts[account]!.name,
      classId: allGroups.get(groupId)!.classId,
      groupId,
      categoryId,
      categoryName,
      payeeId: data.payees[payee]!.id,
      payeeName: data.payees[payee]!.name,
    };
  });
  const spent = new Set(flows.filter((flow) => !flow.isIncome).map((flow) => flow.categoryId));
  const earned = new Set(flows.filter((flow) => flow.isIncome).map((flow) => flow.categoryId));
  const sorted = [...data.categories].sort(byName);
  const listOf = (categories: Category[]) => {
    const used = new Set(categories.map((category) => category.groupId));
    return { groups: named.filter((group) => used.has(group.id)), categories };
  };
  const current = monthOf(data.today);
  const first = monthOf(data.accounts.flatMap((account) => Object.keys(account.changes)).reduce((a, b) => (b < a ? b : a), data.today));
  return {
    today: data.today,
    current,
    months: monthsBetween(first, current),
    span: wholeMonths(first, current),
    accounts: data.accounts,
    ...listOf(sorted.filter((category) => spent.has(category.id))),
    // La categoría de los ingresos no se filtra.
    filterable: listOf(sorted.filter((category) => spent.has(category.id) || !earned.has(category.id))),
    classIds: new Map(named.map((group) => [group.id, group.classId])),
    payees: new Map(data.payees.map((payee) => [payee.id, payee.name])),
    flows,
    settings,
    plan: data.plan.map(([month, category, assigned, activity, available]) => {
      const { id, name, groupId } = data.categories[category]!;
      return {
        month, categoryId: id, categoryName: name, groupId, groupName: allGroups.get(groupId)!.short,
        assigned, spent: 0 - activity, available,
      };
    }),
    upcoming: data.upcoming,
    ageOfMoney: data.ageOfMoney,
  };
}

const byName = (a: { name: string }, b: { name: string }): number => a.name.localeCompare(b.name, LOCALE);

// «C - Gastos recurrentes - Suscripciones» se muestra como «Suscripciones» (INT-11).
export function withShortNames(groups: { id: string; name: string }[]): Group[] {
  const shorten = (name: string): string => name.split(' - ').at(-1)!.trim() || name;
  const times = new Map<string, number>();
  for (const { name } of groups) times.set(shorten(name), (times.get(shorten(name)) ?? 0) + 1);
  return groups.map(({ id, name }) => ({
    id,
    name,
    short: times.get(shorten(name)) === 1 ? shorten(name) : name,
    classId: /^(\p{L}{1,3}) - /u.exec(name)?.[1] ?? NONE,
  }));
}

export const className = (model: Model, id: string): string =>
  id === NONE ? tr('Sin clase', 'No class') : (model.settings.classNames[id] ?? tr(`Clase ${id}`, `Class ${id}`));

export interface ClassPart<T> {
  id: string;
  // Vacío si ningún grupo tiene clase: entonces es una sola parte y no lleva título.
  name: string;
  items: T[];
}

// Reparte por la clase del grupo de cada uno, en el orden de las letras y con «Sin clase» al final (AJU-2).
export function byClass<T>(model: Model, items: T[], groupIdOf: (item: T) => string): ClassPart<T>[] {
  if (!hasClasses(model)) return items.length === 0 ? [] : [{ id: NONE, name: '', items }];
  const parts = new Map<string, T[]>();
  for (const item of items) {
    const id = classIdOf(model, groupIdOf(item));
    parts.set(id, [...(parts.get(id) ?? []), item]);
  }
  return [...parts]
    .sort(([a], [b]) => Number(a === NONE) - Number(b === NONE) || a.localeCompare(b, LOCALE))
    .map(([id, own]) => ({ id, name: id === OTHER ? tr('El resto', 'The rest') : className(model, id), items: own }));
}

const hasClasses = (model: Model): boolean => [...model.classIds.values()].some((id) => id !== NONE);

// «Otros» mezcla grupos de varias clases: no es de ninguna.
export const classIdOf = (model: Model, groupId: string): string => (groupId === OTHER ? OTHER : (model.classIds.get(groupId) ?? NONE));

// Nombre de la clase de un grupo. Vacío si ningún grupo la tiene.
export const classNameOf = (model: Model, groupId: string): string => (hasClasses(model) ? className(model, classIdOf(model, groupId)) : '');

// Lo mismo, con las clases de mayor a menor y «Otros» al final (CAL-10). `all` es lo que suma cada clase, si `items` es solo una parte.
export function byClassAmount<T extends { id: string }>(model: Model, items: T[], amountOf: (item: T) => number, all = items): ClassPart<T>[] {
  const totals = new Map(byClass(model, all, (item) => item.id).map((part) => [part.id, sum(part.items.map(amountOf))]));
  return byClass(model, items, (item) => item.id).sort(
    (a, b) => Number(a.id === OTHER) - Number(b.id === OTHER) || totals.get(b.id)! - totals.get(a.id)!,
  );
}

// Los mismos elementos en ese orden, cada uno con el nombre de su clase.
export const withClass = <T extends { id: string }>(model: Model, items: T[], amountOf: (item: T) => number): (T & { klass: string })[] =>
  byClassAmount(model, items, amountOf).flatMap((part) => part.items.map((item) => ({ ...item, klass: part.name })));

// Las clases de los grupos que cuentan como gasto. Con menos de dos no aportan nada y no se ofrecen.
export function classesOf(model: Model): string[] {
  const used = model.groups.filter((group) => !model.settings.aside.includes(group.id)).map((group) => group.classId);
  const classes = [...new Set(used)].sort();
  return classes.filter((id) => id !== NONE).length > 1 ? classes : [];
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

// ---------- Periodos ----------

export const inPeriod = (flows: Flow[], period: Period): Flow[] => flows.filter((flow) => flow.date >= period.from && flow.date <= period.to);

// Posición de cada movimiento en una lista de meses («2026-12») o de días («2026-12-22»).
function finder(slots: string[]): (flow: Flow) => number | undefined {
  const position = new Map(slots.map((slot, index) => [slot, index]));
  const byDay = slots[0]?.length === 10;
  return (flow) => position.get(byDay ? flow.date : flow.month);
}

export function sumBySlot(flows: Flow[], slots: string[]): number[] {
  const find = finder(slots);
  const totals = slots.map(() => 0);
  for (const flow of flows) {
    const index = find(flow);
    if (index !== undefined) totals[index]! += flow.amount;
  }
  return totals;
}

// ---------- Desglose del gasto ----------

// Lo que va aparte no es gasto: solo se ve al entrar en su grupo.
export const spendingIn = (flows: Flow[], path: Path): Flow[] =>
  flows.filter(
    (flow) =>
      !flow.isIncome &&
      (path.group === '' ? !flow.isAside : flow.groupId === path.group) &&
      (!path.klass || flow.classId === path.klass) &&
      (path.category === '' || flow.categoryId === path.category) &&
      (path.payee === '' || flow.payeeId === path.payee),
  );

export const idOf = (flow: Flow, by: By): string =>
  by === 'class' ? flow.classId : by === 'group' ? flow.groupId : by === 'category' ? flow.categoryId : flow.payeeId;

function amountsBy(flows: Flow[], by: By): Map<string, number> {
  const amounts = new Map<string, number>();
  for (const flow of flows) amounts.set(idOf(flow, by), (amounts.get(idOf(flow, by)) ?? 0) + flow.amount);
  return amounts;
}

const largestFirst = (amounts: Map<string, number>): string[] =>
  [...amounts].sort(([a, amountA], [b, amountB]) => amountB - amountA || a.localeCompare(b)).map(([id]) => id);

// Todo lo que hay en un nivel, de mayor a menor en el histórico sin filtrar.
const ranking = (model: Model, path: Path, by: By): string[] => largestFirst(amountsBy(spendingIn(model.flows, path), by));

// Lo que hay en un nivel, de mayor a menor en `seen`, que son los movimientos que se están viendo.
// `apart` son los mayores de siempre que ahora tienen más entradas que gasto: dentro de «Otros» lo dejarían corto.
export function orderOf(model: Model, seen: Flow[], path: Path, by: By): { ids: string[]; apart: string[]; amounts: Map<string, number> } {
  const amounts = amountsBy(spendingIn(seen, path), by);
  const usual = ranking(model, path, by).slice(0, PALETTE_SIZE);
  const isApart = (id: string): boolean => amounts.get(id)! < 0 && usual.includes(id);
  const ids = largestFirst(amounts);
  return { ids: ids.filter((id) => !isApart(id)), apart: ids.filter(isApart), amounts };
}

// Color de los primeros de `ids`. Los siete mayores de siempre conservan el suyo, y los que queden libres pasan a los demás (INT-10).
export function paletteOf(model: Model, path: Path, by: By, ids: string[]): Map<string, number> {
  const usual = ranking(model, path, by);
  const shown = usual.filter((id) => ids.slice(0, PALETTE_SIZE).includes(id));
  const own = shown.filter((id) => usual.indexOf(id) < PALETTE_SIZE);
  const colors = new Map(own.map((id) => [id, usual.indexOf(id)]));
  const free = Array.from({ length: PALETTE_SIZE }, (_, color) => color).filter((color) => ![...colors.values()].includes(color));
  for (const id of shown) if (!colors.has(id)) colors.set(id, free.shift()!);
  return colors;
}

// El color de cada grupo en su propia vista, para que sus categorías lleven el mismo en el mosaico (GAS-8).
export function groupColors(model: Model, seen: Flow[], path: Path): Map<string, number> {
  const around: Path = { ...path, group: '', category: '' };
  return paletteOf(model, around, 'group', orderOf(model, seen, around, 'group').ids);
}

// Cuánto se dibuja de una vez: `size` elementos como mucho y, con `least`, solo los que llegan a esa parte de lo que queda.
export interface Fold {
  size: number;
  least: number;
}

// Principio y final del tramo `page` en unos importes de mayor a menor. Lo que sigue va a «Otros».
export function rangeOf(amounts: number[], page: number, { size, least }: Fold): [from: number, to: number] {
  let [from, to] = [0, 0];
  for (let turn = 0; turn <= page; turn++) {
    from = to;
    to = Math.min(from + size, amounts.length);
    const rest = amounts.slice(from);
    const total = sum(rest.filter((amount) => amount > 0));
    const enough = rest.filter((amount) => amount >= least * total).length;
    // «Otros» con uno solo dentro no ahorra nada.
    if (least > 0 && enough > 0 && rest.length - enough > 1) to = Math.min(to, from + enough);
  }
  return [from, to];
}

export interface Breakdown {
  series: Series[];
  // Cuántos elementos hay hasta aquí, sin «Otros», y cuántos lleva «Otros» dentro.
  until: number;
  rest: number;
  // Elementos que existen pero no tienen movimientos en estos meses (INT-12).
  empty: number;
}

// `page` es el tramo que se dibuja: 0 al entrar, y uno más cada vez que se abre «Otros». Cada tramo tiene `size` elementos;
// los que no caben en la paleta van en gris. Salen de mayor a menor, con «Otros» al final (CAL-10).
export function breakdown(
  model: Model, flows: Flow[], path: Path, by: By, slots: string[], page: number, size = PALETTE_SIZE, least = 0,
): Breakdown {
  const find = finder(slots);
  const seen = spendingIn(flows, path).filter((flow) => find(flow) !== undefined);
  const { ids, apart, amounts } = orderOf(model, seen, path, by);
  const [from, until] = rangeOf(ids.map((id) => amounts.get(id)!), page, { size, least });
  const main = ids.slice(from, until);
  const others = new Set(ids.slice(until));
  const colors = paletteOf(model, path, by, main);

  const values = new Map<string, number[]>();
  for (const flow of seen) {
    const own = idOf(flow, by);
    const id = others.has(own) ? OTHER : own;
    const row = values.get(id) ?? slots.map(() => 0);
    row[find(flow)!]! += flow.amount;
    values.set(id, row);
  }

  const series = [...main, ...(page === 0 ? apart : []), OTHER].flatMap((id): Series[] => {
    const row = values.get(id);
    return row === undefined
      ? []
      : [{ id, name: id === OTHER ? tr('Otros', 'Other') : nameOf(model, by, id), color: colors.get(id) ?? null, values: row, total: sum(row) }];
  });
  series.sort((a, b) => Number(a.id === OTHER) - Number(b.id === OTHER) || b.total - a.total);
  return { series, until, rest: others.size, empty: page === 0 ? ranking(model, path, by).length - ids.length - apart.length : 0 };
}

export function nameOf(model: Model, by: By, id: string): string {
  if (by === 'class') return className(model, id);
  const name =
    by === 'group'
      ? model.groups.find((group) => group.id === id)?.short
      : by === 'category'
        ? model.categories.find((category) => category.id === id)?.name
        : model.payees.get(id);
  return name ?? tr('Ya no existe', 'No longer exists');
}

export const ROOT: Path = { group: '', category: '', payee: '' };

export interface AsideRow {
  id: string;
  name: string;
  total: number;
  // Desde el primer movimiento: en un préstamo, lo que falta por devolver.
  ever: number;
}

export function asideGroups(model: Model, flows: Flow[], period: Period): AsideRow[] {
  const total = (list: Flow[]): number => sum(list.map((flow) => flow.amount));
  return model.groups
    .filter((group) => model.settings.aside.includes(group.id))
    .map((group) => {
      const own = flows.filter((flow) => flow.isAside && flow.groupId === group.id);
      return { id: group.id, name: group.short, total: total(inPeriod(own, period)), ever: total(own) };
    })
    .sort((a, b) => b.total - a.total);
}

// ---------- Comparaciones ----------

export interface Difference {
  id: string;
  name: string;
  now: number;
  before: number;
  change: number;
}

// Hasta qué día del mes hay datos: en el actual, hasta hoy.
export const lastComparableDay = (model: Model, month: string): number =>
  month === model.current ? Number(model.today.slice(8, 10)) : 31;

// Compara el gasto de dos periodos, de lo que más se gasta ahora a lo que menos (GAS-3 y CAL-10).
export function comparePeriods(model: Model, flows: Flow[], path: Path, by: By, now: Period, before: Period): Difference[] {
  const rows = new Map<string, Difference>();
  const add = (key: 'now' | 'before', period: Period): void => {
    for (const flow of spendingIn(inPeriod(flows, period), path)) {
      const id = idOf(flow, by);
      const row = rows.get(id) ?? { id, name: nameOf(model, by, id), now: 0, before: 0, change: 0 };
      row[key] += flow.amount;
      row.change = row.now - row.before;
      rows.set(id, row);
    }
  };
  add('now', now);
  add('before', before);
  return [...rows.values()].filter((row) => row.now !== 0 || row.before !== 0).sort((a, b) => b.now - a.now || b.before - a.before);
}

export interface Change extends Difference {
  // Gasto de la misma categoría en ese mes del año pasado, entero.
  lastYear: number;
}

// Las categorías que más se apartan de su media, hasta el mismo día del mes (RES-5).
export function biggestChanges(model: Model, flows: Flow[], month: string, count: number): Change[] {
  const previous = previousMonths(model, month);
  if (previous.length === 0) return [];
  const until = lastComparableDay(model, month);
  const yearAgo = addMonths(month, -12);
  const rows = new Map<string, Change>();
  for (const flow of spendingIn(flows, ROOT)) {
    const row = rows.get(flow.categoryId) ?? { id: flow.categoryId, name: flow.categoryName, now: 0, before: 0, change: 0, lastYear: 0 };
    if (flow.month === yearAgo) row.lastYear += flow.amount;
    if (flow.day <= until && flow.month === month) row.now += flow.amount;
    if (flow.day <= until && previous.includes(flow.month)) row.before += flow.amount;
    rows.set(flow.categoryId, row);
  }
  return [...rows.values()]
    .map((row) => {
      const before = Math.round(row.before / previous.length);
      return { ...row, before, change: row.now - before };
    })
    .filter((row) => row.change !== 0)
    .sort((a, b) => Math.abs(b.change) - Math.abs(a.change))
    .slice(0, count)
    .sort((a, b) => b.change - a.change);
}

// Gasto de cada día del mes, en orden (GAS-4).
export function dailySpending(flows: Flow[], path: Path, month: string): number[] {
  const days = new Array<number>(daysInMonth(month)).fill(0);
  for (const flow of spendingIn(flows, path)) if (flow.month === month) days[flow.day - 1]! += flow.amount;
  return days;
}

// ---------- Plan (GAS-5) ----------

// Excedida es la que tiene el disponible en negativo, como en YNAB: gastar lo guardado de otros meses no es excederse.
// Las excedidas van de la que más se pasa a la que menos; las demás, de mayor a menor gasto (CAL-10).
export function planOf(model: Model, month: string, excluded: string[]): { over: PlanRow[]; within: PlanRow[] } {
  const rows = model.plan.filter(
    (row) => row.month === month && !excluded.includes(row.groupId) && !excluded.includes(row.categoryId),
  );
  return {
    over: rows.filter((row) => row.available < 0).sort((a, b) => a.available - b.available),
    within: rows.filter((row) => row.available >= 0).sort((a, b) => b.spent - a.spent || b.available - a.available),
  };
}

// Parte gastada de lo que había para gastar en el mes: lo asignado y lo que venía de antes.
export function usedShare({ spent, available }: PlanRow): number {
  const had = available + spent;
  return spent <= 0 ? 0 : had <= 0 ? 1 : Math.min(1, spent / had);
}

// ---------- Progreso por categorías ----------

export interface Step {
  month: string;
  // Lo que había al empezar el mes.
  from: number;
  assigned: number;
  spent: number;
  available: number;
  // Cuánto ha subido o bajado en el mes (PAT-6).
  change: number;
}

export function progressOf(model: Model, categoryId: string, months: string[]): Step[] {
  const rows = new Map(model.plan.filter((row) => row.categoryId === categoryId).map((row) => [row.month, row]));
  return months.map((month) => {
    // YNAB no envía los meses en los que todo es cero.
    const { assigned, spent, available } = rows.get(month) ?? { assigned: 0, spent: 0, available: 0 };
    const change = assigned - spent;
    return { month, from: available - change, assigned, spent, available, change };
  });
}

// Subida media por mes, sin contar el que no ha terminado.
export function averageChange(model: Model, steps: Step[]): number | null {
  const done = steps.filter((step) => step.month < model.current);
  return done.length === 0 ? null : Math.round(sum(done.map((step) => step.change)) / done.length);
}

export type PlanCategory = Pick<PlanRow, 'categoryId' | 'categoryName' | 'groupId' | 'groupName'>;

export const planCategories = (model: Model): PlanCategory[] =>
  [...new Map(model.plan.map((row) => [row.categoryId, row])).values()].sort(
    (a, b) => a.groupName.localeCompare(b.groupName, LOCALE) || a.categoryName.localeCompare(b.categoryName, LOCALE),
  );

const FOLLOWED = 4;

// Las elegidas por el usuario. Hasta que elige, las que más disponible tienen (PAT-5).
export function followedCategories(model: Model): string[] {
  const known = new Set(model.plan.map((row) => row.categoryId));
  const chosen = model.settings.follow.filter((id) => known.has(id));
  if (chosen.length > 0) return chosen;
  return model.plan
    .filter((row) => row.month === model.current && row.available > 0)
    .sort((a, b) => b.available - a.available)
    .slice(0, FOLLOWED)
    .map((row) => row.categoryId);
}

// ---------- Flujo ----------

export interface MonthFlow {
  income: number[];
  spending: number[];
  aside: number[];
  // Ingresado menos gastado.
  net: number[];
}

export function monthFlow(flows: Flow[], slots: string[]): MonthFlow {
  const income = sumBySlot(flows.filter((flow) => flow.isIncome), slots);
  const spending = sumBySlot(spendingIn(flows, ROOT), slots);
  return {
    income,
    spending,
    aside: sumBySlot(flows.filter((flow) => flow.isAside), slots),
    net: income.map((amount, index) => amount - spending[index]!),
  };
}

// Parte de lo ingresado que no se gasta. Sin ingresos no tiene sentido.
export const savingsRate = (income: number, spending: number): number | null => (income > 0 ? (income - spending) / income : null);

export interface Stream {
  id: string;
  name: string;
  // El nombre de su clase, si es un grupo.
  klass?: string;
  // La clase por la que pasa.
  classId?: string;
  amount: number;
}

export interface MoneyPath {
  from: Stream[];
  classes: Stream[];
  to: Stream[];
  total: number;
}

// De dónde sale el dinero, por qué clases pasa y adónde va. Los dos lados suman lo mismo (FLU-3).
export function moneyPath(model: Model, inside: Flow[]): MoneyPath {
  const income = sum(inside.filter((flow) => flow.isIncome).map((flow) => flow.amount));
  const byGroup = new Map<string, number>();
  for (const flow of inside) if (!flow.isIncome) byGroup.set(flow.groupId, (byGroup.get(flow.groupId) ?? 0) + flow.amount);
  const groups = [...byGroup]
    .map(([id, amount]) => ({ id, name: nameOf(model, 'group', id), amount }))
    .sort((a, b) => b.amount - a.amount);
  const returned = groups.filter((group) => group.amount < 0).map((group) => ({ ...group, amount: 0 - group.amount }));
  // Lo que va aparte no es gasto de su clase: va directo, igual que lo que no tiene clase.
  const isAside = ({ id }: { id: string }): boolean => model.settings.aside.includes(id);
  const spent = groups.filter((group) => group.amount > 0);
  const parts = byClassAmount(model, spent.filter((group) => !isAside(group)), (group) => group.amount);
  const hasStep = (part: ClassPart<unknown>): boolean => part.name !== '' && part.id !== NONE;
  const classes = parts.filter(hasStep).map(({ id, name, items }) => ({ id, name, amount: sum(items.map((group) => group.amount)) }));
  const to: Stream[] = [
    ...parts.flatMap((part) => part.items.map((group) => ({ ...group, klass: part.name, ...(hasStep(part) && { classId: part.id }) }))),
    ...withClass(model, spent.filter(isAside), (group) => group.amount),
  ];
  const from: Stream[] = income > 0 ? [{ id: 'income', name: tr('Ingresos', 'Income'), amount: income }] : [];
  if (returned.length > 0) from.push({ id: 'returned', name: tr('Devoluciones', 'Refunds'), amount: sum(returned.map((group) => group.amount)) });
  const left = sum(from.map((item) => item.amount)) - sum(to.map((item) => item.amount)) + Math.min(0, income);
  if (left > 0) to.push({ id: 'left', name: tr('Queda sin gastar', 'Left unspent'), amount: left });
  if (left < 0) from.push({ id: 'before', name: tr('De lo que ya tenías', 'From what you already had'), amount: 0 - left });
  if (income < 0) to.push({ id: 'income', name: tr('Ingresos corregidos', 'Corrected income'), amount: 0 - income });
  return { from, classes, to, total: sum(to.map((item) => item.amount)) };
}

export interface TableRow {
  id: string;
  name: string;
  values: number[];
}

// Suma por mes de cada elemento, de mayor a menor (FLU-4).
export function rowsBy(flows: Flow[], months: string[], key: (flow: Flow) => [id: string, name: string]): TableRow[] {
  const find = finder(months);
  const rows = new Map<string, TableRow>();
  for (const flow of flows) {
    const index = find(flow);
    if (index === undefined) continue;
    const [id, name] = key(flow);
    const row = rows.get(id) ?? { id, name, values: months.map(() => 0) };
    row.values[index]! += flow.amount;
    rows.set(id, row);
  }
  return [...rows.values()].sort((a, b) => sum(b.values) - sum(a.values));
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

// Los meses que dicen qué es lo habitual.
export const previousMonths = (model: Model, month: string): string[] =>
  model.months.filter((item) => item < month).slice(-AVERAGE_MONTHS);

export function monthSummary(model: Model, flows: Flow[], month: string): MonthSummary {
  const previous = previousMonths(model, month);
  const income = flows.filter((flow) => flow.isIncome);
  const spending = spendingIn(flows, ROOT);
  const average = (items: Flow[]): number | null =>
    previous.length === 0 ? null : Math.round(sum(sumBySlot(items, previous)) / previous.length);
  const pace = buildPace(model, spending, month, previous);
  return {
    income: sumBySlot(income, [month])[0]!,
    spending: sumBySlot(spending, [month])[0]!,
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
  // Saldo al final de cada día pedido.
  values: number[];
}

export function netWorth(model: Model, days: string[], excludedAccounts: string[]): AccountSeries[] {
  return model.accounts
    .filter((account) => !excludedAccounts.includes(account.id))
    .map(({ id, name, type, onBudget, changes }) => {
      const dates = Object.keys(changes);
      return { id, name, type, onBudget, values: days.map((day) => sum(dates.filter((date) => date <= day).map((date) => changes[date]!))) };
    });
}

export const totals = (series: { values: number[] }[], length: number): number[] =>
  Array.from({ length }, (_, index) => sum(series.map((item) => item.values[index]!)));

// ---------- Movimientos ----------

export type Kind = '' | 'in' | 'out';

export function movements(flows: Flow[], path: Path, kind: Kind): { list: Flow[]; total: number } {
  const inPath = (path.klass ?? '') + path.group + path.category + path.payee !== '';
  // Sin elegir nada se ve todo, también lo que va aparte del gasto.
  const outgoing = kind === 'in' ? [] : kind === '' && !inPath ? flows.filter((flow) => !flow.isIncome) : spendingIn(flows, path);
  // Al venir de un gasto solo se ven gastos; al venir de un ingreso, solo los de ese origen.
  const incoming =
    kind === 'out' || (inPath && kind !== 'in')
      ? []
      : flows.filter((flow) => flow.isIncome && (path.payee === '' || flow.payeeId === path.payee));
  const list = [...incoming, ...outgoing].sort((a, b) => b.date.localeCompare(a.date));
  return { list, total: sum(list.map(signed)) };
}

// Lo que necesita una lista de movimientos para buscar, ordenar y dibujarse.
export type Line = Pick<Flow, 'date' | 'payeeName' | 'categoryName' | 'accountName' | 'memo' | 'isIncome' | 'amount'>;

// Con el signo que se ve en el banco: los gastos restan.
export const signed = (flow: Line): number => (flow.isIncome ? flow.amount : 0 - flow.amount);

export const plain = (text: string): string => text.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase();

// Busca cada palabra en beneficiario, categoría, cuenta y nota, sin distinguir acentos ni mayúsculas (MOV-1).
export function searchFlows<T extends Line>(flows: T[], query: string): T[] {
  const words = plain(query).split(/\s+/).filter(Boolean);
  if (words.length === 0) return flows;
  return flows.filter((flow) => {
    const text = plain([flow.payeeName, flow.isIncome ? tr('Ingreso', 'Income') : flow.categoryName, flow.accountName, flow.memo ?? ''].join(' '));
    return words.every((word) => text.includes(word));
  });
}

export const ORDERS = ['date', 'payee', 'category', 'account', 'amount'] as const;
export type Order = (typeof ORDERS)[number];

export const categoryOf = (flow: Line): string => (flow.isIncome ? tr('Ingreso', 'Income') : flow.categoryName);
// Los emojis del principio no cuentan al ordenar.
const letters = (text: string): string => text.replace(/^[^\p{L}\p{N}]+/u, '');

// A igualdad, lo más reciente primero (MOV-2).
export function sortFlows<T extends Line>(flows: T[], order: Order, down: boolean): T[] {
  const compare: Record<Order, (a: Line, b: Line) => number> = {
    date: (a, b) => a.date.localeCompare(b.date),
    payee: (a, b) => letters(a.payeeName).localeCompare(letters(b.payeeName), LOCALE),
    category: (a, b) => letters(categoryOf(a)).localeCompare(letters(categoryOf(b)), LOCALE),
    account: (a, b) => letters(a.accountName).localeCompare(letters(b.accountName), LOCALE),
    amount: (a, b) => signed(a) - signed(b),
  };
  return [...flows].sort((a, b) => (down ? -1 : 1) * compare[order](a, b) || b.date.localeCompare(a.date));
}

export type GroupBy = '' | 'month' | 'category' | 'payee' | 'account';

export interface FlowGroup {
  id: string;
  name: string;
  list: Flow[];
  total: number;
}

// Los meses, del más reciente al más antiguo; lo demás, por importe (MOV-3).
export function groupFlows(flows: Flow[], by: Exclude<GroupBy, ''>): FlowGroup[] {
  const key: Record<Exclude<GroupBy, ''>, (flow: Flow) => [string, string]> = {
    month: (flow) => [flow.month, flow.month],
    category: (flow) => (flow.isIncome ? ['income', tr('Ingreso', 'Income')] : [flow.categoryId, flow.categoryName]),
    payee: (flow) => [flow.payeeId, flow.payeeName],
    account: (flow) => [flow.accountId, flow.accountName],
  };
  const groups = new Map<string, FlowGroup>();
  for (const flow of flows) {
    const [id, name] = key[by](flow);
    const group = groups.get(id) ?? { id, name, list: [], total: 0 };
    group.list.push(flow);
    group.total += signed(flow);
    groups.set(id, group);
  }
  return [...groups.values()].sort((a, b) => (by === 'month' ? b.id.localeCompare(a.id) : Math.abs(b.total) - Math.abs(a.total)));
}

// ---------- Historial de cambios (ACT-4) ----------

export interface FieldChange {
  name: string;
  // Los importes, como número.
  before: string | number;
  after: string | number;
}

const FIELDS = [
  ['date', tr('Fecha', 'Date')], ['amount', tr('Importe', 'Amount')], ['payee', tr('Beneficiario', 'Payee')], ['category', tr('Categoría', 'Category')], ['account', tr('Cuenta', 'Account')], ['memo', tr('Nota', 'Memo')],
] as const;

// Unos cuantos cambios como ejemplo, con alguno de cada clase, y cuántos quedan sin enseñar (ACT-10).
export function sampleChanges({ added, edited, removed, assigned }: Changes, limit: number) {
  const sizes = [added.length, edited.length, removed.length, assigned.length];
  const take = [0, 0, 0, 0];
  const total = sizes.reduce((sum, size) => sum + size, 0);
  // Un «y 1 más» ocupa lo mismo que enseñarlo.
  const room = total <= limit + 1 ? total : limit;
  for (let left = room, index = 0; left > 0; index = (index + 1) % sizes.length) {
    if (take[index]! >= sizes[index]!) continue;
    take[index]! += 1;
    left -= 1;
  }
  return {
    added: added.slice(0, take[0]), edited: edited.slice(0, take[1]), removed: removed.slice(0, take[2]), assigned: assigned.slice(0, take[3]), rest: total - room,
  };
}

// Qué ha cambiado en un movimiento editado. En uno dividido se indica también la parte de cada categoría que sigue estando.
export function editedFields(before: Movement, after: Movement): FieldChange[] {
  const partsOf = ({ parts = [] }: Movement): Map<string, number> => {
    const totals = new Map<string, number>();
    for (const { category, amount } of parts) totals.set(category, (totals.get(category) ?? 0) + amount);
    return totals;
  };
  const [old, now] = [partsOf(before), partsOf(after)];
  return [
    ...FIELDS.map(([key, name]) => ({ name, before: before[key], after: after[key] })),
    ...[...old].filter(([category]) => now.has(category)).map(([name, amount]) => ({ name, before: amount, after: now.get(name)! })),
  ].filter((field) => field.before !== field.after);
}
