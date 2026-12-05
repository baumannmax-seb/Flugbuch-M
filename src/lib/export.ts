import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import type { LogEntry, Track } from './db';
import { fmtDate, fmtTime } from './geo';
import { tzLabel } from './time';
import { isNative } from './native';

/**
 * Datei an den Nutzer übergeben.
 * - Native iOS-App: In WKWebView funktionieren <a download>-Links nicht. Datei wird daher in den
 *   App-Cache geschrieben und über den iOS-Teilen-Dialog angeboten („In Dateien sichern“, AirDrop, Mail …).
 * - Browser: klassischer Download.
 * Gibt false zurück, wenn der Nutzer den Teilen-Dialog abgebrochen hat.
 */
export async function download(name: string, content: string, mime: string): Promise<boolean> {
  name = name.replace(/[\\/:*?"<>|\s]+/g, '_');
  if (isNative()) {
    const { uri } = await Filesystem.writeFile({ path: name, data: content, directory: Directory.Cache, encoding: Encoding.UTF8 });
    try {
      await Share.share({ title: name, files: [uri] });
      return true;
    } catch (e) {
      if (/cancel/i.test((e as Error)?.message ?? '')) return false;
      throw e;
    }
  }
  const blob = new Blob([content], { type: mime });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = name;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 10000);
  return true;
}

const COLS = (): [string, (e: LogEntry) => string | number][] => [
  [`Datum (${tzLabel()})`, (e) => fmtDate(e.date)],
  ['Kennzeichen', (e) => e.aircraftReg],
  ['Muster', (e) => e.aircraftType],
  ['Von', (e) => e.from],
  ['Nach', (e) => e.to],
  [`Off-Block (${tzLabel()})`, (e) => fmtTime(e.offBlock)],
  [`Start (${tzLabel()})`, (e) => fmtTime(e.takeoff)],
  [`Landung (${tzLabel()})`, (e) => fmtTime(e.landing)],
  [`On-Block (${tzLabel()})`, (e) => fmtTime(e.onBlock)],
  // Begriffe nach EASA / b4takeoff
  ['Flugzeit (min, Off-/On-Block)', (e) => e.blockMin],
  ['Betriebszeit (min, Start–Landung)', (e) => e.flightMin],
  ['Landungen', (e) => e.landings],
  ['Touch-and-Go', (e) => e.touchAndGos],
  ['PIC', (e) => e.pic],
  ['Funktion', (e) => e.role],
  ['Fluglehrer', (e) => e.instructor ?? ''],
  ['Flugschüler', (e) => e.student ?? ''],
  ['Bemerkungen', (e) => e.remarks],
];

export function exportCsv(entries: LogEntry[]) {
  const esc = (v: string | number) => {
    const s = String(v ?? '');
    return /[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const cols = COLS();
  const rows = [cols.map((c) => c[0]).join(';'), ...[...entries].reverse().map((e) => cols.map((c) => esc(c[1](e))).join(';'))];
  // BOM, damit Excel Umlaute korrekt liest
  return download(`flugbuch-${new Date().toISOString().slice(0, 10)}.csv`, '﻿' + rows.join('\n'), 'text/csv;charset=utf-8');
}

export function exportGpx(entry: LogEntry, track: Track) {
  const pts = track.points
    .map((p) => `<trkpt lat="${p.lat.toFixed(6)}" lon="${p.lon.toFixed(6)}">${p.alt != null ? `<ele>${p.alt.toFixed(1)}</ele>` : ''}<time>${new Date(p.t).toISOString()}</time></trkpt>`)
    .join('\n');
  const wpts = track.events
    .map((e) => `<wpt lat="${e.lat.toFixed(6)}" lon="${e.lon.toFixed(6)}"><time>${new Date(e.t).toISOString()}</time><name>${e.type === 'takeoff' ? 'Start' : e.kind === 'touch_and_go' ? 'Touch-and-Go' : 'Landung'}</name></wpt>`)
    .join('\n');
  const gpx = `<?xml version="1.0" encoding="UTF-8"?>
<gpx version="1.1" creator="Flugbuch M" xmlns="http://www.topografix.com/GPX/1/1">
${wpts}
<trk><name>${entry.from}-${entry.to} ${fmtDate(entry.date)}</name><trkseg>
${pts}
</trkseg></trk>
</gpx>`;
  return download(`flug-${entry.from}-${entry.to}-${new Date(entry.date).toISOString().slice(0, 10)}.gpx`, gpx, 'application/gpx+xml');
}
