import { useState } from 'react';
import type { Recorder, RecorderState } from '../lib/recorder';
import type { AppSettings } from '../lib/settings';
import { fmtDuration } from '../lib/geo';
import RecIcon from './RecIcon';

const PHASE_TXT = { GROUND: 'Am Boden', AIRBORNE: 'In der Luft', ROLLOUT: 'Ausrollen' } as const;

const mmss = (ms: number) => {
  const s = Math.ceil(ms / 1000);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
};

/** Countdown bis zum automatischen Flugende mit „Noch nicht beenden“ – im Panel und im Navi */
export function EndCountdown({ rec, recorder, settings, compact = false }: { rec: RecorderState; recorder: Recorder; settings: AppSettings; compact?: boolean }) {
  const left = rec.snap?.endsInMs;
  if (!rec.active || left == null) return null;
  return (
    <div className={`end-countdown ${compact ? 'compact' : ''}`} role="status">
      <span>
        {settings.multiLeg ? 'Etappe' : 'Flug'} wird in <b>{mmss(left)}</b> gespeichert
        {!compact && ' (Stillstand nach der Landung)'}
      </span>
      <button onClick={() => recorder.postponeEnd()}>Noch nicht beenden</button>
    </div>
  );
}

/** Laufende Aufzeichnung auf der Übersicht: Phase, Zahlen, Countdown, Navi und Beenden */
export default function RecordingPanel({ recorder, rec, settings, onOpenNav }: { recorder: Recorder; rec: RecorderState; settings: AppSettings; onOpenNav: () => void }) {
  const [confirmStop, setConfirmStop] = useState(false);
  const s = rec.snap;
  return (
    <div className="fly-page">
      <p className="eyebrow rec" style={{ marginTop: 8 }}>
        <RecIcon size={18} spinning /> Aufzeichnung läuft {rec.source === 'sim' && '· Simulator'}
      </p>
      <p className="serif" style={{ fontSize: 34, fontWeight: 700, margin: '0 0 6px' }}>{s ? (s.takeoffPending ? 'Startlauf …' : PHASE_TXT[s.phase]) : '–'}</p>
      {rec.info && <div className="info-note" role="status">✓ {rec.info}</div>}
      <div className="kpis">
        <div className="kpi"><div className="v">{fmtDuration(s?.airborneMs ?? 0)}</div><div className="l">Betriebszeit</div></div>
        <div className="kpi"><div className="v">{s?.landings ?? 0}</div><div className="l">Landungen</div></div>
        <div className="kpi"><div className="v">{s?.touchAndGos ?? 0}</div><div className="l">Touch&Go</div></div>
      </div>
      <EndCountdown rec={rec} recorder={recorder} settings={settings} />
      <p className="small muted">
        {rec.points.length} GPS-Punkte
        {s && s.rejectedTakeoffs > 0 && ` · ${s.rejectedTakeoffs}× Startlauf ohne Steigflug verworfen`} · Flug endet automatisch {Math.round(settings.detector.flightEndSec / 60)} min nach der letzten Landung im Stillstand.
      </p>
      {rec.error && <div className="err" role="alert">{rec.error}</div>}
      <div className="fly-spacer" />
      <div className="fly-action">
        {confirmStop && s && s.takeoffs === 0 && rec.source === 'gps' && (
          <p className="small info-note" style={{ margin: '0 0 8px' }}>Noch kein Start erkannt. Beim Beenden bleibt die Aufzeichnung als Entwurf erhalten – du kannst sie danach auf der Übersicht prüfen und als Flug eintragen.</p>
        )}
        {confirmStop ? (
          <div className="row">
            <button className="action-btn secondary" onClick={() => setConfirmStop(false)}>Weiter aufzeichnen</button>
            <button className="danger action-btn secondary" onClick={() => { setConfirmStop(false); recorder.stop(); }}>Ja, beenden</button>
          </div>
        ) : (
          <button className="danger action-btn secondary" onClick={() => setConfirmStop(true)}>Aufzeichnung beenden</button>
        )}
        <button className="primary action-btn" onClick={onOpenNav}>Navi öffnen</button>
      </div>
    </div>
  );
}
