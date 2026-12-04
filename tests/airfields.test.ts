import { describe, expect, it } from 'vitest';
import { airfieldsInBounds, nearestAirfield, setAirfields, type Airfield } from '../src/lib/airfields';
import { isLandable } from '../src/lib/airfieldDetails';

const f = (icao: string, name: string, lat: number, lon: number): Airfield => ({ icao, name, lat, lon, elevFt: 0 });

describe('Flugplätze', () => {
  setAirfields([
    f('PARA', 'Tandem Paraglider Field', 50.001, 8.5),
    f('HELI', 'Klinik Heliport', 50.002, 8.5),
    f('EDXX', 'Musterstadt', 50.05, 8.5),
    f('FAR', 'Weit weg', 53, 13),
    f('EDGG', 'Hügel Glider Field', 50.03, 8.5),
  ]);

  it('findet Plätze über den räumlichen Index', () => {
    expect(airfieldsInBounds(49.9, 8.4, 50.1, 8.6).map((a) => a.icao).sort()).toEqual(['EDGG', 'EDXX', 'HELI', 'PARA']);
    expect(airfieldsInBounds(52.5, 12.5, 53.5, 13.5).map((a) => a.icao)).toEqual(['FAR']);
  });

  it('NRST überspringt Gleitschirm- und Hubschrauberlandeplätze, Segelfluggelände bleiben', () => {
    expect(nearestAirfield(50, 8.5)?.field.icao).toBe('PARA');
    expect(nearestAirfield(50, 8.5, Infinity, isLandable)?.field.icao).toBe('EDGG');
  });

  it('respektiert die Maximaldistanz', () => {
    expect(nearestAirfield(50, 8.5, 200)?.field.icao).toBe('PARA');
    expect(nearestAirfield(51, 10, 1000)).toBeNull();
  });
});
