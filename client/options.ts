// Aspecto de cada gráfico en ECharts.

import type { AccountSeries, MonthFlow, Pace, Series, Stream } from './calc.ts';
import { shareOf, sum } from './calc.ts';
import { percent, slotLong, slotShort } from './format.ts';
import type { Money } from './format.ts';
import type { Slot } from './period.ts';
import { colorOf } from './theme.ts';
import type { Theme } from './theme.ts';

// Lo que está abierto en el panel lateral: el gráfico lo resalta (INT-18). Sin `id` es la columna entera; sin `slots`, todas las fechas.
export interface Mark {
  id: string;
  slots: number[] | null;
}

const FADED = 0.3;
const opacity = (mark: Mark | null, id: string, index: number): number =>
  mark === null || ((mark.id === '' || mark.id === id) && (mark.slots === null || mark.slots.includes(index))) ? 1 : FADED;

// Con el identificador de su fecha, cada barra va de su sitio al nuevo cuando cambian las fechas (INT-24).
const barData = (slots: Slot[], values: number[], id: string, mark: Mark | null) =>
  values.map((value, index) => ({ id: slots[index]!.id, value, itemStyle: { opacity: opacity(mark, id, index) } }));

// En los gráficos de líneas, una raya vertical en la fecha abierta.
const markLine = (theme: Theme, mark: Mark | null, others: object[] = []) => ({
  markLine: {
    silent: true,
    symbol: 'none',
    animation: false,
    label: { show: false },
    data: [...others, ...(mark?.slots?.length === 1 ? [{ xAxis: mark.slots[0], lineStyle: { color: theme.text, type: 'solid', width: 1.5 } }] : [])],
  },
});

const lineStyle = (points: number) => ({ type: 'line', symbol: 'circle', symbolSize: 8, showSymbol: points === 1 });

const percentAxis = (axis: object & { axisLabel: object }, max?: number) => ({
  ...axis,
  max,
  axisLabel: { ...axis.axisLabel, formatter: (value: number) => percent(value) },
});

interface TooltipRow {
  color?: string;
  name: string;
  value: string;
  // Título de las filas que siguen, como el nombre de una clase.
  heading?: boolean;
}

const classRow = (klass: string | undefined): TooltipRow[] => (klass ? [{ name: 'Clase', value: klass }] : []);

// Se construye con nodos de texto: los nombres vienen de YNAB y no deben interpretarse como HTML.
function tooltipBox(title: string, rows: TooltipRow[]): HTMLElement {
  const box = document.createElement('div');
  box.className = 'tooltip';
  const heading = document.createElement('p');
  heading.textContent = title;
  box.append(heading);
  for (const row of rows) {
    const line = document.createElement('div');
    if (row.heading) line.className = 'heading';
    const key = document.createElement('i');
    if (row.color) key.style.background = row.color;
    const name = document.createElement('span');
    name.textContent = row.name;
    const value = document.createElement('b');
    value.textContent = row.value;
    line.append(key, name, value);
    box.append(line);
  }
  return box;
}

const tooltipStyle = (theme: Theme) => ({
  confine: true,
  // ECharts no parte las líneas: un nombre largo ensancharía la página en el móvil.
  extraCssText: 'white-space: normal; max-width: min(24rem, calc(100vw - 3rem));',
  backgroundColor: theme.surface,
  borderColor: theme.axis,
  textStyle: { color: theme.text, fontSize: 13 },
});

function base(theme: Theme, labels: string[], money: Money, title: (index: number) => string, rows: (index: number) => TooltipRow[]) {
  return {
    textStyle: { fontFamily: 'system-ui, sans-serif', color: theme.muted },
    grid: { left: 4, right: 24, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      ...tooltipStyle(theme),
      formatter: (points: { dataIndex: number }[]) => {
        const index = points[0]!.dataIndex;
        return tooltipBox(title(index), rows(index));
      },
    },
    xAxis: {
      type: 'category',
      data: labels,
      axisTick: { show: false },
      axisLine: { lineStyle: { color: theme.axis } },
      axisLabel: { color: theme.muted, hideOverlap: true },
    },
    yAxis: {
      type: 'value',
      splitNumber: 4,
      axisLabel: { color: theme.muted, formatter: (value: number) => money.short(value) },
      splitLine: { lineStyle: { color: theme.grid } },
    },
  };
}

export interface SpendingStyle {
  lines: boolean;
  // Cada barra suma 100 %, contando solo lo positivo.
  share: boolean;
}

export function spendingOption(slots: Slot[], series: (Series & { klass?: string })[], { lines, share }: SpendingStyle, mark: Mark | null, theme: Theme, money: Money) {
  const total = slots.map((_, index) => sum(series.map((item) => item.values[index]!)));
  const common = base(theme, slots.map(slotShort), money, (index) => slotLong(slots[index]!), (index) => {
    const shown = series.filter((item) => item.values[index] !== 0);
    // Los grupos, bajo el nombre de su clase y en el mismo orden que la lista.
    const rows = [...new Set(shown.map((item) => item.klass))].flatMap((klass): TooltipRow[] => {
      const own = shown.filter((item) => item.klass === klass).sort((a, b) => b.values[index]! - a.values[index]!);
      const lines = own.map((item): TooltipRow => {
        const value = item.values[index]!;
        const share = shareOf(value, series.map((other) => other.values[index]!));
        const text = share === null ? '' : ` · ${percent(share)}`;
        return { color: colorOf(theme, item.color), name: item.name, value: money.full(value) + text };
      });
      return klass ? [{ name: klass, value: '', heading: true }, ...lines] : lines;
    });
    rows.push({ name: 'Total', value: money.full(total[index]!) });
    // Un mes cortado no se compara con uno entero.
    if (index > 0 && !slots[index]!.cut && !slots[index - 1]!.cut) {
      const change = total[index]! - total[index - 1]!;
      rows.push({ name: slots[index]!.id.length === 10 ? 'Frente al día anterior' : 'Frente al mes anterior', value: `${change > 0 ? '+' : ''}${money.full(change)}` });
    }
    return rows;
  });
  const valuesOf = (item: Series): number[] =>
    share ? item.values.map((value, index) => shareOf(value, series.map((other) => other.values[index]!)) ?? 0) : item.values;
  const shadow = { axisPointer: { type: 'shadow', shadowStyle: { color: theme.muted, opacity: 0.12 } } };
  return {
    ...common,
    ...(share && { yAxis: percentAxis(common.yAxis, lines ? undefined : 1) }),
    tooltip: { ...common.tooltip, ...(!lines && shadow) },
    series: series.map((item, position) => {
      const color = colorOf(theme, item.color);
      const shared = { id: item.id, name: item.name, cursor: 'pointer', color };
      return lines
        ? {
            ...shared, ...lineStyle(slots.length), data: valuesOf(item), triggerLineEvent: true,
            lineStyle: { width: 2.5, opacity: mark === null || mark.id === '' || mark.id === item.id ? 1 : FADED },
            ...(position === 0 && markLine(theme, mark)),
          }
        : { ...shared, type: 'bar', stack: 'gasto', barMaxWidth: 90, data: barData(slots, valuesOf(item), item.id, mark), itemStyle: { color, borderColor: theme.surface, borderWidth: 1 } };
    }),
  };
}

export function paceOption(pace: Pace, thisMonth: string, mark: Mark | null, theme: Theme, money: Money) {
  const { current, average } = pace;
  const main = theme.series[0]!;
  const common = base(
    theme,
    Array.from({ length: Math.max(current.length, average.length) }, (_, index) => String(index + 1)),
    money,
    (index) => `Hasta el día ${index + 1}`,
    (index) => [
      ...(index < current.length ? [{ color: main, name: thisMonth, value: money.full(current[index]!) }] : []),
      ...(average.length > 0 ? [{ color: theme.muted, name: 'Lo habitual', value: money.full(average[index]!) }] : []),
      ...(average.length > 0 && index < current.length
        ? [{ name: 'Diferencia', value: money.full(current[index]! - average[index]!) }]
        : []),
    ],
  );
  const line = { type: 'line', showSymbol: false, symbol: 'circle', symbolSize: 8 };
  return {
    ...common,
    xAxis: {
      ...common.xAxis,
      boundaryGap: false,
      axisLabel: { ...common.xAxis.axisLabel, interval: (index: number) => index === 0 || (index + 1) % 5 === 0 },
    },
    series: [
      { ...line, id: 'average', name: 'Lo habitual', data: average, color: theme.muted, lineStyle: { width: 2, type: [6, 4] }, ...markLine(theme, mark) },
      { ...line, id: 'current', name: thisMonth, data: current, color: main, lineStyle: { width: 3 }, areaStyle: { opacity: 0.12 }, z: 3 },
    ],
  };
}

// Con `split`, lo que se tiene y lo que se debe van por separado (PAT-1).
export function netWorthOption(slots: Slot[], accounts: AccountSeries[], total: number[], split: boolean, mark: Mark | null, theme: Theme, money: Money) {
  const main = theme.series[0]!;
  const part = (sign: 1 | -1): number[] =>
    slots.map((_, index) => sum(accounts.map((account) => account.values[index]!).filter((value) => value * sign > 0)));
  const owned = part(1);
  const owed = part(-1);
  const closeUp = !split && slots[0]!.id.length === 10;
  const common = base(theme, slots.map(slotShort), money, (index) => slotLong(slots[index]!), (index) => [
    { color: main, name: 'Total', value: money.full(total[index]!) },
    ...(split
      ? [
          { color: theme.series[2]!, name: 'Lo que tienes', value: money.full(owned[index]!) },
          { color: theme.series[1]!, name: 'Lo que debes', value: money.full(owed[index]!) },
        ]
      : []),
    ...accounts
      .filter((account) => account.values[index] !== 0)
      .sort((a, b) => b.values[index]! - a.values[index]!)
      .map((account) => ({ name: account.name, value: money.full(account.values[index]!) })),
  ]);
  return {
    ...common,
    xAxis: { ...common.xAxis, boundaryGap: split || total.length === 1 },
    // Día a día apenas cambia: contando desde cero sería una línea plana.
    yAxis: { ...common.yAxis, scale: closeUp },
    series: [
      ...(split
        ? [
            { id: 'owned', name: 'Lo que tienes', type: 'bar', stack: 'patrimonio', barMaxWidth: 60, data: barData(slots, owned, 'owned', mark), color: theme.series[2]! },
            { id: 'owed', name: 'Lo que debes', type: 'bar', stack: 'patrimonio', barMaxWidth: 60, data: barData(slots, owed, 'owed', mark), color: theme.series[1]! },
          ]
        : []),
      {
        id: 'total',
        ...lineStyle(total.length),
        data: total,
        color: main,
        lineStyle: { width: 3 },
        ...(!split && !closeUp && { areaStyle: { opacity: 0.12 } }),
        ...markLine(theme, mark),
      },
    ],
  };
}

// ---------- Distribución ----------

export interface Slice {
  id: string;
  name: string;
  // La clase, si es un grupo.
  klass?: string;
  color: number | null;
  amount: number;
}

// Texto claro u oscuro, lo que mejor contraste con el color de fondo.
function inkOn(color: string): string {
  const [red, green, blue] = [1, 3, 5].map((start) => (parseInt(color.slice(start, start + 2), 16) / 255) ** 2.2) as [number, number, number];
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue > 0.18 ? '#17181a' : '#ffffff';
}

const sliceTooltip = (theme: Theme, slices: Slice[], money: Money) => ({
  trigger: 'item',
  ...tooltipStyle(theme),
  formatter: ({ data }: { data: { id?: string } }) => {
    const slice = slices.find((item) => item.id === data.id);
    if (!slice) return '';
    const share = shareOf(slice.amount, slices.map((item) => item.amount));
    return tooltipBox(slice.name, [{ color: colorOf(theme, slice.color), name: 'Gasto', value: `${money.full(slice.amount)} · ${percent(share ?? 0)}` }, ...classRow(slice.klass)]);
  },
});

// Un nombre con más de `letters` pasa a una segunda línea por un espacio. Lo que tampoco quepa ahí lo corta el gráfico con «…».
export function twoLines(name: string, letters: number): string {
  if (name.length <= letters) return name;
  const space = name.lastIndexOf(' ', letters);
  return space <= 0 ? name : `${name.slice(0, space)}\n${name.slice(space + 1)}`;
}

// Medidas del anillo y de los nombres que lo rodean.
const donutSize = (radius: [string, string], fontSize: number, letters: number) => ({
  series: [{ id: 'donut', radius, label: { fontSize, lineHeight: fontSize + 3, formatter: ({ name }: { name: string }) => twoLines(name, letters) } }],
});

export function donutOption(slices: Slice[], mark: Mark | null, theme: Theme, money: Money) {
  return {
    tooltip: sliceTooltip(theme, slices, money),
    title: {
      text: money.short(sum(slices.map((slice) => slice.amount))),
      left: 'center',
      top: 'middle',
      textStyle: { color: theme.text, fontSize: 22, fontWeight: 600, fontFamily: 'system-ui, sans-serif' },
    },
    series: [
      {
        id: 'donut',
        type: 'pie',
        cursor: 'pointer',
        // Los nombres van pegados a los bordes y ocupan el hueco que deja el anillo.
        label: { alignTo: 'edge', edgeDistance: 0, color: theme.text, overflow: 'truncate' },
        labelLine: { length: 6, length2: 3 },
        itemStyle: { borderColor: theme.surface, borderWidth: 2 },
        emphasis: { scale: false },
        data: slices.map((slice) => ({ id: slice.id, name: slice.name, value: slice.amount, itemStyle: { color: colorOf(theme, slice.color), opacity: opacity(mark, slice.id, 0) } })),
      },
    ],
    // En el móvil el anillo encoge para que se lean los nombres.
    media: [{ query: { maxWidth: 420 }, option: donutSize(['41%', '58%'], 12, 12) }, { option: donutSize(['46%', '68%'], 13, 17) }],
  };
}

export function mosaicOption(slices: Slice[], mark: Mark | null, theme: Theme, money: Money) {
  return {
    tooltip: sliceTooltip(theme, slices, money),
    series: [
      {
        id: 'mosaic',
        type: 'treemap',
        left: 0,
        right: 0,
        top: 0,
        bottom: 0,
        roam: false,
        nodeClick: false,
        breadcrumb: { show: false },
        itemStyle: { borderColor: theme.surface, gapWidth: 2, borderWidth: 0 },
        data: slices.map((slice) => {
          const color = colorOf(theme, slice.color);
          const shown = opacity(mark, slice.id, 0) === 1;
          return {
            id: slice.id,
            name: slice.name,
            value: slice.amount,
            // En los mosaicos, `opacity` apaga las letras pero no el recuadro: la transparencia va en el propio color.
            itemStyle: { color: shown ? color : `${color}4d` },
            label: { color: shown ? inkOn(color) : theme.text, fontSize: 13, lineHeight: 18, overflow: 'truncate', formatter: `${slice.name}\n${money.short(slice.amount)}` },
          };
        }),
      },
    ],
  };
}

// ---------- Flujo ----------

export function incomeOption(slots: Slot[], flow: MonthFlow, mark: Mark | null, theme: Theme, money: Money) {
  const [income, spending] = [theme.series[2]!, theme.series[1]!];
  const common = base(theme, slots.map(slotShort), money, (index) => slotLong(slots[index]!), (index) => [
    { color: income, name: 'Ingresos', value: money.full(flow.income[index]!) },
    { color: spending, name: 'Gastos', value: money.full(flow.spending[index]!) },
    { color: theme.text, name: 'Resultado', value: money.full(flow.net[index]!) },
    ...(flow.aside[index] !== 0 ? [{ name: 'Aparte del gasto', value: money.full(flow.aside[index]!) }] : []),
  ]);
  const bar = { type: 'bar', barMaxWidth: 40, barGap: '8%', cursor: 'pointer' };
  return {
    ...common,
    series: [
      { ...bar, id: 'in', data: barData(slots, flow.income, 'in', mark), color: income },
      { ...bar, id: 'out', data: barData(slots, flow.spending, 'out', mark), color: spending },
      { ...lineStyle(slots.length), id: 'net', data: flow.net, color: theme.text, silent: true, lineStyle: { width: 2 } },
    ],
  };
}

export function rateOption(slots: Slot[], rates: (number | null)[], overall: number | null, mark: Mark | null, theme: Theme, money: Money) {
  const color = theme.series[2]!;
  const text = (rate: number | null): string => (rate === null ? 'Sin ingresos' : percent(rate));
  const common = base(theme, slots.map(slotShort), money, (index) => slotLong(slots[index]!), (index) => [
    { color, name: 'Ahorrado', value: text(rates[index]!) },
  ]);
  // Un mes casi sin ingresos daría una caída enorme que aplastaría los demás: se dibuja hasta -100 %.
  const drawn = rates.map((rate) => (rate === null ? null : Math.max(-1, rate)));
  return {
    ...common,
    yAxis: percentAxis(common.yAxis),
    series: [
      {
        ...lineStyle(slots.length),
        id: 'rate',
        data: drawn,
        color,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.12 },
        ...markLine(theme, mark, overall === null ? [] : [{ yAxis: Math.max(-1, overall), lineStyle: { color: theme.muted, type: [6, 4], width: 1.5 } }]),
      },
    ],
  };
}

export function pathOption(path: { from: Stream[]; to: Stream[]; total: number }, colors: Map<string, string>, chosen: string, narrow: boolean, theme: Theme, money: Money) {
  const nodes = [
    ...path.from.map((item) => ({ ...item, side: 'from' })),
    ...path.to.map((item) => ({ ...item, side: 'to' })),
  ];
  const nameFor = (side: string, id: string): string => `${side}:${id}`;
  const shown = (name: string) => nodes.find((node) => nameFor(node.side, node.id) === name);
  const center = 'center:';
  // El primer grupo de cada clase lleva encima el nombre de la clase. Los corchetes son órdenes para el gráfico.
  const classTitle = (node: Stream): string => {
    const before = path.to[path.to.findIndex((item) => item.id === node.id) - 1];
    return node.klass && node.klass !== before?.klass ? `{klass|${node.klass.replace(/[{}|]/g, ' ')}}\n` : '';
  };
  const faded = (id: string): boolean => chosen !== '' && chosen !== id;
  return {
    tooltip: {
      trigger: 'item',
      ...tooltipStyle(theme),
      formatter: ({ data }: { data: { name?: string; source?: string; target?: string } }) => {
        const node = shown(data.name ?? (data.source === center ? data.target! : data.source!));
        return node
          ? tooltipBox(node.name, [{ name: 'Importe', value: `${money.full(node.amount)} · ${percent(node.amount / path.total)}` }, ...classRow(node.klass)])
          : tooltipBox('Todo el dinero', [{ name: 'Importe', value: money.full(path.total) }]);
      },
    },
    series: [
      {
        id: 'path',
        type: 'sankey',
        // La suya dura un segundo y mientras tanto no se ven los nombres.
        animation: false,
        left: 0,
        right: narrow ? 128 : 230,
        top: 8,
        bottom: 8,
        nodeWidth: 12,
        // Deja sitio a las tres líneas de texto de los grupos pequeños.
        nodeGap: 46,
        draggable: false,
        layoutIterations: 0,
        cursor: 'pointer',
        emphasis: { focus: 'none' },
        label: {
          color: theme.text,
          fontSize: 13,
          lineHeight: 16,
          rich: { klass: { color: theme.muted, fontSize: 12, fontWeight: 600, lineHeight: 16 } },
          width: narrow ? 118 : 215,
          overflow: 'break',
          formatter: ({ name }: { name: string }) => {
            const node = shown(name);
            return node ? `${classTitle(node)}${node.name}\n${money.short(node.amount)}` : '';
          },
        },
        lineStyle: { color: 'target', opacity: 0.35, curveness: 0.5 },
        data: [
          ...nodes.map((node) => ({
            name: nameFor(node.side, node.id),
            itemStyle: { color: colors.get(node.id) ?? theme.other, borderWidth: 0, opacity: faded(node.id) ? FADED : 1 },
          })),
          { name: center, itemStyle: { color: theme.text, borderWidth: 0 } },
        ],
        links: [
          ...path.from.map((item) => ({ source: nameFor('from', item.id), target: center, value: item.amount, lineStyle: { color: 'source', opacity: faded(item.id) ? 0.12 : 0.35 } })),
          ...path.to.map((item) => ({ source: center, target: nameFor('to', item.id), value: item.amount, lineStyle: { opacity: faded(item.id) ? 0.12 : 0.35 } })),
        ],
      },
    ],
  };
}

export function ageOption(slots: Slot[], ages: (number | null)[], theme: Theme, money: Money) {
  const color = theme.series[6]!;
  const common = base(theme, slots.map(slotShort), money, (index) => slotLong(slots[index]!), (index) => [
    { color, name: 'Edad del dinero', value: ages[index] === null ? 'Sin dato' : `${ages[index]} días` },
  ]);
  return {
    ...common,
    yAxis: { ...common.yAxis, axisLabel: { color: theme.muted, formatter: (value: number) => `${value} d` } },
    series: [{ ...lineStyle(slots.length), id: 'age', data: ages, color, lineStyle: { width: 3 }, areaStyle: { opacity: 0.12 } }],
  };
}
