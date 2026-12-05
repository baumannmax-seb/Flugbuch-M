import { describe, expect, it } from 'vitest';
import { setAirfields } from '../src/lib/airfields';
import { summarizePlaces } from '../src/lib/places';
import type { LogEntry, Track } from '../src/lib/db';

setAirfields([
  { icao: 'EDSH', name: 'Backnang', lat: 48.92, lon: 9.45, elevFt: 965 },
  { icao: 'EDTY', name: 'Schwäbisch Hall', lat: 49.118, lon: 9.783, elevFt: 1299 },
  { icao: 'EDNY', name: 'Friedrichshafen', lat: 47.671, lon: 9.511, elevFt: 1367 },
]);

const entry = (id: string, from: string, to: string, t: number, landings: number, trackId?: string): LogEntry => ({
  id, date: t, aircraftReg: 'D-MCJD', aircraftType: '', from, to, offBlock: t, takeoff: t, landing: t + 3600e3, onBlock: t + 3600e3,
  flightMin: 60, blockMin: 60, landings, touchAndGos: 0, pic: '', role: 'PIC', remarks: '', createdAt: 0, source: trackId ? 'gps' : 'manual', trackId,
});

describe('Wo ich war', () => {
  const t = Date.UTC(2026, 11, 5, 14);
  // Flug EDSH → EDSH mit zwei Touch-and-Gos in EDTY (Track)
  const track: Track = {
    id: 'tr',
    points: [
      { t, lat: 48.92, lon: 9.45, alt: 300, speed: null, track: null },
      { t: t + 600e3, lat: 49.118, lon: 9.783, alt: 400, speed: null, track: null },
      { t: t + 1800e3, lat: 48.92, lon: 9.45, alt: 300, speed: null, track: null },
    ],
    events: [
      { type: 'takeoff', t, lat: 48.92, lon: 9.45 },
      { type: 'landing', t: t + 600e3, lat: 49.118, lon: 9.783, kind: 'touch_and_go' },
      { type: 'landing', t: t + 700e3, lat: 49.1181, lon: 9.7831, kind: 'touch_and_go' },
      { type: 'landing', t: t + 1800e3, lat: 48.9201, lon: 9.4501, kind: 'full_stop' },
    ],
  };
  const entries = [
    entry('a', 'EDSH', 'EDSH', t, 3, 'tr'),
    entry('b', 'EDSH', 'EDNY', Date.UTC(2025, 5, 1), 1),
    entry('c', 'EDNY', 'EDSH', Date.UTC(2025, 5, 1, 4), 1),
    entry('d', 'EDSH', 'XXXX', Date.UTC(2025, 5, 2), 1),
  ];
  const s = summarizePlaces(entries, new Map([['tr', track]]), t);

  it('ordnet Landungen mit Track dem tatsächlichen Platz zu', () => {
    const by = Object.fromEntries(s.places.map((p) => [p.field.icao, p]));
    expect(by.EDTY.landings).toBe(2);
    expect(by.EDTY.flights).toBe(1);
    expect(by.EDSH.landings).toBe(2); // Full-Stop des Track-Flugs + Rückflug von EDNY
    expect(by.EDNY.landings).toBe(1);
    expect(s.home?.field.icao).toBe('EDSH');
  });

  it('zählt Verbindungen, neue Plätze, weitesten Platz und Strecke', () => {
    const r = Object.fromEntries(s.routes.map((x) => [`${x.a.icao}-${x.b.icao}`, x.count]));
    expect(r['EDSH-EDTY']).toBe(2); // hin zum T&G und zurück
    expect(r['EDNY-EDSH']).toBe(2);
    expect(s.newThisYear.map((p) => p.field.icao)).toEqual(['EDTY']);
    expect(s.farthest?.place.field.icao).toBe('EDNY');
    expect(s.trackFlights).toBe(1);
    expect(s.trackDistM).toBeGreaterThan(40000);
    expect(s.unknown).toBe(1);
  });
});
