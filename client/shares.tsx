// Lo que comparten el mosaico y el anillo: sus partes, medir y el recuadro del ratón (GAS-8, INT-36).

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import type { Level } from './detail.ts';
import { stepInto } from './levels.ts';
import type { Place } from './levels.ts';
import type { Measure } from './shapes.ts';
import type { View } from './state.ts';
import { hasMouse } from './theme.ts';

export interface Part {
  id: string;
  name: string;
  // De qué clase es, o de qué grupo: «Clase» y su nombre.
  within: [string, string] | null;
  color: string;
  amount: number;
  // Lo que sale al pulsarla en el panel.
  level: Level;
  // Cuántas cosas tiene dentro, y qué cambia al entrar. `null` si no se entra.
  count: string;
  into: Partial<View> | null;
}

export interface Size {
  width: number;
  height: number;
}

export function useSize(box: RefObject<HTMLElement | null>): Size | null {
  const [size, setSize] = useState<Size | null>(null);
  useLayoutEffect(() => {
    const element = box.current!;
    const look = () =>
      setSize((old) => {
        const [width, height] = [element.clientWidth, element.clientHeight];
        return width === 0 || height === 0 || (old?.width === width && old.height === height) ? old : { width, height };
      });
    look();
    const observer = new ResizeObserver(look);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return size;
}

const pen = document.createElement('canvas').getContext('2d')!;
const known = new Map<string, number>();
let family = '';
// Con un poco de margen: el navegador no reparte las letras igual al medir que al dibujar.
export const measure: Measure = (text, size, weight) => {
  const key = `${weight} ${size} ${text}`;
  let width = known.get(key);
  if (width === undefined) {
    if (known.size > 5000) known.clear();
    family ||= getComputedStyle(document.body).fontFamily;
    pen.font = `${weight} ${size}px ${family}`;
    width = pen.measureText(text).width * 1.02 + 0.5;
    known.set(key, width);
  }
  return width;
};

export interface Step {
  id: string;
  inward: boolean;
}

// Por qué parte se ha entrado o salido desde lo último dibujado. `null` si es el mismo nivel o no hay relación.
export function stepBetween(from: Place, to: Place): Step | null {
  const [into, out] = [stepInto(from, to), stepInto(to, from)];
  return into !== null ? { id: into, inward: true } : out !== null ? { id: out, inward: false } : null;
}

// El nombre entero y sus cifras, junto al ratón. Con el dedo no sale: se abre el panel.
export function Tip({ box, linesOf }: { box: RefObject<HTMLElement | null>; linesOf: (id: string) => { title: string; rows: [string, string][] } | null }) {
  const [id, setId] = useState<string | null>(null);
  const tip = useRef<HTMLDivElement>(null);
  const point = useRef({ x: 0, y: 0 });
  const place = () => {
    if (!tip.current) return;
    const [{ clientWidth, clientHeight }, { offsetWidth, offsetHeight }] = [box.current!, tip.current];
    const { x, y } = point.current;
    const left = x + 16 + offsetWidth > clientWidth ? x - 16 - offsetWidth : x + 16;
    tip.current.style.translate = `${Math.max(0, left)}px ${Math.max(0, Math.min(clientHeight - offsetHeight, y + 16))}px`;
  };
  useLayoutEffect(place, [id]);
  useEffect(() => {
    const element = box.current!;
    const move = (event: PointerEvent) => {
      if (event.pointerType !== 'mouse' || !hasMouse()) return;
      const { left, top } = element.getBoundingClientRect();
      point.current = { x: event.clientX - left, y: event.clientY - top };
      setId((event.target as Element).closest<HTMLElement | SVGElement>('[data-part]')?.dataset.part ?? null);
      place();
    };
    const hide = () => setId(null);
    element.addEventListener('pointermove', move);
    element.addEventListener('pointerleave', hide);
    element.addEventListener('click', hide);
    return () => {
      element.removeEventListener('pointermove', move);
      element.removeEventListener('pointerleave', hide);
      element.removeEventListener('click', hide);
    };
  }, []);
  const lines = id === null ? null : linesOf(id);
  return (
    lines && (
      <div ref={tip} className="tooltip float" aria-hidden="true">
        <p>{lines.title}</p>
        {lines.rows.map(([name, value]) => (
          <div key={name}>
            <i />
            <span>{name}</span>
            <b>{value}</b>
          </div>
        ))}
      </div>
    )
  );
}
