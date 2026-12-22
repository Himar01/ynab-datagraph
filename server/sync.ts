import type { DatabaseSync } from 'node:sqlite';

import { countChanges, fullDownload, watchChanges } from './changes.ts';
import type { ChangeCounts, Changes } from './changes.ts';
import { getMeta, saveExport } from './db.ts';
import { VisibleError } from './errors.ts';
import { YnabError } from './ynab/read-client.ts';
import type { YnabReader } from './ynab/read-client.ts';
import type { PlanExport } from './ynab/types.ts';

// YNAB admite 200 peticiones por hora.
const MIN_INTERVAL_MS = 30_000;
const RATE_LIMIT_PAUSE_MS = 15 * 60_000;

// De dónde salen los datos: YNAB o el generador de datos ficticios.
export interface PlanSource {
  readonly ready: boolean;
  // Espera mínima entre dos actualizaciones, si no es la normal.
  readonly minIntervalMs?: number;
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

export interface SyncResult extends SyncStatus {
  // `null` si no se ha llegado a actualizar: ha fallado, no hay conexión o se acaba de hacer.
  changes: ChangeCounts | null;
}

// Solo pide datos cuando el usuario pulsa «Actualizar» (ACT-1): aquí no hay ningún temporizador.
export class SyncService {
  readonly #db: DatabaseSync;
  readonly #source: PlanSource;
  readonly #record: (changes: Changes, at: Date) => void;
  readonly #now: () => number;
  #running: Promise<ChangeCounts | null> | null = null;
  #notBefore = 0;
  #error: string | null = null;

  constructor(db: DatabaseSync, source: PlanSource, record: (changes: Changes, at: Date) => void, now: () => number = Date.now) {
    this.#db = db;
    this.#source = source;
    this.#record = record;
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
  async sync(full = false): Promise<SyncResult> {
    if (this.#running === null && this.#source.ready && this.#now() >= this.#notBefore) {
      this.#notBefore = this.#now() + (this.#source.minIntervalMs ?? MIN_INTERVAL_MS);
      this.#running = this.#run(full).finally(() => {
        this.#running = null;
      });
    }
    const changes = await this.#running;
    return { ...this.status(), changes };
  }

  async #run(full: boolean): Promise<ChangeCounts | null> {
    try {
      const savedPlanId = getMeta(this.#db, 'plan_id');
      const planId = await this.#source.choosePlan(savedPlanId);
      const saved = planId === savedPlanId ? getMeta(this.#db, 'server_knowledge') : null;
      const knowledge = full || saved === null ? null : Number(saved);
      const data = await this.#source.load(planId, knowledge);
      const now = new Date(this.#now());
      const compare = knowledge === null ? () => fullDownload(this.#db) : watchChanges(this.#db, data.plan);
      let counts: ChangeCounts | null = null;
      saveExport(this.#db, data, knowledge === null, now, () => {
        const changes = compare();
        counts = countChanges(changes);
        if (Object.values(counts).some((count) => count > 0)) this.#record(changes, now);
      });
      this.#error = null;
      return counts;
    } catch (error) {
      if (error instanceof YnabError && error.status === 429) {
        this.#notBefore = this.#now() + RATE_LIMIT_PAUSE_MS;
      }
      if (error instanceof VisibleError) {
        this.#error = error.message;
      } else {
        console.error('Error al sincronizar:', error);
        this.#error = 'No se ha podido actualizar. El detalle está en el registro del contenedor.';
      }
      return null;
    }
  }
}
