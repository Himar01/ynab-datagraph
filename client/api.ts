import type { Changes } from '../server/changes.ts';
import type { Dataset } from '../server/dataset.ts';
import type { HistoryEntry } from '../server/history.ts';
import type { Movement } from '../server/movements.ts';
import type { Overview } from '../server/queries.ts';
import type { Settings } from '../server/settings.ts';
import type { SyncResult, SyncStatus } from '../server/sync.ts';

export interface OverviewResponse extends Overview {
  mode: 'demo' | 'ynab';
  connected: boolean;
  version: string;
  sync: SyncStatus;
}

async function getJson<T>(path: string): Promise<T> {
  const response = await fetch(path);
  if (!response.ok) throw new Error(await response.text());
  return (await response.json()) as T;
}

export const getOverview = () => getJson<OverviewResponse>('/api/overview');
export const getData = () => getJson<Dataset & { settings: Settings }>('/api/data');
export const getStatus = () => getJson<SyncStatus>('/api/status');
export const requestSync = () => getJson<SyncResult>('/api/sync');
export const getHistory = () => getJson<HistoryEntry[]>('/api/history');
export const getChanges = (id: number) => getJson<Changes>(`/api/history?id=${id}`);
export const getRegister = (account: string) => getJson<Movement[]>(`/api/register?account=${encodeURIComponent(account)}`);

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
