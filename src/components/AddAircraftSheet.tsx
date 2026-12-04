import { useState } from 'react';
import { CLASS_LABEL, type AircraftClass, type AircraftCfg } from '../lib/settings';
import { classFromReg } from '../lib/stats';
import AircraftArt from './AircraftArt';

/** Neues Luftfahrzeug schnell anlegen (z.B. direkt aus dem Hangar auf „Fliegen“) */
export default function AddAircraftSheet({ onClose, onAdd }: { onClose: () => void; onAdd: (a: AircraftCfg) => void }) {
  const [reg, setReg] = useState('');
  const [type, setType] = useState('');
  const [cls, setCls] = useState<AircraftClass | ''>('');
  const ok = reg.trim().length >= 3;
  const save = () => ok && onAdd({ reg: reg.trim().toUpperCase(), type: type.trim(), ...(cls ? { cls } : {}) });
  return (
    <div className="sheet-backdrop" onClick={onClose}>
      <div className="sheet" onClick={(e) => e.stopPropagation()}>
        <div className="sheet-head">
          <h3>Neues Luftfahrzeug</h3>
          <button aria-label="Schließen" className="close-x" onClick={onClose}>✕</button>
        </div>
        <AircraftArt ac={{ reg: reg.trim().toUpperCase() || 'D-M…', type }} />
        <div className="grid2" style={{ marginTop: 12 }}>
          <label>
            Kennzeichen
            <input autoFocus value={reg} placeholder="D-MABC" autoCapitalize="characters" onChange={(e) => setReg(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          </label>
          <label>
            Muster
            <input value={type} placeholder="z.B. C42, WT9" onChange={(e) => setType(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && save()} />
          </label>
          <label>
            Klasse
            <select value={cls} onChange={(e) => setCls(e.target.value as AircraftClass | '')}>
              <option value="">automatisch{reg.trim() ? ` (${classFromReg(reg)})` : ''}</option>
              {(Object.keys(CLASS_LABEL) as AircraftClass[]).map((c) => (
                <option key={c} value={c}>{CLASS_LABEL[c]}</option>
              ))}
            </select>
          </label>
        </div>
        <p className="small muted" style={{ marginTop: 0 }}>Die Zeichnung wird nach dem Muster gewählt – ändern unter Einstellungen → Luftfahrzeuge.</p>
        <button className="primary big" disabled={!ok} onClick={save}>Anlegen</button>
      </div>
    </div>
  );
}
