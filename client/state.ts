// Lo que se está viendo, guardado tras el # de la dirección: «atrás», recargar y favoritos conservan la vista (INT-8).
// El navegador no envía esa parte a ningún servidor.

import { ORDERS } from './calc.ts';
import type { By, GroupBy, Kind, Order } from './calc.ts';
import { readLevels, writeLevels } from './detail.ts';
import { LENGTHS, clipPeriod, presetPeriod, readPeriod, samePeriod } from './period.ts';
import type { Period } from './period.ts';

export const SECTIONS = ['resumen', 'gastos', 'flujo', 'patrimonio', 'movimientos', 'ajustes'] as const;
export type Section = (typeof SECTIONS)[number];

// Pestañas de cada sección. La vacía es la primera: Distribución en Gastos, Cuentas en Patrimonio y el historial en Ajustes.
export const SPENDING_TABS = ['', 'evo', 'comp', 'cal', 'plan'] as const;
export const WORTH_TABS = ['', 'cat'] as const;
export const SETTINGS_TABS = ['', 'mov', 'own'] as const;
export type Tab = (typeof SPENDING_TABS)[number] | (typeof WORTH_TABS)[number] | (typeof SETTINGS_TABS)[number];

const FORMS = ['', 'donut', 'map', 'lines', 'split', 'total'] as const;
export type Form = (typeof FORMS)[number];

export interface View {
  s: Section;
  // Meses que acaban en el actual; así un favorito no se queda anclado. -1 es lo normal en cada vista.
  n: number;
  // Fechas elegidas en el calendario. Mandan sobre `n`.
  r: string;
  xa: string[];
  xc: string[];
  tab: Tab;
  // Forma del gráfico. Vacía son barras.
  v: Form;
  pct: 0 | 1;
  cmp: '' | 'year';
  l: string;
  g: string;
  c: string;
  p: string;
  by: By | '';
  o: number;
  off: string[];
  k: Kind;
  q: string;
  // Columna por la que se ordena; con «-» delante, de mayor a menor. Vacío es lo normal en cada lista.
  ord: '' | Order | `-${Order}`;
  grp: GroupBy;
  // Cuenta elegida al comparar con YNAB.
  a: string;
  t: string[];
  // Lo abierto en el panel lateral, nivel a nivel, y sus fechas si no son las de la página.
  det: string;
  dr: string;
}

export const START: View = {
  s: 'resumen', n: -1, r: '', xa: [], xc: [],
  tab: '', v: '', pct: 0, cmp: '', l: '', g: '', c: '', p: '', by: '', o: 0, off: [], k: '',
  q: '', ord: '', grp: '', a: '', t: [], det: '', dr: '',
};

// Lo que solo tiene sentido dentro de la vista actual.
export const LOCAL: Partial<View> = {
  tab: '', v: '', pct: 0, cmp: '', q: '', ord: '', grp: '', a: '', l: '', g: '', c: '', p: '', by: '', o: 0, off: [], k: '', det: '', dr: '',
};

export function readView(hash: string): View {
  const params = new URLSearchParams(hash.replace(/^#/, ''));
  const text = (key: string): string => params.get(key) ?? '';
  const list = (key: string): string[] => text(key).split(',').filter(Boolean);
  const oneOf = <T extends string | number>(value: T, allowed: readonly T[], fallback: T): T =>
    allowed.includes(value) ? value : fallback;
  const page = Number(text('o'));
  const section = oneOf(text('s') as Section, SECTIONS, START.s);
  const tabs: readonly Tab[] = { gastos: SPENDING_TABS, patrimonio: WORTH_TABS, ajustes: SETTINGS_TABS }[section as string] ?? [''];
  const detail = writeLevels(readLevels(text('det')));
  return {
    s: section,
    n: params.has('n') ? oneOf(Number(text('n')), LENGTHS, START.n) : START.n,
    r: readPeriod(text('r')) ? text('r') : '',
    xa: list('xa'),
    xc: list('xc'),
    tab: oneOf(text('tab') as Tab, tabs, ''),
    v: oneOf(text('v') as Form, FORMS, ''),
    pct: text('pct') === '1' ? 1 : 0,
    cmp: text('cmp') === 'year' ? 'year' : '',
    l: text('l'),
    g: text('g'),
    c: text('c'),
    p: text('p'),
    by: oneOf(text('by') as By | '', ['', 'class', 'group', 'category', 'payee'], ''),
    o: Number.isInteger(page) && page > 0 ? page : 0,
    off: list('off'),
    k: oneOf(text('k') as Kind, ['', 'in', 'out'], ''),
    q: text('q').slice(0, 100),
    ord: oneOf(text('ord') as View['ord'], ['', ...ORDERS.flatMap((order) => [order, `-${order}`] as const)], ''),
    grp: oneOf(text('grp') as GroupBy, ['', 'month', 'category', 'payee', 'account'], ''),
    a: text('a'),
    t: list('t'),
    det: detail,
    dr: detail !== '' && readPeriod(text('dr')) ? text('dr') : '',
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

// ---------- Fechas ----------

// Los gráficos que comparan meses empiezan con un año; el registro de una cuenta, con todo; lo demás, con el mes actual.
export function lengthOf(view: View): number {
  if (view.n >= 0) return view.n;
  if (view.s === 'ajustes') return 0;
  return view.s === 'flujo' || view.s === 'patrimonio' || (view.s === 'gastos' && view.tab === 'evo') ? 12 : 1;
}

export function periodOf(view: View, span: Period): Period {
  const chosen = readPeriod(view.r);
  return (chosen && clipPeriod(chosen, span)) ?? presetPeriod(lengthOf(view), span);
}

// Si coincide con un atajo se guarda como atajo: al cambiar de mes seguirá al día.
export function withPeriod(period: Period, span: Period): Pick<View, 'n' | 'r'> {
  const preset = LENGTHS.find((length) => samePeriod(presetPeriod(length, span), period));
  return preset === undefined ? { n: -1, r: `${period.from}.${period.to}` } : { n: preset, r: '' };
}

// Para los enlaces a otra vista que deben enseñar las mismas fechas.
export const samePeriodAs = (view: View): Pick<View, 'n' | 'r'> => ({ n: lengthOf(view), r: view.r });
