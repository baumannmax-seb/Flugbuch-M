import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { db, type LogEntry } from '../src/lib/db';
import { Recorder, saveRetryWaits, worthKeeping } from '../src/lib/recorder';
import { deleteDraft, draftToEntry, listDrafts, type Draft } from '../src/lib/drafts';
import { DEFAULT_APP_SETTINGS } from '../src/lib/settings';
import type { GpsPoint } from '../src/lib/flightDetector';

saveRetryWaits.splice(0, saveRetryWaits.length, 1, 1);
vi.mock('../src/lib/native', () => ({ watchLocation: async () => () => {}, isNative: () => false }));

const KT = 0.514444; // m/s je kt
const T0 = Date.UTC(2026, 11, 19, 10);

/** Punkte im Sekundentakt nach Norden: [Dauer s, Geschwindigkeit kt, Höhe m] je Abschnitt; `gap` = Abschnitt ohne Punkte */
function track(parts: ([number, number, number] | ['gap', number])[]): GpsPoint[] {
  const pts: GpsPoint[] = [];
  let t = T0;
  let lat = 50;
  for (const part of parts) {
    if (part[0] === 'gap') {
      t += part[1] * 1000;
      lat += (part[1] * 60 * KT) / 111320; // Flugzeug bewegt sich in der Lücke weiter
      continue;
    }
    const [sec, kt, alt] = part;
    for (let i = 0; i < sec; i++) {
      t += 1000;
      lat += (kt * KT) / 111320;
      pts.push({ t, lat, lon: 8.5, alt, speed: kt * KT, track: 0, acc: 5 });
    }
  }
  return pts;
}

/**
 * Flug, bei dem das GPS genau während Startlauf und Steigflug aussetzt (iOS im Hintergrund):
 * danach nur noch Reiseflug in konstanter Höhe – der Steigflug, der den Start bestätigt, fehlt.
 */
const missedTakeoff = () => track([[60, 0, 120], [60, 8, 120], ['gap', 240], [600, 85, 700], [120, 70, 400], [60, 20, 120], [120, 0, 120]]);

const feedAll = (r: Recorder, pts: GpsPoint[]) => {
  r.start('gps');
  const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
  for (const p of pts) feed(p);
};

describe('Aufzeichnung ohne erkannten Start → Entwurf', () => {
  it('verwirft die Aufzeichnung nicht, sondern behält sie als Entwurf (zählt nicht im Flugbuch)', async () => {
    const pts = missedTakeoff();
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    feedAll(r, pts);
    expect(r.state.snap!.takeoffs).toBe(0); // Szenario: Erkennung hat den Start wirklich verpasst
    await r.stop();

    expect(r.state.active).toBe(false);
    expect(r.state.error).toBeNull();
    expect(r.state.info).toMatch(/Entwurf/);
    expect(await db.listEntries()).toHaveLength(0);
    const drafts = await listDrafts();
    expect(drafts).toHaveLength(1);
    expect(drafts[0].points).toHaveLength(pts.length);
    // laufende Sicherung ist aufgeräumt – nach einem Neustart läuft keine Aufzeichnung wieder an
    expect((await db.kvKeys()).some((k) => k.startsWith('activeChunk:') || k === 'activeSession')).toBe(false);
    const r2 = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    await r2.restore();
    expect(r2.state.active).toBe(false);
    expect(await listDrafts()).toHaveLength(1); // auch nach Neustart noch da

    await deleteDraft(drafts[0].id);
    expect(await listDrafts()).toHaveLength(0);
  });

  it('legt keinen Entwurf an, wenn das Gerät nicht in Fahrt war (gestartet und gleich wieder beendet)', async () => {
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    feedAll(r, track([[90, 0, 120], [30, 6, 120]]));
    await r.stop();
    expect(r.state.info).toBeNull();
    expect(await listDrafts()).toHaveLength(0);
  });

  it('ignoriert einzelne ungenaue Ausreißer bei der Entscheidung', () => {
    const still = track([[120, 0, 120]]);
    for (let i = 10; i < 14; i++) still[i] = { ...still[i], speed: 60 * KT, acc: 500 };
    expect(worthKeeping(still, DEFAULT_APP_SETTINGS.detector)).toBe(false);
    expect(worthKeeping(missedTakeoff(), DEFAULT_APP_SETTINGS.detector)).toBe(true);
  });

  it('Simulationen ohne Start ergeben keinen Entwurf', async () => {
    vi.stubGlobal('window', { setInterval: () => 0 }); // Simulator-Takt im Test nicht laufen lassen
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    r.start('sim', { lat: 50, lon: 8.5, elevFt: 400, speedup: 1 });
    const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
    for (const p of missedTakeoff()) feed(p);
    await r.stop();
    vi.unstubAllGlobals();
    expect(await listDrafts()).toHaveLength(0);
  });

  it('wandelt eine früher nicht gespeicherte Aufzeichnung ohne Start beim nächsten Start in einen Entwurf um', async () => {
    const pts = missedTakeoff();
    await db.set('unsaved:alt', { id: 'alt', source: 'gps', startedAt: pts[0].t, points: pts, aircraftReg: 'D-MABC', finished: true });
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    await r.restore();
    expect((await db.kvKeys()).includes('unsaved:alt')).toBe(false);
    const drafts = await listDrafts();
    expect(drafts.map((d) => d.id)).toEqual(['alt']);
    expect(drafts[0].aircraftReg).toBe('D-MABC');
    await deleteDraft('alt');
  });

  it('bleibt aktiv mit Fehlermeldung, wenn auch der Entwurf nicht gesichert werden kann', async () => {
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    feedAll(r, missedTakeoff());
    const spy = vi.spyOn(db, 'set').mockRejectedValue(new Error('kaputt'));
    await r.stop();
    expect(r.state.active).toBe(true); // nichts verloren, erneuter Versuch möglich
    expect(r.state.error).toMatch(/nicht gespeichert/);
    spy.mockRestore();
    await r.stop();
    expect(r.state.active).toBe(false);
    expect(await listDrafts()).toHaveLength(1);
    for (const d of await listDrafts()) await deleteDraft(d.id);
  });
});

/** wie das leere Formular (EntryForm.emptyEntry, hier ohne Leaflet-Import) */
const base = (): LogEntry => ({
  id: 'neu', date: T0, aircraftReg: '', aircraftType: '', from: '', to: '', offBlock: null, takeoff: null, landing: null, onBlock: null,
  flightMin: 0, blockMin: 0, landings: 1, touchAndGos: 0, pic: 'Max', role: 'PIC', remarks: '', createdAt: T0, source: 'manual',
});

describe('Entwurf als Flug eintragen', () => {
  it('füllt Datum, Kennzeichen, Besatzung und Off-/On-Block vor; Start und Landung bleiben offen', () => {
    const pts = missedTakeoff();
    const settings = { ...DEFAULT_APP_SETTINGS, pilotName: 'Max', aircraft: [{ reg: 'D-MABC', type: 'C42', cls: 'UL' as const }] };
    const d: Draft = { id: 'x', points: pts, aircraftReg: 'D-MABC', crew: { role: 'DUAL', instructor: 'Fluglehrer F', student: '' }, savedAt: Date.now() };
    const { entry, pending } = draftToEntry(d, base(), settings);
    expect(entry.aircraftReg).toBe('D-MABC');
    expect(entry.aircraftType).toBe('C42');
    expect(entry.role).toBe('DUAL');
    expect(entry.instructor).toBe('Fluglehrer F');
    expect(entry.pic).toBe('Fluglehrer F');
    expect(entry.takeoff).toBeNull();
    expect(entry.landing).toBeNull();
    // Off-Block: erste Bewegung (nach 60 s Stand), On-Block: letzte Bewegung
    expect(entry.offBlock).toBeGreaterThanOrEqual(pts[60].t - 1000);
    expect(entry.offBlock).toBeLessThanOrEqual(pts[65].t);
    expect(entry.onBlock).toBeGreaterThan(pts[pts.length - 200].t);
    expect(entry.blockMin).toBeGreaterThan(15);
    // ganze Aufzeichnung hängt an, kein „anderer Tag“-Hinweis
    expect(pending.track.points).toHaveLength(pts.length);
    expect(pending.mismatch).toBe(false);
  });
});
