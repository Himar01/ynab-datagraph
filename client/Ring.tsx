// El anillo. El color abre el panel; el nombre entra en su parte, y el centro vuelve (INT-36, INT-37).

import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';

import { tr } from '../server/language.ts';

import { shareOf, sum } from './calc.ts';
import { percent } from './format.ts';
import type { Money } from './format.ts';
import type { Place } from './levels.ts';
import { Arrow } from './pieces.tsx';
import { aroundArc, arcPath, arcsOf, insideArc, splitIcon, stackTags, wrap } from './shapes.ts';
import type { Arc } from './shapes.ts';
import { Tip, measure, stepBetween, useSize } from './shares.tsx';
import type { Part, Size } from './shares.tsx';
import type { View } from './state.ts';
import { hasMouse, isCalm } from './theme.ts';
import { go, isOpen, openDetail } from './useView.ts';

const MOVE_MS = 360;
const GAP = 5;
const LINE = 1.2;
const SMALL = 12.5;

interface Shape {
  outer: number;
  inner: number;
  // Lo redondas que son las esquinas de cada arco.
  corner: number;
  // Lo que separa el anillo de los nombres.
  away: number;
  wide: boolean;
}

// En el móvil el anillo encoge para que se lean los nombres, y no hay sitio para las rayas que los unen.
function shapeOf({ width, height }: Size): Shape {
  const wide = width > 440;
  const outer = wide ? Math.min(height / 2 - 26, width * 0.24) : Math.min(height / 2 - 8, width * 0.225);
  return { outer, inner: outer * 0.7, corner: outer * 0.07, away: wide ? 26 : 8, wide };
}

interface Tag {
  part: Part;
  lines: string[];
  size: number;
  // Importe y, si cabe, su parte del total.
  amount: string;
  top: number;
  height: number;
  right: boolean;
  middle: number;
}

// Los nombres, a los dos lados y sin pisarse. Los que no caben están en la lista.
function tagsOf(parts: Part[], arcs: Arc[], money: Money, { width, height }: Size, { outer, away, wide }: Shape): Tag[] {
  const room = width / 2 - outer - away - (wide ? 22 : 13);
  const amounts = parts.map((part) => part.amount);
  return [true, false].flatMap((right) => {
    const own = parts
      .map((part, index) => ({ part, middle: (arcs[index]![0] + arcs[index]![1]) / 2 }))
      .filter(({ middle }) => Math.cos(middle) >= 0 === right)
      .sort((a, b) => Math.sin(a.middle) - Math.sin(b.middle))
      .flatMap(({ part, middle }) => {
        const { text } = splitIcon(part.name);
        const short = money.short(part.amount);
        const long = `${short} · ${percent(shareOf(part.amount, amounts) ?? 0)}`;
        const amount = wide && measure(long, SMALL, 400) + (part.into ? 16 : 0) <= room ? long : short;
        for (const size of wide ? [14, SMALL, 11.5] : [12, 11, 10]) {
          const lines = wrap(text, () => room, (line) => measure(line, size, 600), 5);
          if (lines) return [{ part, middle, right, lines, size, amount, height: Math.max(hasMouse() ? 0 : 44, lines.length * size * LINE + SMALL * 1.35 + 8) }];
        }
        return [];
      });
    const tops = stackTags(own.map((tag) => ({ middle: height / 2 + Math.sin(tag.middle) * (outer + 14), height: tag.height, amount: tag.part.amount })), height);
    return own.flatMap((tag, index) => (tops[index] === null ? [] : [{ ...tag, top: tops[index]! }]));
  });
}

export function Ring({ label, parts, view, marked, money, back }: {
  label: string;
  parts: Part[];
  view: View;
  marked: string | null;
  money: Money;
  // Adónde lleva el centro. `null` si ya se ve todo.
  back: { name: string; change: Partial<View> } | null;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const drawn = useMemo(() => {
    if (!size) return null;
    const shape = shapeOf(size);
    const arcs = arcsOf(parts.map((part) => part.amount));
    return { size, shape, arcs, tags: tagsOf(parts, arcs, money, size, shape) };
  }, [parts, size, money]);
  useTurn(box, parts, drawn, view);
  const amounts = parts.map((part) => part.amount);
  const shareText = (part: Part): string => percent(shareOf(part.amount, amounts) ?? 0);

  return (
    <div className="chart">
      <div ref={box} className={marked !== null && parts.some((part) => part.id === marked) ? 'ring picked' : 'ring'} role="group" aria-label={label}>
        {drawn && (
          <>
            <svg viewBox={`${drawn.size.width / -2} ${drawn.size.height / -2} ${drawn.size.width} ${drawn.size.height}`} aria-hidden="true">
              {drawn.shape.wide && drawn.tags.map((tag) => <path key={tag.part.id} className="wire" d={wire(tag, drawn.shape, drawn.size)} />)}
              {parts.map((part, index) => (
                <path
                  key={part.id}
                  data-part={part.id}
                  className={marked === part.id ? 'arc on' : 'arc'}
                  fill={part.color}
                  d={arcPath(drawn.arcs[index]!, drawn.shape.outer, drawn.shape.inner, GAP, drawn.shape.corner)}
                  onClick={() => openDetail([part.level])}
                />
              ))}
            </svg>
            {drawn.tags.map(({ part, lines, size, amount, top, height, right }) => (
              <button
                key={part.id}
                type="button"
                data-part={part.id}
                className={right ? 'tag' : 'tag left'}
                style={{ top, height, [right ? 'left' : 'right']: drawn.size.width / 2 + drawn.shape.outer + drawn.shape.away - (drawn.shape.wide ? 0 : 2), '--color': part.color } as CSSProperties}
                aria-label={part.into ? tr(`Entrar en ${part.name}, ${money.short(part.amount)}`, `Go into ${part.name}, ${money.short(part.amount)}`) : `${part.name}, ${money.short(part.amount)}`}
                aria-expanded={part.into ? undefined : isOpen(view, [part.level])}
                onClick={() => (part.into ? go(part.into) : openDetail([part.level]))}
              >
                <i />
                <span>
                  {lines.map((line, index) => <b key={index} style={{ fontSize: size }}>{line}</b>)}
                  <small>{amount}{part.into && <Arrow />}</small>
                </span>
              </button>
            ))}
            <Hole total={money.short(sum(amounts))} back={back} width={drawn.shape.inner * 2 - 12} />
          </>
        )}
        <Tip
          box={box}
          linesOf={(id) => {
            const part = parts.find((item) => item.id === id);
            return part ? { title: part.name, rows: [[tr('Gasto', 'Spent'), `${money.full(part.amount)} · ${shareText(part)}`], ...(part.within ? [part.within] : [])] } : null;
          }}
        />
      </div>
    </div>
  );
}

function wire({ middle, top, height, right }: Tag, { outer, away }: Shape, size: Size): string {
  const at = (radius: number): string => `${Math.cos(middle) * radius} ${Math.sin(middle) * radius}`;
  const [end, level] = [(right ? 1 : -1) * (outer + away - 5), top + height / 2 - size.height / 2];
  // Sale recta del aro y llega recta al nombre.
  const bend = (Math.abs(end) - Math.abs(Math.cos(middle)) * outer) * 0.55;
  return `M${at(outer + 7)}C${at(outer + 22)} ${end - (right ? bend : -bend)} ${level} ${end} ${level}`;
}

function Hole({ total, back, width }: { total: string; back: { name: string; change: Partial<View> } | null; width: number }) {
  const largest = Math.min(28, width / 4.2);
  const content = (
    <>
      <b style={{ fontSize: Math.min(largest, (largest * (width - 14)) / measure(total, largest, 700)) }}>{total}</b>
      {back && <small><Arrow back /> {back.name}</small>}
    </>
  );
  const style = { width, height: width };
  return back ? (
    <button type="button" className="hole" style={style} aria-label={tr(`Volver a ${back.name}`, `Back to ${back.name}`)} onClick={() => go(back.change)}>{content}</button>
  ) : (
    <div className="hole" style={style}>{content}</div>
  );
}

// Al entrar, el arco elegido se abre hasta dar la vuelta, ya con lo que tiene dentro. Al volver se cierra.
function useTurn(box: React.RefObject<HTMLDivElement | null>, parts: Part[], drawn: { size: Size; shape: Shape; arcs: Arc[] } | null, view: View): void {
  const before = useRef<{ arcs: Map<string, Arc>; size: Size; place: Place } | null>(null);
  useLayoutEffect(() => {
    if (!drawn) return;
    const old = before.current;
    const { l, g, c, o } = view;
    const arcs = new Map(parts.map((part, index) => [part.id, drawn.arcs[index]!]));
    before.current = { arcs, size: drawn.size, place: { l, g, c, o } };
    if (!old || old.arcs.size === 0) return;
    const step = stepBetween(old.place, view);
    if (old.size !== drawn.size || isCalm()) return;
    const part = step && (step.inward ? old.arcs : arcs).get(step.id);
    const moves = [...box.current!.querySelectorAll<SVGPathElement>('.arc')].map((path) => {
      const to = arcs.get(path.dataset.part!)!;
      const middle = (to[0] + to[1]) / 2;
      const from = part ? (step.inward ? insideArc(to, part) : aroundArc(to, part)) : (old.arcs.get(path.dataset.part!) ?? [middle, middle]);
      return { path, from, to };
    });
    let frame = 0;
    let start = 0;
    const draw = (now: number) => {
      start ||= now;
      const time = Math.min(1, (now - start) / MOVE_MS);
      const eased = 1 - (1 - time) ** 3;
      for (const { path, from, to } of moves) {
        const between = [from[0] + (to[0] - from[0]) * eased, from[1] + (to[1] - from[1]) * eased] as Arc;
        path.setAttribute('d', arcPath(time === 1 ? to : between, drawn.shape.outer, drawn.shape.inner, GAP, drawn.shape.corner));
      }
      if (time < 1) frame = requestAnimationFrame(draw);
    };
    frame = requestAnimationFrame(draw);
    // Los nombres aparecen cuando los arcos ya están casi en su sitio.
    if (step) for (const item of box.current!.querySelectorAll('.tag, .wire')) item.animate([{ opacity: 0 }, { opacity: 0, offset: 0.6 }, { opacity: 1 }], { duration: MOVE_MS + 120 });
    return () => cancelAnimationFrame(frame);
  }, [drawn]);
}
