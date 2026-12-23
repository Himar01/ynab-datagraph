// Entrar en una parte del mosaico o del anillo, y volver (INT-36, INT-37). Solo dice qué cambia en la dirección.

import { NONE, OTHER } from './calc.ts';
import type { By } from './calc.ts';
import type { View } from './state.ts';

export type Place = Pick<View, 'l' | 'g' | 'c' | 'o'>;

const FRESH = { by: '', off: [], det: '', dr: '' } as const;

// `null` si dentro no hay otro nivel: los beneficiarios de una categoría se ven en el panel.
// Desde un conjunto del mosaico se llega saltándose un paso (GAS-10). Para volver a donde se estaba, `by` dice de dónde se viene:
// `category` en un grupo es que se estaba en Categorías, y `group` en una clase, en Grupos. Dentro no cambia lo que se ve.
export function enter(view: View, by: By, id: string): Partial<View> | null {
  if (id === OTHER) return { ...FRESH, by: view.by, o: view.o + 1 };
  if (by === 'class') return { ...FRESH, by: view.by === 'class' ? '' : 'group', l: id, o: 0 };
  return by === 'group' && id !== NONE ? { ...FRESH, by: outside(view), g: id, o: 0 } : null;
}

// Cómo se repartía el nivel de fuera del grupo en el que se está.
export const outside = ({ by }: Pick<View, 'by'>): View['by'] => (by === 'category' || by === 'group' ? by : '');

// Cómo se repartía todo el gasto: quien ha entrado por una clase vuelve a las clases (INT-37).
export const outermost = (view: Pick<View, 'l' | 'g' | 'by'>): View['by'] =>
  view.l === '' ? (view.g === '' ? view.by : outside(view)) : view.by === 'group' ? '' : 'class';

// Un nivel hacia arriba, por donde se entró. `null` si ya se ve todo.
export function leave(view: View): Partial<View> | null {
  if (view.o > 0) return { ...FRESH, by: view.by, o: view.o - 1 };
  // Lo que no tiene categoría es a la vez grupo y categoría.
  if (view.c !== '' && view.c !== view.g) return { ...FRESH, by: outside(view), c: '' };
  if (view.g !== '') return { ...FRESH, by: outside(view), g: '', c: '' };
  return view.l !== '' ? { ...FRESH, l: '', by: outermost(view) } : null;
}

// La parte de `from` que se ha abierto para llegar a `to`. `null` si no es un paso hacia dentro.
export function stepInto(from: Place, to: Place): string | null {
  const [klass, group, category] = [from.l !== to.l, from.g !== to.g, from.c !== to.c];
  if (!klass && !group && !category) return to.o === from.o + 1 ? OTHER : null;
  if (klass) return from.l === '' && from.g === '' && to.g === '' ? to.l : null;
  if (group) return from.g === '' && (to.c === '' || to.c === to.g) ? to.g : null;
  return from.c === '' ? to.c : null;
}
