import { describe, expect, it } from 'vitest';
import { buildScenario } from '../src/lib/simulator';
import { analyzeTrack, applyTrackValues, parseTrackFile, trackForEntry } from '../src/lib/trackImport';
import type { LogEntry } from '../src/lib/db';
import { DEFAULT_APP_SETTINGS } from '../src/lib/settings';

// Testdaten: simulierte Platzrunde mit Touch-and-Go, in verschiedene Formate geschrieben
const start = Date.UTC(2026, 5, 1, 9, 0, 0);
const pts = buildScenario(49.96, 8.64, 384, 250, start).filter((_, i) => i % 2 === 0); // 2 s Abstand
const iso = (t: number) => new Date(t).toISOString();

const gpx = `<?xml version="1.0"?><gpx version="1.1"><trk><trkseg>${pts
  .map((p) => `<trkpt lat="${p.lat}" lon="${p.lon}"><ele>${p.alt}</ele><time>${iso(p.t)}</time></trkpt>`)
  .join('')}</trkseg></trk></gpx>`;

const kmlGx = `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Placemark><gx:Track>${pts.map((p) => `<when>${iso(p.t)}</when>`).join('')}${pts
  .map((p) => `<gx:coord>${p.lon} ${p.lat} ${p.alt}</gx:coord>`)
  .join('')}</gx:Track></Placemark></Document></kml>`;

const kmlFr24 = `<kml><Document><Folder><name>Route</name>${pts
  .map((p) => `<Placemark><name>x</name><description><![CDATA[<b>Speed:</b> ${Math.round((p.speed ?? 0) * 1.943844)} kt]]></description><TimeStamp><when>${iso(p.t)}</when></TimeStamp><Point><coordinates>${p.lon},${p.lat},${p.alt}</coordinates></Point></Placemark>`)
  .join('')}</Folder></Document></kml>`;

const fr24csv = `Timestamp,UTC,Callsign,Position,Altitude,Speed,Direction\n${pts
  .map((p) => `${p.t / 1000},${iso(p.t)},DMCJD,"${p.lat},${p.lon}",${Math.round(((p.alt ?? 0) - 117) * 3.28084)},${Math.round((p.speed ?? 0) * 1.943844)},250`)
  .join('\n')}`;

const ddmm = (v: number, degDigits: number) => {
  const a = Math.abs(v);
  const deg = Math.floor(a);
  const min = Math.round((a - deg) * 60 * 1000);
  return String(deg).padStart(degDigits, '0') + String(min).padStart(5, '0');
};
const igc = `AXXX001\nHFDTE010626\n${pts
  .map((p) => {
    const d = new Date(p.t);
    const hhmmss = [d.getUTCHours(), d.getUTCMinutes(), d.getUTCSeconds()].map((x) => String(x).padStart(2, '0')).join('');
    const alt = String(Math.round(p.alt ?? 0)).padStart(5, '0');
    return `B${hhmmss}${ddmm(p.lat, 2)}N${ddmm(p.lon, 3)}EA${alt}${alt}`;
  })
  .join('\n')}`;

describe('GPS-Track-Import', () => {
  for (const [name, text, fmt] of [
    ['flug.gpx', gpx, 'GPX'],
    ['flug.kml', kmlGx, 'KML'],
    ['fr24.kml', kmlFr24, 'KML'],
    ['fr24.csv', fr24csv, 'Flightradar24-CSV'],
    ['logger.igc', igc, 'IGC'],
  ] as const) {
    it(`${name}: erkennt Format, Start, Touch-and-Go und Landung`, () => {
      const p = parseTrackFile(text, name);
      expect(p.format).toBe(fmt);
      expect(p.points.length).toBeGreaterThan(100);
      const a = analyzeTrack(p, DEFAULT_APP_SETTINGS, 'D-MCJD', undefined, name);
      expect(a.snap.takeoffs).toBe(2);
      expect(a.snap.landings).toBe(2);
      expect(a.entry.touchAndGos).toBe(1);
      expect(a.entry.flightMin).toBeGreaterThan(9);
      expect(a.entry.offBlock).not.toBeNull();
      expect(new Date(a.entry.date).getUTCDate()).toBe(1);
    });
  }
});

describe('GPS-Track nachträglich zu einem Eintrag', () => {
  // b4takeoff-Format: gx:Track mit <when> und <gx:coord> abwechselnd, Leerzeichen nach den Koordinaten
  const b4t = `<kml xmlns:gx="http://www.google.com/kml/ext/2.2"><Document><Placemark><gx:Track><altitudeMode>absolute</altitudeMode>\n${pts
    .map((p) => `<when>${iso(p.t).replace('.000Z', '+00:00')}</when>\n<gx:coord>${p.lon.toFixed(6)} ${p.lat.toFixed(6)} ${Math.round(p.alt ?? 0)}</gx:coord> `)
    .join('\n')}\n</gx:Track></Placemark></Document></kml>`;
  const manual: LogEntry = {
    id: 'm1', date: Date.UTC(2026, 5, 1, 12), aircraftReg: 'D-MCJD', aircraftType: '', from: 'EDFE', to: 'EDFE',
    offBlock: null, takeoff: null, landing: null, onBlock: null, flightMin: 10, blockMin: 15, landings: 1, touchAndGos: 0,
    pic: 'Ich', role: 'PIC', remarks: 'Platzrunden', createdAt: 0, source: 'manual',
  };

  it('erkennt den Flug und übernimmt Zeiten, Landungen und T&G-Zeiten', () => {
    const r = trackForEntry(parseTrackFile(b4t, '14.11.2026_EDFE_EDFE.kml'), manual, DEFAULT_APP_SETTINGS);
    expect(r.mismatch).toBe(false);
    expect(r.detected.takeoff).not.toBeNull();
    const e = applyTrackValues(manual, r.detected);
    expect(e.id).toBe('m1');
    expect(e.pic).toBe('Ich');
    expect(e.landings).toBe(2);
    expect(e.touchAndGos).toBe(1);
    expect(e.remarks).toMatch(/^Platzrunden · 1× Touch-and-Go \(UTC\): \d\d:\d\d$/);
  });

  it('warnt, wenn der Track nicht zum Eintrag passt', () => {
    const r = trackForEntry(parseTrackFile(b4t, 'x.kml'), { ...manual, date: Date.UTC(2026, 5, 3, 12) }, DEFAULT_APP_SETTINGS);
    expect(r.mismatch).toBe(true);
  });

  it('abweichende Zeiten (Hobbs) sind kein Problem; Flugzeit kann behalten werden', () => {
    // Eintrag am selben Tag, aber Uhrzeiten ganz anders (z. B. abgerechnete Zeit / Ortszeit statt UTC)
    const hobbs = { ...manual, offBlock: Date.UTC(2026, 5, 1, 10), takeoff: Date.UTC(2026, 5, 1, 10, 5), landing: Date.UTC(2026, 5, 1, 10, 30), onBlock: Date.UTC(2026, 5, 1, 10, 36), blockMin: 36, flightMin: 25 };
    const r = trackForEntry(parseTrackFile(b4t, 'x.kml'), hobbs, DEFAULT_APP_SETTINGS);
    expect(r.mismatch).toBe(false);
    expect(r.deviationMin).toBeGreaterThan(30);
    const kept = applyTrackValues(hobbs, r.detected, true);
    expect(kept.blockMin).toBe(36);
    expect(kept.flightMin).toBe(25);
    expect(kept.takeoff).toBe(r.detected.takeoff);
    expect(applyTrackValues(hobbs, r.detected, false).blockMin).toBe(r.detected.blockMin);
  });
});
