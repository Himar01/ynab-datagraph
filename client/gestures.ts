// Zoom de los gráficos con la rueda, el pellizco y el arrastre (INT-13).

import { moveSpan, resizeSpan, zoomSpan } from './calc.ts';
import type { Span } from './calc.ts';

export interface Zoom {
  // Cuántos meses o días hay en total, y cuáles se ven.
  size: number;
  span: Span;
  min: number;
  // Posición que los botones procuran mantener a la vista.
  focus: number;
  zoomed: boolean;
  // `gesture` indica un movimiento continuo, que produce muchos cambios seguidos.
  onChange: (span: Span, gesture: boolean) => void;
  onReset: () => void;
}

// Una muesca de rueda son unos 100 píxeles; los paneles táctiles envían muchos movimientos pequeños.
const WHEEL_STEP = 60;
const DRAG_START = 6;
const SCROLL_PAUSE = 300;

interface Options {
  zoom: () => Zoom | undefined;
  // Posición horizontal de la pantalla dentro del tramo visible, de 0 a 1.
  anchorAt: (clientX: number) => number;
  // Ancho de la zona dibujada, en píxeles.
  width: () => number;
  onStart: () => void;
}

export function attachGestures(box: HTMLElement, { zoom, anchorAt, width, onStart }: Options): () => void {
  const stop = new AbortController();
  const { signal } = stop;
  const change = (current: Zoom, next: Span): void => {
    if (next.from !== current.span.from || next.to !== current.span.to) current.onChange(next, true);
  };
  const lengthOf = ({ from, to }: Span): number => to - from + 1;

  // Si la página se está desplazando y el ratón pasa por encima, la rueda sigue siendo de la página.
  let lastScroll = 0;
  window.addEventListener('scroll', () => (lastScroll = performance.now()), { signal, passive: true });

  let rolled = 0;
  box.addEventListener('wheel', (event) => {
    const current = zoom();
    // Ctrl + rueda es el zoom del navegador.
    if (!current || event.ctrlKey || event.metaKey || Math.abs(event.deltaX) > Math.abs(event.deltaY)) return;
    if (performance.now() - lastScroll < SCROLL_PAUSE) return;
    const direction = event.deltaY < 0 ? 'in' : 'out';
    const length = lengthOf(current.span);
    // Cuando ya no se puede más, la rueda vuelve a desplazar la página.
    if (direction === 'in' ? length <= current.min : length >= current.size) return;
    event.preventDefault();
    const pixels = event.deltaY * (event.deltaMode === WheelEvent.DOM_DELTA_PIXEL ? 1 : 40);
    rolled = Math.sign(rolled) === Math.sign(pixels) ? rolled + pixels : pixels;
    if (Math.abs(rolled) < WHEEL_STEP) return;
    rolled = 0;
    onStart();
    change(current, zoomSpan(current.span, current.size, direction, anchorAt(event.clientX), current.min));
  }, { signal, passive: false });

  // En Safari el pellizco llega además como un gesto propio, que ampliaría la página entera.
  for (const name of ['gesturestart', 'gesturechange']) {
    box.addEventListener(name, (event) => zoom() && event.preventDefault(), { signal, passive: false });
  }

  let pinch: { distance: number; anchor: number; span: Span } | null = null;
  const distance = (touches: TouchList): number =>
    Math.hypot(touches[0]!.clientX - touches[1]!.clientX, touches[0]!.clientY - touches[1]!.clientY);
  // En la fase de captura: con dos dedos, el gráfico no debe intentar enseñar datos.
  const touch = { signal, passive: false, capture: true };
  box.addEventListener('touchstart', (event) => {
    const current = zoom();
    if (!current || event.touches.length !== 2) return;
    event.preventDefault();
    event.stopPropagation();
    onStart();
    const middle = (event.touches[0]!.clientX + event.touches[1]!.clientX) / 2;
    pinch = { distance: Math.max(1, distance(event.touches)), anchor: anchorAt(middle), span: current.span };
  }, touch);
  box.addEventListener('touchmove', (event) => {
    const current = zoom();
    if (!pinch || !current || event.touches.length !== 2) return;
    event.preventDefault();
    event.stopPropagation();
    const length = (lengthOf(pinch.span) * pinch.distance) / Math.max(1, distance(event.touches));
    change(current, resizeSpan(pinch.span, current.size, length, pinch.anchor, current.min));
  }, touch);
  for (const name of ['touchend', 'touchcancel'] as const) {
    box.addEventListener(name, (event) => {
      if (event.touches.length < 2) pinch = null;
    }, { signal });
  }

  let drag: { x: number; span: Span; moving: boolean } | null = null;
  box.addEventListener('pointerdown', (event) => {
    const current = zoom();
    if (current && event.pointerType === 'mouse' && event.button === 0) drag = { x: event.clientX, span: current.span, moving: false };
  }, { signal });
  window.addEventListener('pointermove', (event) => {
    const current = zoom();
    if (!drag || !current) return;
    if (event.buttons === 0) {
      drag = null;
      return;
    }
    const moved = event.clientX - drag.x;
    if (!drag.moving && Math.abs(moved) < DRAG_START) return;
    if (!drag.moving) onStart();
    drag.moving = true;
    const steps = Math.round((-moved * lengthOf(drag.span)) / Math.max(1, width()));
    change(current, moveSpan(drag.span, current.size, steps));
  }, { signal });
  window.addEventListener('pointerup', () => (drag = null), { signal });

  return () => stop.abort();
}
