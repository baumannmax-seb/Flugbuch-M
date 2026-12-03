/**
 * Anzeige und Eingabe von Datum/Uhrzeit im Flugbuch – wahlweise in UTC (EASA-Standard) oder Ortszeit.
 * Gespeichert wird immer als Zeitpunkt (ms seit 1970); nur Darstellung und Eingabe hängen von der Einstellung ab.
 */

let utcMode = true;

/** Zeitzone für Anzeige/Eingabe festlegen (wird beim Laden und Ändern der Einstellungen gesetzt) */
export function setUtcMode(utc: boolean) {
  utcMode = utc;
}
export const isUtcMode = () => utcMode;
/** Kurzbezeichnung für Spaltenköpfe / Beschriftungen */
export const tzLabel = (utc = utcMode) => (utc ? 'UTC' : 'Ortszeit');

export const DAY_MS = 86400000;
const p2 = (n: number) => String(n).padStart(2, '0');

/** Jahr, Monat (0–11), Tag, Stunde, Minute eines Zeitpunkts in der gewählten Zeitzone */
export function parts(t: number, utc = utcMode) {
  const d = new Date(t);
  return utc
    ? { y: d.getUTCFullYear(), m: d.getUTCMonth(), d: d.getUTCDate(), h: d.getUTCHours(), min: d.getUTCMinutes() }
    : { y: d.getFullYear(), m: d.getMonth(), d: d.getDate(), h: d.getHours(), min: d.getMinutes() };
}

/** Zeitpunkt aus Kalenderangaben in der gewählten Zeitzone */
export function makeTime(y: number, m: number, d: number, h = 0, min = 0, utc = utcMode): number {
  return utc ? Date.UTC(y, m, d, h, min) : new Date(y, m, d, h, min).getTime();
}

export function fmtTime(t: number | undefined | null, utc = utcMode): string {
  if (!t) return '–';
  const x = parts(t, utc);
  return `${p2(x.h)}:${p2(x.min)}`;
}

export function fmtDate(t: number, utc = utcMode): string {
  const x = parts(t, utc);
  return `${p2(x.d)}.${p2(x.m + 1)}.${x.y}`;
}

export const yearOf = (t: number, utc = utcMode) => parts(t, utc).y;

/** Wert für <input type="date"> */
export function toDateInput(t: number, utc = utcMode): string {
  const x = parts(t, utc);
  return `${x.y}-${p2(x.m + 1)}-${p2(x.d)}`;
}

/** Wert für <input type="time"> */
export function toTimeInput(t: number | null, utc = utcMode): string {
  return t ? fmtTime(t, utc) : '';
}

/** Uhrzeit „HH:MM“ am Kalendertag von `day` → Zeitpunkt (null bei leerer Eingabe) */
export function atClock(day: number, hhmm: string, utc = utcMode): number | null {
  const m = hhmm.match(/^(\d{1,2}):(\d{2})/);
  if (!m) return null;
  const x = parts(day, utc);
  return makeTime(x.y, x.m, x.d, +m[1], +m[2], utc);
}

/** Mittag des Kalendertags aus „YYYY-MM-DD“ (Mittag: robust gegen Zeitzonen-Verschiebungen) */
export function dateFromInput(v: string, utc = utcMode): number | null {
  const m = v.match(/^(\d{4})-(\d{2})-(\d{2})$/);
  return m ? makeTime(+m[1], +m[2] - 1, +m[3], 12, 0, utc) : null;
}
