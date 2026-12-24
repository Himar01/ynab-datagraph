// El mosaico, el anillo y el paso de un nivel a otro (GAS-8, INT-36, INT-37).

import './spanish.ts';

import assert from 'node:assert/strict';
import { test } from 'node:test';

import { NONE, OTHER, ROOT, breakdown, groupColors, rangeOf, sum } from '../client/calc.ts';
import { enter, leave, outermost, stepInto } from '../client/levels.ts';
import {
  COUNT_SIZE, ICON_SCALE, LINE, aroundArc, arcPath, arcsOf, fitTile, insideArc, placeSets, shareSize, splitIcon, squares, stackTags, wrap,
} from '../client/shapes.ts';
import type { Box, SetContent, TileContent } from '../client/shapes.ts';
import { START, readView } from '../client/state.ts';
import type { View } from '../client/state.ts';
import { MONTH, category, move, withPlan } from './helpers-plan.ts';

// Una letra ocupa algo más de la mitad de su tamaño.
const measure = (text: string, size: number) => [...text].length * size * 0.56;
const near = (value: number, other: number, margin = 0.01) => assert.ok(Math.abs(value - other) <= margin, `${value} y ${other}`);

test('GAS-8: cada cuadro ocupa lo que le toca, y entre todos llenan el mosaico sin pisarse', () => {
  for (const amounts of [[1], [5, 5], [50, 20, 10, 8, 5, 4, 2, 1], [100000, 1, 1], Array.from({ length: 21 }, (_, n) => 400 / (n + 1))]) {
    for (const [width, height] of [[340, 290], [700, 336], [1300, 900]] as const) {
      const boxes = squares(amounts, width, height);
      assert.equal(boxes.length, amounts.length);
      boxes.forEach((box, index) => {
        near((box.width * box.height) / (width * height), amounts[index]! / sum(amounts), 1e-9);
        assert.ok(box.x >= -0.01 && box.y >= -0.01 && box.x + box.width <= width + 0.01 && box.y + box.height <= height + 0.01);
        for (const other of boxes.slice(index + 1)) {
          const apart = box.x + box.width <= other.x + 0.01 || other.x + other.width <= box.x + 0.01 || box.y + box.height <= other.y + 0.01 || other.y + other.height <= box.y + 0.01;
          assert.ok(apart, `${index} pisa a otro`);
        }
      });
    }
  }
});

test('GAS-8: el emoji se separa del nombre', () => {
  assert.deepEqual(splitIcon('🛒 Compra comida'), { icon: '🛒', text: 'Compra comida' });
  assert.deepEqual(splitIcon('🏋️ Actividades'), { icon: '🏋️', text: 'Actividades' });
  assert.deepEqual(splitIcon('👨‍👩‍👧 Familia'), { icon: '👨‍👩‍👧', text: 'Familia' });
  assert.deepEqual(splitIcon('🇪🇸 Viaje'), { icon: '🇪🇸', text: 'Viaje' });
  assert.deepEqual(splitIcon('Casa'), { icon: '', text: 'Casa' });
  assert.deepEqual(splitIcon('100 % casa'), { icon: '', text: '100 % casa' });
  // Un nombre que es solo un emoji se queda como está.
  assert.deepEqual(splitIcon('🛒'), { icon: '', text: '🛒' });
});

test('GAS-8: los nombres no se parten por la mitad de una palabra', () => {
  const lines = (name: string, room: number, most?: number) => wrap(name, () => room, (text) => text.length, most);
  assert.deepEqual(lines('Gastos recurrentes', 11), ['Gastos', 'recurrentes']);
  assert.deepEqual(lines('Software/Hardware', 10), ['Software/', 'Hardware']);
  assert.deepEqual(lines('Reformas - Obras', 10), ['Reformas -', 'Obras']);
  assert.equal(lines('Gastos recurrentes', 10), null);
  assert.equal(lines('uno dos tres', 4, 2), null);
  // Lo que no es una palabra sí: si no, no cabría nunca.
  assert.deepEqual(lines('unnombresinespaciosmuylargo', 10), ['unnombresi', 'nespaciosm', 'uylargo']);
  // La primera línea es más corta si la flecha está a su altura.
  assert.deepEqual(wrap('uno dos tres', (line) => (line === 0 ? 4 : 20), (text) => text.length), ['uno', 'dos tres']);
});

test('GAS-8: el texto de un cuadro cabe siempre dentro y deja libre la flecha', () => {
  const names = ['🛒 Compra comida', '📦 Gastos adicionales atribuidos al mes', 'Casa', 'Comercio_con_un_nombre_sin_espacios_que_no_se_puede_partir'];
  for (const name of names) for (const count of ['', '14 categorías']) for (const width of [10, 30, 60, 90, 130, 240, 600]) for (const height of [8, 20, 30, 45, 70, 120, 330]) {
    const corner = count && width > 84 && height > 58 ? 38 : 0;
    const content: TileContent = { width, height, name, count, amount: '12.345 €', share: '20 %', corner };
    const text = fitTile(content, measure);
    const { pad, nameSize, amountSize } = text;
    const where = `${name} ${count} ${width}×${height}`;
    assert.ok(!text.lines.join('').includes('…'), where);
    if (text.slim) {
      assert.ok(measure(text.lines[0]!, nameSize) + (text.amount ? 8 + measure(text.amount, amountSize) : 0) <= (text.upright ? height : width) - 22, where);
      continue;
    }
    if (text.lines.length === 0) {
      if (text.amount) assert.ok(measure(text.amount, amountSize) <= width - 2 * pad, where);
      continue;
    }
    const start = pad + text.drop + (text.icon ? nameSize * (ICON_SCALE * 1.15 + 0.2) : 0);
    text.lines.forEach((line, index) => {
      const right = pad + measure(line, nameSize);
      assert.ok(right <= width - pad + 0.01, `${where}: «${line}» se sale`);
      if (start + index * nameSize * LINE < corner + 2) assert.ok(right <= width - corner, `${where}: «${line}» pisa la flecha`);
    });
    const end = start + text.lines.length * nameSize * LINE + (text.count ? COUNT_SIZE * LINE : 0);
    assert.ok(end <= height - pad - (text.amount ? amountSize * 1.05 : 0), `${where}: el nombre pisa el importe`);
    if (corner > 0 && text.amount && height - pad - amountSize * 1.05 < corner) assert.ok(pad + measure(text.amount, amountSize) <= width - corner, `${where}: el importe pisa la flecha`);
    const share = text.share ? shareSize(amountSize) * 0.35 + measure(text.share, shareSize(amountSize)) : 0;
    assert.ok(measure(text.amount, amountSize) + share <= width - 2 * pad, where);
  }
  const column = fitTile({ width: 33, height: 160, name: 'B - Casa', count: '2 categorías', amount: '430 €', share: '4 %', corner: 0 }, measure);
  assert.deepEqual([column.upright, column.lines, column.amount], [true, ['B - Casa'], '430 €']);
  // El nombre va antes que el importe, y si la flecha no le deja sitio a su lado, empieza debajo.
  const named = (width: number, height: number, corner: number) => fitTile({ width, height, name: 'Suscripciones', count: '5 categorías', amount: '1.337 €', share: '5 %', corner }, measure);
  assert.deepEqual([named(104, 72, 32).lines, named(104, 72, 32).amount, named(104, 72, 32).drop > 0], [['Suscripciones'], '1.337 €', true]);
  assert.deepEqual([named(104, 46, 0).lines, named(104, 46, 0).amount], [['Suscripciones'], '1.337 €']);
  assert.deepEqual([named(104, 36, 0).lines, named(104, 36, 0).amount], [['Suscripciones'], '']);
  // Con sitio de sobra sale todo; en uno pequeño, solo el emoji.
  const all = fitTile({ width: 300, height: 300, name: names[0]!, count: '', amount: '1 €', share: '2 %', corner: 0 }, measure);
  assert.deepEqual([all.icon, all.lines, all.amount, all.share], ['🛒', ['Compra comida'], '1 €', '2 %']);
  const small = fitTile({ width: 40, height: 40, name: names[0]!, count: '', amount: '1.000 €', share: '2 %', corner: 0 }, measure);
  assert.deepEqual([small.icon, small.lines, small.amount], ['🛒', [], '']);
});

const LOOKS = [{ apart: 8, pad: 6, head: 28, gap: 4 }, { apart: 6, pad: 4, head: 32, gap: 3 }];
const inside = (inner: Box, outer: Box): boolean =>
  inner.x >= outer.x - 0.01 && inner.y >= outer.y - 0.01 && inner.x + inner.width <= outer.x + outer.width + 0.01 && inner.y + inner.height <= outer.y + outer.height + 0.01;
const overlap = (a: Box, b: Box): boolean =>
  a.x + a.width > b.x + 0.01 && b.x + b.width > a.x + 0.01 && a.y + a.height > b.y + 0.01 && b.y + b.height > a.y + 0.01;

test('GAS-10: un euro ocupa lo mismo en todos los conjuntos, y nada se sale ni se pisa', () => {
  const set = (name: string, amounts: number[]): SetContent => ({ name, amounts, amount: amounts.length > 1 ? `${sum(amounts)} € · 10 %` : '' });
  const plans = [
    [set('Pagos Mensuales', [3720, 1500, 984, 504, 420, 216]), set('Caprichos ocasionales', [840, 660, 576, 480, 456, 360, 300]), set('Gastos recurrentes', [480, 420, 360]), set('Personal', [1080, 540]), set('', [430, 350])],
    [set('Clase C', [7000, 4000, 300]), set('', [900])],
    [set('Uno solo', [10])],
    [set('Enorme', [50000]), set('Diminuto', [1, 1]), set('', [3])],
  ];
  for (const sets of plans) {
    for (const look of LOOKS) {
      for (const [width, height] of [[343, 544], [640, 336], [700, 420], [1500, 900]] as const) {
        const placed = placeSets(sets, width, height, look, measure);
        const all = { x: 0, y: 0, width, height };
        const dense = placed.map(({ body }, index) => (body.width * body.height) / sum(sets[index]!.amounts));
        // Uno de la diezmilésima parte solo tiene que verse.
        if (sets !== plans[3]) assert.ok(Math.max(...dense) / Math.min(...dense) < 1.03, `${sets[0]!.name} en ${width}: ${dense}`);
        placed.forEach(({ frame, body, title, tiles }, index) => {
          const { name, amounts } = sets[index]!;
          assert.ok(inside(frame, all) && inside(body, frame), `${name} se sale en ${width}`);
          assert.ok(placed.slice(index + 1).every((other) => !overlap(frame, other.frame)), `${name} pisa a otro en ${width}`);
          assert.equal(tiles.length, amounts.length);
          if (sets !== plans[3]) assert.ok(tiles.every((tile) => inside(tile, body)), `${name} no cabe en su recuadro`);
          assert.ok(tiles.every((tile, at) => tiles.slice(at + 1).every((other) => !overlap(tile, other))));
          if (name === '') assert.equal(title, null);
          if (!title) return;
          assert.equal(title.lines.join(' '), name);
          const widest = Math.max(...title.lines.map((line) => measure(line, title.size))) + (title.amount ? 10 + measure(title.amount, 12.5) : 0);
          assert.ok(widest <= frame.width - 2 * (look.pad + 4), `el título ${name} no cabe`);
          assert.ok(body.y >= frame.y + title.height - 0.01);
        });
      }
    }
  }
});

test('GAS-10: un título largo va en dos líneas, y donde no cabe no se pone', () => {
  const titleIn = (width: number, height: number) =>
    placeSets([{ name: 'Gastos esporádicos', amount: '2.378 € · 13 %', amounts: [5, 4] }], width, height, LOOKS[0]!, measure)[0]!.title;
  assert.deepEqual([titleIn(400, 200)!.lines, titleIn(400, 200)!.amount], [['Gastos esporádicos'], '2.378 € · 13 %']);
  assert.deepEqual([titleIn(190, 200)!.lines, titleIn(190, 200)!.amount], [['Gastos esporádicos'], '']);
  assert.deepEqual(titleIn(140, 200)!.lines, ['Gastos', 'esporádicos']);
  assert.ok(titleIn(140, 200)!.height > titleIn(400, 200)!.height);
  // Antes sin la flecha que sin título.
  assert.deepEqual([titleIn(110, 200)!.lines, titleIn(110, 200)!.arrow], [['Gastos', 'esporádicos'], false]);
  assert.equal(titleIn(80, 200), null);
  assert.equal(titleIn(400, 50), null);
});

test('GAS-8: lo que no llega al 1 % va a «Otros», salvo que sea uno solo', () => {
  const fold = { size: 20, least: 0.01 };
  assert.deepEqual(rangeOf([600, 300, 90, 5, 3, 2], 0, fold), [0, 3]);
  assert.deepEqual(rangeOf([600, 300, 90, 5], 0, fold), [0, 4]);
  // Dentro de «Otros» se mira la parte de lo que queda.
  assert.deepEqual(rangeOf([600, 300, 90, 5, 3, 2], 1, fold), [3, 6]);
  assert.deepEqual(rangeOf([5, -2], 0, fold), [0, 2]);
  assert.deepEqual(rangeOf([-1, -2, -3], 0, fold), [0, 3]);
  assert.deepEqual(rangeOf([], 0, fold), [0, 0]);
  // Sin mínimo, tramos iguales.
  assert.deepEqual([0, 1, 2].map((page) => rangeOf([5, 4, 3, 2, 1], page, { size: 2, least: 0 })), [[0, 2], [2, 4], [4, 5]]);
});

test('GAS-8: «Otros» no cambia el total, y cada categoría lleva el color de su grupo', () => {
  const categories = [category('ingresos', 'interno', true), ...['a', 'b', 'c', 'd'].map((id) => category(id, 'casa')), category('fuera', 'futuro')];
  const transactions = [['a', 600], ['b', 300], ['fuera', 90], ['c', 4], ['d', 3]].map(([id, amount]) => move('2026-12-02', 0 - (amount as number), { category_id: id as string }));
  withPlan({ categories, transactions }, (model) => {
    const found = breakdown(model, model.flows, ROOT, 'category', [MONTH], 0, 20, 0.01);
    assert.deepEqual(found.series.map((item) => [item.id, item.total]), [['a', 600], ['b', 300], ['fuera', 90], [OTHER, 7]]);
    assert.equal(found.until, 3);
    const opened = breakdown(model, model.flows, ROOT, 'category', [MONTH], 1, 20, 0.01);
    assert.deepEqual(opened.series.map((item) => item.id), ['c', 'd']);
    const groups = breakdown(model, model.flows, ROOT, 'group', [MONTH], 0).series;
    const colors = groupColors(model, model.flows, { ...ROOT, group: 'casa' });
    assert.deepEqual(groups.map((item) => [item.id, item.color]), groups.map((item) => [item.id, colors.get(item.id)]));
  });
});

test('INT-36 e INT-37: se entra de clase a grupo y se vuelve por el mismo camino', () => {
  const step = (view: View, change: Partial<View> | null): View => ({ ...view, ...change });
  const classes: View = { ...START, s: 'gastos', v: 'map', by: 'class', off: ['x'], det: 'class:C' };
  const inClass = step(classes, enter(classes, 'class', 'C'));
  assert.deepEqual([inClass.l, inClass.by, inClass.off, inClass.det, inClass.v], ['C', '', [], '', 'map']);
  const inGroup = step(inClass, enter(inClass, 'group', 'g1'));
  assert.deepEqual([inGroup.l, inGroup.g], ['C', 'g1']);
  assert.equal(enter(inGroup, 'category', 'c1'), null);
  assert.equal(enter(inGroup, 'payee', 'p1'), null);
  assert.equal(enter(classes, 'group', NONE), null);

  assert.deepEqual(step(inGroup, leave(inGroup)), inClass);
  assert.deepEqual(step(inClass, leave(inClass)), { ...classes, off: [], det: '' });
  assert.equal(leave(classes), null);
  // Quien entra directamente en un grupo vuelve a los grupos.
  const direct = readView('#s=gastos&g=g1');
  assert.deepEqual([step(direct, leave(direct)).g, step(direct, leave(direct)).by], ['', '']);
  assert.equal(leave(readView('#s=gastos&g=g1&c=c1'))!.g, undefined);
  assert.equal(leave(readView(`#s=gastos&g=${NONE}&c=${NONE}`))!.g, '');

  const byCategory: View = { ...START, s: 'gastos', by: 'category' };
  const others = step(byCategory, enter(byCategory, 'category', OTHER));
  assert.deepEqual([others.o, others.by], [1, 'category']);
  assert.deepEqual(step(others, leave(others)), byCategory);
});

test('GAS-10: desde un conjunto se vuelve a donde se estaba', () => {
  const step = (view: View, change: Partial<View> | null): View => ({ ...view, ...change });
  const start: View = { ...START, s: 'gastos', v: 'map' };
  // De Categorías a un grupo.
  const categories: View = { ...start, by: 'category' };
  assert.deepEqual(step(step(categories, enter(categories, 'group', 'g1')), leave(step(categories, enter(categories, 'group', 'g1')))), categories);
  // De Grupos a una clase, de ella a un grupo, y todo el camino de vuelta.
  const inClass = step(start, enter(start, 'class', 'C'));
  const inGroup = step(inClass, enter(inClass, 'group', 'g1'));
  assert.deepEqual([inGroup.l, inGroup.g], ['C', 'g1']);
  assert.deepEqual(step(inGroup, leave(inGroup)), inClass);
  assert.deepEqual(step(inClass, leave(inClass)), start);
  // El camino de arriba lleva al mismo sitio de una vez.
  assert.equal(outermost(inGroup), '');
  assert.equal(outermost(step(categories, enter(categories, 'group', 'g1'))), 'category');
  assert.equal(outermost(readView('#s=gastos&l=C&g=g1')), 'class');
  assert.equal(outermost(readView('#s=gastos&g=g1')), '');
});

test('INT-36: la animación sabe por qué parte se ha pasado', () => {
  const place = (hash: string) => readView(`#s=gastos&${hash}`);
  const into = (from: string, to: string) => stepInto(place(from), place(to));
  assert.equal(into('', 'l=C'), 'C');
  assert.equal(into('l=C', 'l=C&g=g1'), 'g1');
  assert.equal(into('', 'g=g1'), 'g1');
  assert.equal(into('g=g1', 'g=g1&c=c1'), 'c1');
  assert.equal(into('', 'o=1'), OTHER);
  assert.equal(into('o=1', 'g=g1'), 'g1');
  for (const [from, to] of [['l=C', ''], ['g=g1', 'g=g2'], ['', ''], ['l=C', 'l=A'], ['', 'o=2'], ['', 'g=g1&c=c1'], ['', 'l=C&g=g1']] as const) assert.equal(into(from, to), null, `${from} → ${to}`);
});

test('INT-36: los arcos dan la vuelta, y al entrar salen del sitio de su parte', () => {
  const arcs = arcsOf([50, 30, 20]);
  near(arcs[0]![0], -Math.PI / 2);
  near(arcs[2]![1], Math.PI * 1.5);
  near(arcs[1]![1] - arcs[1]![0], Math.PI * 2 * 0.3);
  const inside = arcsOf([1, 1]).map((arc) => insideArc(arc, arcs[1]!));
  near(inside[0]![0], arcs[1]![0]);
  near(inside[1]![1], arcs[1]![1]);
  // Al volver, la parte de la que se sale lo ocupaba todo y las demás nada.
  const around = arcs.map((arc) => aroundArc(arc, arcs[1]!));
  near(around[1]![1] - around[1]![0], Math.PI * 2);
  near(around[0]![1] - around[0]![0], 0);
  near(around[2]![1] - around[2]![0], 0);
  // Una sola parte es un anillo entero, y una casi nula no da error.
  assert.equal(arcPath(arcsOf([7])[0]!, 100, 64, 4).match(/Z/g)!.length, 2);
  for (const arc of arcsOf([1000000, 1])) assert.ok(!arcPath(arc, 100, 64, 4, 8).includes('NaN'));
});

test('GAS-9: las esquinas redondeadas no se salen del arco ni lo hacen desaparecer', () => {
  for (const amounts of [[1, 1], [60, 30, 9, 1], [900, 95, 4, 1], [5, 3, 0.2, 0.1]]) {
    for (const [outer, inner, gap, corner] of [[150, 96, 5, 11], [80, 51, 5, 6], [80, 51, 5, 0]] as const) {
      for (const arc of arcsOf(amounts)) {
        const ends = [...arcPath(arc, outer, inner, gap, corner).matchAll(/(-?[\d.]+) (-?[\d.]+)(?=[ALZ])/g)].map((found) => [Number(found[1]), Number(found[2])] as const);
        assert.equal(ends.length, 8);
        const turns = ends.map(([x, y]) => {
          const radius = Math.hypot(x, y);
          assert.ok(radius >= inner - 0.02 && radius <= outer + 0.02, `${radius}`);
          // El ángulo, contado desde el principio del arco.
          return (Math.atan2(y, x) - arc[0] + Math.PI * 4 + 0.001) % (Math.PI * 2);
        });
        assert.ok(turns.every((turn) => turn <= arc[1] - arc[0] + 0.002), `${turns}`);
        assert.ok(Math.max(...turns) - Math.min(...turns) > (arc[1] - arc[0]) * 0.3);
      }
    }
  }
});

test('INT-36: los nombres del anillo no se pisan ni se salen', () => {
  const tag = (middle: number, amount: number, height = 40) => ({ middle, amount, height });
  assert.deepEqual(stackTags([tag(50, 5), tag(60, 4), tag(200, 3)], 300), [30, 70, 180]);
  assert.deepEqual(stackTags([tag(5, 5), tag(295, 4)], 300), [0, 260]);
  // Al no caber todos abajo, suben.
  assert.deepEqual(stackTags([tag(250, 5), tag(280, 4), tag(290, 3)], 300), [180, 220, 260]);
  assert.deepEqual(stackTags([tag(10, 5), tag(20, 1), tag(30, 3)], 90), [0, null, 40]);
  assert.deepEqual(stackTags([], 90), []);
});
