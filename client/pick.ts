// Listas de casillas de los filtros: marcar, quitar, buscar y decir qué se ve (INT-25 a INT-27, INT-30).
// No depende del navegador: se prueba con Node.

import { tr } from '../server/language.ts';

import { NONE, byClass, plain } from './calc.ts';
import type { Model } from './calc.ts';

export interface PickItem {
  id: string;
  name: string;
}

export interface PickGroup extends PickItem {
  items: PickItem[];
}

// Una clase. Sin nombre si ningún grupo la tiene: entonces no se dibuja, igual que un grupo sin nombre.
export interface PickPart extends PickItem {
  groups: PickGroup[];
}

export type Marked = ReadonlySet<string>;

export const itemsOf = (part: PickPart): PickItem[] => part.groups.flatMap((group) => group.items);
export const allItems = (parts: PickPart[]): PickItem[] => parts.flatMap(itemsOf);

// Una lista corrida, sin clases ni grupos.
export const flatList = (items: PickItem[]): PickPart[] => [{ id: '', name: '', groups: [{ id: '', name: '', items }] }];

// Categorías por clase y grupo, en el orden en que llegan los grupos.
export function categoryList(model: Model, groups: { id: string; name: string }[], items: (PickItem & { groupId: string })[]): PickPart[] {
  return byClass(model, groups, (group) => group.id).map((part) => ({
    id: part.id,
    name: part.name,
    groups: part.items.map(({ id, name }) => ({ id, name, items: items.filter((item) => item.groupId === id) })),
  }));
}

// ---------- Marcar ----------

// Lo que está a medias, al pulsarlo, se marca entero.
export function toggleMarks(marked: Marked, items: PickItem[]): Set<string> {
  const next = new Set(marked);
  const whole = items.every((item) => marked.has(item.id));
  for (const { id } of items) whole ? next.delete(id) : next.add(id);
  return next;
}

export const markAll = (parts: PickPart[]): Set<string> => new Set(allItems(parts).map((item) => item.id));

export type MarkState = 'all' | 'some' | 'none';

export function stateOf(marked: Marked, items: PickItem[]): MarkState {
  const count = items.filter((item) => marked.has(item.id)).length;
  return count === 0 ? 'none' : count === items.length ? 'all' : 'some';
}

// ---------- Lo que se guarda: grupos o elementos quitados ----------

export function marksOf(parts: PickPart[], excluded: string[]): Set<string> {
  const out = new Set(excluded);
  return new Set(parts.flatMap((part) => part.groups.flatMap((group) => (out.has(group.id) ? [] : group.items.filter((item) => !out.has(item.id)).map((item) => item.id)))));
}

// Un grupo que falta entero se guarda como grupo.
export const exclusionsOf = (parts: PickPart[], marked: Marked): string[] =>
  parts.flatMap((part) =>
    part.groups.flatMap((group) =>
      group.id !== '' && stateOf(marked, group.items) === 'none' ? [group.id] : group.items.filter((item) => !marked.has(item.id)).map((item) => item.id),
    ),
  );

// ---------- Buscar ----------

// Si coincide el nombre del grupo, salen todas sus categorías. Sin distinguir acentos ni mayúsculas.
export function searchList(parts: PickPart[], query: string): PickPart[] {
  const text = plain(query.trim());
  if (text === '') return parts;
  const has = ({ name }: PickItem): boolean => plain(name).includes(text);
  return parts.flatMap((part) => {
    const groups = part.groups.flatMap((group) => {
      const items = has(group) ? group.items : group.items.filter(has);
      return items.length === 0 ? [] : [{ ...group, items }];
    });
    return groups.length === 0 ? [] : [{ ...part, groups }];
  });
}

// ---------- Aviso de lo que se ve (INT-30) ----------

export interface Chip {
  text: string;
  // Lo que queda guardado al quitar el aviso.
  excluded: string[];
}

const MAX_NAMES = 3;

const listed = (names: string[]): string => (names.length < 2 ? names.join('') : `${names.slice(0, -1).join(', ')} ${tr('y', 'and')} ${names.at(-1)}`);

// Lo más grande que esté entero: la clase, si no el grupo, si no cada elemento.
function wholeUnits(parts: PickPart[], isIn: (item: PickItem) => boolean): { name: string; items: PickItem[] }[] {
  const names = allItems(parts).map((item) => item.name);
  return parts.flatMap((part) => {
    // «Sin clase» no dice nada como nombre: se nombran sus grupos.
    if (part.name !== '' && part.id !== NONE && itemsOf(part).every(isIn)) return [{ name: part.name, items: itemsOf(part) }];
    return part.groups.flatMap((group) => {
      if (group.name !== '' && group.items.every(isIn)) return [{ name: group.id === NONE ? tr('lo que no tiene categoría', 'uncategorized') : group.name, items: group.items }];
      return group.items.filter(isIn).map((item) => {
        const repeated = group.name !== '' && names.filter((name) => name === item.name).length > 1;
        return { name: repeated ? `${item.name} (${group.name})` : item.name, items: [item] };
      });
    });
  });
}

// Con pocas marcadas dice cuáles se ven; si no, las que faltan, cada una con su aviso para poder devolverla sola.
export function chipsOf(parts: PickPart[], excluded: string[], noun: string): Chip[] {
  const marked = marksOf(parts, excluded);
  const [shown, missing] = [wholeUnits(parts, (item) => marked.has(item.id)), wholeUnits(parts, (item) => !marked.has(item.id))];
  if (missing.length === 0) return [];
  if (shown.length > 0 && shown.length <= MAX_NAMES && shown.length < missing.length) {
    return [{ text: `${tr('Solo', 'Only')} ${listed(shown.map((unit) => unit.name))}`, excluded: [] }];
  }
  if (missing.length > MAX_NAMES) return [{ text: tr(`Sin ${allItems(parts).length - marked.size} ${noun}`, `Without ${allItems(parts).length - marked.size} ${noun}`), excluded: [] }];
  return missing.map((unit) => ({
    text: tr(`Sin ${unit.name}`, `Without ${unit.name}`),
    excluded: exclusionsOf(parts, new Set([...marked, ...unit.items.map((item) => item.id)])),
  }));
}
