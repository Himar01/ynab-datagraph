// Único acceso a los datos de YNAB, y solo de lectura.
// Ninguna función admite método HTTP ni cuerpo, así que desde aquí no se puede modificar nada.

import { tr } from '../language.ts';
import { VisibleError } from '../errors.ts';
import type { PlanExport, PlanSummary } from './types.ts';

const API_URL = 'https://api.ynab.com/v1';
const TIMEOUT_MS = 60_000;
const UUID = /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

export class YnabError extends VisibleError {
  readonly status: number;

  constructor(status: number, detail: string) {
    super(`${tr('YNAB respondió', 'YNAB answered')} ${status}: ${detail}`);
    this.status = status;
  }
}

export class YnabReader {
  readonly #accessToken: () => Promise<string>;
  readonly #request: typeof fetch;

  constructor(accessToken: () => Promise<string>, request: typeof fetch = fetch) {
    this.#accessToken = accessToken;
    this.#request = request;
  }

  async listPlans(): Promise<PlanSummary[]> {
    const data = (await this.#get('/plans')) as { plans: PlanSummary[] };
    return data.plans;
  }

  // Sin `knowledge` devuelve el plan completo; con él, solo lo que ha cambiado desde entonces.
  async exportPlan(planId: string, knowledge: number | null): Promise<PlanExport> {
    if (!UUID.test(planId)) throw new Error(tr('El identificador del plan no es válido', 'The plan identifier is not valid'));
    const query = knowledge === null ? '' : `?last_knowledge_of_server=${knowledge}`;
    return (await this.#get(`/plans/${planId}${query}`)) as PlanExport;
  }

  async #get(path: string): Promise<unknown> {
    const token = await this.#accessToken();
    const request = this.#request;
    const response = await request(API_URL + path, {
      method: 'GET',
      headers: { Authorization: `Bearer ${token}`, Accept: 'application/json' },
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
    if (!response.ok) throw new YnabError(response.status, await errorDetail(response));
    const body = (await response.json()) as { data: unknown };
    return body.data;
  }
}

async function errorDetail(response: Response): Promise<string> {
  try {
    const body = (await response.json()) as { error?: { detail?: string } };
    return body.error?.detail ?? tr('sin detalle', 'no details');
  } catch {
    return tr('sin detalle', 'no details');
  }
}
