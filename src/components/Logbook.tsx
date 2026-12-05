import { useState } from 'react';
import type { LogEntry } from '../lib/db';
import { fmtDate, fmtDuration, fmtTime } from '../lib/geo';
import { exportCsv } from '../lib/export';
import { entryMinutes, flightTime, totals } from '../lib/stats';
import { parts } from '../lib/time';
import type { AppSettings } from '../lib/settings';
import EntryForm, { emptyEntry } from './EntryForm';
import CsvImportSheet from './CsvImportSheet';
import TrackImportSheet from './TrackImportSheet';
import RecIcon from './RecIcon';
import { pressable } from '../lib/a11y';
import AircraftArt, { defaultAircraft } from './AircraftArt';

const MONTHS = ['Januar', 'Februar', 'März', 'April', 'Mai', 'Juni', 'Juli', 'August', 'September', 'Oktober', 'November', 'Dezember'];

/** Zeichnung des Standard-Luftfahrzeugs, Kennzeichen auf dem Rumpf, Muster darunter */
export function AircraftHero({ settings }: { settings: AppSettings }) {
  const ac = defaultAircraft(settings);
  return (
    <>
      <AircraftArt ac={ac ?? { reg: '', type: '' }} />
      {ac?.type && (
        <div className="plane-caption">
          <span>{ac.type}</span>
        </div>
      )}
    </>
  );
}

export default function Logbook({
  entries,
  settings,
  onSettings,
  onChange,
  menuOpen,
  onMenuClose,
  onRecord,
}: {
  entries: LogEntry[];
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  onChange: () => void;
  menuOpen: boolean;
  onMenuClose: () => void;
  onRecord: () => void;
}) {
  const [edit, setEdit] = useState<{ entry: LogEntry; isNew: boolean } | null>(null);
  const [q, setQ] = useState('');
  const [importing, setImporting] = useState(false);
  const [trackImport, setTrackImport] = useState(false);

  const basis = settings.logbook.timeBasis;
  const total = totals(entries, basis);
  const s = q.trim().toLowerCase();
  const list = s ? entries.filter((e) => [e.from, e.to, e.aircraftReg, e.aircraftType, e.remarks, e.pic, e.instructor ?? '', e.student ?? '', fmtDate(flightTime(e))].join(' ').toLowerCase().includes(s)) : entries;
  const newEntry = () => setEdit({ entry: emptyEntry(settings), isNew: true });

  let lastMonth = '';

  return (
    <>
      {/* Kennzahlen erst ab dem ersten Flug – der Leer-Zustand bleibt ruhig */}
      {entries.length > 0 && (
        <div className="kpis">
          <div className="kpi"><div className="v">{fmtDuration(total.min * 60000)}</div><div className="l">Flugstunden</div></div>
          <div className="kpi"><div className="v">{total.n}</div><div className="l">Flüge</div></div>
          <div className="kpi"><div className="v">{total.ldg}</div><div className="l">Landungen</div></div>
        </div>
      )}

      {entries.length === 0 ? (
        <div className="hero">
          <div>
            <AircraftHero settings={settings} />
          </div>
          <div>
          <h2>Dein erster Flug</h2>
          <p>Starte eine GPS-Aufzeichnung – Start, Landungen und Touch-and-Gos werden automatisch erkannt und hier eingetragen.</p>
          <button className="primary big" onClick={onRecord}>
            <RecIcon size={34} />
            Flug starten
          </button>
          <div className="hero-links" style={{ marginTop: 14, display: 'flex', gap: 28, justifyContent: 'center' }}>
            <button className="link" onClick={newEntry}>Manuell eintragen</button>
            <button className="link" onClick={() => setImporting(true)}>Flugbuch importieren</button>
          </div>
          </div>
        </div>
      ) : (
        <>
          <input style={{ margin: '4px 0 4px' }} placeholder="Suchen – Platz, Kennzeichen, Fluglehrer …" value={q} onChange={(e) => setQ(e.target.value)} />
          {list.length === 0 && <p className="muted center">Nichts gefunden.</p>}
          {list.map((e) => {
            const d = parts(flightTime(e));
            const m = `${MONTHS[d.m]} ${d.y}`;
            const head = m !== lastMonth ? m : null;
            lastMonth = m;
            const sim = e.remarks.startsWith('SIMULATION');
            return (
              <div key={e.id}>
                {head && <div className="month">{head}</div>}
                <div className="entry" {...pressable(() => setEdit({ entry: e, isNew: false }))}>
                  <div className="route">
                    {e.from || '?'} → {e.to || '?'}
                    {e.source === 'gps' && <span className={`badge ${sim ? 'sim' : ''}`}>{sim ? 'SIM' : 'GPS'}</span>}
                  </div>
                  <div className="time">{fmtDuration(entryMinutes(e, basis) * 60000)}</div>
                  <div className="meta">
                    {fmtDate(flightTime(e))} · {fmtTime(e.offBlock ?? e.takeoff)}–{fmtTime(e.onBlock ?? e.landing)} · {e.aircraftReg || '—'}
                    {e.role === 'DUAL' && ` · mit ${e.instructor || 'FI'}`}
                    {e.role === 'FI' && ` · als FI${e.student ? ` (${e.student})` : ''}`}
                    {e.role === 'PAX' && ' · Mitflug (zählt nicht)'}
                  </div>
                  <div className="meta" style={{ textAlign: 'right' }}>
                    {e.landings} Ldg{e.touchAndGos ? ` · ${e.touchAndGos} T&G` : ''}
                  </div>
                </div>
              </div>
            );
          })}
          <div style={{ marginTop: 18 }}>
            <button className="link" onClick={newEntry}>＋ Flug manuell eintragen</button>
          </div>
        </>
      )}

      {menuOpen && (
        <div className="sheet-backdrop" onClick={onMenuClose}>
          <div className="sheet" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-head">
              <h3>Flugbuch</h3>
              <button aria-label="Schließen" className="close-x" onClick={onMenuClose}>✕</button>
            </div>
            <div className="menu-list">
              <button onClick={() => { onMenuClose(); newEntry(); }}>＋ Flug manuell eintragen</button>
              <button onClick={() => { onMenuClose(); setImporting(true); }}>⬇︎ Flugbuch importieren (CSV aus b4takeoff, Excel …)</button>
              <button onClick={() => { onMenuClose(); setTrackImport(true); }}>🛰 GPS-Track importieren (Flightradar24, GPX, KML, IGC)</button>
              <button disabled={!entries.length} onClick={() => { onMenuClose(); exportCsv(entries).catch((err) => alert('Export fehlgeschlagen: ' + (err as Error).message)); }}>⬆︎ Exportieren als CSV</button>
            </div>
          </div>
        </div>
      )}
      {trackImport && (
        <TrackImportSheet
          settings={settings}
          onSettings={onSettings}
          onClose={(imported) => {
            setTrackImport(false);
            if (imported) onChange();
          }}
        />
      )}
      {importing && (
        <CsvImportSheet
          existing={entries}
          defaultPic={settings.pilotName}
          defaultUtc={settings.logbook.utc}
          onClose={(imported) => {
            setImporting(false);
            if (imported) onChange();
          }}
        />
      )}
      {edit && (
        <EntryForm
          initial={edit.entry}
          isNew={edit.isNew}
          settings={settings}
          onSettings={onSettings}
          onClose={(changed) => {
            setEdit(null);
            if (changed) onChange();
          }}
        />
      )}
    </>
  );
}
