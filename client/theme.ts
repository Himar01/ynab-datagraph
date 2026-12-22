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
  text: '#17181a',
  muted: '#5e6166',
  grid: '#e1e2e4',
  axis: '#c2c4c8',
  series: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2'],
  other: '#a3a3a3',
};

const DARK: Theme = {
  surface: '#131416',
  text: '#f1f1f0',
  muted: '#a4a7ac',
  grid: '#303337',
  axis: '#4a4e54',
  series: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef'],
  other: '#6f6f6f',
};

export const colorOf = (theme: Theme, slot: number | null): string => (slot === null ? theme.other : theme.series[slot]!);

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
