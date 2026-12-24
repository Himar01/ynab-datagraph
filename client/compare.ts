// Comparar dos fechas de un gráfico: qué se compara y qué se dice (INT-32, INT-35).
// No depende del navegador: se prueba con Node.

import { tr } from '../server/language.ts';

import type { Pace } from './calc.ts';
import { betweenSlots, percent, plural, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import type { Slot } from './period.ts';

export type Tone = 'good' | 'bad' | '';

export interface Reading {
  tone: Tone;
  main: string;
  // Al lado de lo principal. Si lo hay, el color va en la línea de abajo.
  beside: string;
  below: string;
}

export interface Comparable {
  count: number;
  // Altura de la marca en cada posición. `null` si lo que se compara no está dibujado.
  heights: (number | null)[] | null;
  // Con barras se apagan las demás columnas; con líneas, lo que queda fuera del tramo.
  columns: boolean;
  can: (index: number) => boolean;
  read: (from: number, to: number) => Reading;
}

export interface Measure {
  // 1 si subir es bueno.
  good: 1 | -1;
  // Lo mínimo que se lee en pantalla: por debajo es que no ha cambiado.
  step: number;
  share: boolean;
  text: (size: number) => string;
}

export const inMoney = (money: Money, good: 1 | -1): Measure => ({ good, step: 1000, share: true, text: money.short });
export const IN_POINTS: Measure = { good: 1, step: 0.01, share: false, text: (size) => plural(Math.round(size * 100), tr('punto', 'point'), tr('puntos', 'points')) };
export const IN_DAYS: Measure = { good: 1, step: 1, share: false, text: (size) => plural(size, tr('día', 'day'), tr('días', 'days')) };

export interface Difference {
  sign: -1 | 0 | 1;
  size: number;
  // Sobre el punto de partida. `null` si no dice nada: desde cero, con negativos o si es desmedido.
  share: number | null;
}

const TOO_BIG = 10;

export function differenceOf(from: number, to: number, step: number): Difference {
  const size = Math.abs(to - from);
  const sign = Math.round(size / step) === 0 ? 0 : to > from ? 1 : -1;
  const share = size / from;
  return { sign, size, share: sign !== 0 && from > 0 && to >= 0 && share >= 0.005 && share < TOO_BIG ? share : null };
}

const ARROWS = { 1: '▲', [-1]: '▼' } as Record<number, string>;
const toneOf = (sign: number, good: 1 | -1): Tone => (sign === 0 ? '' : sign === good ? 'good' : 'bad');

interface Options {
  today: string;
  // Qué son los importes, si el gráfico tiene varios: «Lo que te queda».
  what?: string;
  // El mes en curso todavía va a cambiar: se avisa. En un saldo no hace falta.
  grows?: boolean;
  heights?: (number | null)[] | null;
  columns?: boolean;
}

export function compareSlots(slots: Slot[], values: (number | null)[], measure: Measure, { today, what = '', grows = false, heights = values, columns = false }: Options): Comparable {
  const isOpen = (slot: Slot): boolean => grows && slot.id.length === 7 && !slot.cut && slot.from <= today && today <= slot.to;
  return {
    count: slots.length,
    heights,
    columns,
    // Lo que no ha llegado no se compara.
    can: (index) => (values[index] ?? null) !== null && slots[index]!.from <= today,
    read: (from, to) => {
      const { sign, size, share } = differenceOf(values[from]!, values[to]!, measure.step);
      const open = [slots[from]!, slots[to]!].find(isOpen);
      return {
        tone: toneOf(sign, measure.good),
        main: sign === 0 ? tr('Igual', 'No change') : `${ARROWS[sign]} ${measure.text(size)}${measure.share && share !== null ? ` · ${percent(share)}` : ''}`,
        beside: '',
        below: `${what ? `${what}, ` : ''}${betweenSlots(slots[from]!, slots[to]!)}${open ? tr(` · ${shortMonth(open.id).split(' ')[0]} sin terminar`, ` · ${shortMonth(open.id).split(' ')[0]} not finished`) : ''}`,
      };
    },
  };
}

// El Resumen es gasto acumulado y solo puede subir: se compara con lo habitual en los mismos días, así que da igual el sentido.
export function comparePace({ current, average }: Pace, month: string, money: Money): Comparable {
  // Los dos días cuentan: lo mismo que dice Gastos con esas fechas.
  const spentIn = (list: number[], first: number, last: number): number => list[last]! - (first === 0 ? 0 : list[first - 1]!);
  return {
    count: current.length,
    heights: current,
    columns: false,
    can: () => true,
    read: (a, b) => {
      const [first, last] = [Math.min(a, b), Math.max(a, b)];
      const spent = spentIn(current, first, last);
      const known = average.length > last;
      const { sign, size } = differenceOf(known ? spentIn(average, first, last) : 0, spent, 1000);
      return {
        tone: known ? toneOf(sign, -1) : '',
        main: money.short(spent),
        beside: tr(`del ${first + 1} al ${last + 1} de ${month}`, `from ${first + 1} to ${last + 1} ${month}`),
        below: !known ? tr('Sin meses anteriores con los que comparar', 'No earlier months to compare with') : sign === 0 ? tr('Lo habitual en esos días', 'Usual for those days') : tr(`${ARROWS[sign]} ${money.short(size)} ${sign > 0 ? 'más' : 'menos'} de lo habitual`, `${ARROWS[sign]} ${money.short(size)} ${sign > 0 ? 'more' : 'less'} than usual`),
      };
    },
  };
}

// La posición elegible más cercana, o -1 si no hay ninguna.
export function nearest({ count, can }: Comparable, position: number): number {
  let best = -1;
  for (let index = 0; index < count; index++) {
    if (can(index) && (best === -1 || Math.abs(index - position) < Math.abs(best - position))) best = index;
  }
  return best;
}

// Hacen falta dos fechas distintas.
export const isComparable = (comparable: Comparable): boolean => nearest(comparable, 0) !== nearest(comparable, comparable.count - 1);
