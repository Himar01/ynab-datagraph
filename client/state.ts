// Lo que se está viendo, guardado tras el # de la dirección: «atrás», recargar y favoritos conservan la vista (INT-8).
// El navegador no envía esa parte a ningún servidor.

import type { By, Kind } from './calc.ts';

export const SECTIONS = ['resumen', 'gastos', 'patrimonio', 'movimientos'] as const;
export type Section = (typeof SECTIONS)[number];

// Duraciones que se pueden elegir, en meses. 0 es todo.
export const LENGTHS = [1, 6, 12, 24, 0];

export interface View {
  s: Section;
  // Último mes. Vacío es el actual, así que un favorito no se queda anclado.
  m: string;
  n: number;
  // Tramo de meses al hacer zoom.
  z: string;
  xa: string[];
  xc: string[];
  g: string;
  c: string;
  p: string;
  by: By | '';
  o: number;
  off: string[];
  k: Kind;
  t: string[];
}

export const START: View = {
  s: 'resumen', m: '', n: 1, z: '', xa: [], xc: [], g: '', c: '', p: '', by: '', o: 0, off: [], k: '', t: [],
};

// Lo que solo tiene sentido dentro de la vista actual.
export const LOCAL: Partial<View> = { z: '', g: '', c: '', p: '', by: '', o: 0, off: [], k: '' };

export function readView(hash: string): View {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const text = (key: string): string => params.get(key) ?? '';
  const list = (key: string): string[] => text(key).split(',').filter(Boolean);
  const oneOf = <T extends string | number>(value: T, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value) ? value : fallback;
  const page = Number(text('o'));
  return {
    s: oneOf(text('s') as Section, SECTIONS, START.s),
    m: /^\d{4}-(0[1-9]|1[0-2])$/.test(text('m')) ? text('m') : '',
    n: params.has('n') ? oneOf(Number(text('n')), LENGTHS, START.n) : START.n,
    z: /^\d{4}-\d{2}\.\d{4}-\d{2}$/.test(text('z')) ? text('z') : '',
    xa: list('xa'),
    xc: list('xc'),
    g: text('g'),
    c: text('c'),
    p: text('p'),
    by: oneOf(text('by') as By | '', ['', 'group', 'category', 'payee'], ''),
    o: Number.isInteger(page) && page > 0 ? page : 0,
    off: list('off'),
    k: oneOf(text('k') as Kind, ['', 'in', 'out'], ''),
    t: list('t'),
  };
}

export function writeView(view: View): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(view)) {
    const written = String(value);
    if (written !== String(START[key as keyof View])) params.set(key, written);
  }
  return `#${params}`;
}
