import { beforeEach, describe, expect, it } from 'vitest';
import type { LogEntry } from '../src/lib/db';
import { checkEntry, setClock, shiftToDate } from '../src/lib/entryCheck';
import { dateFromInput, fmtDate, fmtTime, setUtcMode, toDateInput } from '../src/lib/time';

const base = (): LogEntry => ({
  id: 'x', date: Date.UTC(2026, 5, 1, 12), aircraftReg: 'D-MABC', aircraftType: '', from: 'EDFM', to: 'EDFE',
  offBlock: null, takeoff: null, landing: null, onBlock: null, flightMin: 0, blockMin: 0, landings: 1, touchAndGos: 0,
  pic: '', role: 'PIC', remarks: '', createdAt: 0, source: 'manual',
});

describe('Uhrzeiten (UTC)', () => {
  beforeEach(() => setUtcMode(true));

  it('zeigt Zeiten in UTC', () => {
    expect(fmtTime(Date.UTC(2026, 5, 1, 23, 5))).toBe('23:05');
    expect(fmtDate(Date.UTC(2026, 5, 1, 23, 5))).toBe('01.06.2026');
    expect(toDateInput(dateFromInput('2026-06-01')!)).toBe('2026-06-01');
  });

  it('legt Zeiten über Mitternacht auf den Folgetag und rechnet Flug- und Blockzeit', () => {
    let e = base();
    e = setClock(e, 'offBlock', '23:30');
    e = setClock(e, 'takeoff', '23:40');
    e = setClock(e, 'landing', '00:25');
    e = setClock(e, 'onBlock', '00:35');
    expect(e.flightMin).toBe(45);
    expect(e.blockMin).toBe(65);
    expect(e.landing).toBe(Date.UTC(2026, 5, 2, 0, 25));
    // Korrektur der Landezeit auf denselben Tag funktioniert weiterhin
    e = setClock(e, 'landing', '23:55');
    expect(e.landing).toBe(Date.UTC(2026, 5, 1, 23, 55));
    expect(e.flightMin).toBe(15);
  });

  it('verschiebt beim Datumswechsel alle Zeiten um dieselben Tage', () => {
    let e = setClock(setClock(base(), 'takeoff', '23:40'), 'landing', '00:20');
    e = shiftToDate(e, dateFromInput('2026-06-10')!);
    expect(e.takeoff).toBe(Date.UTC(2026, 5, 10, 23, 40));
    expect(e.landing).toBe(Date.UTC(2026, 5, 11, 0, 20));
    expect(e.flightMin).toBe(40);
  });
});

describe('Plausibilität', () => {
  it('meldet typische Eingabefehler', () => {
    const w = checkEntry({ ...base(), aircraftReg: '', touchAndGos: 3, landings: 2, flightMin: 80, blockMin: 60, role: 'DUAL' });
    expect(w.join(' ')).toMatch(/Kennzeichen fehlt/);
    expect(w.join(' ')).toMatch(/Mehr Touch-and-Gos/);
    expect(w.join(' ')).toMatch(/Betriebszeit .* ist länger als die Flugzeit/);
    expect(w.join(' ')).toMatch(/Fluglehrer fehlt/);
  });
  it('ist bei einem vollständigen Eintrag still', () => {
    expect(checkEntry({ ...base(), flightMin: 50, blockMin: 60 }, Date.UTC(2026, 5, 2))).toEqual([]);
  });
});

describe('Uhrzeiten (Ortszeit)', () => {
  it('rechnet über Mitternacht auch in Ortszeit', () => {
    setUtcMode(false);
    let e = { ...base(), date: new Date(2026, 5, 1, 12).getTime() };
    e = setClock(setClock(e, 'takeoff', '23:40'), 'landing', '00:25');
    expect(e.landing).toBe(new Date(2026, 5, 2, 0, 25).getTime());
    expect(e.flightMin).toBe(45);
    expect(fmtTime(e.takeoff)).toBe('23:40');
    setUtcMode(true);
  });
});
