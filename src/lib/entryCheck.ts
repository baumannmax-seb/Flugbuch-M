/** Plausibilität eines Flugbucheintrags: Zeiten über Mitternacht ordnen und Hinweise auf Eingabefehler. */
import type { LogEntry } from './db';
import { atClock, DAY_MS, toTimeInput } from './time';

const ORDER = ['offBlock', 'takeoff', 'landing', 'onBlock'] as const;

/**
 * Zeiten in die Reihenfolge Off-Block ≤ Start ≤ Landung ≤ On-Block bringen. Die erste vorhandene Zeit behält
 * ihren Tag; jede folgende wird auf den ersten passenden Zeitpunkt nach der vorherigen gelegt – liegt die
 * Uhrzeit davor, war Mitternacht dazwischen (z.B. Start 23:40, Landung 00:25 → nächster Tag).
 * Flugzeit (Off-/On-Block) und Betriebszeit (Start–Landung) werden aus den Zeiten berechnet, wenn beide Zeiten vorhanden sind.
 */
export function normalizeTimes(e: LogEntry): LogEntry {
  const n: LogEntry = { ...e };
  let prev: number | null = null;
  for (const k of ORDER) {
    const t = n[k];
    if (t == null) continue;
    let v = t;
    if (prev != null) {
      v = atClock(prev, toTimeInput(t)) ?? t;
      if (v < prev) v += DAY_MS;
    }
    n[k] = v;
    prev = v;
  }
  if (n.takeoff && n.landing) n.flightMin = Math.round((n.landing - n.takeoff) / 60000);
  if (n.offBlock && n.onBlock) n.blockMin = Math.round((n.onBlock - n.offBlock) / 60000);
  return n;
}

/** Eine Uhrzeit (HH:MM, leer = löschen) im Formular setzen und die Reihenfolge herstellen */
export function setClock(e: LogEntry, k: (typeof ORDER)[number], hhmm: string): LogEntry {
  const before = ORDER.slice(0, ORDER.indexOf(k)).map((x) => e[x]).filter((x): x is number => x != null);
  const base = e[k] ?? before[before.length - 1] ?? e.date;
  return normalizeTimes({ ...e, [k]: hhmm ? atClock(base, hhmm) : null });
}

/** Datum ändern: alle Zeiten um dieselbe Anzahl Tage verschieben (Uhrzeiten und Mitternachtsfolgen bleiben) */
export function shiftToDate(e: LogEntry, newDate: number): LogEntry {
  const days = Math.round((newDate - e.date) / DAY_MS);
  const mv = (t: number | null) => (t == null ? t : atClock(t + days * DAY_MS, toTimeInput(t)));
  return normalizeTimes({ ...e, date: newDate, offBlock: mv(e.offBlock), takeoff: mv(e.takeoff), landing: mv(e.landing), onBlock: mv(e.onBlock) });
}

/** Hinweise (keine Sperre) – der Pilot entscheidet, ob er trotzdem speichert */
export function checkEntry(e: LogEntry, now = Date.now()): string[] {
  const w: string[] = [];
  if (!e.aircraftReg.trim()) w.push('Kennzeichen fehlt.');
  if (!e.from.trim() || !e.to.trim()) w.push('Start- oder Zielplatz fehlt.');
  if (e.flightMin <= 0 && e.blockMin <= 0) w.push('Keine Flugzeit eingetragen.');
  if (e.blockMin > 0 && e.flightMin > e.blockMin) w.push('Betriebszeit (Start–Landung) ist länger als die Flugzeit (Off-/On-Block).');
  if (Math.max(e.flightMin, e.blockMin) > 16 * 60) w.push('Ungewöhnlich lange Flugzeit (über 16 h) – Uhrzeiten prüfen.');
  if (e.touchAndGos > e.landings) w.push('Mehr Touch-and-Gos als Landungen – Touch-and-Gos sind in den Landungen enthalten.');
  if (e.landings === 0 && e.flightMin > 0 && e.role !== 'PAX') w.push('Keine Landung eingetragen.');
  if (e.role === 'DUAL' && !e.instructor?.trim()) w.push('Fluglehrer fehlt.');
  if (e.role === 'FI' && !e.student?.trim()) w.push('Flugschüler fehlt.');
  if (e.date - now > DAY_MS) w.push('Datum liegt in der Zukunft.');
  return w;
}
