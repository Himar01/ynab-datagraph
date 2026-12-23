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

// Para el mosaico y el anillo: los mismos colores, más apagados, que admiten letra blanca encima (GAS-8, GAS-9). Contraste de 5 como poco.
const TILES = ['#396fb6', '#b4512e', '#00715c', '#936619', '#ad4e78', '#2f7e35', '#6b5ed2'];
export const tileColor = (slot: number | null): string => (slot === null ? '#6b6f74' : TILES[slot]!);

export const colorOf = (theme: Theme, slot: number | null): string => (slot === null ? theme.other : theme.series[slot]!);

// Un hook por consulta: `matchMedia` avisa solo cuando cambia el resultado.
function mediaHook(query: string): () => boolean {
  const media = window.matchMedia(query);
  const subscribe = (notify: () => void) => {
    media.addEventListener('change', notify);
    return () => media.removeEventListener('change', notify);
  };
  return () => useSyncExternalStore(subscribe, () => media.matches);
}

const useSystemDark = mediaHook('(prefers-color-scheme: dark)');
export const useNarrow = mediaHook('(max-width: 48rem)');
// Un móvil apaisado o una ventana pequeña.
export const useMedium = mediaHook('(max-width: 62rem)');
// Se usa con ratón. Un iPhone, también apaisado, no.
export const hasMouse = (): boolean => window.matchMedia('(hover: hover) and (pointer: fine)').matches;
// El dispositivo pide menos movimiento (INT-24).
const CALM = '(prefers-reduced-motion: reduce)';
export const useCalm = mediaHook(CALM);
export const isCalm = (): boolean => window.matchMedia(CALM).matches;

// ---------- Aspecto elegido (CAL-6) ----------

export const APPEARANCES = ['auto', 'light', 'dark'] as const;
export type Appearance = (typeof APPEARANCES)[number];

// Se recuerda solo en este dispositivo. `web/aspecto.js` lo aplica antes de dibujar nada, para que no haya un destello.
const APPEARANCE_KEY = 'aspecto';
const watchers = new Set<() => void>();
const watch = (notify: () => void) => {
  watchers.add(notify);
  return () => watchers.delete(notify);
};
const readAppearance = (): Appearance => APPEARANCES.find((item) => item === localStorage.getItem(APPEARANCE_KEY)) ?? 'auto';

export const useAppearance = (): Appearance => useSyncExternalStore(watch, readAppearance);

export function setAppearance(next: Appearance): void {
  localStorage.setItem(APPEARANCE_KEY, next);
  document.documentElement.style.colorScheme = next === 'auto' ? '' : next;
  for (const notify of watchers) notify();
}

export function useTheme(): Theme {
  const systemDark = useSystemDark();
  const chosen = useAppearance();
  return (chosen === 'auto' ? systemDark : chosen === 'dark') ? DARK : LIGHT;
}
