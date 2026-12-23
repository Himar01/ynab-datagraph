import { useState } from 'react';

import type { Settings } from '../../server/settings.ts';
import { NONE, byClass, toggle } from '../calc.ts';
import type { Model } from '../calc.ts';
import { Card, MenuPart } from '../parts.tsx';
import { Check, Segmented } from '../pieces.tsx';
import { APPEARANCES, setAppearance, useAppearance } from '../theme.ts';
import type { Appearance } from '../theme.ts';

export const APPEARANCE_NAMES: Record<Appearance, string> = { auto: 'Automático', light: 'Claro', dark: 'Oscuro' };

interface Props {
  model: Model;
  // Devuelve el motivo si no se ha podido guardar.
  onSave: (settings: Settings) => Promise<string | null>;
}

export function Ajustes({ model, onSave }: Props) {
  const { settings } = model;
  const appearance = useAppearance();
  const [message, setMessage] = useState<{ text: string; failed: boolean } | null>(null);
  const [saving, setSaving] = useState(false);
  const [names, setNames] = useState(settings.classNames);
  const letters = [...new Set(model.groups.map((group) => group.classId))].filter((id) => id !== NONE).sort();

  async function save(change: Partial<Settings>) {
    setSaving(true);
    const problem = await onSave({ ...settings, ...change });
    setMessage(problem ? { text: `No se ha podido guardar: ${problem}`, failed: true } : { text: 'Guardado.', failed: false });
    setSaving(false);
  }

  return (
    <>
      <h1>Ajustes</h1>
      <p className="muted lead-small">
        Se guardan en tu servidor y valen para todos tus dispositivos, salvo el aspecto. No cambian nada en YNAB.
      </p>
      <p className={message?.failed ? 'bad' : 'good'} role="status">
        {message?.text ?? ' '}
      </p>
      <div className="cards settings">
        <Card title="Aspecto" note="Se recuerda en cada dispositivo. Automático sigue al del sistema.">
          <Segmented
            label="Aspecto"
            options={APPEARANCES.map((value) => ({ value, text: APPEARANCE_NAMES[value] }))}
            value={appearance}
            onChange={setAppearance}
          />
        </Card>
        <Card title="Qué va aparte del gasto" note="Marca los grupos que no quieres contar como gasto, como ahorros o préstamos. Se verán en su propio apartado. Sin marcar ninguno, todo cuenta como en YNAB.">
          <fieldset disabled={saving}>
            <legend className="sr-only">Grupos aparte del gasto</legend>
            {byClass(model, model.groups.filter((group) => group.id !== NONE), (group) => group.id).map((part) => (
              <MenuPart key={part.id} name={part.name}>
                {part.items.map((group) => (
                  <Check key={group.id} checked={settings.aside.includes(group.id)} onChange={() => save({ aside: toggle(settings.aside, group.id) })}>
                    {group.name}
                  </Check>
                ))}
              </MenuPart>
            ))}
          </fieldset>
        </Card>
        {letters.length > 0 && (
          <Card title="Nombre de cada clase" note="La clase es la letra con la que empieza el grupo. En Gastos puedes ver por clases y entrar en cada una.">
            <form
              onSubmit={(event) => {
                event.preventDefault();
                void save({ classNames: names });
              }}
            >
              {letters.map((letter) => (
                <label key={letter} className="field">
                  <b>{letter}</b>
                  <input
                    type="text"
                    maxLength={40}
                    placeholder={`Clase ${letter}`}
                    value={names[letter] ?? ''}
                    onChange={(event) => setNames({ ...names, [letter]: event.target.value })}
                  />
                </label>
              ))}
              <button type="submit" className="strong" disabled={saving}>
                Guardar nombres
              </button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
