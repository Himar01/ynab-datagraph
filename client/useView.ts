import { useMemo, useSyncExternalStore } from 'react';

import { readLevels, writeLevels } from './detail.ts';
import type { Level } from './detail.ts';
import type { Period } from './period.ts';
import { readView, writeView } from './state.ts';
import type { View } from './state.ts';

const CHANGED = 'vista';

// La página no salta al volver atrás: cerrar el panel deja todo donde estaba (INT-21).
history.scrollRestoration = 'manual';

function subscribe(notify: () => void): () => void {
  for (const event of ['popstate', 'hashchange', CHANGED]) window.addEventListener(event, notify);
  return () => {
    for (const event of ['popstate', 'hashchange', CHANGED]) window.removeEventListener(event, notify);
  };
}

export const useView = (): View => {
  const hash = useSyncExternalStore(subscribe, () => location.hash);
  return useMemo(() => readView(hash), [hash]);
};

const CLOSED = { det: '', dr: '' };

// Dirección de la vista actual con algunos cambios, para los enlaces. Llevan a otro sitio, así que el panel se cierra.
export const linkTo = (view: View, change: Partial<View>): string => writeView({ ...view, ...CLOSED, ...change });

function visit(change: Partial<View>, state: object | null, replace: boolean): void {
  const hash = writeView({ ...readView(location.hash), ...change });
  if (hash === (location.hash || '#')) return;
  if (replace) history.replaceState(state, '', hash);
  else history.pushState(state, '', hash);
  window.dispatchEvent(new Event(CHANGED));
}

// `replace` no deja un paso en «atrás»: sirve para los gestos continuos.
export const go = (change: Partial<View>, replace = false): void => visit(change, replace ? history.state : null, replace);

// ---------- Panel lateral ----------

// Cuántos pasos de «atrás» ha añadido el panel desde que se abrió. 0 si no se sabe: al recargar o al cambiar un filtro.
const panelSteps = (): number => (history.state as { panel?: number } | null)?.panel ?? 0;

const addressOf = (levels: Level[], scope?: Period): Pick<View, 'det' | 'dr'> => ({
  det: writeLevels(levels),
  dr: scope ? `${scope.from}.${scope.to}` : '',
});

export function isOpen(view: View, levels: Level[], scope?: Period): boolean {
  const { det, dr } = addressOf(levels, scope);
  return view.det === det && view.dr === dr;
}

// Sin `scope` valen las fechas de la página. Pulsar lo que ya está abierto lo cierra.
export function openDetail(levels: Level[], scope?: Period): void {
  const view = readView(location.hash);
  if (isOpen(view, levels, scope)) return closeDetail();
  const depth = readLevels(view.det).length;
  // Pasar de un dato a otro no añade pasos: «atrás» cierra el panel o sube un nivel.
  const deeper = levels.length > depth;
  const steps = depth === 0 ? 1 : panelSteps() === 0 ? 0 : panelSteps() + 1;
  visit(addressOf(levels, scope), deeper ? { panel: steps } : history.state, !deeper);
}

export function closeDetail(): void {
  if (panelSteps() > 0) history.go(0 - panelSteps());
  else visit(CLOSED, null, true);
}

export function backInDetail(levels: Level[], scope?: Period): void {
  if (panelSteps() > 1) history.back();
  else visit(addressOf(levels.slice(0, -1), scope), history.state, true);
}

// Cambia las fechas del panel sin cambiar de nivel.
export const scopeDetail = (levels: Level[], scope?: Period): void => visit(addressOf(levels, scope), history.state, true);
