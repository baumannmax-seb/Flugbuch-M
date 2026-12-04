// Flugplatz-Datenbank (Quelle: OurAirports, Public Domain) – DE + Nachbarländer, inkl. UL-Plätze
import { distance } from './geo';

export interface Airfield {
  icao: string;
  name: string;
  lat: number;
  lon: number;
  elevFt: number;
}

let cache: Airfield[] | null = null;
let loading: Promise<Airfield[]> | null = null;

// Räumlicher Index: Plätze nach 1°-Zellen – Umgebungssuche ohne alle ~4000 Plätze durchzugehen
let grid: Map<string, Airfield[]> = new Map();
const cellKey = (la: number, lo: number) => `${la}|${lo}`;
function buildGrid(list: Airfield[]) {
  grid = new Map();
  for (const f of list) {
    const k = cellKey(Math.floor(f.lat), Math.floor(f.lon));
    const c = grid.get(k);
    if (c) c.push(f);
    else grid.set(k, [f]);
  }
}

/** Plätze im Rechteck (Grad) */
export function airfieldsInBounds(south: number, west: number, north: number, east: number): Airfield[] {
  const out: Airfield[] = [];
  for (let la = Math.floor(south); la <= Math.floor(north); la++)
    for (let lo = Math.floor(west); lo <= Math.floor(east); lo++)
      for (const f of grid.get(cellKey(la, lo)) ?? []) if (f.lat >= south && f.lat <= north && f.lon >= west && f.lon <= east) out.push(f);
  return out;
}

export function loadAirfields(): Promise<Airfield[]> {
  if (cache) return Promise.resolve(cache);
  if (!loading) {
    loading = fetch('./airfields.json')
      .then((r) => r.json())
      .then((rows: [string, string, number, number, number][]) => {
        cache = rows.map(([icao, name, lat, lon, elevFt]) => ({ icao, name, lat, lon, elevFt }));
        buildGrid(cache);
        return cache;
      })
      .catch(() => (cache = []));
  }
  return loading;
}

export function setAirfields(list: Airfield[]) {
  cache = list;
  buildGrid(list);
}

export function getAirfieldsSync(): Airfield[] {
  return cache ?? [];
}

/** Nächster Flugplatz innerhalb maxDist (m); optional nur Plätze, die `accept` erfüllen */
export function nearestAirfield(lat: number, lon: number, maxDist = Infinity, accept?: (f: Airfield) => boolean): { field: Airfield; dist: number } | null {
  let best: Airfield | null = null;
  let bestD = Infinity;
  // Umkreis von 1,5° Breite / 2,5° Länge (~170 km) – wie bisher als grober Vorfilter
  for (const f of airfieldsInBounds(lat - 1.5, lon - 2.5, lat + 1.5, lon + 2.5)) {
    if (accept && !accept(f)) continue;
    const d = distance(lat, lon, f.lat, f.lon);
    if (d < bestD) {
      bestD = d;
      best = f;
    }
  }
  if (!best || bestD > maxDist) return null;
  return { field: best, dist: bestD };
}

export function searchAirfields(q: string, limit = 20): Airfield[] {
  const s = q.trim().toLowerCase();
  if (!s) return [];
  const list = getAirfieldsSync();
  const exact = list.filter((f) => f.icao.toLowerCase().startsWith(s));
  const byName = list.filter((f) => !f.icao.toLowerCase().startsWith(s) && f.name.toLowerCase().includes(s));
  return [...exact, ...byName].slice(0, limit);
}
