// Cómo sube o baja cada mes el disponible de las categorías que se siguen (PAT-5 a PAT-7).

import { useEffect, useMemo, useState } from 'react';

import type { Settings } from '../../server/settings.ts';
import { averageChange, byClass, followedCategories, planCategories, progressOf, sum, toggle } from '../calc.ts';
import type { Model, Step } from '../calc.ts';
import type { Level } from '../detail.ts';
import { longMonth, monthName, plural, shortMonth } from '../format.ts';
import type { Money } from '../format.ts';
import { Check, Menu, MenuPart, Title, isSame } from '../parts.tsx';
import type { SectionProps } from '../parts.tsx';
import { addMonths, monthsIn, wholeMonths } from '../period.ts';
import { Segmented } from '../pieces.tsx';
import type { View } from '../state.ts';
import { go, isOpen, openDetail } from '../useView.ts';

// Con menos no se ve la evolución y con más no caben.
const [FEWEST, MOST] = [6, 18];
// Con más columnas no cabe el importe encima de cada una.
const WITH_AMOUNTS = 12;
// Parte de la altura que ocupa el dibujo: el resto es para los importes.
const HEIGHT = 84;

function monthsShown({ model, period }: SectionProps): string[] {
  const chosen = monthsIn(period).filter((month) => month <= model.current).slice(-MOST);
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
  const months = useMemo(() => monthsShown(props), [model, period]);
  const list = useMemo(
    () =>
      followed
        .map((id) => ({ id, name: choices.find((item) => item.categoryId === id)!.categoryName, steps: progressOf(model, id, months) }))
        .sort((a, b) => b.steps.at(-1)!.available - a.steps.at(-1)!.available),
    [model, followed, choices, months],
  );

  async function choose(id: string) {
    const next = toggle(followed, id);
    setFollow(next);
    const reason = await onSave({ ...model.settings, follow: next });
    setProblem(reason && `No se ha podido guardar: ${reason}`);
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
            'Elige qué categorías quieres seguir.'
          ) : (
            <>
              Tienes {money.short(available)} disponibles en {plural(list.length, 'categoría', 'categorías')}.
              {monthsIn(period).length < months.length && ` Con menos de ${FEWEST} meses elegidos se enseñan ${months.length}, para que se vea la evolución.`}
              {monthsIn(period).length > MOST && ` Se enseñan los últimos ${MOST} meses.`}
              {(view.xa.length > 0 || view.xc.length > 0) && ' Los filtros no afectan al disponible.'}
            </>
          )
        }
      >
        {list.length === 0
          ? 'Todavía no hay categorías con disponible'
          : isSame(change)
            ? `Igual que al empezar ${monthName(month)}`
            : `${change > 0 ? 'Han subido' : 'Han bajado'} ${money.short(Math.abs(change))} en ${monthName(month)}`}
      </Title>
      <div className="controls">
        <div className="choices">
          <Segmented
            label="Mostrar"
            options={[{ value: '', text: 'Mes a mes' }, { value: 'total', text: 'Total' }]}
            value={asTotal ? 'total' : ''}
            onChange={(v) => go({ v })}
          />
          <Menu title="Elegir categorías">
            <p className="muted menu-note">Se guardan para todos tus dispositivos. Sin marcar ninguna, salen las cuatro con más disponible.</p>
            {byClass(model, choices, (item) => item.groupId).map((part) => (
              <MenuPart key={part.id} name={part.name}>
                {part.items.map((item, index) => (
                  <div key={item.categoryId}>
                    {item.groupId !== part.items[index - 1]?.groupId && <b className="menu-heading group">{item.groupName}</b>}
                    <Check checked={followed.includes(item.categoryId)} onChange={() => choose(item.categoryId)}>{item.categoryName}</Check>
                  </div>
                ))}
              </MenuPart>
            ))}
          </Menu>
        </div>
      </div>
      {problem && <p className="bad" role="alert">{problem}</p>}
      <p className="muted chart-note">
        {asTotal ? 'Cada barra es lo disponible al acabar el mes.' : 'Cada escalón sube o baja desde donde quedó el mes anterior.'} Pulsa un mes para ver por qué cambió.
        {month === model.current && ' El rayado es el mes en curso.'}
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

  return (
    <article>
      <h2>{name}</h2>
      <b className="amount">{money.short(last.available)}</b>
      <p>
        <span className={tone(last.change)}>
          {money.signed(last.change)} en {monthName(last.month)}
        </span>{' '}
        <span className="muted">
          · {money.signed(grown)} en {plural(steps.length, 'mes', 'meses')}
          {mean !== null && ` · media ${money.signed(mean)} al mes`}
        </span>
      </p>
      <div className="stairs">
        {steps.map((step, index) => {
          const start = asTotal ? 0 : step.from;
          const [bottom, top] = [at(Math.min(start, step.available)), at(Math.max(start, step.available))];
          const scope = wholeMonths(step.month);
          const kind = step.available < start ? 'down' : step.available === start ? 'flat' : '';
          // En el móvil no caben todas las etiquetas: una sí y otra no.
          const far = (steps.length - 1 - index) % 2 === 0 || steps.length <= FEWEST ? '' : steps.length > WITH_AMOUNTS ? 'off' : 'far';
          return (
            <button
              key={step.month}
              type="button"
              aria-expanded={isOpen(view, [level], scope)}
              aria-label={`${longMonth(step.month)}: ${money.short(step.available)} disponibles, cambio ${money.signed(step.change)}`}
              title={`${longMonth(step.month)}: ${money.short(step.available)}`}
              onClick={() => openDetail([level], scope)}
            >
              <i className={step.month === model.current ? `${kind} ongoing` : kind} style={{ bottom: `${bottom}%`, height: `${top - bottom}%` }} />
              {!asTotal && index < steps.length - 1 && <u style={{ bottom: `${at(step.available)}%` }} />}
              {steps.length <= WITH_AMOUNTS && <em className={`${far} ${step.change < 0 ? 'bad' : ''}`} style={{ bottom: `${top}%` }}>{brief(step.change)}</em>}
              <small className={far}>{shortMonth(step.month)}</small>
            </button>
          );
        })}
      </div>
    </article>
  );
}
