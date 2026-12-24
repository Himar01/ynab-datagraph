// El mosaico: un cuadro por parte, con su nombre y su importe (GAS-8). Pulsarlo abre el panel y su flecha entra en él (INT-36).
// Los de una misma clase o de un mismo grupo van juntos en un recuadro, y su título entra en ese conjunto (GAS-10).

import { Fragment, useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';

import { tr } from '../server/language.ts';

import { shareOf, sum } from './calc.ts';
import { percent } from './format.ts';
import type { Money } from './format.ts';
import type { Place } from './levels.ts';
import { ICON_SCALE, TITLE_WEIGHT, fitTile, placeSets } from './shapes.ts';
import type { Box, SetTitle, TileText } from './shapes.ts';
import { isOthers } from './sets.ts';
import { Tip, measure, stepBetween, useSize } from './shares.tsx';
import type { Part, Size } from './shares.tsx';
import type { View } from './state.ts';
import { hasMouse, isCalm, shadeOf, useNarrow } from './theme.ts';
import { go, isOpen, openDetail } from './useView.ts';
import { Arrow } from './pieces.tsx';

const MOVE: KeyframeAnimationOptions = { duration: 360, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };
// Lo que mide el círculo de la flecha y lo que lo separa de la esquina. Con el dedo es menor para dejar sitio al nombre,
// aunque se puede pulsar en los 44 px de la esquina.
const FINE = { dot: 30, edge: 8, head: 28 };
const COARSE = { dot: 26, edge: 6, head: 32 };
// Con menos sitio no se acierta con la flecha: se entra desde la lista.
const ROOM = { width: 72, height: 58 };
// Dentro de un grupo todo es de su color: cuanto menos pesa, más oscuro.
const DARKEST = 16;

export interface TileSet {
  id: string;
  // Vacío si sus cuadros van sueltos.
  name: string;
  // Color del recuadro. `null` es gris.
  tint: string | null;
  // Qué cambia al entrar con el título.
  into: Partial<View> | null;
  // Está todo lo suyo. Si no, su total quedaría corto y no se enseña.
  whole: boolean;
  // Todos sus cuadros son del mismo color.
  shaded: boolean;
  // De mayor a menor.
  parts: Part[];
}

interface Tile extends Part {
  box: Box;
  text: TileText;
  share: string;
  arrow: boolean;
  shade: number;
}

interface Frame extends TileSet {
  box: Box;
  title: SetTitle | null;
  // Su total y su parte, ya escritos.
  text: string;
  tiles: Tile[];
}

export function Mosaic({ label, sets, view, marked, money }: {
  label: string;
  // De mayor a menor.
  sets: TileSet[];
  view: View;
  // Lo abierto en el panel.
  marked: string | null;
  money: Money;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const narrow = useNarrow();
  const { dot, edge, head } = hasMouse() ? FINE : COARSE;
  const framed = sets.some((set) => set.name !== '');

  const { frames, places } = useMemo((): { frames: Frame[]; places: Places } => {
    const places: Places = new Map();
    if (!size) return { frames: [], places };
    const look = framed ? (narrow ? { apart: 6, pad: 4, head, gap: 3 } : { apart: 8, pad: 6, head, gap: 4 }) : { apart: 0, pad: 0, head: 0, gap: narrow ? 5 : 7 };
    const amounts = sets.flatMap((set) => set.parts.map((part) => part.amount));
    const textOf = (amount: number): string => `${money.short(amount)} · ${percent(shareOf(amount, amounts) ?? 0)}`;
    const texts = sets.map((set) => (set.whole ? textOf(sum(set.parts.map((part) => part.amount))) : ''));
    // Con un solo cuadro, su importe ya es el del conjunto.
    const contents = sets.map(({ name, parts }, index) => ({ name, amount: parts.length > 1 ? texts[index]! : '', amounts: parts.map((part) => part.amount) }));
    const placed = placeSets(contents, size.width, size.height, look, measure);
    const write = (part: Part, own: Box, shade: number): Tile => {
      const share = percent(shareOf(part.amount, amounts) ?? 0);
      const fit = (corner: number) => fitTile({ ...own, name: part.name, count: part.count, amount: money.short(part.amount), share, corner }, measure);
      const room = part.into !== null && own.width >= ROOM.width && own.height >= ROOM.height;
      const [beside, whole] = [fit(room ? dot + edge : 0), fit(0)];
      // Antes el nombre que la flecha.
      const arrow = room && (beside.lines.length > 0 || whole.lines.length === 0);
      places.set(part.id, own);
      return { ...part, box: own, text: arrow ? beside : whole, share, arrow, shade };
    };
    const frames = sets.map((set, index): Frame => {
      const { frame, title, body, tiles } = placed[index]!;
      if (set.name !== '') places.set(frameOf(set.id), frame).set(bodyOf(set.id), body);
      if (title) places.set(titleOf(set.id), { ...frame, height: title.height });
      const last = set.parts.length - 1;
      return { ...set, box: frame, title, text: texts[index]!, tiles: set.parts.map((part, at) => write(part, tiles[at]!, set.shaded && last > 0 ? (at / last) * DARKEST : 0)) };
    });
    return { frames, places };
  }, [sets, size, narrow, money, dot, edge, head, framed]);
  const tiles = frames.flatMap((frame) => frame.tiles);
  useZoom(box, places, size, view);

  return (
    <div className={framed ? 'chart tiles framed' : 'chart tiles'}>
      <div
        ref={box}
        className={tiles.some((tile) => tile.id === marked) ? 'mosaic picked' : 'mosaic'}
        role="group"
        aria-label={label}
        style={{ '--dot': `${dot}px`, '--edge': `${edge}px` } as CSSProperties}
      >
        {frames.map((frame) => (
          <Fragment key={frame.id}>
            {frame.name !== '' && <div data-part={frameOf(frame.id)} className="frame" style={{ ...placeOf(frame.box), '--tint': frame.tint ?? undefined } as CSSProperties} />}
            {frame.title && <Title set={frame} title={frame.title} />}
            {frame.tiles.map(({ id, name, within, color, amount, level, into, box, text, share, arrow, shade }) => (
              <div key={id} data-part={id} className={marked === id ? 'tile on' : 'tile'} style={tileStyle(box, color, shade, framed)}>
                <button
                  type="button"
                  className="open"
                  aria-expanded={isOpen(view, [level])}
                  aria-label={`${isOthers(id) && within ? tr(`${name} de ${within[1]}`, `${name} in ${within[1]}`) : name}, ${money.short(amount)}, ${share}`}
                  onClick={() => openDetail([level])}
                />
                <Words text={text} />
                {arrow && (
                  <button type="button" className="enter" aria-label={tr(`Entrar en ${name}`, `Go into ${name}`)} onClick={() => go(into!)}>
                    <i><Arrow /></i>
                  </button>
                )}
              </div>
            ))}
          </Fragment>
        ))}
        <Tip
          box={box}
          linesOf={(id) => {
            const tile = tiles.find((item) => item.id === id);
            if (tile) return { title: tile.name, rows: [[tr('Gasto', 'Spent'), `${money.full(tile.amount)} · ${tile.share}`], ...(tile.within ? [tile.within] : [])] };
            const frame = frames.find((item) => id === frameOf(item.id) || id === titleOf(item.id));
            return frame ? { title: frame.name, rows: frame.text ? [[tr('Gasto', 'Spent'), frame.text]] : [] } : null;
          }}
        />
      </div>
    </div>
  );
}

// Dónde está cada cosa: los cuadros por su nombre, y de cada conjunto el recuadro, el título y el sitio de sus cuadros.
type Places = Map<string, Box>;
const frameOf = (id: string): string => `frame ${id}`;
const titleOf = (id: string): string => `title ${id}`;
const bodyOf = (id: string): string => `body ${id}`;

const Title = ({ set, title: { lines, arrow, amount, size, height } }: { set: Frame; title: SetTitle }) => {
  const content = (
    <>
      <b style={{ fontWeight: TITLE_WEIGHT }}>{lines.map((line, index) => <span key={index}>{line}{' '}</span>)}</b>
      {set.into && arrow && <Arrow />}
      {amount && <small>{amount}</small>}
    </>
  );
  const style = { ...placeOf({ ...set.box, height }), fontSize: size };
  return set.into ? (
    <button type="button" data-part={titleOf(set.id)} className="set-title" style={style} aria-label={tr(`Entrar en ${set.name}`, `Go into ${set.name}`)} onClick={() => go(set.into!)}>{content}</button>
  ) : (
    <div data-part={titleOf(set.id)} className="set-title" style={style}>{content}</div>
  );
};

const placeOf = ({ x, y, width, height }: Box) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });

const tileStyle = (box: Box, color: string, shade: number, framed: boolean) =>
  ({
    ...placeOf(box), '--color': color, '--toward': shadeOf(color), '--shade': `${shade}%`,
    borderRadius: Math.max(framed ? 5 : 6, Math.min(framed ? 12 : 18, Math.sqrt(box.width * box.height) / 11)),
  }) as CSSProperties;

// El botón ya dice lo mismo a quien no ve la pantalla.
function Words({ text: { slim, upright, icon, lines, count, amount, share, nameSize, amountSize, pad, drop } }: { text: TileText }) {
  const alone = lines.length === 0 && amount === '';
  return (
    <div className={slim ? `words slim${upright ? ' upright' : ''}` : alone ? 'words alone' : 'words'} style={slim || alone ? undefined : { padding: pad, paddingTop: pad + drop }} aria-hidden="true">
      {icon && <span className="icon" style={{ fontSize: alone ? undefined : nameSize * ICON_SCALE, marginBottom: alone ? 0 : nameSize * 0.2 }}>{icon}</span>}
      {lines.map((line, index) => <span key={index} className="name" style={{ fontSize: nameSize }}>{line}</span>)}
      {count && <span className="count">{count}</span>}
      {amount && (
        <span className="sum" style={{ fontSize: amountSize }}>
          {amount}
          {share && <small>{share}</small>}
        </span>
      )}
    </div>
  );
}

// Al entrar, el cuadro o el conjunto pulsado crece hasta llenar el mosaico, ya con lo que tiene dentro. Al volver encoge hasta
// su sitio. En el mismo nivel, cada cosa va de su sitio al nuevo.
function useZoom(box: React.RefObject<HTMLDivElement | null>, places: Places, size: Size | null, view: View): void {
  const before = useRef<{ places: Places; size: Size | null; place: Place } | null>(null);
  useLayoutEffect(() => {
    const old = before.current;
    const { l, g, c, o } = view;
    if (!size) return;
    before.current = { places, size, place: { l, g, c, o } };
    if (!old || old.places.size === 0) return;
    const step = stepBetween(old.place, view);
    if (old.size !== size || isCalm()) return;
    const outer = step?.inward ? old.places : places;
    const hole = step && (outer.get(step.id) ?? outer.get(bodyOf(step.id)));
    for (const element of box.current!.querySelectorAll<HTMLElement>('[data-part]')) {
      const id = element.dataset.part!;
      const to = places.get(id)!;
      const from = hole ? zoomed(to, hole, size, step.inward) : step ? undefined : old.places.get(id);
      if (!from) element.animate([{ opacity: 0 }, { opacity: 1 }], MOVE);
      else if (hole || from.x !== to.x || from.y !== to.y || from.width !== to.width || from.height !== to.height) {
        element.animate([{ ...placeOf(from), ...(step?.inward && { opacity: 0.3 }) }, { ...placeOf(to), opacity: 1 }], MOVE);
      }
    }
  }, [places]);
}

function zoomed({ x, y, width, height }: Box, hole: Box, size: Size, inward: boolean): Box {
  const [wide, high] = [hole.width / size.width, hole.height / size.height];
  return inward
    ? { x: hole.x + x * wide, y: hole.y + y * high, width: width * wide, height: height * high }
    : { x: (x - hole.x) / wide, y: (y - hole.y) / high, width: width / wide, height: height / high };
}
