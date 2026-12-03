import { useEffect, useState } from 'react';
import { exportBackup, lastBackupAt, parseBackup, restoreBackup, type ParsedBackup } from '../lib/backup';
import { requestPersistentStorage } from '../lib/db';
import { fmtDate } from '../lib/geo';
import { isNative } from '../lib/native';
import type { AppSettings } from '../lib/settings';

const isStandalone = () =>
  window.matchMedia?.('(display-mode: standalone)').matches || (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** Einstellungen → Daten: Backup, Wiederherstellung (mit Vorschau), Speicherstatus */
export default function DataSettings({ settings, onChange, onDataChanged }: { settings: AppSettings; onChange: (s: AppSettings) => void; onDataChanged: () => void }) {
  const [last, setLast] = useState<number | null>(null);
  const [persisted, setPersisted] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, setPending] = useState<ParsedBackup | null>(null);
  const [confirmReplace, setConfirmReplace] = useState(false);

  useEffect(() => {
    lastBackupAt().then((t) => setLast(t ?? null));
    requestPersistentStorage().then(setPersisted);
  }, []);

  const backup = async () => {
    setBusy(true);
    setMsg(null);
    try {
      if (await exportBackup(settings)) {
        setLast(Date.now());
        setMsg({ text: isNative() ? 'Backup erstellt – im Teilen-Dialog z. B. „In Dateien sichern“ (iCloud Drive) wählen.' : 'Backup heruntergeladen.' });
      }
    } catch (e) {
      setMsg({ text: 'Backup fehlgeschlagen: ' + (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const pick = async (file: File) => {
    setMsg(null);
    try {
      setPending(parseBackup(await file.text()));
      setConfirmReplace(false);
    } catch (e) {
      setMsg({ text: (e as Error).message, bad: true });
    }
  };

  const apply = async (mode: 'merge' | 'replace') => {
    if (!pending) return;
    setBusy(true);
    try {
      const s = await restoreBackup(pending, settings, mode);
      onChange(s);
      onDataChanged();
      setMsg({ text: `${pending.entries.length} ${pending.entries.length === 1 ? 'Flug' : 'Flüge'} ${mode === 'replace' ? 'wiederhergestellt' : 'übernommen'}${pending.skipped ? ` · ${pending.skipped} fehlerhafte Einträge übersprungen` : ''}.` });
      setPending(null);
    } catch (e) {
      setMsg({ text: 'Wiederherstellen fehlgeschlagen: ' + (e as Error).message, bad: true });
    } finally {
      setBusy(false);
    }
  };

  const days = last ? Math.floor((Date.now() - last) / 86400000) : null;

  return (
    <div className="card">
      <h2>Daten</h2>
      <p className="small muted" style={{ marginTop: 0 }}>
        Alle Daten liegen nur lokal auf diesem Gerät. Ein Backup sichert Flugbuch, Tracks, eigene Platzdaten, Anflugkarten und Flugzeugfotos.
        openflightmaps-Daten und Offline-Karten lassen sich neu laden und sind nicht enthalten.
      </p>
      <p className="small" style={{ margin: '0 0 10px' }}>
        Letztes Backup: <b>{last ? `${fmtDate(last)} (${days === 0 ? 'heute' : `vor ${days} Tag${days === 1 ? '' : 'en'}`})` : 'noch keins'}</b>
      </p>
      {!isNative() && persisted === false && (
        <div className="err small">
          {isStandalone()
            ? 'Der Browser hat dauerhaftes Speichern nicht bestätigt. Bitte regelmäßig ein Backup erstellen.'
            : 'Im Browser-Tab kann Safari die Daten nach 7 Tagen ohne Nutzung löschen. Über Teilen → „Zum Home-Bildschirm“ installieren und regelmäßig sichern.'}
        </div>
      )}
      <div className="row">
        <button onClick={backup} disabled={busy}>Backup erstellen</button>
        <label className="button-like">
          <input type="file" accept="application/json,.json" style={{ display: 'none' }} onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) pick(f); }} />
          <span>Backup einspielen</span>
        </label>
      </div>
      {msg && <p className={`small ${msg.bad ? 'status-bad' : 'status-ok'}`} role="status">{msg.text}</p>}

      {pending && (
        <div className="restore-box" role="dialog" aria-label="Backup einspielen">
          <p style={{ marginTop: 0 }}>
            <b>Backup{pending.data.createdAt ? ` vom ${fmtDate(pending.data.createdAt)}` : ''}</b>
            <br />
            {pending.entries.length} {pending.entries.length === 1 ? 'Flug' : 'Flüge'} · {pending.tracks.length} GPS-Track{pending.tracks.length === 1 ? '' : 's'}
            {pending.data.blobs ? ` · ${Object.keys(pending.data.blobs).length} Dateien` : ''}
            {pending.skipped > 0 && <span className="status-bad"> · {pending.skipped} fehlerhafte Einträge werden übersprungen</span>}
          </p>
          {confirmReplace ? (
            <>
              <p className="small status-bad">Das aktuelle Flugbuch auf diesem Gerät wird vollständig gelöscht und durch das Backup ersetzt.</p>
              <div className="row">
                <button onClick={() => setConfirmReplace(false)} disabled={busy}>Zurück</button>
                <button className="danger" onClick={() => apply('replace')} disabled={busy}>Ja, ersetzen</button>
              </div>
            </>
          ) : (
            <>
              <p className="small muted">„Hinzufügen“ behält vorhandene Flüge; gleiche Flüge werden durch die Version aus dem Backup ersetzt.</p>
              <div className="row">
                <button onClick={() => setPending(null)} disabled={busy}>Abbrechen</button>
                <button onClick={() => setConfirmReplace(true)} disabled={busy}>Ersetzen …</button>
                <button className="primary" onClick={() => apply('merge')} disabled={busy}>Hinzufügen</button>
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
