import { useState } from 'react';
import DataSettings from './DataSettings';
import { DEFAULT_SETTINGS } from '../lib/flightDetector';
import type { AppSettings } from '../lib/settings';
import MapSettings from './MapSettings';
import SimulatorCard from './SimulatorCard';
import type { Recorder } from '../lib/recorder';
import OfmxSettings from './OfmxSettings';
import { AircraftSettings, InstructorSettings } from './FleetSettings';

export default function SettingsView({
  settings,
  onChange,
  onDataChanged,
  recorder,
  onOpenNav,
}: {
  settings: AppSettings;
  onChange: (s: AppSettings) => void;
  onDataChanged: () => void;
  recorder: Recorder;
  onOpenNav: () => void;
}) {
  const det = settings.detector;
  const setDet = (k: keyof typeof det, v: number) => onChange({ ...settings, detector: { ...det, [k]: v } });

  // Schwellen intern in kt / ft; Anzeige und Eingabe in den gewählten Einheiten
  const [resetKey, setResetKey] = useState(0);
  const un = settings.units;
  const conv = {
    speed: { f: un.speed === 'kmh' ? 1.852 : 1, unit: un.speed === 'kmh' ? 'km/h' : 'kt' },
    alt: { f: un.alt === 'm' ? 0.3048 : 1, unit: un.alt === 'm' ? 'm' : 'ft' },
    sec: { f: 1, unit: 's' },
  } as const;
  const num = (k: keyof typeof det, label: string, kind: keyof typeof conv, suffix = '') => (
    <label key={`${k}-${conv[kind].unit}`}>
      {label} ({conv[kind].unit}{suffix})
      <input
        type="number"
        inputMode="numeric"
        defaultValue={Math.round((det[k] as number) * conv[kind].f)}
        onChange={(e) => e.target.value !== '' && setDet(k, Math.round((Number(e.target.value) / conv[kind].f) * 10) / 10)}
      />
    </label>
  );

  const jump = (id: string) => document.getElementById(`set-${id}`)?.scrollIntoView({ behavior: 'smooth', block: 'start' });

  return (
    <div className="settings-page">
      <nav className="chips settings-nav" aria-label="Bereiche der Einstellungen">
        {(
          [
            ['profil', 'Profil'],
            ['flugbuch', 'Flugbuch & Daten'],
            ['karte', 'Karte & Anzeige'],
            ['erkennung', 'Erkennung'],
            ['erweitert', 'Erweitert'],
          ] as const
        ).map(([id, label]) => (
          <button key={id} onClick={() => jump(id)}>{label}</button>
        ))}
      </nav>
      <section id="set-profil" className="settings-section" aria-labelledby="set-profil-h">
        <h2 id="set-profil-h" className="section-title">Profil</h2>
        <div className="settings-grid">
          <div className="card">
            <h2>Pilot</h2>
            <label>
              Name (wird als PIC eingetragen)
              <input value={settings.pilotName} onChange={(e) => onChange({ ...settings, pilotName: e.target.value })} />
            </label>
          </div>


          <AircraftSettings settings={settings} onChange={onChange} />
          <InstructorSettings settings={settings} onChange={onChange} />
        </div>
      </section>

      <section id="set-flugbuch" className="settings-section" aria-labelledby="set-flugbuch-h">
        <h2 id="set-flugbuch-h" className="section-title">Flugbuch & Daten</h2>
        <div className="settings-grid">
          <div className="card">
            <h2>Flugbuch</h2>
            <div className="small muted" style={{ marginBottom: 6 }}>Flugzeit in Summen und Auswertung</div>
            <div className="chips">
              <button className={settings.logbook.timeBasis === 'block' ? 'on' : ''} onClick={() => onChange({ ...settings, logbook: { ...settings.logbook, timeBasis: 'block' } })}>Blockzeit (EASA)</button>
              <button className={settings.logbook.timeBasis === 'airborne' ? 'on' : ''} onClick={() => onChange({ ...settings, logbook: { ...settings.logbook, timeBasis: 'airborne' } })}>Start bis Landung</button>
            </div>
            <p className="small muted">
              Nach EASA (FCL.010) zählt bei Flugzeugen die Zeit vom ersten Rollen zum Start bis zum Stillstand nach der Landung. Fehlt bei einem Flug die Blockzeit, wird die Zeit Start–Landung genommen.
            </p>
            <div className="small muted" style={{ marginBottom: 6 }}>Uhrzeiten</div>
            <div className="chips">
              <button className={settings.logbook.utc ? 'on' : ''} onClick={() => onChange({ ...settings, logbook: { ...settings.logbook, utc: true } })}>UTC</button>
              <button className={!settings.logbook.utc ? 'on' : ''} onClick={() => onChange({ ...settings, logbook: { ...settings.logbook, utc: false } })}>Ortszeit</button>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>
              Flugbücher werden üblicherweise in UTC geführt. Gilt für Anzeige, Eingabe und CSV-Export – gespeicherte Flüge bleiben unverändert, nur die Darstellung wechselt.
            </p>
          </div>


          <DataSettings settings={settings} onChange={onChange} onDataChanged={onDataChanged} />
        </div>
      </section>

      <section id="set-karte" className="settings-section" aria-labelledby="set-karte-h">
        <h2 id="set-karte-h" className="section-title">Karte & Anzeige</h2>
        <div className="settings-grid">
          <div className="card">
            <h2>Darstellung</h2>
            <div className="chips">
              {(
                [
                  ['auto', 'Automatisch'],
                  ['light', 'Hell'],
                  ['dark', 'Dunkel (Nacht)'],
                ] as const
              ).map(([v, l]) => (
                <button key={v} className={(settings.theme ?? 'auto') === v ? 'on' : ''} onClick={() => onChange({ ...settings, theme: v })}>
                  {l}
                </button>
              ))}
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>„Automatisch“ folgt der Einstellung des iPhones (Dunkelmodus bei Dämmerung).</p>
          </div>


          <div className="card">
            <h2>Einheiten</h2>
            <div className="row" style={{ alignItems: 'flex-start' }}>
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>Geschwindigkeit / Distanz</div>
                <div className="chips">
                  <button className={settings.units.speed === 'kt' ? 'on' : ''} onClick={() => onChange({ ...settings, units: { ...settings.units, speed: 'kt' } })}>kt · NM</button>
                  <button className={settings.units.speed === 'kmh' ? 'on' : ''} onClick={() => onChange({ ...settings, units: { ...settings.units, speed: 'kmh' } })}>km/h · km</button>
                </div>
              </div>
              <div>
                <div className="small muted" style={{ marginBottom: 6 }}>Höhe / Steigen</div>
                <div className="chips">
                  <button className={settings.units.alt === 'ft' ? 'on' : ''} onClick={() => onChange({ ...settings, units: { ...settings.units, alt: 'ft' } })}>ft · fpm</button>
                  <button className={settings.units.alt === 'm' ? 'on' : ''} onClick={() => onChange({ ...settings, units: { ...settings.units, alt: 'm' } })}>m · m/s</button>
                </div>
              </div>
            </div>
            <p className="small muted" style={{ marginBottom: 0 }}>Gilt für Navi, Karte und Erkennungs-Schwellen. Im Navi bewusst nicht per Antippen umschaltbar, damit sich im Flug nichts versehentlich verstellt.</p>
          </div>


          <MapSettings settings={settings} onChange={onChange} />
          <OfmxSettings />
        </div>
      </section>

      <section id="set-erkennung" className="settings-section" aria-labelledby="set-erkennung-h">
        <h2 id="set-erkennung-h" className="section-title">Automatische Erkennung</h2>
        <div className="settings-grid">
          <div className="card">
            <h2>Automatische Erkennung</h2>
            <details className="section" style={{ borderBottom: 0, marginTop: -6 }}>
              <summary className="small">So funktioniert die Erkennung</summary>
              <div className="body small" style={{ lineHeight: 1.5 }}>
                <p style={{ marginTop: 0 }}>
                  „Flug starten“ vor dem Rollen tippen und das Handy ablegen. Aus GPS-Geschwindigkeit und -Höhe erkennt die App Off-Block (erstes
                  Rollen), Start (erst gezählt, wenn das Flugzeug wirklich steigt – Autofahrten und Startabbrüche werden verworfen), jede Landung, Touch-and-Go (Aufsetzen und wieder Steigen), Full-Stop und On-Block. Start- und Zielplatz kommen aus
                  der Flugplatzdatenbank.
                </p>
                <p style={{ marginBottom: 0 }}>Nach der eingestellten Stillstandszeit nach der letzten Landung endet der Flug und wird selbstständig ins Flugbuch eingetragen.</p>
              </div>
            </details>
            <p className="small muted" style={{ marginTop: 4 }}>
              Schwellen an dein Luftfahrzeug anpassen – angezeigt in deinen Einheiten. Startgeschwindigkeit etwas unter der Abhebegeschwindigkeit,
              Landeschwelle deutlich darunter (Hysterese).
            </p>
            <div className="grid2" key={resetKey}>
              {num('takeoffKt', 'Start ab', 'speed', ' GS')}
              {num('landingKt', 'Landung unter', 'speed', ' GS')}
              {num('fullStopKt', 'Full-Stop unter', 'speed')}
              {num('touchdownAglFt', 'Aufsetzen unter', 'alt', ' über Grund')}
              {num('takeoffConfirmAglFt', 'Start bestätigt ab', 'alt', ' über Grund')}
              {num('takeoffConfirmSec', 'Bestätigung innerhalb', 'sec')}
              {num('confirmSec', 'Bestätigung', 'sec')}
              {num('flightEndSec', 'Flugende nach Stillstand', 'sec')}
            </div>
            <label className="check" style={{ marginTop: 8 }}>
              <input type="checkbox" checked={settings.multiLeg} onChange={(e) => onChange({ ...settings, multiLeg: e.target.checked })} /> Nach dem Flugende weiter aufzeichnen (Zwischenlandungen, Tankstopps – jede Etappe wird ein eigener Eintrag)
            </label>
            <button onClick={() => { onChange({ ...settings, detector: { ...DEFAULT_SETTINGS } }); setResetKey((x) => x + 1); }}>Standardwerte</button>
          </div>

        </div>
      </section>

      <section id="set-erweitert" className="settings-section">
        <details className="advanced">
          <summary className="section-title">Erweitert · Simulator zum Testen</summary>
          <div className="settings-grid">
            <SimulatorCard recorder={recorder} settings={settings} onStarted={onOpenNav} />
          </div>
        </details>
      </section>

      <p className="small muted settings-foot" style={{ textAlign: 'center' }}>
        Platzrunde · Version {__APP_VERSION__} · Flugplatzdaten: OurAirports (Public Domain), optional openflightmaps · Karten © OpenStreetMap / OpenTopoMap / openAIP
        <br />
        Kein zugelassenes Navigationsgerät – nur zur Unterstützung.
      </p>
    </div>
  );
}
