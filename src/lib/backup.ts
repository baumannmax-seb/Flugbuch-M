/**
 * Vollständiges Backup aller Nutzerdaten als eine JSON-Datei.
 *
 * Enthalten: Einstellungen (ohne openAIP-Key), Flugbuch, GPS-Tracks, eigene Platzdaten
 * (Platzrunden, Notizen), Anflugkarten und eigene Flugzeugfotos.
 * Nicht enthalten (lassen sich neu laden): openflightmaps-Daten, Offline-Karten (MBTiles),
 * openAIP-Zwischenspeicher, laufende Aufzeichnung.
 */
import { db, type LogEntry, type Track } from './db';
import { download } from './export';
import { DEFAULT_APP_SETTINGS, type AppSettings } from './settings';

export const BACKUP_VERSION = 2;
const LAST_BACKUP_KEY = 'lastBackupAt';

/** kv-Schlüssel mit JSON-Werten bzw. mit Dateien (Blobs), die ins Backup gehören */
const KV_JSON = (k: string) => k.startsWith('field:') || k === 'fieldsShown';
const KV_BLOB = (k: string) => k.startsWith('doc:') || k.startsWith('acimg:');

interface BlobJson {
  type: string;
  name?: string;
  data: string; // Base64
}

export interface BackupFile {
  app: 'Platzrunde';
  version: number;
  createdAt: number;
  settings?: AppSettings;
  entries: LogEntry[];
  tracks: Track[];
  kv?: Record<string, unknown>;
  blobs?: Record<string, BlobJson>;
}

async function blobToJson(b: Blob): Promise<BlobJson> {
  const bytes = new Uint8Array(await b.arrayBuffer());
  let bin = '';
  for (let i = 0; i < bytes.length; i += 0x8000) bin += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return { type: b.type, name: (b as File).name || undefined, data: btoa(bin) };
}

function jsonToBlob(j: BlobJson): Blob {
  const bin = atob(j.data);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return j.name ? new File([bytes], j.name, { type: j.type }) : new Blob([bytes], { type: j.type });
}

export async function buildBackup(settings: AppSettings): Promise<BackupFile> {
  const [entries, tracks, keys] = await Promise.all([db.listEntries(), db.listTracks(), db.kvKeys()]);
  const kv: Record<string, unknown> = {};
  const blobs: Record<string, BlobJson> = {};
  for (const k of keys) {
    if (KV_JSON(k)) kv[k] = await db.get(k);
    else if (KV_BLOB(k)) {
      const b = await db.get<Blob>(k);
      if (b instanceof Blob) blobs[k] = await blobToJson(b);
    }
  }
  // Der persönliche API-Key gehört nicht in eine Datei, die evtl. per Mail/Cloud weitergegeben wird
  return { app: 'Platzrunde', version: BACKUP_VERSION, createdAt: Date.now(), settings: { ...settings, openAipKey: '' }, entries, tracks, kv, blobs };
}

/** Backup erstellen und übergeben (Download bzw. iOS-Teilen-Dialog). false = abgebrochen. */
export async function exportBackup(settings: AppSettings): Promise<boolean> {
  const data = await buildBackup(settings);
  const ok = await download(`platzrunde-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(data), 'application/json');
  if (ok) await db.set(LAST_BACKUP_KEY, Date.now());
  return ok;
}

export const lastBackupAt = () => db.get<number>(LAST_BACKUP_KEY);

const isNum = (v: unknown) => typeof v === 'number' && isFinite(v);
const numOrNull = (v: unknown) => (isNum(v) ? (v as number) : null);
const str = (v: unknown) => (typeof v === 'string' ? v : '');

/** Eintrag aus einer Backup-Datei prüfen und auf ein gültiges LogEntry bringen; null = unbrauchbar */
export function sanitizeEntry(raw: unknown): LogEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const e = raw as Record<string, unknown>;
  if (typeof e.id !== 'string' || !e.id || !isNum(e.date)) return null;
  const role = ['PIC', 'DUAL', 'FI', 'PAX'].includes(e.role as string) ? (e.role as LogEntry['role']) : 'PIC';
  return {
    id: e.id,
    date: e.date as number,
    aircraftReg: str(e.aircraftReg),
    aircraftType: str(e.aircraftType),
    from: str(e.from),
    to: str(e.to),
    offBlock: numOrNull(e.offBlock),
    takeoff: numOrNull(e.takeoff),
    landing: numOrNull(e.landing),
    onBlock: numOrNull(e.onBlock),
    flightMin: isNum(e.flightMin) ? Math.max(0, e.flightMin as number) : 0,
    blockMin: isNum(e.blockMin) ? Math.max(0, e.blockMin as number) : 0,
    landings: isNum(e.landings) ? Math.max(0, e.landings as number) : 0,
    touchAndGos: isNum(e.touchAndGos) ? Math.max(0, e.touchAndGos as number) : 0,
    pic: str(e.pic),
    role,
    instructor: typeof e.instructor === 'string' ? e.instructor : undefined,
    student: typeof e.student === 'string' ? e.student : undefined,
    remarks: str(e.remarks),
    trackId: typeof e.trackId === 'string' ? e.trackId : undefined,
    createdAt: isNum(e.createdAt) ? (e.createdAt as number) : Date.now(),
    source: e.source === 'gps' ? 'gps' : 'manual',
  };
}

export interface ParsedBackup {
  data: BackupFile;
  entries: LogEntry[];
  tracks: Track[];
  skipped: number;
}

/** Datei lesen und prüfen – noch nichts speichern */
export function parseBackup(text: string): ParsedBackup {
  let raw: Partial<BackupFile>;
  try {
    raw = JSON.parse(text);
  } catch {
    throw new Error('Die Datei ist kein gültiges Backup (kein JSON).');
  }
  if (!raw || !Array.isArray(raw.entries)) throw new Error('Die Datei ist kein Platzrunde-Backup (keine Flugbucheinträge gefunden).');
  if (isNum(raw.version) && (raw.version as number) > BACKUP_VERSION) throw new Error('Das Backup stammt aus einer neueren App-Version. Bitte App aktualisieren.');
  const entries: LogEntry[] = [];
  let skipped = 0;
  for (const r of raw.entries) {
    const e = sanitizeEntry(r);
    if (e) entries.push(e);
    else skipped++;
  }
  const tracks = (Array.isArray(raw.tracks) ? raw.tracks : []).filter(
    (t): t is Track => !!t && typeof (t as Track).id === 'string' && Array.isArray((t as Track).points) && Array.isArray((t as Track).events)
  );
  return { data: raw as BackupFile, entries, tracks, skipped };
}

/**
 * Geprüftes Backup einspielen.
 * mode 'merge': Einträge kommen hinzu, gleiche Einträge (gleiche ID) werden überschrieben.
 * mode 'replace': vorhandenes Flugbuch und Tracks werden vorher gelöscht.
 * Gibt die neuen Einstellungen zurück (openAIP-Key bleibt der aktuelle, wenn das Backup keinen hat).
 */
export async function restoreBackup(p: ParsedBackup, current: AppSettings, mode: 'merge' | 'replace'): Promise<AppSettings> {
  if (mode === 'replace') {
    for (const e of await db.listEntries()) await db.deleteEntry(e.id);
    for (const t of await db.listTracks()) await db.deleteTrack(t.id);
  }
  for (const t of p.tracks) await db.putTrack(t);
  for (const e of p.entries) await db.putEntry(e);
  for (const [k, v] of Object.entries(p.data.kv ?? {})) if (KV_JSON(k)) await db.set(k, v);
  for (const [k, v] of Object.entries(p.data.blobs ?? {})) {
    if (!KV_BLOB(k) || !v || typeof v.data !== 'string') continue;
    try {
      await db.set(k, jsonToBlob(v));
    } catch {
      /* einzelne defekte Datei überspringen */
    }
  }
  const s = p.data.settings;
  if (!s || typeof s !== 'object') return current;
  return {
    ...DEFAULT_APP_SETTINGS,
    ...current,
    ...s,
    detector: { ...current.detector, ...(s.detector ?? {}) },
    units: { ...current.units, ...(s.units ?? {}) },
    mapShow: { ...current.mapShow, ...(s.mapShow ?? {}) },
    logbook: { ...current.logbook, ...(s.logbook ?? {}) },
    openAipKey: s.openAipKey || current.openAipKey,
  };
}
