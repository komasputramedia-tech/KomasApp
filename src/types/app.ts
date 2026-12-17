export type ThemeMode = 'light' | 'dark' | 'system';
export type AccentTheme = 'teal' | 'komas' | 'blue' | 'indigo' | 'amber' | 'slate';

export type TabId = 'receipts' | 'products' | 'statements' | 'vending' | 'stock' | 'match' | 'reports' | 'remarks' | 'backup' | 'setup' | 'admin';

export type RoleId = 'superadmin' | 'admin' | 'manager' | 'staff' | 'viewer' | 'guest';

export type AdminSubTab = 'cfg' | 'users' | 'rbac' | 'setup' | 'backup' | 'audit';

export type PermissionId =
  | 'tab.receipts'
  | 'tab.products'
  | 'tab.statements'
  | 'tab.vending'
  | 'tab.stock'
  | 'tab.match'
  | 'tab.reports'
  | 'tab.remarks'
  | 'tab.backup'
  | 'tab.setup'
  | 'tab.admin'
  | 'act.edit'
  | 'act.manageProducts'
  | 'act.export'
  | 'act.delete'
  | 'act.manageUsers'
  | 'act.manageRbac'
  | 'act.viewAudit'
  | 'act.exportAudit'
  | 'act.clearAudit'
  | 'act.manageConfig'
  | 'act.resetWorkspace';

export type RaciCode = 'A' | 'R' | 'C' | 'I' | '-';

export type RaciModuleId =
  | 'mod.receipts'
  | 'mod.products'
  | 'mod.statements'
  | 'mod.vending'
  | 'mod.stock'
  | 'mod.match'
  | 'mod.reports'
  | 'mod.remarks'
  | 'mod.config'
  | 'mod.users'
  | 'mod.rbac'
  | 'mod.setup'
  | 'mod.backup'
  | 'mod.audit'
  | 'mod.reset';

export type RaciMatrix = Record<RaciModuleId, Record<RoleId, RaciCode>>;

export interface UserAccount {
  id: string;
  username: string;
  name: string;
  role: RoleId;
  active: boolean;
  salt?: string;
  hash?: string;
  lastLogin: string | null;
  failedCount?: number;
  lockedUntil?: number | null;
  createdAt: string;
}

export interface SessionState {
  userId: string;
  username: string;
  name: string;
  role: RoleId;
  loginAt: number;
  lastActivity: number;
  remember: boolean;
}

export type AuditCategory = 'AUTH' | 'RBAC' | 'CONFIG' | 'DATA' | 'EXPORT' | 'SECURITY';
export type AuditStatus = 'SUCCESS' | 'DENIED' | 'WARNING';

export interface AuditEntry {
  id: string;
  ts: string;
  user: string;
  role: string;
  category: AuditCategory;
  action: string;
  status: AuditStatus;
  detail: string;
}

export interface AppConfig {
  appName: string;
  theme: ThemeMode;
  themeEnabled: boolean;
  accentTheme: AccentTheme;
  defaultTab: TabId;
  envLabel: string;
  currency: string;
  timeoutMins: number;
  maxFail: number;
  lockMins: number;
  minPwLen: number;
  auditCap: number;
  logExports: boolean;
  logDenied: boolean;
}

export type RbacMatrix = Record<RoleId, Record<PermissionId, boolean>>;

// --- Receipts ---
export interface BrandRule {
  k: string;
  n: string;
}

export interface MemoryItem {
  name: string;
  code?: string;
  brand?: string;
  size?: string;
  pack?: number;
  desc?: string;
}

export interface ReceiptItemBreakdown {
  catalogProductId?: number | null;
  name: string;
  variant?: string;
  size?: string;
  units: number;
}

export interface ReceiptItem {
  catalogProductId?: number | null;
  code: string;
  name: string;
  qty: number | null;
  unit: number | null;
  amount: number | null;
  pack: number | null;
  packAuto: boolean;
  size?: string;
  sizeAuto?: boolean;
  desc: string;
  brand: string;
  brandAuto: boolean;
  breakdown?: ReceiptItemBreakdown[];
}

export interface ReceiptHeader {
  supplier: string;
  regNo: string;
  branch: string;
  receiptNo: string;
  date: string;
  time: string;
  payment: string;
  totalQty: number | null;
  subtotal: number | null;
  discount: number | null;
  tax: number | null;
  rounding: number | null;
  total: number | null;
  cash: number | null;
  change: number | null;
  notes: string;
}

export interface ReceiptRecord {
  id: number;
  name: string;
  sig: string;
  status: 'queued' | 'reading' | 'done' | 'error';
  error: string;
  thumb: string;
  full: string;
  blobs: Blob[];
  d: ReceiptHeader;
  items: ReceiptItem[];
}

// --- Bank Statements ---
export interface CategoryRule {
  k: string;
  c: string;
}

export interface BankTxn {
  page: number;
  dateStr: string;
  date: Date;
  branchCode: string;
  branch: string;
  mnemonic: string;
  isQR: boolean;
  debit: number;
  credit: number;
  balance: number;
  details: string[];
  category?: string;
  check?: string;
}

export interface BankValidation {
  count: number;
  sumCredit: number;
  sumDebit: number;
  nCredit: number;
  nDebit: number;
  opening: number;
  closing: number;
  balanceErrors: number;
  unparsed: string[];
  footer: {
    creditAmt?: number;
    creditCnt?: number;
    debitAmt?: number;
    debitCnt?: number;
    endBal?: number;
  };
  creditAmtOK: boolean | null;
  creditCntOK: boolean | null;
  debitAmtOK: boolean | null;
  debitCntOK: boolean | null;
  endBalOK: boolean | null;
  begBalKnown: boolean;
}

export interface BankStatementMeta {
  bank: string;
  bankPrinted?: string;
  accountNo: string;
  currency: string;
  product: string;
  accountName: string;
  printed: string;
  printedDate: Date | null;
  dateLabel: string;
  branch?: string;
  notes: string[];
}

export interface BankStatementResult {
  sig: string;
  bank: string;
  name: string;
  created: Date | null;
  createdSource: string;
  meta: BankStatementMeta;
  txns: BankTxn[];
  validation: BankValidation;
  carry: {
    ok: boolean;
    prev: number;
    prevName: string;
  } | null;
}

// --- Vending ---
export interface VendingSaleRow {
  machine: string;
  productRaw: string;
  productClean: string;
  dateIso: string; // YYYY-MM-DD
  hour: number;
  dow: number; // 0-6
  timeStr?: string;
  txId?: string;
  qty: number;
  price: number;
  sales: number;
  machineCost: number;
  payment: string;
  status: string;
  refunded: boolean;
}

export interface PurchaseLine {
  source: string;
  dateIso: string;
  supplier: string;
  item: string;
  units: number;
  costPerUnit: number | null;
  amount: number | null;
}

export interface VendingStockEdit {
  catalogProductId?: number | null;
  opening?: number;
  carriedOpening?: number;
  adjustment?: number;
  adjustNote?: string;
  productName?: string;
  sizeLabel?: string;
  unitCost?: number;
  counted?: number;
  productOverride?: string;
  sizeOverride?: string;
}

export interface VendingWorkspaceData {
  sales: VendingSaleRow[];
  filePurchases: PurchaseLine[];
  mappings: Record<string, string>;
  stockEdits: Record<string, VendingStockEdit>;
}

export interface WorkspaceArchiveRecord {
  id: number;
  label: string;
  periodStart: string;
  periodEnd: string;
  receiptsCount: number;
  statementsCount: number;
  salesCount: number;
  receipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>>;
  statements: BankStatementResult[];
  vending: VendingWorkspaceData;
  archivedByEmail: string;
  archivedAt: string;
}

// --- Reports-Only Vending Analytics & Categorization ---
export type ProductCategoryGroup = 'Drink' | 'Food & Snacks' | 'Other';

export type ProductSubCategory =
  | 'Carbonated Soft Drinks'
  | 'Isotonic & Energy'
  | 'Dairy & Chocolate Milk'
  | 'Coffee & Tea'
  | 'Asian / Herbal & Soy'
  | 'Water & Juices'
  | 'Snacks & Chips (Jajan)'
  | 'Chocolate & Candy Bars'
  | 'Biscuits & Wafers'
  | 'Bakery & Bread'
  | 'Instant & Cup Meals'
  | 'Uncategorized';

export interface ReportCategorySelection {
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
}

export interface ReportKeywordRule {
  id: string;
  keyword: string;
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
}

export interface ReportMonthlyExpense {
  rent: number;
  electricity: number;
  telemetry: number;
  restockTransport: number;
  other: number;
  note?: string;
}

export type CapexCategory =
  | 'Machine Purchase'
  | 'Delivery & Installation'
  | 'Cashless / Telemetry Hardware'
  | 'Site Deposit & Setup'
  | 'Other CAPEX';

export interface ReportCapexItem {
  id: string;
  month: string; // YYYY-MM
  machine: string;
  category: CapexCategory;
  description: string;
  amount: number;
  note?: string;
}

export interface ReportVendingPrefs {
  productOverrides: Record<string, ReportCategorySelection>;
  keywordRules: ReportKeywordRule[];
  monthlyExpenses: Record<string, ReportMonthlyExpense>;
  capexItems?: ReportCapexItem[];
}

// --- Master Product Catalog ---
export interface CatalogProduct {
  id: number;
  name: string;
  sizeLabel: string;
  brand: string;
  categoryGroup: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  defaultPack: number | null;
  barcode: string;
  supplierAliases: string[];
  vendingAliases: string[];
  active: boolean;
  notes: string;
  createdAt: string;
  updatedAt: string;
}

export interface CatalogProductInput {
  name: string;
  sizeLabel?: string;
  brand?: string;
  categoryGroup?: ProductCategoryGroup;
  subCategory?: ProductSubCategory;
  defaultPack?: number | null;
  barcode?: string;
  supplierAliases?: string[];
  vendingAliases?: string[];
  active?: boolean;
  notes?: string;
}

// --- Workspace Remarks & Assessment ---
export type RemarkCategory =
  | 'Data Safety'
  | 'Limits'
  | 'Security'
  | 'Testing'
  | 'Verification'
  | 'Documentation'
  | 'Operations';

export type RemarkSeverity = 'High' | 'Medium' | 'Low' | 'Note';

export type RemarkStatus = 'Open' | 'In Progress' | 'Resolved' | 'Acknowledged';

export interface WorkspaceRemarkItem {
  id: string;
  title: string;
  category: RemarkCategory;
  severity: RemarkSeverity;
  status: RemarkStatus;
  detail: string;
  note: string;
  source: 'assessment' | 'custom';
  authorEmail: string;
  updatedAt: string;
}

// --- AI Provider ---
export type AiProviderId = 'anthropic' | 'openai' | 'gemini';


