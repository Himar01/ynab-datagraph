// El mosaico: un cuadro por parte, con su nombre y su importe (GAS-8). Pulsarlo abre el panel y su flecha entra en él (INT-36).

import { useLayoutEffect, useMemo, useRef } from 'react';
import type { CSSProperties } from 'react';

import { shareOf } from './calc.ts';
import { percent } from './format.ts';
import type { Money } from './format.ts';
import type { Place } from './levels.ts';
import { ICON_SCALE, fitTile, squares } from './shapes.ts';
import type { Box, TileText } from './shapes.ts';
import { Tip, measure, stepBetween, useSize } from './shares.tsx';
import type { Part, Size } from './shares.tsx';
import type { View } from './state.ts';
import { hasMouse, isCalm, needsShadow, useNarrow } from './theme.ts';
import { go, isOpen, openDetail } from './useView.ts';
import { Arrow } from './pieces.tsx';

const MOVE: KeyframeAnimationOptions = { duration: 360, easing: 'cubic-bezier(0.2, 0.7, 0.2, 1)' };
// Lo que mide el círculo de la flecha y lo que lo separa de la esquina. Con el dedo es menor para dejar sitio al nombre,
// aunque se puede pulsar en los 44 px de la esquina.
const FINE = { dot: 30, edge: 8 };
const COARSE = { dot: 26, edge: 6 };
// Con menos sitio no se acierta con la flecha: se entra desde la lista.
const ROOM = { width: 72, height: 58 };
// Dentro de un grupo todo es de su color: cuanto menos pesa, más oscuro. El amarillo, más anaranjado: oscuro parece dorado.
const DARKEST = 16;

interface Tile extends Part {
  box: Box;
  text: TileText;
  share: string;
  arrow: boolean;
  shade: number;
}

export function Mosaic({ label, parts, view, marked, money, shaded }: {
  label: string;
  // De mayor a menor.
  parts: Part[];
  view: View;
  // Lo abierto en el panel.
  marked: string | null;
  money: Money;
  // Todas las partes son del mismo color.
  shaded: boolean;
}) {
  const box = useRef<HTMLDivElement>(null);
  const size = useSize(box);
  const narrow = useNarrow();
  const { dot, edge } = hasMouse() ? FINE : COARSE;

  const tiles = useMemo((): Tile[] => {
    if (!size) return [];
    const gap = narrow ? 5 : 7;
    const amounts = parts.map((part) => part.amount);
    const boxes = squares(amounts, size.width + gap, size.height + gap);
    return parts.map((part, index) => {
      const { x, y, width, height } = boxes[index]!;
      const own = { x, y, width: Math.max(3, width - gap), height: Math.max(3, height - gap) };
      const share = percent(shareOf(part.amount, amounts) ?? 0);
      const write = (corner: number) => fitTile({ ...own, name: part.name, count: part.count, amount: money.short(part.amount), share, corner }, measure);
      const room = part.into !== null && own.width >= ROOM.width && own.height >= ROOM.height;
      const [beside, whole] = [write(room ? dot + edge : 0), write(0)];
      // Antes el nombre que la flecha.
      const arrow = room && (beside.lines.length > 0 || whole.lines.length === 0);
      const text = arrow ? beside : whole;
      return { ...part, box: own, text, share, arrow, shade: shaded && parts.length > 1 ? (index / (parts.length - 1)) * DARKEST : 0 };
    });
  }, [parts, size, narrow, money, shaded, dot, edge]);
  useZoom(box, tiles, size, view);

  return (
    <div className="chart tiles">
      <div
        ref={box}
        className={marked !== null && parts.some((part) => part.id === marked) ? 'mosaic picked' : 'mosaic'}
        role="group"
        aria-label={label}
        style={{ '--dot': `${dot}px`, '--edge': `${edge}px` } as CSSProperties}
      >
        {tiles.map(({ id, name, color, amount, level, into, box, text, share, arrow, shade }) => (
          <div key={id} data-part={id} className={`tile${marked === id ? ' on' : ''}${needsShadow(color) ? ' bright' : ''}`} style={tileStyle(box, color, shade)}>
            <button type="button" className="open" aria-expanded={isOpen(view, [level])} aria-label={`${name}, ${money.short(amount)}, ${share}`} onClick={() => openDetail([level])} />
            <Words text={text} />
            {arrow && (
              <button type="button" className="enter" aria-label={`Entrar en ${name}`} onClick={() => go(into!)}>
                <i><Arrow /></i>
              </button>
            )}
          </div>
        ))}
        <Tip
          box={box}
          linesOf={(id) => {
            const tile = tiles.find((item) => item.id === id);
            return tile ? { title: tile.name, rows: [['Gasto', `${money.full(tile.amount)} · ${tile.share}`], ...(tile.klass ? [['Clase', tile.klass] as [string, string]] : [])] } : null;
          }}
        />
      </div>
    </div>
  );
}

const placeOf = ({ x, y, width, height }: Box) => ({ left: `${x}px`, top: `${y}px`, width: `${width}px`, height: `${height}px` });

const tileStyle = (box: Box, color: string, shade: number) =>
  ({ ...placeOf(box), '--color': color, '--shade': `${shade}%`, borderRadius: Math.max(6, Math.min(18, Math.sqrt(box.width * box.height) / 11)) }) as CSSProperties;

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

// Al entrar, el cuadro pulsado crece hasta llenar el mosaico, ya con lo que tiene dentro. Al volver encoge hasta su sitio.
// En el mismo nivel, cada cuadro va de su sitio al nuevo.
function useZoom(box: React.RefObject<HTMLDivElement | null>, tiles: Tile[], size: Size | null, view: View): void {
  const before = useRef<{ tiles: Tile[]; size: Size | null; place: Place } | null>(null);
  useLayoutEffect(() => {
    const old = before.current;
    const { l, g, c, o } = view;
    if (!size) return;
    before.current = { tiles, size, place: { l, g, c, o } };
    if (!old || old.tiles.length === 0) return;
    const step = stepBetween(old.place, view);
    if (old.size !== size || isCalm()) return;
    const hole = step && (step.inward ? old.tiles : tiles).find((tile) => tile.id === step.id)?.box;
    for (const element of box.current!.querySelectorAll<HTMLElement>('.tile')) {
      const to = tiles.find((tile) => tile.id === element.dataset.part)!.box;
      const from = hole ? zoomed(to, hole, size, step.inward) : step ? undefined : old.tiles.find((tile) => tile.id === element.dataset.part)?.box;
      if (!from) element.animate([{ opacity: 0 }, { opacity: 1 }], MOVE);
      else if (hole || from.x !== to.x || from.y !== to.y || from.width !== to.width || from.height !== to.height) {
        element.animate([{ ...placeOf(from), ...(step?.inward && { opacity: 0.3 }) }, { ...placeOf(to), opacity: 1 }], MOVE);
      }
    }
  }, [tiles]);
}

function zoomed({ x, y, width, height }: Box, hole: Box, size: Size, inward: boolean): Box {
  const [wide, high] = [hole.width / size.width, hole.height / size.height];
  return inward
    ? { x: hole.x + x * wide, y: hole.y + y * high, width: width * wide, height: height * high }
    : { x: (x - hole.x) / wide, y: (y - hole.y) / high, width: width / wide, height: height / high };
}
