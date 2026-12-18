import { useEffect, useState } from 'react';
import { db, uid, type LogEntry, type Track } from '../lib/db';
import { fmtDuration } from '../lib/geo';
import { exportGpx } from '../lib/export';
import type { AppSettings } from '../lib/settings';
import TrackMap from './TrackMap';
import AircraftArt from './AircraftArt';
import InstructorPicker, { addInstructor, PilotPicker } from './InstructorPicker';
import { checkEntry, setClock, shiftToDate } from '../lib/entryCheck';
import { dateFromInput, fmtDate, fmtTime, parts, toDateInput, toTimeInput, tzLabel } from '../lib/time';
import { applyTrackValues, parseTrackFile, trackForEntry, type TrackForEntry } from '../lib/trackImport';
import { fmtDuration as fmtDur } from '../lib/geo';

export function emptyEntry(settings: AppSettings): LogEntry {
  const ac = settings.aircraft.find((a) => a.reg === settings.defaultAircraft);
  return {
    id: uid(),
    date: dateFromInput(toDateInput(Date.now())) ?? Date.now(),
    aircraftReg: ac?.reg ?? '',
    aircraftType: ac?.type ?? '',
    from: '',
    to: '',
    offBlock: null,
    takeoff: null,
    landing: null,
    onBlock: null,
    flightMin: 0,
    blockMin: 0,
    landings: 1,
    touchAndGos: 0,
    pic: settings.pilotName,
    role: 'PIC',
    remarks: '',
    createdAt: Date.now(),
    source: 'manual',
  };
}

export default function EntryForm({
  initial,
  settings,
  onSettings,
  isNew = false,
  initialPending,
  onSaved,
  onClose,
}: {
  initial: LogEntry;
  settings: AppSettings;
  onSettings: (s: AppSettings) => void;
  isNew?: boolean;
  /** schon gewählte Strecke (z. B. aus einem Entwurf), wird mit „Speichern“ angehängt */
  initialPending?: TrackForEntry & { file: string };
  /** nach erfolgreichem Speichern, vor dem Schließen (z. B. Entwurf entfernen); `trackAttached`: Strecke hängt am Eintrag */
  onSaved?: (trackAttached: boolean) => Promise<void>;
  onClose: (changed: boolean) => void;
}) {
  const [e, setE] = useState<LogEntry>(initial);
  const [track, setTrack] = useState<Track | null>(null);
  const [knownNames, setKnownNames] = useState<string[]>([]);
  const [askDiscard, setAskDiscard] = useState(false);
  const [saveErr, setSaveErr] = useState<string | null>(null);
  /** nachträglich gewählter GPS-Track (wird erst mit „Speichern“ angehängt) */
  const [pending, setPending] = useState<(TrackForEntry & { file: string }) | null>(initialPending ?? null);
  const [trackErr, setTrackErr] = useState<string | null>(null);
  // eingetragene Flug-/Betriebszeit beim Übernehmen behalten (abgerechnete Hobbs-Zeit weicht oft vom Track ab)
  const [keepTimes, setKeepTimes] = useState(initial.blockMin > 0 || initial.flightMin > 0);
  // Ungespeicherte Änderungen? (neuer Eintrag: jede Abweichung vom leeren Formular)
  const dirty = JSON.stringify(e) !== JSON.stringify(initial) || !!pending;

  const onTrackFile = async (f: File) => {
    setTrackErr(null);
    try {
      const r = trackForEntry(parseTrackFile(await f.text(), f.name), e, settings);
      setPending({ ...r, file: f.name });
      // Eintrag ohne Zeiten (z. B. nur Datum/Dauer): erkannte Werte gleich übernehmen
      if (r.detected.takeoff != null && e.takeoff == null && e.landing == null) setE((p) => applyTrackValues(p, r.detected, keepTimes));
    } catch (err) {
      setPending(null);
      setTrackErr((err as Error).message);
    }
  };
  const requestClose = () => {
    if (dirty) setAskDiscard(true);
    else onClose(false);
  };
  useEffect(() => {
    db.listEntries().then((l) => setKnownNames([...new Set(l.flatMap((x) => [x.pic, x.instructor ?? '', x.student ?? '']).filter(Boolean))].sort()));
  }, []);

  useEffect(() => {
    if (initial.trackId) db.getTrack(initial.trackId).then((t) => setTrack(t ?? null));
  }, [initial.trackId]);

  const set = <K extends keyof LogEntry>(k: K, v: LogEntry[K]) => setE((p) => ({ ...p, [k]: v }));

  // Uhrzeiten über Mitternacht werden automatisch auf den Folgetag gelegt (siehe entryCheck.ts)
  const setTime = (k: 'offBlock' | 'takeoff' | 'landing' | 'onBlock', v: string) => setE((p) => setClock(p, k, v));

  const setDate = (v: string) => {
    const d = dateFromInput(v);
    if (d != null) setE((p) => shiftToDate(p, d));
  };

  /** „+1“ anzeigen, wenn eine Uhrzeit am Folgetag liegt */
  const nextDay = (t: number | null) => {
    if (t == null) return false;
    const a = parts(e.date);
    const b = parts(t);
    return b.y * 400 + b.m * 32 + b.d > a.y * 400 + a.m * 32 + a.d;
  };
  const tz = tzLabel();
  const warnings = checkEntry(e);

  const save = async () => {
    try {
      if (pending) await db.putTrack(pending.track);
      await db.putEntry({ ...e, ...(pending ? { trackId: pending.track.id } : {}), aircraftReg: e.aircraftReg.toUpperCase(), from: e.from.toUpperCase(), to: e.to.toUpperCase() });
      // Aufräumen danach darf das gespeicherte Ergebnis nicht gefährden
      await onSaved?.(!!pending).catch(() => {});
      onClose(true);
    } catch (err) {
      setSaveErr('Speichern fehlgeschlagen: ' + ((err as Error)?.name === 'QuotaExceededError' ? 'Gerätespeicher voll' : (err as Error)?.message ?? String(err)));
    }
  };
  const remove = async () => {
    if (!confirm('Eintrag wirklich löschen?')) return;
    await db.deleteEntry(e.id);
    if (e.trackId) await db.deleteTrack(e.trackId);
    onClose(true);
  };

  return (
    <div className="sheet-backdrop" onClick={requestClose}>
      <div className="sheet" onClick={(ev) => ev.stopPropagation()}>
        <div className="sheet-head">
          <h3>{isNew ? 'Neuer Flug' : 'Flug bearbeiten'}</h3>
          <button className="ghost close-x" aria-label="Schließen" onClick={requestClose}>✕</button>
        </div>
        {track ? (
          <TrackMap track={track} settings={settings} />
        ) : pending ? (
          <div className="track-attach">
            <TrackMap track={pending.track} settings={settings} />
            <p className="small muted" style={{ margin: '0 0 6px' }}>
              {pending.file} · {pending.track.points.length} Punkte
              {pending.flightsInFile > 1 && ` · ${pending.flightsInFile} Flüge in der Datei, der passende ist gewählt`}
            </p>
            {pending.mismatch ? (
              <div className="err" role="alert" style={{ marginBottom: 6 }}>
                Der Track ist vom {fmtDate(pending.track.points[0].t)} ({fmtTime(pending.track.points[0].t)}–{fmtTime(pending.track.points[pending.track.points.length - 1].t)} {tzLabel()}) – ein anderer Tag als der Eintrag. Richtige Datei? Anhängen geht trotzdem.
              </div>
            ) : (
              pending.deviationMin != null &&
              pending.deviationMin > 2 && (
                <p className="small info-note" style={{ margin: '0 0 6px' }}>
                  Die Uhrzeiten weichen bis zu {pending.deviationMin} min vom Track ab – bei abgerechneter Zeit (Hobbs) oder gerundeten Uhrzeiten normal.
                </p>
              )
            )}
            {pending.detected.takeoff != null ? (
              <>
                <table className="track-compare small">
                  <thead>
                    <tr><th /><th>Eintrag</th><th>aus Track</th></tr>
                  </thead>
                  <tbody>
                    <tr><td>Strecke</td><td>{e.from || '?'} → {e.to || '?'}</td><td>{pending.detected.from || '?'} → {pending.detected.to || '?'}</td></tr>
                    <tr><td>Block</td><td>{fmtTime(e.offBlock)}–{fmtTime(e.onBlock)}</td><td>{fmtTime(pending.detected.offBlock)}–{fmtTime(pending.detected.onBlock)}</td></tr>
                    <tr><td>Start–Landung</td><td>{fmtTime(e.takeoff)}–{fmtTime(e.landing)}</td><td>{fmtTime(pending.detected.takeoff)}–{fmtTime(pending.detected.landing)}</td></tr>
                    <tr><td>Flugzeit</td><td>{fmtDur(e.blockMin * 60000)}</td><td>{fmtDur(pending.detected.blockMin * 60000)}</td></tr>
                    <tr><td>Betriebszeit</td><td>{fmtDur(e.flightMin * 60000)}</td><td>{fmtDur(pending.detected.flightMin * 60000)}</td></tr>
                    <tr><td>Landungen</td><td>{e.landings}{e.touchAndGos ? ` (${e.touchAndGos} T&G)` : ''}</td><td>{pending.detected.landings}{pending.detected.touchAndGos ? ` (${pending.detected.touchAndGos} T&G)` : ''}</td></tr>
                  </tbody>
                </table>
                <label className="check-row small" style={{ marginTop: 6 }}>
                  <input type="checkbox" checked={keepTimes} onChange={(ev) => setKeepTimes(ev.target.checked)} /> Eingetragene Flug- und Betriebszeit behalten (z. B. abgerechnete Hobbs-Zeit) – nur Uhrzeiten, Landungen und Plätze übernehmen
                </label>
                <div className="row" style={{ marginTop: 6 }}>
                  <button type="button" onClick={() => setPending(null)}>Andere Datei / verwerfen</button>
                  <button type="button" onClick={() => setE((p) => applyTrackValues(p, pending.detected, keepTimes))}>Werte aus Track übernehmen</button>
                </div>
              </>
            ) : (
              <div className="row">
                <p className="small muted" style={{ margin: 0 }}>Im Track wurde kein Start erkannt – nur die Strecke wird angehängt.</p>
                <button type="button" onClick={() => setPending(null)}>Verwerfen</button>
              </div>
            )}
            <p className="small muted" style={{ margin: '6px 0 0' }}>Die Strecke wird mit „Speichern“ an den Flug angehängt – auch ohne „Werte übernehmen“; dann bleibt der Eintrag unverändert.</p>
          </div>
        ) : (
          e.aircraftReg && (
            <div className="entry-art">
              <AircraftArt ac={settings.aircraft.find((a) => a.reg.toUpperCase() === e.aircraftReg.toUpperCase()) ?? { reg: e.aircraftReg.toUpperCase(), type: e.aircraftType }} />
            </div>
          )
        )}
        {!track && !pending && (
          <label className="button-like track-add">
            <input
              type="file"
              accept=".kml,.gpx,.igc,.csv,.txt,application/gpx+xml,application/vnd.google-earth.kml+xml"
              style={{ display: 'none' }}
              onChange={(ev) => {
                const f = ev.target.files?.[0];
                ev.target.value = '';
                if (f) onTrackFile(f);
              }}
            />
            <span>🛰 GPS-Track hinzufügen (KML, GPX, IGC)</span>
          </label>
        )}
        {trackErr && <div className="err" role="alert" style={{ marginBottom: 8 }}>{trackErr}</div>}
        <div className="grid2">
          <label>
            Datum
            <input type="date" value={toDateInput(e.date)} onChange={(ev) => setDate(ev.target.value)} />
          </label>
          <label>
            Funktion
            <select value={e.role} onChange={(ev) => { const role = ev.target.value as LogEntry['role']; setE((p) => ({ ...p, role, instructor: role === 'DUAL' ? p.instructor || settings.defaultInstructor : p.instructor })); }}>
              <option value="PIC">PIC</option>
              <option value="DUAL">Schulung (Dual)</option>
              <option value="FI">Fluglehrer (FI)</option>
              <option value="PAX">Mitflug</option>
            </select>
          </label>
          <label>
            Kennzeichen
            <input list="ac-list" value={e.aircraftReg} placeholder="D-MXXX" onChange={(ev) => {
              const reg = ev.target.value;
              const ac = settings.aircraft.find((a) => a.reg.toUpperCase() === reg.toUpperCase());
              setE((p) => ({ ...p, aircraftReg: reg, aircraftType: ac?.type ?? p.aircraftType }));
            }} />
            <datalist id="ac-list">
              {settings.aircraft.map((a) => <option key={a.reg} value={a.reg}>{a.type}</option>)}
            </datalist>
          </label>
          <label>
            Muster
            <input value={e.aircraftType} placeholder="z.B. C42" onChange={(ev) => set('aircraftType', ev.target.value)} />
          </label>
          <label>
            Von
            <input value={e.from} placeholder="ICAO" onChange={(ev) => set('from', ev.target.value)} />
          </label>
          <label>
            Nach
            <input value={e.to} placeholder="ICAO" onChange={(ev) => set('to', ev.target.value)} />
          </label>
        </div>
        <div className="grid2 grid4-wide">
          {(
            [
              ['offBlock', 'Off-Block'],
              ['takeoff', 'Start'],
              ['landing', 'Landung'],
              ['onBlock', 'On-Block'],
            ] as const
          ).map(([k, label]) => (
            <label key={k}>
              {label} <span className="muted small">{tz}</span>
              {nextDay(e[k]) && <span className="badge" title="Folgetag">+1</span>}
              <input type="time" value={toTimeInput(e[k])} onChange={(ev) => setTime(k, ev.target.value)} />
            </label>
          ))}
        </div>
        <div className="grid2 grid4-wide">
          <label>Flugzeit (min)<input type="number" min={0} value={e.blockMin} onChange={(ev) => set('blockMin', Number(ev.target.value))} /></label>
          <label>Betriebszeit (min)<input type="number" min={0} value={e.flightMin} onChange={(ev) => set('flightMin', Number(ev.target.value))} /></label>
          <label>Landungen<input type="number" min={0} value={e.landings} onChange={(ev) => set('landings', Number(ev.target.value))} /></label>
          <label>davon T&G<input type="number" min={0} value={e.touchAndGos} onChange={(ev) => set('touchAndGos', Number(ev.target.value))} /></label>
        </div>
        <p className="small muted" style={{ marginTop: -4 }}>Flugzeit {fmtDuration(e.blockMin * 60000)} h (Off-/On-Block) · Betriebszeit {fmtDuration(e.flightMin * 60000)} h (Start–Landung)</p>
        <div className="grid2">
          <PilotPicker value={e.pic} settings={settings} onChange={(v) => set('pic', v)} onSettings={onSettings} />
          {e.role === 'DUAL' && (
            <InstructorPicker value={e.instructor ?? ''} instructors={settings.instructors} onChange={(v) => set('instructor', v)} onAdd={(i) => onSettings(addInstructor(settings, i))} />
          )}
          {e.role === 'FI' && (
            <label>
              Flugschüler
              <input list="name-list" value={e.student ?? ''} placeholder="Name Schüler" onChange={(ev) => set('student', ev.target.value)} />
            </label>
          )}
        </div>
        <datalist id="name-list">
          {knownNames.map((n) => <option key={n} value={n} />)}
        </datalist>
        <label>
          Bemerkungen
          <textarea rows={2} value={e.remarks} onChange={(ev) => set('remarks', ev.target.value)} />
        </label>
        {warnings.length > 0 && (
          <ul className="entry-warnings" aria-label="Hinweise zum Eintrag">
            {warnings.map((w) => (
              <li key={w}>{w}</li>
            ))}
          </ul>
        )}
        <div className="row" style={{ marginTop: 8 }}>
          {!isNew && <button className="danger" onClick={remove}>Löschen</button>}
          {track && <button onClick={() => exportGpx(e, track).catch((err) => alert('Export fehlgeschlagen: ' + (err as Error).message))}>GPX</button>}
          <button className="primary" onClick={save}>Speichern</button>
        </div>
        {saveErr && <div className="err" role="alert" style={{ marginTop: 10 }}>{saveErr}</div>}
        {askDiscard && (
          <div className="unsaved-bar" role="alertdialog" aria-label="Ungespeicherte Änderungen">
            <span>Änderungen wurden nicht gespeichert.</span>
            <button onClick={() => onClose(false)}>Verwerfen</button>
            <button className="primary" onClick={save}>Speichern</button>
            <button className="ghost" onClick={() => setAskDiscard(false)}>Weiter bearbeiten</button>
          </div>
        )}
      </div>
    </div>
  );
}
