import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { db, type LogEntry } from '../src/lib/db';
import { Recorder } from '../src/lib/recorder';
import { buildScenario } from '../src/lib/simulator';
import { DEFAULT_APP_SETTINGS } from '../src/lib/settings';
import type { GpsPoint } from '../src/lib/flightDetector';

vi.mock('../src/lib/native', () => ({ watchLocation: async () => () => {}, isNative: () => false }));

const fly = (r: Recorder) => {
  r.start('gps');
  const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
  // Szenario ohne die Stillstandsphase am Ende → Flug endet erst durch stop()
  for (const p of buildScenario(50, 8.5, 400, 250, Date.UTC(2026, 5, 1, 10)).slice(0, -150)) feed(p);
};

describe('Recorder – Speichern', () => {
  it('verliert den Flug nicht, wenn das Speichern fehlschlägt, und speichert ihn beim nächsten Start', async () => {
    const saved: LogEntry[] = [];
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, (e) => saved.push(e));
    fly(r);
    const spy = vi.spyOn(db, 'putEntry').mockRejectedValueOnce(Object.assign(new Error('voll'), { name: 'QuotaExceededError' }));
    await r.stop();
    expect(r.state.active).toBe(false); // App hängt nicht in „Flug läuft“ fest
    expect(r.state.error).toMatch(/Gerätespeicher voll/);
    expect(saved).toHaveLength(0);
    expect((await db.kvKeys()).some((k) => k.startsWith('unsaved:'))).toBe(true);
    spy.mockRestore();

    // nächster App-Start
    const r2 = new Recorder(() => DEFAULT_APP_SETTINGS, (e) => saved.push(e));
    await r2.restore();
    expect(saved).toHaveLength(1);
    expect(saved[0].takeoff).not.toBeNull();
    expect((await db.listEntries()).length).toBe(1);
    expect((await db.kvKeys()).some((k) => k.startsWith('unsaved:'))).toBe(false);
    expect(r2.state.active).toBe(false);
  });

  it('bleibt aktiv (erneuter Versuch möglich), wenn gar nichts gesichert werden kann', async () => {
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    fly(r);
    const p1 = vi.spyOn(db, 'putEntry').mockRejectedValue(new Error('kaputt'));
    const p2 = vi.spyOn(db, 'set').mockRejectedValue(new Error('kaputt'));
    await r.stop();
    expect(r.state.active).toBe(true);
    expect(r.state.error).toMatch(/nicht gespeichert/);
    p1.mockRestore();
    p2.mockRestore();
    await r.stop(); // zweiter Versuch klappt
    expect(r.state.active).toBe(false);
    expect(r.state.savedEntryId).not.toBeNull();
  });
});

describe('Recorder – laufende Sicherung', () => {
  it('sichert nur neue Punkte in Abschnitten und setzt sie nach einem Neustart wieder zusammen', async () => {
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    r.start('gps');
    const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
    const pts = buildScenario(50, 8.5, 400, 250, Date.UTC(2026, 5, 1, 10)).slice(0, 400);
    for (const p of pts) {
      feed(p);
      await new Promise((res) => setTimeout(res, 0)); // Schreibvorgänge abschließen lassen
    }
    await new Promise((res) => setTimeout(res, 20));
    const keys = (await db.kvKeys()).filter((k) => k.startsWith('activeChunk:'));
    expect(keys.length).toBeGreaterThan(10);
    // kein Abschnitt enthält den ganzen Track
    for (const k of keys) expect((await db.get<GpsPoint[]>(k))!.length).toBeLessThan(20);

    // „Absturz“: neue Instanz stellt die Aufzeichnung wieder her
    const r2 = new Recorder(() => DEFAULT_APP_SETTINGS, () => {});
    await r2.restore();
    expect(r2.state.active).toBe(true);
    expect(r2.state.points.length).toBeGreaterThan(pts.length - 12);
    expect(r2.state.points.map((p) => p.t)).toEqual(pts.slice(0, r2.state.points.length).map((p) => p.t));
    await r2.stop();
    expect((await db.kvKeys()).filter((k) => k.startsWith('activeChunk:') || k === 'activeSession')).toEqual([]);
  });
});
