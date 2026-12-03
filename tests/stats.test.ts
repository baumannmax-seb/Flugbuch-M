import { describe, expect, it } from 'vitest';
import type { LogEntry } from '../src/lib/db';
import { classFromReg, entryMinutes, experience, paxCurrency, totals } from '../src/lib/stats';
import { DEFAULT_APP_SETTINGS, type AppSettings } from '../src/lib/settings';

const DAY = 86400000;
const NOW = Date.UTC(2026, 11, 1, 12);
let n = 0;
const e = (daysAgo: number, extra: Partial<LogEntry> = {}): LogEntry => {
  const t = NOW - daysAgo * DAY;
  return {
    id: String(n++), date: t, aircraftReg: 'D-MABC', aircraftType: 'WT9', from: 'EDFM', to: 'EDFM',
    offBlock: t - 10 * 60000, takeoff: t, landing: t + 50 * 60000, onBlock: t + 60 * 60000,
    flightMin: 50, blockMin: 70, landings: 1, touchAndGos: 0, pic: 'Ich', role: 'PIC', remarks: '', createdAt: 0, source: 'manual',
    ...extra,
  };
};
const S: AppSettings = { ...DEFAULT_APP_SETTINGS, aircraft: [{ reg: 'D-EXYZ', type: 'C172' }, { reg: 'OE-7123', type: 'C42', cls: 'UL' }] };

describe('Summen', () => {
  it('zählt nach EASA die Blockzeit, ohne Blockzeit die Zeit Start–Landung', () => {
    expect(entryMinutes(e(1), 'block')).toBe(70);
    expect(entryMinutes(e(1), 'airborne')).toBe(50);
    expect(entryMinutes(e(1, { blockMin: 0 }), 'block')).toBe(50);
  });
  it('Mitflüge zählen nicht zu den eigenen Stunden und Landungen', () => {
    const t = totals([e(1), e(2, { role: 'PAX', landings: 4 })], 'block');
    expect(t).toEqual({ min: 70, ldg: 1, n: 1 });
  });
});

describe('Klasse', () => {
  it('leitet die Klasse aus dem Kennzeichen ab, Hangar-Einstellung hat Vorrang', () => {
    expect(classFromReg('D-MABC')).toBe('UL');
    expect(classFromReg('D-EXYZ')).toBe('SEP');
    expect(classFromReg('D-KABC')).toBe('TMG');
    expect(classFromReg('D-GABC')).toBe('MEP');
    expect(paxCurrency([e(1, { aircraftReg: 'OE-7123', landings: 3 })], S, 'UL', NOW).ok).toBe(true);
  });
});

describe('Passagiermitnahme', () => {
  it('3 Landungen in 90 Tagen – gültig bis drittletzte Landung + 90 Tage', () => {
    const p = paxCurrency([e(5), e(10, { landings: 2 }), e(40)], S, 'UL', NOW);
    expect(p.ldg90).toBe(4);
    expect(p.ok).toBe(true);
    expect(p.validUntil).toBe(NOW - 10 * DAY + 90 * DAY);
  });
  it('zählt keine Mitflüge, keine Flüge als Fluglehrer und keine andere Klasse', () => {
    const l = [e(1, { role: 'PAX', landings: 5 }), e(2, { role: 'FI', landings: 5 }), e(3, { aircraftReg: 'D-EXYZ', landings: 5 }), e(4, { landings: 2 })];
    const ul = paxCurrency(l, S, 'UL', NOW);
    expect(ul.ldg90).toBe(2);
    expect(ul.ok).toBe(false);
    expect(paxCurrency(l, S, 'SEP', NOW).ok).toBe(true);
  });
  it('Schulungsflüge zählen (man steuert selbst), abgelaufene nicht', () => {
    expect(paxCurrency([e(20, { role: 'DUAL', landings: 3 })], S, 'UL', NOW).ok).toBe(true);
    const old = paxCurrency([e(91, { landings: 3 })], S, 'UL', NOW);
    expect(old.ok).toBe(false);
    expect(old.ldg90).toBe(0);
  });
  it('warnt 14 Tage vor Ablauf', () => {
    expect(paxCurrency([e(80, { landings: 3 })], S, 'UL', NOW).soon).toBe(true);
  });
});

describe('Erfahrung', () => {
  it('summiert Stunden, PIC- und Lehrerzeit im Zeitraum je Klasse', () => {
    const l = [e(10), e(20, { role: 'DUAL' }), e(400), e(30, { aircraftReg: 'D-EXYZ' }), e(5, { role: 'PAX' })];
    const x = experience(l, S, 365, 'UL', NOW);
    expect(x).toEqual({ min: 140, picMin: 70, dualMin: 70, ldg: 2, n: 2 });
  });
});
