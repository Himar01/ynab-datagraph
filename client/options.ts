// Aspecto de cada gráfico en ECharts.

import type { AccountSeries, Pace, Series, Span } from './calc.ts';
import { shareOf, sum } from './calc.ts';
import { longMonth, percent, shortMonth } from './format.ts';
import type { Money } from './format.ts';
import { colorOf } from './theme.ts';
import type { Theme } from './theme.ts';

interface TooltipRow {
  color?: string;
  name: string;
  value: string;
}

// Se construye con nodos de texto: los nombres vienen de YNAB y no deben interpretarse como HTML.
function tooltipBox(title: string, rows: TooltipRow[]): HTMLElement {
  const box = document.createElement('div');
  box.className = 'tooltip';
  const heading = document.createElement('p');
  heading.textContent = title;
  box.append(heading);
  for (const row of rows) {
    const line = document.createElement('div');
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

function base(theme: Theme, labels: string[], money: Money, title: (index: number) => string, rows: (index: number) => TooltipRow[]) {
  return {
    animationDuration: 250,
    textStyle: { fontFamily: 'system-ui, sans-serif', color: theme.muted },
    grid: { left: 4, right: 24, top: 16, bottom: 4, containLabel: true },
    tooltip: {
      trigger: 'axis',
      confine: true,
      // ECharts no parte las líneas: un nombre largo ensancharía la página en el móvil.
      extraCssText: 'white-space: normal; max-width: min(24rem, calc(100vw - 3rem));',
      backgroundColor: theme.surface,
      borderColor: theme.axis,
      textStyle: { color: theme.text, fontSize: 13 },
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

export function spendingOption(months: string[], series: Series[], theme: Theme, money: Money) {
  const total = months.map((_, index) => sum(series.map((item) => item.values[index]!)));
  const common = base(theme, months.map(shortMonth), money, (index) => longMonth(months[index]!), (index) => {
    const rows: TooltipRow[] = series
      .filter((item) => item.values[index] !== 0)
      .map((item) => {
        const value = item.values[index]!;
        const share = shareOf(value, series.map((other) => other.values[index]!));
        const text = share === null ? '' : ` · ${percent(share)}`;
        return { color: colorOf(theme, item.color), name: item.name, value: money.full(value) + text };
      })
      .reverse();
    rows.push({ name: 'Total', value: money.full(total[index]!) });
    if (index > 0) {
      const change = total[index]! - total[index - 1]!;
      rows.push({ name: 'Frente al mes anterior', value: `${change > 0 ? '+' : ''}${money.full(change)}` });
    }
    return rows;
  });
  return {
    ...common,
    tooltip: { ...common.tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: theme.muted, opacity: 0.12 } } },
    series: series.map((item) => ({
      id: item.id,
      name: item.name,
      type: 'bar',
      stack: 'gasto',
      barMaxWidth: 90,
      cursor: 'pointer',
      data: item.values,
      itemStyle: { color: colorOf(theme, item.color), borderColor: theme.surface, borderWidth: 1 },
    })),
  };
}

export function paceOption(pace: Pace, days: Span, thisMonth: string, theme: Theme, money: Money) {
  const visible = (values: number[]): number[] => values.slice(days.from, days.to + 1);
  const current = visible(pace.current);
  const average = visible(pace.average);
  const dayOf = (index: number): number => days.from + index + 1;
  const few = days.to - days.from < 12;
  const main = theme.series[0]!;
  const common = base(
    theme,
    Array.from({ length: days.to - days.from + 1 }, (_, index) => String(dayOf(index))),
    money,
    (index) => `Hasta el día ${dayOf(index)}`,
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
      axisLabel: { ...common.xAxis.axisLabel, interval: (index: number) => few || index === 0 || dayOf(index) % 5 === 0 },
    },
    series: [
      { ...line, id: 'average', name: 'Lo habitual', data: average, color: theme.muted, lineStyle: { width: 2, type: [6, 4] } },
      { ...line, id: 'current', name: thisMonth, data: current, color: main, lineStyle: { width: 3 }, areaStyle: { opacity: 0.12 }, z: 3 },
    ],
  };
}

export function netWorthOption(months: string[], accounts: AccountSeries[], total: number[], theme: Theme, money: Money) {
  const main = theme.series[0]!;
  const common = base(theme, months.map(shortMonth), money, (index) => longMonth(months[index]!), (index) => [
    { color: main, name: 'Total', value: money.full(total[index]!) },
    ...accounts
      .filter((account) => account.values[index] !== 0)
      .map((account) => ({ name: account.name, value: money.full(account.values[index]!) })),
  ]);
  return {
    ...common,
    xAxis: { ...common.xAxis, boundaryGap: total.length === 1 },
    series: [
      {
        id: 'total',
        type: 'line',
        data: total,
        color: main,
        showSymbol: total.length === 1,
        symbol: 'circle',
        symbolSize: 8,
        lineStyle: { width: 3 },
        areaStyle: { opacity: 0.12 },
      },
    ],
  };
}
