import type { Dataset } from '../server/dataset.ts';
import type { Overview } from '../server/queries.ts';
import type { Settings } from '../server/settings.ts';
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
export const getData = () => getJson<Dataset & { settings: Settings }>('/api/data');
export const requestSync = () => getJson<SyncStatus>('/api/sync');

// Lo único que la app guarda: sus propios ajustes. No llegan a YNAB.
export async function saveSettings(settings: Settings): Promise<Settings> {
  const response = await fetch('/api/settings', {
    method: 'PUT',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(settings),
  });
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as Settings;
}
