// El mosaico en conjuntos: las categorías por grupo y los grupos por clase (GAS-10). No depende del navegador: se prueba con Node.

import { tr } from '../server/language.ts';

import { NONE, OTHER, nameOf, sum } from './calc.ts';
import type { By, Model, Series } from './calc.ts';
import { groupOf, othersId, readOthers } from './detail.ts';
import type { Level } from './detail.ts';

// Una parte de Distribución.
export interface Item extends Series {
  // Lo que abre en el panel.
  level: Level;
  // El conjunto en el que va y su nombre. Vacíos si va suelta.
  set: string;
  setName: string;
  // Cuántas cosas junta. 0 si es una sola.
  inside: number;
}

// «Otros» de un grupo no es el de otro.
export const othersOf = (group: string): string => (group === '' ? OTHER : `${OTHER}.${group}`);
export const isOthers = (id: string): boolean => id.split('.')[0] === OTHER;

// La parte del gráfico que abre un nivel del panel.
export const itemIdOf = ({ kind, id }: Level): string => (kind === 'other' ? othersOf(readOthers(id).group) : id);

export const plainItem = (series: Series, by: By, until: number): Item => ({
  ...series,
  level: series.id === OTHER ? { kind: 'other', id: othersId(by, until) } : { kind: by, id: series.id },
  set: '',
  setName: '',
  inside: 0,
});

function joined(list: Series[], id: string, name: string): Series {
  const values = list[0]!.values.map((_, index) => sum(list.map((item) => item.values[index]!)));
  return { id, name, color: null, values, total: sum(list.map((item) => item.total)) };
}

// Reparte las categorías por grupo. Las que no llegan a `least` de lo que se dibuja van a «Otros» de su grupo, si son dos o más.
// Si no llega ninguna, todo el grupo es una sola parte con su nombre. Las devoluciones nunca van a «Otros»: lo dejarían corto.
export function inGroups(model: Model, categories: Series[], least: number): Item[] {
  const enough = least * sum(categories.map((item) => Math.max(0, item.total)));
  const groups = new Map<string, Series[]>();
  for (const item of categories) {
    const group = item.id === NONE ? NONE : groupOf(model, item.id);
    groups.set(group, [...(groups.get(group) ?? []), item]);
  }
  return [...groups].flatMap(([group, all]): Item[] => {
    const own = all.filter((item) => item.total !== 0);
    if (group === NONE) return own.map((item) => plainItem(item, 'category', 0));
    const spent = own.filter((item) => item.total > 0);
    const small = spent.filter((item) => item.total < enough);
    const name = nameOf(model, 'group', group);
    if (spent.length > 0 && small.length === spent.length) {
      return [{ ...plainItem(joined(own, group, name), 'group', 0), inside: own.length }];
    }
    const kept = small.length < 2 ? own : own.filter((item) => !small.includes(item));
    const items = kept.map((item): Item => ({ ...plainItem(item, 'category', 0), set: group, setName: name }));
    if (small.length < 2) return items;
    const level: Level = { kind: 'other', id: othersId('category', spent.length - small.length, group) };
    return [...items, { ...joined(small, othersOf(group), tr('Otros', 'Other')), level, set: group, setName: name, inside: small.length }];
  });
}

export interface Group<T> {
  id: string;
  name: string;
  items: T[];
}

// Los conjuntos, de mayor a menor según `amountOf`. Lo suelto va junto y sin nombre.
export function setsOf<T extends { set: string; setName: string }>(items: T[], amountOf: (item: T) => number): Group<T>[] {
  const sets = new Map<string, Group<T>>();
  for (const item of items) {
    const set = sets.get(item.set) ?? { id: item.set, name: item.setName, items: [] };
    set.items.push(item);
    sets.set(item.set, set);
  }
  const total = (set: Group<T>): number => sum(set.items.map(amountOf));
  return [...sets.values()].sort((a, b) => total(b) - total(a));
}

// En una lista: cada conjunto con lo suyo de mayor a menor, «Otros» detrás y lo suelto al final (CAL-10).
export const listed = (items: Item[]): Item[] =>
  setsOf(items, (item) => item.total)
    .sort((a, b) => Number(a.id === '') - Number(b.id === ''))
    .flatMap((set) => set.items.sort((a, b) => Number(isOthers(a.id)) - Number(isOthers(b.id)) || b.total - a.total));
