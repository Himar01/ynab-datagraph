import type { Dataset } from '../server/dataset.ts';
import type { Overview } from '../server/queries.ts';
import type { SyncStatus } from '../server/sync.ts';

export interface OverviewResponse extends Overview {
  mode: 'demo' | 'ynab';
  connected: boolean;
  // null si no se ha desplegado desde un paquete.
  version: string | null;
  sync: SyncStatus;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as T;
}

export const getOverview = () => getJson<OverviewResponse>('/api/overview');
export const getData = () => getJson<Dataset>('/api/data');
export const requestSync = () => getJson<SyncStatus>('/api/sync');
