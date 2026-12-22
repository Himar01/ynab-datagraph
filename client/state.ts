// Lo que se está viendo, guardado tras el # de la dirección: «atrás», recargar y favoritos conservan la vista (INT-8).
// El navegador no envía esa parte a ningún servidor.

import { ORDERS } from './calc.ts';
import type { By, GroupBy, Kind, Order } from './calc.ts';

export const SECTIONS = ['resumen', 'gastos', 'flujo', 'patrimonio', 'movimientos', 'ajustes'] as const;
export type Section = (typeof SECTIONS)[number];

export const TABS = ['', 'evo', 'comp', 'cal', 'plan'] as const;
export type Tab = (typeof TABS)[number];

const FORMS = ['', 'donut', 'map', 'lines', 'split'] as const;
export type Form = (typeof FORMS)[number];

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
  // Pestaña de Gastos. Vacía es Distribución.
  tab: Tab;
  // Forma del gráfico. Vacía son barras.
  v: Form;
  pct: 0 | 1;
  cmp: '' | 'year';
  // Día elegido en el calendario.
  d: number;
  l: string;
  g: string;
  c: string;
  p: string;
  by: By | '';
  o: number;
  off: string[];
  k: Kind;
  q: string;
  // Columna por la que se ordena; con «-» delante, de mayor a menor.
  ord: Order | `-${Order}`;
  grp: GroupBy;
  t: string[];
}

export const START: View = {
  s: 'resumen', m: '', n: 1, z: '', xa: [], xc: [],
  tab: '', v: '', pct: 0, cmp: '', d: 0, l: '', g: '', c: '', p: '', by: '', o: 0, off: [], k: '',
  q: '', ord: '-date', grp: '', t: [],
};

// Lo que solo tiene sentido dentro de la vista actual.
export const LOCAL: Partial<View> = {
  z: '', tab: '', v: '', pct: 0, cmp: '', d: 0, q: '', ord: '-date', grp: '', l: '', g: '', c: '', p: '', by: '', o: 0, off: [], k: '',
};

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
    tab: oneOf(text('tab') as Tab, TABS, ''),
    v: oneOf(text('v') as Form, FORMS, ''),
    pct: text('pct') === '1' ? 1 : 0,
    cmp: text('cmp') === 'year' ? 'year' : '',
    d: /^([1-9]|[12]\d|3[01])$/.test(text('d')) ? Number(text('d')) : 0,
    l: text('l'),
    g: text('g'),
    c: text('c'),
    p: text('p'),
    by: oneOf(text('by') as By | '', ['', 'class', 'group', 'category', 'payee'], ''),
    o: Number.isInteger(page) && page > 0 ? page : 0,
    off: list('off'),
    k: oneOf(text('k') as Kind, ['', 'in', 'out'], ''),
    q: text('q').slice(0, 100),
    ord: oneOf(text('ord') as View['ord'], ORDERS.flatMap((order) => [order, `-${order}`] as const), START.ord),
    grp: oneOf(text('grp') as GroupBy, ['', 'month', 'category', 'payee', 'account'], ''),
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
