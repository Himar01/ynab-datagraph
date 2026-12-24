// Menú con una lista de casillas. Se elige con calma: nada cambia hasta pulsar «Hecho» (INT-25 a INT-27).

import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { tr } from '../server/language.ts';

import { allItems, itemsOf, markAll, searchList, stateOf, toggleMarks } from './pick.ts';
import type { Marked, PickItem, PickPart } from './pick.ts';
import { Check } from './pieces.tsx';
import { hasMouse, useNarrow } from './theme.ts';

interface PickMenuProps {
  title: string;
  // En singular y en el idioma de la app: «cuenta» o «categoría».
  noun: string;
  parts: PickPart[];
  marked: Marked;
  onDone: (marked: Set<string>) => void;
  searchable?: boolean;
  note?: string;
  // Qué pasa sin marcar ninguna. Si no se dice, hace falta al menos una.
  whenNone?: string;
}

export function PickMenu({ title, onDone, ...list }: PickMenuProps) {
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
    <div className="menu" ref={box} onKeyDown={escape}>
      <button ref={button} type="button" aria-haspopup="dialog" aria-expanded={open} onClick={() => setOpen(!open)}>
        {title}
      </button>
      {open && (
        <>
          <div className="shade" onClick={close} />
          <PickList
            {...list}
            title={title}
            onCancel={close}
            onDone={(marked) => {
              close();
              onDone(marked);
            }}
          />
        </>
      )}
    </div>
  );
}

// Separación con el borde de la ventana, y alto con el que la lista ya se usa bien.
const EDGE = 16;
const GOOD_HEIGHT = 320;

function PickList({ title, noun, parts, marked: start, onDone, onCancel, searchable = false, note, whenNone }: PickMenuProps & { onCancel: () => void }) {
  const [marked, setMarked] = useState(start);
  const [query, setQuery] = useState('');
  const box = useRef<HTMLDivElement>(null);
  const narrow = useNarrow();
  const shown = useMemo(() => searchList(parts, query), [parts, query]);
  // Al buscar se ven solo algunas, pero la casilla de un grupo o de una clase sigue siendo la de todo lo suyo.
  const inClass = useMemo(() => new Map(parts.map((part) => [part.id, itemsOf(part)])), [parts]);
  const inGroup = useMemo(() => new Map(parts.flatMap((part) => part.groups.map((group) => [group.id, group.items]))), [parts]);

  // Con el dedo no se abre el teclado hasta que se toca el buscador.
  useEffect(() => ((hasMouse() && box.current!.querySelector<HTMLElement>('input')) || box.current!).focus({ preventScroll: true }), []);

  // Bajo su botón, sin salirse de la ventana: se corre a la izquierda lo justo y, si queda poco alto, también hacia arriba.
  useLayoutEffect(() => {
    if (narrow) return;
    const { style, offsetWidth, offsetTop, parentElement } = box.current!;
    const button = parentElement!.getBoundingClientRect();
    style.left = `${Math.min(0, document.documentElement.clientWidth - EDGE - button.left - offsetWidth)}px`;
    const room = Math.round(innerHeight - button.top - offsetTop - EDGE);
    const height = Math.max(room, Math.min(GOOD_HEIGHT, innerHeight - 2 * EDGE));
    style.maxHeight = `min(${height}px, 44rem)`;
    if (height > room) style.top = `${offsetTop - (height - room)}px`;
    return () => {
      style.left = style.top = style.maxHeight = '';
    };
  }, [narrow]);

  // Sin clases, o sin grupos, no se deja su sangría.
  const classed = parts.some((part) => part.name !== '');
  const grouped = parts.some((part) => part.groups.some((group) => group.name !== ''));
  const row = (kind: 'class' | 'group' | 'item', key: string, name: string, items: PickItem[]) => {
    const state = stateOf(marked, items);
    const depth = kind === 'class' ? 0 : Number(classed) + Number(kind === 'item' && grouped);
    return (
      <Check key={key} className={`pick-${kind} depth-${depth}`} checked={state === 'all'} partial={state === 'some'} onChange={() => setMarked(toggleMarks(marked, items))}>
        {name}
      </Check>
    );
  };
  const [count, total] = [marked.size, allItems(parts).length];
  return (
    <div ref={box} className={searchable ? 'pick-box' : 'pick-box short'} role="dialog" aria-label={title} tabIndex={-1}>
      <div className="pick-top">
        <h2 className="only-narrow">{title}</h2>
        {searchable && (
          <input
            type="search"
            value={query}
            placeholder={tr(`Buscar ${noun}`, `Find ${noun}`)}
            aria-label={tr(`Buscar ${noun}`, `Find ${noun}`)}
            enterKeyHint="done"
            maxLength={100}
            onChange={(event) => setQuery(event.target.value)}
            onKeyDown={(event) => event.key === 'Enter' && !hasMouse() && event.currentTarget.blur()}
          />
        )}
        {note && <p className="muted">{note}</p>}
      </div>
      <div className="pick-list">
        {shown.map((part) => (
          <section key={part.id} role="group" aria-label={part.name || undefined}>
            {part.name && row('class', 'class', part.name, inClass.get(part.id)!)}
            {part.groups.map((group) => (
              <div key={group.id} role="group" aria-label={group.name || undefined}>
                {group.name && row('group', 'group', group.name, inGroup.get(group.id)!)}
                {/* «Sin categoría» es a la vez grupo y categoría: basta una fila. */}
                {group.items.map((item) => item.id !== group.id && row('item', item.id, item.name, [item]))}
              </div>
            ))}
          </section>
        ))}
        {shown.length === 0 && <p className="empty">{tr(`Ninguna ${noun} se llama así.`, `No ${noun} has that name.`)}</p>}
      </div>
      <div className="pick-foot">
        <p role="status">{count === 0 ? (whenNone ?? tr(`Marca al menos una ${noun}`, `Select at least one ${noun}`)) : count === total ? tr('Todas marcadas', 'All selected') : tr(`${count} de ${total} marcadas`, `${count} of ${total} selected`)}</p>
        <div>
          <button type="button" className="plain" onClick={() => setMarked(markAll(parts))}>{tr('Marcar todo', 'Select all')}</button>
          <button type="button" className="plain" onClick={() => setMarked(new Set())}>{tr('Quitar todo', 'Clear all')}</button>
          <button type="button" className="cancel" onClick={onCancel}>{tr('Cancelar', 'Cancel')}</button>
          <button type="button" className="strong" disabled={count === 0 && whenNone === undefined} onClick={() => onDone(new Set(marked))}>{tr('Hecho', 'Done')}</button>
        </div>
      </div>
    </div>
  );
}
