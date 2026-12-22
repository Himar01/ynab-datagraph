// Aspecto de cada gráfico en ECharts.

import type { Charts, Series } from './api.ts';
import { longMonth, shortMonth } from './format.ts';
import type { Money } from './format.ts';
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

export const seriesColor = (theme: Theme, series: Series, index: number): string =>
  series.id === 'other' ? theme.other : theme.series[index]!;

export function spendingOption(charts: Charts, theme: Theme, money: Money) {
  const { series, total } = charts.spending;
  const common = base(theme, charts.months.map(shortMonth), money, (index) => longMonth(charts.months[index]!), (index) => [
    ...series
      .map((item, position) => ({ item, color: seriesColor(theme, item, position) }))
      .filter(({ item }) => item.values[index] !== 0)
      .map(({ item, color }) => ({ color, name: item.name, value: money.full(item.values[index]!) }))
      .reverse(),
    { name: 'Total', value: money.full(total[index]!) },
  ]);
  return {
    ...common,
    tooltip: { ...common.tooltip, axisPointer: { type: 'shadow', shadowStyle: { color: theme.muted, opacity: 0.12 } } },
    series: series.map((item, index) => ({
      id: item.id,
      name: item.name,
      type: 'bar',
      stack: 'gasto',
      barMaxWidth: 24,
      cursor: 'pointer',
      data: item.values,
      itemStyle: { color: seriesColor(theme, item, index), borderColor: theme.surface, borderWidth: 1 },
    })),
  };
}

export function paceOption(charts: Charts, theme: Theme, money: Money) {
  const { current, average } = charts.pace;
  const days = Math.max(average.length, current.length);
  const main = theme.series[0]!;
  const common = base(
    theme,
    Array.from({ length: days }, (_, index) => String(index + 1)),
    money,
    (index) => `Hasta el día ${index + 1}`,
    (index) => [
      ...(index < current.length ? [{ color: main, name: 'Este mes', value: money.full(current[index]!) }] : []),
      ...(average.length > 0 ? [{ color: theme.muted, name: 'Lo habitual', value: money.full(average[index]!) }] : []),
    ],
  );
  const line = { type: 'line', showSymbol: false, symbol: 'circle', symbolSize: 8 };
  return {
    ...common,
    xAxis: { ...common.xAxis, boundaryGap: false },
    series: [
      { ...line, id: 'average', name: 'Lo habitual', data: average, color: theme.muted, lineStyle: { width: 2, type: [6, 4] } },
      { ...line, id: 'current', name: 'Este mes', data: current, color: main, lineStyle: { width: 2 }, z: 3 },
    ],
  };
}

export function netWorthOption(charts: Charts, theme: Theme, money: Money) {
  const { accounts, total } = charts.netWorth;
  const main = theme.series[0]!;
  const common = base(theme, charts.months.map(shortMonth), money, (index) => longMonth(charts.months[index]!), (index) => [
    { color: main, name: 'Patrimonio neto', value: money.full(total[index]!) },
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
        lineStyle: { width: 2 },
        areaStyle: { opacity: 0.1 },
      },
    ],
  };
}
