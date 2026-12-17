import fs from 'node:fs';
import path from 'node:path';
import type { DatabaseSync as SqliteDatabaseSync } from 'node:sqlite';

export type StoredCardKind =
  | 'builtin'
  | 'native-plugin'
  | 'iframe-url'
  | 'external-url'
  | 'html-widget';

export type StoredCardVisibility = 'public' | 'staff' | 'admin';

export interface StoredDirectoryCard {
  id: string;
  kind: StoredCardKind;
  title: string;
  badge: string;
  description: string;
  footerLabel: string;
  ctaLabel: string;
  accent: 'emerald' | 'amber' | 'sky' | 'indigo' | 'rose';
  icon:
    | 'images'
    | 'calculator'
    | 'sparkles'
    | 'package'
    | 'blocks'
    | 'globe'
    | 'filecode'
    | 'database'
    | 'wrench';
  target: string;
  htmlContent: string;
  coverImage: string;
  visibility: StoredCardVisibility;
  enabled: boolean;
  order: number;
  builtin: boolean;
  updatedAt: string;
}

export interface StoredPluginRecord {
  id: string;
  pluginId: string;
  recordKey: string;
  title: string;
  payload: Record<string, unknown>;
  visibility: 'private' | 'team' | 'public';
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
}

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;
const VALID_KEY_RE = /^[a-zA-Z0-9_.-]{1,128}$/;

interface JsonFallbackStore {
  cards: StoredDirectoryCard[];
  records: StoredPluginRecord[];
}

function getDataDir(): string {
  return path.resolve(process.cwd(), 'data');
}

function ensureDataDir(): string {
  const dir = getDataDir();
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  return dir;
}

let sqliteDb: SqliteDatabaseSync | null | undefined;

async function getPluginSqliteDb(): Promise<SqliteDatabaseSync | null> {
  if (sqliteDb !== undefined) return sqliteDb;
  try {
    const mod = await import('node:sqlite');
    const dir = ensureDataDir();
    const dbPath = path.join(dir, 'plugins.db');
    const db = new mod.DatabaseSync(dbPath);
    db.exec('PRAGMA journal_mode = WAL;');
    db.exec(`
      CREATE TABLE IF NOT EXISTS directory_cards (
        id TEXT PRIMARY KEY,
        sort_order INTEGER NOT NULL DEFAULT 0,
        data_json TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE TABLE IF NOT EXISTS plugin_records (
        id TEXT PRIMARY KEY,
        plugin_id TEXT NOT NULL,
        record_key TEXT NOT NULL,
        title TEXT NOT NULL,
        payload_json TEXT NOT NULL,
        visibility TEXT NOT NULL DEFAULT 'team',
        owner_email TEXT NOT NULL DEFAULT '',
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );
      CREATE INDEX IF NOT EXISTS idx_plugin_records_plugin ON plugin_records(plugin_id, updated_at DESC);
    `);
    sqliteDb = db;
    return db;
  } catch {
    sqliteDb = null;
    return null;
  }
}

function getFallbackFile(): string {
  return path.join(ensureDataDir(), 'plugins-store.json');
}

function readJsonFallback(): JsonFallbackStore {
  try {
    const file = getFallbackFile();
    if (!fs.existsSync(file)) return { cards: [], records: [] };
    const parsed = JSON.parse(fs.readFileSync(file, 'utf-8')) as Partial<JsonFallbackStore>;
    return {
      cards: Array.isArray(parsed.cards) ? parsed.cards : [],
      records: Array.isArray(parsed.records) ? parsed.records : [],
    };
  } catch {
    return { cards: [], records: [] };
  }
}

function writeJsonFallback(store: JsonFallbackStore): void {
  const file = getFallbackFile();
  fs.writeFileSync(file, JSON.stringify(store, null, 2), 'utf-8');
}

export function sanitizeDirectoryCard(raw: unknown): StoredDirectoryCard | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const obj = raw as Record<string, unknown>;
  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  const title = typeof obj.title === 'string' ? obj.title.trim() : '';
  if (!VALID_ID_RE.test(id) || !title) return null;

  const validKinds = new Set<StoredCardKind>([
    'builtin',
    'native-plugin',
    'iframe-url',
    'external-url',
    'html-widget',
  ]);
  const validAccents = new Set<StoredDirectoryCard['accent']>([
    'emerald',
    'amber',
    'sky',
    'indigo',
    'rose',
  ]);
  const validIcons = new Set<StoredDirectoryCard['icon']>([
    'images',
    'calculator',
    'sparkles',
    'package',
    'blocks',
    'globe',
    'filecode',
    'database',
    'wrench',
  ]);
  const validVisibility = new Set<StoredCardVisibility>(['public', 'staff', 'admin']);

  const kind = validKinds.has(obj.kind as StoredCardKind)
    ? (obj.kind as StoredCardKind)
    : 'native-plugin';
  const accent = validAccents.has(obj.accent as StoredDirectoryCard['accent'])
    ? (obj.accent as StoredDirectoryCard['accent'])
    : 'emerald';
  const icon = validIcons.has(obj.icon as StoredDirectoryCard['icon'])
    ? (obj.icon as StoredDirectoryCard['icon'])
    : 'blocks';
  const visibility = validVisibility.has(obj.visibility as StoredCardVisibility)
    ? (obj.visibility as StoredCardVisibility)
    : 'public';

  return {
    id,
    kind,
    title: title.slice(0, 100),
    badge: typeof obj.badge === 'string' ? obj.badge.trim().slice(0, 60) : '',
    description: typeof obj.description === 'string' ? obj.description.trim().slice(0, 320) : '',
    footerLabel: typeof obj.footerLabel === 'string' ? obj.footerLabel.trim().slice(0, 60) : '',
    ctaLabel:
      typeof obj.ctaLabel === 'string' && obj.ctaLabel.trim()
        ? obj.ctaLabel.trim().slice(0, 40)
        : 'Open App',
    accent,
    icon,
    target: typeof obj.target === 'string' ? obj.target.trim().slice(0, 1000) : '',
    htmlContent: typeof obj.htmlContent === 'string' ? obj.htmlContent.slice(0, 450_000) : '',
    coverImage: typeof obj.coverImage === 'string' ? obj.coverImage.slice(0, 250_000) : '',
    visibility,
    enabled: obj.enabled !== false,
    order:
      typeof obj.order === 'number' && Number.isFinite(obj.order)
        ? Math.max(0, Math.min(9999, Math.round(obj.order)))
        : 100,
    builtin: obj.builtin === true,
    updatedAt:
      typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
        ? obj.updatedAt.trim().slice(0, 64)
        : new Date().toISOString(),
  };
}

export async function getLocalPluginStoreInfo(): Promise<{
  engine: 'sqlite' | 'json';
  dbPath: string;
}> {
  const db = await getPluginSqliteDb();
  if (db) {
    return { engine: 'sqlite', dbPath: path.join(getDataDir(), 'plugins.db') };
  }
  return { engine: 'json', dbPath: getFallbackFile() };
}

export async function listLocalDirectoryCards(): Promise<StoredDirectoryCard[]> {
  const db = await getPluginSqliteDb();
  if (db) {
    const rows = db
      .prepare('SELECT data_json FROM directory_cards ORDER BY sort_order ASC, id ASC')
      .all() as Array<{ data_json: string }>;
    const out: StoredDirectoryCard[] = [];
    for (const row of rows) {
      try {
        const card = sanitizeDirectoryCard(JSON.parse(row.data_json));
        if (card) out.push(card);
      } catch {
        // Skip malformed row
      }
    }
    return out;
  }

  return readJsonFallback().cards.sort((a, b) => a.order - b.order);
}

export async function replaceLocalDirectoryCards(
  rawCards: unknown[],
): Promise<StoredDirectoryCard[]> {
  const cleaned: StoredDirectoryCard[] = [];
  const seen = new Set<string>();
  for (const item of rawCards) {
    const card = sanitizeDirectoryCard(item);
    if (!card || seen.has(card.id)) continue;
    seen.add(card.id);
    cleaned.push(card);
  }

  const db = await getPluginSqliteDb();
  if (db) {
    db.exec('BEGIN');
    try {
      db.exec('DELETE FROM directory_cards');
      const stmt = db.prepare(
        'INSERT INTO directory_cards (id, sort_order, data_json, updated_at) VALUES (?, ?, ?, ?)',
      );
      for (const card of cleaned) {
        stmt.run(card.id, card.order, JSON.stringify(card), card.updatedAt);
      }
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    return cleaned;
  }

  const current = readJsonFallback();
  writeJsonFallback({ ...current, cards: cleaned });
  return cleaned;
}

export async function listLocalPluginRecords(pluginId: string): Promise<StoredPluginRecord[]> {
  if (!VALID_ID_RE.test(pluginId)) {
    throw new Error('Invalid pluginId.');
  }
  const db = await getPluginSqliteDb();
  if (db) {
    const rows = db
      .prepare(
        'SELECT id, plugin_id, record_key, title, payload_json, visibility, owner_email, created_at, updated_at FROM plugin_records WHERE plugin_id = ? ORDER BY updated_at DESC LIMIT 200',
      )
      .all(pluginId) as Array<{
      id: string;
      plugin_id: string;
      record_key: string;
      title: string;
      payload_json: string;
      visibility: string;
      owner_email: string;
      created_at: string;
      updated_at: string;
    }>;
    return rows.map((row) => {
      let payload: Record<string, unknown> = {};
      try {
        const parsed = JSON.parse(row.payload_json);
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          payload = parsed as Record<string, unknown>;
        }
      } catch {
        payload = {};
      }
      return {
        id: row.id,
        pluginId: row.plugin_id,
        recordKey: row.record_key,
        title: row.title,
        payload,
        visibility:
          row.visibility === 'public' || row.visibility === 'private' ? row.visibility : 'team',
        ownerEmail: row.owner_email,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
      };
    });
  }

  return readJsonFallback()
    .records.filter((r) => r.pluginId === pluginId)
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
    .slice(0, 200);
}

export async function upsertLocalPluginRecord(input: {
  id: string;
  pluginId: string;
  recordKey: string;
  title: string;
  payload: Record<string, unknown>;
  visibility?: 'private' | 'team' | 'public';
  ownerEmail?: string;
}): Promise<StoredPluginRecord> {
  const id = input.id.trim();
  const pluginId = input.pluginId.trim();
  const recordKey = input.recordKey.trim();
  if (!VALID_ID_RE.test(id) || !VALID_ID_RE.test(pluginId) || !VALID_KEY_RE.test(recordKey)) {
    throw new Error('Invalid plugin record id, pluginId, or recordKey.');
  }
  const now = new Date().toISOString();
  const visibility =
    input.visibility === 'public' || input.visibility === 'private' ? input.visibility : 'team';
  const title = (input.title || recordKey).trim().slice(0, 200);
  const ownerEmail = (input.ownerEmail || 'local-pc').trim().slice(0, 200);
  const payload =
    input.payload && typeof input.payload === 'object' && !Array.isArray(input.payload)
      ? input.payload
      : {};

  const db = await getPluginSqliteDb();
  if (db) {
    const existing = db
      .prepare('SELECT created_at FROM plugin_records WHERE id = ?')
      .get(id) as { created_at: string } | undefined;
    const createdAt = existing?.created_at || now;
    db.prepare(
      `INSERT INTO plugin_records (id, plugin_id, record_key, title, payload_json, visibility, owner_email, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         record_key = excluded.record_key,
         title = excluded.title,
         payload_json = excluded.payload_json,
         visibility = excluded.visibility,
         owner_email = excluded.owner_email,
         updated_at = excluded.updated_at`,
    ).run(
      id,
      pluginId,
      recordKey,
      title,
      JSON.stringify(payload),
      visibility,
      ownerEmail,
      createdAt,
      now,
    );
    return {
      id,
      pluginId,
      recordKey,
      title,
      payload,
      visibility,
      ownerEmail,
      createdAt,
      updatedAt: now,
    };
  }

  const store = readJsonFallback();
  const idx = store.records.findIndex((r) => r.id === id);
  const record: StoredPluginRecord = {
    id,
    pluginId,
    recordKey,
    title,
    payload,
    visibility,
    ownerEmail,
    createdAt: idx >= 0 ? store.records[idx].createdAt : now,
    updatedAt: now,
  };
  if (idx >= 0) store.records[idx] = record;
  else store.records.unshift(record);
  writeJsonFallback(store);
  return record;
}

export async function deleteLocalPluginRecord(pluginId: string, recordId: string): Promise<boolean> {
  if (!VALID_ID_RE.test(pluginId) || !VALID_ID_RE.test(recordId)) {
    throw new Error('Invalid pluginId or recordId.');
  }
  const db = await getPluginSqliteDb();
  if (db) {
    const info = db
      .prepare('DELETE FROM plugin_records WHERE id = ? AND plugin_id = ?')
      .run(recordId, pluginId);
    return Number(info.changes) > 0;
  }

  const store = readJsonFallback();
  const next = store.records.filter((r) => !(r.id === recordId && r.pluginId === pluginId));
  const changed = next.length !== store.records.length;
  if (changed) writeJsonFallback({ ...store, records: next });
  return changed;
}
