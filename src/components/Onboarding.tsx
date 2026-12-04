import { useState } from 'react';
import { isNative, watchLocation } from '../lib/native';
import { CLASS_LABEL, type AircraftClass, type AppSettings } from '../lib/settings';
import { classFromReg } from '../lib/stats';
import AircraftArt from './AircraftArt';
import { BrandMark } from './Icons';

type GpsCheck = 'idle' | 'asking' | 'ok' | 'denied' | 'error';

/**
 * Einrichtung beim ersten Start in drei kurzen Schritten: Name, Luftfahrzeug, Standortfreigabe.
 * Jeder Schritt lässt sich überspringen; alles ist später in den Einstellungen änderbar.
 */
export default function Onboarding({ settings, onDone }: { settings: AppSettings; onDone: (s: AppSettings) => void }) {
  const [step, setStep] = useState(0);
  const [name, setName] = useState(settings.pilotName);
  const [reg, setReg] = useState('');
  const [type, setType] = useState('');
  const [cls, setCls] = useState<AircraftClass | ''>('');
  const [gps, setGps] = useState<GpsCheck>('idle');

  const finish = () => {
    const r = reg.trim().toUpperCase();
    const aircraft = r.length >= 3 ? [...settings.aircraft.filter((a) => a.reg !== r), { reg: r, type: type.trim(), ...(cls ? { cls } : {}) }] : settings.aircraft;
    onDone({ ...settings, pilotName: name.trim() || settings.pilotName, aircraft, defaultAircraft: settings.defaultAircraft || (r.length >= 3 ? r : '') });
  };

  const askGps = async () => {
    setGps('asking');
    let stop: (() => void) | null = null;
    let done = false;
    const end = (s: GpsCheck) => {
      if (done) return;
      done = true;
      setGps(s);
      stop?.();
    };
    stop = await watchLocation(
      () => end('ok'),
      (_m, denied) => end(denied ? 'denied' : 'error')
    );
    if (done) stop();
  };

  return (
    <div className="onboarding" role="dialog" aria-modal="true" aria-label="Einrichtung">
      <div className="onboarding-inner">
        <div className="onboarding-steps" aria-hidden>
          {[0, 1, 2].map((i) => (
            <span key={i} className={i <= step ? 'on' : ''} />
          ))}
        </div>

        {step === 0 && (
          <>
            <BrandMark size={64} />
            <h2>Willkommen bei Platzrunde</h2>
            <p>Dein Flugbuch, das sich selbst führt: Aufzeichnung starten, Handy ablegen – Start, Landungen und Touch-and-Gos werden automatisch erkannt und eingetragen.</p>
            <label>
              Dein Name (wird als PIC eingetragen)
              <input autoFocus value={name} placeholder="Vorname Nachname" autoComplete="name" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && setStep(1)} />
            </label>
          </>
        )}

        {step === 1 && (
          <>
            <h2>Dein Luftfahrzeug</h2>
            <AircraftArt ac={{ reg: reg.trim().toUpperCase() || 'D-M…', type }} />
            <div className="grid2">
              <label>
                Kennzeichen
                <input autoFocus value={reg} placeholder="D-MABC" autoCapitalize="characters" onChange={(e) => setReg(e.target.value)} />
              </label>
              <label>
                Muster
                <input value={type} placeholder="z.B. C42, WT9" onChange={(e) => setType(e.target.value)} />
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
            <p className="small muted">Weitere Luftfahrzeuge und Fluglehrer kannst du jederzeit in den Einstellungen anlegen.</p>
          </>
        )}

        {step === 2 && (
          <>
            <h2>Standort freigeben</h2>
            <p>Für die automatische Aufzeichnung braucht Platzrunde dein GPS. Die Daten bleiben auf diesem Gerät.</p>
            {isNative() && (
              <p className="small">
                iPhone: Erst „Beim Verwenden der App erlauben“ wählen. Damit auch bei gesperrtem Bildschirm aufgezeichnet wird, später in den iOS-Einstellungen → Platzrunde → Standort auf <b>„Immer“</b> stellen.
              </p>
            )}
            {gps === 'ok' ? (
              <p className="status-ok">✓ Standort freigegeben</p>
            ) : (
              <button className="primary" onClick={askGps} disabled={gps === 'asking'}>
                {gps === 'asking' ? 'Warte auf Freigabe …' : 'Standort freigeben'}
              </button>
            )}
            {gps === 'denied' && <p className="status-bad small">Standortzugriff verweigert – du kannst ihn in den Geräte-Einstellungen später erlauben.</p>}
            {gps === 'error' && <p className="status-bad small">Kein GPS-Signal – drinnen ist das normal. Die Freigabe ist trotzdem erteilt, wenn das Gerät nicht gefragt hat.</p>}
            <p className="small muted">Schon ein Flugbuch? Unter Flugbuch → ⋮ lassen sich CSV-Dateien (b4takeoff, Excel …) und GPS-Tracks importieren.</p>
          </>
        )}

        <div className="onboarding-actions">
          {step > 0 ? <button className="ghost" onClick={() => setStep(step - 1)}>Zurück</button> : <button className="ghost" onClick={finish}>Überspringen</button>}
          {step < 2 ? (
            <button className="primary" onClick={() => setStep(step + 1)}>Weiter</button>
          ) : (
            <button className="primary" onClick={finish}>Los geht's</button>
          )}
        </div>
      </div>
    </div>
  );
}
