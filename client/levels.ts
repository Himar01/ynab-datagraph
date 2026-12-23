// Entrar en una parte del mosaico o del anillo, y volver (INT-36, INT-37). Solo dice qué cambia en la dirección.

import { NONE, OTHER } from './calc.ts';
import type { By } from './calc.ts';
import type { View } from './state.ts';

export type Place = Pick<View, 'l' | 'g' | 'c' | 'o'>;

const FRESH = { by: '', off: [], det: '', dr: '' } as const;

// `null` si dentro no hay otro nivel: los beneficiarios de una categoría se ven en el panel.
export function enter(view: View, by: By, id: string): Partial<View> | null {
  if (id === OTHER) return { ...FRESH, by: view.by, o: view.o + 1 };
  if (by === 'class') return { ...FRESH, l: id, o: 0 };
  return by === 'group' && id !== NONE ? { ...FRESH, g: id, o: 0 } : null;
}

// Un nivel hacia arriba, por donde se entró. `null` si ya se ve todo.
export function leave(view: View): Partial<View> | null {
  if (view.o > 0) return { ...FRESH, by: view.by, o: view.o - 1 };
  // Lo que no tiene categoría es a la vez grupo y categoría.
  if (view.c !== '' && view.c !== view.g) return { ...FRESH, c: '' };
  if (view.g !== '') return { ...FRESH, g: '', c: '' };
  return view.l !== '' ? { ...FRESH, l: '', by: 'class' } : null;
}

// La parte de `from` que se ha abierto para llegar a `to`. `null` si no es un paso hacia dentro.
export function stepInto(from: Place, to: Place): string | null {
  const [klass, group, category] = [from.l !== to.l, from.g !== to.g, from.c !== to.c];
  if (!klass && !group && !category) return to.o === from.o + 1 ? OTHER : null;
  if (klass) return from.l === '' && from.g === '' && to.g === '' ? to.l : null;
  if (group) return from.g === '' && (to.c === '' || to.c === to.g) ? to.g : null;
  return from.c === '' ? to.c : null;
}
