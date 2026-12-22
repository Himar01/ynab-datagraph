import type { Breakdown, Charts, Flow } from '../server/charts.ts';
import type { Overview } from '../server/queries.ts';
import type { SyncStatus } from '../server/sync.ts';

export type { Breakdown, Charts, Flow, Series } from '../server/charts.ts';

export interface OverviewResponse extends Overview {
  mode: 'demo' | 'ynab';
  connected: boolean;
  sync: SyncStatus;
}

export interface Filters {
  months: string;
  group: string;
  by: Breakdown;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as T;
}

export const getOverview = () => getJson<OverviewResponse>('/api/overview');
export const requestSync = () => getJson<SyncStatus>('/api/sync');
export const getCharts = (filters: Filters) => getJson<Charts>(`/api/charts?${new URLSearchParams({ ...filters })}`);
export const getDetail = (filters: Filters, month: string, series: string) =>
  getJson<Flow[]>(`/api/detail?${new URLSearchParams({ group: filters.group, by: filters.by, month, series })}`);
