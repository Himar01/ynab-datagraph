// Dónde va cada barra del recorrido del dinero, en píxeles (FLU-3).

import { sum } from './calc.ts';

export interface Bar {
  amount: number;
  // Lo que ocupa de alto su texto.
  label: number;
  // Las barras de una misma parte van más juntas.
  part: string;
}

const INNER = 12;
const OUTER = 26;
// Entre dos textos.
const AIR = 6;

// Una columna de barras. Si un texto es más alto que su barra, sobresale por igual arriba y abajo.
function stack(bars: Bar[], scale: number): { tops: number[]; height: number } {
  const over = bars.map((bar) => Math.max(0, (bar.label - bar.amount * scale) / 2));
  const tops: number[] = [];
  let end = 0;
  bars.forEach((bar, index) => {
    const before = bars[index - 1];
    const gap = before ? Math.max(before.part === bar.part ? INNER : OUTER, over[index - 1]! + over[index]! + AIR) : over[0]!;
    tops.push(end + gap);
    end += gap + bar.amount * scale;
  });
  return { tops, height: end + (over.at(-1) ?? 0) };
}

export interface Placed {
  // Píxeles por cada milésima.
  scale: number;
  // Borde de arriba de cada barra.
  tops: number[][];
}

// Las barras más grandes con las que cada columna cabe en `height`, sin que se pisen sus textos. Todas van centradas.
export function placeBars(columns: Bar[][], height: number): Placed {
  const fits = (scale: number): boolean => columns.every((bars) => stack(bars, scale).height <= height);
  let [scale, high] = [0, height / Math.max(1, ...columns.map((bars) => sum(bars.map((bar) => bar.amount))))];
  for (let step = 0; step < 30; step++) {
    const middle = (scale + high) / 2;
    if (fits(middle)) scale = middle;
    else high = middle;
  }
  return {
    scale,
    tops: columns.map((bars) => {
      const column = stack(bars, scale);
      return column.tops.map((top) => top + (height - column.height) / 2);
    }),
  };
}
