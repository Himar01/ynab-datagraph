// Lo que enseña el panel lateral (INT-18 a INT-20): qué movimientos tiene cada nivel, su importe y lo que hay dentro.
// No depende del navegador: se prueba con Node.

import { NONE, idOf, lastComparableDay, nameOf, orderOf, previousMonths, spendingIn, sum } from './calc.ts';
import type { By, Flow, Model, Path } from './calc.ts';
import { comparison, daysIn, isWhole, monthOf, monthsIn } from './period.ts';
import type { Period } from './period.ts';

// `other` es «Otros»; `out` y `in`, todo el gasto y todo lo ingresado; `payer`, un origen de ingresos; `net`, ingresos menos gastos;
// `plan`, una categoría del plan en un mes; `worth`, el patrimonio.
const LEVEL_KINDS = ['class', 'group', 'category', 'payee', 'other', 'out', 'in', 'payer', 'net', 'plan', 'worth', 'account'] as const;
export type LevelKind = (typeof LEVEL_KINDS)[number];

export interface Level {
  kind: LevelKind;
  id: string;
}

// En la dirección se escriben como «group:g1~category:c1».
export const writeLevels = (levels: Level[]): string => levels.map(({ kind, id }) => `${kind}:${id}`).join('~');

export function readLevels(text: string): Level[] {
  const levels = text.split('~').filter(Boolean).map((part): Level => {
    const [kind = '', ...id] = part.split(':');
    return { kind: kind as LevelKind, id: id.join(':') };
  });
  return levels.every((level) => LEVEL_KINDS.includes(level.kind)) ? levels : [];
}

// ---------- «Otros» ----------

// Son los que quedan tras los `skip` primeros: «category.7». En el mosaico, cada grupo tiene los suyos: «category.7.g1» (GAS-10).
export const othersId = (by: By, skip: number, group = ''): string => `${by}.${skip}${group && `.${group}`}`;

export function readOthers(id: string): { by: By; skip: number; group: string } {
  const [by, skip, ...group] = id.split('.');
  return { by: (['class', 'group', 'category', 'payee'] as const).find((item) => item === by) ?? 'group', skip: Number(skip) || 0, group: group.join('.') };
}

// ---------- Movimientos de un nivel ----------

export const groupOf = (model: Model, categoryId: string): string =>
  model.categories.find((category) => category.id === categoryId)?.groupId ?? model.plan.find((row) => row.categoryId === categoryId)?.groupId ?? '';

// `base` es lo que ya está en grande en la página. Cada nivel concreta el anterior.
export const pathTo = (model: Model, base: Path, levels: Level[]): Path =>
  levels.reduce<Path>((path, { kind, id }) => {
    if (kind === 'class') return { ...path, klass: id };
    // Lo que no tiene categoría es a la vez grupo y categoría.
    if (kind === 'group') return { ...path, group: id, category: id === NONE ? NONE : '' };
    if (kind === 'category' || kind === 'plan') return { ...path, group: groupOf(model, id), category: id };
    return kind === 'payee' ? { ...path, payee: id } : path;
  }, base);

// `seen` son los movimientos que se ven en la página: de ellos depende qué hay en «Otros».
export function flowsOf(model: Model, flows: Flow[], base: Path, levels: Level[], seen = flows): Flow[] {
  const income = levels.findLast(({ kind }) => kind === 'in' || kind === 'payer');
  if (income) return flows.filter((flow) => flow.isIncome && (income.kind === 'in' || flow.payeeId === income.id));
  const list = spendingIn(flows, pathTo(model, base, levels));
  const others = levels.find(({ kind }) => kind === 'other');
  if (!others) return list;
  const { by, skip, group } = readOthers(others.id);
  const { ids: order, amounts } = orderOf(model, seen, group === '' ? base : { ...base, group }, by);
  // En los de un grupo no hay devoluciones.
  const ids = new Set((group === '' ? order : order.filter((id) => amounts.get(id)! > 0)).slice(skip));
  return list.filter((flow) => ids.has(idOf(flow, by)));
}

// En qué se reparte un nivel. `null` si ya no hay nada más pequeño que sus movimientos.
export function innerKind(model: Model, base: Path, levels: Level[], scope: Period): By | 'payer' | null {
  const { kind, id } = levels.at(-1)!;
  if (kind === 'in') return 'payer';
  if (kind === 'payer' || kind === 'payee') return null;
  if (kind === 'other') return readOthers(id).by;
  const path = pathTo(model, base, levels);
  if (path.category !== '') return 'payee';
  return path.group !== '' || (kind === 'out' && daysIn(scope) === 1) ? 'category' : 'group';
}

export interface Piece {
  id: string;
  name: string;
  amount: number;
}

// De mayor a menor (CAL-10).
export function piecesOf(model: Model, list: Flow[], by: By | 'payer'): Piece[] {
  const key: By = by === 'payer' ? 'payee' : by;
  const totals = new Map<string, number>();
  for (const flow of list) totals.set(idOf(flow, key), (totals.get(idOf(flow, key)) ?? 0) + flow.amount);
  return [...totals].map(([id, amount]) => ({ id, name: nameOf(model, key, id), amount })).sort((a, b) => b.amount - a.amount);
}

// ---------- Frente a lo habitual ----------

export interface Usual {
  amount: number;
  change: number;
  // El periodo con el que se compara. `null`: la media de los meses anteriores.
  other: Period | null;
  // Si esa media no es de meses enteros, el día hasta el que cuenta.
  until: number | null;
}

const totalOf = (list: Flow[], { from, to }: Period): number => sum(list.filter((flow) => flow.date >= from && flow.date <= to).map((flow) => flow.amount));

// Un mes, o su principio, se compara con la media de los anteriores hasta el mismo día; lo demás, con un periodo anterior igual de largo.
export function usualOf(model: Model, all: Flow[], scope: Period): Usual | null {
  if (daysIn(scope) === 1) return null;
  if (scope.from.endsWith('-01') && monthsIn(scope).length === 1) {
    const month = monthOf(scope.from);
    const previous = previousMonths(model, month);
    if (previous.length === 0) return null;
    const last = lastComparableDay(model, month);
    const until = isWhole(scope) ? last : Math.min(last, Number(scope.to.slice(8)));
    const amount = Math.round(sum(all.filter((flow) => flow.day <= until && previous.includes(flow.month)).map((flow) => flow.amount)) / previous.length);
    return { amount, change: totalOf(all, scope) - amount, other: null, until: isWhole(scope) && month !== model.current ? null : until };
  }
  const compared = comparison(scope, '', model.span, model.today);
  if (compared === null) return null;
  const amount = totalOf(all, compared.before);
  return { amount, change: totalOf(all, compared.now) - amount, other: compared.other, until: null };
}

// ---------- Evolución ----------

const YEAR = 12;

// Los últimos 12 meses. Si lo que se mira es más antiguo, los 12 que acaban en él.
export function yearOf(model: Model, scope: Period): string[] {
  const recent = model.months.slice(-YEAR);
  const month = monthOf(scope.to);
  return month >= recent[0]! ? recent : model.months.filter((item) => item <= month).slice(-YEAR);
}

// Media de los meses terminados.
export function meanOf(model: Model, months: string[], values: number[]): number | null {
  const done = values.filter((_, index) => months[index]! < model.current);
  return done.length === 0 ? null : Math.round(sum(done) / done.length);
}
