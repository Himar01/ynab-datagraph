import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { createRoot } from 'react-dom/client';

import type { Dataset } from '../server/dataset.ts';
import type { Settings } from '../server/settings.ts';
import type { FullReason } from '../server/sync.ts';
import { tr } from '../server/language.ts';
import { getChanges, getData, getOverview, getStatus, requestSync, saveSettings } from './api.ts';
import type { OverviewResponse } from './api.ts';
import { applyFilters, inPeriod, openDataset } from './calc.ts';
import type { Model } from './calc.ts';
import { DOWNLOAD_REASONS, agoText, changesText, dateTime, moneyFormat } from './format.ts';
import { Loading } from './Loading.tsx';
import { Panel } from './Panel.tsx';
import { FilterBar, Tabs, pageStart } from './parts.tsx';
import { monthOf, slotsOf } from './period.ts';
import { APPEARANCE_NAMES, Ajustes } from './sections/Ajustes.tsx';
import { Flujo } from './sections/Flujo.tsx';
import { Gastos, spendingTabs } from './sections/Gastos.tsx';
import { Historial } from './sections/Historial.tsx';
import { Movimientos } from './sections/Movimientos.tsx';
import { Patrimonio, accountProblems, worthTabs } from './sections/Patrimonio.tsx';
import { Registro } from './sections/Registro.tsx';
import { Resumen } from './sections/Resumen.tsx';
import { LOCAL, SETTINGS_TABS, periodOf } from './state.ts';
import type { Section, View } from './state.ts';
import { APPEARANCES, setAppearance, useAppearance, useNarrow } from './theme.ts';
import type { Appearance } from './theme.ts';
import { Toast } from './Toast.tsx';
import type { Notice } from './Toast.tsx';
import { useLoaded } from './useLoaded.ts';
import { linkTo, useView } from './useView.ts';

const CONNECTION_ERROR = tr('No se ha podido conectar con la app. Comprueba que sigue en marcha.', 'Could not reach the app. Check that it is still running.');
const HIDE_KEY = 'ocultar-importes';
const REVIEW_KEY = 'revision-vista';
// Cada cuánto se pregunta a la app, no a YNAB, cómo va la actualización.
const ASK_EVERY_MS = 400;
// Una vez puesto, el recuadro de carga no desaparece antes: sería un parpadeo.
const LOADING_MIN_MS = 1_200;

// A los movimientos se llega desde los gráficos y desde Ajustes.
const MENU: Record<Exclude<Section, 'movimientos'>, { name: string; icon: string }> = {
  resumen: { name: tr('Resumen', 'Overview'), icon: 'M4 11l8-7 8 7v9H4z' },
  gastos: { name: tr('Gastos', 'Spending'), icon: 'M5 20v-7M12 20V4M19 20v-11' },
  flujo: { name: tr('Flujo', 'Cash flow'), icon: 'M7 20V5M3 9l4-4 4 4M17 4v15M13 15l4 4 4-4' },
  patrimonio: { name: tr('Patrimonio', 'Net worth'), icon: 'M3 17l6-6 4 4 8-9M15 6h6v6' },
  ajustes: { name: tr('Ajustes', 'Settings'), icon: 'M4 7h10M18 7h2M4 17h2M10 17h10M16 4.5v5M8 14.5v5' },
};

const SETTINGS_NAMES: Record<(typeof SETTINGS_TABS)[number], string> = { '': tr('Historial de cambios', 'Change history'), mov: tr('Movimientos', 'Transactions'), own: tr('Ajustes', 'Settings') };

const APPEARANCE_ICONS: Record<Appearance, string> = {
  auto: 'M12 3a9 9 0 1 0 0 18zM12 3a9 9 0 0 1 0 18',
  light: 'M12 8a4 4 0 1 0 0 8 4 4 0 0 0 0-8M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4',
  dark: 'M20 14.5A8.5 8.5 0 0 1 9.5 4a8.5 8.5 0 1 0 10.5 10.5z',
};

const Icon = ({ path }: { path: string }) => (
  <svg viewBox="0 0 24 24" aria-hidden="true">
    <path d={path} />
  </svg>
);

function App() {
  const view = useView();
  const [overview, setOverview] = useState<OverviewResponse | null>(null);
  const [data, setData] = useState<Dataset | null>(null);
  const [settings, setSettings] = useState<Settings | null>(null);
  const model = useMemo(() => (data && settings ? openDataset(data, settings) : null), [data, settings]);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<Notice | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [hidden, setHidden] = useHiddenAmounts();
  const loading = useDownload(busy);

  const load = useCallback(async (): Promise<OverviewResponse> => {
    const [nextOverview, { settings: nextSettings, ...nextData }] = await Promise.all([getOverview(), getData()]);
    setOverview(nextOverview);
    setData(nextData);
    setSettings(nextSettings);
    return nextOverview;
  }, []);

  useEffect(() => {
    load().catch(() => setError(CONNECTION_ERROR));
  }, [load]);

  const money = useMemo(() => moneyFormat(overview?.currency ?? null, hidden), [overview?.currency?.iso_code, hidden]);

  // Lo único de la página que pide datos a YNAB (ACT-1).
  async function refresh() {
    setBusy(true);
    setNotice(null);
    const result = await update().catch((): Notice => ({ text: CONNECTION_ERROR, failed: true }));
    await loading.settled();
    setNotice(result);
    setBusy(false);
  }

  async function update(): Promise<Notice> {
    const { error: problem, changes, entry, reason } = await requestSync();
    if (problem === null && changes === null) {
      return { text: overview?.connected ? tr('Acabas de actualizar. Espera medio minuto para volver a hacerlo.', 'You have just refreshed. Wait half a minute before doing it again.') : tr('La app todavía no está conectada a YNAB.', 'The app is not connected to YNAB yet.') };
    }
    // Los ejemplos son un extra: si no llegan, el aviso sale igual.
    const [examples] = await Promise.all([entry === null || reason === 'first' ? null : getChanges(entry).catch(() => null), load()]);
    setError(null);
    if (changes === null) return { text: problem!, detail: tr('Sigues viendo los datos de la última vez.', 'You are still seeing the data from last time.'), failed: true };
    const detail = reason === null || reason === 'first' ? undefined : `${tr('Se ha descargado todo.', 'Everything was downloaded.')} ${DOWNLOAD_REASONS[reason]}`;
    return { text: changesText(changes), detail, changes: examples, history: Object.values(changes).some((count) => count > 0) };
  }

  // Al volver a una pestaña que se quedó abierta, si el servidor ha hecho la revisión semanal se enseñan los datos nuevos.
  const syncedAt = overview?.sync.syncedAt ?? null;
  useEffect(() => {
    const check = async () => {
      if (document.hidden || busy || syncedAt === null) return;
      if ((await getStatus()).syncedAt !== syncedAt) await load();
    };
    const onReturn = () => void check().catch(() => {});
    document.addEventListener('visibilitychange', onReturn);
    return () => document.removeEventListener('visibilitychange', onReturn);
  }, [syncedAt, busy, load]);

  const [review, closeReview] = useReview(overview);
  // El de actualizar va primero. El de la revisión sale al cerrarlo.
  const shown = notice ?? (busy ? null : review);

  async function save(next: Settings): Promise<string | null> {
    try {
      setSettings(await saveSettings(next));
      return null;
    } catch (problem) {
      return problem instanceof TypeError ? CONNECTION_ERROR : (problem as Error).message;
    }
  }

  const problems = [error, ...(overview ? accountProblems(overview, money) : [])].filter(Boolean);
  const version = overview && <small className="version">{overview.version}</small>;
  // El detalle de un gráfico es parte de la sección de la que sale.
  const section = view.s === 'movimientos' ? (view.k === 'in' ? 'flujo' : 'gastos') : view.s;
  return (
    <div className="app">
      <nav className="main-nav" aria-label={tr('Secciones', 'Sections')}>
        <p>
          <img src="/icono.svg" alt="" />
          <span>YNAB Datagraph {version}</span>
        </p>
        {(Object.keys(MENU) as (keyof typeof MENU)[]).map((id) => (
          <a key={id} href={linkTo(view, { ...LOCAL, s: id })} aria-current={section === id ? 'page' : undefined}>
            <Icon path={MENU[id].icon} />
            {MENU[id].name}
          </a>
        ))}
      </nav>

      <main>
        <header>
          <p className="muted" role="status">
            {busy ? tr('Actualizando…', 'Refreshing…') : overview === null ? tr('Cargando…', 'Loading…') : overview.sync.syncedAt === null ? tr('Sin datos todavía', 'No data yet') : <Age syncedAt={overview.sync.syncedAt} />}
          </p>
          <div>
            <button type="button" aria-label={hidden ? tr('Mostrar importes', 'Show amounts') : tr('Ocultar importes', 'Hide amounts')} onClick={() => setHidden(!hidden)}>
              <span>
                {hidden ? tr('Mostrar', 'Show') : tr('Ocultar', 'Hide')}
                <span className="wide"> {tr('importes', 'amounts')}</span>
              </span>
            </button>
            <AppearanceButton />
            <button type="button" className="strong" onClick={refresh} disabled={busy}>
              {tr('Actualizar', 'Refresh')}
            </button>
          </div>
        </header>

        {overview?.mode === 'demo' && <p className="notice">{tr('Estás viendo datos ficticios. No hay ninguna cuenta de YNAB conectada.', 'You are looking at sample data. No YNAB account is connected.')}</p>}
        {overview?.connected === false && (
          <p className="notice">
            {tr('La app no está conectada a YNAB.', 'The app is not connected to YNAB.')} <a href="/oauth/start">{tr('Autorizar acceso de solo lectura', 'Authorize read-only access')}</a>
          </p>
        )}
        {problems.length > 0 && (
          <div className="notice bad" role="alert">
            {problems.map((problem) => <p key={problem}>{problem}</p>)}
          </div>
        )}

        {overview?.sync.syncedAt === null && overview.connected && (
          <p className="empty">{tr('Todavía no hay datos. Pulsa «Actualizar» para descargarlos de YNAB.', 'There is no data yet. Press “Refresh” to download it from YNAB.')}</p>
        )}
        {overview?.sync.syncedAt && model && <Body model={model} overview={overview} money={money} onSave={save} />}
        {version && <footer>YNAB Datagraph {version}</footer>}
      </main>
      <Toast notice={shown} link={linkTo(view, { ...LOCAL, s: 'ajustes' })} money={money} onClose={() => (notice ? setNotice(null) : closeReview())} />
      <Loading reason={loading.reason} hasData={syncedAt !== null} />
    </div>
  );
}

// Mientras se actualiza, por qué se está descargando todo, si es el caso (ACT-11).
function useDownload(busy: boolean): { reason: FullReason | null; settled: () => Promise<void> } {
  const [reason, setReason] = useState<FullReason | null>(null);
  const since = useRef(0);
  useEffect(() => {
    if (!busy) return;
    let current = true;
    const ask = async () => {
      const { downloading } = await getStatus();
      if (!current || downloading === null || since.current > 0) return;
      since.current = Date.now();
      setReason(downloading);
    };
    const timer = setInterval(() => void ask().catch(() => {}), ASK_EVERY_MS);
    return () => {
      current = false;
      clearInterval(timer);
      since.current = 0;
      setReason(null);
    };
  }, [busy]);
  // Con un número negativo muy grande el navegador esperaría días.
  return { reason, settled: () => new Promise((resolve) => setTimeout(resolve, Math.max(0, since.current + LOADING_MIN_MS - Date.now()))) };
}

// La última revisión semanal, si no se ha visto en este dispositivo, y cómo darla por vista (ACT-12).
function useReview(overview: OverviewResponse | null): [Notice | null, () => void] {
  const [seen, setSeen] = useState(() => localStorage.getItem(REVIEW_KEY));
  const weekly = overview?.sync.weekly ?? null;
  const pending = weekly !== null && weekly.at !== seen ? weekly : null;
  const { data } = useLoaded(async () => (pending?.entry ? { at: pending.at, changes: await getChanges(pending.entry) } : null), pending?.at ?? '');
  const examples = data !== null && data.at === pending?.at ? data.changes : null;
  const notice = useMemo((): Notice | null => {
    if (pending === null) return null;
    const some = Object.values(pending.changes).some((count) => count > 0);
    return {
      text: some ? `${tr('Revisión semanal', 'Weekly review')}: ${changesText(pending.changes)}` : tr('Revisión semanal: todo estaba bien', 'Weekly review: everything was fine'),
      detail: tr(
        `Se hizo sola el ${dateTime(pending.at)}. Se ha comparado todo con YNAB${some ? '.' : ' y no ha cambiado nada.'}`,
        `It ran on its own on ${dateTime(pending.at)}. Everything was compared with YNAB${some ? '.' : ' and nothing has changed.'}`,
      ),
      changes: examples, history: some, stays: true,
    };
  }, [pending?.at, examples]);
  return [
    notice,
    () => {
      localStorage.setItem(REVIEW_KEY, weekly!.at);
      setSeen(weekly!.at);
    },
  ];
}

interface BodyProps {
  model: Model;
  overview: OverviewResponse;
  money: ReturnType<typeof moneyFormat>;
  onSave: (settings: Settings) => Promise<string | null>;
}

function Body({ model, overview, money, onSave }: BodyProps): ReactNode {
  const view = useView();
  const period = useMemo(() => periodOf(view, model.span), [view.s, view.tab, view.n, view.r, model]);
  const slots = useMemo(() => slotsOf(period), [period]);
  const flows = useMemo(() => applyFilters(model.flows, { accounts: view.xa, categories: view.xc }), [model, view.xa.join(), view.xc.join()]);
  const inside = useMemo(() => inPeriod(flows, period), [flows, period]);
  const props = { model, view, money, period, month: monthOf(period.to), slots, flows, inside };

  const content = useRef<HTMLDivElement>(null);
  usePageStart(view.s);

  // Al cambiar de sección o de nivel, el teclado y los lectores de pantalla siguen en el título nuevo.
  const place = [view.s, view.l, view.g, view.c, view.p, view.o].join();
  const previous = useRef(place);
  useEffect(() => {
    if (previous.current === place) return;
    previous.current = place;
    const title = document.querySelector('h1');
    title?.setAttribute('tabindex', '-1');
    title?.focus({ preventScroll: true });
  }, [place]);

  if (view.s === 'ajustes') {
    return (
      <>
        <Tabs label={tr('Apartados de Ajustes', 'Settings pages')} tabs={settingsTabs(view)} />
        <div key={view.tab} className="under-tabs appear">
          {view.tab === '' && <Historial syncedAt={overview.sync.syncedAt!} money={money} />}
          {view.tab === 'mov' && <Registro overview={overview} context={props} />}
          {view.tab === 'own' && <Ajustes model={model} onSave={onSave} />}
        </div>
      </>
    );
  }
  return (
    <>
      <FilterBar context={props} />
      {view.s === 'gastos' && <Tabs label={tr('Formas de ver los gastos', 'Ways to see spending')} tabs={spendingTabs(view)} />}
      {view.s === 'patrimonio' && <Tabs label={tr('Formas de ver el patrimonio', 'Ways to see net worth')} tabs={worthTabs(view)} />}
      {/* Con otra clave, lo nuevo aparece poco a poco y en su sitio (INT-24). */}
      <div key={`${view.s} ${view.tab}`} ref={content} className="content appear">
        {view.s === 'resumen' && <Resumen {...props} />}
        {view.s === 'gastos' && <Gastos {...props} />}
        {view.s === 'flujo' && <Flujo {...props} />}
        {view.s === 'patrimonio' && <Patrimonio {...props} overview={overview} onSave={onSave} />}
        {view.s === 'movimientos' && <Movimientos {...props} />}
      </div>
      <Panel {...props} content={content} syncedAt={overview.sync.syncedAt!} />
    </>
  );
}

// Cada sección empieza arriba. En el móvil, con la fecha arriba del todo: los filtros quedan por encima y aparecen al subir (INT-28).
function usePageStart(section: string): void {
  const narrow = useNarrow();
  const shown = useRef('');
  useLayoutEffect(() => {
    const start = narrow ? pageStart() : 0;
    // Con poco contenido no se podría bajar hasta la fecha: la página mide siempre una pantalla más lo escondido.
    document.querySelector('main')!.style.minHeight = start === 0 ? '' : `calc(100lvh + ${start}px)`;
    // Si solo cambia el ancho, se recoloca lo justo para que los filtros sigan escondidos.
    if (shown.current !== section || window.scrollY < start) window.scrollTo(0, start);
    shown.current = section;
  }, [section, narrow]);
}

const settingsTabs = (view: View) =>
  SETTINGS_TABS.map((tab) => ({ name: SETTINGS_NAMES[tab], href: linkTo(view, { ...LOCAL, tab }), current: view.tab === tab }));

// Cuánto hace de los últimos datos (ACT-2). Solo cambia el texto: no pide nada.
function Age({ syncedAt }: { syncedAt: string }) {
  const [now, setNow] = useState(Date.now);
  useEffect(() => {
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 30_000);
    return () => clearInterval(timer);
  }, [syncedAt]);
  return <span title={dateTime(syncedAt)}>{tr('Actualizado', 'Updated')} {agoText(syncedAt, now)}</span>;
}

function AppearanceButton() {
  const appearance = useAppearance();
  const label = `${tr('Aspecto', 'Appearance')}: ${APPEARANCE_NAMES[appearance].toLowerCase()}`;
  return (
    <button type="button" className="round" aria-label={label} title={label} onClick={() => setAppearance(APPEARANCES[(APPEARANCES.indexOf(appearance) + 1) % APPEARANCES.length]!)}>
      <Icon path={APPEARANCE_ICONS[appearance]} />
    </button>
  );
}

// Se recuerda solo en este dispositivo.
function useHiddenAmounts(): [boolean, (hidden: boolean) => void] {
  const [hidden, setHidden] = useState(() => localStorage.getItem(HIDE_KEY) === '1');
  return [
    hidden,
    (next) => {
      localStorage.setItem(HIDE_KEY, next ? '1' : '0');
      setHidden(next);
    },
  ];
}

createRoot(document.getElementById('root')!).render(<App />);
