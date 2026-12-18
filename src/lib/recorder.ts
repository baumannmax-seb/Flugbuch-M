/**
 * Recorder: verbindet GPS-Quelle (echtes GPS oder Simulator) mit dem FlightDetector,
 * speichert den Track laufend (Absturz-/Reload-sicher) und legt bei Flugende
 * automatisch einen Flugbucheintrag an.
 */
import { FlightDetector, type DetectorSnapshot, type GpsPoint } from './flightDetector';
import { db, resetDb, uid, type LogEntry } from './db';
import { nearestAirfield } from './airfields';
import type { AppSettings } from './settings';
import { buildScenario } from './simulator';
import { watchLocation } from './native';
import { fmtTime } from './time';
import { distance, KT_PER_MS } from './geo';
import type { Track } from './db';
import type { Draft } from './drafts';

export interface RecorderState {
  active: boolean;
  source: 'gps' | 'sim' | null;
  startedAt: number | null;
  last: GpsPoint | null;
  points: GpsPoint[];
  snap: DetectorSnapshot | null;
  error: string | null;
  savedEntryId: string | null;
  /** alle beim letzten Speichern angelegten Einträge (mehrere, wenn nach einem Full-Stop neu gestartet wurde) */
  savedEntryIds: string[];
  /** Hinweis an den Piloten, z.B. „Etappe gespeichert – Aufzeichnung läuft weiter“ */
  info: string | null;
}

type Listener = (s: RecorderState) => void;

interface PersistedSession {
  id: string;
  source: 'gps' | 'sim';
  startedAt: number;
  /** vollständige Punkte (fehlgeschlagene Speicherung `unsaved:*` und altes Format) */
  points?: GpsPoint[];
  /** laufende Aufzeichnung: Punkte liegen in `activeChunk:<id>:<0..chunks-1>` */
  chunks?: number;
  aircraftReg: string;
  crew?: Crew;
  /** Flug ist beendet, aber das Speichern ins Flugbuch ist fehlgeschlagen → beim nächsten Start erneut versuchen */
  finished?: boolean;
}

const fieldElev = (lat: number, lon: number) => nearestAirfield(lat, lon, 3000)?.field.elevFt ?? null;

export class Recorder {
  private listeners = new Set<Listener>();
  private detector: FlightDetector | null = null;
  private stopWatch: (() => void) | null = null;
  private simTimer: number | null = null;
  private sessionId = '';
  private lastPersist = 0;
  /** schon gesicherte Punkte / Abschnitte der laufenden Aufzeichnung */
  private persistedCount = 0;
  private chunkCount = 0;
  private persisting = false;
  private stopping = false;
  /** Speichern beim Beenden ist gescheitert, Aufzeichnung ist noch aktiv → bei Rückkehr in den Vordergrund erneut versuchen */
  private saveFailed = false;
  private retrying = false;
  aircraftReg = '';
  crew: Crew = { role: 'PIC', instructor: '', student: '' };
  state: RecorderState = { active: false, source: null, startedAt: null, last: null, points: [], snap: null, error: null, savedEntryId: null, savedEntryIds: [], info: null };

  constructor(private getSettings: () => AppSettings, private onEntrySaved: (e: LogEntry) => void) {}

  subscribe(l: Listener) {
    this.listeners.add(l);
    l(this.state);
    return () => this.listeners.delete(l);
  }

  private emit(patch: Partial<RecorderState>) {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((l) => l(this.state));
  }

  private newDetector() {
    const d = new FlightDetector({ ...this.getSettings().detector, fieldElevationFt: fieldElev });
    return d;
  }

  /**
   * Flüge, deren Speichern früher fehlgeschlagen ist (`unsaved:<id>`), jetzt ins Flugbuch übernehmen.
   * Gibt die Zahl der gespeicherten Flüge zurück.
   */
  async saveUnsaved(): Promise<number> {
    let saved = 0;
    this.lastSavedIds = [];
    for (const key of (await db.kvKeys()).filter((k) => k.startsWith('unsaved:'))) {
      const s = await db.get<PersistedSession>(key);
      try {
        if (s?.points?.length) {
          const d = this.newDetector();
          for (const p of s.points) d.push(p);
          d.finish();
          const snap = d.snapshot();
          if (snap.takeoffs > 0) {
            for (const { entry, track } of buildFlights(snap, s.points, s.id, s.aircraftReg, this.getSettings(), s.crew)) {
              await db.putTrack(track);
              await db.putEntry(entry);
              saved++;
              this.lastSavedIds.push(entry.id);
              try {
                this.onEntrySaved(entry);
              } catch {
                /* nur Anzeige */
              }
            }
          } else if (worthKeeping(s.points, this.getSettings().detector)) {
            // ohne erkannten Start nicht verwerfen, sondern als Entwurf behalten
            const draft: Draft = { id: s.id, points: s.points, aircraftReg: s.aircraftReg, crew: s.crew, savedAt: Date.now() };
            await db.set(`draft:${draft.id}`, draft);
          }
        }
        await db.del(key);
      } catch (e) {
        this.emit({ error: `Ein früher aufgezeichneter Flug konnte noch nicht gespeichert werden (${errText(e)}). Bitte Speicher freigeben und die App neu starten.` });
      }
    }
    return saved;
  }

  private lastSavedIds: string[] = [];

  /**
   * App ist wieder im Vordergrund (oder ein neuer Versuch ist fällig): Flüge, deren Speichern
   * gescheitert ist, jetzt speichern – ohne Neustart der App.
   */
  async retryPendingSaves() {
    if (this.retrying || this.stopping) return;
    this.retrying = true;
    try {
      if (this.saveFailed && this.state.active) {
        await this.stop();
        return;
      }
      const n = await this.saveUnsaved();
      if (n > 0) {
        this.emit({
          error: null,
          ...(this.state.active ? {} : { savedEntryId: this.lastSavedIds[0] ?? null, savedEntryIds: this.lastSavedIds }),
          info: n === 1 ? 'Flug wurde ins Flugbuch gespeichert.' : `${n} Flüge wurden ins Flugbuch gespeichert.`,
        });
      }
    } catch {
      /* nächster Versuch beim nächsten Wechsel in den Vordergrund */
    } finally {
      this.retrying = false;
    }
  }

  /** Nach Reload: laufende Aufzeichnung wiederherstellen */
  async restore() {
    await this.saveUnsaved().catch(() => 0);
    const s = await db.get<PersistedSession>('activeSession');
    if (!s || s.source !== 'gps') {
      await clearActive();
      return;
    }
    if (!s.points) {
      // Abschnitte zusammensetzen (fehlende Abschnitte – z.B. nach Absturz mitten im Schreiben – überspringen)
      const pts: GpsPoint[] = [];
      for (let i = 0; i < (s.chunks ?? 0); i++) pts.push(...((await db.get<GpsPoint[]>(chunkKey(s.id, i))) ?? []));
      s.points = pts;
      this.chunkCount = s.chunks ?? 0;
      this.persistedCount = pts.length;
    } else {
      // altes Format: beim nächsten Sichern komplett als erster Abschnitt
      this.chunkCount = 0;
      this.persistedCount = 0;
    }
    this.sessionId = s.id;
    this.aircraftReg = s.aircraftReg;
    if (s.crew) this.crew = s.crew;
    this.detector = this.newDetector();
    for (const p of s.points) this.detector.push(p);
    this.emit({ active: true, source: 'gps', startedAt: s.startedAt, points: s.points, last: s.points[s.points.length - 1] ?? null, snap: this.detector.snapshot(), savedEntryId: null, savedEntryIds: [] });
    // Flug war schon zu Ende (Speichern fehlgeschlagen oder App während des Speicherns beendet) → nur speichern
    if (s.finished || this.detector.finished) {
      await this.stop();
      return;
    }
    this.startGps();
  }

  start(source: 'gps' | 'sim', simOpts?: { lat: number; lon: number; elevFt: number; speedup: number }) {
    if (this.state.active) return;
    this.sessionId = uid();
    this.persistedCount = 0;
    this.chunkCount = 0;
    this.lastPersist = 0;
    // Reste einer früheren Aufzeichnung (z.B. Simulation) entfernen
    clearActive(this.sessionId).catch(() => {});
    this.detector = this.newDetector();
    this.aircraftReg = this.aircraftReg || this.getSettings().defaultAircraft;
    this.emit({ active: true, source, startedAt: Date.now(), points: [], last: null, snap: this.detector.snapshot(), error: null, savedEntryId: null, savedEntryIds: [], info: null });
    if (source === 'gps') this.startGps();
    else this.startSim(simOpts!);
  }

  private startGps() {
    // nativ: Hintergrund-Ortung (läuft bei gesperrtem Bildschirm weiter), im Browser: navigator.geolocation
    watchLocation(
      (p) => this.onPoint(p),
      (msg) => this.emit({ error: msg }),
      true
    ).then((stopFn) => {
      if (this.stopping || !this.state.active) stopFn();
      else this.stopWatch = stopFn;
    });
  }

  private startSim(o: { lat: number; lon: number; elevFt: number; speedup: number }) {
    const pts = buildScenario(o.lat, o.lon, o.elevFt, 250, Date.now());
    let i = 0;
    const step = () => {
      // pro Tick so viele Punkte wie die Zeitraffer-Stufe verlangt
      for (let k = 0; k < o.speedup && i < pts.length && !this.stopping; k++) this.onPoint(pts[i++], k < o.speedup - 1);
      if (i >= pts.length) this.stop();
    };
    this.simTimer = window.setInterval(step, 1000);
  }

  private onPoint(p: GpsPoint, silent = false) {
    if (!this.detector || !this.state.active || this.stopping) return;
    this.detector.push(p);
    const points = this.state.points;
    points.push(p);
    if (!silent) this.emit({ points, last: p, snap: this.detector.snapshot(p.t), error: null });
    if (this.state.source === 'gps' && p.t - this.lastPersist > 10000) {
      this.lastPersist = p.t;
      this.persist();
    }
    if (this.detector.finished) this.stop({ auto: true });
  }

  /** Automatisches Flugende aufschieben (Countdown neu starten) */
  postponeEnd() {
    if (!this.detector || !this.state.active) return;
    this.detector.postponeEnd();
    this.emit({ snap: this.detector.snapshot(this.state.last?.t) });
  }

  /**
   * Laufende Aufzeichnung sichern (absturz-/reload-sicher): nur die neuen Punkte als eigener Abschnitt,
   * danach die Metadaten. So bleibt der Aufwand pro Sicherung klein, auch nach Stunden Flug.
   */
  private persist() {
    if (this.persisting) return;
    const pts = this.state.points.slice(this.persistedCount);
    if (!pts.length) return;
    this.persisting = true;
    const id = this.sessionId;
    const n = this.chunkCount;
    db.set(chunkKey(id, n), pts)
      .then(() => {
        if (id !== this.sessionId) return;
        this.chunkCount = n + 1;
        this.persistedCount += pts.length;
        const meta: PersistedSession = { id, source: 'gps', startedAt: this.state.startedAt ?? Date.now(), aircraftReg: this.aircraftReg, crew: this.crew, chunks: this.chunkCount };
        return db.set('activeSession', meta);
      })
      .catch(() => {
        /* nächster Versuch in 10 s */
      })
      .finally(() => {
        this.persisting = false;
      });
  }

  private session(finished = false): PersistedSession {
    return { id: this.sessionId, source: 'gps', startedAt: this.state.startedAt ?? Date.now(), points: this.state.points, aircraftReg: this.aircraftReg, crew: this.crew, finished };
  }

  /**
   * Aufzeichnung beenden; wenn ein Flug stattfand, Eintrag anlegen.
   * Schlägt das Speichern fehl (z. B. Speicher voll), bleibt die Aufzeichnung als „beendet, nicht gespeichert“
   * erhalten und wird beim nächsten App-Start erneut gespeichert – der Flug geht nicht verloren.
   */
  async stop(opts: { auto?: boolean } = {}) {
    if (!this.state.active || this.stopping) return;
    this.stopping = true; // synchron sperren: stop() darf nur einmal pro Session laufen
    this.stopWatch?.();
    this.stopWatch = null;
    if (this.simTimer != null) clearInterval(this.simTimer);
    this.simTimer = null;
    const d = this.detector!;
    d.finish();
    const snap = d.snapshot();
    let savedEntryId: string | null = null;
    const savedEntryIds: string[] = [];
    let error: string | null = null;
    let info: string | null = null;
    let kept = false;
    try {
      if (snap.takeoffs > 0) {
        // nach einem Full-Stop mit erneutem Start: je Flug ein eigener Eintrag
        const flights = buildFlights(snap, this.state.points, this.sessionId, this.aircraftReg, this.getSettings(), this.crew);
        for (const { entry } of flights) if (this.state.source === 'sim') entry.remarks = `SIMULATION${entry.remarks ? ' – ' + entry.remarks : ''}`;
        // iOS trennt die Datenbank-Verbindung, wenn die App im Hintergrund läuft (Flugende bei gesperrtem
        // Bildschirm) – mit frischer Verbindung und kurzer Pause noch zweimal versuchen
        await withRetry(async () => {
          for (const { entry, track } of flights) {
            await db.putTrack(track);
            await db.putEntry(entry);
          }
        });
        savedEntryId = flights[0].entry.id;
        savedEntryIds.push(...flights.map((f) => f.entry.id));
        for (const { entry } of flights) {
          try {
            this.onEntrySaved(entry);
          } catch {
            /* Anzeige-Aktualisierung darf das Speichern nicht scheitern lassen */
          }
        }
      } else if (this.state.source === 'gps' && worthKeeping(this.state.points, this.getSettings().detector)) {
        // Kein Start erkannt, aber das Gerät war in Fahrt: Aufzeichnung als Entwurf behalten statt verwerfen –
        // ein übersehener Start (GPS-Lücke, flacher Steigflug) darf keinen Flug kosten
        const draft: Draft = { id: this.sessionId, points: this.state.points, aircraftReg: this.aircraftReg, crew: this.crew, savedAt: Date.now() };
        await withRetry(() => db.set(`draft:${draft.id}`, draft));
        info = DRAFT_INFO;
      }
      await clearActive().catch(() => {});
    } catch (e) {
      const why = errText(e);
      if (this.state.source === 'gps') {
        // Aufzeichnung unter eigenem Schlüssel ablegen – ein neuer Flug kann sie so nicht überschreiben.
        // Sie wird beim nächsten App-Start erneut gespeichert.
        kept = await withRetry(() => db.set(`unsaved:${this.sessionId}`, this.session(true))).then(
          () => clearActive().then(() => true, () => true),
          () => false
        );
        if (!kept) {
          // nichts sicher abgelegt: Aufzeichnung aktiv lassen (Track bleibt im Speicher), erneuter Versuch möglich –
          // automatisch, sobald die App wieder im Vordergrund ist
          this.stopping = false;
          this.saveFailed = true;
          this.emit({ error: `Flug konnte nicht gespeichert werden (${why}). App NICHT schließen – Speicher freigeben und erneut „Aufzeichnung beenden“ tippen.` });
          return;
        }
        // Liegt die App im Hintergrund, wird beim Öffnen sofort erneut gespeichert (retryPendingSaves) –
        // erst wenn das auch scheitert, braucht es den Hinweis
        if (isHidden()) info = 'Flug wird gespeichert, sobald die App wieder geöffnet ist.';
        else error = `Flug konnte nicht ins Flugbuch gespeichert werden (${why}). Die Aufzeichnung ist gesichert; das Speichern wird beim Öffnen der App automatisch wiederholt.`;
      } else error = `Simulation konnte nicht gespeichert werden (${why}).`;
    } finally {
      this.stopping = false;
    }
    this.saveFailed = false;
    this.emit({ active: false, snap, savedEntryId, savedEntryIds, error, info });
    // Mehr-Etappen-Flug: nach automatisch erkanntem Flugende gleich die nächste Etappe aufzeichnen
    // (auch wenn das Speichern auf später verschoben ist – die Etappe liegt sicher unter `unsaved:`)
    if (opts.auto && (savedEntryId || kept) && !error && this.state.source === 'gps' && this.getSettings().multiLeg) {
      this.start('gps');
      this.emit({ savedEntryId, savedEntryIds, info: savedEntryId ? 'Etappe gespeichert – die Aufzeichnung läuft weiter für die nächste Etappe.' : info });
    }
  }
}

const DRAFT_INFO = 'Kein Start erkannt – die Aufzeichnung ist als Entwurf gesichert. Sie zählt erst im Flugbuch, wenn du sie als Flug einträgst.';

/**
 * Lohnt es, eine Aufzeichnung ohne erkannten Start als Entwurf zu behalten? Ja, sobald das Gerät
 * erkennbar in Fahrt war (mehrere hinreichend genaue Punkte über der Landegeschwindigkeit). Kurz
 * gestartet und wieder beendet, ohne sich zu bewegen, ergibt keinen Entwurf.
 */
export function worthKeeping(points: GpsPoint[], s: { landingKt: number; maxAccuracyM: number }): boolean {
  const kt = pointSpeedsKt(points);
  let fast = 0;
  for (let i = 0; i < points.length; i++) {
    const acc = points[i].acc;
    if ((acc == null || acc <= s.maxAccuracyM) && kt[i] >= s.landingKt && ++fast >= 5) return true;
  }
  return false;
}

/** Pausen zwischen den Speicherversuchen (ms) – in Tests verkürzbar */
export const saveRetryWaits = [400, 1500];

const isHidden = () => typeof document !== 'undefined' && document.visibilityState === 'hidden';
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Speichern bis zu dreimal versuchen, dazwischen Datenbank-Verbindung neu öffnen (nicht bei vollem Speicher) */
async function withRetry<T>(fn: () => Promise<T>, waits = saveRetryWaits): Promise<T> {
  for (let i = 0; ; i++) {
    try {
      return await fn();
    } catch (e) {
      if (i >= waits.length || (e as Error | undefined)?.name === 'QuotaExceededError') throw e;
      resetDb();
      await sleep(waits[i]);
    }
  }
}

const chunkKey = (id: string, n: number) => `activeChunk:${id}:${n}`;

/** Gesicherte laufende Aufzeichnung (Metadaten und alle Abschnitte) entfernen */
async function clearActive(keepId?: string) {
  if (!keepId) await db.del('activeSession');
  for (const k of (await db.kvKeys()).filter((k) => k.startsWith('activeChunk:') && (!keepId || !k.startsWith(`activeChunk:${keepId}:`)))) await db.del(k);
}

function errText(e: unknown): string {
  const err = e as Error | undefined;
  if (err?.name === 'QuotaExceededError') return 'Gerätespeicher voll';
  return err?.message || String(e);
}

export interface Crew {
  role: LogEntry['role'];
  instructor: string;
  student: string;
  /** PIC, wenn nicht der eigene Name (z. B. beim Import fremder Flüge) */
  pic?: string;
}

/** Ein Flug (Start bis Full-Stop-Landung) als Ausschnitt der Aufzeichnung */
export interface FlightLeg {
  snap: DetectorSnapshot;
  points: GpsPoint[];
}

/** Bodengeschwindigkeit je Punkt (kt): Gerätewert, sonst aus dem Abstand zum Vorgänger */
function pointSpeedsKt(points: GpsPoint[]): number[] {
  return points.map((p, i) => {
    if (p.speed != null && !isNaN(p.speed) && p.speed >= 0) return p.speed * KT_PER_MS;
    const q = points[i - 1];
    const dt = q ? (p.t - q.t) / 1000 : 0;
    return dt > 0 ? (distance(q.lat, q.lon, p.lat, p.lon) / dt) * KT_PER_MS : 0;
  });
}

/**
 * Aufzeichnung an jeder Full-Stop-Landung teilen, auf die ein neuer Start folgt – jeder Flug wird ein
 * eigener Eintrag (wie im Papierflugbuch). Touch-and-Gos teilen nicht.
 * On-Block des einen / Off-Block des nächsten Fluges: längster Stillstand zwischen Landung und neuem Start
 * (z. B. Halt am Rollhalt oder Abstellen); ohne Stillstand der Moment, an dem die Maschine nach der Landung
 * auf Rollgeschwindigkeit ist.
 */
export function splitFlights(snap: DetectorSnapshot, points: GpsPoint[], movingKt = 3, fullStopKt = 8): FlightLeg[] {
  const ev = snap.events;
  const cuts: { onBlock: number; offBlock: number }[] = [];
  const kt = pointSpeedsKt(points);
  for (let i = 0; i < ev.length - 1; i++) {
    const l = ev[i];
    const next = ev[i + 1];
    if (l.type !== 'landing' || l.kind !== 'full_stop' || next.type !== 'takeoff') continue;
    let best: { a: number; b: number } | null = null;
    let runStart: number | null = null;
    let slow: number | null = null;
    for (let k = 0; k < points.length; k++) {
      const p = points[k];
      if (p.t <= l.t) continue;
      if (p.t >= next.t) break;
      if (slow == null && kt[k] < fullStopKt) slow = p.t;
      if (kt[k] < movingKt) {
        if (runStart == null) runStart = p.t;
        if (!best || p.t - runStart > best.b - best.a) best = { a: runStart, b: p.t };
      } else runStart = null;
    }
    if (best && best.b - best.a >= 5000) cuts.push({ onBlock: best.a, offBlock: best.b });
    else {
      const t = slow ?? l.t;
      cuts.push({ onBlock: t, offBlock: t });
    }
  }
  if (!cuts.length) return [{ snap, points }];
  const legs: FlightLeg[] = [];
  let from = -Infinity;
  for (let j = 0; j <= cuts.length; j++) {
    const to = j < cuts.length ? cuts[j].offBlock : Infinity;
    const events = ev.filter((e) => e.t >= from && e.t < to);
    const landings = events.filter((e) => e.type === 'landing');
    legs.push({
      snap: {
        ...snap,
        events,
        firstMoveT: j === 0 ? snap.firstMoveT : cuts[j - 1].offBlock,
        lastMoveT: j < cuts.length ? cuts[j].onBlock : snap.lastMoveT,
        landings: landings.length,
        touchAndGos: landings.filter((e) => e.kind === 'touch_and_go').length,
        fullStops: landings.filter((e) => e.kind === 'full_stop').length,
        takeoffs: events.filter((e) => e.type === 'takeoff').length,
      },
      points: points.filter((p) => p.t >= from && p.t < to),
    });
    from = to;
  }
  return legs;
}

/** Einträge samt Strecke für eine Aufzeichnung – nach jedem Full-Stop mit neuem Start ein eigener Flug */
export function buildFlights(snap: DetectorSnapshot, points: GpsPoint[], trackId: string, reg: string, settings: AppSettings, crew?: Crew): { entry: LogEntry; track: Track }[] {
  return splitFlights(snap, points, settings.detector.movingKt, settings.detector.fullStopKt).map((leg, i) => {
    const id = i === 0 ? trackId : `${trackId}-${i + 1}`;
    return { entry: buildEntry(leg.snap, leg.points, id, reg, settings, crew), track: { id, points: leg.points, events: leg.snap.events } };
  });
}

export function buildEntry(snap: DetectorSnapshot, points: GpsPoint[], trackId: string, reg: string, settings: AppSettings, crew?: Crew): LogEntry {
  const takeoffs = snap.events.filter((e) => e.type === 'takeoff');
  const landings = snap.events.filter((e) => e.type === 'landing');
  const firstTo = takeoffs[0];
  const lastLdg = landings[landings.length - 1];
  const name = (lat: number, lon: number) => {
    const n = nearestAirfield(lat, lon, 4000);
    return n ? n.field.icao : `${lat.toFixed(3)},${lon.toFixed(3)}`;
  };
  const endPt = points[points.length - 1];
  const to = lastLdg ? name(lastLdg.lat, lastLdg.lon) : endPt ? name(endPt.lat, endPt.lon) : '';
  const takeoff = firstTo?.t ?? null;
  const landing = lastLdg?.t ?? endPt?.t ?? null;
  const offBlock = snap.firstMoveT ?? takeoff;
  const onBlock = snap.lastMoveT ?? landing;
  const ac = settings.aircraft.find((a) => a.reg === reg);
  return {
    id: uid(),
    date: takeoff ?? Date.now(),
    aircraftReg: reg,
    aircraftType: ac?.type ?? '',
    from: firstTo ? name(firstTo.lat, firstTo.lon) : '',
    to,
    offBlock,
    takeoff,
    landing,
    onBlock,
    flightMin: takeoff && landing ? Math.round((landing - takeoff) / 60000) : 0,
    blockMin: offBlock && onBlock ? Math.round((onBlock - offBlock) / 60000) : 0,
    landings: landings.length,
    touchAndGos: snap.touchAndGos,
    pic: crew?.pic || (crew?.role === 'DUAL' && crew.instructor ? crew.instructor : settings.pilotName),
    role: crew?.role ?? 'PIC',
    instructor: crew?.role === 'DUAL' ? crew.instructor : undefined,
    student: crew?.role === 'FI' ? crew.student : undefined,
    remarks: touchAndGoRemark(landings, settings.logbook?.utc ?? true),
    trackId,
    createdAt: Date.now(),
    source: 'gps',
  };
}

/** Bemerkung mit den Aufsetzzeiten der Touch-and-Gos, z. B. „3× Touch-and-Go (UTC): 14:19, 14:27, 14:33“ */
export function touchAndGoRemark(landings: { t: number; kind?: string }[], utc = true): string {
  const tg = landings.filter((e) => e.kind === 'touch_and_go');
  if (!tg.length) return '';
  return `${tg.length}× Touch-and-Go (${utc ? 'UTC' : 'Ortszeit'}): ${tg.map((e) => fmtTime(e.t, utc)).join(', ')}`;
}
