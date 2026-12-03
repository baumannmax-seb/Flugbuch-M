/**
 * Flugbuch-Auswertung an einer Stelle: Summen, Passagierberechtigung, Erfahrung für die Verlängerung.
 * Hinweis: Hilfe zur Übersicht, keine Rechtsberatung – maßgeblich sind Lizenz und geltende Vorschriften.
 */
import type { LogEntry } from './db';
import type { AircraftClass, AppSettings, LogbookCfg } from './settings';
import { DAY_MS } from './time';

/** Flüge, in denen man selbst Pilot war (Mitflüge zählen nicht zu den eigenen Stunden/Landungen) */
export const asPilot = (e: LogEntry) => e.role !== 'PAX';

/** Zeitpunkt des Flugs (für Reihenfolge und Fristen) */
export const flightTime = (e: LogEntry) => e.takeoff ?? e.offBlock ?? e.date;

/**
 * Anrechenbare Minuten eines Eintrags.
 * Blockzeit (EASA FCL.010: vom ersten Rollen zum Start bis zum Stillstand nach dem Flug);
 * fehlt sie, wird die Zeit Start–Landung genommen.
 */
export function entryMinutes(e: LogEntry, basis: LogbookCfg['timeBasis']): number {
  if (basis === 'block') return e.blockMin > 0 ? e.blockMin : e.flightMin;
  return e.flightMin > 0 ? e.flightMin : e.blockMin;
}

export interface Totals {
  min: number;
  ldg: number;
  n: number;
}

/** Summen nur über eigene Flüge (ohne Mitflüge) */
export function totals(entries: LogEntry[], basis: LogbookCfg['timeBasis']): Totals {
  let min = 0;
  let ldg = 0;
  let n = 0;
  for (const e of entries) {
    if (!asPilot(e)) continue;
    min += entryMinutes(e, basis);
    ldg += e.landings;
    n++;
  }
  return { min, ldg, n };
}

/** Klasse aus dem Kennzeichen ableiten (D-M… UL, D-K… Motorsegler, D-G… mehrmotorig, sonst einmotorig) */
export function classFromReg(reg: string): AircraftClass {
  const r = reg.trim().toUpperCase();
  if (/^D-?M/.test(r)) return 'UL';
  if (/^D-?K/.test(r)) return 'TMG';
  if (/^D-?G/.test(r)) return 'MEP';
  return 'SEP';
}

/** Klasse eines Eintrags: aus dem Hangar (falls dort festgelegt), sonst aus dem Kennzeichen */
export function classOf(reg: string, settings: AppSettings): AircraftClass {
  const ac = settings.aircraft.find((a) => a.reg.toUpperCase() === reg.trim().toUpperCase());
  return ac?.cls ?? classFromReg(reg);
}

export interface PaxCurrency {
  cls: AircraftClass;
  /** Landungen (= Starts und Landungen) in den letzten 90 Tagen */
  ldg90: number;
  /** Mitnahme von Fluggästen erlaubt bis (Zeitpunkt der drittletzten Landung + 90 Tage) */
  validUntil: number | null;
  ok: boolean;
  /** läuft in weniger als 14 Tagen ab */
  soon: boolean;
}

/**
 * Passagiermitnahme (FCL.060(b) bzw. für UL entsprechend): 3 Starts und Landungen als steuernder Pilot
 * in den letzten 90 Tagen, je Klasse. Gezählt werden Flüge als PIC und Schulungsflüge (man steuert selbst),
 * nicht Mitflüge und nicht Flüge als Fluglehrer. Jede Landung zählt als ein Start und eine Landung.
 */
export function paxCurrency(entries: LogEntry[], settings: AppSettings, cls: AircraftClass, now = Date.now()): PaxCurrency {
  const own = entries
    .filter((e) => (e.role === 'PIC' || e.role === 'DUAL') && e.landings > 0 && classOf(e.aircraftReg, settings) === cls && flightTime(e) <= now)
    .sort((a, b) => flightTime(b) - flightTime(a));
  const ldg90 = own.filter((e) => now - flightTime(e) <= 90 * DAY_MS).reduce((s, e) => s + e.landings, 0);
  let acc = 0;
  let validUntil: number | null = null;
  for (const e of own) {
    acc += e.landings;
    if (acc >= 3) {
      validUntil = flightTime(e) + 90 * DAY_MS;
      break;
    }
  }
  const ok = validUntil != null && validUntil >= now;
  return { cls, ldg90, validUntil, ok, soon: ok && validUntil! - now < 14 * DAY_MS };
}

/** Alle Klassen, in denen geflogen wurde oder ein Luftfahrzeug im Hangar steht – häufigste zuerst */
export function classesInUse(entries: LogEntry[], settings: AppSettings): AircraftClass[] {
  const count = new Map<AircraftClass, number>();
  for (const a of settings.aircraft) count.set(a.cls ?? classFromReg(a.reg), 0);
  for (const e of entries) if (asPilot(e) && e.aircraftReg) {
    const c = classOf(e.aircraftReg, settings);
    count.set(c, (count.get(c) ?? 0) + 1);
  }
  return [...count.entries()].sort((a, b) => b[1] - a[1]).map(([c]) => c);
}

export interface Experience {
  min: number;
  picMin: number;
  dualMin: number;
  ldg: number;
  n: number;
}

/** Erfahrung in einem Zeitraum (z.B. 12 Monate vor Ablauf der Klassenberechtigung), optional je Klasse */
export function experience(entries: LogEntry[], settings: AppSettings, days: number, cls?: AircraftClass, now = Date.now()): Experience {
  const basis = settings.logbook.timeBasis;
  const r: Experience = { min: 0, picMin: 0, dualMin: 0, ldg: 0, n: 0 };
  for (const e of entries) {
    if (!asPilot(e) || now - flightTime(e) > days * DAY_MS || flightTime(e) > now) continue;
    if (cls && classOf(e.aircraftReg, settings) !== cls) continue;
    const m = entryMinutes(e, basis);
    r.min += m;
    if (e.role === 'PIC' || e.role === 'FI') r.picMin += m;
    if (e.role === 'DUAL') r.dualMin += m;
    r.ldg += e.landings;
    r.n++;
  }
  return r;
}
