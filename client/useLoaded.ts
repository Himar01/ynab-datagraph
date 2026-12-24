import { tr } from '../server/language.ts';

import { useEffect, useState } from 'react';

interface Loaded<T> {
  data: T | null;
  failed: boolean;
}

// Pide algo a la app y lo vuelve a pedir si cambia `key`. Mientras llega lo nuevo se conserva lo anterior, para que no parpadee.
export function useLoaded<T>(load: () => Promise<T>, key: string): Loaded<T> {
  const [state, setState] = useState<Loaded<T>>({ data: null, failed: false });
  useEffect(() => {
    let current = true;
    load().then(
      (data) => current && setState({ data, failed: false }),
      () => current && setState((last) => ({ ...last, failed: true })),
    );
    return () => {
      current = false;
    };
  }, [key]);
  return state;
}

export const LOAD_ERROR = tr('No se ha podido cargar. Comprueba que la app sigue en marcha y vuelve a entrar.', 'Could not load. Check that the app is still running and come back.');
