import { useMemo, useState } from 'react';
import { deleteDraft, draftToEntry, draftTrack, type Draft } from '../lib/drafts';
import type { AppSettings } from '../lib/settings';
import { exportGpx } from '../lib/export';
import { fmtDate, fmtTime, tzLabel } from '../lib/time';
import { FT_PER_M, KT_PER_MS } from '../lib/geo';
import TrackMap from './TrackMap';
import EntryForm, { emptyEntry } from './EntryForm';

/**
 * Aufzeichnung ohne erkannten Start prüfen: als Flug eintragen (Formular mit angehängter Strecke),
 * als GPX sichern oder – nach Rückfrage – verwerfen.
 */
export default function DraftSheet({ draft, settings, onSettings, onClose }: { draft: Draft; settings: AppSettings; onSettings: (s: AppSettings) => void; onClose: (changed: boolean) => void }) {
  const [form, setForm] = useState(false);
  const [askDiscard, setAskDiscard] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const track = useMemo(() => draftTrack(draft), [draft]);
  const prefill = useMemo(() => draftToEntry(draft, emptyEntry(settings), settings), [draft, settings]);

  const first = draft.points[0];
  const last = draft.points[draft.points.length - 1];
  const maxKt = Math.max(0, ...draft.points.map((p) => (p.speed != null && p.speed >= 0 ? p.speed * KT_PER_MS : 0)));
  const alts = draft.points.map((p) => p.alt).filter((a): a is number => a != null && !isNaN(a));
  const maxAltFt = alts.length ? Math.round((Math.max(...alts) * FT_PER_M) / 10) * 10 : null;

  const discard = async () => {
    try {
      await deleteDraft(draft.id);
      onClose(true);
    } catch (e) {
      setErr('Verwerfen fehlgeschlagen: ' + (e as Error).message);
    }
  };
  const gpx = () =>
    exportGpx({ ...prefill.entry, from: prefill.entry.from || 'Aufzeichnung', to: prefill.entry.to || 'ohne-Start' }, track).catch((e) => setErr('Export fehlgeschlagen: ' + (e as Error).message));

  if (form)
    return (
      <EntryForm
        initial={prefill.entry}
        initialPending={{ ...prefill.pending, file: `Aufzeichnung vom ${fmtDate(first.t)}` }}
        isNew
        settings={settings}
        onSettings={onSettings}
        // Entwurf nur entfernen, wenn die Strecke wirklich am Eintrag hängt – sonst bliebe sie nirgends erhalten
        onSaved={(attached) => (attached ? deleteDraft(draft.id) : Promise.resolve())}
        onClose={(changed) => (changed ? onClose(true) : setForm(false))}
      />
    );

  return (
    <div className="sheet-backdrop" onClick={() => onClose(false)}>
      <div className="sheet" onClick={(ev) => ev.stopPropagation()} role="dialog" aria-label="Aufzeichnung ohne erkannten Start">
        <div className="sheet-head">
          <h3>Aufzeichnung prüfen</h3>
          <button className="ghost close-x" aria-label="Schließen" onClick={() => onClose(false)}>✕</button>
        </div>
        <p className="small" style={{ marginTop: 0 }}>
          In dieser Aufzeichnung wurde <b>kein Start erkannt</b>, deshalb steht noch nichts im Flugbuch. Sie ist gesichert und zählt erst, wenn du sie als Flug einträgst.
        </p>
        <TrackMap track={track} settings={settings} />
        <p className="small muted" style={{ margin: '6px 0 12px' }}>
          {fmtDate(first.t)} · {fmtTime(first.t)}–{fmtTime(last.t)} {tzLabel()} · {draft.aircraftReg || 'ohne Kennzeichen'} · {draft.points.length} Punkte
          {maxKt > 0 && ` · max. ${Math.round(maxKt)} kt`}
          {maxAltFt != null && ` · max. ${maxAltFt} ft (GPS)`}
        </p>
        {err && <div className="err" role="alert">{err}</div>}
        <button className="primary action-btn" onClick={() => setForm(true)}>Als Flug eintragen</button>
        <p className="small muted" style={{ margin: '4px 0 12px' }}>Öffnet das Formular mit Datum, Plätzen und Off-/On-Block aus der Aufzeichnung. Start, Landung und Landungen bitte selbst eintragen.</p>
        <div className="row">
          <button onClick={gpx}>Als GPX sichern</button>
          {askDiscard ? (
            <>
              <button onClick={() => setAskDiscard(false)}>Behalten</button>
              <button className="danger" onClick={discard}>Endgültig verwerfen</button>
            </>
          ) : (
            <button className="danger" onClick={() => setAskDiscard(true)}>Verwerfen …</button>
          )}
        </div>
        {askDiscard && <p className="small muted" style={{ marginBottom: 0 }}>Verwerfen löscht die Aufzeichnung auf diesem Gerät. Das lässt sich nicht rückgängig machen.</p>}
      </div>
    </div>
  );
}
