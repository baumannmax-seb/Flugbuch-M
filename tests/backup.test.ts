import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { db, type LogEntry } from '../src/lib/db';
import { buildBackup, parseBackup, restoreBackup, sanitizeEntry } from '../src/lib/backup';
import { DEFAULT_APP_SETTINGS } from '../src/lib/settings';

const entry = (id: string, extra: Partial<LogEntry> = {}): LogEntry => ({
  id,
  date: Date.UTC(2026, 5, 1),
  aircraftReg: 'D-MABC',
  aircraftType: 'WT9',
  from: 'EDFM',
  to: 'EDFM',
  offBlock: null,
  takeoff: null,
  landing: null,
  onBlock: null,
  flightMin: 42,
  blockMin: 50,
  landings: 3,
  touchAndGos: 2,
  pic: 'Ich',
  role: 'PIC',
  remarks: '',
  createdAt: 1,
  source: 'manual',
  ...extra,
});

describe('Backup', () => {
  it('sichert Flugbuch, Tracks, Platzdaten und Dateien – ohne API-Key – und stellt sie wieder her', async () => {
    await db.putEntry(entry('a', { trackId: 't1', source: 'gps' }));
    await db.putTrack({ id: 't1', points: [{ t: 1, lat: 50, lon: 8, alt: 100, speed: 0, track: null }], events: [] });
    await db.set('field:EDFM', { circuits: { '24': { dir: 'R' } }, active: '24', notes: 'PPR', docs: [{ id: 'x', name: 'vac.pdf', type: 'application/pdf' }] });
    await db.set('fieldsShown', ['EDFM']);
    await db.set('doc:EDFM:x', new Blob([new Uint8Array([1, 2, 3, 250])], { type: 'application/pdf' }));
    await db.set('ofmx', { gross: true }); // gehört nicht ins Backup

    const settings = { ...DEFAULT_APP_SETTINGS, pilotName: 'Max', openAipKey: 'GEHEIM' };
    const file = await buildBackup(settings);
    const json = JSON.stringify(file);
    expect(json).not.toContain('GEHEIM');
    expect(file.kv?.['ofmx']).toBeUndefined();
    expect(Object.keys(file.blobs ?? {})).toEqual(['doc:EDFM:x']);

    // alles löschen, dann wiederherstellen
    await db.deleteEntry('a');
    await db.deleteTrack('t1');
    await db.del('field:EDFM');
    await db.del('doc:EDFM:x');

    const parsed = parseBackup(json);
    expect(parsed.entries).toHaveLength(1);
    const restored = await restoreBackup(parsed, { ...DEFAULT_APP_SETTINGS, openAipKey: 'MEINER' }, 'merge');
    expect(restored.pilotName).toBe('Max');
    expect(restored.openAipKey).toBe('MEINER'); // aktueller Key bleibt erhalten

    expect((await db.listEntries()).map((e) => e.id)).toEqual(['a']);
    expect(await db.getTrack('t1')).toBeTruthy();
    expect((await db.get<{ notes: string }>('field:EDFM'))?.notes).toBe('PPR');
    const blob = await db.get<Blob>('doc:EDFM:x');
    expect(blob).toBeTruthy();
    expect([...new Uint8Array(await blob!.arrayBuffer())]).toEqual([1, 2, 3, 250]);
  });

  it('„Ersetzen“ löscht vorhandene Einträge, „Hinzufügen“ behält sie', async () => {
    await db.putEntry(entry('alt'));
    const p = parseBackup(JSON.stringify({ version: 2, entries: [entry('neu')], tracks: [] }));
    await restoreBackup(p, DEFAULT_APP_SETTINGS, 'merge');
    expect((await db.listEntries()).map((e) => e.id).sort()).toContain('alt');
    await restoreBackup(p, DEFAULT_APP_SETTINGS, 'replace');
    expect((await db.listEntries()).map((e) => e.id)).toEqual(['neu']);
  });

  it('prüft die Datei vor dem Import', () => {
    expect(() => parseBackup('kein json')).toThrow(/kein gültiges Backup/);
    expect(() => parseBackup('{"foo":1}')).toThrow(/keine Flugbucheinträge/);
    expect(() => parseBackup(JSON.stringify({ version: 99, entries: [] }))).toThrow(/neueren App-Version/);
    const p = parseBackup(JSON.stringify({ version: 1, entries: [entry('ok'), { id: 5 }, null, { id: 'x' }], tracks: [{ id: 'kaputt' }] }));
    expect(p.entries.map((e) => e.id)).toEqual(['ok']);
    expect(p.skipped).toBe(3);
    expect(p.tracks).toHaveLength(0);
  });

  it('ergänzt fehlende Felder alter Einträge mit sicheren Werten', () => {
    const e = sanitizeEntry({ id: 'v1', date: 5, landings: -2, role: 'XYZ' })!;
    expect(e.role).toBe('PIC');
    expect(e.landings).toBe(0);
    expect(e.from).toBe('');
    expect(e.takeoff).toBeNull();
    expect(e.source).toBe('manual');
  });
});
