// Medidas del mosaico y del anillo (GAS-8, INT-36). No depende del navegador: se prueba con Node.

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

// Ancho de un texto, en píxeles.
export type Measure = (text: string, size: number, weight: number) => number;

const add = (list: number[]): number => list.reduce((total, value) => total + value, 0);
const between = (least: number, value: number, most: number): number => Math.max(least, Math.min(most, value));

// ---------- Reparto en cuadros ----------

// Cada importe ocupa un área proporcional, lo más parecida a un cuadrado que se puede. Van de mayor a menor y son positivos.
export function squares(amounts: number[], width: number, height: number): Box[] {
  const total = add(amounts);
  const boxes: Box[] = [];
  let free: Box = { x: 0, y: 0, width, height };
  let areas = amounts.map((amount) => (amount / total) * width * height);
  while (areas.length > 0) {
    const side = Math.min(free.width, free.height);
    // Lo alargado que queda el peor cuadro de una fila.
    const worst = (row: number[]): number => {
      const depth = add(row) / side;
      return Math.max(...row.map((area) => Math.max((depth * depth) / area, area / (depth * depth))));
    };
    let count = 1;
    while (count < areas.length && worst(areas.slice(0, count + 1)) <= worst(areas.slice(0, count))) count++;
    const row = areas.slice(0, count);
    const depth = add(row) / side;
    const wide = free.width >= free.height;
    let at = 0;
    for (const area of row) {
      const long = area / depth;
      boxes.push(wide ? { x: free.x, y: free.y + at, width: depth, height: long } : { x: free.x + at, y: free.y, width: long, height: depth });
      at += long;
    }
    free = wide
      ? { ...free, x: free.x + depth, width: free.width - depth }
      : { ...free, y: free.y + depth, height: free.height - depth };
    areas = areas.slice(count);
  }
  return boxes;
}

// ---------- Texto ----------

const ICON = /^((?:\p{Extended_Pictographic}|\p{Regional_Indicator})[\p{Extended_Pictographic}\p{Regional_Indicator}\p{Emoji_Modifier}\u200d\ufe0f]*)\s*(?=\S)/u;

// «🛒 Compra comida» son un emoji y un nombre.
export function splitIcon(name: string): { icon: string; text: string } {
  const icon = ICON.exec(name)?.[0] ?? '';
  return { icon: icon.trim(), text: name.slice(icon.length) };
}

// Una palabra más larga que esto no es una palabra: se puede partir por cualquier sitio.
const LONGEST = 14;

// Reparte un nombre en líneas sin partir palabras. `room` es el ancho de cada una. `null` si no cabe.
export function wrap(name: string, room: (line: number) => number, width: (text: string) => number, most = 4): string[] | null {
  // También se puede cortar después de una barra o de un guion.
  const pieces = name.split(/(?<=[\s/_-])/u).flatMap((piece) => (piece.length > LONGEST ? [...piece] : [piece]));
  const lines = [''];
  for (const piece of pieces) {
    const last = lines.length - 1;
    if (width((lines[last]! + piece).trimEnd()) <= room(last)) lines[last] += piece;
    else if (lines[last] !== '' && width(piece.trimEnd()) <= room(last + 1)) lines.push(piece);
    else return null;
  }
  return lines.length > most ? null : lines.map((line) => line.trim());
}

export interface TileContent {
  width: number;
  height: number;
  name: string;
  // «14 categorías», si tiene algo dentro.
  count: string;
  amount: string;
  share: string;
  // Lado de la esquina que ocupa la flecha. 0 si no hay.
  corner: number;
}

// Lo que se escribe en un cuadro. `slim` es una franja con todo en una línea; si es alta y estrecha, `upright`, de abajo arriba.
export interface TileText {
  slim: boolean;
  upright: boolean;
  icon: string;
  lines: string[];
  count: string;
  amount: string;
  share: string;
  nameSize: number;
  amountSize: number;
  pad: number;
  // Lo que baja el nombre para no tocar la flecha.
  drop: number;
}

export const LINE = 1.2;
export const ICON_SCALE = 1.45;
export const COUNT_SIZE = 13;
const SMALLEST = 11.5;
const SLIM = 36;
export const shareSize = (amountSize: number): number => Math.max(12, amountSize * 0.55);

// De más a menos: lo primero que cabe entero. Nada se corta con «…».
export function fitTile({ width, height, name, count, amount, share, corner }: TileContent, measure: Measure): TileText {
  const side = Math.sqrt(Math.max(0, width * height));
  const [nameSize, amountSize, pad] = [between(12.5, side / 11, 24), between(13, side / 7.5, 40), between(8, side / 12, 20)];
  const nothing: TileText = { slim: false, upright: false, icon: '', lines: [], count: '', amount: '', share: '', nameSize, amountSize, pad, drop: 0 };
  const { icon, text } = splitIcon(name);
  const inner = width - 2 * pad;
  // Con algo dentro, el emoji va en el propio nombre y deja sitio a la cuenta.
  const inside = count !== '';

  const upright = width < SLIM && height > width && !icon;
  if (height < SLIM || upright) {
    const [long, thick] = upright ? [height, width] : [width, height];
    const own = measure(text, 12.5, 600);
    const slim = { ...nothing, slim: true, upright, nameSize: 12.5, amountSize: 12.5 };
    if (thick >= 17 && own + 8 + measure(amount, 12.5, 700) <= long - 22) return { ...slim, lines: [text], amount };
    if (thick >= 17 && own <= long - 22) return { ...slim, lines: [text] };
    return height >= 24 && width >= 24 ? { ...nothing, icon } : nothing;
  }

  const amountWidth = measure(amount, amountSize, 700);
  const withShare = amountWidth + shareSize(amountSize) * 0.35 + measure(share, shareSize(amountSize), 550);
  // Donde empieza el importe, que va abajo.
  const above = height - pad - amountSize * 1.05 - 2;
  // En un cuadro bajo, también el importe queda a la altura de la flecha.
  const amountRoom = above < corner + 2 ? Math.min(inner, width - pad - corner - 3) : inner;
  const named = (size: number, icon: string, count: string, floor = above, drop = 0): string[] | null => {
    const start = pad + drop + (icon ? size * ICON_SCALE * 1.15 + size * 0.2 : 0);
    // Lo que queda a la altura de la flecha es más estrecho.
    const room = (top: number): number => (top < corner + 2 ? Math.min(inner, width - pad - corner - 3) : inner);
    const top = (line: number): number => start + line * size * LINE;
    const lines = wrap(inside ? name : text, (line) => room(top(line)), (part) => measure(part, size, 600));
    if (!lines) return null;
    const end = top(lines.length);
    if (count && (measure(count, COUNT_SIZE, 400) > room(end) || end + COUNT_SIZE * LINE > floor)) return null;
    return end > floor ? null : lines;
  };
  // Lo que baja el nombre para empezar debajo de la flecha.
  const under = Math.max(0, corner + 2 - pad);
  const sizes = [nameSize, Math.max(SMALLEST, nameSize * 0.85), SMALLEST];
  for (const extra of inside ? [{ icon: '', count }, { icon: '', count: '' }] : [{ icon, count: '' }, { icon: '', count: '' }]) {
    for (const shown of [share, '']) {
      if ((shown ? withShare : amountWidth) > amountRoom) continue;
      for (const size of sizes) {
        const lines = named(size, extra.icon, extra.count);
        if (lines) return { ...nothing, ...extra, lines, amount, share: shown, nameSize: size };
      }
    }
  }
  if (corner > 0 && amountWidth <= amountRoom) {
    const lines = named(SMALLEST, '', '', above, under);
    if (lines) return { ...nothing, lines, amount, nameSize: SMALLEST, drop: under };
  }
  // Un importe sin nombre dice poco: antes, solo el nombre.
  for (const drop of icon ? [] : [0, under]) {
    const lines = named(SMALLEST, '', '', height - pad, drop);
    if (lines) return { ...nothing, lines, nameSize: SMALLEST, drop };
  }
  if (amountWidth <= amountRoom && (!icon || pad + nameSize * ICON_SCALE * 1.15 <= above)) return { ...nothing, icon, amount };
  // Mejor de abajo arriba que un cuadro en blanco.
  if (!icon && height > width && measure(text, 12.5, 600) <= height - 22) {
    return { ...nothing, slim: true, upright: true, lines: [text], nameSize: 12.5, amountSize: 12.5 };
  }
  return Math.min(width, height) >= 24 ? { ...nothing, icon } : nothing;
}

// ---------- Conjuntos del mosaico (GAS-10) ----------

export interface SetContent {
  // Vacío si es lo que va suelto: ni recuadro ni título.
  name: string;
  // Su total y su parte, ya escritos. Vacío si no se enseñan.
  amount: string;
  // De mayor a menor.
  amounts: number[];
}

export interface SetLook {
  // Entre un recuadro y otro, margen de dentro, alto del título y hueco entre cuadros.
  apart: number;
  pad: number;
  head: number;
  gap: number;
}

export interface SetTitle {
  lines: string[];
  // Si cabe la flecha. Sin ella también se entra.
  arrow: boolean;
  amount: string;
  size: number;
  height: number;
}

export interface PlacedSet {
  frame: Box;
  title: SetTitle | null;
  // Donde van los cuadros, dentro del recuadro.
  body: Box;
  tiles: Box[];
}

export const TITLE_SIZE = 13.5;
export const TITLE_SMALL = 12.5;
export const TITLE_WEIGHT = 650;
// La flecha del título, con su hueco.
export const TITLE_ARROW = 18;
const TITLE_LINE = 14;
// Con menos sitio debajo no se pone título.
const UNDER_TITLE = 34;
// Desde este alto caben tres líneas de título sin comerse los cuadros.
const THREE_LINES = 150;

// De más a menos: nombre e importe, solo el nombre, el nombre en varias líneas, sin la flecha, o nada.
function titleOf({ name, amount }: SetContent, room: number, height: number, head: number, measure: Measure): SetTitle | null {
  const own = measure(name, TITLE_SIZE, TITLE_WEIGHT) + TITLE_ARROW;
  const one = { lines: [name], arrow: true, size: TITLE_SIZE, height: head };
  if (amount !== '' && own + 10 + measure(amount, TITLE_SMALL, 400) <= room) return { ...one, amount };
  if (own <= room) return { ...one, amount: '' };
  for (const arrow of [true, false]) {
    const lines = wrap(name, () => room - (arrow ? TITLE_ARROW : 0), (text) => measure(text, TITLE_SMALL, TITLE_WEIGHT), height < THREE_LINES ? 2 : 3);
    if (lines) return { lines, arrow, amount: '', size: TITLE_SMALL, height: head + (lines.length - 1) * TITLE_LINE };
  }
  return null;
}

const TURNS = 40;
// Un conjunto diminuto ocupa al menos esta parte: si no, se quedaría en nada entre un hueco y otro.
const LEAST_SET = 0.005;

// Reparte el mosaico en conjuntos y cada conjunto en sus cuadros. El título y el margen quitan sitio, así que el reparto se
// corrige hasta que un euro ocupa lo mismo en todos.
export function placeSets(sets: SetContent[], width: number, height: number, look: SetLook, measure: Measure): PlacedSet[] {
  const { apart, pad, head, gap } = look;
  const amounts = sets.map((set) => add(set.amounts));
  const totals = amounts.map((amount) => Math.max(amount, LEAST_SET * add(amounts)));
  const place = (weights: number[]) =>
    squares(weights, width + apart, height + apart).map((box, index) => {
      const set = sets[index]!;
      const frame = { x: box.x, y: box.y, width: Math.max(1, box.width - apart), height: Math.max(1, box.height - apart) };
      const margin = set.name === '' ? 0 : Math.min(pad, frame.width / 4, frame.height / 4);
      const title = set.name !== '' && frame.height > head + UNDER_TITLE ? titleOf(set, frame.width - 2 * (pad + 4), frame.height, head, measure) : null;
      const top = title?.height ?? margin;
      const body = { x: frame.x + margin, y: frame.y + top, width: frame.width - 2 * margin, height: frame.height - top - margin };
      return { frame, title, body };
    });
  let weights = totals;
  let [best, least] = [place(weights), Infinity];
  for (let turn = 0; turn < TURNS && least > 1.002; turn++) {
    const placed = place(weights);
    const dense = placed.map(({ body }, index) => (body.width * body.height) / totals[index]!);
    const error = Math.max(...dense) / Math.min(...dense);
    if (error < least) [best, least] = [placed, error];
    const mean = add(dense) / dense.length;
    weights = weights.map((weight, index) => weight * (mean / dense[index]!) ** 0.6);
  }
  return best.map(({ frame, title, body }, index) => ({
    frame, title, body,
    tiles: squares(sets[index]!.amounts, body.width + gap, body.height + gap).map(({ x, y, width, height }) => ({
      x: body.x + x, y: body.y + y, width: Math.max(3, width - gap), height: Math.max(3, height - gap),
    })),
  }));
}

// ---------- Anillo ----------

const TURN = Math.PI * 2;
const TOP = -Math.PI / 2;

export type Arc = [from: number, to: number];

// Un arco para cada importe, desde arriba y en el sentido del reloj.
export function arcsOf(amounts: number[]): Arc[] {
  const total = add(amounts);
  let at = TOP;
  return amounts.map((amount) => [at, (at += (amount / total) * TURN)]);
}

// Dónde empieza cada arco al entrar en `part`, y dónde al volver de él.
export const insideArc = ([from, to]: Arc, part: Arc): Arc => {
  const into = (angle: number): number => part[0] + ((angle - TOP) / TURN) * (part[1] - part[0]);
  return [into(from), into(to)];
};
export const aroundArc = ([from, to]: Arc, part: Arc): Arc => {
  const out = (angle: number): number => between(TOP, TOP + ((angle - part[0]) / (part[1] - part[0])) * TURN, TOP + TURN);
  return [out(from), out(to)];
};

// El dibujo de un arco con el centro en 0,0 y las esquinas redondeadas. `gap` es lo que lo separa de los de al lado, igual por
// dentro que por fuera. En los arcos pequeños, el hueco y las esquinas encogen para que no desaparezcan ni acaben en punta.
export function arcPath([from, to]: Arc, outer: number, inner: number, gap: number, corner = 0): string {
  const point = (radius: number, angle: number): string => `${(radius * Math.cos(angle)).toFixed(2)} ${(radius * Math.sin(angle)).toFixed(2)}`;
  const curve = (radius: number, start: number, end: number, sweep: 0 | 1): string =>
    `A${radius} ${radius} 0 ${Math.abs(end - start) > Math.PI ? 1 : 0} ${sweep} ${point(radius, end)}`;
  // Un arco que da la vuelta entera no tiene principio ni fin: son dos mitades.
  if (to - from > TURN - 0.001) {
    const half = from + Math.PI;
    const ring = (radius: number, sweep: 0 | 1): string => `M${point(radius, from)}${curve(radius, from, half, sweep)}${curve(radius, half, from, sweep)}Z`;
    return ring(outer, 1) + ring(inner, 0);
  }
  const half = Math.min((to - from) / 2, Math.PI / 2);
  const reach = Math.sin(half);
  const apart = Math.min(gap / 2, (half * inner) / 2);
  const round = (most: number): number => between(0, most, Math.min(corner, (outer - inner) / 2));
  // Lo más redondas que caben las dos esquinas de fuera y las dos de dentro.
  const [wide, tight] = [round((reach * outer - apart) / (1 + reach)), round(reach < 1 ? (reach * inner - apart) / (1 - reach) : corner)];
  // Dónde empieza cada curva: a qué ángulo del borde, y a qué distancia del centro.
  const [far, near] = [outer - wide, inner + tight];
  const [out, back] = [Math.asin((apart + wide) / far), Math.asin((apart + tight) / near)];
  // Un punto del lado recto, que va paralelo al borde del arco.
  const side = (radius: number, reachAt: number, end: boolean): string => {
    const along = Math.sqrt(radius * radius - reachAt * reachAt);
    return point(Math.hypot(along, apart), (end ? to : from) + (end ? -1 : 1) * Math.atan2(apart, along));
  };
  const bend = (radius: number, target: string): string => `A${radius.toFixed(2)} ${radius.toFixed(2)} 0 0 1 ${target}`;
  return [
    `M${side(far, apart + wide, false)}`, bend(wide, point(outer, from + out)),
    curve(outer, from + out, to - out, 1), bend(wide, side(far, apart + wide, true)),
    `L${side(near, apart + tight, true)}`, bend(tight, point(inner, to - back)),
    curve(inner, to - back, from + back, 0), bend(tight, side(near, apart + tight, false)), 'Z',
  ].join('');
}

export interface Tag {
  // Donde le gustaría tener el centro, su alto y su importancia.
  middle: number;
  height: number;
  amount: number;
}

// Coloca los nombres de un lado del anillo, de arriba abajo, sin que se pisen. Si no caben todos sobran los menores: `null`.
export function stackTags(tags: Tag[], height: number): (number | null)[] {
  const kept = tags.map((tag, index) => ({ ...tag, index }));
  while (add(kept.map((tag) => tag.height)) > height) {
    const least = kept.reduce((a, b) => (b.amount < a.amount ? b : a));
    kept.splice(kept.indexOf(least), 1);
  }
  const tops = tags.map((): number | null => null);
  let floor = 0;
  for (const tag of kept) {
    const top = Math.max(floor, tag.middle - tag.height / 2);
    tops[tag.index] = top;
    floor = top + tag.height;
  }
  let roof = height;
  for (const tag of [...kept].reverse()) {
    roof = Math.min(tops[tag.index]!, roof - tag.height);
    tops[tag.index] = roof;
  }
  return tops;
}
