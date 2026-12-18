import {
  collection,
  deleteDoc,
  doc,
  FieldValue,
  getDoc,
  getDocs,
  limit,
  orderBy,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import { signInWithPopup, signOut } from 'firebase/auth';
import { auth, db, googleAuthProvider, handleFirestoreError, OperationType } from '../lib/firebase';
import { stripUndefined } from '../lib/firestoreSanitize';
import {
  getLocalAuthToken,
  isLocalMode,
  localFetch,
  setLocalAuthToken,
  type RuntimeInfo,
} from './runtimeMode';
import {
  DEFAULT_CONFIG,
  DEFAULT_RACI,
  DEFAULT_RBAC,
  ROLE_LABELS,
} from './rbacDefaults';
import { buildCarryForwardVendingState } from './stockCore';
import { lsGet, lsSet } from './storage';
import { DEFAULT_WORKSPACE_REMARKS } from './remarksDefaults';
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
  ProductCategoryGroup,
  ProductSubCategory,
  PermissionId,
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
} from '../types/app';

export interface ConnectionGuideInfo {
  projectId: string;
  region: string;
  instanceName: string;
  instanceConnectionName: string;
  databaseName: string;
  appUser: string;
}

export interface WorkspaceBootstrap {
  me: UserAccount;
  config: AppConfig;
  rbac: RbacMatrix;
  raci: RaciMatrix;
  logoSrc: string;
  reportPrefs: ReportVendingPrefs;
  remarks: WorkspaceRemarkItem[];
  dismissedLegacyKeys?: string[];
  users: UserAccount[];
  audit: AuditEntry[];
  receipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>>;
  statements: BankStatementResult[];
  vending: VendingWorkspaceData;
  archives: WorkspaceArchiveRecord[];
  products: CatalogProduct[];
  connectionGuide: ConnectionGuideInfo | null;
}

export interface PublicWorkspaceAppearance {
  appName: string;
  theme: ThemeMode;
  themeEnabled: boolean;
  accentTheme: AccentTheme;
  envLabel: string;
  logoSrc: string;
}

const PUBLIC_APPEARANCE_LS_KEY = 'oh_public_appearance_v1';
const BOOTSTRAP_ADMIN_EMAIL = 'komasputramedia@gmail.com';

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

function groupForSubCategory(subCategory: ProductSubCategory): ProductCategoryGroup {
  if (DRINK_SUBCATEGORY_SET.has(subCategory)) return 'Drink';
  if (FOOD_SUBCATEGORY_SET.has(subCategory)) return 'Food & Snacks';
  return 'Other';
}

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function toOptionalIsoString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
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

function receiptDocId(id: number): string {
  const n = Math.trunc(Number(id));
  if (Number.isFinite(n) && n >= 0) return `rc_${n}`;
  return `rc_${Math.abs(n || Date.now())}`;
}

function requireSignedInUser() {
  const user = auth.currentUser;
  if (!user) throw new Error('Not signed in.');
  return user;
}

function cachePublicAppearance(app: PublicWorkspaceAppearance): void {
  try {
    lsSet(PUBLIC_APPEARANCE_LS_KEY, JSON.stringify(app));
  } catch {
    // ignore storage quota errors
  }
}

export async function fetchRuntimeInfo(): Promise<RuntimeInfo> {
  const res = await fetch('/api/runtime');
  if (!res.ok) {
    throw new Error('Could not reach local backend runtime.');
  }
  return (await res.json()) as RuntimeInfo;
}

export async function fetchLocalStatus(): Promise<{
  initialized: boolean;
  dbPath: string;
  aiConfigured: boolean;
}> {
  return localFetch('/api/local/status');
}

export async function localSetupAdmin(input: {
  username: string;
  name: string;
  password: string;
}): Promise<{ token: string; user: UserAccount }> {
  const res = await localFetch<{ token: string; user: UserAccount }>('/api/local/auth/setup', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setLocalAuthToken(res.token);
  return res;
}

export async function localLogin(input: {
  username: string;
  password: string;
}): Promise<{ token: string; user: UserAccount }> {
  const res = await localFetch<{ token: string; user: UserAccount }>('/api/local/auth/login', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setLocalAuthToken(res.token);
  return res;
}

export async function localRegister(input: {
  username: string;
  name: string;
  password: string;
}): Promise<{ token: string; user: UserAccount }> {
  const res = await localFetch<{ token: string; user: UserAccount }>('/api/local/auth/register', {
    method: 'POST',
    body: JSON.stringify(input),
  });
  setLocalAuthToken(res.token);
  return res;
}

export async function localLogout(): Promise<void> {
  try {
    await localFetch('/api/local/auth/logout', { method: 'POST' });
  } catch {
    // ignore logout errors
  } finally {
    setLocalAuthToken(null);
  }
}

export async function createLocalUser(input: {
  username: string;
  name: string;
  role: RoleId;
  password: string;
}): Promise<{ user: UserAccount; auditEntry: AuditEntry }> {
  return localFetch('/api/local/users', {
    method: 'POST',
    body: JSON.stringify(input),
  });
}

export async function resetLocalUserPassword(
  uid: string,
  username: string,
  password: string,
): Promise<{ user: UserAccount; auditEntry: AuditEntry }> {
  return localFetch(`/api/local/users/${encodeURIComponent(uid)}`, {
    method: 'PATCH',
    body: JSON.stringify({
      password,
      action: 'Password reset by admin',
      detail: `Reset local password for ${username}`,
      status: 'WARNING',
    }),
  });
}

export async function changeLocalOwnPassword(
  currentPassword: string,
  newPassword: string,
): Promise<{ auditEntry: AuditEntry }> {
  return localFetch('/api/local/auth/change-password', {
    method: 'POST',
    body: JSON.stringify({ currentPassword, newPassword }),
  });
}

export async function fetchLocalBackupJson(): Promise<Record<string, unknown>> {
  return localFetch('/api/local/backup/export');
}

export interface LocalTransferImportResult {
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

export async function downloadLocalSqliteDb(): Promise<{ filename: string; blob: Blob }> {
  const headers = new Headers();
  const token = getLocalAuthToken();
  if (token) {
    headers.set('Authorization', `Bearer ${token}`);
  }
  const res = await fetch('/api/local/backup/sqlite', { headers });
  if (!res.ok) {
    let msg = `Failed to download SQLite database (${res.status}).`;
    try {
      const body = (await res.json()) as { error?: string };
      if (body?.error) msg = body.error;
    } catch {
      // ignore non-json error body
    }
    throw new Error(msg);
  }
  const disp = res.headers.get('Content-Disposition') || '';
  const match = disp.match(/filename="?([^";\n]+)"?/i);
  const filename = match?.[1] || `workspace-${new Date().toISOString().slice(0, 10)}.db`;
  return { filename, blob: await res.blob() };
}

export async function importLocalTransferBundle(
  bundle: unknown,
  mode: 'merge' | 'replace',
  includeSettings = true,
): Promise<LocalTransferImportResult> {
  return localFetch('/api/local/backup/import', {
    method: 'POST',
    body: JSON.stringify({ bundle, mode, includeSettings }),
  });
}

export async function pullLocalSyncBundle(
  bundle: unknown,
  mode: 'merge' | 'replace',
  includeSettings = true,
): Promise<LocalTransferImportResult> {
  return localFetch('/api/local/sync/pull', {
    method: 'POST',
    body: JSON.stringify({ bundle, mode, includeSettings }),
  });
}

export async function fetchPublicAppearance(): Promise<PublicWorkspaceAppearance | null> {
  if (isLocalMode()) {
    try {
      return await localFetch<PublicWorkspaceAppearance>('/api/local/public');
    } catch {
      // fall through to local cache
    }
  }
  try {
    const raw = lsGet(PUBLIC_APPEARANCE_LS_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PublicWorkspaceAppearance>;
    return {
      appName: parsed.appName || DEFAULT_CONFIG.appName,
      theme: parsed.theme || DEFAULT_CONFIG.theme,
      themeEnabled: parsed.themeEnabled ?? DEFAULT_CONFIG.themeEnabled,
      accentTheme: parsed.accentTheme || DEFAULT_CONFIG.accentTheme,
      envLabel: parsed.envLabel || '',
      logoSrc: parsed.logoSrc || '',
    };
  } catch {
    return null;
  }
}

function sanitizeConfig(rawConfig: Partial<AppConfig> | undefined): AppConfig {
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
    minPwLen: Math.trunc(Number(merged.minPwLen) || DEFAULT_CONFIG.minPwLen),
    auditCap: Math.max(100, Math.min(5000, Math.trunc(Number(merged.auditCap) || DEFAULT_CONFIG.auditCap))),
    logExports: merged.logExports !== false,
    logDenied: merged.logDenied !== false,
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

function docToUserAccount(data: Record<string, unknown>): UserAccount {
  return {
    id: String(data.uid || ''),
    username: String(data.email || ''),
    name: String(data.name || ''),
    role: (data.role || 'guest') as RoleId,
    active: data.active !== false,
    lastLogin: toOptionalIsoString(data.lastLogin),
    createdAt: toIsoString(data.createdAt),
  };
}

function docToCatalogProduct(data: Record<string, unknown>): CatalogProduct {
  return {
    id: Number(data.id),
    name: String(data.name || ''),
    sizeLabel: String(data.sizeLabel || 'Standard'),
    brand: String(data.brand || ''),
    categoryGroup: (data.categoryGroup || 'Other') as ProductCategoryGroup,
    subCategory: (data.subCategory || 'Uncategorized') as ProductSubCategory,
    defaultPack: data.defaultPack != null ? Number(data.defaultPack) : null,
    barcode: String(data.barcode || ''),
    supplierAliases: Array.isArray(data.supplierAliases)
      ? (data.supplierAliases as string[]).map((s) => String(s || '').trim()).filter(Boolean)
      : [],
    vendingAliases: Array.isArray(data.vendingAliases)
      ? (data.vendingAliases as string[]).map((s) => String(s || '').trim()).filter(Boolean)
      : [],
    active: data.active !== false,
    notes: String(data.notes || ''),
    createdAt: toIsoString(data.createdAt),
    updatedAt: toIsoString(data.updatedAt),
  };
}

function hydrateStatement(data: Record<string, unknown>): BankStatementResult {
  const meta = (data.meta || {}) as BankStatementResult['meta'];
  const rawTxns = Array.isArray(data.txns) ? (data.txns as Array<Record<string, unknown>>) : [];
  const txns = rawTxns.map((t) => ({
    ...t,
    date: new Date(String(t.date || '')),
  })) as BankStatementResult['txns'];
  return {
    sig: String(data.sig || ''),
    bank: String(data.bank || ''),
    name: String(data.name || ''),
    created: data.createdIso
      ? new Date(String(data.createdIso))
      : data.created
        ? new Date(String(data.created))
        : null,
    createdSource: String(data.createdSource || ''),
    meta: {
      ...meta,
      printedDate: meta?.printedDate ? new Date(String(meta.printedDate)) : null,
    },
    txns,
    validation: (data.validation || {}) as BankStatementResult['validation'],
    carry: (data.carry as BankStatementResult['carry']) || null,
  };
}

function serializeStatement(r: BankStatementResult) {
  return stripUndefined({
    sig: String(r.sig || ''),
    bank: String(r.bank || '').slice(0, 80),
    name: String(r.name || '').slice(0, 200),
    createdIso: r.created ? new Date(r.created).toISOString() : null,
    createdSource: String(r.createdSource || '').slice(0, 120),
    meta: {
      ...(r.meta || {}),
      printedDate: r.meta?.printedDate ? new Date(r.meta.printedDate).toISOString() : null,
    },
    txns: (r.txns || []).slice(0, 5000).map((t) => ({
      ...t,
      date: t.date instanceof Date ? t.date.toISOString() : new Date(String(t.date)).toISOString(),
    })),
    validation: r.validation || {},
    carry: r.carry || null,
  });
}

function serializeReceipt(r: ReceiptRecord) {
  const thumb = typeof r.thumb === 'string' && r.thumb.length < 340_000 ? r.thumb : '';
  return stripUndefined({
    clientId: Math.trunc(Number(r.id) || 0),
    sig: String(r.sig || `manual_${r.id}`).slice(0, 200),
    name: String(r.name || '').slice(0, 200),
    status: String(r.status || 'done'),
    error: String(r.error || '').slice(0, 400),
    header: r.d || {},
    items: (Array.isArray(r.items) ? r.items : []).slice(0, 500),
    thumb,
  });
}

// Track last known user role label for audit logs
let currentActorRoleLabel = ROLE_LABELS.guest;

async function ensureCurrentUserProfile(): Promise<UserAccount> {
  const fbUser = requireSignedInUser();
  const userPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  const email = (fbUser.email || `${fbUser.uid}@user.local`).slice(0, 200);
  const cleanName = (fbUser.displayName || email.split('@')[0] || 'Workspace User').slice(0, 160);

  if (snap.exists()) {
    const data = snap.data();
    if (data.active === false) {
      throw new Error('This account has been disabled by an administrator.');
    }
    try {
      await updateDoc(userRef, {
        email,
        name: String(data.name || cleanName).slice(0, 160),
        lastLogin: serverTimestamp(),
      });
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, userPath);
    }
    const account = docToUserAccount({
      ...data,
      email,
      lastLogin: new Date().toISOString(),
    });
    currentActorRoleLabel = ROLE_LABELS[account.role] || account.role;
    return account;
  }

  const assignedRole: RoleId =
    fbUser.email === BOOTSTRAP_ADMIN_EMAIL && fbUser.emailVerified ? 'superadmin' : 'guest';

  try {
    await setDoc(userRef, {
      uid: fbUser.uid,
      email,
      name: cleanName,
      role: assignedRole,
      active: true,
      lastLogin: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  const nowIso = new Date().toISOString();
  currentActorRoleLabel = ROLE_LABELS[assignedRole] || assignedRole;
  return {
    id: fbUser.uid,
    username: email,
    name: cleanName,
    role: assignedRole,
    active: true,
    lastLogin: nowIso,
    createdAt: nowIso,
  };
}

async function safeGetSettingDoc(id: string): Promise<Record<string, unknown> | null> {
  const path = `settings/${id}`;
  try {
    const snap = await getDoc(doc(db, 'settings', id));
    return snap.exists() ? (snap.data() as Record<string, unknown>) : null;
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

async function listReceiptsFromFirestore(): Promise<Array<Omit<ReceiptRecord, 'blobs' | 'full'>>> {
  const path = 'receipts';
  try {
    const q = query(collection(db, path), orderBy('clientId', 'asc'), limit(1000));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const r = d.data();
      return {
        id: Number(r.clientId),
        name: String(r.name || ''),
        sig: String(r.sig || ''),
        status: (r.status || 'done') as ReceiptRecord['status'],
        error: String(r.error || ''),
        thumb: String(r.thumb || ''),
        d: (r.header || {}) as ReceiptRecord['d'],
        items: (Array.isArray(r.items) ? r.items : []) as ReceiptRecord['items'],
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function listStatementsFromFirestore(): Promise<BankStatementResult[]> {
  const path = 'statements';
  try {
    const q = query(collection(db, path), limit(500));
    const snap = await getDocs(q);
    return snap.docs.map((d) => hydrateStatement(d.data()));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

async function getVendingFromFirestore(): Promise<VendingWorkspaceData> {
  const path = 'vending/default';
  try {
    const snap = await getDoc(doc(db, 'vending', 'default'));
    if (!snap.exists()) {
      return { sales: [], filePurchases: [], mappings: {}, stockEdits: {} };
    }
    const row = snap.data();
    return {
      sales: Array.isArray(row.sales) ? (row.sales as VendingWorkspaceData['sales']) : [],
      filePurchases: Array.isArray(row.filePurchases)
        ? (row.filePurchases as VendingWorkspaceData['filePurchases'])
        : [],
      mappings:
        row.mappings && typeof row.mappings === 'object' && !Array.isArray(row.mappings)
          ? (row.mappings as VendingWorkspaceData['mappings'])
          : {},
      stockEdits:
        row.stockEdits && typeof row.stockEdits === 'object' && !Array.isArray(row.stockEdits)
          ? (row.stockEdits as VendingWorkspaceData['stockEdits'])
          : {},
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, path);
  }
}

async function listArchivesFromFirestore(): Promise<WorkspaceArchiveRecord[]> {
  const path = 'archives';
  try {
    const q = query(collection(db, path), orderBy('id', 'desc'), limit(200));
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const row = d.data();
      const rawStatements = Array.isArray(row.statements) ? row.statements : [];
      return {
        id: Number(row.id),
        label: String(row.label || ''),
        periodStart: String(row.periodStart || ''),
        periodEnd: String(row.periodEnd || ''),
        receiptsCount: Number(row.receiptsCount || 0),
        statementsCount: Number(row.statementsCount || 0),
        salesCount: Number(row.salesCount || 0),
        receipts: Array.isArray(row.receipts)
          ? (row.receipts as Array<Omit<ReceiptRecord, 'blobs' | 'full'>>)
          : [],
        statements: rawStatements.map((st) => hydrateStatement(st as Record<string, unknown>)),
        vending:
          row.vending && typeof row.vending === 'object' && !Array.isArray(row.vending)
            ? (row.vending as VendingWorkspaceData)
            : { sales: [], filePurchases: [], mappings: {}, stockEdits: {} },
        archivedByEmail: String(row.archivedByEmail || ''),
        archivedAt: toIsoString(row.archivedAt),
      };
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchCatalogProducts(): Promise<CatalogProduct[]> {
  if (isLocalMode()) {
    const res = await localFetch<{ products: CatalogProduct[] }>('/api/local/products');
    return res.products || [];
  }
  const path = 'products';
  try {
    const q = query(collection(db, path), limit(5000));
    const snap = await getDocs(q);
    return snap.docs
      .map((d) => docToCatalogProduct(d.data()))
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) ||
          a.sizeLabel.localeCompare(b.sizeLabel) ||
          a.id - b.id,
      );
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function fetchWorkspaceBootstrap(): Promise<WorkspaceBootstrap> {
  if (isLocalMode()) {
    const raw = await localFetch<WorkspaceBootstrap>('/api/local/bootstrap');
    const statements = (raw.statements || []).map((st) =>
      hydrateStatement(st as unknown as Record<string, unknown>),
    );
    const archives = (raw.archives || []).map((a) => ({
      ...a,
      statements: (a.statements || []).map((st) =>
        hydrateStatement(st as unknown as Record<string, unknown>),
      ),
    }));
    cachePublicAppearance({
      appName: raw.config.appName,
      theme: raw.config.theme,
      themeEnabled: raw.config.themeEnabled,
      accentTheme: raw.config.accentTheme,
      envLabel: raw.config.envLabel,
      logoSrc: raw.logoSrc || '',
    });
    return {
      ...raw,
      statements,
      archives,
    };
  }
  const me = await ensureCurrentUserProfile();

  const [cfgDoc, rbacDoc, raciDoc, pubDoc, prefsDoc, legacyDoc, remarksDoc] = await Promise.all([
    safeGetSettingDoc('config'),
    safeGetSettingDoc('rbac'),
    safeGetSettingDoc('raci'),
    safeGetSettingDoc('public'),
    safeGetSettingDoc('report_prefs'),
    safeGetSettingDoc('legacy_dismissed'),
    safeGetSettingDoc('remarks'),
  ]);

  const config = sanitizeConfig(cfgDoc as Partial<AppConfig> | undefined);

  const storedRbac = ((rbacDoc?.matrix as Partial<RbacMatrix> | undefined) || {});
  const rbac: RbacMatrix = structuredClone(DEFAULT_RBAC);
  (Object.keys(DEFAULT_RBAC) as RoleId[]).forEach((role) => {
    if (storedRbac[role]) {
      rbac[role] = { ...DEFAULT_RBAC[role], ...storedRbac[role] };
    }
  });
  (Object.keys(DEFAULT_RBAC.superadmin) as Array<keyof typeof DEFAULT_RBAC.superadmin>).forEach((p) => {
    rbac.superadmin[p] = true;
  });

  const storedRaci = ((raciDoc?.matrix as Partial<RaciMatrix> | undefined) || {});
  const raci: RaciMatrix = structuredClone(DEFAULT_RACI);
  const validRaci = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
  (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
    const row = storedRaci[modId];
    if (row && typeof row === 'object') {
      (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
        const val = row[role];
        if (val && validRaci.has(val)) {
          raci[modId][role] = val;
        }
      });
    }
    raci[modId].superadmin = 'A';
  });

  const logoSrc = typeof pubDoc?.logoSrc === 'string' ? pubDoc.logoSrc : '';
  const reportPrefs = sanitizeReportPrefs(prefsDoc || {});
  const remarks = remarksDoc && Array.isArray(remarksDoc.items)
    ? sanitizeRemarksList(remarksDoc.items)
    : DEFAULT_WORKSPACE_REMARKS;
  const dismissedLegacyKeys: string[] = Array.isArray(legacyDoc?.keys)
    ? Array.from(
        new Set(
          (legacyDoc.keys as unknown[])
            .map((k) => String(k || '').trim().toUpperCase())
            .filter(Boolean),
        ),
      ).slice(0, 2000)
    : [];

  cachePublicAppearance({
    appName: config.appName,
    theme: config.theme,
    themeEnabled: config.themeEnabled,
    accentTheme: config.accentTheme,
    envLabel: config.envLabel,
    logoSrc,
  });

  const perms = rbac[me.role] || DEFAULT_RBAC.guest;
  const canLoadCatalog = Boolean(
    perms['tab.products'] ||
      perms['tab.receipts'] ||
      perms['tab.vending'] ||
      perms['tab.stock'] ||
      perms['tab.reports'],
  );

  const [users, audit, receipts, statements, vending, archives, products] = await Promise.all([
    perms['act.manageUsers']
      ? (async () => {
          try {
            const snap = await getDocs(query(collection(db, 'users'), limit(500)));
            return snap.docs.map((d) => docToUserAccount(d.data()));
          } catch (err) {
            handleFirestoreError(err, OperationType.LIST, 'users');
          }
        })()
      : Promise.resolve([]),
    perms['act.viewAudit']
      ? (async () => {
          try {
            const snap = await getDocs(
              query(
                collection(db, 'audit_logs'),
                orderBy('createdAt', 'desc'),
                limit(config.auditCap || 500),
              ),
            );
            return snap.docs.map((d) => {
              const r = d.data();
              return {
                id: d.id,
                ts: toIsoString(r.createdAt),
                user: String(r.userEmail || ''),
                role: String(r.role || ''),
                category: (r.category || 'DATA') as AuditCategory,
                action: String(r.action || ''),
                status: (r.status || 'SUCCESS') as AuditStatus,
                detail: String(r.detail || ''),
              };
            });
          } catch (err) {
            handleFirestoreError(err, OperationType.LIST, 'audit_logs');
          }
        })()
      : Promise.resolve([]),
    perms['tab.receipts'] ||
    perms['tab.vending'] ||
    perms['tab.stock'] ||
    perms['tab.match'] ||
    perms['tab.reports']
      ? listReceiptsFromFirestore()
      : Promise.resolve([]),
    perms['tab.statements'] || perms['tab.match'] || perms['tab.reports']
      ? listStatementsFromFirestore()
      : Promise.resolve([]),
    perms['tab.vending'] || perms['tab.stock'] || perms['tab.reports']
      ? getVendingFromFirestore()
      : Promise.resolve({ sales: [], filePurchases: [], mappings: {}, stockEdits: {} }),
    perms['tab.reports'] ||
    perms['tab.receipts'] ||
    perms['tab.statements'] ||
    perms['tab.vending'] ||
    perms['tab.stock'] ||
    perms['tab.products']
      ? listArchivesFromFirestore()
      : Promise.resolve([]),
    canLoadCatalog ? fetchCatalogProducts() : Promise.resolve([]),
  ]);

  recordCloudAudit(
    'AUTH',
    me.role === 'guest' ? 'Guest signed in (pending approval)' : 'User signed in',
    `Signed in as ${me.username} (${ROLE_LABELS[me.role] || me.role})`,
    'SUCCESS',
  ).catch(() => {});

  return {
    me,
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

export async function recordCloudAudit(
  category: AuditCategory,
  action: string,
  detail: string,
  status: AuditStatus = 'SUCCESS',
): Promise<{ auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/audit', {
      method: 'POST',
      body: JSON.stringify({ category, action, detail, status }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || `${user.uid}@user.local`).slice(0, 200);
  const cleanAction = String(action || '').trim().slice(0, 160) || 'Event';
  const cleanDetail = String(detail || '').trim().slice(0, 500);
  const roleLabel = String(currentActorRoleLabel || 'User').slice(0, 60);

  const docRef = doc(collection(db, 'audit_logs'));
  try {
    await setDoc(docRef, {
      userUid: user.uid,
      userEmail: email,
      role: roleLabel,
      category,
      action: cleanAction,
      status,
      detail: cleanDetail,
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `audit_logs/${docRef.id}`);
  }

  return {
    auditEntry: {
      id: docRef.id,
      ts: new Date().toISOString(),
      user: email,
      role: roleLabel,
      category,
      action: cleanAction,
      status,
      detail: cleanDetail,
    },
  };
}

export async function clearCloudAudit(): Promise<{ auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/audit', { method: 'DELETE' });
  }
  const user = requireSignedInUser();
  const path = 'audit_logs';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    for (let i = 0; i < snap.docs.length; i += 400) {
      const batch = writeBatch(db);
      snap.docs.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
      await batch.commit();
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, path);
  }

  return recordCloudAudit(
    'SECURITY',
    'Audit log cleared',
    `Cleared by ${user.email || user.uid}`,
    'WARNING',
  );
}

export async function saveCloudConfig(
  config: AppConfig,
  detail: string,
): Promise<{ config: AppConfig; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    const out = await localFetch<{ config: AppConfig; auditEntry: AuditEntry }>('/api/local/config', {
      method: 'PUT',
      body: JSON.stringify({ config, detail }),
    });
    const pub = await fetchPublicAppearance().catch(() => null);
    cachePublicAppearance({
      appName: out.config.appName,
      theme: out.config.theme,
      themeEnabled: out.config.themeEnabled,
      accentTheme: out.config.accentTheme,
      envLabel: out.config.envLabel,
      logoSrc: pub?.logoSrc || '',
    });
    return out;
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const nextConfig = sanitizeConfig(config);

  try {
    await setDoc(doc(db, 'settings', 'config'), {
      ...nextConfig,
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
    const pubExisting = await safeGetSettingDoc('public');
    const logoSrc = typeof pubExisting?.logoSrc === 'string' ? pubExisting.logoSrc : '';
    await setDoc(doc(db, 'settings', 'public'), {
      appName: nextConfig.appName,
      theme: nextConfig.theme,
      themeEnabled: nextConfig.themeEnabled,
      accentTheme: nextConfig.accentTheme,
      envLabel: nextConfig.envLabel,
      logoSrc,
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
    cachePublicAppearance({
      appName: nextConfig.appName,
      theme: nextConfig.theme,
      themeEnabled: nextConfig.themeEnabled,
      accentTheme: nextConfig.accentTheme,
      envLabel: nextConfig.envLabel,
      logoSrc,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/config');
  }

  const { auditEntry } = await recordCloudAudit(
    'CONFIG',
    'Configuration updated',
    detail || 'Configuration updated',
    'SUCCESS',
  );
  return { config: nextConfig, auditEntry };
}

export async function saveCloudReportPrefs(
  reportPrefs: ReportVendingPrefs,
  detail: string,
): Promise<{ reportPrefs: ReportVendingPrefs; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/report-prefs', {
      method: 'PUT',
      body: JSON.stringify({ reportPrefs, detail }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const sanitized = sanitizeReportPrefs(reportPrefs);

  try {
    await setDoc(doc(db, 'settings', 'report_prefs'), {
      productOverrides: stripUndefined(sanitized.productOverrides),
      keywordRules: stripUndefined(sanitized.keywordRules),
      monthlyExpenses: stripUndefined(sanitized.monthlyExpenses),
      capexItems: stripUndefined(sanitized.capexItems || []),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/report_prefs');
  }

  const { auditEntry } = await recordCloudAudit(
    'CONFIG',
    'Report preferences updated',
    detail || 'Updated report product category rules or monthly operating expenses',
    'SUCCESS',
  );
  return { reportPrefs: sanitized, auditEntry };
}

export async function saveCloudRemarks(
  items: WorkspaceRemarkItem[],
  detail: string,
): Promise<{ remarks: WorkspaceRemarkItem[]; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/remarks', {
      method: 'PUT',
      body: JSON.stringify({ items, detail }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const sanitized = sanitizeRemarksList(items);

  try {
    await setDoc(doc(db, 'settings', 'remarks'), {
      items: stripUndefined(sanitized),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/remarks');
  }

  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Workspace remarks updated',
    detail || `Saved ${sanitized.length} workspace remark(s)`,
    'SUCCESS',
  );
  return { remarks: sanitized, auditEntry };
}

export async function saveCloudLogo(
  dataUrl: string,
): Promise<{ logoSrc: string; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    const out = await localFetch<{ logoSrc: string; auditEntry: AuditEntry }>('/api/local/logo', {
      method: 'PUT',
      body: JSON.stringify({ dataUrl }),
    });
    const pub = await fetchPublicAppearance().catch(() => null);
    if (pub) cachePublicAppearance({ ...pub, logoSrc: out.logoSrc });
    return out;
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const cleanUrl = typeof dataUrl === 'string' ? dataUrl.trim() : '';
  if (cleanUrl && (!cleanUrl.startsWith('data:image/') || cleanUrl.length > 240_000)) {
    throw new Error('Invalid or oversized logo image data URL.');
  }

  try {
    const cfgExisting = sanitizeConfig((await safeGetSettingDoc('config')) as Partial<AppConfig> | undefined);
    await setDoc(doc(db, 'settings', 'public'), {
      appName: cfgExisting.appName,
      theme: cfgExisting.theme,
      themeEnabled: cfgExisting.themeEnabled,
      accentTheme: cfgExisting.accentTheme,
      envLabel: cfgExisting.envLabel,
      logoSrc: cleanUrl,
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
    cachePublicAppearance({
      appName: cfgExisting.appName,
      theme: cfgExisting.theme,
      themeEnabled: cfgExisting.themeEnabled,
      accentTheme: cfgExisting.accentTheme,
      envLabel: cfgExisting.envLabel,
      logoSrc: cleanUrl,
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/public');
  }

  const { auditEntry } = await recordCloudAudit(
    'CONFIG',
    cleanUrl ? 'Workspace logo updated' : 'Workspace logo removed',
    cleanUrl ? 'Logo updated in Admin & Settings' : 'Logo cleared in Admin & Settings',
    'SUCCESS',
  );
  return { logoSrc: cleanUrl, auditEntry };
}

export async function saveCloudRbac(
  rbac: RbacMatrix,
  detail: string,
): Promise<{ rbac: RbacMatrix; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/rbac', {
      method: 'PUT',
      body: JSON.stringify({ rbac, detail }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const nextRbac = structuredClone(rbac);
  nextRbac.superadmin = { ...DEFAULT_RBAC.superadmin };

  try {
    await setDoc(doc(db, 'settings', 'rbac'), {
      matrix: stripUndefined(nextRbac),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/rbac');
  }

  const { auditEntry } = await recordCloudAudit(
    'RBAC',
    'Role permission changed',
    detail || 'Role permission changed',
    'SUCCESS',
  );
  return { rbac: nextRbac, auditEntry };
}

export async function saveCloudRaci(
  raci: RaciMatrix,
  rbac?: RbacMatrix,
  detail?: string,
): Promise<{ raci: RaciMatrix; rbac?: RbacMatrix; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/raci', {
      method: 'PUT',
      body: JSON.stringify({ raci, rbac, detail }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);

  const cleanRaci: RaciMatrix = structuredClone(DEFAULT_RACI);
  const validCodes = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
  (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
    const srcRow = raci[modId];
    if (srcRow && typeof srcRow === 'object') {
      (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
        const v = srcRow[role];
        if (v && validCodes.has(v)) {
          cleanRaci[modId][role] = v;
        }
      });
    }
    cleanRaci[modId].superadmin = 'A';
  });

  let savedRbac: RbacMatrix | undefined;
  try {
    await setDoc(doc(db, 'settings', 'raci'), {
      matrix: stripUndefined(cleanRaci),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
    if (rbac && typeof rbac === 'object') {
      const nextRbac = structuredClone(rbac);
      nextRbac.superadmin = { ...DEFAULT_RBAC.superadmin };
      await setDoc(doc(db, 'settings', 'rbac'), {
        matrix: stripUndefined(nextRbac),
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
      savedRbac = nextRbac;
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/raci');
  }

  const { auditEntry } = await recordCloudAudit(
    'RBAC',
    savedRbac ? 'RACI synced to menu & permissions' : 'RACI matrix updated',
    detail || 'RACI responsibility matrix updated',
    'SUCCESS',
  );
  return { raci: cleanRaci, rbac: savedRbac, auditEntry };
}

export async function updateCloudUser(
  uid: string,
  patch: { role?: RoleId; active?: boolean; action: string; detail: string; status?: AuditStatus },
): Promise<{ user: UserAccount; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch(`/api/local/users/${encodeURIComponent(uid)}`, {
      method: 'PATCH',
      body: JSON.stringify(patch),
    });
  }
  const me = requireSignedInUser();
  if (uid === me.uid) {
    throw new Error('You cannot modify your own role or active state.');
  }

  const userRef = doc(db, 'users', uid);
  const updateFields: Record<string, unknown> = {};
  if (patch.role) updateFields.role = patch.role;
  if (typeof patch.active === 'boolean') updateFields.active = patch.active;

  try {
    await updateDoc(userRef, updateFields);
    const snap = await getDoc(userRef);
    if (!snap.exists()) throw new Error('User not found.');
    const updatedUser = docToUserAccount(snap.data());
    const { auditEntry } = await recordCloudAudit(
      'SECURITY',
      patch.action || 'User updated',
      patch.detail || `${updatedUser.username} updated`,
      patch.status || 'SUCCESS',
    );
    return { user: updatedUser, auditEntry };
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `users/${uid}`);
  }
}

export async function deleteCloudUser(
  uid: string,
  email: string,
): Promise<{ ok: boolean; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch(`/api/local/users/${encodeURIComponent(uid)}`, {
      method: 'DELETE',
    });
  }
  const me = requireSignedInUser();
  if (uid === me.uid) {
    throw new Error('You cannot delete your own account.');
  }

  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `users/${uid}`);
  }

  const { auditEntry } = await recordCloudAudit(
    'SECURITY',
    'User deleted',
    `Removed user ${email || uid}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

export async function syncReceiptsToCloud(
  receipts: ReceiptRecord[],
): Promise<{ ok: boolean; count: number }> {
  if (isLocalMode()) {
    const compact = receipts.map((r) => serializeReceipt(r)).map((p) => ({
      id: p.clientId,
      sig: p.sig,
      name: p.name,
      status: p.status,
      error: p.error,
      d: p.header,
      items: p.items,
      thumb: p.thumb,
    }));
    return localFetch('/api/local/receipts/sync', {
      method: 'PUT',
      body: JSON.stringify({ receipts: compact }),
    });
  }
  const user = requireSignedInUser();
  const path = 'receipts';
  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(1000)));
    const existingById = new Map<string, Record<string, unknown>>();
    existingSnap.docs.forEach((d) => existingById.set(d.id, d.data()));

    const desiredIds = new Set<string>();
    const writes: Array<() => Promise<void>> = [];

    for (const r of receipts) {
      const id = receiptDocId(r.id);
      desiredIds.add(id);
      const payload = serializeReceipt(r);
      const prev = existingById.get(id);

      if (!prev) {
        writes.push(() =>
          setDoc(doc(db, path, id), {
            ...payload,
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      } else {
        const prevNormalized = JSON.stringify({
          clientId: prev.clientId,
          sig: prev.sig,
          name: prev.name,
          status: prev.status,
          error: prev.error,
          header: prev.header,
          items: prev.items,
          thumb: prev.thumb,
        });
        if (prevNormalized !== JSON.stringify(payload)) {
          writes.push(() =>
            updateDoc(doc(db, path, id), {
              ...payload,
              updatedAt: serverTimestamp(),
            }),
          );
        }
      }
    }

    for (const existingId of existingById.keys()) {
      if (!desiredIds.has(existingId)) {
        writes.push(() => deleteDoc(doc(db, path, existingId)));
      }
    }

    for (const op of writes) {
      await op();
    }
    return { ok: true, count: receipts.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncStatementsToCloud(
  statements: BankStatementResult[],
): Promise<{ ok: boolean; count: number }> {
  if (isLocalMode()) {
    return localFetch('/api/local/statements/sync', {
      method: 'PUT',
      body: JSON.stringify({ statements }),
    });
  }
  const user = requireSignedInUser();
  const path = 'statements';
  try {
    const existingSnap = await getDocs(query(collection(db, path), limit(500)));
    const existingById = new Map<string, Record<string, unknown>>();
    existingSnap.docs.forEach((d) => existingById.set(d.id, d.data()));

    const desiredIds = new Set<string>();
    const writes: Array<() => Promise<void>> = [];

    for (const st of statements) {
      const id = statementDocId(st.sig);
      desiredIds.add(id);
      const payload = serializeStatement(st);
      const prev = existingById.get(id);

      if (!prev) {
        writes.push(() =>
          setDoc(doc(db, path, id), {
            ...payload,
            createdByUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          }),
        );
      } else {
        const prevNormalized = JSON.stringify({
          sig: prev.sig,
          bank: prev.bank,
          name: prev.name,
          createdIso: prev.createdIso ?? null,
          createdSource: prev.createdSource,
          meta: prev.meta,
          txns: prev.txns,
          validation: prev.validation,
          carry: prev.carry ?? null,
        });
        if (prevNormalized !== JSON.stringify(payload)) {
          writes.push(() =>
            updateDoc(doc(db, path, id), {
              ...payload,
              updatedAt: serverTimestamp(),
            }),
          );
        }
      }
    }

    for (const existingId of existingById.keys()) {
      if (!desiredIds.has(existingId)) {
        writes.push(() => deleteDoc(doc(db, path, existingId)));
      }
    }

    for (const op of writes) {
      await op();
    }
    return { ok: true, count: statements.length };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

export async function syncVendingToCloud(
  vending: VendingWorkspaceData,
): Promise<{ ok: boolean; count: number }> {
  if (isLocalMode()) {
    return localFetch('/api/local/vending/sync', {
      method: 'PUT',
      body: JSON.stringify({ vending }),
    });
  }
  const user = requireSignedInUser();
  const path = 'vending/default';
  try {
    await setDoc(
      doc(db, 'vending', 'default'),
      stripUndefined({
        sales: (Array.isArray(vending.sales) ? vending.sales : []).slice(0, 10000),
        filePurchases: (Array.isArray(vending.filePurchases) ? vending.filePurchases : []).slice(0, 5000),
        mappings:
          vending.mappings && typeof vending.mappings === 'object' && !Array.isArray(vending.mappings)
            ? vending.mappings
            : {},
        stockEdits:
          vending.stockEdits && typeof vending.stockEdits === 'object' && !Array.isArray(vending.stockEdits)
            ? vending.stockEdits
            : {},
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      }),
    );
    return { ok: true, count: Array.isArray(vending.sales) ? vending.sales.length : 0 };
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, path);
  }
}

async function allocateCounterBlock(
  field: 'nextProductId' | 'nextArchiveId',
  count: number,
  fallbackMin: number,
): Promise<number> {
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
  const counterRef = doc(db, 'settings', 'counters');
  const safeCount = Math.max(1, Math.trunc(Number(count) || 1));
  const safeFallback = Math.max(1, Math.trunc(Number(fallbackMin) || 1));
  try {
    return await runTransaction(db, async (tx) => {
      const snap = await tx.get(counterRef);
      const data = snap.exists() ? snap.data() : {};
      const currentRaw = Number(data[field] || 0);
      const current = Number.isFinite(currentRaw) && currentRaw > 0 ? Math.trunc(currentRaw) : 0;
      const startId = Math.max(safeFallback, current, 1);
      const otherProdRaw = Number(data.nextProductId || 1);
      const otherArchRaw = Number(data.nextArchiveId || 1);
      tx.set(
        counterRef,
        {
          nextProductId:
            field === 'nextProductId'
              ? startId + safeCount
              : Number.isFinite(otherProdRaw) && otherProdRaw >= 1
                ? Math.trunc(otherProdRaw)
                : 1,
          nextArchiveId:
            field === 'nextArchiveId'
              ? startId + safeCount
              : Number.isFinite(otherArchRaw) && otherArchRaw >= 1
                ? Math.trunc(otherArchRaw)
                : 1,
          updatedBy: email,
          updatedAt: serverTimestamp(),
        },
        { merge: true },
      );
      return startId;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/counters');
  }
}

async function allocateCounterId(field: 'nextProductId' | 'nextArchiveId', fallbackMin: number): Promise<number> {
  return allocateCounterBlock(field, 1, fallbackMin);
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
      if (!Number.isNaN(dt.getTime())) {
        dates.push(dt.toISOString().slice(0, 10));
      }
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

export async function archiveWorkspaceInCloud(
  label: string,
  resetActive: boolean,
  carryForwardStock = true,
): Promise<{
  archive: WorkspaceArchiveRecord;
  resetActive: boolean;
  carryForwardStock: boolean;
  nextVending: VendingWorkspaceData;
  carriedSkuCount: number;
  carriedTotalUnits: number;
  auditEntry: AuditEntry;
}> {
  if (isLocalMode()) {
    const res = await localFetch<{
      archive: WorkspaceArchiveRecord;
      resetActive: boolean;
      carryForwardStock: boolean;
      nextVending: VendingWorkspaceData;
      carriedSkuCount: number;
      carriedTotalUnits: number;
      auditEntry: AuditEntry;
    }>('/api/local/workspace/archive', {
      method: 'POST',
      body: JSON.stringify({ label, resetActive, carryForwardStock }),
    });
    return {
      ...res,
      archive: {
        ...res.archive,
        statements: (res.archive.statements || []).map((st) =>
          hydrateStatement(st as unknown as Record<string, unknown>),
        ),
      },
    };
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);

  const [receipts, statements, vending, catalogProducts, existingArchives] = await Promise.all([
    listReceiptsFromFirestore(),
    listStatementsFromFirestore(),
    getVendingFromFirestore(),
    fetchCatalogProducts(),
    listArchivesFromFirestore(),
  ]);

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

  const maxArchiveId = existingArchives.reduce((m, a) => Math.max(m, a.id), 0);
  const archiveId = await allocateCounterId('nextArchiveId', maxArchiveId + 1);

  // Keep archived snapshot within Firestore 1MB limit by stripping large thumbnails if needed
  let archivedReceipts = receipts.map((r) => stripUndefined({ ...r }));
  const serializedStatements = statements.map((s) => serializeStatement(s));
  const roughBytes = JSON.stringify({
    receipts: archivedReceipts,
    statements: serializedStatements,
    vending,
  }).length;
  if (roughBytes > 750_000) {
    archivedReceipts = archivedReceipts.map((r) => ({ ...r, thumb: '' }));
  }

  try {
    await setDoc(
      doc(db, 'archives', String(archiveId)),
      stripUndefined({
        id: archiveId,
        label: cleanLabel,
        periodStart,
        periodEnd,
        receiptsCount: receipts.length,
        statementsCount: statements.length,
        salesCount: vending.sales.length,
        receipts: archivedReceipts.slice(0, 1000),
        statements: serializedStatements.slice(0, 500),
        vending: stripUndefined(vending),
        archivedByUid: user.uid,
        archivedByEmail: email,
        archivedAt: serverTimestamp(),
      }),
    );

    if (resetActive) {
      const [recSnap, stSnap] = await Promise.all([
        getDocs(query(collection(db, 'receipts'), limit(1000))),
        getDocs(query(collection(db, 'statements'), limit(500))),
      ]);
      const allRefs = [...recSnap.docs.map((d) => d.ref), ...stSnap.docs.map((d) => d.ref)];
      for (let i = 0; i < allRefs.length; i += 400) {
        const batch = writeBatch(db);
        allRefs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
        await batch.commit();
      }
      await syncVendingToCloud(carried.vending);
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, `archives/${archiveId}`);
  }

  const carryNote =
    resetActive && carryForwardStock && carried.carriedSkuCount > 0
      ? ` · retained ${carried.carriedSkuCount} SKU(s) (${carried.carriedTotalUnits} units) as opening stock`
      : resetActive && !carryForwardStock
        ? ' · stock cleared (no carry-forward)'
        : '';

  const { auditEntry } = await recordCloudAudit(
    'DATA',
    resetActive
      ? 'Archived batch to cloud & reset workspace'
      : 'Saved workspace snapshot to cloud',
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
      receipts: archivedReceipts,
      statements,
      vending,
      archivedByEmail: email,
      archivedAt: new Date().toISOString(),
    },
    resetActive,
    carryForwardStock,
    nextVending: carried.vending,
    carriedSkuCount: carried.carriedSkuCount,
    carriedTotalUnits: carried.carriedTotalUnits,
    auditEntry,
  };
}

export async function deleteCloudArchive(
  id: number,
): Promise<{ ok: boolean; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch(`/api/local/archives/${encodeURIComponent(String(id))}`, {
      method: 'DELETE',
    });
  }
  const user = requireSignedInUser();
  try {
    await deleteDoc(doc(db, 'archives', String(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `archives/${id}`);
  }
  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Deleted archived batch',
    `Archive #${id} deleted by ${user.email || user.uid}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

export async function resetAllWorkspaceDataInCloud(options: {
  includeArchives: boolean;
}): Promise<{
  ok: boolean;
  summary: {
    deletedReceipts: number;
    deletedStatements: number;
    deletedArchives: number;
  };
  includeArchives: boolean;
  auditEntry: AuditEntry;
}> {
  if (isLocalMode()) {
    return localFetch('/api/local/workspace/reset', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }
  const user = requireSignedInUser();
  try {
    const [recSnap, stSnap, archSnap] = await Promise.all([
      getDocs(query(collection(db, 'receipts'), limit(1000))),
      getDocs(query(collection(db, 'statements'), limit(500))),
      options.includeArchives
        ? getDocs(query(collection(db, 'archives'), limit(500)))
        : Promise.resolve(null),
    ]);

    const refs = [
      ...recSnap.docs.map((d) => d.ref),
      ...stSnap.docs.map((d) => d.ref),
      ...(archSnap ? archSnap.docs.map((d) => d.ref) : []),
    ];
    for (let i = 0; i < refs.length; i += 400) {
      const batch = writeBatch(db);
      refs.slice(i, i + 400).forEach((ref) => batch.delete(ref));
      await batch.commit();
    }

    await syncVendingToCloud({
      sales: [],
      filePurchases: [],
      mappings: {},
      stockEdits: {},
    });

    const summary = {
      deletedReceipts: recSnap.docs.length,
      deletedStatements: stSnap.docs.length,
      deletedArchives: archSnap ? archSnap.docs.length : 0,
    };

    const { auditEntry } = await recordCloudAudit(
      'DATA',
      'Reset all workspace data',
      `Wiped ${summary.deletedReceipts} receipt(s), ${summary.deletedStatements} statement(s), vending sales/stock${
        options.includeArchives ? `, and ${summary.deletedArchives} archived batch(es)` : ' (archives kept)'
      } by ${user.email || user.uid}`,
      'WARNING',
    );

    return {
      ok: true,
      summary,
      includeArchives: options.includeArchives,
      auditEntry,
    };
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, 'workspace');
  }
}

export async function clearWorkspaceMonthInCloud(options: {
  month: string;
  clearReceipts: boolean;
  clearStatements: boolean;
  clearSales: boolean;
}): Promise<{
  ok: boolean;
  month: string;
  summary: {
    deletedReceipts: number;
    deletedStatements: number;
    deletedStatementTxns: number;
    deletedSales: number;
  };
  auditEntry: AuditEntry;
}> {
  if (isLocalMode()) {
    return localFetch('/api/local/workspace/clear-month', {
      method: 'POST',
      body: JSON.stringify(options),
    });
  }
  const user = requireSignedInUser();
  const { month, clearReceipts, clearStatements, clearSales } = options;

  let deletedReceipts = 0;
  let deletedStatements = 0;
  let deletedStatementTxns = 0;
  let deletedSales = 0;

  try {
    if (clearReceipts) {
      const recSnap = await getDocs(query(collection(db, 'receipts'), limit(1000)));
      const toDelete = recSnap.docs.filter((d) => {
        const header = d.data().header as { date?: string } | undefined;
        return String(header?.date || '').trim().slice(0, 7) === month;
      });
      for (let i = 0; i < toDelete.length; i += 400) {
        const batch = writeBatch(db);
        toDelete.slice(i, i + 400).forEach((d) => batch.delete(d.ref));
        await batch.commit();
      }
      deletedReceipts = toDelete.length;
    }

    if (clearStatements) {
      const stSnap = await getDocs(query(collection(db, 'statements'), limit(500)));
      for (const d of stSnap.docs) {
        const st = hydrateStatement(d.data());
        const txns = st.txns || [];
        const kept = txns.filter((t) => {
          const dt = new Date(t.date);
          if (Number.isNaN(dt.getTime())) return true;
          return dt.toISOString().slice(0, 7) !== month;
        });
        const removedHere = txns.length - kept.length;
        if (removedHere > 0) {
          deletedStatementTxns += removedHere;
          if (kept.length === 0) {
            await deleteDoc(d.ref);
            deletedStatements += 1;
          } else {
            const payload = serializeStatement({ ...st, txns: kept });
            await updateDoc(d.ref, {
              ...payload,
              updatedAt: serverTimestamp(),
            });
          }
        }
      }
    }

    if (clearSales) {
      const vending = await getVendingFromFirestore();
      const keptSales = vending.sales.filter(
        (s) => !String(s?.dateIso || '').startsWith(month),
      );
      deletedSales = vending.sales.length - keptSales.length;
      if (deletedSales > 0) {
        await syncVendingToCloud({ ...vending, sales: keptSales });
      }
    }
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'workspace');
  }

  const { auditEntry } = await recordCloudAudit(
    'DATA',
    `Cleared workspace data for ${month}`,
    `Removed ${deletedReceipts} receipt(s), ${deletedStatementTxns} bank txn(s) (${deletedStatements} statement(s)), and ${deletedSales} vending sale row(s) for ${month} by ${user.email || user.uid}`,
    'WARNING',
  );

  return {
    ok: true,
    month,
    summary: {
      deletedReceipts,
      deletedStatements,
      deletedStatementTxns,
      deletedSales,
    },
    auditEntry,
  };
}

// ===== Master Product Catalog Firestore API =====

export async function createCatalogProduct(
  input: CatalogProductInput,
): Promise<{ product: CatalogProduct; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/products', {
      method: 'POST',
      body: JSON.stringify({ input }),
    });
  }
  const user = requireSignedInUser();
  const clean = sanitizeProductInput(input);
  if (!clean.name) throw new Error('Product name is required.');

  const existing = await fetchCatalogProducts();
  const maxId = existing.reduce((m, p) => Math.max(m, p.id), 0);
  const id = await allocateCounterId('nextProductId', maxId + 1);

  try {
    await setDoc(
      doc(db, 'products', String(id)),
      stripUndefined({
        id,
        ...clean,
        updatedByUid: user.uid,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.CREATE, `products/${id}`);
  }

  const nowIso = new Date().toISOString();
  const product: CatalogProduct = {
    id,
    ...clean,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Created catalog product',
    `${product.name} (${product.sizeLabel})${product.brand ? ` · ${product.brand}` : ''}`,
    'SUCCESS',
  );
  return { product, auditEntry };
}

export async function updateCatalogProduct(
  id: number,
  input: CatalogProductInput,
): Promise<{ product: CatalogProduct; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch(`/api/local/products/${encodeURIComponent(String(id))}`, {
      method: 'PATCH',
      body: JSON.stringify({ input }),
    });
  }
  const user = requireSignedInUser();
  const clean = sanitizeProductInput(input);
  if (!clean.name) throw new Error('Product name is required.');

  const prodRef = doc(db, 'products', String(id));
  let createdAt = new Date().toISOString();
  try {
    const existing = await getDoc(prodRef);
    if (!existing.exists()) throw new Error('Catalog product not found.');
    createdAt = toIsoString(existing.data().createdAt);

    await updateDoc(
      prodRef,
      stripUndefined({
        id,
        ...clean,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      }),
    );
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, `products/${id}`);
  }

  const product: CatalogProduct = {
    id,
    ...clean,
    createdAt,
    updatedAt: new Date().toISOString(),
  };
  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Updated catalog product',
    `#${product.id} ${product.name} (${product.sizeLabel})`,
    'SUCCESS',
  );
  return { product, auditEntry };
}

export async function deleteCatalogProduct(
  id: number,
  label: string,
): Promise<{ ok: boolean; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch(`/api/local/products/${encodeURIComponent(String(id))}?label=${encodeURIComponent(label || '')}`, {
      method: 'DELETE',
    });
  }
  const user = requireSignedInUser();
  try {
    await deleteDoc(doc(db, 'products', String(id)));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, `products/${id}`);
  }
  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Deleted catalog product',
    `${label || `#${id}`} deleted by ${user.email || user.uid}`,
    'WARNING',
  );
  return { ok: true, auditEntry };
}

export async function bulkImportCatalogProducts(
  items: CatalogProductInput[],
): Promise<{
  createdCount: number;
  updatedCount: number;
  products: CatalogProduct[];
  auditEntry: AuditEntry;
}> {
  if (isLocalMode()) {
    return localFetch('/api/local/products/bulk', {
      method: 'POST',
      body: JSON.stringify({ items }),
    });
  }
  const user = requireSignedInUser();
  if (!Array.isArray(items) || items.length === 0 || items.length > 500) {
    throw new Error('Provide between 1 and 500 verified products to register.');
  }

  let rawDocs: Array<{ docId: string; data: Record<string, unknown> }> = [];
  try {
    const snap = await getDocs(query(collection(db, 'products'), limit(5000)));
    rawDocs = snap.docs.map((d) => ({ docId: d.id, data: d.data() }));
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }

  const ALLOWED_PRODUCT_DOC_KEYS = new Set([
    'id',
    'name',
    'sizeLabel',
    'brand',
    'categoryGroup',
    'subCategory',
    'defaultPack',
    'barcode',
    'supplierAliases',
    'vendingAliases',
    'active',
    'notes',
    'updatedByUid',
    'createdAt',
    'updatedAt',
  ]);
  const isFirestoreTimestamp = (val: unknown): boolean =>
    val instanceof Timestamp ||
    (Boolean(val) &&
      typeof val === 'object' &&
      typeof (val as { toDate?: unknown }).toDate === 'function');

  const byKey = new Map<string, CatalogProduct>();
  const byBarcode = new Map<string, CatalogProduct>();
  const docIdByProdId = new Map<number, string>();
  const canUpdateInPlaceDocIds = new Set<string>();
  const recreateDocIds = new Set<string>();
  const usedIds = new Set<number>();
  let maxId = 0;

  rawDocs.forEach(({ docId, data }) => {
    const p = docToCatalogProduct(data);
    const docNum = Number(docId);
    if (Number.isInteger(docNum) && docNum >= 1) {
      usedIds.add(docNum);
      if (docNum > maxId) maxId = docNum;
    }
    const rawIntId = Number.isFinite(p.id) ? Math.trunc(p.id) : 0;
    const resolvedId =
      rawIntId >= 1
        ? rawIntId
        : Number.isInteger(docNum) && docNum >= 1
          ? docNum
          : 0;
    if (resolvedId < 1) return;

    p.id = resolvedId;
    usedIds.add(resolvedId);
    if (resolvedId > maxId) maxId = resolvedId;
    docIdByProdId.set(resolvedId, docId);

    const hasValidSchemaForUpdate =
      /^[a-zA-Z0-9_-]{1,128}$/.test(docId) &&
      isFirestoreTimestamp(data.createdAt) &&
      Object.keys(data).every((k) => ALLOWED_PRODUCT_DOC_KEYS.has(k));
    if (hasValidSchemaForUpdate) {
      canUpdateInPlaceDocIds.add(docId);
    }

    byKey.set(`${normProdKey(p.name)}::${normProdKey(p.sizeLabel || 'Standard')}`, p);
    const bc = (p.barcode || '').replace(/\D/g, '');
    if (bc.length >= 6) byBarcode.set(bc, p);
  });

  type PlannedWrite =
    | { kind: 'update'; id: number; docId: string; data: Record<string, unknown> }
    | { kind: 'create'; id: number; docId: string; data: Record<string, unknown> };

  type PendingCreate = {
    clean: Required<CatalogProductInput>;
    key: string;
    bc: string;
  };

  const plannedWrites: PlannedWrite[] = [];
  const updatePlanByDocId = new Map<
    string,
    { kind: 'update' | 'create'; id: number; docId: string; data: Record<string, unknown> }
  >();
  const pendingCreates: PendingCreate[] = [];
  const pendingByKey = new Map<string, PendingCreate>();
  const pendingByBarcode = new Map<string, PendingCreate>();
  let createdCount = 0;
  let updatedCount = 0;

  for (const raw of items) {
    const clean = sanitizeProductInput(raw);
    if (!clean.name) continue;
    const key = `${normProdKey(clean.name)}::${normProdKey(clean.sizeLabel || 'Standard')}`;
    const bc = (clean.barcode || '').replace(/\D/g, '');

    const existingMatch = byKey.get(key) || (bc.length >= 6 ? byBarcode.get(bc) : undefined);

    if (existingMatch && existingMatch.id >= 1) {
      const safeId = Math.trunc(existingMatch.id);
      const targetDocId = docIdByProdId.get(safeId) || String(safeId);
      const nextSup = mergeAliasLists(existingMatch.supplierAliases, clean.supplierAliases || []).slice(0, 100);
      const nextVend = mergeAliasLists(existingMatch.vendingAliases, clean.vendingAliases || []).slice(0, 100);
      const patched = sanitizeProductInput({
        name: existingMatch.name.trim() || clean.name,
        sizeLabel: existingMatch.sizeLabel,
        brand: existingMatch.brand || clean.brand,
        defaultPack: existingMatch.defaultPack ?? clean.defaultPack ?? null,
        barcode: existingMatch.barcode || clean.barcode,
        categoryGroup:
          existingMatch.categoryGroup !== 'Other' ? existingMatch.categoryGroup : clean.categoryGroup,
        subCategory:
          existingMatch.subCategory !== 'Uncategorized' ? existingMatch.subCategory : clean.subCategory,
        supplierAliases: nextSup,
        vendingAliases: nextVend,
        active: existingMatch.active,
        notes: existingMatch.notes || clean.notes,
      });
      const alreadyQueued = updatePlanByDocId.has(targetDocId);
      const inPlaceOk = canUpdateInPlaceDocIds.has(targetDocId);
      if (!inPlaceOk) {
        recreateDocIds.add(targetDocId);
      }
      updatePlanByDocId.set(targetDocId, {
        kind: inPlaceOk ? 'update' : 'create',
        id: safeId,
        docId: targetDocId,
        data: stripUndefined({
          id: safeId,
          ...patched,
          updatedByUid: user.uid,
          ...(inPlaceOk ? {} : { createdAt: serverTimestamp() }),
          updatedAt: serverTimestamp(),
        }),
      });
      const updatedObj: CatalogProduct = {
        ...existingMatch,
        id: safeId,
        ...patched,
        updatedAt: new Date().toISOString(),
      };
      const existingKey = `${normProdKey(existingMatch.name)}::${normProdKey(existingMatch.sizeLabel || 'Standard')}`;
      const existingBc = (existingMatch.barcode || '').replace(/\D/g, '');
      byKey.set(existingKey, updatedObj);
      byKey.set(key, updatedObj);
      if (existingBc.length >= 6) byBarcode.set(existingBc, updatedObj);
      if (bc.length >= 6 && !byBarcode.has(bc)) byBarcode.set(bc, updatedObj);
      if (!alreadyQueued) updatedCount += 1;
      continue;
    }

    const pendingMatch =
      pendingByKey.get(key) || (bc.length >= 6 ? pendingByBarcode.get(bc) : undefined);

    if (pendingMatch) {
      pendingMatch.clean = sanitizeProductInput({
        ...pendingMatch.clean,
        brand: pendingMatch.clean.brand || clean.brand,
        defaultPack: pendingMatch.clean.defaultPack ?? clean.defaultPack ?? null,
        barcode: pendingMatch.clean.barcode || clean.barcode,
        categoryGroup:
          pendingMatch.clean.categoryGroup !== 'Other'
            ? pendingMatch.clean.categoryGroup
            : clean.categoryGroup,
        subCategory:
          pendingMatch.clean.subCategory !== 'Uncategorized'
            ? pendingMatch.clean.subCategory
            : clean.subCategory,
        supplierAliases: mergeAliasLists(
          pendingMatch.clean.supplierAliases,
          clean.supplierAliases || [],
        ).slice(0, 100),
        vendingAliases: mergeAliasLists(
          pendingMatch.clean.vendingAliases,
          clean.vendingAliases || [],
        ).slice(0, 100),
        notes: pendingMatch.clean.notes || clean.notes,
      });
      if (!pendingMatch.bc && bc.length >= 6) {
        pendingMatch.bc = bc;
        pendingByBarcode.set(bc, pendingMatch);
      }
      continue;
    }

    const entry: PendingCreate = { clean, key, bc };
    pendingCreates.push(entry);
    pendingByKey.set(key, entry);
    if (bc.length >= 6) pendingByBarcode.set(bc, entry);
  }

  for (const upd of updatePlanByDocId.values()) {
    plannedWrites.push({
      kind: upd.kind,
      id: upd.id,
      docId: upd.docId,
      data: upd.data,
    });
  }

  if (pendingCreates.length > 0) {
    let nextId = await allocateCounterBlock(
      'nextProductId',
      pendingCreates.length,
      maxId + 1,
    );
    for (const item of pendingCreates) {
      while (usedIds.has(nextId)) {
        nextId += 1;
      }
      const newId = nextId;
      nextId += 1;
      usedIds.add(newId);
      plannedWrites.push({
        kind: 'create',
        id: newId,
        docId: String(newId),
        data: stripUndefined({
          id: newId,
          ...item.clean,
          updatedByUid: user.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        }),
      });
      createdCount += 1;
    }
  }

  if (recreateDocIds.size > 0) {
    try {
      const delIds = [...recreateDocIds];
      for (let i = 0; i < delIds.length; i += 400) {
        const delBatch = writeBatch(db);
        delIds.slice(i, i + 400).forEach((docId) => {
          delBatch.delete(doc(db, 'products', docId));
        });
        await delBatch.commit();
      }
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'products');
    }
  }

  const commitChunkOrPinpoint = async (chunk: PlannedWrite[]): Promise<void> => {
    if (chunk.length === 0) return;
    const batch = writeBatch(db);
    for (const op of chunk) {
      const ref = doc(db, 'products', op.docId);
      if (op.kind === 'update') {
        batch.update(ref, op.data);
      } else {
        batch.set(ref, op.data);
      }
    }
    try {
      await batch.commit();
    } catch (err) {
      if (chunk.length === 1) {
        const single = chunk[0];
        const ref = doc(db, 'products', single.docId);
        if (single.kind === 'update') {
          try {
            await deleteDoc(ref);
            await setDoc(
              ref,
              stripUndefined({
                ...single.data,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
            );
            return;
          } catch (recoveryErr) {
            handleFirestoreError(
              recoveryErr,
              OperationType.UPDATE,
              `products/${single.docId}`,
            );
          }
        }
        if (single.kind === 'create') {
          try {
            const existingSnap = await getDoc(ref);
            if (existingSnap.exists()) {
              const exData = existingSnap.data() || {};
              const hasValidSchema =
                isFirestoreTimestamp(exData.createdAt) &&
                Object.keys(exData).every((k) => ALLOWED_PRODUCT_DOC_KEYS.has(k));
              if (hasValidSchema) {
                const updatePayload = { ...single.data };
                delete updatePayload.createdAt;
                await updateDoc(ref, {
                  ...updatePayload,
                  updatedAt: serverTimestamp(),
                });
                return;
              }
              await deleteDoc(ref);
              await setDoc(ref, {
                ...single.data,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              });
              return;
            }
          } catch (recoveryErr) {
            const baseMsg = err instanceof Error ? err.message : String(err);
            const recMsg = recoveryErr instanceof Error ? recoveryErr.message : String(recoveryErr);
            handleFirestoreError(
              new Error(`${baseMsg} [create-recovery failed: ${recMsg}]`),
              OperationType.CREATE,
              `products/${single.docId}`,
            );
          }
        }
        const diag = {
          idType: typeof single.data.id,
          idVal: single.data.id,
          nameLen: typeof single.data.name === 'string' ? single.data.name.length : -1,
          sizeLen: typeof single.data.sizeLabel === 'string' ? single.data.sizeLabel.length : -1,
          categoryGroup: single.data.categoryGroup,
          subCategory: single.data.subCategory,
          defaultPack: single.data.defaultPack,
          supCount: Array.isArray(single.data.supplierAliases)
            ? single.data.supplierAliases.length
            : -1,
          vendCount: Array.isArray(single.data.vendingAliases)
            ? single.data.vendingAliases.length
            : -1,
          hasCreatedAtFv: single.data.createdAt instanceof FieldValue,
          hasUpdatedAtFv: single.data.updatedAt instanceof FieldValue,
        };
        const baseErrMsg = err instanceof Error ? err.message : String(err);
        handleFirestoreError(
          new Error(`${baseErrMsg} [diag: ${JSON.stringify(diag)}]`),
          single.kind === 'create' ? OperationType.CREATE : OperationType.UPDATE,
          `products/${single.docId}`,
        );
      }
      const mid = Math.floor(chunk.length / 2);
      await commitChunkOrPinpoint(chunk.slice(0, mid));
      await commitChunkOrPinpoint(chunk.slice(mid));
    }
  };

  for (let i = 0; i < plannedWrites.length; i += 400) {
    await commitChunkOrPinpoint(plannedWrites.slice(i, i + 400));
  }

  const products = await fetchCatalogProducts();
  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Registered products into Master Catalog',
    `Created ${createdCount}, updated ${updatedCount} catalog product(s)`,
    'SUCCESS',
  );
  return { createdCount, updatedCount, products, auditEntry };
}

export async function mergeCatalogProducts(
  targetId: number,
  sourceIds: number[],
): Promise<{
  target: CatalogProduct;
  removedIds: number[];
  updatedReceiptsCount: number;
  products: CatalogProduct[];
  auditEntry: AuditEntry;
}> {
  if (isLocalMode()) {
    return localFetch('/api/local/products/merge', {
      method: 'POST',
      body: JSON.stringify({ targetId, sourceIds }),
    });
  }
  const user = requireSignedInUser();
  const cleanSourceIds = [...new Set(sourceIds.filter((id) => id !== targetId))];
  if (!cleanSourceIds.length) {
    throw new Error('Select at least one duplicate product to merge.');
  }

  let allProducts: CatalogProduct[] = [];
  const docIdByProdId = new Map<number, string>();
  try {
    const prodSnap = await getDocs(query(collection(db, 'products'), limit(5000)));
    allProducts = prodSnap.docs.map((d) => {
      const p = docToCatalogProduct(d.data());
      if (Number.isFinite(p.id) && p.id >= 1) {
        docIdByProdId.set(Math.trunc(p.id), d.id);
      }
      return p;
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, 'products');
  }
  const target = allProducts.find((p) => p.id === targetId);
  if (!target) throw new Error('Target product not found.');
  const sources = allProducts.filter((p) => cleanSourceIds.includes(p.id));
  if (!sources.length) throw new Error('Selected duplicate products were not found.');
  const removedIdSet = new Set(sources.map((s) => s.id));
  const targetDocId = docIdByProdId.get(targetId) || String(targetId);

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

  let updatedReceiptsCount = 0;

  const sanitizedTarget = sanitizeProductInput({
    name: target.name.trim() || sources.find((s) => s.name.trim())?.name.trim() || 'Product',
    sizeLabel: target.sizeLabel,
    brand: mergedBrand,
    categoryGroup: target.categoryGroup,
    subCategory: target.subCategory,
    defaultPack: mergedPack,
    barcode: mergedBarcode,
    supplierAliases: mergedSupplierAliases,
    vendingAliases: mergedVendingAliases,
    active: target.active,
    notes: mergedNotes,
  });

  try {
    await updateDoc(
      doc(db, 'products', targetDocId),
      stripUndefined({
        id: targetId,
        ...sanitizedTarget,
        updatedByUid: user.uid,
        updatedAt: serverTimestamp(),
      }),
    );

    const recSnap = await getDocs(query(collection(db, 'receipts'), limit(1000)));
    for (const d of recSnap.docs) {
      const data = d.data();
      const items = Array.isArray(data.items) ? (data.items as ReceiptRecord['items']) : [];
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
        await updateDoc(d.ref, {
          items: stripUndefined(nextItems),
          updatedAt: serverTimestamp(),
        });
      }
    }

    const vending = await getVendingFromFirestore();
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
      await syncVendingToCloud({ ...vending, mappings });
    }

    for (const sid of removedIdSet) {
      const srcDocId = docIdByProdId.get(sid) || String(sid);
      await deleteDoc(doc(db, 'products', srcDocId));
    }
  } catch (err) {
    if (err instanceof Error && err.message.startsWith('{"error":')) {
      throw err;
    }
    handleFirestoreError(err, OperationType.WRITE, `products/${targetDocId}`);
  }

  const updatedTarget: CatalogProduct = {
    ...target,
    brand: mergedBrand,
    barcode: mergedBarcode,
    defaultPack: mergedPack,
    notes: mergedNotes,
    supplierAliases: mergedSupplierAliases,
    vendingAliases: mergedVendingAliases,
    updatedAt: new Date().toISOString(),
  };

  const products = await fetchCatalogProducts();
  const { auditEntry } = await recordCloudAudit(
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

export async function saveDismissedLegacyKeys(
  keys: string[],
  detail?: string,
): Promise<{ dismissedLegacyKeys: string[]; auditEntry: AuditEntry }> {
  if (isLocalMode()) {
    return localFetch('/api/local/legacy-dismissed', {
      method: 'PUT',
      body: JSON.stringify({ keys, detail }),
    });
  }
  const user = requireSignedInUser();
  const email = (user.email || user.uid).slice(0, 200);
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

  try {
    await setDoc(doc(db, 'settings', 'legacy_dismissed'), {
      keys: sanitizedKeys,
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  } catch (err) {
    handleFirestoreError(err, OperationType.WRITE, 'settings/legacy_dismissed');
  }

  const { auditEntry } = await recordCloudAudit(
    'DATA',
    'Updated dismissed legacy import items',
    detail || `Updated dismissed legacy import items (${sanitizedKeys.length} total)`,
    'SUCCESS',
  );
  return { dismissedLegacyKeys: sanitizedKeys, auditEntry };
}

// ===== Local SQLite <-> Cloud Firestore Sync Helpers =====

export interface CloudSyncAccount {
  uid: string;
  email: string;
  displayName: string;
}

export interface CloudPushSummary {
  ok: boolean;
  mode: 'merge' | 'replace';
  cloudUser: string;
  summary: {
    productsUploaded: number;
    receiptsUploaded: number;
    statementsUploaded: number;
    salesUploaded: number;
    archivesUploaded: number;
  };
  skippedSections: string[];
}

export interface CloudPullSummary extends LocalTransferImportResult {
  cloudUser: string;
}

export function getCloudSyncAccount(): CloudSyncAccount | null {
  const u = auth.currentUser;
  if (!u) return null;
  return {
    uid: u.uid,
    email: u.email || `${u.uid}@user.local`,
    displayName: u.displayName || u.email || 'Google Account',
  };
}

export async function signInForCloudSync(): Promise<CloudSyncAccount> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('Your PC is currently offline. Connect to the internet to link Google Cloud Sync.');
  }
  const cred = await signInWithPopup(auth, googleAuthProvider);
  const u = cred.user;
  return {
    uid: u.uid,
    email: u.email || `${u.uid}@user.local`,
    displayName: u.displayName || u.email || 'Google Account',
  };
}

export async function signOutCloudSync(): Promise<void> {
  await signOut(auth).catch(() => {});
}

async function fetchCloudRbacMatrix(): Promise<RbacMatrix> {
  const rbacDoc = await safeGetSettingDoc('rbac');
  const stored = (rbacDoc?.matrix as Partial<RbacMatrix> | undefined) || {};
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

async function recordDirectCloudAudit(
  category: AuditCategory,
  action: string,
  detail: string,
  status: AuditStatus = 'SUCCESS',
): Promise<void> {
  const user = requireSignedInUser();
  const email = (user.email || `${user.uid}@user.local`).slice(0, 200);
  const docRef = doc(collection(db, 'audit_logs'));
  await setDoc(docRef, {
    userUid: user.uid,
    userEmail: email,
    role: String(currentActorRoleLabel || 'User').slice(0, 60),
    category,
    action: String(action || 'Event').trim().slice(0, 160),
    status,
    detail: String(detail || '').trim().slice(0, 500),
    createdAt: serverTimestamp(),
  });
}

export async function pushLocalWorkspaceToCloud(
  mode: 'merge' | 'replace' = 'merge',
): Promise<CloudPushSummary> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('PC is offline. Connect to the internet to push local data to Cloud.');
  }
  const fbUser = requireSignedInUser();
  const me = await ensureCurrentUserProfile();
  if (me.role === 'guest') {
    throw new Error(
      `Cloud account "${me.username}" is still Guest (Pending Approval). Sign in with your approved Cloud Admin Google account before pushing.`,
    );
  }

  const cloudRbac = await fetchCloudRbacMatrix();
  const cloudPerms = cloudRbac[me.role] || DEFAULT_RBAC.guest;
  const hasCloudPerm = (p: PermissionId) => me.role === 'superadmin' || Boolean(cloudPerms[p]);

  if (!hasCloudPerm('act.edit')) {
    throw new Error(`Cloud role (${ROLE_LABELS[me.role]}) is view-only and cannot write to Cloud.`);
  }
  if (mode === 'replace' && !(hasCloudPerm('act.delete') || hasCloudPerm('act.resetWorkspace'))) {
    throw new Error(
      'Overwriting Cloud records requires Delete or Workspace Reset permission on your Cloud account. Choose "Add & Merge" instead.',
    );
  }

  const localBundle = (await fetchLocalBackupJson()) as {
    config?: AppConfig;
    logoSrc?: string;
    rbac?: RbacMatrix;
    raci?: RaciMatrix;
    reportPrefs?: ReportVendingPrefs;
    remarks?: WorkspaceRemarkItem[];
    dismissedLegacyKeys?: string[];
    products?: CatalogProduct[];
    receipts?: ReceiptRecord[];
    statements?: BankStatementResult[];
    vending?: VendingWorkspaceData;
    archives?: WorkspaceArchiveRecord[];
  };

  const skippedSections: string[] = [];
  const email = (fbUser.email || fbUser.uid).slice(0, 200);
  const productIdRemap = new Map<number, number>();

  let productsUploaded = 0;
  let receiptsUploaded = 0;
  let statementsUploaded = 0;
  let salesUploaded = 0;
  let archivesUploaded = 0;

  // 1. Products
  const localProducts = Array.isArray(localBundle.products) ? localBundle.products : [];
  if (localProducts.length > 0 || mode === 'replace') {
    if (!hasCloudPerm('act.manageProducts')) {
      skippedSections.push('Product Catalog (requires Cloud manageProducts permission)');
    } else {
      const cloudSnap = await getDocs(query(collection(db, 'products'), limit(5000)));
      const cloudDocIdByProdId = new Map<number, string>();
      const existingProducts = cloudSnap.docs.map((d) => {
        const p = docToCatalogProduct(d.data());
        if (Number.isFinite(p.id) && p.id >= 1) {
          cloudDocIdByProdId.set(Math.trunc(p.id), d.id);
        }
        return p;
      });
      const byKey = new Map<string, CatalogProduct>();
      const byBarcode = new Map<string, CatalogProduct>();
      let maxProdId = 0;
      existingProducts.forEach((p) => {
        if (p.id > maxProdId) maxProdId = p.id;
        byKey.set(`${normProdKey(p.name)}::${normProdKey(p.sizeLabel || 'Standard')}`, p);
        const bc = (p.barcode || '').replace(/\D/g, '');
        if (bc.length >= 6) byBarcode.set(bc, p);
      });

      if (mode === 'replace') {
        const desiredIds = new Set<number>();
        const existingIdSet = new Set(existingProducts.map((p) => p.id));
        for (const rawP of localProducts.slice(0, 1000)) {
          const clean = sanitizeProductInput(rawP);
          if (!clean.name) continue;
          const id =
            Number.isInteger(rawP.id) && rawP.id >= 1 && !desiredIds.has(rawP.id)
              ? rawP.id
              : ++maxProdId;
          desiredIds.add(id);
          if (id > maxProdId) maxProdId = id;
          if (rawP.id !== id) productIdRemap.set(rawP.id, id);

          const existingDocId = cloudDocIdByProdId.get(id) || String(id);
          if (existingIdSet.has(id)) {
            await updateDoc(
              doc(db, 'products', existingDocId),
              stripUndefined({
                id,
                ...clean,
                updatedByUid: fbUser.uid,
                updatedAt: serverTimestamp(),
              }),
            );
          } else {
            await setDoc(
              doc(db, 'products', String(id)),
              stripUndefined({
                id,
                ...clean,
                updatedByUid: fbUser.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
            );
          }
          productsUploaded += 1;
        }
        for (const p of existingProducts) {
          if (!desiredIds.has(p.id)) {
            const delDocId = cloudDocIdByProdId.get(p.id) || String(p.id);
            await deleteDoc(doc(db, 'products', delDocId));
          }
        }
      } else {
        for (const rawP of localProducts.slice(0, 1000)) {
          const clean = sanitizeProductInput(rawP);
          if (!clean.name) continue;
          const key = `${normProdKey(clean.name)}::${normProdKey(clean.sizeLabel || 'Standard')}`;
          const bc = (clean.barcode || '').replace(/\D/g, '');
          const match = byKey.get(key) || (bc.length >= 6 ? byBarcode.get(bc) : undefined);
          if (match) {
            if (rawP.id !== match.id) productIdRemap.set(rawP.id, match.id);
            const nextSup = mergeAliasLists(match.supplierAliases, clean.supplierAliases).slice(0, 100);
            const nextVend = mergeAliasLists(match.vendingAliases, clean.vendingAliases).slice(0, 100);
            const changed =
              nextSup.length !== match.supplierAliases.length ||
              nextVend.length !== match.vendingAliases.length ||
              (!match.brand && Boolean(clean.brand)) ||
              (!match.barcode && Boolean(clean.barcode)) ||
              (match.defaultPack == null && clean.defaultPack != null);
            if (changed) {
              const matchDocId = cloudDocIdByProdId.get(match.id) || String(match.id);
              await updateDoc(
                doc(db, 'products', matchDocId),
                stripUndefined({
                  id: match.id,
                  name: match.name.trim() || clean.name,
                  sizeLabel: match.sizeLabel,
                  brand: match.brand || clean.brand,
                  categoryGroup:
                    match.categoryGroup !== 'Other' ? match.categoryGroup : clean.categoryGroup,
                  subCategory:
                    match.subCategory !== 'Uncategorized' ? match.subCategory : clean.subCategory,
                  defaultPack: match.defaultPack ?? clean.defaultPack ?? null,
                  barcode: match.barcode || clean.barcode,
                  supplierAliases: nextSup,
                  vendingAliases: nextVend,
                  active: match.active,
                  notes: match.notes || clean.notes,
                  updatedByUid: fbUser.uid,
                  updatedAt: serverTimestamp(),
                }),
              );
              productsUploaded += 1;
            }
          } else {
            const newId = await allocateCounterId('nextProductId', maxProdId + 1);
            maxProdId = Math.max(maxProdId, newId);
            if (rawP.id !== newId) productIdRemap.set(rawP.id, newId);
            await setDoc(
              doc(db, 'products', String(newId)),
              stripUndefined({
                id: newId,
                ...clean,
                updatedByUid: fbUser.uid,
                createdAt: serverTimestamp(),
                updatedAt: serverTimestamp(),
              }),
            );
            const createdObj: CatalogProduct = {
              id: newId,
              ...clean,
              createdAt: new Date().toISOString(),
              updatedAt: new Date().toISOString(),
            };
            byKey.set(key, createdObj);
            if (bc.length >= 6) byBarcode.set(bc, createdObj);
            productsUploaded += 1;
          }
        }
      }
    }
  }

  // Helper to remap receipt items against Cloud product IDs
  const remapReceiptItemsForCloud = (items: ReceiptRecord['items'] | undefined) => {
    if (!Array.isArray(items)) return [];
    const sliced = items.slice(0, 500);
    if (productIdRemap.size === 0) return sliced;
    return sliced.map((it) => {
      let nextIt = it;
      if (it.catalogProductId != null && productIdRemap.has(it.catalogProductId)) {
        nextIt = { ...nextIt, catalogProductId: productIdRemap.get(it.catalogProductId) };
      }
      if (Array.isArray(it.breakdown)) {
        nextIt = {
          ...nextIt,
          breakdown: it.breakdown.map((b) =>
            b.catalogProductId != null && productIdRemap.has(b.catalogProductId)
              ? { ...b, catalogProductId: productIdRemap.get(b.catalogProductId) }
              : b,
          ),
        };
      }
      return nextIt;
    });
  };

  // 2. Receipts
  const localReceipts = Array.isArray(localBundle.receipts) ? localBundle.receipts : [];
  if (localReceipts.length > 0 || mode === 'replace') {
    const recSnap = await getDocs(query(collection(db, 'receipts'), limit(1000)));
    const existingById = new Map<string, Record<string, unknown>>();
    const existingSigs = new Set<string>();
    const usedClientIds = new Set<number>();
    let maxClientId = 0;

    recSnap.docs.forEach((d) => {
      const row = d.data();
      existingById.set(d.id, row);
      const sig = String(row.sig || '').trim();
      if (sig) existingSigs.add(sig);
      const cid = Math.trunc(Number(row.clientId));
      if (Number.isFinite(cid)) {
        usedClientIds.add(cid);
        if (cid > maxClientId) maxClientId = cid;
      }
    });

    if (mode === 'replace') {
      const desiredIds = new Set<string>();
      for (const r of localReceipts.slice(0, 1000)) {
        const remappedR = { ...r, items: remapReceiptItemsForCloud(r.items) };
        const id = receiptDocId(remappedR.id);
        desiredIds.add(id);
        const payload = serializeReceipt(remappedR);
        const prev = existingById.get(id);
        if (!prev) {
          await setDoc(doc(db, 'receipts', id), {
            ...payload,
            createdByUid: fbUser.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
          receiptsUploaded += 1;
        } else {
          await updateDoc(doc(db, 'receipts', id), {
            ...payload,
            updatedAt: serverTimestamp(),
          });
          receiptsUploaded += 1;
        }
      }
      for (const existingId of existingById.keys()) {
        if (!desiredIds.has(existingId)) {
          await deleteDoc(doc(db, 'receipts', existingId));
        }
      }
    } else {
      for (const r of localReceipts.slice(0, 1000)) {
        const sig = String(r.sig || '').trim();
        if (sig && existingSigs.has(sig)) continue;
        let cid = Math.trunc(Number(r.id));
        if (!Number.isFinite(cid) || cid < 1 || usedClientIds.has(cid)) {
          cid = ++maxClientId;
        }
        let docId = receiptDocId(cid);
        while (existingById.has(docId) || usedClientIds.has(cid)) {
          cid = ++maxClientId;
          docId = receiptDocId(cid);
        }
        usedClientIds.add(cid);
        if (sig) existingSigs.add(sig);

        const remappedR = { ...r, id: cid, items: remapReceiptItemsForCloud(r.items) };
        const payload = serializeReceipt(remappedR);
        await setDoc(doc(db, 'receipts', docId), {
          ...payload,
          createdByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        existingById.set(docId, payload);
        receiptsUploaded += 1;
      }
    }
  }

  // 3. Statements
  const localStatements = Array.isArray(localBundle.statements) ? localBundle.statements : [];
  if (localStatements.length > 0 || mode === 'replace') {
    const stSnap = await getDocs(query(collection(db, 'statements'), limit(500)));
    const existingById = new Map<string, Record<string, unknown>>();
    const existingSigs = new Set<string>();
    stSnap.docs.forEach((d) => {
      existingById.set(d.id, d.data());
      const sig = String(d.data().sig || '').trim();
      if (sig) existingSigs.add(sig);
    });

    const desiredIds = new Set<string>();
    for (const st of localStatements.slice(0, 500)) {
      const sig = String(st.sig || '').trim();
      if (!sig) continue;
      const id = statementDocId(sig);
      desiredIds.add(id);
      if (mode === 'merge' && (existingSigs.has(sig) || existingById.has(id))) continue;

      const payload = serializeStatement(st);
      if (!existingById.has(id)) {
        await setDoc(doc(db, 'statements', id), {
          ...payload,
          createdByUid: fbUser.uid,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
        statementsUploaded += 1;
      } else if (mode === 'replace') {
        await updateDoc(doc(db, 'statements', id), {
          ...payload,
          updatedAt: serverTimestamp(),
        });
        statementsUploaded += 1;
      }
    }
    if (mode === 'replace') {
      for (const existingId of existingById.keys()) {
        if (!desiredIds.has(existingId)) {
          await deleteDoc(doc(db, 'statements', existingId));
        }
      }
    }
  }

  // 4. Vending
  if (localBundle.vending) {
    const inVend = localBundle.vending;
    const remappedMappings: Record<string, string> = {};
    for (const [k, v] of Object.entries(inVend.mappings || {})) {
      if (typeof v === 'string' && v.startsWith('__cat__:')) {
        const cid = Number(v.slice('__cat__:'.length));
        remappedMappings[k] = productIdRemap.has(cid) ? `__cat__:${productIdRemap.get(cid)}` : v;
      } else if (typeof v === 'string' && v.startsWith('cat:')) {
        const cid = Number(v.slice('cat:'.length));
        remappedMappings[k] = productIdRemap.has(cid) ? `cat:${productIdRemap.get(cid)}` : v;
      } else if (typeof v === 'string') {
        remappedMappings[k] = v;
      }
    }
    const remappedEdits: VendingWorkspaceData['stockEdits'] = {};
    for (const [k, ed] of Object.entries(inVend.stockEdits || {})) {
      if (!ed || typeof ed !== 'object') continue;
      remappedEdits[k] =
        ed.catalogProductId != null && productIdRemap.has(ed.catalogProductId)
          ? { ...ed, catalogProductId: productIdRemap.get(ed.catalogProductId) }
          : ed;
    }

    let nextVending: VendingWorkspaceData;
    if (mode === 'replace') {
      nextVending = {
        sales: (inVend.sales || []).slice(0, 10000),
        filePurchases: (inVend.filePurchases || []).slice(0, 5000),
        mappings: remappedMappings,
        stockEdits: remappedEdits,
      };
      salesUploaded = nextVending.sales.length;
    } else {
      const remote = await getVendingFromFirestore();
      const saleKey = (s: VendingWorkspaceData['sales'][number]) =>
        s.txId
          ? `${s.dateIso}|${s.machine}|tx:${s.txId}|${s.productRaw}|${s.qty}|${s.sales}`
          : `${s.dateIso}|${s.timeStr || s.hour}|${s.machine}|${s.productRaw}|${s.qty}|${s.sales}|${s.payment}|${s.status}`;
      const existingKeys = new Set((remote.sales || []).map(saleKey));
      const mergedSales = [...(remote.sales || [])];
      for (const row of inVend.sales || []) {
        const k = saleKey(row);
        if (!existingKeys.has(k) && mergedSales.length < 10000) {
          existingKeys.add(k);
          mergedSales.push(row);
          salesUploaded += 1;
        }
      }
      const purchaseKey = (p: VendingWorkspaceData['filePurchases'][number]) =>
        `${p.source}|${p.dateIso}|${p.supplier}|${p.item}|${p.units}|${p.amount ?? ''}`;
      const existingPurch = new Set((remote.filePurchases || []).map(purchaseKey));
      const mergedPurch = [...(remote.filePurchases || [])];
      for (const p of inVend.filePurchases || []) {
        const k = purchaseKey(p);
        if (!existingPurch.has(k) && mergedPurch.length < 5000) {
          existingPurch.add(k);
          mergedPurch.push(p);
        }
      }
      nextVending = {
        sales: mergedSales,
        filePurchases: mergedPurch,
        mappings: { ...(remote.mappings || {}), ...remappedMappings },
        stockEdits: { ...(remote.stockEdits || {}), ...remappedEdits },
      };
    }

    await setDoc(
      doc(db, 'vending', 'default'),
      stripUndefined({
        ...nextVending,
        updatedByUid: fbUser.uid,
        updatedAt: serverTimestamp(),
      }),
    );
  }

  // 5. Immutable Archives (create missing only; rules forbid update)
  const localArchives = Array.isArray(localBundle.archives) ? localBundle.archives : [];
  if (localArchives.length > 0) {
    const existingArchives = await listArchivesFromFirestore();
    const archKey = (a: {
      label: string;
      periodStart: string;
      periodEnd: string;
      receiptsCount: number;
      salesCount: number;
    }) => `${a.label}|${a.periodStart}|${a.periodEnd}|${a.receiptsCount}|${a.salesCount}`;
    const existingKeys = new Set(existingArchives.map(archKey));
    let maxArchId = existingArchives.reduce((m, a) => Math.max(m, a.id), 0);

    for (const ar of localArchives.slice(0, 200)) {
      const label = String(ar.label || '').trim().slice(0, 120) || `Archive #${ar.id}`;
      const key = archKey({
        label,
        periodStart: ar.periodStart || '',
        periodEnd: ar.periodEnd || '',
        receiptsCount: Number(ar.receiptsCount || 0),
        salesCount: Number(ar.salesCount || 0),
      });
      if (existingKeys.has(key)) continue;

      const archiveId = await allocateCounterId('nextArchiveId', maxArchId + 1);
      maxArchId = Math.max(maxArchId, archiveId);
      existingKeys.add(key);

      let archivedReceipts = (ar.receipts || []).slice(0, 1000).map((r) => stripUndefined({ ...r }));
      const serializedStatements = (ar.statements || [])
        .slice(0, 500)
        .map((s) => serializeStatement(s));
      const roughBytes = JSON.stringify({
        receipts: archivedReceipts,
        statements: serializedStatements,
        vending: ar.vending,
      }).length;
      if (roughBytes > 750_000) {
        archivedReceipts = archivedReceipts.map((r) => ({ ...r, thumb: '' }));
      }

      await setDoc(
        doc(db, 'archives', String(archiveId)),
        stripUndefined({
          id: archiveId,
          label,
          periodStart: String(ar.periodStart || '').slice(0, 20),
          periodEnd: String(ar.periodEnd || '').slice(0, 20),
          receiptsCount: Math.max(0, Math.trunc(Number(ar.receiptsCount || 0))),
          statementsCount: Math.max(0, Math.trunc(Number(ar.statementsCount || 0))),
          salesCount: Math.max(0, Math.trunc(Number(ar.salesCount || 0))),
          receipts: archivedReceipts,
          statements: serializedStatements,
          vending: stripUndefined(
            ar.vending || { sales: [], filePurchases: [], mappings: {}, stockEdits: {} },
          ),
          archivedByUid: fbUser.uid,
          archivedByEmail: email,
          archivedAt: serverTimestamp(),
        }),
      );
      archivesUploaded += 1;
    }
  }

  // 6. Settings (permission-aware)
  if (localBundle.reportPrefs) {
    const sanitized = sanitizeReportPrefs(localBundle.reportPrefs);
    await setDoc(doc(db, 'settings', 'report_prefs'), {
      productOverrides: stripUndefined(sanitized.productOverrides),
      keywordRules: stripUndefined(sanitized.keywordRules),
      monthlyExpenses: stripUndefined(sanitized.monthlyExpenses),
      capexItems: stripUndefined(sanitized.capexItems || []),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  }

  if (Array.isArray(localBundle.remarks)) {
    const sanitized = sanitizeRemarksList(localBundle.remarks);
    await setDoc(doc(db, 'settings', 'remarks'), {
      items: stripUndefined(sanitized),
      updatedBy: email,
      updatedAt: serverTimestamp(),
    });
  }

  if (Array.isArray(localBundle.dismissedLegacyKeys)) {
    if (hasCloudPerm('act.manageProducts')) {
      const cleanKeys = Array.from(
        new Set(
          localBundle.dismissedLegacyKeys
            .map((k) => String(k || '').trim().toUpperCase().slice(0, 200))
            .filter(Boolean),
        ),
      ).slice(0, 2000);
      await setDoc(doc(db, 'settings', 'legacy_dismissed'), {
        keys: cleanKeys,
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
    } else {
      skippedSections.push('Dismissed Legacy Keys');
    }
  }

  if (localBundle.config) {
    if (hasCloudPerm('act.manageConfig')) {
      const nextConfig = sanitizeConfig(localBundle.config);
      await setDoc(doc(db, 'settings', 'config'), {
        ...nextConfig,
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
      const logoSrc =
        typeof localBundle.logoSrc === 'string' &&
        (localBundle.logoSrc === '' ||
          (localBundle.logoSrc.startsWith('data:image/') && localBundle.logoSrc.length <= 240_000))
          ? localBundle.logoSrc
          : '';
      await setDoc(doc(db, 'settings', 'public'), {
        appName: nextConfig.appName,
        theme: nextConfig.theme,
        themeEnabled: nextConfig.themeEnabled,
        accentTheme: nextConfig.accentTheme,
        envLabel: nextConfig.envLabel,
        logoSrc,
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
    } else {
      skippedSections.push('App Config & Logo (requires Cloud Admin)');
    }
  }

  if (localBundle.rbac && localBundle.raci) {
    if (hasCloudPerm('act.manageRbac')) {
      const nextRbac = structuredClone(localBundle.rbac);
      nextRbac.superadmin = { ...DEFAULT_RBAC.superadmin };
      await setDoc(doc(db, 'settings', 'rbac'), {
        matrix: stripUndefined(nextRbac),
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
      await setDoc(doc(db, 'settings', 'raci'), {
        matrix: stripUndefined(localBundle.raci),
        updatedBy: email,
        updatedAt: serverTimestamp(),
      });
    } else {
      skippedSections.push('Roles & RACI (requires Cloud Super Admin)');
    }
  }

  const summaryDetail = `+${productsUploaded} products, +${receiptsUploaded} receipts, +${statementsUploaded} statements, +${salesUploaded} sales, +${archivesUploaded} archives (${mode})`;
  await recordDirectCloudAudit(
    'DATA',
    `Synced local PC (${mode}) to Cloud`,
    summaryDetail,
    mode === 'replace' ? 'WARNING' : 'SUCCESS',
  ).catch(() => {});

  if (isLocalMode()) {
    await localFetch('/api/local/audit', {
      method: 'POST',
      body: JSON.stringify({
        category: 'DATA',
        action: `Pushed local SQLite (${mode}) to Cloud Firestore`,
        detail: `${summaryDetail} as ${me.username}`,
        status: mode === 'replace' ? 'WARNING' : 'SUCCESS',
      }),
    }).catch(() => {});
  }

  return {
    ok: true,
    mode,
    cloudUser: me.username,
    summary: {
      productsUploaded,
      receiptsUploaded,
      statementsUploaded,
      salesUploaded,
      archivesUploaded,
    },
    skippedSections,
  };
}

export async function pullCloudWorkspaceToLocal(
  mode: 'merge' | 'replace' = 'merge',
  includeSettings = true,
): Promise<CloudPullSummary> {
  if (typeof navigator !== 'undefined' && !navigator.onLine) {
    throw new Error('PC is offline. Connect to the internet to pull data from Cloud.');
  }
  requireSignedInUser();
  const me = await ensureCurrentUserProfile();
  if (me.role === 'guest') {
    throw new Error(
      `Cloud account "${me.username}" is still Guest (Pending Approval). Ask your Cloud Admin to approve it or sign in with an approved account.`,
    );
  }

  const [cfgDoc, rbacDoc, raciDoc, pubDoc, prefsDoc, legacyDoc, remarksDoc] = await Promise.all([
    safeGetSettingDoc('config'),
    safeGetSettingDoc('rbac'),
    safeGetSettingDoc('raci'),
    safeGetSettingDoc('public'),
    safeGetSettingDoc('report_prefs'),
    safeGetSettingDoc('legacy_dismissed'),
    safeGetSettingDoc('remarks'),
  ]);

  const config = sanitizeConfig(cfgDoc as Partial<AppConfig> | undefined);
  const rbac = await fetchCloudRbacMatrix();
  const storedRaci = (raciDoc?.matrix as Partial<RaciMatrix> | undefined) || {};
  const raci: RaciMatrix = structuredClone(DEFAULT_RACI);
  const validRaci = new Set<RaciCode>(['A', 'R', 'C', 'I', '-']);
  (Object.keys(DEFAULT_RACI) as RaciModuleId[]).forEach((modId) => {
    const row = storedRaci[modId];
    if (row && typeof row === 'object') {
      (Object.keys(DEFAULT_RACI[modId]) as RoleId[]).forEach((role) => {
        const val = row[role];
        if (val && validRaci.has(val)) raci[modId][role] = val;
      });
    }
    raci[modId].superadmin = 'A';
  });

  const [productsSnap, receipts, statements, vending, archives] = await Promise.all([
    getDocs(query(collection(db, 'products'), limit(1000))),
    listReceiptsFromFirestore(),
    listStatementsFromFirestore(),
    getVendingFromFirestore(),
    listArchivesFromFirestore(),
  ]);

  const products = productsSnap.docs
    .map((d) => docToCatalogProduct(d.data()))
    .sort((a, b) => a.name.localeCompare(b.name) || a.sizeLabel.localeCompare(b.sizeLabel) || a.id - b.id);

  const cloudBundle = {
    format: 'oh-local-backup-v1',
    config,
    logoSrc: typeof pubDoc?.logoSrc === 'string' ? pubDoc.logoSrc : '',
    rbac,
    raci,
    reportPrefs: sanitizeReportPrefs(prefsDoc || {}),
    remarks:
      remarksDoc && Array.isArray(remarksDoc.items)
        ? sanitizeRemarksList(remarksDoc.items)
        : DEFAULT_WORKSPACE_REMARKS,
    dismissedLegacyKeys: Array.isArray(legacyDoc?.keys) ? legacyDoc.keys : [],
    products,
    receipts,
    statements,
    vending,
    archives,
  };

  const res = await pullLocalSyncBundle(cloudBundle, mode, includeSettings);
  return {
    ...res,
    cloudUser: me.username,
  };
}


