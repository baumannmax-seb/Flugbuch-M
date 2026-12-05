/**
 * Auswertung „Wo ich war“: besuchte Flugplätze, geflogene Verbindungen und Strecke.
 *
 * Quellen: Von/Nach jedes Eintrags (auch manuell / CSV) und – wo vorhanden – der GPS-Track. Mit Track wird jede
 * Landung (auch Touch-and-Go) dem Platz zugeordnet, an dem sie wirklich stattfand (z. B. T&Gs an einem
 * Nachbarplatz bei einem Flug EDSH → EDSH); ohne Track zählen alle Landungen am Zielplatz.
 */
import type { LogEntry, Track } from './db';
import { getAirfieldsSync, nearestAirfield, type Airfield } from './airfields';
import { distance } from './geo';

export interface PlaceStat {
  field: Airfield;
  landings: number;
  /** Flüge, die dort gestartet, gelandet oder durchgestartet sind */
  flights: number;
  first: number;
  last: number;
  home: boolean;
}

export interface RouteStat {
  a: Airfield;
  b: Airfield;
  count: number;
}

export interface PlacesSummary {
  places: PlaceStat[]; // nach Landungen absteigend
  routes: RouteStat[];
  home: PlaceStat | null;
  newThisYear: PlaceStat[];
  farthest: { place: PlaceStat; distM: number } | null;
  /** geflogene Strecke aus GPS-Tracks (m) und Zahl der Flüge mit Track */
  trackDistM: number;
  trackFlights: number;
  /** Einträge, deren Plätze nicht in der Flugplatz-Datenbank stehen */
  unknown: number;
}

const flightT = (e: LogEntry) => e.takeoff ?? e.offBlock ?? e.date;

/** Geflogene Strecke eines Tracks (m); unplausible Sprünge (> 300 kt zwischen zwei Punkten, GPS-Ausreißer) zählen nicht */
export function trackDistance(t: Track): number {
  let d = 0;
  for (let i = 1; i < t.points.length; i++) {
    const a = t.points[i - 1];
    const b = t.points[i];
    const s = distance(a.lat, a.lon, b.lat, b.lon);
    const dt = (b.t - a.t) / 1000;
    if (dt > 0 && s / dt < 155) d += s;
  }
  return d;
}

export function summarizePlaces(entries: LogEntry[], tracks: Map<string, Track>, now = Date.now()): PlacesSummary {
  const byIcao = new Map<string, Airfield>();
  for (const f of getAirfieldsSync()) byIcao.set(f.icao.toUpperCase(), f);
  const lookup = (code: string) => byIcao.get(code.trim().toUpperCase()) ?? null;

  const stats = new Map<string, PlaceStat>();
  const routes = new Map<string, RouteStat>();
  let unknown = 0;
  let trackDistM = 0;
  let trackFlights = 0;

  const touch = (f: Airfield, t: number, landings: number, seen: Set<string>) => {
    let s = stats.get(f.icao);
    if (!s) stats.set(f.icao, (s = { field: f, landings: 0, flights: 0, first: t, last: t, home: false }));
    s.landings += landings;
    if (!seen.has(f.icao)) {
      s.flights++;
      seen.add(f.icao);
    }
    s.first = Math.min(s.first, t);
    s.last = Math.max(s.last, t);
  };

  for (const e of entries) {
    const t = flightT(e);
    const from = lookup(e.from);
    const to = lookup(e.to);
    if ((e.from && !from) || (e.to && !to)) unknown++;
    const seen = new Set<string>();
    const tr = e.trackId ? tracks.get(e.trackId) : undefined;
    // Reihenfolge der besuchten Plätze für die Verbindungslinien
    const seq: Airfield[] = [];
    if (from) {
      touch(from, t, 0, seen);
      seq.push(from);
    }
    const ldg = tr?.events.filter((x) => x.type === 'landing') ?? [];
    if (tr) {
      trackDistM += trackDistance(tr);
      trackFlights++;
    }
    if (ldg.length) {
      for (const l of ldg) {
        const f = nearestAirfield(l.lat, l.lon, 4000)?.field ?? to;
        if (!f) continue;
        touch(f, l.t, 1, seen);
        seq.push(f);
      }
    } else if (to) {
      touch(to, e.landing ?? t, Math.max(0, e.landings), seen);
      seq.push(to);
    }
    for (let i = 1; i < seq.length; i++) {
      const a = seq[i - 1];
      const b = seq[i];
      if (a.icao === b.icao) continue;
      const [x, y] = a.icao < b.icao ? [a, b] : [b, a];
      const k = `${x.icao}|${y.icao}`;
      const r = routes.get(k);
      if (r) r.count++;
      else routes.set(k, { a: x, b: y, count: 1 });
    }
  }

  const places = [...stats.values()].sort((a, b) => b.landings - a.landings || b.flights - a.flights);
  const home = places[0] ?? null;
  if (home) home.home = true;
  const year = new Date(now).getFullYear();
  const newThisYear = places.filter((p) => new Date(p.first).getFullYear() === year).sort((a, b) => a.first - b.first);
  let farthest: PlacesSummary['farthest'] = null;
  if (home)
    for (const p of places) {
      const d = distance(home.field.lat, home.field.lon, p.field.lat, p.field.lon);
      if (!farthest || d > farthest.distM) farthest = { place: p, distM: d };
    }
  if (farthest && farthest.distM < 1000) farthest = null;
  return { places, routes: [...routes.values()].sort((a, b) => b.count - a.count), home, newThisYear, farthest, trackDistM, trackFlights, unknown };
}

/** Erdumfang am Äquator in m – für „x % um die Erde“ */
export const EARTH_CIRCUMFERENCE_M = 40075000;
