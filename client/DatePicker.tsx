// Selector de fechas: flechas, atajos y calendario por meses o por días (INT-15 e INT-16).

import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent, PointerEvent, ReactNode } from 'react';

import { LOCALE, tr } from '../server/language.ts';

import { longDate, longMonth, periodText, plural } from './format.ts';
import { Arrow, Segmented } from './pieces.tsx';
import { LENGTHS, addDays, addMonths, daysIn, daysInMonth, isWhole, monthOf, samePeriod, stepPeriod, wholeMonths, wholeYear } from './period.ts';
import type { Period } from './period.ts';

const LENGTH_NAMES: Record<number, string> = { 1: '1m', 3: '3m', 6: '6m', 12: tr('1a', '1y'), 24: tr('2a', '2y'), 0: tr('Todo', 'All') };
const LENGTH_LABELS: Record<number, string> = { 1: tr('1 mes', '1 month'), 3: tr('3 meses', '3 months'), 6: tr('6 meses', '6 months'), 12: tr('1 año', '1 year'), 24: tr('2 años', '2 years'), 0: tr('Todo el histórico', 'Everything') };

interface PickerProps {
  period: Period;
  // Todo lo que hay: del primer mes con datos al final del actual.
  span: Period;
  today: string;
  onChange: (period: Period) => void;
}

// `length` es el atajo elegido, o -1 si las fechas salen del calendario.
export const LengthFilter = ({ length, onChange }: { length: number; onChange: (length: number) => void }) => (
  <Segmented
    label={tr('Periodo', 'Period')}
    options={LENGTHS.map((value) => ({ value, text: LENGTH_NAMES[value]!, label: LENGTH_LABELS[value]! }))}
    value={length}
    onChange={onChange}
  />
);

export function DateFilter(picker: PickerProps) {
  const { period, span, today, onChange } = picker;
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  const button = useRef<HTMLButtonElement>(null);
  const close = () => {
    setOpen(false);
    button.current!.focus({ preventScroll: true });
  };
  const escape = (event: KeyboardEvent) => {
    if (event.key !== 'Escape' || !open) return;
    // Esc cierra solo lo de encima: el panel sigue abierto.
    event.preventDefault();
    close();
  };
  useEffect(() => {
    if (!open) return;
    const outside = (event: Event) => {
      if (!box.current!.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);

  return (
    <div className="dates" ref={box} onKeyDown={escape}>
      <div className="stepper">
        <button type="button" aria-label={tr('Periodo anterior', 'Previous period')} disabled={period.from <= span.from} onClick={() => onChange(stepPeriod(period, -1, span, today))}>
          <Arrow back />
        </button>
        <button ref={button} type="button" className="now" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16v14H4zM4 10h16M8 3v4M16 3v4" />
          </svg>
          <span aria-live="polite">{periodText(period)}</span>
        </button>
        <button type="button" aria-label={tr('Periodo siguiente', 'Next period')} disabled={period.to >= (isWhole(period) ? span.to : today)} onClick={() => onChange(stepPeriod(period, 1, span, today))}>
          <Arrow />
        </button>
      </div>
      {open && (
        <>
          <div className="shade" onClick={close} />
          <Picker
            {...picker}
            onChange={(next) => {
              onChange(next);
              close();
            }}
          />
        </>
      )}
    </div>
  );
}

const MONTH_NAMES = Array.from({ length: 12 }, (_, index) => new Date(2026, index, 1).toLocaleDateString(LOCALE, { month: 'short' }));
const WEEK_LETTERS = tr(['L', 'M', 'X', 'J', 'V', 'S', 'D'], ['M', 'T', 'W', 'T', 'F', 'S', 'S']);
const two = (value: number): string => String(value).padStart(2, '0');

function Picker({ period, span, today, onChange }: PickerProps) {
  const [first, current] = [monthOf(span.from), monthOf(span.to)];
  const [byDays, setByDays] = useState(!isWhole(period));
  // Lo último que se ve: a la derecha en el ordenador, y lo único en el móvil.
  const [at, setAt] = useState(monthOf(period.to));
  const [start, setStart] = useState<string | null>(null);
  const [end, setEnd] = useState('');
  const box = useRef<HTMLDivElement>(null);
  // El foco va al mes o día elegido, para poder seguir con las flechas del teclado.
  useEffect(() => (box.current!.querySelector<HTMLElement>('.edge.last:enabled') ?? box.current!).focus({ preventScroll: true }), []);

  const toPeriod = (a: string, b: string): Period => (byDays ? { from: a, to: b } : wholeMonths(a, b));
  const chosen = start === null ? period : toPeriod(...([start, end].sort() as [string, string]));
  const [from, to] = byDays ? [chosen.from, chosen.to] : [monthOf(chosen.from), monthOf(chosen.to)];
  const last = byDays ? today : current;

  const pick = (id: string) => {
    if (start === null) {
      setStart(id);
      setEnd(id);
    } else {
      // Si el final es anterior al inicio, se intercambian.
      onChange(toPeriod(...([start, id].sort() as [string, string])));
    }
  };
  const hover = (event: PointerEvent, id: string) => {
    if (start !== null && event.pointerType !== 'touch') setEnd(id);
  };
  const move = (event: KeyboardEvent) => {
    const id = (event.target as HTMLElement).dataset.id;
    const step = { ArrowLeft: -1, ArrowRight: 1, ArrowUp: byDays ? -7 : -3, ArrowDown: byDays ? 7 : 3 }[event.key];
    if (id === undefined || step === undefined) return;
    event.preventDefault();
    const next = byDays ? addDays(id, step) : addMonths(id, step);
    if (next < (byDays ? span.from : first) || next > last) return;
    if (start !== null) setEnd(next);
    // Si no está a la vista, se cambia de hoja antes de ir a él.
    const focus = () => [...box.current!.querySelectorAll<HTMLElement>(`[data-id="${next}"]`)].find((cell) => cell.offsetParent !== null)?.focus();
    if (box.current!.querySelector(`[data-id="${next}"]`)) focus();
    else {
      setAt(monthOf(next));
      setTimeout(focus);
    }
  };

  const cell = (id: string, text: string, label: string, column?: number) => {
    const inside = id >= from && id <= to;
    const state = [inside && 'in', id === from && 'edge first', id === to && 'edge last', id === last && 'today'].filter(Boolean).join(' ');
    return (
      <button
        key={id}
        type="button"
        data-id={id}
        className={state}
        style={{ gridColumnStart: column }}
        aria-label={label}
        aria-pressed={inside}
        disabled={id > last || id < (byDays ? span.from : first)}
        onClick={() => pick(id)}
        onPointerEnter={(event) => hover(event, id)}
      >
        {text}
      </button>
    );
  };

  const turn = (direction: 1 | -1, only = '') => {
    const next = byDays ? addMonths(at, direction) : `${Number(at.slice(0, 4)) + direction}-12`;
    const label = tr(`${byDays ? 'Mes' : 'Año'} ${direction < 0 ? 'anterior' : 'siguiente'}`, `${direction < 0 ? 'Previous' : 'Next'} ${byDays ? 'month' : 'year'}`);
    const off = byDays ? next < first || next > current : next < first || next.slice(0, 4) > current.slice(0, 4);
    return (
      <button type="button" className={only} aria-label={label} disabled={off} onClick={() => setAt(next > current ? current : next)}>
        <Arrow back={direction < 0} />
      </button>
    );
  };
  const sheet = (name: string, right: boolean, cells: ReactNode, title: ReactNode = <span>{name}</span>) => (
    <div key={name} className={right ? undefined : 'only-wide'}>
      <div className="picker-name">
        {right ? turn(-1, 'only-narrow') : turn(-1)}
        {title}
        {right && turn(1)}
      </div>
      {cells}
    </div>
  );
  const year = (name: string, right: boolean) => {
    const whole = wholeYear(name, span);
    return sheet(
      name,
      right,
      <div className="cells months">{MONTH_NAMES.map((text, index) => cell(`${name}-${two(index + 1)}`, text, longMonth(`${name}-${two(index + 1)}`)))}</div>,
      // El nombre elige el año entero (INT-29).
      <button type="button" className="whole" aria-label={tr(`Todo ${name}`, `All of ${name}`)} aria-pressed={whole !== null && samePeriod(whole, chosen)} disabled={whole === null} onClick={() => onChange(whole!)}>
        {name}
      </button>,
    );
  };
  const month = (id: string, right: boolean) => {
    // Lunes es 0.
    const offset = (new Date(`${id}-01T00:00:00Z`).getUTCDay() + 6) % 7;
    return sheet(longMonth(id), right, (
      <div className="cells days">
        {WEEK_LETTERS.map((letter, index) => <span key={index} className="weekday" aria-hidden="true">{letter}</span>)}
        {Array.from({ length: daysInMonth(id) }, (_, index) => {
          const day = `${id}-${two(index + 1)}`;
          return cell(day, String(index + 1), longDate(day), index === 0 ? offset + 1 : undefined);
        })}
      </div>
    ));
  };

  return (
    <div ref={box} className="picker" role="dialog" aria-label={tr('Elegir fechas', 'Choose dates')} tabIndex={-1} onKeyDown={move}>
      <div className="picker-top">
        <Segmented
          label={tr('Precisión', 'Precision')}
          options={[{ value: 0, text: tr('Meses', 'Months') }, { value: 1, text: tr('Días', 'Days') }]}
          value={byDays ? 1 : 0}
          onChange={(value) => {
            setByDays(value === 1);
            setStart(null);
          }}
        />
        <button type="button" onClick={() => onChange(wholeYear(current.slice(0, 4), span)!)}>{tr('Este año', 'This year')}</button>
      </div>
      <div className="picker-body">
        {byDays ? [month(addMonths(at, -1), false), month(at, true)] : [year(String(Number(at.slice(0, 4)) - 1), false), year(at.slice(0, 4), true)]}
      </div>
      <div className="picker-foot">
        <span>
          <b>{periodText(chosen)}</b> {byDays && <small>{plural(daysIn(chosen), tr('día', 'day'), tr('días', 'days'))}</small>}
        </span>
        <small role="status">{start !== null ? tr('Pulsa el final', 'Pick the end') : byDays ? tr('Pulsa el inicio', 'Pick the start') : tr('Pulsa el inicio o un año', 'Pick the start or a year')}</small>
      </div>
    </div>
  );
}
