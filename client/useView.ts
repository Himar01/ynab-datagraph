import { useMemo, useSyncExternalStore } from 'react';

import { readView, writeView } from './state.ts';
import type { View } from './state.ts';

const CHANGED = 'vista';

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

// Dirección de la vista actual con algunos cambios, para los enlaces.
export const linkTo = (view: View, change: Partial<View>): string => writeView({ ...view, ...change });

// `replace` no deja un paso en «atrás»: sirve para los gestos continuos.
export function go(change: Partial<View>, replace = false): void {
  const hash = writeView({ ...readView(location.hash), ...change });
  if (hash === (location.hash || '#')) return;
  if (replace) history.replaceState(null, '', hash);
  else history.pushState(null, '', hash);
  window.dispatchEvent(new Event(CHANGED));
}
