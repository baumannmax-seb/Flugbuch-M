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

/** Pilot in den Einstellungen hinterlegen */
export function addPilot(settings: AppSettings, name: string): AppSettings {
  return { ...settings, pilots: [...(settings.pilots ?? []).filter((x) => x.name !== name), { name }] };
}

interface Option {
  name: string;
  /** Zusatz in der Auswahl, z. B. „(ich)“ */
  note?: string;
}

/**
 * Auswahl einer Person aus einer Liste – kein Freitext. „+ Neu …“ legt eine neue Person an (Name, optional
 * Lizenznummer), gibt sie über `onAdd` zum Speichern weiter und wählt sie aus. Ein schon eingetragener Name,
 * der nicht (mehr) in der Liste steht, bleibt wählbar.
 */
export function PersonPicker({
  value,
  options,
  onChange,
  onAdd,
  label,
  newLabel,
  withLicense = false,
}: {
  value: string;
  options: Option[];
  onChange: (v: string) => void;
  onAdd: (name: string, license: string) => void;
  label: string;
  /** z. B. „Neuer Fluglehrer“ */
  newLabel: string;
  withLicense?: boolean;
}) {
  const known = options.some((o) => o.name === value);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [lic, setLic] = useState('');
  const hit = options.find((o) => o.name.toLowerCase() === name.trim().toLowerCase());

  const add = () => {
    const n = name.trim();
    if (!n) return;
    if (!hit) onAdd(n, lic.trim());
    onChange(hit?.name ?? n);
    setAdding(false);
    setName('');
    setLic('');
  };
  const enter = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      add();
    }
  };

  if (adding) {
    return (
      <div className="fi-add" role="group" aria-label={`${newLabel} anlegen`}>
        <div className="fi-add-title">{newLabel}</div>
        <label>
          Name
          <input autoFocus value={name} placeholder="Vor- und Nachname" onChange={(e) => setName(e.target.value)} onKeyDown={enter} />
        </label>
        {withLicense && (
          <label>
            Lizenznummer (optional)
            <input value={lic} placeholder="z. B. DE.FCL.12345" onChange={(e) => setLic(e.target.value)} onKeyDown={enter} />
          </label>
        )}
        {hit && <p className="small muted" style={{ margin: '2px 0 0' }}>Schon in der Liste – wird ausgewählt.</p>}
        <div className="row">
          <button type="button" onClick={() => setAdding(false)}>Abbrechen</button>
          <button type="button" className="primary" disabled={!name.trim()} onClick={add}>{hit ? 'Auswählen' : 'Hinzufügen'}</button>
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
        {options.map((o) => (
          <option key={o.name} value={o.name}>{o.name}{o.note ? ` ${o.note}` : ''}</option>
        ))}
        <option value="__new">+ {newLabel} …</option>
      </select>
    </label>
  );
}

/** Fluglehrer: Auswahl aus den hinterlegten Fluglehrern oder neu anlegen */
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
  return (
    <PersonPicker
      value={value}
      options={instructors.map((i) => ({ name: i.name }))}
      onChange={onChange}
      onAdd={(name, license) => onAdd({ name, license })}
      label={label}
      newLabel="Neuer Fluglehrer"
      withLicense
    />
  );
}

/** Pilot (PIC): eigener Name, hinterlegte Piloten und Fluglehrer – oder neu anlegen */
export function PilotPicker({ value, settings, onChange, onSettings, label = 'PIC / Pilot' }: { value: string; settings: AppSettings; onChange: (v: string) => void; onSettings: (s: AppSettings) => void; label?: string }) {
  const opts: Option[] = [];
  const push = (name: string, note?: string) => name && !opts.some((o) => o.name === name) && opts.push({ name, note });
  push(settings.pilotName, '(ich)');
  for (const p of settings.pilots ?? []) push(p.name);
  for (const i of settings.instructors) push(i.name, '(Fluglehrer)');
  return <PersonPicker value={value} options={opts} onChange={onChange} onAdd={(name) => onSettings(addPilot(settings, name))} label={label} newLabel="Neuer Pilot" />;
}
