import { useState } from 'react';
import type { Recorder } from '../lib/recorder';
import type { AppSettings } from '../lib/settings';
import { GpsStatusText, useGpsStatus } from '../lib/useGpsStatus';
import InstructorPicker, { addInstructor } from './InstructorPicker';
import RecIcon from './RecIcon';
import Hangar from './Hangar';
import AddAircraftSheet from './AddAircraftSheet';

/**
 * Flugvorbereitung (nach „Flug starten“): Luftfahrzeug, Funktion, GPS-Status und der Start der Aufzeichnung –
 * die Hauptaktion unten im Daumenbereich.
 */
export default function PreflightSheet({
  recorder,
  settings,
  onSettings,
  onStarted,
  onClose,
}: {
  recorder: Recorder;
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  onStarted: () => void;
  onClose: () => void;
}) {
  const [reg, setReg] = useState(recorder.aircraftReg || settings.defaultAircraft || settings.aircraft[0]?.reg || '');
  const [crew, setCrew] = useState({ ...recorder.crew, instructor: recorder.crew.instructor || settings.defaultInstructor });
  const [adding, setAdding] = useState(false);
  const gps = useGpsStatus(true);
  const gpsInfo = GpsStatusText(gps);

  const start = () => {
    recorder.aircraftReg = reg;
    recorder.crew = crew;
    recorder.start('gps');
    onStarted();
  };

  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet preflight" role="dialog" aria-label="Flug starten" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>Flug starten</h3>
          <button className="ghost close-x" aria-label="Schließen" onClick={onClose}>✕</button>
        </div>

        <p className="eyebrow" style={{ marginTop: 0 }}>Luftfahrzeug</p>
        <Hangar aircraft={settings.aircraft} value={reg} onChange={setReg} onAdd={() => setAdding(true)} />

        <div className="grid2" style={{ marginTop: 14 }}>
          <label>
            Funktion
            <select value={crew.role} onChange={(e) => setCrew({ ...crew, role: e.target.value as typeof crew.role })}>
              <option value="PIC">PIC</option>
              <option value="DUAL">Schulung mit FI</option>
              <option value="FI">Ich als Fluglehrer</option>
            </select>
          </label>
          {crew.role === 'DUAL' && <InstructorPicker value={crew.instructor} instructors={settings.instructors} onChange={(v) => setCrew({ ...crew, instructor: v })} onAdd={(i) => onSettings(addInstructor(settings, i))} />}
          {crew.role === 'FI' && (
            <label>
              Flugschüler
              <input value={crew.student} placeholder="Name" onChange={(e) => setCrew({ ...crew, student: e.target.value })} />
            </label>
          )}
        </div>

        <p className="small muted">Vor dem Rollen starten und das Handy ablegen – Start, Landungen, Touch-and-Gos sowie Off- und On-Block werden automatisch erkannt.</p>

        <div className="fly-action in-sheet">
          <div className={`gps-status ${gpsInfo.tone}`} role="status">
            <span className="gps-dot" />
            {gpsInfo.text}
          </div>
          <button className="primary action-btn" onClick={start}>
            <RecIcon size={34} />
            Aufzeichnung starten
          </button>
        </div>
        {adding && (
          <AddAircraftSheet
            onClose={() => setAdding(false)}
            onAdd={(a) => {
              onSettings({ ...settings, aircraft: [...settings.aircraft.filter((x) => x.reg !== a.reg), a], defaultAircraft: settings.defaultAircraft || a.reg });
              setReg(a.reg);
              setAdding(false);
            }}
          />
        )}
      </div>
    </div>
  );
}
