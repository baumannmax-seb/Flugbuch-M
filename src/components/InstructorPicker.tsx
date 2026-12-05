import { useState } from 'react';
import type { AppSettings, Instructor } from '../lib/settings';

/** Fluglehrer in den Einstellungen hinterlegen (gleicher Name ersetzt den alten Eintrag) */
export function addInstructor(settings: AppSettings, i: Instructor): AppSettings {
  return {
    ...settings,
    instructors: [...settings.instructors.filter((x) => x.name !== i.name), i],
    defaultInstructor: settings.defaultInstructor || i.name,
  };
}

/**
 * Auswahl aus den hinterlegten Fluglehrern – kein Freitext. „+ Neuer Fluglehrer …“ legt einen neuen an
 * (Name, optional Lizenznummer), speichert ihn in den Einstellungen und wählt ihn aus.
 * Ein schon im Eintrag stehender Name, der nicht (mehr) in der Liste ist, bleibt wählbar.
 */
export default function InstructorPicker({
  value,
  instructors,
  onChange,
  onAdd,
  label = 'Fluglehrer',
}: {
  value: string;
  instructors: Instructor[];
  onChange: (v: string) => void;
  onAdd: (i: Instructor) => void;
  label?: string;
}) {
  const known = instructors.some((i) => i.name === value);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [lic, setLic] = useState('');
  const exists = instructors.some((i) => i.name.toLowerCase() === name.trim().toLowerCase());

  const add = () => {
    const n = name.trim();
    if (!n) return;
    const hit = instructors.find((i) => i.name.toLowerCase() === n.toLowerCase());
    if (!hit) onAdd({ name: n, license: lic.trim() });
    onChange(hit?.name ?? n);
    setAdding(false);
    setName('');
    setLic('');
  };

  if (adding) {
    return (
      <div className="fi-add" role="group" aria-label="Neuen Fluglehrer anlegen">
        <div className="fi-add-title">Neuer Fluglehrer</div>
        <label>
          Name
          <input
            autoFocus
            value={name}
            placeholder="Vor- und Nachname"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())}
          />
        </label>
        <label>
          Lizenznummer (optional)
          <input value={lic} placeholder="z. B. DE.FCL.12345" onChange={(e) => setLic(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && (e.preventDefault(), add())} />
        </label>
        {exists && <p className="small muted" style={{ margin: '2px 0 0' }}>Schon in der Liste – wird ausgewählt.</p>}
        <div className="row">
          <button type="button" onClick={() => setAdding(false)}>Abbrechen</button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={add}>{exists ? 'Auswählen' : 'Hinzufügen'}</button>
        </div>
      </div>
    );
  }

  return (
    <label>
      {label}
      <select
        value={value}
        onChange={(e) => {
          if (e.target.value === '__new') setAdding(true);
          else onChange(e.target.value);
        }}
      >
        {!value && <option value="">– wählen –</option>}
        {value && !known && <option value={value}>{value} (nicht in der Liste)</option>}
        {instructors.map((i) => (
          <option key={i.name} value={i.name}>{i.name}</option>
        ))}
        <option value="__new">+ Neuer Fluglehrer …</option>
      </select>
    </label>
  );
}
