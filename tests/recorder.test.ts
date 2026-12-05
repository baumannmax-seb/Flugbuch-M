import 'fake-indexeddb/auto';
import { describe, expect, it, vi } from 'vitest';
import { db, type LogEntry } from '../src/lib/db';
import { Recorder, saveRetryWaits, touchAndGoRemark } from '../src/lib/recorder';
import { buildScenario } from '../src/lib/simulator';
import { DEFAULT_APP_SETTINGS } from '../src/lib/settings';
import type { GpsPoint } from '../src/lib/flightDetector';

// Wartezeiten zwischen Speicherversuchen im Test verkürzen
saveRetryWaits.splice(0, saveRetryWaits.length, 1, 1);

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

describe('Recorder – Flugende', () => {
  const run = async (multiLeg: boolean, postpone = false) => {
    const saved: LogEntry[] = [];
    const r = new Recorder(() => ({ ...DEFAULT_APP_SETTINGS, multiLeg }), (e) => saved.push(e));
    r.start('gps');
    const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
    const pts = buildScenario(50, 8.5, 400, 250, Date.UTC(2026, 5, 2, 10));
    let postponed = false;
    for (const p of pts) {
      if (!r.state.active) break;
      feed(p);
      const left = r.state.snap?.endsInMs;
      if (postpone && !postponed && left != null && left < 30000) {
        postponed = true;
        r.postponeEnd();
        expect(r.state.snap?.endsInMs).toBe(DEFAULT_APP_SETTINGS.detector.flightEndSec * 1000);
      }
    }
    // automatisches Flugende speichert asynchron – warten, bis das Speichern fertig ist (statt fester Wartezeit;
    // auf langsamen Rechnern wie dem macOS-Runner reichen ein paar Millisekunden nicht)
    await vi.waitFor(() => expect((r as unknown as { stopping: boolean }).stopping).toBe(false), { timeout: 5000 });
    await new Promise((res) => setTimeout(res, 0));
    return { r, saved, postponed };
  };

  it('zeigt die Restzeit bis zum automatischen Flugende und speichert danach', async () => {
    const { r, saved } = await run(false);
    expect(saved).toHaveLength(1);
    expect(r.state.active).toBe(false);
  });

  it('Mehr-Etappen: nach dem automatischen Flugende läuft die Aufzeichnung weiter', async () => {
    const { r, saved } = await run(true);
    expect(saved).toHaveLength(1);
    expect(r.state.active).toBe(true);
    expect(r.state.info).toMatch(/nächste Etappe/);
    expect(r.state.points).toHaveLength(0);
    await r.stop(); // ohne Start → kein weiterer Eintrag
    expect(saved).toHaveLength(1);
  });

  it('„Noch nicht beenden“ schiebt das Flugende auf', async () => {
    const { r, saved, postponed } = await run(false, true);
    expect(postponed).toBe(true);
    // Szenario endet, bevor die verlängerte Wartezeit abläuft → Aufzeichnung läuft noch
    expect(r.state.active).toBe(true);
    expect(saved).toHaveLength(0);
  });
});

describe('Recorder – Speichern nach Hintergrund (iOS trennt die Datenbank)', () => {
  it('speichert mit neuer Verbindung, wenn der erste Versuch scheitert', async () => {
    const saved: LogEntry[] = [];
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, (e) => saved.push(e));
    fly(r);
    const spy = vi.spyOn(db, 'putTrack').mockRejectedValueOnce(Object.assign(new Error('Connection to Indexed Database server lost. Refresh the page to try again'), { name: 'UnknownError' }));
    await r.stop();
    spy.mockRestore();
    expect(r.state.error).toBeNull();
    expect(r.state.savedEntryId).not.toBeNull();
    expect(saved).toHaveLength(1);
  });

  it('wiederholt das Speichern beim Wechsel in den Vordergrund – ohne App-Neustart', async () => {
    const saved: LogEntry[] = [];
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, (e) => saved.push(e));
    fly(r);
    const spy = vi.spyOn(db, 'putEntry').mockRejectedValue(Object.assign(new Error('lost'), { name: 'UnknownError' }));
    await r.stop();
    expect(r.state.active).toBe(false);
    expect(saved).toHaveLength(0);
    spy.mockRestore();
    await r.retryPendingSaves();
    expect(saved).toHaveLength(1);
    expect(r.state.error).toBeNull();
    expect(r.state.savedEntryId).toBe(saved[0].id);
    expect((await db.kvKeys()).some((k) => k.startsWith('unsaved:'))).toBe(false);
  });
});

describe('Bemerkung mit Touch-and-Go-Zeiten', () => {
  it('listet die Aufsetzzeiten der Touch-and-Gos', () => {
    const t = (hm: string) => Date.parse(`2026-12-05T${hm}:30Z`);
    const l = [
      { t: t('14:14'), kind: 'touch_and_go' },
      { t: t('14:19'), kind: 'touch_and_go' },
      { t: t('14:59'), kind: 'full_stop' },
    ];
    expect(touchAndGoRemark(l)).toBe('2× Touch-and-Go (UTC): 14:14, 14:19');
    expect(touchAndGoRemark([{ t: t('14:59'), kind: 'full_stop' }])).toBe('');
  });
});

describe('Full-Stop mit neuem Start → eigener Flug', () => {
  it('teilt die Aufzeichnung in zwei Einträge, Touch-and-Gos bleiben im Flug', async () => {
    const t0 = Date.UTC(2026, 5, 2, 10);
    const a = buildScenario(50, 8.5, 400, 250, t0).slice(0, -150);
    const last = a[a.length - 1];
    // 60 s Halt am Rollhalt (kürzer als das automatische Flugende), dann zweiter Flug
    const hold: GpsPoint[] = Array.from({ length: 60 }, (_, i) => ({ ...last, t: last.t + (i + 1) * 1000, speed: 0 }));
    const startB = hold[hold.length - 1].t + 1000;
    const b0 = buildScenario(50, 8.5, 400, 250, 0);
    const b = b0.map((p) => ({ ...p, t: p.t - b0[0].t + startB })).slice(0, -150);
    const saved: LogEntry[] = [];
    const r = new Recorder(() => DEFAULT_APP_SETTINGS, (e) => saved.push(e));
    r.start('gps');
    const feed = (r as unknown as { onPoint: (p: GpsPoint) => void }).onPoint.bind(r);
    for (const p of [...a, ...hold, ...b]) feed(p);
    expect(r.state.active).toBe(true); // kein automatisches Flugende dazwischen
    await r.stop();
    expect(saved).toHaveLength(2);
    expect(r.state.savedEntryIds).toHaveLength(2);
    const [f1, f2] = saved.sort((x, y) => (x.takeoff ?? 0) - (y.takeoff ?? 0));
    expect(f1.landings).toBe(2);
    expect(f1.touchAndGos).toBe(1);
    expect(f2.landings).toBe(2);
    expect(f1.onBlock!).toBeLessThanOrEqual(f2.offBlock!);
    expect(f2.offBlock!).toBeLessThan(f2.takeoff!);
    expect(f1.onBlock!).toBeGreaterThan(f1.landing!);
    // je Flug eine eigene Strecke
    expect(f1.trackId).not.toBe(f2.trackId);
    const t1 = await db.getTrack(f1.trackId!);
    const t2 = await db.getTrack(f2.trackId!);
    expect(t1!.points[t1!.points.length - 1].t).toBeLessThan(t2!.points[0].t);
  });
});
