// Comparar dos fechas arrastrando sobre un gráfico: el gesto y lo que se dibuja encima mientras dura (INT-32 a INT-35).

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';

import { tr } from '../server/language.ts';

import { isComparable, nearest } from './compare.ts';
import type { Comparable } from './compare.ts';
import { hasMouse } from './theme.ts';

// Con el dedo hay que esperar quieto este tiempo, en milisegundos. Lo que se mueva antes, en píxeles, es deslizar la página.
const HOLD = 350;
const SHAKE = 8;
// Con ratón, lo que hay que moverse para que no sea un clic.
const START = 6;

export interface Drag {
  from: number;
  to: number;
  touch: boolean;
}

interface Press extends Drag {
  x: number;
  y: number;
  on: boolean;
}

export function useCompareDrag(box: RefObject<HTMLElement | null>, chart: RefObject<any>, compare: Comparable | null): Drag | null {
  const [drag, setDrag] = useState<Drag | null>(null);
  useEffect(() => {
    const element = box.current;
    if (!element || !compare) return;
    let press: Press | null = null;
    let timer = 0;
    // Lo que solo se escucha mientras se pulsa.
    let during = new AbortController();
    // El clic que llega al soltar abriría el panel.
    let dropClick = false;

    const at = (x: number): number => nearest(compare, chart.current.convertFromPixel({ xAxisIndex: 0 }, x - element.getBoundingClientRect().left));
    const stop = () => {
      clearTimeout(timer);
      during.abort();
      press = null;
      setDrag(null);
    };
    const show = (to: number) => {
      if (!press) return;
      if (press.on && press.to === to) return;
      if (!press.on) {
        press.on = true;
        dropClick = true;
        // El recuadro de datos y su raya vertical.
        chart.current.dispatchAction({ type: 'updateAxisPointer', currTrigger: 'leave' });
        chart.current.dispatchAction({ type: 'hideTip' });
      }
      press.to = to;
      setDrag({ from: press.from, to, touch: press.touch });
    };
    const move = (event: PointerEvent) => {
      if (!press) return;
      const { x, y, on, touch } = press;
      // Se ha soltado fuera de la ventana.
      if (!touch && event.buttons === 0) stop();
      else if (on || (!touch && Math.abs(event.clientX - x) >= START)) show(at(event.clientX));
      else if (touch && Math.hypot(event.clientX - x, event.clientY - y) > SHAKE) stop();
    };
    // Mientras se arrastra, el gráfico no se entera: enseñaría su recuadro.
    const quiet = (event: Event) => {
      if (press?.on) event.stopPropagation();
    };

    const start = (event: PointerEvent) => {
      // Un segundo dedo lo cancela.
      if (press) return stop();
      dropClick = false;
      if (event.button !== 0) return;
      const from = at(event.clientX);
      const touch = event.pointerType !== 'mouse';
      press = { from, to: from, touch, x: event.clientX, y: event.clientY, on: false };
      if (touch) timer = window.setTimeout(() => show(from), HOLD);
      during = new AbortController();
      const options = { capture: true, signal: during.signal };
      window.addEventListener('pointermove', move, options);
      window.addEventListener('mousemove', quiet, options);
      // En Edge, ECharts escucha este otro.
      window.addEventListener('pointermove', quiet, options);
      window.addEventListener('pointerup', stop, options);
      window.addEventListener('pointercancel', stop, options);
      // Sin `capture`: con él llegaría también cuando un botón pierde el foco al pulsar el gráfico.
      window.addEventListener('blur', stop, { signal: during.signal });
      window.addEventListener('keydown', (key) => {
        if (key.key !== 'Escape' || !press?.on) return;
        key.stopPropagation();
        stop();
      }, options);
    };

    const always = new AbortController();
    const options = { capture: true, passive: false, signal: always.signal };
    element.addEventListener('pointerdown', start, options);
    // En Safari tiene que estar puesto desde antes de tocar para poder parar el desplazamiento de la página.
    element.addEventListener('touchmove', (event) => {
      if (!press?.on) return;
      event.preventDefault();
      event.stopPropagation();
    }, options);
    // Sin esto, el móvil imita un ratón al levantar el dedo y saldría el recuadro de datos.
    element.addEventListener('touchend', (event) => dropClick && event.preventDefault(), options);
    element.addEventListener('contextmenu', (event) => press?.touch && event.preventDefault(), options);
    element.addEventListener('click', (event) => {
      if (dropClick) event.stopPropagation();
      dropClick = false;
    }, options);
    return () => {
      always.abort();
      stop();
    };
  }, [compare]);
  return drag;
}

// ---------- Dibujo ----------

export function CompareLayer({ chart, compare, drag: { from, to, touch } }: { chart: any; compare: Comparable; drag: Drag }) {
  const { heights, columns, count } = compare;
  // No está en la documentación de ECharts, pero es la única forma de saber dónde empieza y acaba el dibujo.
  const area: { x: number; y: number; width: number; height: number } = chart.getModel().getComponent('grid').coordinateSystem.getRect();
  const right = area.x + area.width;
  const bottom = area.y + area.height;
  const x = (index: number): number => chart.convertToPixel({ xAxisIndex: 0 }, index);
  const y = (value: number): number => chart.convertToPixel({ yAxisIndex: 0 }, value);
  const [first, last] = [Math.min(from, to), Math.max(from, to)];
  const same = from === to;
  const reading = same ? null : compare.read(from, to);
  const middle = (x(first) + x(last)) / 2;

  const tag = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const element = tag.current;
    if (!element) return;
    const [wide, room] = [element.offsetWidth, element.offsetParent!.clientWidth];
    // Centrada entre las dos fechas, sin tapar los números del eje si cabe.
    element.style.left = `${Math.max(0, Math.min(room - wide, Math.max(area.x, middle - wide / 2)))}px`;
  });

  // Lo que no se compara se apaga.
  const half = columns ? (x(1) - x(0)) / 2 : 0;
  const veils = same
    ? []
    : ([[area.x, x(first) - half], ...(columns ? [[x(first) + half, x(last) - half]] : []), [x(last) + half, right]] as [number, number][]).filter(([start, end]) => end - start > 0.5);
  const zero = Math.max(area.y, Math.min(bottom, y(0)));
  // Un hueco sin datos parte el tramo, como en la propia línea.
  const pieces: number[][] = [[]];
  if (heights && !columns && !same) {
    for (let index = first; index <= last; index++) {
      if ((heights[index] ?? null) === null) pieces.push([]);
      else pieces.at(-1)!.push(index);
    }
  }
  const ends = [from, to].map((index) => ({ index, height: heights?.[index] ?? null }));
  const marked = !same && count > 1 && ends.every(({ height }) => height !== null);

  return (
    <>
      <svg className={`compare ${reading?.tone ?? ''}`}>
        {veils.map(([start, end]) => <rect key={start} className="veil" x={start} y={area.y - 8} width={end - start} height={area.height + 8} />)}
        {pieces.filter((piece) => piece.length > 1).map((piece) => (
          <path key={piece[0]} className="area" d={`M${x(piece[0]!)} ${zero}${piece.map((index) => `L${x(index)} ${y(heights![index]!)}`).join('')}L${x(piece.at(-1)!)} ${zero}Z`} />
        ))}
        {same
          ? <line className="edge alone" x1={x(from)} x2={x(from)} y1={area.y} y2={bottom} />
          : !columns && [first, last].map((index) => <line key={index} className="edge" x1={x(index)} x2={x(index)} y1={area.y} y2={bottom} />)}
        {marked && columns && <line className="step" x1={x(from)} y1={y(ends[0]!.height!)} x2={x(to)} y2={y(ends[1]!.height!)} />}
        {marked && ends.map(({ index, height }) => <circle key={index} cx={x(index)} cy={y(height!)} r={5} />)}
      </svg>
      {reading ? (
        <div ref={tag} className="diff">
          <b className={reading.beside ? '' : reading.tone}>{reading.main}</b>
          {reading.beside && <span className="muted"> {reading.beside}</span>}
          <small className={reading.beside ? reading.tone : ''}>{reading.below}</small>
        </div>
      ) : (
        touch && <div ref={tag} className="diff ask">{tr('Arrastra para comparar', 'Drag to compare')}</div>
      )}
    </>
  );
}

// Dice que se puede arrastrar. Con una sola fecha no hay nada que comparar.
export const CompareHint = ({ compare, byDay = false }: { compare: Comparable; byDay?: boolean }) =>
  isComparable(compare) ? <>{hasMouse() ? tr(`Arrastra de un ${byDay ? 'día' : 'mes'} a otro para comparar.`, `Drag from one ${byDay ? 'day' : 'month'} to another to compare.`) : tr('Mantén el dedo y arrastra para comparar.', 'Press, hold and drag to compare.')}</> : null;
