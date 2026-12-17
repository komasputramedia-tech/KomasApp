import type {
  CatalogProduct,
  ProductCategoryGroup,
  ProductSubCategory,
  PurchaseLine,
  ReceiptRecord,
  ReportCategorySelection,
  ReportMonthlyExpense,
  ReportVendingPrefs,
  VendingSaleRow,
  VendingStockEdit,
} from '../types/app';
import {
  buildCatalogIndex,
  computeStockReconciliation,
  formatCatalogProductLabel,
  matchCatalogProductForVendingName,
  normCatalogText,
  type StockSkuRow,
} from './stockLogic';
import { round2 } from './storage';
import { isFailedSale, normKey } from './vendingLogic';

export const REPORT_CATEGORY_GROUPS: ProductCategoryGroup[] = [
  'Drink',
  'Food & Snacks',
  'Other',
];

export const DRINK_SUBCATEGORIES: ProductSubCategory[] = [
  'Carbonated Soft Drinks',
  'Isotonic & Energy',
  'Dairy & Chocolate Milk',
  'Coffee & Tea',
  'Asian / Herbal & Soy',
  'Water & Juices',
];

export const FOOD_SUBCATEGORIES: ProductSubCategory[] = [
  'Snacks & Chips (Jajan)',
  'Chocolate & Candy Bars',
  'Biscuits & Wafers',
  'Bakery & Bread',
  'Instant & Cup Meals',
];

export const ALL_SUBCATEGORIES_BY_GROUP: Record<ProductCategoryGroup, ProductSubCategory[]> = {
  Drink: DRINK_SUBCATEGORIES,
  'Food & Snacks': FOOD_SUBCATEGORIES,
  Other: ['Uncategorized'],
};

export function groupForSubCategory(subCategory: ProductSubCategory): ProductCategoryGroup {
  if (DRINK_SUBCATEGORIES.includes(subCategory)) return 'Drink';
  if (FOOD_SUBCATEGORIES.includes(subCategory)) return 'Food & Snacks';
  return 'Other';
}

interface BuiltinCategoryRule {
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  keywords: string[];
}

// Ordered from most-specific to broadest so local vending products resolve cleanly
const BUILTIN_CATEGORY_RULES: BuiltinCategoryRule[] = [
  {
    group: 'Drink',
    subCategory: 'Isotonic & Energy',
    keywords: [
      '100PLUS',
      '100 PLUS',
      'REVIVE',
      'GATORADE',
      'POCARI',
      'ISOTONIC',
      'RED BULL',
      'REDBULL',
      'MONSTER ENERGY',
      'EXTRA JOSS',
      'LIVITA',
      'M150',
      'M-150',
      'STING',
      'PRIME HYDRATION',
      'ENERGY DRINK',
    ],
  },
  {
    group: 'Drink',
    subCategory: 'Coffee & Tea',
    keywords: [
      'NESCAFE',
      'WONDA',
      'ALICAFE',
      'ALI CAFE',
      'OLDTOWN',
      'OLD TOWN',
      'KOPI',
      'COFFEE',
      'ESPRESSO',
      'LATTE',
      'CAPPUCCINO',
      'MOCHA',
      'AMERICANO',
      'MACCHIATO',
      'POKKA',
      'HEAVEN AND EARTH',
      'HEAVEN & EARTH',
      'FUZE TEA',
      'ICE LEMON TEA',
      'LEMON TEA',
      'GREEN TEA',
      'OOLONG',
      'OCHA',
      'BOH',
      'LIPTON',
      'TEH TARIK',
      'MILK TEA',
      'TEH BUNGA',
      'BLACK TEA',
      'PASSION TEA',
      'PEACH TEA',
      'MATCHA',
      'CHAI',
      'TEA',
    ],
  },
  {
    group: 'Drink',
    subCategory: 'Dairy & Chocolate Milk',
    keywords: [
      'MILO',
      'DUTCH LADY',
      'FARMHOUSE',
      'FARM FRESH',
      'GOODDAY',
      'MARIGOLD',
      'MAGNOLIA',
      'VICO',
      'OVALTINE',
      'HORLICKS',
      'YAKULT',
      'VITAGEN',
      'CALPIS',
      'NUTRIGEN',
      'CHOCOLATE MILK',
      'CHOC MILK',
      'STRAWBERRY MILK',
      'BANANA MILK',
      'KURMA MILK',
      'FRESH MILK',
      'FULL CREAM',
      'LOW FAT MILK',
      'UHT MILK',
      'YOGURT',
      'SUSU',
      'MILK',
      'HL ',
    ],
  },
  {
    group: 'Drink',
    subCategory: 'Asian / Herbal & Soy',
    keywords: [
      'YEOS',
      'YEO S',
      "YEO'S",
      'DRINHO',
      'HOMESOY',
      'VSOY',
      'V-SOY',
      'SOYA',
      'SOYBEAN',
      'SOY MILK',
      'SOY ',
      'CHRYSANTHEMUM',
      'WINTERMELON',
      'WINTER MELON',
      'KUNDUR',
      'SUGARCANE',
      'SUGAR CANE',
      'TEBU',
      'CINCAU',
      'GRASS JELLY',
      'LYCHEE',
      'LAICI',
      'LONGAN',
      'BARLEY',
      'LO HAN GUO',
      'HERBAL',
      'BANDUNG',
      'SIRAP',
      'ASAM BOI',
      'CALAMANSI',
      'KASTURI',
      'BIRD NEST',
      'BIRDS NEST',
      'CHENG TNG',
      'KACANG',
    ],
  },
  {
    group: 'Drink',
    subCategory: 'Carbonated Soft Drinks',
    keywords: [
      'COCA COLA',
      'COCA-COLA',
      'COKE',
      'PEPSI',
      'SPRITE',
      '7UP',
      '7 UP',
      'SEVEN UP',
      'MIRINDA',
      'FANTA',
      'F&N',
      'KICKAPOO',
      'MOUNTAIN DEW',
      'MTN DEW',
      'A&W',
      'SARSI',
      'ROOT BEER',
      'CREAM SODA',
      'ICE CREAM SODA',
      'SCHWEPPES',
      'SHANDY',
      'DR PEPPER',
      'MUG',
      'SODA',
      'CARBONATED',
      'COLA',
      'ZAPPEL',
      'OREN',
    ],
  },
  {
    group: 'Drink',
    subCategory: 'Water & Juices',
    keywords: [
      'SPRITZER',
      'DESA',
      'CACTUS',
      'BLEU',
      'SEAMASTER',
      'SEA MASTER',
      'EVAN',
      'EVIAN',
      'MINERAL',
      'DRINKING WATER',
      'PURE WATER',
      'AIR MINERAL',
      'WATER',
      'MINUTE MAID',
      'TROPICANA',
      'TWISTER',
      'RIBENA',
      'SUNQUICK',
      'PEEL FRESH',
      'JUICE',
      'JUS',
      'COCONUT',
      'KELAPA',
      'ALOE VERA',
      'GUAVA',
      'APPLE',
      'ORANGE',
      'MANGO',
      'BLACKCURRANT',
      'VITAMIN WATER',
    ],
  },
  {
    group: 'Food & Snacks',
    subCategory: 'Bakery & Bread',
    keywords: [
      'GARDENIA',
      'MASSIMO',
      'MIGHTY WHITE',
      'TWIGGIES',
      'DELICIA',
      'SQUIGGLES',
      'CROISSANT',
      'KROISAN',
      'ROTI',
      'BUN',
      'BREAD',
      'WAFFLE',
      'MUFFIN',
      'DONUT',
      'DOUGHNUT',
      'PASTRY',
      'SANDWICH',
      'SWISS ROLL',
      'LONDON ROLL',
      'LAYER CAKE',
      'CAKE',
      'KEK',
      'TOAST',
      'PUFF',
      'PIE',
      'BUTTERSCOTCH',
    ],
  },
  {
    group: 'Food & Snacks',
    subCategory: 'Instant & Cup Meals',
    keywords: [
      'MAMEE CHEF',
      'MAGGI',
      'CUP NOODLE',
      'CUP NOODLES',
      'NISSIN',
      'SAMYANG',
      'INDOMIE',
      'CINTAN',
      'MEE SEGERA',
      'INSTANT NOODLE',
      'HOT CUP',
      'NOODLE',
      'RAMEN',
      'MI GORENG',
      'TOMYAM',
      'LAKSA',
      'PORRIDGE',
      'BUBUR',
      'KNORR',
      'ONIGIRI',
      'BENTO',
      'PAU',
      'DIM SUM',
    ],
  },
  {
    group: 'Food & Snacks',
    subCategory: 'Biscuits & Wafers',
    keywords: [
      'OREO',
      'LEXUS',
      'MUNCHY',
      'HUP SENG',
      'JACOB',
      'JULIE',
      'CHIPS MORE',
      'CHIPSMORE',
      'OAT KRUNCH',
      'TIGER BISCUIT',
      'BISCUIT',
      'BISKUT',
      'LOACKER',
      'NABATI',
      'RICHEESE',
      'TANGO',
      'APOLLO',
      'WAFER',
      'CRACKER',
      'CREAM CRACKER',
      'POCKY',
      'YAN YAN',
      'PRETZ',
      'HELLO PANDA',
      'KOALA',
      'COOKIE',
      'COOKIES',
      'MARIE',
      'TART',
    ],
  },
  {
    group: 'Food & Snacks',
    subCategory: 'Chocolate & Candy Bars',
    keywords: [
      'KITKAT',
      'KIT KAT',
      'SNICKERS',
      'CADBURY',
      'DAIRY MILK',
      'MARS',
      'TWIX',
      'BOUNTY',
      'MILKY WAY',
      'TOBLERONE',
      'FERRERO',
      'ROCHER',
      'KINDER',
      'BUENO',
      'M&M',
      'MNM',
      'CLOUD 9',
      'CLOUD9',
      'CRISPY',
      'NIPS',
      'VOCHELLE',
      'BERYL',
      'ZIP',
      'MENTOS',
      'SKITTLES',
      'HARIBO',
      'SUGUS',
      'CHUPA',
      'HACKS',
      'FISHERMAN',
      'GUMMY',
      'CANDY',
      'MINT',
      'LOLLIPOP',
      'CHOC BAR',
      'CHOCOLATE',
      'CHOC ',
    ],
  },
  {
    group: 'Food & Snacks',
    subCategory: 'Snacks & Chips (Jajan)',
    keywords: [
      'MAMEE',
      'MI-MI',
      'MI MI',
      'MIMI',
      'TAM TAM',
      'TAMTAM',
      'TWISTIES',
      'SUPER RING',
      'SUPERRING',
      'CHEESE RING',
      'DOUBLE DECKER',
      'ROLLER COASTER',
      'ROTA',
      'CHIPSTER',
      'MISTER POTATO',
      'MR POTATO',
      'PRINGLES',
      'LAYS',
      "LAY'S",
      'CALBEE',
      'JACKER',
      'DING DANG',
      'TORA',
      'CHEEZELS',
      'CHICKADEES',
      'PIATOS',
      'TAO KAE NOI',
      'SEAWEED',
      'RUMPAI LAUT',
      'KEROPOK',
      'KEREPEK',
      'POTATO',
      'CHIPS',
      'SNACK',
      'JAJAN',
      'TONG GARDEN',
      'PAGODA',
      'PEANUT',
      'CASHEW',
      'ALMOND',
      'PISTACHIO',
      'NUTS',
      'POPCORN',
      'MURUKU',
      'KUACI',
      'NACHOS',
      'DORITOS',
    ],
  },
];

export type ClassificationSource = 'override' | 'custom_rule' | 'auto' | 'uncategorized';

export interface ClassifiedProduct {
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  source: ClassificationSource;
}

export function classifyReportProduct(
  productName: string,
  prefs: ReportVendingPrefs,
): ClassifiedProduct {
  const cleanName = String(productName || '').trim();
  const key = normKey(cleanName);

  // 1. Explicit manual override (check normalized key or exact string)
  const override: ReportCategorySelection | undefined =
    prefs.productOverrides[key] || prefs.productOverrides[cleanName];
  if (override) {
    return {
      group: override.group,
      subCategory: override.subCategory,
      source: 'override',
    };
  }

  const hay = ` ${cleanName.toUpperCase()} ${key} `;

  // 2. User-defined custom keyword rules
  for (const rule of prefs.keywordRules || []) {
    const kw = String(rule.keyword || '').trim().toUpperCase();
    if (!kw) continue;
    const kwNorm = normKey(kw);
    if (hay.includes(kw) || (kwNorm && hay.includes(kwNorm))) {
      return {
        group: rule.group,
        subCategory: rule.subCategory,
        source: 'custom_rule',
      };
    }
  }

  // 3. Built-in Malaysian vending taxonomy
  for (const rule of BUILTIN_CATEGORY_RULES) {
    for (const kw of rule.keywords) {
      if (hay.includes(kw)) {
        return {
          group: rule.group,
          subCategory: rule.subCategory,
          source: 'auto',
        };
      }
    }
  }

  return {
    group: 'Other',
    subCategory: 'Uncategorized',
    source: 'uncategorized',
  };
}

export function classifyReportProductWithCatalog(
  productName: string,
  catalogProduct: CatalogProduct | null | undefined,
  prefs: ReportVendingPrefs,
): ClassifiedProduct {
  const cleanName = String(productName || '').trim();
  const key = normKey(cleanName);

  // 1. Explicit per-report manual override still takes precedence if configured
  const override: ReportCategorySelection | undefined =
    prefs.productOverrides[key] || prefs.productOverrides[cleanName];
  if (override) {
    return {
      group: override.group,
      subCategory: override.subCategory,
      source: 'override',
    };
  }

  // 2. Canonical category from Master Product Catalog
  if (
    catalogProduct &&
    catalogProduct.subCategory &&
    catalogProduct.subCategory !== 'Uncategorized'
  ) {
    return {
      group: catalogProduct.categoryGroup,
      subCategory: catalogProduct.subCategory,
      source: 'override',
    };
  }

  // 3. Fallback to keyword & built-in Malaysian taxonomy
  return classifyReportProduct(productName, prefs);
}

export interface ReportSaleInput {
  batch: string;
  dateIso: string;
  hour: number;
  dow: number;
  machine: string;
  product: string;
  qty: number;
  sales: number;
  machineCost: number;
  payment: string;
  status: string;
  refunded: boolean;
}

export interface ReportBankInput {
  dateIso: string;
  description: string;
  category: string;
  isQR?: boolean;
  credit: number;
  debit: number;
}

export interface ReportCategoryGroupRow {
  group: ProductCategoryGroup;
  skuCount: number;
  unitsSold: number;
  revenue: number;
  revenueSharePct: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
}

export interface ReportSubCategoryRow {
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  skuCount: number;
  unitsSold: number;
  revenue: number;
  revenueSharePct: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
  avgPrice: number;
}

export type StockRiskLevel = 'out' | 'critical' | 'low' | 'healthy' | 'untracked';

export interface ReportProductKpiRow {
  product: string;
  normProductKey: string;
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  categorySource: ClassificationSource;
  unitsSold: number;
  orderCount: number;
  avgPrice: number;
  revenue: number;
  unitCost: number | null;
  costSource: 'purchase' | 'missing';
  cogs: number;
  grossProfit: number;
  grossMarginPct: number | null;
  inStock: number | null;
  daysRemaining: number | null;
  stockRisk: StockRiskLevel;
  lastSaleDate: string;
  machines: string[];
}

export interface ReportMachineKpiRow {
  machine: string;
  validOrders: number;
  failedOrders: number;
  successRatePct: number;
  unitsSold: number;
  revenue: number;
  revenueSharePct: number;
  cogs: number;
  grossProfit: number;
  grossMarginPct: number;
  cashlessRevenue: number;
  cashlessPct: number;
  avgTicket: number;
  activeDays: number;
  dailyAvgRevenue: number;
}

export interface ReportTimeBucket {
  key: number;
  label: string;
  orders: number;
  units: number;
  revenue: number;
}

export interface ReportStockAlertRow {
  skuKey: string;
  productName: string;
  sizeLabel: string;
  group: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  bought: number;
  sold: number;
  inStock: number;
  counted: number | '';
  diff: number | '';
  avgUnitCost: number | null;
  stockValue: number | null;
  dailyVelocity: number;
  daysRemaining: number | null;
  risk: StockRiskLevel;
}

export interface ReportVendingAnalytics {
  kpis: {
    hasSales: boolean;
    totalSalesRevenue: number;
    totalUnitsSold: number;
    validOrderCount: number;
    totalAttemptedOrders: number;
    activeDays: number;
    dailyAvgRevenue: number;
    dailyAvgUnits: number;
    avgTransactionValue: number;
    failedOrderCount: number;
    failedAmount: number;
    unrefundedCount: number;
    unrefundedAmount: number;
    refundedCount: number;
    refundedAmount: number;
    vendSuccessRatePct: number;
    cashlessRevenue: number;
    cashlessOrders: number;
    cashRevenue: number;
    cashOrders: number;
    otherPayRevenue: number;
    otherPayOrders: number;
    cashlessMixPct: number;
    reconciledCogs: number;
    cogsReceiptMatchedPct: number;
    cogsMachineFallbackPct: number;
    grossProfit: number;
    grossMarginPct: number;
    bankCashlessCredits: number;
    cashlessBankVariance: number;
    operatingExpensesTotal: number;
    operatingExpensesBreakdown: ReportMonthlyExpense;
    scopedMonthKeys: string[];
    monthsWithExpensesCount: number;
    netProfit: number;
    netMarginPct: number;
    periodCapexTotal: number;
    periodCapexCount: number;
    totalCapexInvested: number;
    capexItemCount: number;
    cumulativeRevenue: number;
    cumulativeCogs: number;
    cumulativeGrossProfit: number;
    cumulativeOpex: number;
    cumulativeNetOpProfit: number;
    cumulativeActiveMonths: number;
    avgMonthlyNetOpProfit: number;
    roiRecoveredPct: number;
    roiRemainingAmount: number;
    estimatedMonthsToRoi: number | null;
    estimatedRoiMonth: string | null;
    roiBreakEvenReached: boolean;
    peakHour: ReportTimeBucket | null;
    bestDow: ReportTimeBucket | null;
    totalTrackedSkus: number;
    outOfStockCount: number;
    criticalStockCount: number;
    lowStockCount: number;
    totalInStockUnits: number;
    totalStockValue: number;
    countedSkusCount: number;
    totalVarianceUnits: number;
    totalVarianceValue: number;
    uncategorizedProductCount: number;
  };
  categoryGroups: ReportCategoryGroupRow[];
  subCategories: ReportSubCategoryRow[];
  products: ReportProductKpiRow[];
  slowMovers: ReportStockAlertRow[];
  stockAlerts: ReportStockAlertRow[];
  machines: ReportMachineKpiRow[];
  hourly: ReportTimeBucket[];
  weekday: ReportTimeBucket[];
  allKnownProducts: string[];
}

const DOW_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

function isCashPayment(payment: string): boolean {
  return /\b(?:cash|coin|coins|note|notes|bill|tunai|wang)\b/i.test(payment || '');
}

function isCashlessPayment(payment: string): boolean {
  const p = String(payment || '');
  if (!p || isCashPayment(p)) return false;
  return /qr|duitnow|tng|touch|boost|grab|shopee|card|visa|master|debit|credit|wallet|alipay|wechat|online|fpx|cashless|paywave|mydebit|ewallet/i.test(
    p,
  );
}

function isCashlessBankCredit(b: ReportBankInput): boolean {
  if (!(b.credit > 0)) return false;
  if (b.isQR) return true;
  const hay = `${b.category || ''} ${b.description || ''}`;
  return /qr|duitnow|tng|touch|boost|grab|shopee|merchant|vending|e-?wallet|fpx|settlement|pos\s*credit|ipay/i.test(
    hay,
  );
}

function isRowFailed(s: ReportSaleInput): boolean {
  return Boolean(s.refunded) || isFailedSale(s as unknown as VendingSaleRow);
}

export function sumMonthlyExpense(e?: ReportMonthlyExpense | null): number {
  if (!e) return 0;
  return round2(
    (e.rent || 0) +
      (e.electricity || 0) +
      (e.telemetry || 0) +
      (e.restockTransport || 0) +
      (e.other || 0),
  );
}

export function sumCapexItems(items?: Array<{ amount?: number }> | null): number {
  if (!Array.isArray(items) || items.length === 0) return 0;
  return round2(items.reduce((a, c) => a + (c?.amount || 0), 0));
}

function addMonthsYm(ym: string, offsetMonths: number): string | null {
  if (!/^\d{4}-\d{2}$/.test(ym) || !Number.isFinite(offsetMonths)) return null;
  const [y, m] = ym.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1 + offsetMonths, 1));
  const yy = dt.getUTCFullYear();
  const mm = String(dt.getUTCMonth() + 1).padStart(2, '0');
  return `${yy}-${mm}`;
}

export function computeReportVendingAnalytics(params: {
  filteredSales: ReportSaleInput[];
  filteredBank: ReportBankInput[];
  scopedReceipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>>;
  scopedFilePurchases: PurchaseLine[];
  scopedAllSales: VendingSaleRow[];
  scopedMappings: Record<string, string>;
  scopedStockEdits: Record<string, VendingStockEdit>;
  reportPrefs: ReportVendingPrefs;
  catalogProducts?: CatalogProduct[];
  explicitMonthKeys?: string[];
  machineFilter?: string;
  capexPeriod?: { mode: 'all' | 'month' | 'range'; month?: string; fromMonth?: string; toMonth?: string };
}): ReportVendingAnalytics {
  const {
    filteredSales,
    filteredBank,
    scopedReceipts,
    scopedFilePurchases,
    scopedAllSales,
    scopedMappings,
    scopedStockEdits,
    reportPrefs,
    catalogProducts = [],
    explicitMonthKeys,
    machineFilter = 'all',
    capexPeriod,
  } = params;

  const catalogIndex = catalogProducts.length ? buildCatalogIndex(catalogProducts) : null;

  // 1. Stock & Reconciled Unit Cost Bridge (read-only across scoped inventory)
  const stockRecon = computeStockReconciliation({
    receipts: scopedReceipts,
    filePurchases: scopedFilePurchases,
    sales: scopedAllSales,
    mappings: scopedMappings,
    stockEdits: scopedStockEdits,
    products: catalogProducts,
  });

  const skuByKey = new Map<string, StockSkuRow>();
  stockRecon.skus.forEach((sku) => {
    skuByKey.set(sku.skuKey, sku);
  });

  const saleMatchByNormProd = new Map<string, StockSkuRow>();
  stockRecon.saleMatches.forEach((m) => {
    if (m.matchedSkuKey && m.matchedSkuKey !== '__IGNORE__') {
      const sku = skuByKey.get(m.matchedSkuKey);
      if (sku) {
        saleMatchByNormProd.set(normKey(m.productClean), sku);
      }
    }
  });

  // 2. Partition filtered sales into valid vs failed/refunded
  const validSales: ReportSaleInput[] = [];
  let failedOrderCount = 0;
  let failedAmount = 0;
  let refundedCount = 0;
  let refundedAmount = 0;
  let unrefundedCount = 0;
  let unrefundedAmount = 0;

  for (const s of filteredSales) {
    const failed = isRowFailed(s);
    if (failed) {
      failedOrderCount += 1;
      failedAmount = round2(failedAmount + (s.sales || 0));
      if (s.refunded || /refund/i.test(s.status || '')) {
        refundedCount += 1;
        refundedAmount = round2(refundedAmount + (s.sales || 0));
      } else {
        unrefundedCount += 1;
        unrefundedAmount = round2(unrefundedAmount + (s.sales || 0));
      }
      continue;
    }
    validSales.push(s);
  }

  const activeDaySet = new Set<string>();
  const monthSet = new Set<string>();
  validSales.forEach((s) => {
    if (s.dateIso) {
      activeDaySet.add(s.dateIso);
      if (/^\d{4}-\d{2}/.test(s.dateIso)) monthSet.add(s.dateIso.slice(0, 7));
    }
  });
  if (explicitMonthKeys && explicitMonthKeys.length > 0) {
    explicitMonthKeys.forEach((m) => {
      if (/^\d{4}-\d{2}$/.test(m)) monthSet.add(m);
    });
  }
  const scopedMonthKeys = [...monthSet].sort();

  const activeDays = activeDaySet.size;
  const totalSalesRevenue = round2(validSales.reduce((a, s) => a + (s.sales || 0), 0));
  const totalUnitsSold = validSales.reduce((a, s) => a + (s.qty || 0), 0);
  const validOrderCount = validSales.length;
  const totalAttemptedOrders = filteredSales.length;
  const vendSuccessRatePct =
    totalAttemptedOrders > 0 ? round2((validOrderCount / totalAttemptedOrders) * 100) : 100;
  const dailyAvgRevenue = activeDays > 0 ? round2(totalSalesRevenue / activeDays) : 0;
  const dailyAvgUnits = activeDays > 0 ? round2(totalUnitsSold / activeDays) : 0;
  const avgTransactionValue = validOrderCount > 0 ? round2(totalSalesRevenue / validOrderCount) : 0;

  // 3. Payment mix & Bank Cashless reconciliation
  let cashlessRevenue = 0;
  let cashlessOrders = 0;
  let cashRevenue = 0;
  let cashOrders = 0;
  let otherPayRevenue = 0;
  let otherPayOrders = 0;

  // 4. COGS, Product, Machine, Hourly, Weekday accumulators
  let reconciledCogs = 0;
  let revenueWithReceiptCost = 0;
  let revenueWithMachineCost = 0;

  const prodAccMap = new Map<
    string,
    {
      product: string;
      normProductKey: string;
      catalogProduct: CatalogProduct | null;
      unitsSold: number;
      orderCount: number;
      revenue: number;
      cogs: number;
      receiptUnitSum: number;
      receiptUnits: number;
      machineCostSum: number;
      machineUnits: number;
      lastSaleDate: string;
      machines: Set<string>;
      sku: StockSkuRow | null;
    }
  >();

  const machineAccMap = new Map<
    string,
    {
      machine: string;
      validOrders: number;
      failedOrders: number;
      unitsSold: number;
      revenue: number;
      cogs: number;
      cashlessRevenue: number;
      days: Set<string>;
    }
  >();

  const ensureMachine = (name: string) => {
    const key = (name || 'Main machine').trim() || 'Main machine';
    let m = machineAccMap.get(key);
    if (!m) {
      m = {
        machine: key,
        validOrders: 0,
        failedOrders: 0,
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
        cashlessRevenue: 0,
        days: new Set(),
      };
      machineAccMap.set(key, m);
    }
    return m;
  };

  for (const s of filteredSales) {
    if (isRowFailed(s)) {
      ensureMachine(s.machine).failedOrders += 1;
    }
  }

  const hourly: ReportTimeBucket[] = Array.from({ length: 24 }, (_, hr) => ({
    key: hr,
    label: `${String(hr).padStart(2, '0')}:00`,
    orders: 0,
    units: 0,
    revenue: 0,
  }));

  const weekday: ReportTimeBucket[] = DOW_LABELS.map((lbl, dow) => ({
    key: dow,
    label: lbl,
    orders: 0,
    units: 0,
    revenue: 0,
  }));

  for (const s of validSales) {
    const qty = s.qty || 1;
    const rev = s.sales || 0;
    const payCash = isCashPayment(s.payment);
    const payCashless = isCashlessPayment(s.payment);

    if (payCashless) {
      cashlessRevenue = round2(cashlessRevenue + rev);
      cashlessOrders += 1;
    } else if (payCash) {
      cashRevenue = round2(cashRevenue + rev);
      cashOrders += 1;
    } else {
      otherPayRevenue = round2(otherPayRevenue + rev);
      otherPayOrders += 1;
    }

    const rawProdName = s.product || 'Unknown Product';
    const normRawProd = normKey(rawProdName);
    const matchedSku = saleMatchByNormProd.get(normRawProd) || null;
    const matchedCatalog =
      (matchedSku?.catalogProductId && catalogIndex?.byId.get(matchedSku.catalogProductId)) ||
      (catalogIndex
        ? matchCatalogProductForVendingName(
            rawProdName,
            scopedMappings,
            catalogProducts,
            catalogIndex,
          )?.product ?? null
        : null);
    const canonicalProductName = matchedCatalog
      ? formatCatalogProductLabel(matchedCatalog)
      : rawProdName;
    const prodGroupKey = matchedCatalog ? `cat:${matchedCatalog.id}` : normRawProd;

    const purchaseUnitCost = matchedSku?.avgUnitCost ?? null;

    let lineCost = 0;
    if (purchaseUnitCost != null && purchaseUnitCost >= 0) {
      lineCost = round2(purchaseUnitCost * qty);
      revenueWithReceiptCost = round2(revenueWithReceiptCost + rev);
    }
    reconciledCogs = round2(reconciledCogs + lineCost);

    let pa = prodAccMap.get(prodGroupKey);
    if (!pa) {
      pa = {
        product: canonicalProductName,
        normProductKey: prodGroupKey,
        catalogProduct: matchedCatalog,
        unitsSold: 0,
        orderCount: 0,
        revenue: 0,
        cogs: 0,
        receiptUnitSum: 0,
        receiptUnits: 0,
        machineCostSum: 0,
        machineUnits: 0,
        lastSaleDate: s.dateIso || '',
        machines: new Set(),
        sku: matchedSku,
      };
      prodAccMap.set(prodGroupKey, pa);
    }
    pa.unitsSold += qty;
    pa.orderCount += 1;
    pa.revenue = round2(pa.revenue + rev);
    pa.cogs = round2(pa.cogs + lineCost);
    if (purchaseUnitCost != null && purchaseUnitCost >= 0) {
      pa.receiptUnitSum += purchaseUnitCost * qty;
      pa.receiptUnits += qty;
    }
    if (s.dateIso && s.dateIso > pa.lastSaleDate) pa.lastSaleDate = s.dateIso;
    if (s.machine) pa.machines.add(s.machine);
    if (!pa.sku && matchedSku) pa.sku = matchedSku;
    if (!pa.catalogProduct && matchedCatalog) pa.catalogProduct = matchedCatalog;

    const ma = ensureMachine(s.machine);
    ma.validOrders += 1;
    ma.unitsSold += qty;
    ma.revenue = round2(ma.revenue + rev);
    ma.cogs = round2(ma.cogs + lineCost);
    if (payCashless) ma.cashlessRevenue = round2(ma.cashlessRevenue + rev);
    if (s.dateIso) ma.days.add(s.dateIso);

    const hr = Number.isInteger(s.hour) && s.hour >= 0 && s.hour <= 23 ? s.hour : 12;
    hourly[hr].orders += 1;
    hourly[hr].units += qty;
    hourly[hr].revenue = round2(hourly[hr].revenue + rev);

    const dw = Number.isInteger(s.dow) && s.dow >= 0 && s.dow <= 6 ? s.dow : 0;
    weekday[dw].orders += 1;
    weekday[dw].units += qty;
    weekday[dw].revenue = round2(weekday[dw].revenue + rev);
  }

  const cashlessMixPct =
    totalSalesRevenue > 0 ? round2((cashlessRevenue / totalSalesRevenue) * 100) : 0;
  const cogsReceiptMatchedPct =
    totalSalesRevenue > 0 ? round2((revenueWithReceiptCost / totalSalesRevenue) * 100) : 0;
  const cogsMachineFallbackPct =
    totalSalesRevenue > 0 ? round2((revenueWithMachineCost / totalSalesRevenue) * 100) : 0;
  const grossProfit = round2(totalSalesRevenue - reconciledCogs);
  const grossMarginPct =
    totalSalesRevenue > 0 ? round2((grossProfit / totalSalesRevenue) * 100) : 0;

  const bankCashlessCredits = round2(
    filteredBank
      .filter(isCashlessBankCredit)
      .reduce((a, b) => a + (b.credit || 0), 0),
  );
  const cashlessBankVariance = round2(bankCashlessCredits - cashlessRevenue);

  // 5. Operating Expenses across scoped months (report-only)
  const operatingExpensesBreakdown: ReportMonthlyExpense = {
    rent: 0,
    electricity: 0,
    telemetry: 0,
    restockTransport: 0,
    other: 0,
  };
  let monthsWithExpensesCount = 0;
  scopedMonthKeys.forEach((mk) => {
    const e = reportPrefs.monthlyExpenses[mk];
    if (!e) return;
    const t = sumMonthlyExpense(e);
    if (t > 0) monthsWithExpensesCount += 1;
    operatingExpensesBreakdown.rent = round2(operatingExpensesBreakdown.rent + (e.rent || 0));
    operatingExpensesBreakdown.electricity = round2(
      operatingExpensesBreakdown.electricity + (e.electricity || 0),
    );
    operatingExpensesBreakdown.telemetry = round2(
      operatingExpensesBreakdown.telemetry + (e.telemetry || 0),
    );
    operatingExpensesBreakdown.restockTransport = round2(
      operatingExpensesBreakdown.restockTransport + (e.restockTransport || 0),
    );
    operatingExpensesBreakdown.other = round2(operatingExpensesBreakdown.other + (e.other || 0));
  });
  const operatingExpensesTotal = sumMonthlyExpense(operatingExpensesBreakdown);
  const netProfit = round2(grossProfit - operatingExpensesTotal);
  const netMarginPct = totalSalesRevenue > 0 ? round2((netProfit / totalSalesRevenue) * 100) : 0;

  // 5b. CAPEX & Cumulative ROI / Payback Tracker
  const allCapex = reportPrefs.capexItems || [];
  const machineScopedCapex =
    machineFilter && machineFilter !== 'all'
      ? allCapex.filter((c) => c.machine === machineFilter)
      : allCapex;

  const upToMonth =
    capexPeriod?.mode === 'month' && capexPeriod.month
      ? capexPeriod.month
      : capexPeriod?.mode === 'range' && capexPeriod.toMonth
        ? capexPeriod.toMonth
        : '';

  const periodCapexItems = machineScopedCapex.filter((c) => {
    if (capexPeriod?.mode === 'month' && capexPeriod.month) {
      return c.month === capexPeriod.month;
    }
    if (capexPeriod?.mode === 'range') {
      if (capexPeriod.fromMonth && c.month < capexPeriod.fromMonth) return false;
      if (capexPeriod.toMonth && c.month > capexPeriod.toMonth) return false;
    }
    return true;
  });
  const periodCapexTotal = sumCapexItems(periodCapexItems);
  const periodCapexCount = periodCapexItems.length;

  const cumCapexItems = upToMonth
    ? machineScopedCapex.filter((c) => c.month <= upToMonth)
    : machineScopedCapex;
  const totalCapexInvested = sumCapexItems(cumCapexItems);
  const capexItemCount = cumCapexItems.length;

  let cumulativeRevenue = 0;
  let cumulativeCogs = 0;
  const cumSalesMonths = new Set<string>();
  for (const s of scopedAllSales) {
    if (Boolean(s.refunded) || isFailedSale(s)) continue;
    if (machineFilter && machineFilter !== 'all') {
      const m = (s.machine || 'Main machine').trim() || 'Main machine';
      if (m !== machineFilter) continue;
    }
    const ym = /^\d{4}-\d{2}/.test(s.dateIso || '') ? s.dateIso.slice(0, 7) : '';
    if (upToMonth && ym && ym > upToMonth) continue;
    if (ym) cumSalesMonths.add(ym);
    const qty = s.qty || 1;
    const rev = s.sales || 0;
    cumulativeRevenue = round2(cumulativeRevenue + rev);
    const rawName = s.productClean || s.productRaw || 'Unknown Product';
    const matchedSku = saleMatchByNormProd.get(normKey(rawName)) || null;
    const cpu = matchedSku?.avgUnitCost ?? null;
    if (cpu != null && cpu >= 0) {
      cumulativeCogs = round2(cumulativeCogs + cpu * qty);
    }
  }

  let cumulativeOpex = 0;
  Object.entries(reportPrefs.monthlyExpenses || {}).forEach(([mk, exp]) => {
    if (!/^\d{4}-\d{2}$/.test(mk)) return;
    if (upToMonth && mk > upToMonth) return;
    cumulativeOpex = round2(cumulativeOpex + sumMonthlyExpense(exp));
  });

  const cumulativeGrossProfit = round2(cumulativeRevenue - cumulativeCogs);
  const cumulativeNetOpProfit = round2(cumulativeGrossProfit - cumulativeOpex);
  const cumulativeActiveMonths = cumSalesMonths.size;
  const avgMonthlyNetOpProfit =
    cumulativeActiveMonths > 0 ? round2(cumulativeNetOpProfit / cumulativeActiveMonths) : 0;
  const roiBreakEvenReached =
    totalCapexInvested > 0 && cumulativeNetOpProfit >= totalCapexInvested;
  const roiRemainingAmount =
    totalCapexInvested > 0 ? round2(Math.max(0, totalCapexInvested - cumulativeNetOpProfit)) : 0;
  const roiRecoveredPct =
    totalCapexInvested > 0
      ? round2(Math.max(0, (cumulativeNetOpProfit / totalCapexInvested) * 100))
      : 0;
  const estimatedMonthsToRoi =
    totalCapexInvested <= 0
      ? null
      : roiBreakEvenReached
        ? 0
        : avgMonthlyNetOpProfit > 0
          ? round2(roiRemainingAmount / avgMonthlyNetOpProfit)
          : null;
  const latestCumMonth =
    [...cumSalesMonths].sort().pop() ||
    upToMonth ||
    cumCapexItems.map((c) => c.month).sort().pop() ||
    '';
  const estimatedRoiMonth =
    estimatedMonthsToRoi != null && estimatedMonthsToRoi > 0 && latestCumMonth
      ? addMonthsYm(latestCumMonth, Math.ceil(estimatedMonthsToRoi))
      : null;

  // 6. Products + Category Rollups
  const products: ReportProductKpiRow[] = [];
  const allKnownProductMap = new Map<string, string>();
  const skuDailyVelocityMap = new Map<string, number>();

  for (const pa of prodAccMap.values()) {
    allKnownProductMap.set(pa.normProductKey, pa.product);
    const matchedCatalog =
      pa.catalogProduct ||
      (pa.sku?.catalogProductId && catalogIndex?.byId.get(pa.sku.catalogProductId)) ||
      (catalogIndex
        ? matchCatalogProductForVendingName(
            pa.product,
            scopedMappings,
            catalogProducts,
            catalogIndex,
          )?.product ?? null
        : null);
    const cat = classifyReportProductWithCatalog(pa.product, matchedCatalog, reportPrefs);
    const avgPrice = pa.unitsSold > 0 ? round2(pa.revenue / pa.unitsSold) : 0;
    const costSource: 'purchase' | 'missing' = pa.receiptUnits > 0 ? 'purchase' : 'missing';
    const unitCost =
      pa.receiptUnits > 0 ? round2(pa.receiptUnitSum / pa.receiptUnits) : null;
    const gp = round2(pa.revenue - pa.cogs);
    const gmPct =
      costSource === 'purchase' && pa.revenue > 0 ? round2((gp / pa.revenue) * 100) : null;

    const dailyVel = activeDays > 0 ? pa.unitsSold / activeDays : 0;
    if (pa.sku) {
      skuDailyVelocityMap.set(
        pa.sku.skuKey,
        (skuDailyVelocityMap.get(pa.sku.skuKey) || 0) + dailyVel,
      );
    }

    const inStock = pa.sku ? pa.sku.inStock : null;
    let daysRemaining: number | null = null;
    let stockRisk: StockRiskLevel = 'untracked';
    if (inStock != null) {
      if (inStock <= 0) {
        stockRisk = 'out';
        daysRemaining = 0;
      } else if (dailyVel > 0) {
        daysRemaining = round2(inStock / dailyVel);
        stockRisk = daysRemaining < 3 ? 'critical' : daysRemaining < 7 ? 'low' : 'healthy';
      } else {
        stockRisk = inStock <= 5 ? 'low' : 'healthy';
      }
    }

    products.push({
      product: pa.product,
      normProductKey: pa.normProductKey,
      group: cat.group,
      subCategory: cat.subCategory,
      categorySource: cat.source,
      unitsSold: pa.unitsSold,
      orderCount: pa.orderCount,
      avgPrice,
      revenue: pa.revenue,
      unitCost,
      costSource,
      cogs: pa.cogs,
      grossProfit: gp,
      grossMarginPct: gmPct,
      inStock,
      daysRemaining,
      stockRisk,
      lastSaleDate: pa.lastSaleDate,
      machines: [...pa.machines].sort(),
    });
  }
  products.sort((a, b) => b.revenue - a.revenue);

  // Also ensure every tracked SKU and every scoped sale appears in allKnownProducts
  stockRecon.skus.forEach((sku) => {
    const cat =
      sku.catalogProductId && catalogIndex
        ? catalogIndex.byId.get(sku.catalogProductId) || null
        : null;
    const k = cat ? `cat:${cat.id}` : normKey(sku.productName);
    const label = cat ? formatCatalogProductLabel(cat) : sku.productName;
    if (k && !allKnownProductMap.has(k)) allKnownProductMap.set(k, label);
  });
  scopedAllSales.forEach((s) => {
    const n = s.productClean || s.productRaw || '';
    const cat =
      n && catalogIndex
        ? matchCatalogProductForVendingName(
            n,
            scopedMappings,
            catalogProducts,
            catalogIndex,
          )?.product || null
        : null;
    const k = cat ? `cat:${cat.id}` : normKey(n);
    const label = cat ? formatCatalogProductLabel(cat) : n;
    if (k && !allKnownProductMap.has(k)) allKnownProductMap.set(k, label);
  });

  // Group & Sub-category Rollups
  const groupAcc = new Map<
    ProductCategoryGroup,
    { skuSet: Set<string>; unitsSold: number; revenue: number; cogs: number }
  >();
  REPORT_CATEGORY_GROUPS.forEach((g) => {
    groupAcc.set(g, { skuSet: new Set(), unitsSold: 0, revenue: 0, cogs: 0 });
  });

  const subAcc = new Map<
    ProductSubCategory,
    {
      group: ProductCategoryGroup;
      skuSet: Set<string>;
      unitsSold: number;
      revenue: number;
      cogs: number;
    }
  >();

  for (const p of products) {
    const ga = groupAcc.get(p.group)!;
    ga.skuSet.add(p.normProductKey);
    ga.unitsSold += p.unitsSold;
    ga.revenue = round2(ga.revenue + p.revenue);
    ga.cogs = round2(ga.cogs + p.cogs);

    let sa = subAcc.get(p.subCategory);
    if (!sa) {
      sa = {
        group: p.group,
        skuSet: new Set(),
        unitsSold: 0,
        revenue: 0,
        cogs: 0,
      };
      subAcc.set(p.subCategory, sa);
    }
    sa.skuSet.add(p.normProductKey);
    sa.unitsSold += p.unitsSold;
    sa.revenue = round2(sa.revenue + p.revenue);
    sa.cogs = round2(sa.cogs + p.cogs);
  }

  const categoryGroups: ReportCategoryGroupRow[] = REPORT_CATEGORY_GROUPS.map((g) => {
    const a = groupAcc.get(g)!;
    const gp = round2(a.revenue - a.cogs);
    return {
      group: g,
      skuCount: a.skuSet.size,
      unitsSold: a.unitsSold,
      revenue: a.revenue,
      revenueSharePct: totalSalesRevenue > 0 ? round2((a.revenue / totalSalesRevenue) * 100) : 0,
      cogs: a.cogs,
      grossProfit: gp,
      grossMarginPct: a.revenue > 0 ? round2((gp / a.revenue) * 100) : 0,
    };
  });

  const subCategories: ReportSubCategoryRow[] = [...subAcc.entries()]
    .map(([subCategory, a]) => {
      const gp = round2(a.revenue - a.cogs);
      return {
        group: a.group,
        subCategory,
        skuCount: a.skuSet.size,
        unitsSold: a.unitsSold,
        revenue: a.revenue,
        revenueSharePct: totalSalesRevenue > 0 ? round2((a.revenue / totalSalesRevenue) * 100) : 0,
        cogs: a.cogs,
        grossProfit: gp,
        grossMarginPct: a.revenue > 0 ? round2((gp / a.revenue) * 100) : 0,
        avgPrice: a.unitsSold > 0 ? round2(a.revenue / a.unitsSold) : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  // 7. Machine Leaderboard
  const machines: ReportMachineKpiRow[] = [...machineAccMap.values()]
    .map((m) => {
      const attempts = m.validOrders + m.failedOrders;
      const gp = round2(m.revenue - m.cogs);
      const daysCount = m.days.size;
      return {
        machine: m.machine,
        validOrders: m.validOrders,
        failedOrders: m.failedOrders,
        successRatePct: attempts > 0 ? round2((m.validOrders / attempts) * 100) : 100,
        unitsSold: m.unitsSold,
        revenue: m.revenue,
        revenueSharePct: totalSalesRevenue > 0 ? round2((m.revenue / totalSalesRevenue) * 100) : 0,
        cogs: m.cogs,
        grossProfit: gp,
        grossMarginPct: m.revenue > 0 ? round2((gp / m.revenue) * 100) : 0,
        cashlessRevenue: m.cashlessRevenue,
        cashlessPct: m.revenue > 0 ? round2((m.cashlessRevenue / m.revenue) * 100) : 0,
        avgTicket: m.validOrders > 0 ? round2(m.revenue / m.validOrders) : 0,
        activeDays: daysCount,
        dailyAvgRevenue: daysCount > 0 ? round2(m.revenue / daysCount) : 0,
      };
    })
    .sort((a, b) => b.revenue - a.revenue);

  // 8. Stock Health, Stockout Risk, Variance & Slow Movers
  let outOfStockCount = 0;
  let criticalStockCount = 0;
  let lowStockCount = 0;
  let countedSkusCount = 0;
  let totalVarianceUnits = 0;
  let totalVarianceValue = 0;

  const stockAlertsAll: ReportStockAlertRow[] = stockRecon.skus.map((sku) => {
    const matchedCatalog =
      sku.catalogProductId && catalogIndex ? catalogIndex.byId.get(sku.catalogProductId) || null : null;
    const cat = classifyReportProductWithCatalog(sku.productName, matchedCatalog, reportPrefs);
    const vel = round2(skuDailyVelocityMap.get(sku.skuKey) || 0);
    let daysRemaining: number | null = null;
    let risk: StockRiskLevel = 'healthy';
    if (sku.inStock <= 0) {
      risk = 'out';
      daysRemaining = 0;
      outOfStockCount += 1;
    } else if (vel > 0) {
      daysRemaining = round2(sku.inStock / vel);
      if (daysRemaining < 3) {
        risk = 'critical';
        criticalStockCount += 1;
      } else if (daysRemaining < 7) {
        risk = 'low';
        lowStockCount += 1;
      }
    } else if (sku.inStock <= 5) {
      risk = 'low';
      lowStockCount += 1;
    }

    if (typeof sku.counted === 'number' && typeof sku.diff === 'number') {
      countedSkusCount += 1;
      totalVarianceUnits = round2(totalVarianceUnits + sku.diff);
      if (sku.avgUnitCost != null) {
        totalVarianceValue = round2(totalVarianceValue + sku.diff * sku.avgUnitCost);
      }
    }

    return {
      skuKey: sku.skuKey,
      productName: sku.productName,
      sizeLabel: sku.sizeLabel,
      group: cat.group,
      subCategory: cat.subCategory,
      bought: sku.bought,
      sold: sku.sold,
      inStock: sku.inStock,
      counted: sku.counted,
      diff: sku.diff,
      avgUnitCost: sku.avgUnitCost,
      stockValue: sku.stockValue,
      dailyVelocity: vel,
      daysRemaining,
      risk,
    };
  });

  const riskOrder: Record<StockRiskLevel, number> = {
    out: 0,
    critical: 1,
    low: 2,
    healthy: 3,
    untracked: 4,
  };

  const stockAlerts = stockAlertsAll
    .filter((r) => r.risk === 'out' || r.risk === 'critical' || r.risk === 'low')
    .sort(
      (a, b) =>
        riskOrder[a.risk] - riskOrder[b.risk] ||
        (a.daysRemaining ?? 999) - (b.daysRemaining ?? 999),
    );

  const slowMovers = stockAlertsAll
    .filter((r) => r.inStock > 0 && r.dailyVelocity <= 0.15)
    .sort((a, b) => (b.stockValue ?? b.inStock) - (a.stockValue ?? a.inStock));

  const peakHour =
    validOrderCount > 0
      ? hourly.slice().sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)[0]
      : null;
  const bestDow =
    validOrderCount > 0
      ? weekday.slice().sort((a, b) => b.revenue - a.revenue || b.orders - a.orders)[0]
      : null;

  const allKnownProducts = [...allKnownProductMap.values()].sort((a, b) => a.localeCompare(b));
  const uncategorizedProductCount = allKnownProducts.filter((name) => {
    const matchedCat = catalogIndex
      ? catalogIndex.byNameOnly.get(normCatalogText(name))?.[0] ||
        matchCatalogProductForVendingName(name, scopedMappings, catalogProducts, catalogIndex)?.product ||
        null
      : null;
    return classifyReportProductWithCatalog(name, matchedCat, reportPrefs).group === 'Other';
  }).length;

  return {
    kpis: {
      hasSales: filteredSales.length > 0,
      totalSalesRevenue,
      totalUnitsSold,
      validOrderCount,
      totalAttemptedOrders,
      activeDays,
      dailyAvgRevenue,
      dailyAvgUnits,
      avgTransactionValue,
      failedOrderCount,
      failedAmount,
      unrefundedCount,
      unrefundedAmount,
      refundedCount,
      refundedAmount,
      vendSuccessRatePct,
      cashlessRevenue,
      cashlessOrders,
      cashRevenue,
      cashOrders,
      otherPayRevenue,
      otherPayOrders,
      cashlessMixPct,
      reconciledCogs,
      cogsReceiptMatchedPct,
      cogsMachineFallbackPct,
      grossProfit,
      grossMarginPct,
      bankCashlessCredits,
      cashlessBankVariance,
      operatingExpensesTotal,
      operatingExpensesBreakdown,
      scopedMonthKeys,
      monthsWithExpensesCount,
      netProfit,
      netMarginPct,
      periodCapexTotal,
      periodCapexCount,
      totalCapexInvested,
      capexItemCount,
      cumulativeRevenue,
      cumulativeCogs,
      cumulativeGrossProfit,
      cumulativeOpex,
      cumulativeNetOpProfit,
      cumulativeActiveMonths,
      avgMonthlyNetOpProfit,
      roiRecoveredPct,
      roiRemainingAmount,
      estimatedMonthsToRoi,
      estimatedRoiMonth,
      roiBreakEvenReached,
      peakHour,
      bestDow,
      totalTrackedSkus: stockRecon.skus.length,
      outOfStockCount,
      criticalStockCount,
      lowStockCount,
      totalInStockUnits: stockRecon.totals.totalInStockUnits,
      totalStockValue: stockRecon.totals.totalStockValue,
      countedSkusCount,
      totalVarianceUnits,
      totalVarianceValue,
      uncategorizedProductCount,
    },
    categoryGroups,
    subCategories,
    products,
    slowMovers,
    stockAlerts,
    machines,
    hourly,
    weekday,
    allKnownProducts,
  };
}

