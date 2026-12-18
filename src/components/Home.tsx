import type { LogEntry } from '../lib/db';
import type { Draft } from '../lib/drafts';
import type { AppSettings } from '../lib/settings';
import { fmtDate, fmtDuration, fmtTime } from '../lib/geo';
import { classesInUse, classOf, entryMinutes, flightTime, paxCurrency, totals } from '../lib/stats';
import { yearOf } from '../lib/time';
import type { Recorder, RecorderState } from '../lib/recorder';
import RecordingPanel from './RecordingPanel';
import AircraftArt, { defaultAircraft } from './AircraftArt';
import RecIcon from './RecIcon';
import { pressable } from '../lib/a11y';
import { useEffect, useState } from 'react';

const DAY = 86400000;

/**
 * Startbildschirm: Flugzeug, wichtigste Kennzahlen, Passagier-Gültigkeit,
 * die letzten Flüge und unten „Flug starten“ (Daumenbereich).
 */
export default function Home({
  entries,
  settings,
  rec,
  recorder,
  onStartFlight,
  onOpenLog,
  onOpenEntry,
  onOpenMap,
  onOpenNav,
  lastBackup,
  onBackup,
  drafts = [],
  onOpenDraft,
}: {
  entries: LogEntry[];
  settings: AppSettings;
  rec: RecorderState;
  recorder: Recorder;
  onStartFlight: () => void;
  onOpenLog: () => void;
  onOpenEntry: (e: LogEntry) => void;
  onOpenMap: () => void;
  onOpenNav: () => void;
  lastBackup: number | null;
  onBackup: () => void;
  /** Aufzeichnungen ohne erkannten Start, die noch geprüft werden müssen */
  drafts?: Draft[];
  onOpenDraft?: (d: Draft) => void;
}) {
  const [savedDismissed, setSavedDismissed] = useState(false);
  // neuer gespeicherter Flug → Hinweis wieder zeigen
  useEffect(() => setSavedDismissed(false), [rec.savedEntryId, rec.active]);
  const now = Date.now();
  const ac = defaultAircraft(settings);
  const basis = settings.logbook.timeBasis;
  const total = totals(entries, basis);
  const thisYear = yearOf(now);
  const yearMin = totals(entries.filter((e) => yearOf(flightTime(e)) === thisYear), basis).min;

  // Passagiermitnahme für die Klasse des Standard-Luftfahrzeugs (sonst die meistgeflogene Klasse)
  const paxCls = ac?.reg ? classOf(ac.reg, settings) : classesInUse(entries, settings)[0] ?? 'UL';
  const pax = paxCurrency(entries, settings, paxCls, now);
  const lastFlight = entries[0];
  const recent = entries.slice(0, 3);

  // Backup-Erinnerung: noch nie gesichert, oder neue Flüge seit über 30 Tagen ungesichert
  const unsaved = lastBackup == null ? entries.length : entries.filter((e) => e.createdAt > lastBackup).length;
  const backupDue = !rec.active && unsaved > 0 && (lastBackup == null || now - lastBackup > 30 * DAY);

  // Während der Aufzeichnung zeigt die Übersicht den laufenden Flug
  if (rec.active) return <RecordingPanel recorder={recorder} rec={rec} settings={settings} onOpenNav={onOpenNav} />;

  const savedIds = rec.savedEntryIds.length ? rec.savedEntryIds : rec.savedEntryId ? [rec.savedEntryId] : [];
  const savedEntries = savedDismissed ? [] : savedIds.map((id) => entries.find((e) => e.id === id)).filter((e): e is LogEntry => !!e);
  const savedEntry = savedEntries[0];

  return (
    <div className="fly-page home">
      {savedEntry && (
        <div className="saved-card" role="status">
          <button className="ghost close-x" aria-label="Hinweis schließen" onClick={() => setSavedDismissed(true)}>✕</button>
          <b className="serif" style={{ fontSize: 19 }}>✓ {savedEntries.length > 1 ? `${savedEntries.length} Flüge gespeichert` : 'Flug gespeichert'}</b>
          {savedEntries.length > 1 && <div className="small muted" style={{ marginTop: 2 }}>Nach Full-Stop neu gestartet – je Flug ein Eintrag.</div>}
          {savedEntries.map((e) => (
            <div key={e.id}>
              <div style={{ margin: '4px 0 4px' }}>
                {e.from || '?'} → {e.to || '?'} · {e.landings} Landung{e.landings === 1 ? '' : 'en'}
                {e.touchAndGos ? `, davon ${e.touchAndGos} Touch-and-Go` : ''} · {fmtDuration(entryMinutes(e, basis) * 60000)} h
              </div>
              <button className="link" style={{ marginBottom: 4 }} onClick={() => onOpenEntry(e)}>Ansehen und ergänzen</button>
            </div>
          ))}
        </div>
      )}
      {rec.error && <div className="err" role="alert">{rec.error}</div>}
      {rec.info && !savedEntry && !rec.error && <div className="info-note" role="status">{rec.info}</div>}
      {drafts.map((d) => (
        <div key={d.id} className="backup-hint draft-hint" style={{ marginTop: 0, marginBottom: 8 }} role="status">
          <span>
            Aufzeichnung vom {fmtDate(d.points[0].t)}, {fmtTime(d.points[0].t)} ohne erkannten Start – noch nicht im Flugbuch.
          </span>
          <button onClick={() => onOpenDraft?.(d)}>Prüfen</button>
        </div>
      ))}
      {backupDue && (
        <div className="backup-hint" style={{ marginTop: 0, marginBottom: 8 }} role="status">
          <span>
            {lastBackup == null ? 'Noch kein Backup' : `Letztes Backup vor ${Math.floor((now - lastBackup) / DAY)} Tagen`} – {unsaved} {unsaved === 1 ? 'Flug ist' : 'Flüge sind'} nur auf diesem Gerät gespeichert.
          </span>
          <button onClick={onBackup}>Sichern</button>
        </div>
      )}
      <div className="home-art">
        <AircraftArt ac={ac ?? { reg: '', type: '' }} />
      </div>

      {entries.length > 0 ? (
        <>
          <div className="kpis">
            <div className="kpi"><div className="v">{fmtDuration(total.min * 60000)}</div><div className="l">Flugstunden</div></div>
            <div className="kpi"><div className="v">{total.n}</div><div className="l">Flüge</div></div>
            <div className="kpi"><div className="v">{total.ldg}</div><div className="l">Landungen</div></div>
          </div>

          <div className="home-facts">
            <div className={`fact ${pax.ok ? (pax.soon ? 'warn' : 'ok') : 'bad'}`}>
              <span className="dot" />
              <div>
                <b>Passagiere</b>
                <span>{paxCls} · {pax.ok ? `bis ${fmtDate(pax.validUntil!)}` : `${pax.ldg90}/3 Ldg in 90 Tagen`}</span>
              </div>
            </div>
            <div className="fact">
              <div>
                <b>{fmtDuration(yearMin * 60000)} h</b>
                <span>in {thisYear}</span>
              </div>
            </div>
            {lastFlight && (
              <div className="fact">
                <div>
                  <b>{Math.max(0, Math.floor((now - flightTime(lastFlight)) / DAY))} Tage</b>
                  <span>seit dem letzten Flug</span>
                </div>
              </div>
            )}
          </div>

          <p className="eyebrow" style={{ marginTop: 18 }}>Letzte Flüge</p>
          {recent.map((e) => (
            <div key={e.id} className="entry compact" {...pressable(() => onOpenEntry(e))}>
              <div className="route">{e.from || '?'} → {e.to || '?'}</div>
              <div className="time">{fmtDuration(entryMinutes(e, basis) * 60000)}</div>
              <div className="meta">{fmtDate(flightTime(e))} · {fmtTime(e.takeoff)} · {e.aircraftReg || '—'}</div>
              <div className="meta" style={{ textAlign: 'right' }}>{e.landings} Ldg</div>
            </div>
          ))}
          <button className="link" style={{ marginTop: 10 }} onClick={onOpenLog}>Ganzes Flugbuch</button>
        </>
      ) : (
        <div className="hero" style={{ display: 'block', paddingTop: 0 }}>
          <h2>Dein erster Flug</h2>
          <p>Starte vor dem Rollen – Start, Landungen, Touch-and-Gos sowie Off- und On-Block werden automatisch erkannt und eingetragen.</p>
        </div>
      )}

      <div className="fly-spacer" />
      <div className="fly-action">
        {rec.active ? (
          <button className="primary action-btn" onClick={onOpenNav}>
            <RecIcon size={34} spinning />
            Flug läuft – Navi öffnen
          </button>
        ) : (
          <button className="primary action-btn" onClick={onStartFlight}>
            <RecIcon size={34} />
            Flug starten
          </button>
        )}
        {!rec.active && (
          <button className="link map-only" onClick={onOpenMap}>Nur Karte ansehen – ohne Aufzeichnung</button>
        )}
      </div>
    </div>
  );
}
