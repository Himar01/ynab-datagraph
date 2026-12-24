import { useState } from 'react';

import type { Settings } from '../../server/settings.ts';
import { tr } from '../../server/language.ts';
import { NONE, byClass, toggle } from '../calc.ts';
import type { Model } from '../calc.ts';
import { Card, MenuPart } from '../parts.tsx';
import { Check, Segmented } from '../pieces.tsx';
import { APPEARANCES, setAppearance, useAppearance } from '../theme.ts';
import type { Appearance } from '../theme.ts';

export const APPEARANCE_NAMES: Record<Appearance, string> = { auto: tr('Automático', 'Automatic'), light: tr('Claro', 'Light'), dark: tr('Oscuro', 'Dark') };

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
    setMessage(problem ? { text: `${tr('No se ha podido guardar', 'Could not save')}: ${problem}`, failed: true } : { text: tr('Guardado.', 'Saved.'), failed: false });
    setSaving(false);
  }

  return (
    <>
      <h1>{tr('Ajustes', 'Settings')}</h1>
      <p className="muted lead-small">
        {tr('Se guardan en tu servidor y valen para todos tus dispositivos, salvo el aspecto. No cambian nada en YNAB.', 'They are saved on your server and apply to all your devices, except the appearance. They change nothing in YNAB.')}
      </p>
      <p className={message?.failed ? 'bad' : 'good'} role="status">
        {message?.text ?? ' '}
      </p>
      <div className="cards settings">
        <Card title={tr('Aspecto', 'Appearance')} note={tr('Se recuerda en cada dispositivo. Automático sigue al del sistema.', 'Remembered on each device. Automatic follows the system.')}>
          <Segmented
            label={tr('Aspecto', 'Appearance')}
            options={APPEARANCES.map((value) => ({ value, text: APPEARANCE_NAMES[value] }))}
            value={appearance}
            onChange={setAppearance}
          />
        </Card>
        <Card title={tr('Qué va aparte del gasto', 'What to set aside from spending')} note={tr('Marca los grupos que no quieres contar como gasto, como ahorros o préstamos. Se verán en su propio apartado. Sin marcar ninguno, todo cuenta como en YNAB.', 'Tick the groups you do not want to count as spending, such as savings or loans. They get their own section. With none ticked, everything counts as in YNAB.')}>
          <fieldset disabled={saving}>
            <legend className="sr-only">{tr('Grupos aparte del gasto', 'Groups set aside from spending')}</legend>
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
          <Card title={tr('Nombre de cada clase', 'Name of each class')} note={tr('La clase es la letra con la que empieza el grupo. En Gastos puedes ver por clases y entrar en cada una.', 'The class is the letter the group name starts with. In Spending you can view by class and go into each one.')}>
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
                    placeholder={tr(`Clase ${letter}`, `Class ${letter}`)}
                    value={names[letter] ?? ''}
                    onChange={(event) => setNames({ ...names, [letter]: event.target.value })}
                  />
                </label>
              ))}
              <button type="submit" className="strong" disabled={saving}>
                {tr('Guardar nombres', 'Save names')}
              </button>
            </form>
          </Card>
        )}
      </div>
    </>
  );
}
