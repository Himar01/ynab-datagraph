import { useSyncExternalStore } from 'react';

export interface Theme {
  surface: string;
  text: string;
  muted: string;
  grid: string;
  axis: string;
  series: string[];
  other: string;
}

// El orden de los colores está elegido para distinguirse también con daltonismo. No se reordena.
const LIGHT: Theme = {
  surface: '#ffffff',
  text: '#191919',
  muted: '#666666',
  grid: '#e7e7e7',
  axis: '#c2c2c2',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  other: '#a3a3a3',
};

const DARK: Theme = {
  surface: '#191919',
  text: '#efefef',
  muted: '#9c9c9c',
  grid: '#303030',
  axis: '#474747',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
  other: '#6f6f6f',
};

const dark = window.matchMedia('(prefers-color-scheme: dark)');

export function useTheme(): Theme {
  const isDark = useSyncExternalStore(
    (notify) => {
      dark.addEventListener('change', notify);
      return () => dark.removeEventListener('change', notify);
    },
    () => dark.matches,
  );
  return isDark ? DARK : LIGHT;
}
