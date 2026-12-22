import type { DatabaseSync } from 'node:sqlite';

import { getMeta, saveExport } from './db.ts';
import { VisibleError } from './errors.ts';
import { YnabError } from './ynab/read-client.ts';
import type { YnabReader } from './ynab/read-client.ts';
import type { PlanExport } from './ynab/types.ts';

const STALE_MS = 15 * 60_000;
const MIN_INTERVAL_MS = 30_000;
const RATE_LIMIT_PAUSE_MS = 15 * 60_000;

// De dónde salen los datos: YNAB o el generador de datos ficticios.
export interface PlanSource {
  readonly ready: boolean;
  choosePlan(savedPlanId: string | null): Promise<string>;
  load(planId: string, knowledge: number | null): Promise<PlanExport>;
}

export class YnabSource implements PlanSource {
  readonly #reader: YnabReader;
  readonly #isConnected: () => boolean;
  readonly #configuredPlanId: string | null;

  constructor(reader: YnabReader, isConnected: () => boolean, configuredPlanId: string | null) {
    this.#reader = reader;
    this.#isConnected = isConnected;
    this.#configuredPlanId = configuredPlanId;
  }

  get ready(): boolean {
    return this.#isConnected();
  }

  async choosePlan(savedPlanId: string | null): Promise<string> {
    const known = this.#configuredPlanId ?? savedPlanId;
    if (known !== null) return known;

    const plans = await this.#reader.listPlans();
    const [first] = plans;
    if (first === undefined) throw new VisibleError('La cuenta de YNAB no tiene ningún plan.');
    if (plans.length > 1) {
      const options = plans.map((plan) => `${plan.name} (${plan.id})`).join(', ');
      throw new VisibleError(`Hay varios planes. Indica cuál usar en YNAB_PLAN_ID: ${options}`);
    }
    return first.id;
  }

  load(planId: string, knowledge: number | null): Promise<PlanExport> {
    return this.#reader.exportPlan(planId, knowledge);
  }
}

export interface SyncStatus {
  running: boolean;
  syncedAt: string | null;
  error: string | null;
}

export class SyncService {
  readonly #db: DatabaseSync;
  readonly #source: PlanSource;
  readonly #now: () => number;
  #running: Promise<void> | null = null;
  #notBefore = 0;
  #error: string | null = null;

  constructor(db: DatabaseSync, source: PlanSource, now: () => number = Date.now) {
    this.#db = db;
    this.#source = source;
    this.#now = now;
  }

  status(): SyncStatus {
    return {
      running: this.#running !== null,
      syncedAt: getMeta(this.#db, 'synced_at'),
      error: this.#error,
    };
  }

  // Si ya hay una sincronización en marcha, se espera a esa en lugar de lanzar otra.
  // `full` vuelve a descargar todo el plan.
  async sync(full = false): Promise<SyncStatus> {
    if (this.#running === null && this.#source.ready && this.#now() >= this.#notBefore) {
      this.#notBefore = this.#now() + MIN_INTERVAL_MS;
      this.#running = this.#run(full).finally(() => {
        this.#running = null;
      });
    }
    await this.#running;
    return this.status();
  }

  syncIfStale(): void {
    const syncedAt = getMeta(this.#db, 'synced_at');
    if (syncedAt === null || this.#now() - Date.parse(syncedAt) > STALE_MS) void this.sync();
  }

  async #run(full: boolean): Promise<void> {
    try {
      const savedPlanId = getMeta(this.#db, 'plan_id');
      const planId = await this.#source.choosePlan(savedPlanId);
      const saved = planId === savedPlanId ? getMeta(this.#db, 'server_knowledge') : null;
      const knowledge = full || saved === null ? null : Number(saved);
      const data = await this.#source.load(planId, knowledge);
      saveExport(this.#db, data, knowledge === null, new Date(this.#now()));
      this.#error = null;
    } catch (error) {
      if (error instanceof YnabError && error.status === 429) {
        this.#notBefore = this.#now() + RATE_LIMIT_PAUSE_MS;
      }
      if (error instanceof VisibleError) {
        this.#error = error.message;
      } else {
        console.error('Error al sincronizar:', error);
        this.#error = 'No se ha podido sincronizar. El detalle está en el registro del contenedor.';
      }
    }
  }
}
