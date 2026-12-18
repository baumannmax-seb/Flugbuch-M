/**
 * Entwürfe: Aufzeichnungen, in denen beim Beenden kein Start erkannt wurde.
 *
 * Früher wurden solche Aufzeichnungen verworfen. Wurde ein Start übersehen (z. B. GPS-Lücke beim Abheben
 * oder zu flacher Steigflug für die Startbestätigung), war damit der ganze Flug verloren. Jetzt bleibt die
 * Aufzeichnung als Entwurf unter `draft:<id>` erhalten. Sie zählt nicht im Flugbuch, bis der Pilot sie als
 * Flug einträgt; verworfen wird sie nur auf ausdrücklichen Wunsch.
 */
import { db, type LogEntry, type Track } from './db';
import type { GpsPoint } from './flightDetector';
import type { Crew } from './recorder';
import type { AppSettings } from './settings';
import { nearestAirfield } from './airfields';
import { trackForEntry, type TrackForEntry } from './trackImport';
import { dateFromInput, toDateInput } from './time';

export interface Draft {
  id: string;
  points: GpsPoint[];
  aircraftReg: string;
  crew?: Crew;
  /** Zeitpunkt, zu dem der Entwurf angelegt wurde */
  savedAt: number;
}

const PREFIX = 'draft:';
export const draftKey = (id: string) => PREFIX + id;

/** Alle Entwürfe, neueste Aufzeichnung zuerst (unlesbare Einträge werden übersprungen) */
export async function listDrafts(): Promise<Draft[]> {
  const out: Draft[] = [];
  for (const k of (await db.kvKeys()).filter((k) => k.startsWith(PREFIX))) {
    const d = await db.get<Draft>(k).catch(() => undefined);
    if (d?.points?.length) out.push(d);
  }
  return out.sort((a, b) => b.points[0].t - a.points[0].t);
}

export const saveDraft = (d: Draft) => db.set(draftKey(d.id), d);
export const deleteDraft = (id: string) => db.del(draftKey(id));

/** Entwurf als Strecke (für Karte und GPX) */
export const draftTrack = (d: Draft): Track => ({ id: d.id, points: d.points, events: [] });

/**
 * Neuer Flugbucheintrag aus einem Entwurf: Datum, Kennzeichen, Besatzung, Plätze und Off-/On-Block aus der
 * Aufzeichnung. Start und Landung bleiben leer, weil die Erkennung sie nicht gefunden hat – der Pilot trägt
 * sie selbst ein. Die Strecke hängt als `pending` am Formular und wird erst mit „Speichern“ übernommen.
 */
export function draftToEntry(d: Draft, base: LogEntry, settings: AppSettings): { entry: LogEntry; pending: TrackForEntry } {
  const first = d.points[0];
  const last = d.points[d.points.length - 1];
  // Datum der Aufzeichnung mitgeben, sonst hielte der Abgleich einen Entwurf von gestern für „anderen Tag“
  const pending = trackForEntry({ format: 'Aufzeichnung', points: d.points }, { ...base, aircraftReg: d.aircraftReg, date: first.t }, settings);
  const det = pending.detected;
  const place = (p: GpsPoint) => nearestAirfield(p.lat, p.lon, 4000)?.field.icao ?? '';
  const ac = settings.aircraft.find((a) => a.reg === d.aircraftReg);
  const crew = d.crew;
  const entry: LogEntry = {
    ...base,
    date: dateFromInput(toDateInput(det.offBlock ?? first.t)) ?? base.date,
    aircraftReg: d.aircraftReg || base.aircraftReg,
    aircraftType: ac?.type ?? (d.aircraftReg ? '' : base.aircraftType),
    from: place(first),
    to: place(last),
    offBlock: det.offBlock,
    onBlock: det.onBlock,
    blockMin: det.offBlock && det.onBlock ? Math.round((det.onBlock - det.offBlock) / 60000) : 0,
    pic: crew?.pic || (crew?.role === 'DUAL' && crew.instructor ? crew.instructor : base.pic),
    role: crew?.role ?? base.role,
    instructor: crew?.role === 'DUAL' ? crew.instructor : undefined,
    student: crew?.role === 'FI' ? crew.student : undefined,
    source: 'gps',
  };
  return { entry, pending };
}
