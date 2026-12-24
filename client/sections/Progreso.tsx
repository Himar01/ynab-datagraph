// Cómo sube o baja cada mes el disponible de las categorías que se siguen (PAT-5 a PAT-7).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { PointerEvent } from 'react';

import type { Settings } from '../../server/settings.ts';
import { tr } from '../../server/language.ts';
import { averageChange, followedCategories, planCategories, progressOf, sum } from '../calc.ts';
import type { Model, Step } from '../calc.ts';
import type { Level } from '../detail.ts';
import { longMonth, monthName, plural, shortMonth } from '../format.ts';
import type { Money } from '../format.ts';
import { Title, isSame } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { addMonths, monthsIn, wholeMonths } from '../period.ts';
import { categoryList } from '../pick.ts';
import type { Marked } from '../pick.ts';
import { PickMenu } from '../PickMenu.tsx';
import { Segmented } from '../pieces.tsx';
import type { View } from '../state.ts';
import { go, isOpen, openDetail } from '../useView.ts';

// Con menos no se ve la evolución.
const FEWEST = 6;
// Con más, las columnas no se estrechan: el dibujo se desplaza.
const FIT = 12;
// Parte de la altura que ocupa el dibujo: el resto es para los importes.
const HEIGHT = 84;

function monthsShown({ model, period }: SectionProps): string[] {
  const chosen = monthsIn(period).filter((month) => month <= model.current);
  const from = addMonths(chosen.at(-1)!, 1 - FEWEST);
  return chosen.length >= FEWEST ? chosen : model.months.filter((month) => month >= from && month <= chosen.at(-1)!);
}

export function Progreso(props: SectionProps & { onSave: (settings: Settings) => Promise<string | null> }) {
  const { model, view, money, period, onSave } = props;
  const [problem, setProblem] = useState<string | null>(null);
  // Lo elegido se ve al momento; guardarlo tarda un poco más.
  const [follow, setFollow] = useState(model.settings.follow);
  useEffect(() => setFollow(model.settings.follow), [model.settings.follow]);
  const followed = useMemo(() => followedCategories({ ...model, settings: { ...model.settings, follow } }), [model, follow]);
  const choices = useMemo(() => planCategories(model), [model]);
  const pickable = useMemo(() => {
    const groups = new Map(choices.map((item) => [item.groupId, { id: item.groupId, name: item.groupName }]));
    return categoryList(model, [...groups.values()], choices.map((item) => ({ id: item.categoryId, name: item.categoryName, groupId: item.groupId })));
  }, [model, choices]);
  const months = useMemo(() => monthsShown(props), [model, period]);
  const list = useMemo(
    () =>
      followed
        .map((id) => ({ id, name: choices.find((item) => item.categoryId === id)!.categoryName, steps: progressOf(model, id, months) }))
        .sort((a, b) => b.steps.at(-1)!.available - a.steps.at(-1)!.available),
    [model, followed, choices, months],
  );

  async function choose(marked: Marked) {
    // Sin cambios no se guarda nada: las cuatro de partida siguen siendo las que más tengan cada día.
    if (marked.size === followed.length && followed.every((id) => marked.has(id))) return;
    const next = [...marked];
    setFollow(next);
    const reason = await onSave({ ...model.settings, follow: next });
    setProblem(reason && `${tr('No se ha podido guardar', 'Could not save')}: ${reason}`);
  }

  const month = months.at(-1)!;
  const change = sum(list.map((item) => item.steps.at(-1)!.change));
  const available = sum(list.map((item) => item.steps.at(-1)!.available));
  const asTotal = view.v === 'total';
  return (
    <>
      <Title
        note={
          list.length === 0 ? (
            tr('Elige qué categorías quieres seguir.', 'Choose which categories you want to follow.')
          ) : (
            <>
              {tr('Tienes', 'You have')} {money.short(available)} {tr('disponibles en', 'available in')} {plural(list.length, tr('categoría', 'category'), tr('categorías', 'categories'))}.
              {monthsIn(period).length < months.length && tr(` Con menos de ${FEWEST} meses elegidos se enseñan ${months.length}, para que se vea la evolución.`, ` With fewer than ${FEWEST} months chosen, ${months.length} are shown so you can see the trend.`)}
              {(view.xa.length > 0 || view.xc.length > 0) && tr(' Los filtros no afectan al disponible.', ' Filters do not affect what is available.')}
            </>
          )
        }
      >
        {list.length === 0
          ? tr('Todavía no hay categorías con disponible', 'No categories with money available yet')
          : isSame(change)
            ? `${tr('Igual que al empezar', 'Same as at the start of')} ${monthName(month)}`
            : `${change > 0 ? tr('Han subido', 'Up') : tr('Han bajado', 'Down')} ${money.short(Math.abs(change))} ${tr('en', 'in')} ${monthName(month)}`}
      </Title>
      <div className="controls">
        <div className="choices">
          <Segmented
            label={tr('Mostrar', 'Show')}
            options={[{ value: '', text: tr('Mes a mes', 'Month by month') }, { value: 'total', text: 'Total' }]}
            value={asTotal ? 'total' : ''}
            onChange={(v) => go({ v })}
          />
          <PickMenu
            title={tr('Elegir categorías', 'Choose categories')}
            noun={tr('categoría', 'category')}
            searchable
            parts={pickable}
            marked={new Set(followed)}
            note={tr('Se guardan para todos tus dispositivos.', 'They are saved for all your devices.')}
            whenNone={tr('Sin ninguna, salen las cuatro con más disponible', 'With none, the four with the most available are shown')}
            onDone={choose}
          />
        </div>
      </div>
      {problem && <p className="bad" role="alert">{problem}</p>}
      <p className="muted chart-note">
        {asTotal ? tr('Cada barra es lo disponible al acabar el mes.', 'Each bar is what was available at the end of the month.') : tr('Cada escalón sube o baja desde donde quedó el mes anterior.', 'Each step goes up or down from where the month before ended.')} {tr('Pulsa un mes para ver por qué cambió.', 'Select a month to see why it changed.')}
        {month === model.current && tr(' El rayado es el mes en curso.', ' The striped one is the current month.')}
        {months.length > FIT && tr(' Si no caben todos los meses, desliza hacia los lados.', ' If the months do not all fit, swipe sideways.')}
      </p>
      <div className="progress">
        {list.map((item) => <Category key={item.id} {...item} asTotal={asTotal} model={model} view={view} money={money} />)}
      </div>
    </>
  );
}

const tone = (amount: number): string => (isSame(amount) ? 'muted' : amount < 0 ? 'bad' : 'good');

function Category({ id, name, steps, asTotal, model, view, money }: { id: string; name: string; steps: Step[]; asTotal: boolean; model: Model; view: View; money: Money }) {
  const last = steps.at(-1)!;
  const grown = last.available - steps[0]!.from;
  const mean = averageChange(model, steps);
  // Encima de cada escalón no cabe el símbolo de la moneda.
  const brief = (amount: number): string => money.signed(amount).replace(/[^\d.,+•-]/g, '');

  // En la escalera el suelo es el punto más bajo de estos meses, no el cero: importa el tamaño de cada escalón.
  const levels = asTotal ? [0, ...steps.map((step) => step.available)] : steps.flatMap((step) => [step.from, step.available]);
  const low = Math.min(...levels);
  const height = Math.max(...levels) - low;
  // Si nunca cambia, va a media altura.
  const at = (amount: number): number => (height === 0 ? HEIGHT / 2 : ((amount - low) / height) * HEIGHT);
  const level: Level = { kind: 'plan', id };
  const long = steps.length > FIT;
  const { box, spot, hide, follow, ...pointer } = useSpot();
  const strip = useStrip(steps);

  return (
    <article>
      <h2>{name}</h2>
      <b className="amount">{money.short(last.available)}</b>
      <p>
        <span className={tone(last.change)}>
          {money.signed(last.change)} {tr('en', 'in')} {monthName(last.month)}
        </span>{' '}
        <span className="muted">
          · {money.signed(grown)} {tr('en', 'in')} {plural(steps.length, tr('mes', 'month'), tr('meses', 'months'))}
          {mean !== null && tr(` · media ${money.signed(mean)} al mes`, ` · average ${money.signed(mean)} a month`)}
        </span>
      </p>
      <div ref={box} className="stairs-box" {...pointer}>
        {spot && steps[spot.index] && <Hint step={steps[spot.index]!} spot={spot} ongoing={steps[spot.index]!.month === model.current} money={money} />}
        <div ref={strip} className={long ? 'stairs long' : 'stairs'} onScroll={follow}>
          {steps.map((step, index) => {
            const start = asTotal ? 0 : step.from;
            const [bottom, top] = [at(Math.min(start, step.available)), at(Math.max(start, step.available))];
            const scope = wholeMonths(step.month);
            const kind = step.available < start ? 'down' : step.available === start ? 'flat' : '';
            // En el móvil no caben todas las etiquetas: una sí y otra no.
            const far = (steps.length - 1 - index) % 2 === 0 || steps.length <= FEWEST || long ? '' : 'far';
            return (
              <button
                key={step.month}
                type="button"
                className={spot?.index === index ? 'seen' : undefined}
                aria-expanded={isOpen(view, [level], scope)}
                aria-label={`${longMonth(step.month)}: ${money.short(step.available)} ${tr('disponibles, cambio', 'available, change')} ${money.signed(step.change)}`}
                onClick={() => {
                  hide();
                  openDetail([level], scope);
                }}
              >
                <i className={step.month === model.current ? `${kind} ongoing` : kind} style={{ bottom: `${bottom}%`, height: `${top - bottom}%` }} />
                {!asTotal && index < steps.length - 1 && <u style={{ bottom: `${at(step.available)}%` }} />}
                <em className={`${far} ${step.change < 0 ? 'bad' : ''}`} style={{ bottom: `${top}%` }}>{brief(step.change)}</em>
                <small className={far}>{shortMonth(step.month)}</small>
              </button>
            );
          })}
        </div>
      </div>
    </article>
  );
}

// ---------- Desplazamiento, con muchos meses ----------

// Empieza por los meses más recientes, y los bordes se difuminan si hay más hacia ese lado.
function useStrip(steps: Step[]) {
  const strip = useRef<HTMLDivElement>(null);
  const shown = steps.map((step) => step.month).join();
  useLayoutEffect(() => {
    const element = strip.current!;
    let atEnd = true;
    const fade = () => {
      const left = element.scrollWidth - element.clientWidth - element.scrollLeft;
      atEnd = left <= 1;
      element.style.setProperty('--before', element.scrollLeft > 1 ? '2rem' : '0rem');
      element.style.setProperty('--after', atEnd ? '0rem' : '2rem');
    };
    // También al cambiar de tamaño, por ejemplo al girar el móvil.
    const fit = () => {
      if (atEnd) element.scrollLeft = element.scrollWidth;
      fade();
    };
    fit();
    const observer = new ResizeObserver(fit);
    observer.observe(element);
    element.addEventListener('scroll', fade);
    return () => {
      observer.disconnect();
      element.removeEventListener('scroll', fade);
    };
  }, [shown]);
  return strip;
}

// ---------- Datos del mes por el que se pasa ----------

interface Spot {
  index: number;
  // Centro y mitad del ancho de la columna, dentro del dibujo.
  center: number;
  half: number;
  // Si hay sitio, los datos van al lado de la columna; si no, encima del dibujo.
  side: 'left' | 'right' | 'above';
}

// Ancho del dibujo en el que caben los datos a un lado de cualquier columna.
const ROOMY = 460;

// Mes que está bajo el cursor o el dedo. Con el dedo se queda puesto hasta tocar en otro sitio o mover la página.
function useSpot() {
  const box = useRef<HTMLDivElement>(null);
  const [spot, setSpot] = useState<Spot | null>(null);
  const hide = () => setSpot(null);

  useEffect(() => {
    if (spot === null) return;
    const outside = (event: Event) => {
      if (!box.current!.contains(event.target as Node)) hide();
    };
    document.addEventListener('pointerdown', outside);
    document.addEventListener('scroll', hide);
    return () => {
      document.removeEventListener('pointerdown', outside);
      document.removeEventListener('scroll', hide);
    };
  }, [spot === null]);

  const place = (isIt: (column: DOMRect, index: number) => boolean) => {
    const area = box.current!.getBoundingClientRect();
    const columns = [...box.current!.querySelectorAll('button')].map((column) => column.getBoundingClientRect());
    const index = columns.findIndex(isIt);
    if (index < 0) return;
    const { left, width } = columns[index]!;
    const center = left - area.left + width / 2;
    // Se ha ido por un lado al desplazar.
    if (center < 0 || center > area.width) return hide();
    setSpot({ index, center, half: width / 2, side: area.width < ROOMY ? 'above' : center < area.width / 2 ? 'right' : 'left' });
  };
  const find = ({ clientX }: PointerEvent) => place(({ left, right }) => clientX >= left && clientX < right);
  return {
    box,
    spot,
    hide,
    onPointerDown: find,
    onPointerMove: find,
    onPointerLeave: (event: PointerEvent) => event.pointerType === 'mouse' && hide(),
    // Al desplazar el dibujo, los datos van con su mes.
    follow: () => spot && place((_, index) => index === spot.index),
  };
}

function Hint({ step, spot: { center, half, side }, ongoing, money }: { step: Step; spot: Spot; ongoing: boolean; money: Money }) {
  const left = side === 'above' ? `clamp(0px, ${center}px - 6.5rem, 100% - 13rem)` : side === 'right' ? center + half + 6 : `calc(${center - half - 6}px - 13rem)`;
  return (
    <div className={`hint tooltip ${side === 'above' ? 'above' : ''}`} style={{ left }} aria-hidden="true">
      <p>{longMonth(step.month)}{ongoing && tr(', en curso', ', in progress')}</p>
      <dl>
        <dt>{step.assigned < 0 ? tr('Quitado', 'Taken out') : tr('Asignado', 'Assigned')}</dt>
        <dd>{money.signed(step.assigned)}</dd>
        <dt>{step.spent < 0 ? tr('Entrado', 'Came in') : tr('Gastado', 'Spent')}</dt>
        <dd>{money.signed(0 - step.spent)}</dd>
        <dt>{tr('Cambio del mes', 'Change this month')}</dt>
        <dd className={tone(step.change)}>{money.signed(step.change)}</dd>
        <dt>{tr('Total disponible', 'Total available')}</dt>
        <dd>{money.short(step.available)}</dd>
      </dl>
    </div>
  );
}
