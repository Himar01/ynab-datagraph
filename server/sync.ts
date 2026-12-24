import type { DatabaseSync } from 'node:sqlite';

import { tr } from './language.ts';
import { countChanges, fullDownload, watchChanges } from './changes.ts';
import type { ChangeCounts, Changes } from './changes.ts';
import { getMeta, saveExport, setMeta } from './db.ts';
import { VisibleError } from './errors.ts';
import { isBalanced } from './queries.ts';
import { YnabError } from './ynab/read-client.ts';
import type { YnabReader } from './ynab/read-client.ts';
import type { PlanExport } from './ynab/types.ts';

// YNAB admite 200 peticiones por hora.
const MIN_INTERVAL_MS = 30_000;
const RATE_LIMIT_PAUSE_MS = 15 * 60_000;
const FULL_EVERY_MS = 7 * 24 * 60 * 60_000;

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
    if (first === undefined) throw new VisibleError(tr('La cuenta de YNAB no tiene ningún plan.', 'The YNAB account has no plan.'));
    if (plans.length > 1) {
      const options = plans.map((plan) => `${plan.name} (${plan.id})`).join(', ');
      throw new VisibleError(tr(`Hay varios planes. Indica cuál usar en YNAB_PLAN_ID: ${options}`, `There are several plans. Say which one to use in YNAB_PLAN_ID: ${options}`));
    }
    return first.id;
  }

  load(planId: string, knowledge: number | null): Promise<PlanExport> {
    return this.#reader.exportPlan(planId, knowledge);
  }
}

// Por qué se descarga todo en vez de pedir solo los cambios:
// la primera vez, porque se ha pedido, por un movimiento emparejado (ACT-6), porque algo no cuadra (ACT-7) o porque toca (ACT-9).
export type FullReason = 'first' | 'asked' | 'matched' | 'gap' | 'weekly';

interface Outcome {
  changes: ChangeCounts;
  // Su número en el historial, si ha cambiado algo.
  entry: number | null;
  // `null` si ha bastado con los cambios.
  reason: FullReason | null;
}

export interface WeeklyReview {
  at: string;
  changes: ChangeCounts;
  entry: number | null;
}

export interface SyncStatus {
  running: boolean;
  // Por qué se está descargando todo en este momento, o `null`.
  downloading: FullReason | null;
  syncedAt: string | null;
  error: string | null;
  // La última que hizo el servidor por su cuenta (ACT-12).
  weekly: WeeklyReview | null;
}

export interface SyncResult extends SyncStatus, Omit<Outcome, 'changes'> {
  // `null` si no se ha llegado a actualizar: ha fallado, no hay conexión o se acaba de hacer.
  changes: ChangeCounts | null;
}

type Recorder = (changes: Changes, at: Date, weekly: boolean) => number | void;

class OutOfBalance extends Error {}

// Pide datos cuando el usuario pulsa «Actualizar» (ACT-1) y en la revisión semanal (ACT-9).
export class SyncService {
  readonly #db: DatabaseSync;
  readonly #source: PlanSource;
  readonly #record: Recorder;
  readonly #now: () => number;
  #running: Promise<Outcome | null> | null = null;
  #downloading: FullReason | null = null;
  #notBefore = 0;
  #error: string | null = null;

  constructor(db: DatabaseSync, source: PlanSource, record: Recorder, now: () => number = Date.now) {
    this.#db = db;
    this.#source = source;
    this.#record = record;
    this.#now = now;
  }

  status(): SyncStatus {
    return {
      running: this.#running !== null,
      downloading: this.#downloading,
      syncedAt: getMeta(this.#db, 'synced_at'),
      error: this.#error,
      weekly: JSON.parse(getMeta(this.#db, 'weekly') ?? 'null') as WeeklyReview | null,
    };
  }

  // Si ya hay una sincronización en marcha, se espera a esa en lugar de lanzar otra.
  // `full` vuelve a descargar todo el plan.
  async sync(full = false): Promise<SyncResult> {
    const outcome = await this.#start(full, false);
    return { ...this.status(), changes: outcome?.changes ?? null, entry: outcome?.entry ?? null, reason: outcome?.reason ?? null };
  }

  // Descarga todo si ya toca (ACT-9). Si falla, vuelve a tocar la próxima vez que se pregunte.
  async reviewIfDue(): Promise<void> {
    // Una copia anterior a la v1.5 no sabe cuándo se descargó entera: se cuenta desde la última actualización.
    if (this.#isOld(getMeta(this.#db, 'full_at') ?? getMeta(this.#db, 'synced_at'))) await this.#start(true, true);
  }

  #isOld(at: string | null): boolean {
    return at !== null && this.#now() - Date.parse(at) >= FULL_EVERY_MS;
  }

  #start(full: boolean, weekly: boolean): Promise<Outcome | null> {
    if (this.#running === null && this.#source.ready && this.#now() >= this.#notBefore) {
      this.#notBefore = this.#now() + (this.#source.minIntervalMs ?? MIN_INTERVAL_MS);
      this.#running = this.#run(full, weekly).finally(() => {
        this.#running = null;
        this.#downloading = null;
      });
    }
    return this.#running ?? Promise.resolve(null);
  }

  async #run(full: boolean, weekly: boolean): Promise<Outcome | null> {
    try {
      const savedPlanId = getMeta(this.#db, 'plan_id');
      const planId = await this.#source.choosePlan(savedPlanId);
      const saved = planId === savedPlanId ? getMeta(this.#db, 'server_knowledge') : null;
      const fullAt = getMeta(this.#db, 'full_at');
      const due = fullAt === null || this.#isOld(fullAt);

      let reason: FullReason | null = saved === null ? 'first' : weekly || due ? 'weekly' : full ? 'asked' : null;
      let outcome: Outcome | null = null;
      if (reason === null) {
        const data = await this.#source.load(planId, Number(saved));
        // De dos movimientos emparejados, YNAB manda los dos y no dice cuál está oculto. En el plan completo solo viene el bueno.
        if (data.plan.transactions?.some((item) => !item.deleted && item.matched_transaction_id)) reason = 'matched';
        else outcome = this.#saveChanges(data);
        if (outcome === null) reason ??= 'gap';
      }
      if (reason !== null) {
        this.#downloading = reason;
        outcome = this.#save(await this.#source.load(planId, null), reason, weekly);
      }
      this.#error = null;
      return outcome;
    } catch (error) {
      if (error instanceof YnabError && error.status === 429) {
        this.#notBefore = this.#now() + RATE_LIMIT_PAUSE_MS;
      }
      if (error instanceof VisibleError) {
        this.#error = error.message;
      } else {
        console.error(tr('Error al sincronizar:', 'Failed to sync:'), error);
        this.#error = tr('No se ha podido actualizar. El detalle está en el registro del contenedor.', 'Could not refresh. The details are in the container log.');
      }
      return null;
    }
  }

  // `null` si con esos cambios alguna cuenta no cuadra: no se guarda nada.
  #saveChanges(data: PlanExport): Outcome | null {
    try {
      return this.#save(data, null, false);
    } catch (error) {
      if (error instanceof OutOfBalance) return null;
      throw error;
    }
  }

  #save(data: PlanExport, reason: FullReason | null, weekly: boolean): Outcome {
    const db = this.#db;
    const now = new Date(this.#now());
    let outcome!: Outcome;
    saveExport(db, data, reason !== null, now, () => {
      const compare = reason === 'first' ? () => fullDownload(db) : watchChanges(db, data.plan, reason !== null);
      return () => {
        if (reason === null && !isBalanced(db)) throw new OutOfBalance();
        const changes = compare();
        const counts = countChanges(changes);
        const entry = Object.values(counts).some((count) => count > 0) ? (this.#record(changes, now, weekly) ?? null) : null;
        outcome = { changes: counts, entry, reason };
        if (weekly) setMeta(db, 'weekly', JSON.stringify({ at: now.toISOString(), changes: counts, entry } satisfies WeeklyReview));
      };
    });
    return outcome;
  }
}
