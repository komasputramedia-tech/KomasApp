import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import {
  DEFAULT_CONFIG,
  DEFAULT_RACI,
  DEFAULT_RBAC,
  ROLE_LABELS,
} from '../services/rbacDefaults.ts';
import { DEFAULT_WORKSPACE_REMARKS } from '../services/remarksDefaults.ts';
import { buildCarryForwardVendingState } from '../services/stockCore.ts';
import type {
  AccentTheme,
  AppConfig,
  AuditCategory,
  AuditEntry,
  AuditStatus,
  BankStatementResult,
  CapexCategory,
  CatalogProduct,
  CatalogProductInput,
  PermissionId,
  ProductCategoryGroup,
  ProductSubCategory,
  RaciCode,
  RaciMatrix,
  RaciModuleId,
  RbacMatrix,
  ReceiptRecord,
  RemarkCategory,
  RemarkSeverity,
  RemarkStatus,
  ReportCapexItem,
  ReportMonthlyExpense,
  ReportVendingPrefs,
  RoleId,
  ThemeMode,
  UserAccount,
  VendingWorkspaceData,
  WorkspaceArchiveRecord,
  WorkspaceRemarkItem,
} from '../types/app.ts';

export interface LocalAuthUser {
  id: string;
  username: string;
  name: string;
  role: RoleId;
  active: boolean;
  lastLogin: string | null;
  createdAt: string;
}

export interface LocalPublicAppearance {
  appName: string;
  theme: ThemeMode;
  themeEnabled: boolean;
  accentTheme: AccentTheme;
  envLabel: string;
  logoSrc: string;
}

const SESSION_TTL_MS = 24 * 60 * 60 * 1000;

const VALID_ROLES = new Set<RoleId>([
  'superadmin',
  'admin',
  'manager',
  'staff',
  'viewer',
  'guest',
]);

const VALID_REPORT_GROUPS = new Set<ProductCategoryGroup>(['Drink', 'Food & Snacks', 'Other']);
const VALID_REPORT_SUBCATEGORIES = new Set<ProductSubCategory>([
  'Carbonated Soft Drinks',
  'Isotonic & Energy',
  'Dairy & Chocolate Milk',
  'Coffee & Tea',
  'Asian / Herbal & Soy',
  'Water & Juices',
  'Snacks & Chips (Jajan)',
  'Chocolate & Candy Bars',
  'Biscuits & Wafers',
  'Bakery & Bread',
  'Instant & Cup Meals',
  'Uncategorized',
]);

const DRINK_SUBCATEGORY_SET = new Set<ProductSubCategory>([
  'Carbonated Soft Drinks',
  'Isotonic & Energy',
  'Dairy & Chocolate Milk',
  'Coffee & Tea',
  'Asian / Herbal & Soy',
  'Water & Juices',
]);

const FOOD_SUBCATEGORY_SET = new Set<ProductSubCategory>([
  'Snacks & Chips (Jajan)',
  'Chocolate & Candy Bars',
  'Biscuits & Wafers',
  'Bakery & Bread',
  'Instant & Cup Meals',
]);

const VALID_REMARK_CATEGORIES = new Set<RemarkCategory>([
  'Data Safety',
  'Limits',
  'Security',
  'Testing',
  'Verification',
  'Documentation',
  'Operations',
]);
const VALID_REMARK_SEVERITIES = new Set<RemarkSeverity>(['High', 'Medium', 'Low', 'Note']);
const VALID_REMARK_STATUSES = new Set<RemarkStatus>([
  'Open',
  'In Progress',
  'Resolved',
  'Acknowledged',
]);

function groupForSubCategory(subCategory: ProductSubCategory): ProductCategoryGroup {
  if (DRINK_SUBCATEGORY_SET.has(subCategory)) return 'Drink';
  if (FOOD_SUBCATEGORY_SET.has(subCategory)) return 'Food & Snacks';
  return 'Other';
}

export function resolveLocalDbPath(): string {
  const baseDir = path.resolve(process.cwd(), 'data');
  const raw = (process.env.LOCAL_DB_PATH || '').trim();
  if (!raw) return path.join(baseDir, 'workspace.db');
  const resolved = path.resolve(process.cwd(), raw);
  if (
    resolved !== baseDir &&
    !resolved.startsWith(baseDir + path.sep) &&
    !resolved.startsWith(process.cwd() + path.sep)
  ) {
    return path.join(baseDir, 'workspace.db');
  }
  return resolved;
}

let dbInstance: DatabaseSync | null = null;

export function getLocalDb(): DatabaseSync {
  if (dbInstance) return dbInstance;
  const dbPath = resolveLocalDbPath();
  fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      username TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      role TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      password_salt TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      last_login TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token_hash TEXT PRIMARY KEY,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      created_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS settings (
      id TEXT PRIMARY KEY,
      data_json TEXT NOT NULL,
      updated_by TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS audit_logs (
      id TEXT PRIMARY KEY,
      user_uid TEXT NOT NULL,
      user_email TEXT NOT NULL,
      role TEXT NOT NULL,
      category TEXT NOT NULL,
      action TEXT NOT NULL,
      status TEXT NOT NULL,
      detail TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS receipts (
      id TEXT PRIMARY KEY,
      client_id INTEGER NOT NULL,
      sig TEXT NOT NULL,
      name TEXT NOT NULL,
      status TEXT NOT NULL,
      error TEXT NOT NULL,
      header_json TEXT NOT NULL,
      items_json TEXT NOT NULL,
      thumb TEXT NOT NULL,
      created_by_uid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS statements (
      id TEXT PRIMARY KEY,
      sig TEXT NOT NULL,
      bank TEXT NOT NULL,
      name TEXT NOT NULL,
      created_iso TEXT,
      created_source TEXT NOT NULL,
      meta_json TEXT NOT NULL,
      txns_json TEXT NOT NULL,
      validation_json TEXT NOT NULL,
      carry_json TEXT,
      created_by_uid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS vending_workspaces (
      id TEXT PRIMARY KEY,
      sales_json TEXT NOT NULL,
      file_purchases_json TEXT NOT NULL,
      mappings_json TEXT NOT NULL,
      stock_edits_json TEXT NOT NULL,
      updated_by_uid TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS products (
      id INTEGER PRIMARY KEY,
      name TEXT NOT NULL,
      size_label TEXT NOT NULL,
      brand TEXT NOT NULL,
      category_group TEXT NOT NULL,
      sub_category TEXT NOT NULL,
      default_pack INTEGER,
      barcode TEXT NOT NULL,
      supplier_aliases_json TEXT NOT NULL,
      vending_aliases_json TEXT NOT NULL,
      active INTEGER NOT NULL DEFAULT 1,
      notes TEXT NOT NULL,
      updated_by_uid TEXT NOT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS archives (
      id INTEGER PRIMARY KEY,
      label TEXT NOT NULL,
      period_start TEXT NOT NULL,
      period_end TEXT NOT NULL,
      receipts_count INTEGER NOT NULL,
      statements_count INTEGER NOT NULL,
      sales_count INTEGER NOT NULL,
      receipts_json TEXT NOT NULL,
      statements_json TEXT NOT NULL,
      vending_json TEXT NOT NULL,
      archived_by_uid TEXT NOT NULL,
      archived_by_email TEXT NOT NULL,
      archived_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS counters (
      name TEXT PRIMARY KEY,
      val INTEGER NOT NULL
    );
  `);
  dbInstance = db;
  return db;
}

function hashPasswordScrypt(password: string, salt: string): string {
  return crypto.scryptSync(password, salt, 64).toString('hex');
}

function verifyPasswordScrypt(password: string, salt: string, storedHash: string): boolean {
  try {
    const computed = crypto.scryptSync(password, salt, 64);
    const expected = Buffer.from(storedHash, 'hex');
    if (computed.length !== expected.length) return false;
    return crypto.timingSafeEqual(computed, expected);
  } catch {
    return false;
  }
}

function hashSessionToken(token: string): string {
  return crypto.createHash('sha256').update(token).digest('hex');
}

function normalizeUsername(raw: unknown): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .slice(0, 120);
}

function validateUsername(username: string): string | null {
  if (!username || username.length < 2 || username.length > 120) {
    return 'Username must be between 2 and 120 characters.';
  }
  if (!/^[a-z0-9._@-]+$/.test(username)) {
    return 'Username may only contain letters, numbers, dots, underscores, hyphens, and @.';
  }
  return null;
}

function validatePassword(password: string, minLen = 6): string | null {
  if (!password || password.length < minLen || password.length > 200) {
    return `Password must be between ${minLen} and 200 characters.`;
  }
  return null;
}

function rowToLocalUser(row: Record<string, unknown>): LocalAuthUser {
  const roleRaw = String(row.role || 'guest') as RoleId;
  return {
    id: String(row.id || ''),
    username: String(row.username || ''),
    name: String(row.name || ''),
    role: VALID_ROLES.has(roleRaw) ? roleRaw : 'guest',
    active: Number(row.active) === 1,
    lastLogin: row.last_login ? String(row.last_login) : null,
    createdAt: String(row.created_at || new Date().toISOString()),
  };
}

export function isLocalInitialized(): boolean {
  const db = getLocalDb();
  const row = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
  return Number(row?.cnt || 0) > 0;
}

function issueSessionForUser(userId: string): string {
  const db = getLocalDb();
  const now = Date.now();
  db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  const rawToken = crypto.randomBytes(32).toString('hex');
  const tokenHash = hashSessionToken(rawToken);
  db.prepare(
    'INSERT INTO sessions (token_hash, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
  ).run(tokenHash, userId, now, now + SESSION_TTL_MS);
  return rawToken;
}

export function getLocalUserByToken(token: string): LocalAuthUser | null {
  if (!token || token.length < 16 || token.length > 256) return null;
  const db = getLocalDb();
  const tokenHash = hashSessionToken(token);
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT u.id, u.username, u.name, u.role, u.active, u.last_login, u.created_at, s.expires_at
       FROM sessions s
       JOIN users u ON u.id = s.user_id
       WHERE s.token_hash = ?`,
    )
    .get(tokenHash) as (Record<string, unknown> & { expires_at?: number }) | undefined;
  if (!row) return null;
  if (Number(row.expires_at || 0) < now) {
    db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(tokenHash);
    return null;
  }
  const user = rowToLocalUser(row);
  if (!user.active) return null;
  return user;
}

export function revokeLocalSession(token: string): void {
  if (!token) return;
  const db = getLocalDb();
  db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hashSessionToken(token));
}

export function setupFirstLocalAdmin(input: {
  username: string;
  name: string;
  password: string;
}): { token: string; user: LocalAuthUser } {
  const db = getLocalDb();
  const username = normalizeUsername(input.username);
  const uErr = validateUsername(username);
  if (uErr) throw new Error(uErr);
  const pErr = validatePassword(String(input.password || ''), 6);
  if (pErr) throw new Error(pErr);
  const cleanName = String(input.name || username).trim().slice(0, 160) || username;

  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordScrypt(String(input.password), salt);
  const nowIso = new Date().toISOString();
  const id = `loc_${crypto.randomUUID().replace(/-/g, '')}`;

  db.exec('BEGIN IMMEDIATE');
  try {
    const cntRow = db.prepare('SELECT COUNT(*) AS cnt FROM users').get() as { cnt: number };
    if (Number(cntRow?.cnt || 0) > 0) {
      throw new Error('Local workspace already has an administrator account. Sign in instead.');
    }
    db.prepare(
      `INSERT INTO users (id, username, name, role, active, password_salt, password_hash, last_login, created_at)
       VALUES (?, ?, ?, 'superadmin', 1, ?, ?, ?, ?)`,
    ).run(id, username, cleanName, salt, hash, nowIso, nowIso);
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore rollback errors
    }
    throw err;
  }

  const token = issueSessionForUser(id);
  const user: LocalAuthUser = {
    id,
    username,
    name: cleanName,
    role: 'superadmin',
    active: true,
    lastLogin: nowIso,
    createdAt: nowIso,
  };
  recordLocalAudit(
    user,
    'AUTH',
    'Local Super Admin initialized',
    `Created initial local Super Admin "${username}"`,
    'SUCCESS',
  );
  return { token, user };
}

export function loginLocalUser(input: {
  username: string;
  password: string;
}): { token: string; user: LocalAuthUser } {
  const db = getLocalDb();
  const username = normalizeUsername(input.username);
  const password = String(input.password || '');
  if (!username || !password) {
    throw new Error('Enter both username and password.');
  }
  const row = db
    .prepare(
      'SELECT id, username, name, role, active, password_salt, password_hash, last_login, created_at FROM users WHERE username = ?',
    )
    .get(username) as Record<string, unknown> | undefined;

  if (
    !row ||
    !verifyPasswordScrypt(
      password,
      String(row.password_salt || ''),
      String(row.password_hash || ''),
    )
  ) {
    throw new Error('Invalid username or password.');
  }
  const user = rowToLocalUser(row);
  if (!user.active) {
    throw new Error('This account has been disabled by an administrator.');
  }

  const nowIso = new Date().toISOString();
  db.prepare('UPDATE users SET last_login = ? WHERE id = ?').run(nowIso, user.id);
  user.lastLogin = nowIso;

  const token = issueSessionForUser(user.id);
  recordLocalAudit(
    user,
    'AUTH',
    user.role === 'guest' ? 'Guest signed in (pending approval)' : 'User signed in (local)',
    `Signed in as ${user.username} (${ROLE_LABELS[user.role] || user.role})`,
    'SUCCESS',
  );
  return { token, user };
}

export function registerLocalUser(input: {
  username: string;
  name: string;
  password: string;
}): { token: string; user: LocalAuthUser } {
  const db = getLocalDb();
  if (!isLocalInitialized()) {
    throw new Error('Create the initial Super Admin account first.');
  }
  const username = normalizeUsername(input.username);
  const uErr = validateUsername(username);
  if (uErr) throw new Error(uErr);
  const cfg = getLocalConfig();
  const pErr = validatePassword(String(input.password || ''), Math.max(6, cfg.minPwLen || 6));
  if (pErr) throw new Error(pErr);

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    throw new Error('That username is already taken.');
  }

  const cleanName = String(input.name || username).trim().slice(0, 160) || username;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordScrypt(String(input.password), salt);
  const nowIso = new Date().toISOString();
  const id = `loc_${crypto.randomUUID().replace(/-/g, '')}`;

  db.prepare(
    `INSERT INTO users (id, username, name, role, active, password_salt, password_hash, last_login, created_at)
     VALUES (?, ?, ?, 'guest', 1, ?, ?, ?, ?)`,
  ).run(id, username, cleanName, salt, hash, nowIso, nowIso);

  const token = issueSessionForUser(id);
  const user: LocalAuthUser = {
    id,
    username,
    name: cleanName,
    role: 'guest',
    active: true,
    lastLogin: nowIso,
    createdAt: nowIso,
  };
  recordLocalAudit(
    user,
    'AUTH',
    'New local user registered (pending approval)',
    `Registered as ${username} (Guest view-only)`,
    'SUCCESS',
  );
  return { token, user };
}

export function createLocalUserByAdmin(
  actor: LocalAuthUser,
  input: { username: string; name: string; role: RoleId; password: string },
): { user: UserAccount; auditEntry: AuditEntry } {
  const db = getLocalDb();
  const username = normalizeUsername(input.username);
  const uErr = validateUsername(username);
  if (uErr) throw new Error(uErr);
  const cfg = getLocalConfig();
  const pErr = validatePassword(String(input.password || ''), Math.max(6, cfg.minPwLen || 6));
  if (pErr) throw new Error(pErr);

  const role: RoleId = VALID_ROLES.has(input.role) ? input.role : 'staff';
  if (role === 'superadmin' && actor.role !== 'superadmin') {
    throw new Error('Only Super Admin can create another Super Admin.');
  }

  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(username);
  if (existing) {
    throw new Error(`User "${username}" already exists.`);
  }

  const cleanName = String(input.name || username).trim().slice(0, 160) || username;
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordScrypt(String(input.password), salt);
  const nowIso = new Date().toISOString();
  const id = `loc_${crypto.randomUUID().replace(/-/g, '')}`;

  db.prepare(
    `INSERT INTO users (id, username, name, role, active, password_salt, password_hash, last_login, created_at)
     VALUES (?, ?, ?, ?, 1, ?, ?, NULL, ?)`,
  ).run(id, username, cleanName, role, salt, hash, nowIso);

  const user: UserAccount = {
    id,
    username,
    name: cleanName,
    role,
    active: true,
    lastLogin: null,
    createdAt: nowIso,
  };
  const auditEntry = recordLocalAudit(
    actor,
    'SECURITY',
    'Local user created',
    `Created ${username} (${ROLE_LABELS[role] || role})`,
    'SUCCESS',
  );
  return { user, auditEntry };
}

export function updateLocalUserByAdmin(
  actor: LocalAuthUser,
  targetId: string,
  patch: {
    role?: RoleId;
    active?: boolean;
    password?: string;
    name?: string;
    action?: string;
    detail?: string;
    status?: AuditStatus;
  },
): { user: UserAccount; auditEntry: AuditEntry } {
  const db = getLocalDb();
  const row = db
    .prepare('SELECT id, username, name, role, active, last_login, created_at FROM users WHERE id = ?')
    .get(targetId) as Record<string, unknown> | undefined;
  if (!row) throw new Error('User not found.');
  const existing = rowToLocalUser(row);

  const isSelf = targetId === actor.id;
  if (isSelf && (patch.role !== undefined || patch.active !== undefined)) {
    throw new Error('You cannot modify your own role or active state.');
  }
  if (existing.role === 'superadmin' && actor.role !== 'superadmin') {
    throw new Error('Only Super Admin can modify a Super Admin account.');
  }

  let nextRole = existing.role;
  if (patch.role !== undefined) {
    if (!VALID_ROLES.has(patch.role)) throw new Error('Invalid role.');
    if (patch.role === 'superadmin' && actor.role !== 'superadmin') {
      throw new Error('Only Super Admin can assign the Super Admin role.');
    }
    nextRole = patch.role;
  }

  const nextActive = typeof patch.active === 'boolean' ? patch.active : existing.active;
  const nextName =
    typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 160)
      : existing.name;

  if (patch.password !== undefined && patch.password !== '') {
    const cfg = getLocalConfig();
    const pErr = validatePassword(String(patch.password), Math.max(6, cfg.minPwLen || 6));
    if (pErr) throw new Error(pErr);
    const salt = crypto.randomBytes(16).toString('hex');
    const hash = hashPasswordScrypt(String(patch.password), salt);
    db.prepare(
      'UPDATE users SET role = ?, active = ?, name = ?, password_salt = ?, password_hash = ? WHERE id = ?',
    ).run(nextRole, nextActive ? 1 : 0, nextName, salt, hash, targetId);
  } else {
    db.prepare('UPDATE users SET role = ?, active = ?, name = ? WHERE id = ?').run(
      nextRole,
      nextActive ? 1 : 0,
      nextName,
      targetId,
    );
  }

  if (!nextActive) {
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
  }

  const updated: UserAccount = {
    id: existing.id,
    username: existing.username,
    name: nextName,
    role: nextRole,
    active: nextActive,
    lastLogin: existing.lastLogin,
    createdAt: existing.createdAt,
  };

  const auditEntry = recordLocalAudit(
    actor,
    'SECURITY',
    patch.action || 'User updated',
    patch.detail || `${updated.username} updated`,
    patch.status || 'SUCCESS',
  );
  return { user: updated, auditEntry };
}

export function changeOwnLocalPassword(
  actor: LocalAuthUser,
  currentPassword: string,
  newPassword: string,
): { auditEntry: AuditEntry } {
  const db = getLocalDb();
  const row = db
    .prepare('SELECT password_salt, password_hash FROM users WHERE id = ?')
    .get(actor.id) as { password_salt?: string; password_hash?: string } | undefined;
  if (!row || !verifyPasswordScrypt(currentPassword, String(row.password_salt || ''), String(row.password_hash || ''))) {
    throw new Error('Current password is incorrect.');
  }
  const cfg = getLocalConfig();
  const pErr = validatePassword(newPassword, Math.max(6, cfg.minPwLen || 6));
  if (pErr) throw new Error(pErr);
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = hashPasswordScrypt(newPassword, salt);
  db.prepare('UPDATE users SET password_salt = ?, password_hash = ? WHERE id = ?').run(
    salt,
    hash,
    actor.id,
  );
  const auditEntry = recordLocalAudit(
    actor,
    'SECURITY',
    'Password changed',
    `${actor.username} updated their local password`,
    'SUCCESS',
  );
  return { auditEntry };
}

export function deleteLocalUserByAdmin(
  actor: LocalAuthUser,
  targetId: string,
): { ok: boolean; auditEntry: AuditEntry } {
  const db = getLocalDb();
  if (targetId === actor.id) {
    throw new Error('You cannot delete your own account.');
  }
  const row = db
    .prepare('SELECT id, username, role FROM users WHERE id = ?')
    .get(targetId) as { id?: string; username?: string; role?: string } | undefined;
  if (!row) throw new Error('User not found.');
  if (row.role === 'superadmin' && actor.role !== 'superadmin') {
    throw new Error('Only Super Admin can delete a Super Admin account.');
  }
  db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
  const auditEntry = recordLocalAudit(
    actor,
    'SECURITY',
    'User deleted',
    `Removed user ${String(row.username || targetId)}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

// ===== Settings & Sanitization =====

function readSettingJson<T>(id: string): T | null {
  const db = getLocalDb();
  const row = db
    .prepare('SELECT data_json FROM settings WHERE id = ?')
    .get(id) as { data_json?: string } | undefined;
  if (!row?.data_json) return null;
  try {
    return JSON.parse(row.data_json) as T;
  } catch {
    return null;
  }
}

function writeSettingJson(id: string, data: unknown, updatedBy: string): void {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  db.prepare(
    `INSERT INTO settings (id, data_json, updated_by, updated_at)
     VALUES (?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
  ).run(id, JSON.stringify(data), updatedBy.slice(0, 200), nowIso);
}

export function sanitizeConfig(rawConfig: Partial<AppConfig> | undefined): AppConfig {
  const merged = { ...DEFAULT_CONFIG, ...(rawConfig || {}) };
  return {
    appName:
      typeof merged.appName === 'string' && merged.appName.trim()
        ? merged.appName.trim().slice(0, 80)
        : DEFAULT_CONFIG.appName,
    theme: (['light', 'dark', 'system'].includes(merged.theme)
      ? merged.theme
      : DEFAULT_CONFIG.theme) as ThemeMode,
    themeEnabled: merged.themeEnabled !== false,
    accentTheme: (['teal', 'komas', 'blue', 'indigo', 'amber', 'slate'].includes(merged.accentTheme)
      ? merged.accentTheme
      : DEFAULT_CONFIG.accentTheme) as AccentTheme,
    defaultTab: String(merged.defaultTab || DEFAULT_CONFIG.defaultTab).slice(0, 32) as AppConfig['defaultTab'],
    envLabel: String(merged.envLabel || '').slice(0, 80),
    currency: String(merged.currency || '').trim().slice(0, 12) || 'RM',
    timeoutMins: Math.max(0, Math.min(480, Math.trunc(Number(merged.timeoutMins) || 0))),
    maxFail: Math.trunc(Number(merged.maxFail) || DEFAULT_CONFIG.maxFail),
    lockMins: Math.trunc(Number(merged.lockMins) || DEFAULT_CONFIG.lockMins),
    minPwLen: Math.max(6, Math.min(64, Math.trunc(Number(merged.minPwLen) || DEFAULT_CONFIG.minPwLen))),
    auditCap: Math.max(100, Math.min(5000, Math.trunc(Number(merged.auditCap) || DEFAULT_CONFIG.auditCap))),
    logExports: merged.logExports !== false,
    logDenied: merged.logDenied !== false,
  };
}

export function getLocalConfig(): AppConfig {
  const stored = readSettingJson<Partial<AppConfig>>('config');
  return sanitizeConfig(stored || undefined);
}

export function getLocalRbac(): RbacMatrix {
  const doc = readSettingJson<{ matrix?: Partial<RbacMatrix> }>('rbac');
  const stored = doc?.matrix || {};
  const rbac: RbacMatrix = structuredClone(DEFAULT_RBAC);
  (Object.keys(DEFAULT_RBAC) as RoleId[]).forEach((role) => {
    if (stored[role]) {
      rbac[role] = { ...DEFAULT_RBAC[role], ...stored[role] };
    }
  });
  (Object.keys(DEFAULT_RBAC.superadmin) as PermissionId[]).forEach((p) => {
    rbac.superadmin[p] = true;
  });
  return rbac;
}

export function getLocalRaci(): RaciMatrix {
  const doc = readSettingJson<{ matrix?: Partial<RaciMatrix> }>('raci');
  const stored = doc?.matrix || {};
  const raci: RaciMatrix = structuredClone(DEFAULT_RACI);
  const valid = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
  (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
    const row = stored[modId];
    if (row && typeof row === 'object') {
      (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
        const val = row[role];
        if (val && valid.has(val)) raci[modId][role] = val;
      });
    }
    raci[modId].superadmin = 'A';
  });
  return raci;
}

export function hasLocalPerm(user: LocalAuthUser, perm: PermissionId): boolean {
  if (!user.active) return false;
  if (user.role === 'superadmin') return true;
  const rbac = getLocalRbac();
  return Boolean(rbac[user.role]?.[perm]);
}

export function hasAnyLocalPerm(user: LocalAuthUser, perms: PermissionId[]): boolean {
  return perms.some((p) => hasLocalPerm(user, p));
}

export function getLocalPublicAppearance(): LocalPublicAppearance {
  const cfg = getLocalConfig();
  const pub = readSettingJson<{ logoSrc?: string }>('public');
  return {
    appName: cfg.appName,
    theme: cfg.theme,
    themeEnabled: cfg.themeEnabled,
    accentTheme: cfg.accentTheme,
    envLabel: cfg.envLabel,
    logoSrc: typeof pub?.logoSrc === 'string' ? pub.logoSrc : '',
  };
}

function sanitizeNonNegMoney(val: unknown): number {
  const n = typeof val === 'number' ? val : Number(val);
  if (!Number.isFinite(n) || n < 0) return 0;
  return Math.round(n * 100) / 100;
}

function sanitizeReportPrefs(raw: unknown): ReportVendingPrefs {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Partial<ReportVendingPrefs>;
  const productOverrides: ReportVendingPrefs['productOverrides'] = {};
  if (src.productOverrides && typeof src.productOverrides === 'object' && !Array.isArray(src.productOverrides)) {
    for (const [key, val] of Object.entries(src.productOverrides).slice(0, 2000)) {
      const k = String(key || '').trim().slice(0, 160);
      if (!k || !val || typeof val !== 'object') continue;
      const g = (val as { group?: string }).group as ProductCategoryGroup;
      const sc = (val as { subCategory?: string }).subCategory as ProductSubCategory;
      if (VALID_REPORT_GROUPS.has(g) && VALID_REPORT_SUBCATEGORIES.has(sc)) {
        productOverrides[k] = { group: g, subCategory: sc };
      }
    }
  }
  const keywordRules: ReportVendingPrefs['keywordRules'] = [];
  if (Array.isArray(src.keywordRules)) {
    for (const item of src.keywordRules.slice(0, 500)) {
      if (!item || typeof item !== 'object') continue;
      const id = String((item as { id?: string }).id || '').trim().slice(0, 80) || `rule_${keywordRules.length + 1}`;
      const keyword = String((item as { keyword?: string }).keyword || '').trim().slice(0, 80);
      const g = (item as { group?: string }).group as ProductCategoryGroup;
      const sc = (item as { subCategory?: string }).subCategory as ProductSubCategory;
      if (!keyword || !VALID_REPORT_GROUPS.has(g) || !VALID_REPORT_SUBCATEGORIES.has(sc)) continue;
      keywordRules.push({ id, keyword, group: g, subCategory: sc });
    }
  }
  const monthlyExpenses: ReportVendingPrefs['monthlyExpenses'] = {};
  if (src.monthlyExpenses && typeof src.monthlyExpenses === 'object' && !Array.isArray(src.monthlyExpenses)) {
    for (const [mKey, val] of Object.entries(src.monthlyExpenses).slice(0, 120)) {
      const month = String(mKey || '').trim();
      if (!/^\d{4}-\d{2}$/.test(month) || !val || typeof val !== 'object') continue;
      const v = val as Partial<Record<keyof ReportMonthlyExpense, unknown>>;
      monthlyExpenses[month] = {
        rent: sanitizeNonNegMoney(v.rent),
        electricity: sanitizeNonNegMoney(v.electricity),
        telemetry: sanitizeNonNegMoney(v.telemetry),
        restockTransport: sanitizeNonNegMoney(v.restockTransport),
        other: sanitizeNonNegMoney(v.other),
        note: typeof v.note === 'string' ? v.note.trim().slice(0, 240) : '',
      };
    }
  }
  const VALID_CAPEX_CATS = new Set<CapexCategory>([
    'Machine Purchase',
    'Delivery & Installation',
    'Cashless / Telemetry Hardware',
    'Site Deposit & Setup',
    'Other CAPEX',
  ]);
  const capexItems: ReportCapexItem[] = [];
  if (Array.isArray(src.capexItems)) {
    const seenCapex = new Set<string>();
    for (const rawItem of src.capexItems.slice(0, 500)) {
      if (!rawItem || typeof rawItem !== 'object') continue;
      const obj = rawItem as Partial<ReportCapexItem>;
      const month = String(obj.month || '').trim();
      const amount = sanitizeNonNegMoney(obj.amount);
      const description = String(obj.description || '').trim().slice(0, 140);
      if (!/^\d{4}-\d{2}$/.test(month) || (!description && amount <= 0)) continue;
      const id =
        String(obj.id || '').trim().slice(0, 80) ||
        `capex_${capexItems.length + 1}`;
      if (seenCapex.has(id)) continue;
      seenCapex.add(id);
      const category: CapexCategory = VALID_CAPEX_CATS.has(obj.category as CapexCategory)
        ? (obj.category as CapexCategory)
        : 'Machine Purchase';
      capexItems.push({
        id,
        month,
        machine: String(obj.machine || 'All / Shared').trim().slice(0, 60) || 'All / Shared',
        category,
        description: description || category,
        amount,
        note: typeof obj.note === 'string' ? obj.note.trim().slice(0, 240) : '',
      });
    }
  }
  return { productOverrides, keywordRules, monthlyExpenses, capexItems };
}

function sanitizeRemarksList(raw: unknown): WorkspaceRemarkItem[] {
  if (!Array.isArray(raw)) return [];
  const out: WorkspaceRemarkItem[] = [];
  const seen = new Set<string>();
  for (const item of raw.slice(0, 500)) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Partial<WorkspaceRemarkItem>;
    const id = String(obj.id || '').trim().slice(0, 80);
    const title = String(obj.title || '').trim().slice(0, 180);
    if (!id || !title || seen.has(id)) continue;
    seen.add(id);
    const category = VALID_REMARK_CATEGORIES.has(obj.category as RemarkCategory)
      ? (obj.category as RemarkCategory)
      : 'Operations';
    const severity = VALID_REMARK_SEVERITIES.has(obj.severity as RemarkSeverity)
      ? (obj.severity as RemarkSeverity)
      : 'Note';
    const status = VALID_REMARK_STATUSES.has(obj.status as RemarkStatus)
      ? (obj.status as RemarkStatus)
      : 'Open';
    out.push({
      id,
      title,
      category,
      severity,
      status,
      detail: String(obj.detail || '').trim().slice(0, 1200),
      note: String(obj.note || '').trim().slice(0, 600),
      source: obj.source === 'assessment' ? 'assessment' : 'custom',
      authorEmail: String(obj.authorEmail || '').trim().slice(0, 200),
      updatedAt:
        typeof obj.updatedAt === 'string' && obj.updatedAt.trim()
          ? obj.updatedAt.trim().slice(0, 64)
          : new Date().toISOString(),
    });
  }
  return out;
}

function sanitizeAliasArray(raw: unknown): string[] {
  if (!Array.isArray(raw)) return [];
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of raw.slice(0, 100)) {
    const s = String(item || '').trim().slice(0, 160);
    const k = s.toUpperCase();
    if (s && !seen.has(k)) {
      seen.add(k);
      out.push(s);
    }
  }
  return out;
}

function sanitizeProductInput(raw: CatalogProductInput): Required<CatalogProductInput> {
  const subRaw = String(raw.subCategory || 'Uncategorized') as ProductSubCategory;
  const subCategory: ProductSubCategory = VALID_REPORT_SUBCATEGORIES.has(subRaw)
    ? subRaw
    : 'Uncategorized';
  const groupRaw = String(raw.categoryGroup || 'Other') as ProductCategoryGroup;
  const categoryGroup: ProductCategoryGroup =
    subCategory !== 'Uncategorized'
      ? groupForSubCategory(subCategory)
      : VALID_REPORT_GROUPS.has(groupRaw)
        ? groupRaw
        : 'Other';

  let defaultPack: number | null = null;
  if (raw.defaultPack !== undefined && raw.defaultPack !== null && raw.defaultPack !== ('' as unknown)) {
    const p = Math.round(Number(raw.defaultPack));
    if (Number.isFinite(p) && p >= 1 && p <= 1000) {
      defaultPack = p;
    }
  }

  return {
    name: String(raw.name || '').trim().slice(0, 160),
    sizeLabel: (String(raw.sizeLabel || '').trim() || 'Standard').slice(0, 60),
    brand: String(raw.brand || '').trim().slice(0, 80),
    categoryGroup,
    subCategory,
    defaultPack,
    barcode: String(raw.barcode || '').trim().slice(0, 80),
    supplierAliases: sanitizeAliasArray(raw.supplierAliases),
    vendingAliases: sanitizeAliasArray(raw.vendingAliases),
    active: raw.active !== false,
    notes: String(raw.notes || '').trim().slice(0, 400),
  };
}

function normProdKey(s: string): string {
  return String(s || '')
    .toUpperCase()
    .replace(/\s*&\s*/g, '&')
    .replace(/['’`]/g, '')
    .replace(/[^A-Z0-9&]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function mergeAliasLists(a: string[], b: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const s of [...a, ...b]) {
    const clean = String(s || '').trim();
    const k = normProdKey(clean);
    if (clean && k && !seen.has(k)) {
      seen.add(k);
      out.push(clean);
    }
  }
  return out;
}

export function recordLocalAudit(
  actor: LocalAuthUser,
  category: AuditCategory,
  action: string,
  detail: string,
  status: AuditStatus = 'SUCCESS',
): AuditEntry {
  const db = getLocalDb();
  const id = `aud_${crypto.randomUUID().replace(/-/g, '')}`;
  const ts = new Date().toISOString();
  const roleLabel = String(ROLE_LABELS[actor.role] || actor.role).slice(0, 60);
  const cleanAction = String(action || '').trim().slice(0, 160) || 'Event';
  const cleanDetail = String(detail || '').trim().slice(0, 500);
  db.prepare(
    `INSERT INTO audit_logs (id, user_uid, user_email, role, category, action, status, detail, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(id, actor.id, actor.username, roleLabel, category, cleanAction, status, cleanDetail, ts);
  return {
    id,
    ts,
    user: actor.username,
    role: roleLabel,
    category,
    action: cleanAction,
    status,
    detail: cleanDetail,
  };
}

export function clearLocalAudit(actor: LocalAuthUser): AuditEntry {
  const db = getLocalDb();
  db.prepare('DELETE FROM audit_logs').run();
  return recordLocalAudit(
    actor,
    'SECURITY',
    'Audit log cleared',
    `Cleared by ${actor.username}`,
    'WARNING',
  );
}

export function saveLocalConfig(
  actor: LocalAuthUser,
  config: AppConfig,
  detail: string,
): { config: AppConfig; auditEntry: AuditEntry } {
  const nextConfig = sanitizeConfig(config);
  const pubExisting = readSettingJson<{ logoSrc?: string }>('public');
  const logoSrc = typeof pubExisting?.logoSrc === 'string' ? pubExisting.logoSrc : '';
  writeSettingJson('config', nextConfig, actor.username);
  writeSettingJson(
    'public',
    {
      appName: nextConfig.appName,
      theme: nextConfig.theme,
      themeEnabled: nextConfig.themeEnabled,
      accentTheme: nextConfig.accentTheme,
      envLabel: nextConfig.envLabel,
      logoSrc,
    },
    actor.username,
  );
  const auditEntry = recordLocalAudit(
    actor,
    'CONFIG',
    'Configuration updated',
    detail || 'Configuration updated',
    'SUCCESS',
  );
  return { config: nextConfig, auditEntry };
}

export function saveLocalLogo(
  actor: LocalAuthUser,
  dataUrl: string,
): { logoSrc: string; auditEntry: AuditEntry } {
  const cleanUrl = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (cleanUrl && (!cleanUrl.startsWith('data:image/') || cleanUrl.length > 240_000)) {
    throw new Error('Invalid or oversized logo image data URL.');
  }
  const cfg = getLocalConfig();
  writeSettingJson(
    'public',
    {
      appName: cfg.appName,
      theme: cfg.theme,
      themeEnabled: cfg.themeEnabled,
      accentTheme: cfg.accentTheme,
      envLabel: cfg.envLabel,
      logoSrc: cleanUrl,
    },
    actor.username,
  );
  const auditEntry = recordLocalAudit(
    actor,
    'CONFIG',
    cleanUrl ? 'Workspace logo updated' : 'Workspace logo removed',
    cleanUrl ? 'Logo updated in Admin & Settings' : 'Logo cleared in Admin & Settings',
    'SUCCESS',
  );
  return { logoSrc: cleanUrl, auditEntry };
}

export function saveLocalRbac(
  actor: LocalAuthUser,
  rbac: RbacMatrix,
  detail: string,
): { rbac: RbacMatrix; auditEntry: AuditEntry } {
  const nextRbac = structuredClone(rbac);
  nextRbac.superadmin = { ...DEFAULT_RBAC.superadmin };
  writeSettingJson('rbac', { matrix: nextRbac }, actor.username);
  const auditEntry = recordLocalAudit(
    actor,
    'RBAC',
    'Role permission changed',
    detail || 'Role permission changed',
    'SUCCESS',
  );
  return { rbac: nextRbac, auditEntry };
}

export function saveLocalRaci(
  actor: LocalAuthUser,
  raci: RaciMatrix,
  rbac?: RbacMatrix,
  detail?: string,
): { raci: RaciMatrix; rbac?: RbacMatrix; auditEntry: AuditEntry } {
  const cleanRaci: RaciMatrix = structuredClone(DEFAULT_RACI);
  const validCodes = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
  (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
    const srcRow = raci[modId];
    if (srcRow && typeof srcRow === 'object') {
      (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
        const v = srcRow[role];
        if (v && validCodes.has(v)) cleanRaci[modId][role] = v;
      });
    }
    cleanRaci[modId].superadmin = 'A';
  });
  writeSettingJson('raci', { matrix: cleanRaci }, actor.username);

  let savedRbac: RbacMatrix | undefined;
  if (rbac && typeof rbac === 'object') {
    const nextRbac = structuredClone(rbac);
    nextRbac.superadmin = { ...DEFAULT_RBAC.superadmin };
    writeSettingJson('rbac', { matrix: nextRbac }, actor.username);
    savedRbac = nextRbac;
  }
  const auditEntry = recordLocalAudit(
    actor,
    'RBAC',
    savedRbac ? 'RACI synced to menu & permissions' : 'RACI matrix updated',
    detail || 'RACI responsibility matrix updated',
    'SUCCESS',
  );
  return { raci: cleanRaci, rbac: savedRbac, auditEntry };
}

export function saveLocalReportPrefs(
  actor: LocalAuthUser,
  reportPrefs: ReportVendingPrefs,
  detail: string,
): { reportPrefs: ReportVendingPrefs; auditEntry: AuditEntry } {
  const sanitized = sanitizeReportPrefs(reportPrefs);
  writeSettingJson('report_prefs', sanitized, actor.username);
  const auditEntry = recordLocalAudit(
    actor,
    'CONFIG',
    'Report preferences updated',
    detail || 'Updated report product category rules or monthly operating expenses',
    'SUCCESS',
  );
  return { reportPrefs: sanitized, auditEntry };
}

export function saveLocalRemarks(
  actor: LocalAuthUser,
  items: WorkspaceRemarkItem[],
  detail: string,
): { remarks: WorkspaceRemarkItem[]; auditEntry: AuditEntry } {
  const sanitized = sanitizeRemarksList(items);
  writeSettingJson('remarks', { items: sanitized }, actor.username);
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Workspace remarks updated',
    detail || `Saved ${sanitized.length} workspace remark(s)`,
    'SUCCESS',
  );
  return { remarks: sanitized, auditEntry };
}

export function saveLocalDismissedLegacyKeys(
  actor: LocalAuthUser,
  keys: string[],
  detail?: string,
): { dismissedLegacyKeys: string[]; auditEntry: AuditEntry } {
  const seen = new Set<string>();
  const sanitizedKeys: string[] = [];
  for (const raw of keys) {
    const k = String(raw || '').trim().toUpperCase().slice(0, 200);
    if (k && !seen.has(k)) {
      seen.add(k);
      sanitizedKeys.push(k);
      if (sanitizedKeys.length >= 2000) break;
    }
  }
  writeSettingJson('legacy_dismissed', { keys: sanitizedKeys }, actor.username);
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Updated dismissed legacy import items',
    detail || `Updated dismissed legacy import items (${sanitizedKeys.length} total)`,
    'SUCCESS',
  );
  return { dismissedLegacyKeys: sanitizedKeys, auditEntry };
}

function receiptDocId(id: number): string {
  const n = Math.trunc(Number(id));
  if (Number.isFinite(n) && n >= 0) return `rc_${n}`;
  return `rc_${Math.abs(n || Date.now())}`;
}

function statementDocId(sig: string): string {
  const s = String(sig || 'statement');
  let h = 2166136261;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  const hex = (h >>> 0).toString(16).padStart(8, '0');
  const slug = s.replace(/[^a-zA-Z0-9_-]/g, '_').replace(/_+/g, '_').slice(0, 64);
  return `st_${hex}_${slug || 'item'}`.slice(0, 120);
}

export function listLocalReceipts(): Array<Omit<ReceiptRecord, 'blobs' | 'full'>> {
  const db = getLocalDb();
  const rows = db
    .prepare('SELECT client_id, sig, name, status, error, header_json, items_json, thumb FROM receipts ORDER BY client_id ASC LIMIT 1000')
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => ({
    id: Number(r.client_id),
    name: String(r.name || ''),
    sig: String(r.sig || ''),
    status: (r.status || 'done') as ReceiptRecord['status'],
    error: String(r.error || ''),
    thumb: String(r.thumb || ''),
    d: JSON.parse(String(r.header_json || '{}')) as ReceiptRecord['d'],
    items: JSON.parse(String(r.items_json || '[]')) as ReceiptRecord['items'],
  }));
}

export function syncLocalReceipts(
  actor: LocalAuthUser,
  receipts: ReceiptRecord[],
): { ok: boolean; count: number } {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const existingRows = db.prepare('SELECT id, created_by_uid, created_at FROM receipts').all() as Array<{
    id: string;
    created_by_uid: string;
    created_at: string;
  }>;
  const existingMap = new Map(existingRows.map((r) => [r.id, r]));
  const desiredIds = new Set<string>();

  db.exec('BEGIN IMMEDIATE');
  try {
    const upsertStmt = db.prepare(
      `INSERT INTO receipts (id, client_id, sig, name, status, error, header_json, items_json, thumb, created_by_uid, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         client_id = excluded.client_id,
         sig = excluded.sig,
         name = excluded.name,
         status = excluded.status,
         error = excluded.error,
         header_json = excluded.header_json,
         items_json = excluded.items_json,
         thumb = excluded.thumb,
         updated_at = excluded.updated_at`,
    );

    for (const r of receipts) {
      const id = receiptDocId(r.id);
      desiredIds.add(id);
      const prev = existingMap.get(id);
      const thumb = typeof r.thumb === 'string' && r.thumb.length < 340_000 ? r.thumb : '';
      upsertStmt.run(
        id,
        Math.trunc(Number(r.id) || 0),
        String(r.sig || `manual_${r.id}`).slice(0, 200),
        String(r.name || '').slice(0, 200),
        String(r.status || 'done'),
        String(r.error || '').slice(0, 400),
        JSON.stringify(r.d || {}),
        JSON.stringify((Array.isArray(r.items) ? r.items : []).slice(0, 500)),
        thumb,
        prev?.created_by_uid || actor.id,
        prev?.created_at || nowIso,
        nowIso,
      );
    }

    const delStmt = db.prepare('DELETE FROM receipts WHERE id = ?');
    for (const existingId of existingMap.keys()) {
      if (!desiredIds.has(existingId)) {
        delStmt.run(existingId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  return { ok: true, count: receipts.length };
}

export function listLocalStatements(): BankStatementResult[] {
  const db = getLocalDb();
  const rows = db
    .prepare(
      'SELECT sig, bank, name, created_iso, created_source, meta_json, txns_json, validation_json, carry_json FROM statements LIMIT 500',
    )
    .all() as Array<Record<string, unknown>>;
  return rows.map((r) => {
    const meta = JSON.parse(String(r.meta_json || '{}')) as BankStatementResult['meta'];
    const rawTxns = JSON.parse(String(r.txns_json || '[]')) as Array<Record<string, unknown>>;
    return {
      sig: String(r.sig || ''),
      bank: String(r.bank || ''),
      name: String(r.name || ''),
      created: r.created_iso ? new Date(String(r.created_iso)) : null,
      createdSource: String(r.created_source || ''),
      meta: {
        ...meta,
        printedDate: meta?.printedDate ? new Date(String(meta.printedDate)) : null,
      },
      txns: rawTxns.map((t) => ({
        ...t,
        date: new Date(String(t.date || '')),
      })) as unknown as BankStatementResult['txns'],
      validation: JSON.parse(String(r.validation_json || '{}')) as BankStatementResult['validation'],
      carry: r.carry_json ? (JSON.parse(String(r.carry_json)) as BankStatementResult['carry']) : null,
    };
  });
}

export function syncLocalStatements(
  actor: LocalAuthUser,
  statements: BankStatementResult[],
): { ok: boolean; count: number } {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const existingRows = db.prepare('SELECT id, created_by_uid, created_at FROM statements').all() as Array<{
    id: string;
    created_by_uid: string;
    created_at: string;
  }>;
  const existingMap = new Map(existingRows.map((r) => [r.id, r]));
  const desiredIds = new Set<string>();

  db.exec('BEGIN IMMEDIATE');
  try {
    const upsertStmt = db.prepare(
      `INSERT INTO statements (id, sig, bank, name, created_iso, created_source, meta_json, txns_json, validation_json, carry_json, created_by_uid, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET
         sig = excluded.sig,
         bank = excluded.bank,
         name = excluded.name,
         created_iso = excluded.created_iso,
         created_source = excluded.created_source,
         meta_json = excluded.meta_json,
         txns_json = excluded.txns_json,
         validation_json = excluded.validation_json,
         carry_json = excluded.carry_json,
         updated_at = excluded.updated_at`,
    );

    for (const st of statements) {
      const id = statementDocId(st.sig);
      desiredIds.add(id);
      const prev = existingMap.get(id);
      upsertStmt.run(
        id,
        String(st.sig || ''),
        String(st.bank || '').slice(0, 80),
        String(st.name || '').slice(0, 200),
        st.created ? new Date(st.created).toISOString() : null,
        String(st.createdSource || '').slice(0, 120),
        JSON.stringify(st.meta || {}),
        JSON.stringify((st.txns || []).slice(0, 5000)),
        JSON.stringify(st.validation || {}),
        st.carry ? JSON.stringify(st.carry) : null,
        prev?.created_by_uid || actor.id,
        prev?.created_at || nowIso,
        nowIso,
      );
    }

    const delStmt = db.prepare('DELETE FROM statements WHERE id = ?');
    for (const existingId of existingMap.keys()) {
      if (!desiredIds.has(existingId)) {
        delStmt.run(existingId);
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  return { ok: true, count: statements.length };
}

export function getLocalVending(): VendingWorkspaceData {
  const db = getLocalDb();
  const row = db
    .prepare('SELECT sales_json, file_purchases_json, mappings_json, stock_edits_json FROM vending_workspaces WHERE id = ?')
    .get('default') as Record<string, unknown> | undefined;
  if (!row) {
    return { sales: [], filePurchases: [], mappings: {}, stockEdits: {} };
  }
  return {
    sales: JSON.parse(String(row.sales_json || '[]')) as VendingWorkspaceData['sales'],
    filePurchases: JSON.parse(String(row.file_purchases_json || '[]')) as VendingWorkspaceData['filePurchases'],
    mappings: JSON.parse(String(row.mappings_json || '{}')) as VendingWorkspaceData['mappings'],
    stockEdits: JSON.parse(String(row.stock_edits_json || '{}')) as VendingWorkspaceData['stockEdits'],
  };
}

export function syncLocalVending(
  actor: LocalAuthUser,
  vending: VendingWorkspaceData,
): { ok: boolean; count: number } {
  const db = getLocalDb();
  const nowIso = new Date().toISOString();
  const sales = (Array.isArray(vending.sales) ? vending.sales : []).slice(0, 10000);
  const filePurchases = (Array.isArray(vending.filePurchases) ? vending.filePurchases : []).slice(0, 5000);
  const mappings =
    vending.mappings && typeof vending.mappings === 'object' && !Array.isArray(vending.mappings)
      ? vending.mappings
      : {};
  const stockEdits =
    vending.stockEdits && typeof vending.stockEdits === 'object' && !Array.isArray(vending.stockEdits)
      ? vending.stockEdits
      : {};

  db.prepare(
    `INSERT INTO vending_workspaces (id, sales_json, file_purchases_json, mappings_json, stock_edits_json, updated_by_uid, updated_at)
     VALUES ('default', ?, ?, ?, ?, ?, ?)
     ON CONFLICT(id) DO UPDATE SET
       sales_json = excluded.sales_json,
       file_purchases_json = excluded.file_purchases_json,
       mappings_json = excluded.mappings_json,
       stock_edits_json = excluded.stock_edits_json,
       updated_by_uid = excluded.updated_by_uid,
       updated_at = excluded.updated_at`,
  ).run(
    JSON.stringify(sales),
    JSON.stringify(filePurchases),
    JSON.stringify(mappings),
    JSON.stringify(stockEdits),
    actor.id,
    nowIso,
  );
  return { ok: true, count: sales.length };
}

function allocateLocalCounter(name: 'nextProductId' | 'nextArchiveId', fallbackMin: number): number {
  const db = getLocalDb();
  const row = db.prepare('SELECT val FROM counters WHERE name = ?').get(name) as { val?: number } | undefined;
  const current = Number(row?.val || 0);
  const nextId = Math.max(fallbackMin, current);
  db.prepare(
    `INSERT INTO counters (name, val) VALUES (?, ?)
     ON CONFLICT(name) DO UPDATE SET val = excluded.val`,
  ).run(name, nextId + 1);
  return nextId;
}

function rowToCatalogProduct(r: Record<string, unknown>): CatalogProduct {
  return {
    id: Number(r.id),
    name: String(r.name || ''),
    sizeLabel: String(r.size_label || 'Standard'),
    brand: String(r.brand || ''),
    categoryGroup: (r.category_group || 'Other') as ProductCategoryGroup,
    subCategory: (r.sub_category || 'Uncategorized') as ProductSubCategory,
    defaultPack: r.default_pack != null ? Number(r.default_pack) : null,
    barcode: String(r.barcode || ''),
    supplierAliases: JSON.parse(String(r.supplier_aliases_json || '[]')) as string[],
    vendingAliases: JSON.parse(String(r.vending_aliases_json || '[]')) as string[],
    active: Number(r.active) === 1,
    notes: String(r.notes || ''),
    createdAt: String(r.created_at || new Date().toISOString()),
    updatedAt: String(r.updated_at || new Date().toISOString()),
  };
}

export function listLocalProducts(): CatalogProduct[] {
  const db = getLocalDb();
  const rows = db.prepare('SELECT * FROM products LIMIT 1000').all() as Array<Record<string, unknown>>;
  return rows
    .map(rowToCatalogProduct)
    .sort((a, b) => a.name.localeCompare(b.name) || a.sizeLabel.localeCompare(b.sizeLabel) || a.id - b.id);
}

export function createLocalProduct(
  actor: LocalAuthUser,
  input: CatalogProductInput,
): { product: CatalogProduct; auditEntry: AuditEntry } {
  const db = getLocalDb();
  const clean = sanitizeProductInput(input);
  if (!clean.name) throw new Error('Product name is required.');
  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM products').get() as { max_id: number };
  const id = allocateLocalCounter('nextProductId', Number(maxRow?.max_id || 0) + 1);
  const nowIso = new Date().toISOString();

  db.prepare(
    `INSERT INTO products (id, name, size_label, brand, category_group, sub_category, default_pack, barcode, supplier_aliases_json, vending_aliases_json, active, notes, updated_by_uid, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
  ).run(
    id,
    clean.name,
    clean.sizeLabel,
    clean.brand,
    clean.categoryGroup,
    clean.subCategory,
    clean.defaultPack,
    clean.barcode,
    JSON.stringify(clean.supplierAliases),
    JSON.stringify(clean.vendingAliases),
    clean.active ? 1 : 0,
    clean.notes,
    actor.id,
    nowIso,
    nowIso,
  );

  const product: CatalogProduct = { id, ...clean, createdAt: nowIso, updatedAt: nowIso };
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Created catalog product',
    `${product.name} (${product.sizeLabel})${product.brand ? ` · ${product.brand}` : ''}`,
    'SUCCESS',
  );
  return { product, auditEntry };
}

export function updateLocalProduct(
  actor: LocalAuthUser,
  id: number,
  input: CatalogProductInput,
): { product: CatalogProduct; auditEntry: AuditEntry } {
  const db = getLocalDb();
  const clean = sanitizeProductInput(input);
  if (!clean.name) throw new Error('Product name is required.');
  const existing = db.prepare('SELECT created_at FROM products WHERE id = ?').get(id) as
    | { created_at?: string }
    | undefined;
  if (!existing) throw new Error('Catalog product not found.');

  const nowIso = new Date().toISOString();
  db.prepare(
    `UPDATE products
     SET name = ?, size_label = ?, brand = ?, category_group = ?, sub_category = ?, default_pack = ?, barcode = ?, supplier_aliases_json = ?, vending_aliases_json = ?, active = ?, notes = ?, updated_by_uid = ?, updated_at = ?
     WHERE id = ?`,
  ).run(
    clean.name,
    clean.sizeLabel,
    clean.brand,
    clean.categoryGroup,
    clean.subCategory,
    clean.defaultPack,
    clean.barcode,
    JSON.stringify(clean.supplierAliases),
    JSON.stringify(clean.vendingAliases),
    clean.active ? 1 : 0,
    clean.notes,
    actor.id,
    nowIso,
    id,
  );

  const product: CatalogProduct = {
    id,
    ...clean,
    createdAt: String(existing.created_at || nowIso),
    updatedAt: nowIso,
  };
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Updated catalog product',
    `#${product.id} ${product.name} (${product.sizeLabel})`,
    'SUCCESS',
  );
  return { product, auditEntry };
}

export function deleteLocalProduct(
  actor: LocalAuthUser,
  id: number,
  label: string,
): { ok: boolean; auditEntry: AuditEntry } {
  const db = getLocalDb();
  db.prepare('DELETE FROM products WHERE id = ?').run(id);
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Deleted catalog product',
    `${label || `#${id}`} deleted by ${actor.username}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

export function bulkImportLocalProducts(
  actor: LocalAuthUser,
  items: CatalogProductInput[],
): {
  createdCount: number;
  updatedCount: number;
  products: CatalogProduct[];
  auditEntry: AuditEntry;
} {
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    throw new Error('Provide between 1 and 500 verified products to register.');
  }
  const db = getLocalDb();
  const existing = listLocalProducts();
  const byKey = new Map<string, CatalogProduct>();
  const byBarcode = new Map<string, CatalogProduct>();
  let maxId = 0;
  existing.forEach((p) => {
    if (p.id > maxId) maxId = p.id;
    byKey.set(`${normProdKey(p.name)}::${normProdKey(p.sizeLabel || 'Standard')}`, p);
    const bc = (p.barcode || '').replace(/\D/g, '');
    if (bc.length >= 6) byBarcode.set(bc, p);
  });

  let createdCount = 0;
  let updatedCount = 0;
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    for (const raw of items) {
      const clean = sanitizeProductInput(raw);
      if (!clean.name) continue;
      const key = `${normProdKey(clean.name)}::${normProdKey(clean.sizeLabel || 'Standard')}`;
      const bc = (clean.barcode || '').replace(/\D/g, '');
      const match = byKey.get(key) || (bc.length >= 6 ? byBarcode.get(bc) : undefined);

      if (match) {
        const nextSup = mergeAliasLists(match.supplierAliases, clean.supplierAliases).slice(0, 100);
        const nextVend = mergeAliasLists(match.vendingAliases, clean.vendingAliases).slice(0, 100);
        const patched: Required<CatalogProductInput> = {
          name: match.name,
          sizeLabel: match.sizeLabel,
          brand: match.brand || clean.brand,
          defaultPack: match.defaultPack ?? clean.defaultPack ?? null,
          barcode: match.barcode || clean.barcode,
          categoryGroup: match.categoryGroup !== 'Other' ? match.categoryGroup : clean.categoryGroup,
          subCategory: match.subCategory !== 'Uncategorized' ? match.subCategory : clean.subCategory,
          supplierAliases: nextSup,
          vendingAliases: nextVend,
          active: match.active,
          notes: match.notes || clean.notes,
        };
        db.prepare(
          `UPDATE products
           SET brand = ?, category_group = ?, sub_category = ?, default_pack = ?, barcode = ?, supplier_aliases_json = ?, vending_aliases_json = ?, notes = ?, updated_by_uid = ?, updated_at = ?
           WHERE id = ?`,
        ).run(
          patched.brand,
          patched.categoryGroup,
          patched.subCategory,
          patched.defaultPack,
          patched.barcode,
          JSON.stringify(patched.supplierAliases),
          JSON.stringify(patched.vendingAliases),
          patched.notes,
          actor.id,
          nowIso,
          match.id,
        );
        byKey.set(key, { ...match, ...patched, updatedAt: nowIso });
        updatedCount += 1;
      } else {
        const newId = allocateLocalCounter('nextProductId', maxId + 1);
        maxId = Math.max(maxId, newId);
        db.prepare(
          `INSERT INTO products (id, name, size_label, brand, category_group, sub_category, default_pack, barcode, supplier_aliases_json, vending_aliases_json, active, notes, updated_by_uid, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        ).run(
          newId,
          clean.name,
          clean.sizeLabel,
          clean.brand,
          clean.categoryGroup,
          clean.subCategory,
          clean.defaultPack,
          clean.barcode,
          JSON.stringify(clean.supplierAliases),
          JSON.stringify(clean.vendingAliases),
          clean.active ? 1 : 0,
          clean.notes,
          actor.id,
          nowIso,
          nowIso,
        );
        const createdObj: CatalogProduct = { id: newId, ...clean, createdAt: nowIso, updatedAt: nowIso };
        byKey.set(key, createdObj);
        if (bc.length >= 6) byBarcode.set(bc, createdObj);
        createdCount += 1;
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const products = listLocalProducts();
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Registered products into Master Catalog',
    `Created ${createdCount}, updated ${updatedCount} catalog product(s)`,
    'SUCCESS',
  );
  return { createdCount, updatedCount, products, auditEntry };
}

export function mergeLocalProducts(
  actor: LocalAuthUser,
  targetId: number,
  sourceIds: number[],
): {
  target: CatalogProduct;
  removedIds: number[];
  updatedReceiptsCount: number;
  products: CatalogProduct[];
  auditEntry: AuditEntry;
} {
  const db = getLocalDb();
  const cleanSourceIds = [...new Set(sourceIds.filter((id) => id !== targetId))];
  if (!cleanSourceIds.length) {
    throw new Error('Select at least one duplicate product to merge.');
  }

  const allProducts = listLocalProducts();
  const target = allProducts.find((p) => p.id === targetId);
  if (!target) throw new Error('Target product not found.');
  const sources = allProducts.filter((p) => cleanSourceIds.includes(p.id));
  if (!sources.length) throw new Error('Selected duplicate products were not found.');
  const removedIdSet = new Set(sources.map((s) => s.id));

  let mergedSupplierAliases = [...target.supplierAliases];
  let mergedVendingAliases = [...target.vendingAliases];
  let mergedBrand = target.brand;
  let mergedBarcode = target.barcode;
  let mergedPack = target.defaultPack;
  let mergedNotes = target.notes;

  for (const src of sources) {
    const extraSup =
      normProdKey(src.name) !== normProdKey(target.name)
        ? [src.name, ...src.supplierAliases]
        : src.supplierAliases;
    mergedSupplierAliases = mergeAliasLists(mergedSupplierAliases, extraSup).slice(0, 100);
    mergedVendingAliases = mergeAliasLists(mergedVendingAliases, src.vendingAliases).slice(0, 100);
    if (!mergedBrand && src.brand) mergedBrand = src.brand;
    if (!mergedBarcode && src.barcode) mergedBarcode = src.barcode;
    if (mergedPack == null && src.defaultPack != null) mergedPack = src.defaultPack;
    if (!mergedNotes && src.notes) mergedNotes = src.notes;
  }

  const nowIso = new Date().toISOString();
  let updatedReceiptsCount = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `UPDATE products
       SET brand = ?, default_pack = ?, barcode = ?, supplier_aliases_json = ?, vending_aliases_json = ?, notes = ?, updated_by_uid = ?, updated_at = ?
       WHERE id = ?`,
    ).run(
      mergedBrand,
      mergedPack,
      mergedBarcode,
      JSON.stringify(mergedSupplierAliases),
      JSON.stringify(mergedVendingAliases),
      mergedNotes,
      actor.id,
      nowIso,
      targetId,
    );

    const recRows = db.prepare('SELECT id, items_json FROM receipts').all() as Array<{
      id: string;
      items_json: string;
    }>;
    for (const r of recRows) {
      const items = JSON.parse(String(r.items_json || '[]')) as ReceiptRecord['items'];
      let touched = false;
      const nextItems = items.map((it) => {
        let nextIt = it;
        if (it.catalogProductId && removedIdSet.has(it.catalogProductId)) {
          nextIt = { ...nextIt, catalogProductId: targetId };
          touched = true;
        }
        if (Array.isArray(it.breakdown)) {
          let bdTouched = false;
          const nextBd = it.breakdown.map((b) => {
            if (b.catalogProductId && removedIdSet.has(b.catalogProductId)) {
              bdTouched = true;
              return { ...b, catalogProductId: targetId };
            }
            return b;
          });
          if (bdTouched) {
            nextIt = { ...nextIt, breakdown: nextBd };
            touched = true;
          }
        }
        return nextIt;
      });
      if (touched) {
        updatedReceiptsCount += 1;
        db.prepare('UPDATE receipts SET items_json = ?, updated_at = ? WHERE id = ?').run(
          JSON.stringify(nextItems),
          nowIso,
          r.id,
        );
      }
    }

    const vending = getLocalVending();
    const mappings = { ...(vending.mappings || {}) };
    let mapChanged = false;
    for (const [k, v] of Object.entries(mappings)) {
      for (const sid of removedIdSet) {
        if (v === `__cat__:${sid}`) {
          mappings[k] = `__cat__:${targetId}`;
          mapChanged = true;
        } else if (v === `cat:${sid}`) {
          mappings[k] = `cat:${targetId}`;
          mapChanged = true;
        }
      }
    }
    if (mapChanged) {
      syncLocalVending(actor, { ...vending, mappings });
    }

    const delProd = db.prepare('DELETE FROM products WHERE id = ?');
    for (const sid of removedIdSet) {
      delProd.run(sid);
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const updatedTarget: CatalogProduct = {
    ...target,
    brand: mergedBrand,
    barcode: mergedBarcode,
    defaultPack: mergedPack,
    notes: mergedNotes,
    supplierAliases: mergedSupplierAliases,
    vendingAliases: mergedVendingAliases,
    updatedAt: nowIso,
  };
  const products = listLocalProducts();
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Merged duplicate catalog products',
    `Merged ${removedIdSet.size} duplicate(s) into "${updatedTarget.name} (${updatedTarget.sizeLabel})" · updated ${updatedReceiptsCount} receipt(s)`,
    'WARNING',
  );
  return {
    target: updatedTarget,
    removedIds: [...removedIdSet],
    updatedReceiptsCount,
    products,
    auditEntry,
  };
}

export function listLocalArchives(): WorkspaceArchiveRecord[] {
  const db = getLocalDb();
  const rows = db
    .prepare('SELECT * FROM archives ORDER BY id DESC LIMIT 200')
    .all() as Array<Record<string, unknown>>;
  return rows.map((row) => {
    const rawStatements = JSON.parse(String(row.statements_json || '[]')) as Array<Record<string, unknown>>;
    return {
      id: Number(row.id),
      label: String(row.label || ''),
      periodStart: String(row.period_start || ''),
      periodEnd: String(row.period_end || ''),
      receiptsCount: Number(row.receipts_count || 0),
      statementsCount: Number(row.statements_count || 0),
      salesCount: Number(row.sales_count || 0),
      receipts: JSON.parse(String(row.receipts_json || '[]')) as Array<Omit<ReceiptRecord, 'blobs' | 'full'>>,
      statements: rawStatements.map((st) => ({
        sig: String(st.sig || ''),
        bank: String(st.bank || ''),
        name: String(st.name || ''),
        created: st.created ? new Date(String(st.created)) : null,
        createdSource: String(st.createdSource || ''),
        meta: (st.meta || {}) as BankStatementResult['meta'],
        txns: (Array.isArray(st.txns) ? st.txns : []).map((t: Record<string, unknown>) => ({
          ...t,
          date: new Date(String(t.date || '')),
        })) as unknown as BankStatementResult['txns'],
        validation: (st.validation || {}) as BankStatementResult['validation'],
        carry: (st.carry as BankStatementResult['carry']) || null,
      })),
      vending: JSON.parse(String(row.vending_json || '{}')) as VendingWorkspaceData,
      archivedByEmail: String(row.archived_by_email || ''),
      archivedAt: String(row.archived_at || new Date().toISOString()),
    };
  });
}

function collectDateBounds(
  receipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>>,
  statements: BankStatementResult[],
  vending: VendingWorkspaceData,
): { periodStart: string; periodEnd: string } {
  const dates: string[] = [];
  receipts.forEach((r) => {
    if (r.d?.date && /^\d{4}-\d{2}-\d{2}$/.test(r.d.date)) dates.push(r.d.date);
  });
  statements.forEach((s) => {
    (s.txns || []).forEach((t) => {
      const dt = new Date(t.date);
      if (!Number.isNaN(dt.getTime())) dates.push(dt.toISOString().slice(0, 10));
    });
  });
  (vending.sales || []).forEach((s) => {
    if (s.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(s.dateIso)) dates.push(s.dateIso);
  });
  dates.sort();
  return {
    periodStart: dates[0] || '',
    periodEnd: dates[dates.length - 1] || '',
  };
}

export function archiveLocalWorkspace(
  actor: LocalAuthUser,
  label: string,
  resetActive: boolean,
  carryForwardStock = true,
): {
  archive: WorkspaceArchiveRecord;
  resetActive: boolean;
  carryForwardStock: boolean;
  nextVending: VendingWorkspaceData;
  carriedSkuCount: number;
  carriedTotalUnits: number;
  auditEntry: AuditEntry;
} {
  const db = getLocalDb();
  const receipts = listLocalReceipts();
  const statements = listLocalStatements();
  const vending = getLocalVending();
  const catalogProducts = listLocalProducts();

  const totalItems =
    receipts.length +
    statements.length +
    vending.sales.length +
    Object.keys(vending.stockEdits || {}).length;
  if (totalItems === 0) {
    throw new Error('Workspace is already empty — nothing to archive.');
  }

  const { periodStart, periodEnd } = collectDateBounds(receipts, statements, vending);
  const defaultLabel =
    periodStart && periodEnd
      ? periodStart === periodEnd
        ? `Batch ${periodStart}`
        : `Batch ${periodStart} to ${periodEnd}`
      : `Batch ${new Date().toISOString().slice(0, 10)}`;
  const cleanLabel = (label || '').trim().slice(0, 120) || defaultLabel;

  const carried = resetActive
    ? carryForwardStock
      ? buildCarryForwardVendingState({
          receipts,
          filePurchases: vending.filePurchases,
          sales: vending.sales,
          mappings: vending.mappings,
          stockEdits: vending.stockEdits,
          products: catalogProducts,
        })
      : {
          vending: { sales: [], filePurchases: [], mappings: {}, stockEdits: {} },
          carriedSkuCount: 0,
          carriedTotalUnits: 0,
        }
    : { vending, carriedSkuCount: 0, carriedTotalUnits: 0 };

  const maxRow = db.prepare('SELECT COALESCE(MAX(id), 0) AS max_id FROM archives').get() as { max_id: number };
  const archiveId = allocateLocalCounter('nextArchiveId', Number(maxRow?.max_id || 0) + 1);
  const nowIso = new Date().toISOString();

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare(
      `INSERT INTO archives (id, label, period_start, period_end, receipts_count, statements_count, sales_count, receipts_json, statements_json, vending_json, archived_by_uid, archived_by_email, archived_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      archiveId,
      cleanLabel,
      periodStart,
      periodEnd,
      receipts.length,
      statements.length,
      vending.sales.length,
      JSON.stringify(receipts),
      JSON.stringify(statements),
      JSON.stringify(vending),
      actor.id,
      actor.username,
      nowIso,
    );

    if (resetActive) {
      db.prepare('DELETE FROM receipts').run();
      db.prepare('DELETE FROM statements').run();
      syncLocalVending(actor, carried.vending);
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const carryNote =
    resetActive && carryForwardStock && carried.carriedSkuCount > 0
      ? ` · retained ${carried.carriedSkuCount} SKU(s) (${carried.carriedTotalUnits} units) as opening stock`
      : resetActive && !carryForwardStock
        ? ' · stock cleared (no carry-forward)'
        : '';

  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    resetActive ? 'Archived batch & reset local workspace' : 'Saved local workspace snapshot',
    `${cleanLabel} (${receipts.length} receipts, ${statements.length} statements, ${vending.sales.length} sales)${carryNote}`,
    resetActive ? 'WARNING' : 'SUCCESS',
  );

  return {
    archive: {
      id: archiveId,
      label: cleanLabel,
      periodStart,
      periodEnd,
      receiptsCount: receipts.length,
      statementsCount: statements.length,
      salesCount: vending.sales.length,
      receipts,
      statements,
      vending,
      archivedByEmail: actor.username,
      archivedAt: nowIso,
    },
    resetActive,
    carryForwardStock,
    nextVending: carried.vending,
    carriedSkuCount: carried.carriedSkuCount,
    carriedTotalUnits: carried.carriedTotalUnits,
    auditEntry,
  };
}

export function deleteLocalArchive(
  actor: LocalAuthUser,
  id: number,
): { ok: boolean; auditEntry: AuditEntry } {
  const db = getLocalDb();
  db.prepare('DELETE FROM archives WHERE id = ?').run(id);
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Deleted archived batch',
    `Archive #${id} deleted by ${actor.username}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

export function resetAllLocalWorkspace(
  actor: LocalAuthUser,
  includeArchives: boolean,
): {
  ok: boolean;
  summary: { deletedReceipts: number; deletedStatements: number; deletedArchives: number };
  includeArchives: boolean;
  auditEntry: AuditEntry;
} {
  const db = getLocalDb();
  const rCnt = (db.prepare('SELECT COUNT(*) AS c FROM receipts').get() as { c: number }).c;
  const sCnt = (db.prepare('SELECT COUNT(*) AS c FROM statements').get() as { c: number }).c;
  const aCnt = includeArchives
    ? (db.prepare('SELECT COUNT(*) AS c FROM archives').get() as { c: number }).c
    : 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    db.prepare('DELETE FROM receipts').run();
    db.prepare('DELETE FROM statements').run();
    if (includeArchives) {
      db.prepare('DELETE FROM archives').run();
    }
    syncLocalVending(actor, { sales: [], filePurchases: [], mappings: {}, stockEdits: {} });
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const summary = {
    deletedReceipts: Number(rCnt),
    deletedStatements: Number(sCnt),
    deletedArchives: Number(aCnt),
  };
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    'Reset all local workspace data',
    `Wiped ${summary.deletedReceipts} receipt(s), ${summary.deletedStatements} statement(s), vending sales/stock${
      includeArchives ? `, and ${summary.deletedArchives} archived batch(es)` : ' (archives kept)'
    } by ${actor.username}`,
    'WARNING',
  );
  return { ok: true, summary, includeArchives, auditEntry };
}

export function clearLocalWorkspaceMonth(
  actor: LocalAuthUser,
  options: {
    month: string;
    clearReceipts: boolean;
    clearStatements: boolean;
    clearSales: boolean;
  },
): {
  ok: boolean;
  month: string;
  summary: {
    deletedReceipts: number;
    deletedStatements: number;
    deletedStatementTxns: number;
    deletedSales: number;
  };
  auditEntry: AuditEntry;
} {
  const db = getLocalDb();
  const { month, clearReceipts, clearStatements, clearSales } = options;
  let deletedReceipts = 0;
  let deletedStatements = 0;
  let deletedStatementTxns = 0;
  let deletedSales = 0;

  db.exec('BEGIN IMMEDIATE');
  try {
    if (clearReceipts) {
      const recRows = db.prepare('SELECT id, header_json FROM receipts').all() as Array<{
        id: string;
        header_json: string;
      }>;
      const delRec = db.prepare('DELETE FROM receipts WHERE id = ?');
      for (const r of recRows) {
        const header = JSON.parse(String(r.header_json || '{}')) as { date?: string };
        if (String(header?.date || '').trim().slice(0, 7) === month) {
          delRec.run(r.id);
          deletedReceipts += 1;
        }
      }
    }

    if (clearStatements) {
      const allSt = listLocalStatements();
      const keptSt: BankStatementResult[] = [];
      for (const st of allSt) {
        const txns = st.txns || [];
        const keptTxns = txns.filter((t) => {
          const dt = new Date(t.date);
          if (Number.isNaN(dt.getTime())) return true;
          return dt.toISOString().slice(0, 7) !== month;
        });
        const removedHere = txns.length - keptTxns.length;
        if (removedHere > 0) {
          deletedStatementTxns += removedHere;
          if (keptTxns.length === 0) {
            deletedStatements += 1;
          } else {
            keptSt.push({ ...st, txns: keptTxns });
          }
        } else {
          keptSt.push(st);
        }
      }
      if (deletedStatementTxns > 0) {
        syncLocalStatements(actor, keptSt);
      }
    }

    if (clearSales) {
      const vending = getLocalVending();
      const keptSales = vending.sales.filter((s) => !String(s?.dateIso || '').startsWith(month));
      deletedSales = vending.sales.length - keptSales.length;
      if (deletedSales > 0) {
        syncLocalVending(actor, { ...vending, sales: keptSales });
      }
    }
    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    `Cleared local workspace data for ${month}`,
    `Removed ${deletedReceipts} receipt(s), ${deletedStatementTxns} bank txn(s) (${deletedStatements} statement(s)), and ${deletedSales} vending sale row(s) for ${month} by ${actor.username}`,
    'WARNING',
  );
  return {
    ok: true,
    month,
    summary: { deletedReceipts, deletedStatements, deletedStatementTxns, deletedSales },
    auditEntry,
  };
}

export function getLocalBootstrap(actor: LocalAuthUser) {
  const db = getLocalDb();
  const config = getLocalConfig();
  const rbac = getLocalRbac();
  const raci = getLocalRaci();
  const pub = readSettingJson<{ logoSrc?: string }>('public');
  const logoSrc = typeof pub?.logoSrc === 'string' ? pub.logoSrc : '';
  const reportPrefs = sanitizeReportPrefs(readSettingJson('report_prefs') || {});
  const remarksDoc = readSettingJson<{ items?: unknown }>('remarks');
  const remarks = remarksDoc && Array.isArray(remarksDoc.items)
    ? sanitizeRemarksList(remarksDoc.items)
    : DEFAULT_WORKSPACE_REMARKS;
  const legacyDoc = readSettingJson<{ keys?: unknown }>('legacy_dismissed');
  const dismissedLegacyKeys = Array.isArray(legacyDoc?.keys)
    ? Array.from(
        new Set(
          legacyDoc.keys.map((k) => String(k || '').trim().toUpperCase()).filter(Boolean),
        ),
      ).slice(0, 2000)
    : [];

  const perms = rbac[actor.role] || DEFAULT_RBAC.guest;
  const users: UserAccount[] = perms['act.manageUsers']
    ? (
        db
          .prepare('SELECT id, username, name, role, active, last_login, created_at FROM users ORDER BY created_at ASC LIMIT 500')
          .all() as Array<Record<string, unknown>>
      ).map(rowToLocalUser)
    : [];

  const audit: AuditEntry[] = perms['act.viewAudit']
    ? (
        db
          .prepare('SELECT id, user_email, role, category, action, status, detail, created_at FROM audit_logs ORDER BY created_at DESC LIMIT ?')
          .all(config.auditCap || 500) as Array<Record<string, unknown>>
      ).map((r) => ({
        id: String(r.id),
        ts: String(r.created_at),
        user: String(r.user_email || ''),
        role: String(r.role || ''),
        category: (r.category || 'DATA') as AuditCategory,
        action: String(r.action || ''),
        status: (r.status || 'SUCCESS') as AuditStatus,
        detail: String(r.detail || ''),
      }))
    : [];

  const receipts =
    perms['tab.receipts'] ||
    perms['tab.vending'] ||
    perms['tab.stock'] ||
    perms['tab.match'] ||
    perms['tab.reports']
      ? listLocalReceipts()
      : [];

  const statements =
    perms['tab.statements'] || perms['tab.match'] || perms['tab.reports']
      ? listLocalStatements()
      : [];

  const vending =
    perms['tab.vending'] || perms['tab.stock'] || perms['tab.reports']
      ? getLocalVending()
      : { sales: [], filePurchases: [], mappings: {}, stockEdits: {} };

  const archives =
    perms['tab.reports'] ||
    perms['tab.receipts'] ||
    perms['tab.statements'] ||
    perms['tab.vending'] ||
    perms['tab.stock'] ||
    perms['tab.products']
      ? listLocalArchives()
      : [];

  const products =
    perms['tab.products'] ||
    perms['tab.receipts'] ||
    perms['tab.vending'] ||
    perms['tab.stock'] ||
    perms['tab.reports']
      ? listLocalProducts()
      : [];

  return {
    me: actor,
    config,
    rbac,
    raci,
    logoSrc,
    reportPrefs,
    remarks,
    dismissedLegacyKeys,
    users,
    audit,
    receipts,
    statements,
    vending,
    archives,
    products,
    connectionGuide: null,
  };
}

export function exportFullLocalBackup() {
  const db = getLocalDb();
  const pub = readSettingJson<{ logoSrc?: string }>('public');
  const remarksDoc = readSettingJson<{ items?: unknown }>('remarks');
  const remarks = remarksDoc && Array.isArray(remarksDoc.items)
    ? sanitizeRemarksList(remarksDoc.items)
    : DEFAULT_WORKSPACE_REMARKS;
  const legacyDoc = readSettingJson<{ keys?: unknown }>('legacy_dismissed');
  const dismissedLegacyKeys = Array.isArray(legacyDoc?.keys)
    ? Array.from(
        new Set(
          legacyDoc.keys.map((k) => String(k || '').trim().toUpperCase()).filter(Boolean),
        ),
      ).slice(0, 2000)
    : [];

  return {
    format: 'oh-local-backup-v1',
    exportedAt: new Date().toISOString(),
    dbPath: resolveLocalDbPath(),
    users: (
      db
        .prepare('SELECT id, username, name, role, active, last_login, created_at FROM users')
        .all() as Array<Record<string, unknown>>
    ).map(rowToLocalUser),
    config: getLocalConfig(),
    logoSrc: typeof pub?.logoSrc === 'string' ? pub.logoSrc : '',
    rbac: getLocalRbac(),
    raci: getLocalRaci(),
    reportPrefs: sanitizeReportPrefs(readSettingJson('report_prefs') || {}),
    remarks,
    dismissedLegacyKeys,
    products: listLocalProducts(),
    receipts: listLocalReceipts(),
    statements: listLocalStatements(),
    vending: getLocalVending(),
    archives: listLocalArchives(),
  };
}

export function createSafeSqliteSnapshotBytes(): { filename: string; buffer: Buffer } {
  const db = getLocalDb();
  const dbPath = resolveLocalDbPath();
  const safeDir = path.resolve(path.dirname(dbPath));
  fs.mkdirSync(safeDir, { recursive: true });
  const snapPath = path.resolve(safeDir, `snapshot-${crypto.randomUUID()}.db`);
  if (!snapPath.startsWith(safeDir + path.sep)) {
    throw new Error('Invalid SQLite snapshot path.');
  }
  try {
    db.exec(`VACUUM INTO '${snapPath.replace(/'/g, "''")}'`);
    const buffer = fs.readFileSync(snapPath);
    return {
      filename: `workspace-${new Date().toISOString().slice(0, 10)}.db`,
      buffer,
    };
  } finally {
    try {
      fs.rmSync(snapPath, { force: true });
    } catch {
      // ignore temp file cleanup errors
    }
  }
}

export interface WorkspaceImportResult {
  ok: boolean;
  mode: 'merge' | 'replace';
  summary: {
    productsAdded: number;
    productsUpdated: number;
    receiptsAdded: number;
    statementsAdded: number;
    salesAdded: number;
    archivesAdded: number;
  };
  auditEntry: AuditEntry;
}

function remapReceiptItemsCatalogIds(
  rawItems: ReceiptRecord['items'] | undefined,
  productIdRemap: Map<number, number>,
): ReceiptRecord['items'] {
  if (!Array.isArray(rawItems)) return [];
  const items = rawItems.slice(0, 500);
  if (productIdRemap.size === 0) return items;
  return items.map((it) => {
    let nextIt = it;
    if (it.catalogProductId != null && productIdRemap.has(it.catalogProductId)) {
      nextIt = { ...nextIt, catalogProductId: productIdRemap.get(it.catalogProductId) };
    }
    if (Array.isArray(it.breakdown)) {
      let bdChanged = false;
      const nextBd = it.breakdown.map((b) => {
        if (b.catalogProductId != null && productIdRemap.has(b.catalogProductId)) {
          bdChanged = true;
          return { ...b, catalogProductId: productIdRemap.get(b.catalogProductId) };
        }
        return b;
      });
      if (bdChanged) {
        nextIt = { ...nextIt, breakdown: nextBd };
      }
    }
    return nextIt;
  });
}

function remapVendingDataCatalogIds(
  rawVend: VendingWorkspaceData,
  productIdRemap: Map<number, number>,
): VendingWorkspaceData {
  const mappings: Record<string, string> = {};
  if (rawVend.mappings && typeof rawVend.mappings === 'object' && !Array.isArray(rawVend.mappings)) {
    for (const [k, v] of Object.entries(rawVend.mappings)) {
      if (typeof v === 'string' && v.startsWith('__cat__:')) {
        const cid = Number(v.slice('__cat__:'.length));
        mappings[k] = productIdRemap.has(cid) ? `__cat__:${productIdRemap.get(cid)}` : v;
      } else if (typeof v === 'string' && v.startsWith('cat:')) {
        const cid = Number(v.slice('cat:'.length));
        mappings[k] = productIdRemap.has(cid) ? `cat:${productIdRemap.get(cid)}` : v;
      } else if (typeof v === 'string') {
        mappings[k] = v;
      }
    }
  }
  const stockEdits: VendingWorkspaceData['stockEdits'] = {};
  if (rawVend.stockEdits && typeof rawVend.stockEdits === 'object' && !Array.isArray(rawVend.stockEdits)) {
    for (const [k, edit] of Object.entries(rawVend.stockEdits)) {
      if (!edit || typeof edit !== 'object') continue;
      if (edit.catalogProductId != null && productIdRemap.has(edit.catalogProductId)) {
        stockEdits[k] = { ...edit, catalogProductId: productIdRemap.get(edit.catalogProductId) };
      } else {
        stockEdits[k] = edit;
      }
    }
  }
  return {
    sales: Array.isArray(rawVend.sales) ? rawVend.sales.slice(0, 10000) : [],
    filePurchases: Array.isArray(rawVend.filePurchases) ? rawVend.filePurchases.slice(0, 5000) : [],
    mappings,
    stockEdits,
  };
}

export function importWorkspaceBundle(
  actor: LocalAuthUser,
  rawBundle: unknown,
  options: { mode: 'merge' | 'replace'; includeSettings?: boolean; sourceLabel?: string },
): WorkspaceImportResult {
  if (!rawBundle || typeof rawBundle !== 'object' || Array.isArray(rawBundle)) {
    throw new Error('Invalid workspace package: expected a JSON object.');
  }
  const bundle = rawBundle as Record<string, unknown>;
  const knownKeys = [
    'format',
    'products',
    'receipts',
    'statements',
    'vending',
    'archives',
    'config',
    'rbac',
    'raci',
    'reportPrefs',
    'remarks',
  ];
  if (!knownKeys.some((k) => k in bundle)) {
    throw new Error('Unrecognized transfer file: missing workspace data sections.');
  }

  const mode: 'merge' | 'replace' = options.mode === 'replace' ? 'replace' : 'merge';
  const includeSettings = options.includeSettings !== false;
  const sourceLabel = String(options.sourceLabel || 'transfer package').trim().slice(0, 80);
  const db = getLocalDb();
  const nowIso = new Date().toISOString();

  let productsAdded = 0;
  let productsUpdated = 0;
  let receiptsAdded = 0;
  let statementsAdded = 0;
  let salesAdded = 0;
  let archivesAdded = 0;

  const upsertSettingTx = (id: string, data: unknown) => {
    db.prepare(
      `INSERT INTO settings (id, data_json, updated_by, updated_at)
       VALUES (?, ?, ?, ?)
       ON CONFLICT(id) DO UPDATE SET data_json = excluded.data_json, updated_by = excluded.updated_by, updated_at = excluded.updated_at`,
    ).run(id, JSON.stringify(data), actor.username.slice(0, 200), nowIso);
  };

  db.exec('BEGIN IMMEDIATE');
  try {
    const productIdRemap = new Map<number, number>();

    // 1. Master Product Catalog
    if (Array.isArray(bundle.products)) {
      const incomingProducts = (bundle.products as Array<CatalogProductInput & { id?: number }>).slice(0, 1000);
      if (mode === 'replace') {
        db.prepare('DELETE FROM products').run();
      }

      const existingRows = mode === 'replace'
        ? []
        : listLocalProducts();
      const byKey = new Map<string, CatalogProduct>();
      const byBarcode = new Map<string, CatalogProduct>();
      const usedIds = new Set<number>();
      let maxId = 0;

      for (const p of existingRows) {
        usedIds.add(p.id);
        if (p.id > maxId) maxId = p.id;
        byKey.set(`${normProdKey(p.name)}::${normProdKey(p.sizeLabel || 'Standard')}`, p);
        const bc = (p.barcode || '').replace(/\D/g, '');
        if (bc.length >= 6) byBarcode.set(bc, p);
      }

      const insertProdStmt = db.prepare(
        `INSERT INTO products (id, name, size_label, brand, category_group, sub_category, default_pack, barcode, supplier_aliases_json, vending_aliases_json, active, notes, updated_by_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );
      const updateProdStmt = db.prepare(
        `UPDATE products
         SET brand = ?, category_group = ?, sub_category = ?, default_pack = ?, barcode = ?, supplier_aliases_json = ?, vending_aliases_json = ?, notes = ?, updated_by_uid = ?, updated_at = ?
         WHERE id = ?`,
      );

      for (const rawP of incomingProducts) {
        if (!rawP || typeof rawP !== 'object') continue;
        const clean = sanitizeProductInput(rawP);
        if (!clean.name) continue;

        const rawId = Math.trunc(Number(rawP.id));
        const key = `${normProdKey(clean.name)}::${normProdKey(clean.sizeLabel || 'Standard')}`;
        const bc = (clean.barcode || '').replace(/\D/g, '');
        const match = mode === 'merge'
          ? byKey.get(key) || (bc.length >= 6 ? byBarcode.get(bc) : undefined)
          : undefined;

        if (match) {
          const nextSup = mergeAliasLists(match.supplierAliases, clean.supplierAliases).slice(0, 100);
          const nextVend = mergeAliasLists(match.vendingAliases, clean.vendingAliases).slice(0, 100);
          const patched: Required<CatalogProductInput> = {
            name: match.name,
            sizeLabel: match.sizeLabel,
            brand: match.brand || clean.brand,
            defaultPack: match.defaultPack ?? clean.defaultPack ?? null,
            barcode: match.barcode || clean.barcode,
            categoryGroup: match.categoryGroup !== 'Other' ? match.categoryGroup : clean.categoryGroup,
            subCategory: match.subCategory !== 'Uncategorized' ? match.subCategory : clean.subCategory,
            supplierAliases: nextSup,
            vendingAliases: nextVend,
            active: match.active,
            notes: match.notes || clean.notes,
          };
          updateProdStmt.run(
            patched.brand,
            patched.categoryGroup,
            patched.subCategory,
            patched.defaultPack,
            patched.barcode,
            JSON.stringify(patched.supplierAliases),
            JSON.stringify(patched.vendingAliases),
            patched.notes,
            actor.id,
            nowIso,
            match.id,
          );
          byKey.set(key, { ...match, ...patched, updatedAt: nowIso });
          productsUpdated += 1;
          if (Number.isFinite(rawId) && rawId >= 1 && rawId !== match.id) {
            productIdRemap.set(rawId, match.id);
          }
        } else {
          const newId =
            Number.isFinite(rawId) && rawId >= 1 && !usedIds.has(rawId)
              ? rawId
              : ++maxId;
          usedIds.add(newId);
          if (newId > maxId) maxId = newId;

          const createdAt =
            typeof (rawP as { createdAt?: unknown }).createdAt === 'string' &&
            String((rawP as { createdAt?: string }).createdAt).trim()
              ? String((rawP as { createdAt?: string }).createdAt).trim()
              : nowIso;
          insertProdStmt.run(
            newId,
            clean.name,
            clean.sizeLabel,
            clean.brand,
            clean.categoryGroup,
            clean.subCategory,
            clean.defaultPack,
            clean.barcode,
            JSON.stringify(clean.supplierAliases),
            JSON.stringify(clean.vendingAliases),
            clean.active ? 1 : 0,
            clean.notes,
            actor.id,
            createdAt,
            nowIso,
          );
          const createdObj: CatalogProduct = { id: newId, ...clean, createdAt, updatedAt: nowIso };
          byKey.set(key, createdObj);
          if (bc.length >= 6) byBarcode.set(bc, createdObj);
          productsAdded += 1;
          if (Number.isFinite(rawId) && rawId >= 1 && rawId !== newId) {
            productIdRemap.set(rawId, newId);
          }
        }
      }

      const curProdCounter = db.prepare('SELECT val FROM counters WHERE name = ?').get('nextProductId') as
        | { val?: number }
        | undefined;
      const nextProdVal = Math.max(
        mode === 'replace' ? 1 : Number(curProdCounter?.val || 1),
        maxId + 1,
      );
      db.prepare(
        `INSERT INTO counters (name, val) VALUES ('nextProductId', ?)
         ON CONFLICT(name) DO UPDATE SET val = excluded.val`,
      ).run(nextProdVal);
    }

    // 2. Supplier Receipts
    if (Array.isArray(bundle.receipts)) {
      const incomingReceipts = (bundle.receipts as Array<Record<string, unknown>>).slice(0, 1000);
      if (mode === 'replace') {
        db.prepare('DELETE FROM receipts').run();
      }
      const existingRecs =
        mode === 'replace'
          ? []
          : (db.prepare('SELECT id, client_id, sig FROM receipts').all() as Array<{
              id: string;
              client_id: number;
              sig: string;
            }>);
      const existingDocIds = new Set(existingRecs.map((r) => r.id));
      const usedClientIds = new Set(existingRecs.map((r) => Number(r.client_id)));
      const existingSigs = new Set(
        existingRecs.map((r) => String(r.sig || '').trim()).filter(Boolean),
      );
      let maxClientId = existingRecs.reduce((m, r) => Math.max(m, Number(r.client_id) || 0), 0);

      const insertRecStmt = db.prepare(
        `INSERT INTO receipts (id, client_id, sig, name, status, error, header_json, items_json, thumb, created_by_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const rawR of incomingReceipts) {
        if (!rawR || typeof rawR !== 'object') continue;
        const sig = String(rawR.sig || '').trim().slice(0, 200);
        if (mode === 'merge' && sig && existingSigs.has(sig)) {
          continue;
        }
        const candClientId = Math.trunc(Number(rawR.clientId ?? rawR.id));
        let clientId =
          Number.isFinite(candClientId) && candClientId >= 1 && !usedClientIds.has(candClientId)
            ? candClientId
            : ++maxClientId;
        let docId = receiptDocId(clientId);
        while (existingDocIds.has(docId) || usedClientIds.has(clientId)) {
          clientId = ++maxClientId;
          docId = receiptDocId(clientId);
        }
        usedClientIds.add(clientId);
        existingDocIds.add(docId);
        if (clientId > maxClientId) maxClientId = clientId;

        const finalSig = sig || `manual_${clientId}`;
        existingSigs.add(finalSig);

        const header =
          rawR.header && typeof rawR.header === 'object'
            ? rawR.header
            : rawR.d && typeof rawR.d === 'object'
              ? rawR.d
              : {};
        const remappedItems = remapReceiptItemsCatalogIds(
          Array.isArray(rawR.items) ? (rawR.items as ReceiptRecord['items']) : [],
          productIdRemap,
        );
        const thumb =
          typeof rawR.thumb === 'string' && rawR.thumb.length < 340_000 ? rawR.thumb : '';
        insertRecStmt.run(
          docId,
          clientId,
          finalSig,
          String(rawR.name || '').slice(0, 200),
          String(rawR.status || 'done'),
          String(rawR.error || '').slice(0, 400),
          JSON.stringify(header),
          JSON.stringify(remappedItems),
          thumb,
          actor.id,
          nowIso,
          nowIso,
        );
        receiptsAdded += 1;
      }
    }

    // 3. Bank Statements
    if (Array.isArray(bundle.statements)) {
      const incomingStatements = (bundle.statements as BankStatementResult[]).slice(0, 500);
      if (mode === 'replace') {
        db.prepare('DELETE FROM statements').run();
      }
      const existingSts =
        mode === 'replace'
          ? []
          : (db.prepare('SELECT id, sig FROM statements').all() as Array<{
              id: string;
              sig: string;
            }>);
      const existingStIds = new Set(existingSts.map((s) => s.id));
      const existingStSigs = new Set(existingSts.map((s) => String(s.sig || '').trim()).filter(Boolean));

      const insertStStmt = db.prepare(
        `INSERT INTO statements (id, sig, bank, name, created_iso, created_source, meta_json, txns_json, validation_json, carry_json, created_by_uid, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const st of incomingStatements) {
        if (!st || typeof st !== 'object') continue;
        const sig = String(st.sig || '').trim();
        if (!sig) continue;
        const docId = statementDocId(sig);
        if (existingStSigs.has(sig) || existingStIds.has(docId)) continue;
        existingStSigs.add(sig);
        existingStIds.add(docId);

        insertStStmt.run(
          docId,
          sig,
          String(st.bank || '').slice(0, 80),
          String(st.name || '').slice(0, 200),
          st.created ? new Date(st.created).toISOString() : null,
          String(st.createdSource || '').slice(0, 120),
          JSON.stringify(st.meta || {}),
          JSON.stringify((Array.isArray(st.txns) ? st.txns : []).slice(0, 5000)),
          JSON.stringify(st.validation || {}),
          st.carry ? JSON.stringify(st.carry) : null,
          actor.id,
          nowIso,
          nowIso,
        );
        statementsAdded += 1;
      }
    }

    // 4. Vending Sales, File Purchases, Mappings & Stock Edits
    if (bundle.vending && typeof bundle.vending === 'object' && !Array.isArray(bundle.vending)) {
      const remappedIncoming = remapVendingDataCatalogIds(
        bundle.vending as VendingWorkspaceData,
        productIdRemap,
      );

      let nextVending: VendingWorkspaceData;
      if (mode === 'replace') {
        nextVending = remappedIncoming;
        salesAdded = remappedIncoming.sales.length;
      } else {
        const cur = getLocalVending();
        const saleKey = (s: VendingWorkspaceData['sales'][number]) =>
          s.txId
            ? `${s.dateIso}|${s.machine}|tx:${s.txId}|${s.productRaw}|${s.qty}|${s.sales}`
            : `${s.dateIso}|${s.timeStr || s.hour}|${s.machine}|${s.productRaw}|${s.qty}|${s.sales}|${s.payment}|${s.status}`;
        const existingSaleKeys = new Set((cur.sales || []).map(saleKey));
        const mergedSales = [...(cur.sales || [])];
        for (const row of remappedIncoming.sales) {
          if (!row || typeof row !== 'object') continue;
          const k = saleKey(row);
          if (!existingSaleKeys.has(k) && mergedSales.length < 10000) {
            existingSaleKeys.add(k);
            mergedSales.push(row);
            salesAdded += 1;
          }
        }

        const purchaseKey = (p: VendingWorkspaceData['filePurchases'][number]) =>
          `${p.source}|${p.dateIso}|${p.supplier}|${p.item}|${p.units}|${p.amount ?? ''}`;
        const existingPurchKeys = new Set((cur.filePurchases || []).map(purchaseKey));
        const mergedPurchases = [...(cur.filePurchases || [])];
        for (const p of remappedIncoming.filePurchases) {
          if (!p || typeof p !== 'object') continue;
          const k = purchaseKey(p);
          if (!existingPurchKeys.has(k) && mergedPurchases.length < 5000) {
            existingPurchKeys.add(k);
            mergedPurchases.push(p);
          }
        }

        nextVending = {
          sales: mergedSales,
          filePurchases: mergedPurchases,
          mappings: { ...remappedIncoming.mappings, ...(cur.mappings || {}) },
          stockEdits: { ...remappedIncoming.stockEdits, ...(cur.stockEdits || {}) },
        };
      }

      db.prepare(
        `INSERT INTO vending_workspaces (id, sales_json, file_purchases_json, mappings_json, stock_edits_json, updated_by_uid, updated_at)
         VALUES ('default', ?, ?, ?, ?, ?, ?)
         ON CONFLICT(id) DO UPDATE SET
           sales_json = excluded.sales_json,
           file_purchases_json = excluded.file_purchases_json,
           mappings_json = excluded.mappings_json,
           stock_edits_json = excluded.stock_edits_json,
           updated_by_uid = excluded.updated_by_uid,
           updated_at = excluded.updated_at`,
      ).run(
        JSON.stringify(nextVending.sales),
        JSON.stringify(nextVending.filePurchases),
        JSON.stringify(nextVending.mappings),
        JSON.stringify(nextVending.stockEdits),
        actor.id,
        nowIso,
      );
    }

    // 5. Historical Archives
    if (Array.isArray(bundle.archives)) {
      const incomingArchives = (bundle.archives as WorkspaceArchiveRecord[]).slice(0, 200);
      if (mode === 'replace') {
        db.prepare('DELETE FROM archives').run();
      }
      const existingRows =
        mode === 'replace'
          ? []
          : (db
              .prepare(
                'SELECT id, label, period_start, period_end, receipts_count, sales_count FROM archives',
              )
              .all() as Array<{
              id: number;
              label: string;
              period_start: string;
              period_end: string;
              receipts_count: number;
              sales_count: number;
            }>);
      const usedArchIds = new Set(existingRows.map((a) => Number(a.id)));
      const archSig = (a: {
        label: string;
        periodStart: string;
        periodEnd: string;
        receiptsCount: number;
        salesCount: number;
      }) => `${a.label}|${a.periodStart}|${a.periodEnd}|${a.receiptsCount}|${a.salesCount}`;
      const existingArchKeys = new Set(
        existingRows.map((a) =>
          archSig({
            label: a.label,
            periodStart: a.period_start,
            periodEnd: a.period_end,
            receiptsCount: Number(a.receipts_count || 0),
            salesCount: Number(a.sales_count || 0),
          }),
        ),
      );
      let maxArchId = existingRows.reduce((m, a) => Math.max(m, Number(a.id) || 0), 0);

      const insertArchStmt = db.prepare(
        `INSERT INTO archives (id, label, period_start, period_end, receipts_count, statements_count, sales_count, receipts_json, statements_json, vending_json, archived_by_uid, archived_by_email, archived_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      );

      for (const ar of incomingArchives) {
        if (!ar || typeof ar !== 'object') continue;
        const label = String(ar.label || '').trim().slice(0, 120);
        const periodStart = String(ar.periodStart || '');
        const periodEnd = String(ar.periodEnd || '');
        const receiptsList = Array.isArray(ar.receipts) ? ar.receipts.slice(0, 1000) : [];
        const statementsList = Array.isArray(ar.statements) ? ar.statements.slice(0, 500) : [];
        const vendingObj =
          ar.vending && typeof ar.vending === 'object' && !Array.isArray(ar.vending)
            ? ar.vending
            : { sales: [], filePurchases: [], mappings: {}, stockEdits: {} };
        const receiptsCount = Number(ar.receiptsCount ?? receiptsList.length);
        const statementsCount = Number(ar.statementsCount ?? statementsList.length);
        const salesCount = Number(ar.salesCount ?? (Array.isArray(vendingObj.sales) ? vendingObj.sales.length : 0));

        const key = archSig({ label, periodStart, periodEnd, receiptsCount, salesCount });
        if (mode === 'merge' && existingArchKeys.has(key)) continue;

        const candId = Math.trunc(Number(ar.id));
        const archId =
          Number.isFinite(candId) && candId >= 1 && !usedArchIds.has(candId) ? candId : ++maxArchId;
        usedArchIds.add(archId);
        if (archId > maxArchId) maxArchId = archId;
        existingArchKeys.add(key);

        insertArchStmt.run(
          archId,
          label || `Archive #${archId}`,
          periodStart,
          periodEnd,
          receiptsCount,
          statementsCount,
          salesCount,
          JSON.stringify(receiptsList),
          JSON.stringify(statementsList),
          JSON.stringify(vendingObj),
          actor.id,
          String(ar.archivedByEmail || actor.username).slice(0, 200),
          typeof ar.archivedAt === 'string' && ar.archivedAt.trim() ? ar.archivedAt.trim() : nowIso,
        );
        archivesAdded += 1;
      }

      const curArchCounter = db.prepare('SELECT val FROM counters WHERE name = ?').get('nextArchiveId') as
        | { val?: number }
        | undefined;
      const nextArchVal = Math.max(
        mode === 'replace' ? 1 : Number(curArchCounter?.val || 1),
        maxArchId + 1,
      );
      db.prepare(
        `INSERT INTO counters (name, val) VALUES ('nextArchiveId', ?)
         ON CONFLICT(name) DO UPDATE SET val = excluded.val`,
      ).run(nextArchVal);
    }

    // 6. Settings, Roles, Report Preferences & Remarks (when requested)
    if (includeSettings) {
      let nextCfg = getLocalConfig();
      if (bundle.config && typeof bundle.config === 'object' && !Array.isArray(bundle.config)) {
        nextCfg = sanitizeConfig(bundle.config as Partial<AppConfig>);
        upsertSettingTx('config', nextCfg);
      }

      const pubExisting = readSettingJson<{ logoSrc?: string }>('public');
      let nextLogo = typeof pubExisting?.logoSrc === 'string' ? pubExisting.logoSrc : '';
      if (typeof bundle.logoSrc === 'string') {
        const cleanLogo = bundle.logoSrc.trim();
        if (
          cleanLogo === '' ||
          (cleanLogo.startsWith('data:image/') && cleanLogo.length <= 240_000)
        ) {
          nextLogo = cleanLogo;
        }
      }
      upsertSettingTx('public', {
        appName: nextCfg.appName,
        theme: nextCfg.theme,
        themeEnabled: nextCfg.themeEnabled,
        accentTheme: nextCfg.accentTheme,
        envLabel: nextCfg.envLabel,
        logoSrc: nextLogo,
      });

      if (bundle.rbac && typeof bundle.rbac === 'object' && !Array.isArray(bundle.rbac)) {
        const rawMatrix = ((bundle.rbac as { matrix?: unknown }).matrix || bundle.rbac) as Partial<RbacMatrix>;
        const nextRbac: RbacMatrix = structuredClone(DEFAULT_RBAC);
        (Object.keys(DEFAULT_RBAC) as RoleId[]).forEach((role) => {
          if (rawMatrix[role] && typeof rawMatrix[role] === 'object') {
            nextRbac[role] = { ...DEFAULT_RBAC[role], ...rawMatrix[role] };
          }
        });
        (Object.keys(DEFAULT_RBAC.superadmin) as PermissionId[]).forEach((p) => {
          nextRbac.superadmin[p] = true;
        });
        upsertSettingTx('rbac', { matrix: nextRbac });
      }

      if (bundle.raci && typeof bundle.raci === 'object' && !Array.isArray(bundle.raci)) {
        const rawMatrix = ((bundle.raci as { matrix?: unknown }).matrix || bundle.raci) as Partial<RaciMatrix>;
        const nextRaci: RaciMatrix = structuredClone(DEFAULT_RACI);
        const validCodes = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
        (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
          const row = rawMatrix[modId];
          if (row && typeof row === 'object') {
            (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
              const v = row[role];
              if (v && validCodes.has(v)) nextRaci[modId][role] = v;
            });
          }
          nextRaci[modId].superadmin = 'A';
        });
        upsertSettingTx('raci', { matrix: nextRaci });
      }

      if (bundle.reportPrefs && typeof bundle.reportPrefs === 'object' && !Array.isArray(bundle.reportPrefs)) {
        const cleanIn = sanitizeReportPrefs(bundle.reportPrefs);
        if (mode === 'replace') {
          upsertSettingTx('report_prefs', cleanIn);
        } else {
          const curPrefs = sanitizeReportPrefs(readSettingJson('report_prefs') || {});
          const seenRule = new Set(
            curPrefs.keywordRules.map((r) => `${r.keyword.toUpperCase()}|${r.subCategory}`),
          );
          const mergedRules = [...curPrefs.keywordRules];
          for (const rule of cleanIn.keywordRules) {
            const k = `${rule.keyword.toUpperCase()}|${rule.subCategory}`;
            if (!seenRule.has(k) && mergedRules.length < 500) {
              seenRule.add(k);
              mergedRules.push(rule);
            }
          }
          const curCapex = Array.isArray(curPrefs.capexItems) ? curPrefs.capexItems : [];
          const seenCapex = new Set(curCapex.map((c) => c.id));
          const mergedCapex = [...curCapex];
          for (const item of cleanIn.capexItems || []) {
            if (!seenCapex.has(item.id) && mergedCapex.length < 500) {
              seenCapex.add(item.id);
              mergedCapex.push(item);
            }
          }
          upsertSettingTx('report_prefs', {
            productOverrides: { ...cleanIn.productOverrides, ...curPrefs.productOverrides },
            keywordRules: mergedRules,
            monthlyExpenses: { ...cleanIn.monthlyExpenses, ...curPrefs.monthlyExpenses },
            capexItems: mergedCapex,
          });
        }
      }

      const rawRemarks = Array.isArray(bundle.remarks)
        ? bundle.remarks
        : bundle.remarks &&
            typeof bundle.remarks === 'object' &&
            Array.isArray((bundle.remarks as { items?: unknown }).items)
          ? (bundle.remarks as { items: unknown[] }).items
          : null;
      if (rawRemarks) {
        const cleanRemarks = sanitizeRemarksList(rawRemarks);
        if (mode === 'replace') {
          upsertSettingTx('remarks', { items: cleanRemarks });
        } else {
          const curDoc = readSettingJson<{ items?: unknown }>('remarks');
          const curRemarks = curDoc && Array.isArray(curDoc.items) ? sanitizeRemarksList(curDoc.items) : [];
          const seenIds = new Set(curRemarks.map((r) => r.id));
          const mergedRemarks = [...curRemarks];
          for (const item of cleanRemarks) {
            if (!seenIds.has(item.id) && mergedRemarks.length < 500) {
              seenIds.add(item.id);
              mergedRemarks.push(item);
            }
          }
          upsertSettingTx('remarks', { items: mergedRemarks });
        }
      }

      if (Array.isArray(bundle.dismissedLegacyKeys)) {
        const incomingKeys = (bundle.dismissedLegacyKeys as unknown[])
          .map((k) => String(k || '').trim().toUpperCase().slice(0, 200))
          .filter(Boolean);
        const curDoc = readSettingJson<{ keys?: unknown }>('legacy_dismissed');
        const curKeys =
          mode === 'merge' && Array.isArray(curDoc?.keys)
            ? curDoc.keys.map((k) => String(k || '').trim().toUpperCase().slice(0, 200)).filter(Boolean)
            : [];
        const mergedKeys = Array.from(new Set([...curKeys, ...incomingKeys])).slice(0, 2000);
        upsertSettingTx('legacy_dismissed', { keys: mergedKeys });
      }
    }

    db.exec('COMMIT');
  } catch (err) {
    try {
      db.exec('ROLLBACK');
    } catch {
      // ignore
    }
    throw err;
  }

  const summary = {
    productsAdded,
    productsUpdated,
    receiptsAdded,
    statementsAdded,
    salesAdded,
    archivesAdded,
  };
  const auditEntry = recordLocalAudit(
    actor,
    'DATA',
    mode === 'replace'
      ? `Replaced local workspace from ${sourceLabel}`
      : `Merged data into local workspace from ${sourceLabel}`,
    `+${productsAdded} products (${productsUpdated} updated), +${receiptsAdded} receipts, +${statementsAdded} statements, +${salesAdded} sales, +${archivesAdded} archives`,
    mode === 'replace' ? 'WARNING' : 'SUCCESS',
  );

  return {
    ok: true,
    mode,
    summary,
    auditEntry,
  };
}


