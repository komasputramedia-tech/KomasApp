import ExcelJS from 'exceljs';
import type {
  CatalogProduct,
  CatalogProductInput,
  MemoryItem,
  ProductCategoryGroup,
  ProductSubCategory,
  ReceiptRecord,
  ReportVendingPrefs,
  VendingSaleRow,
  VendingWorkspaceData,
  WorkspaceArchiveRecord,
} from '../types/app.ts';
import {
  CAT_MAP_PREFIX,
  CAT_SKU_PREFIX,
  IGNORE_SKU_VALUE,
  SKU_MAP_PREFIX,
  buildCatalogIndex,
  catalogSkuKey,
  cleanProductForStock,
  extractSizeWeight,
  formatCatalogProductLabel,
  matchCatalogProductForReceiptItem,
  matchCatalogProductForVendingName,
  normCatalogBarcode,
  normCatalogText,
  normalizeCatalogSizeLabel,
  parseCatalogIdFromRef,
} from './stockCore.ts';
import {
  ALL_SUBCATEGORIES_BY_GROUP,
  REPORT_CATEGORY_GROUPS,
  classifyReportProduct,
  groupForSubCategory,
} from './reportKpiLogic.ts';
import {
  buildXlsx,
  triggerDownload,
  type ExcelSheetSpec,
  type SheetCell,
} from './storage.ts';

export {
  CAT_MAP_PREFIX,
  CAT_SKU_PREFIX,
  buildCatalogIndex,
  catalogSkuKey,
  formatCatalogProductLabel,
  matchCatalogProductForReceiptItem,
  matchCatalogProductForVendingName,
  normCatalogBarcode,
  normCatalogText,
  normalizeCatalogSizeLabel,
  parseCatalogIdFromRef,
};

export interface LegacyImportCandidate {
  key: string;
  selected: boolean;
  alreadyRegistered: boolean;
  matchedExistingId?: number;
  sources: string[];
  name: string;
  sizeLabel: string;
  brand: string;
  categoryGroup: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  defaultPack: number | null;
  barcode: string;
  supplierAliases: string[];
  vendingAliases: string[];
  notes: string;
}

export function computeLegacyMemoryCandidateKey(
  m: Pick<MemoryItem, 'name' | 'size' | 'desc'>,
): string | null {
  const cleanRaw = String(m?.name || '').trim();
  if (!cleanRaw) return null;
  const cleaned = cleanProductForStock(cleanRaw);
  const prodName = cleaned.productName || cleanRaw;
  const prodNorm = normCatalogText(prodName);
  if (!prodNorm) return null;
  const sizeParsed = m.size?.trim()
    ? normalizeCatalogSizeLabel(m.size)
    : extractSizeWeight(cleanRaw, m.desc || '');
  return `${prodNorm}::${sizeParsed.sizeKey}`;
}

export function collectLegacyProductCandidates(params: {
  existingProducts: CatalogProduct[];
  memory: Record<string, MemoryItem>;
  receipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>>;
  archives: WorkspaceArchiveRecord[];
  vendingData: VendingWorkspaceData;
  reportPrefs: ReportVendingPrefs;
  dismissedKeys?: string[] | Set<string>;
}): LegacyImportCandidate[] {
  const {
    existingProducts,
    memory,
    receipts,
    archives,
    vendingData,
    reportPrefs,
    dismissedKeys,
  } = params;

  const dismissedSet = new Set<string>(
    Array.from(dismissedKeys || [])
      .map((k) => String(k || '').trim().toUpperCase())
      .filter(Boolean),
  );

  const index = buildCatalogIndex(existingProducts);
  const candMap = new Map<
    string,
    {
      name: string;
      sizeLabel: string;
      sizeKey: string;
      brand: string;
      defaultPack: number | null;
      barcode: string;
      supplierAliases: Set<string>;
      vendingAliases: Set<string>;
      sources: Set<string>;
      notes: string;
    }
  >();

  const ensureCandidate = (
    rawName: string,
    opts?: {
      size?: string;
      desc?: string;
      brand?: string;
      pack?: number | null;
      barcode?: string;
      supplierAlias?: string;
      vendingAlias?: string;
      source: string;
      keepExactName?: boolean;
    },
  ) => {
    const cleanRaw = String(rawName || '').trim();
    if (!cleanRaw) return;
    const cleaned = opts?.keepExactName
      ? { productName: cleanRaw, productKey: normCatalogText(cleanRaw) }
      : cleanProductForStock(cleanRaw);
    const prodName = cleaned.productName || cleanRaw;
    const prodNorm = normCatalogText(prodName);
    if (!prodNorm) return;

    const sizeParsed = opts?.size?.trim()
      ? normalizeCatalogSizeLabel(opts.size)
      : extractSizeWeight(cleanRaw, opts?.desc || '');
    const candKey = `${prodNorm}::${sizeParsed.sizeKey}`;

    let entry = candMap.get(candKey);
    if (!entry) {
      entry = {
        name: prodName,
        sizeLabel: sizeParsed.sizeLabel,
        sizeKey: sizeParsed.sizeKey,
        brand: (opts?.brand || '').trim(),
        defaultPack:
          opts?.pack && Number.isFinite(opts.pack) && opts.pack > 0
            ? Math.round(opts.pack)
            : null,
        barcode: (opts?.barcode || '').trim(),
        supplierAliases: new Set<string>(),
        vendingAliases: new Set<string>(),
        sources: new Set<string>(),
        notes: (opts?.desc || '').trim(),
      };
      candMap.set(candKey, entry);
    } else {
      if (!entry.brand && opts?.brand?.trim()) entry.brand = opts.brand.trim();
      if (!entry.defaultPack && opts?.pack && opts.pack > 0) {
        entry.defaultPack = Math.round(opts.pack);
      }
      if (!entry.barcode && opts?.barcode?.trim()) entry.barcode = opts.barcode.trim();
      if (!entry.notes && opts?.desc?.trim()) entry.notes = opts.desc.trim();
    }

    if (opts?.supplierAlias?.trim()) entry.supplierAliases.add(opts.supplierAlias.trim());
    if (opts?.vendingAlias?.trim()) entry.vendingAliases.add(opts.vendingAlias.trim());
    entry.sources.add(opts?.source || 'Legacy');
  };

  // 1. Legacy Product Memory (rc_memory)
  Object.values(memory || {}).forEach((m) => {
    if (!m || !m.name?.trim()) return;
    ensureCandidate(m.name, {
      size: m.size,
      desc: m.desc,
      brand: m.brand,
      pack: m.pack ?? null,
      barcode: m.code,
      supplierAlias: m.name.trim(),
      source: 'Product memory',
    });
  });

  // 2. Active & Archived Receipts (items + breakdown splits)
  const allReceipts: Array<Omit<ReceiptRecord, 'blobs' | 'full'>> = [...receipts];
  archives.forEach((a) => {
    if (Array.isArray(a.receipts)) allReceipts.push(...a.receipts);
  });

  allReceipts.forEach((r) => {
    if (r.status === 'reading' || r.status === 'queued') return;
    (r.items || []).forEach((it) => {
      if (!it.name?.trim()) return;
      if (Array.isArray(it.breakdown) && it.breakdown.some((b) => b.name.trim() && b.units > 0)) {
        it.breakdown.forEach((b) => {
          if (!b.name.trim() || !(b.units > 0)) return;
          const bName = b.variant?.trim()
            ? b.name.toLowerCase().includes(b.variant.trim().toLowerCase())
              ? b.name.trim()
              : `${b.name.trim()} - ${b.variant.trim()}`
            : b.name.trim();
          ensureCandidate(bName, {
            size: b.size || it.size,
            brand: it.brand,
            source: 'Receipt breakdown',
            keepExactName: true,
          });
        });
      } else {
        ensureCandidate(it.name, {
          size: it.size,
          desc: it.desc,
          brand: it.brand,
          pack: it.pack,
          barcode: it.code,
          supplierAlias: it.name.trim(),
          source: 'Supplier receipts',
        });
      }
    });
  });

  // 3. Stock Edits (manual/carried stock items)
  const allStockEdits: Array<VendingWorkspaceData['stockEdits']> = [vendingData.stockEdits || {}];
  archives.forEach((a) => {
    if (a.vending?.stockEdits) allStockEdits.push(a.vending.stockEdits);
  });
  allStockEdits.forEach((edits) => {
    Object.entries(edits || {}).forEach(([k, v]) => {
      if (!v || k.startsWith('__raw__:')) return;
      if (v.productName?.trim()) {
        ensureCandidate(v.productName, {
          size: v.sizeLabel,
          source: 'Stock ledger',
          keepExactName: true,
        });
      }
    });
  });

  // 4. Vending sales + mappings to enrich vendingAliases
  const allMappings: Record<string, string> = {};
  archives
    .slice()
    .reverse()
    .forEach((a) => Object.assign(allMappings, a.vending?.mappings || {}));
  Object.assign(allMappings, vendingData.mappings || {});

  const allSales = [
    ...(vendingData.sales || []),
    ...archives.flatMap((a) => a.vending?.sales || []),
  ];
  const distinctMachineNames = new Set<string>();
  allSales.forEach((s) => {
    const nm = (s.productClean || s.productRaw || '').trim();
    if (nm) distinctMachineNames.add(nm);
  });

  distinctMachineNames.forEach((vmName) => {
    const rawTarget = allMappings[vmName];
    const skuTarget = allMappings[`${SKU_MAP_PREFIX}${vmName}`];
    if (skuTarget && skuTarget.includes('::') && !skuTarget.startsWith('__')) {
      const [pkPart, szPart] = skuTarget.split('::');
      const key = `${normCatalogText(pkPart)}::${szPart}`;
      const existing = candMap.get(key);
      if (existing) {
        existing.vendingAliases.add(vmName);
        existing.sources.add('Vending mapping');
        return;
      }
    }
    if (rawTarget && !rawTarget.startsWith('__')) {
      const cleaned = cleanProductForStock(rawTarget);
      const sz = extractSizeWeight(rawTarget);
      const key = `${normCatalogText(cleaned.productName)}::${sz.sizeKey}`;
      const existing = candMap.get(key);
      if (existing) {
        existing.vendingAliases.add(vmName);
        existing.sources.add('Vending mapping');
      }
    }
  });

  // Build sorted candidate list with category auto-classification & duplicate detection
  const results: LegacyImportCandidate[] = [];
  for (const [key, c] of candMap.entries()) {
    if (dismissedSet.has(key.toUpperCase())) continue;
    const cls = classifyReportProduct(c.name, reportPrefs);
    const matchedExisting = matchCatalogProductForReceiptItem(
      {
        code: c.barcode,
        name: c.name,
        size: c.sizeLabel,
        desc: c.notes,
      },
      existingProducts,
      index,
    );
    const alreadyRegistered = Boolean(matchedExisting);
    const subCategory = cls.subCategory;
    const categoryGroup =
      subCategory !== 'Uncategorized' ? groupForSubCategory(subCategory) : cls.group;

    results.push({
      key,
      selected: !alreadyRegistered,
      alreadyRegistered,
      matchedExistingId: matchedExisting?.id,
      sources: [...c.sources].sort(),
      name: c.name,
      sizeLabel: c.sizeLabel,
      brand: c.brand,
      categoryGroup,
      subCategory,
      defaultPack: c.defaultPack,
      barcode: c.barcode,
      supplierAliases: [...c.supplierAliases],
      vendingAliases: [...c.vendingAliases],
      notes: c.notes,
    });
  }

  return results.sort(
    (a, b) =>
      Number(a.alreadyRegistered) - Number(b.alreadyRegistered) ||
      a.name.localeCompare(b.name) ||
      a.sizeLabel.localeCompare(b.sizeLabel),
  );
}

export function sanitizeProductInputClient(
  raw: CatalogProductInput,
): CatalogProductInput {
  const name = String(raw.name || '').trim();
  const sz = normalizeCatalogSizeLabel(raw.sizeLabel);
  const sub = (raw.subCategory || 'Uncategorized') as ProductSubCategory;
  const grp =
    sub !== 'Uncategorized'
      ? groupForSubCategory(sub)
      : ((raw.categoryGroup || 'Other') as ProductCategoryGroup);
  const packNum =
    raw.defaultPack != null && Number.isFinite(Number(raw.defaultPack)) && Number(raw.defaultPack) > 0
      ? Math.round(Number(raw.defaultPack))
      : null;

  const dedupeStrings = (arr: string[] | undefined) => {
    const seen = new Set<string>();
    const out: string[] = [];
    (arr || []).forEach((s) => {
      const t = String(s || '').trim();
      const k = normCatalogText(t);
      if (t && k && !seen.has(k)) {
        seen.add(k);
        out.push(t);
      }
    });
    return out;
  };

  return {
    name,
    sizeLabel: sz.sizeLabel,
    brand: String(raw.brand || '').trim(),
    categoryGroup: grp,
    subCategory: sub,
    defaultPack: packNum,
    barcode: String(raw.barcode || '').trim(),
    supplierAliases: dedupeStrings(raw.supplierAliases),
    vendingAliases: dedupeStrings(raw.vendingAliases),
    active: raw.active !== false,
    notes: String(raw.notes || '').trim(),
  };
}

export interface UnlinkedVendingNameCandidate {
  name: string;
  normKey: string;
  sampleRaw: string;
  unitsSold: number;
  salesAmount: number;
  machines: string[];
  lastSaleDate: string;
  legacyMappedTarget: string;
}

const OLD_STOCK_MARKER = '__OLD_STOCK__';

export function collectUnlinkedVendingNames(params: {
  existingProducts: CatalogProduct[];
  sales: VendingSaleRow[];
  archives: WorkspaceArchiveRecord[];
  mappings: Record<string, string>;
}): UnlinkedVendingNameCandidate[] {
  const { existingProducts, sales, archives, mappings } = params;
  const index = buildCatalogIndex(existingProducts);

  const allMappings: Record<string, string> = {};
  archives
    .slice()
    .reverse()
    .forEach((a) => Object.assign(allMappings, a.vending?.mappings || {}));
  Object.assign(allMappings, mappings || {});

  const allSales: VendingSaleRow[] = [
    ...(sales || []),
    ...archives.flatMap((a) => a.vending?.sales || []),
  ];

  const grouped = new Map<
    string,
    {
      name: string;
      sampleRaw: string;
      unitsSold: number;
      salesAmount: number;
      machines: Set<string>;
      lastSaleDate: string;
    }
  >();

  for (const s of allSales) {
    if (/fail|error|cancel|refund|unsuccess|not\s*dispens/i.test(s.status || '')) {
      continue;
    }
    const clean = (s.productClean || s.productRaw || '').trim();
    if (!clean) continue;
    const nk = normCatalogText(clean);
    if (!nk) continue;

    let entry = grouped.get(nk);
    if (!entry) {
      entry = {
        name: clean,
        sampleRaw: (s.productRaw || clean).trim(),
        unitsSold: 0,
        salesAmount: 0,
        machines: new Set<string>(),
        lastSaleDate: s.dateIso || '',
      };
      grouped.set(nk, entry);
    }
    entry.unitsSold = Math.round((entry.unitsSold + (s.qty || 0)) * 100) / 100;
    entry.salesAmount = Math.round((entry.salesAmount + (s.sales || 0)) * 100) / 100;
    if (s.machine?.trim()) entry.machines.add(s.machine.trim());
    if (s.dateIso && s.dateIso > entry.lastSaleDate) {
      entry.lastSaleDate = s.dateIso;
    }
  }

  const out: UnlinkedVendingNameCandidate[] = [];
  for (const [nk, entry] of grouped.entries()) {
    const skuMap = allMappings[`${SKU_MAP_PREFIX}${entry.name}`];
    const vendMap = allMappings[entry.name];
    if (
      skuMap === IGNORE_SKU_VALUE ||
      skuMap === OLD_STOCK_MARKER ||
      vendMap === OLD_STOCK_MARKER ||
      vendMap === IGNORE_SKU_VALUE
    ) {
      continue;
    }

    const matched = matchCatalogProductForVendingName(
      entry.name,
      allMappings,
      existingProducts,
      index,
    );
    if (matched) continue;

    const legacyTarget =
      (skuMap && !skuMap.startsWith('__') && !skuMap.startsWith('cat:') ? skuMap : '') ||
      (vendMap && !vendMap.startsWith('__') && !vendMap.startsWith('cat:') ? vendMap : '');

    out.push({
      name: entry.name,
      normKey: nk,
      sampleRaw: entry.sampleRaw,
      unitsSold: entry.unitsSold,
      salesAmount: entry.salesAmount,
      machines: [...entry.machines].sort(),
      lastSaleDate: entry.lastSaleDate,
      legacyMappedTarget: legacyTarget,
    });
  }

  return out.sort((a, b) => b.unitsSold - a.unitsSold || a.name.localeCompare(b.name));
}

export async function exportCatalogProductsXlsx(
  exportedProducts: CatalogProduct[],
  allProducts: CatalogProduct[],
  filterSummary?: string,
): Promise<string> {
  const productHead: SheetCell[] = [
    'ID',
    'Product Name',
    'Size / Weight',
    'Brand',
    'Category Group',
    'Sub-Category',
    'Default Pack',
    'Barcode',
    'Status',
    'Supplier Aliases',
    'Vending Aliases',
    'Notes',
  ];

  const productRows: SheetCell[][] = exportedProducts.map((p) => [
    p.id,
    p.name,
    p.sizeLabel || 'Standard',
    p.brand || '',
    p.categoryGroup,
    p.subCategory,
    p.defaultPack ?? '',
    p.barcode || '',
    p.active ? 'Active' : 'Archived',
    (p.supplierAliases || []).join(', '),
    (p.vendingAliases || []).join(', '),
    p.notes || '',
  ]);

  // Category Summary sheet
  const catMap = new Map<
    string,
    {
      group: string;
      sub: string;
      total: number;
      active: number;
      archived: number;
      withBarcode: number;
      missingSizeOrPack: number;
    }
  >();
  for (const p of exportedProducts) {
    const key = `${p.categoryGroup}\t${p.subCategory}`;
    let row = catMap.get(key);
    if (!row) {
      row = {
        group: p.categoryGroup,
        sub: p.subCategory,
        total: 0,
        active: 0,
        archived: 0,
        withBarcode: 0,
        missingSizeOrPack: 0,
      };
      catMap.set(key, row);
    }
    row.total++;
    if (p.active) row.active++;
    else row.archived++;
    if (p.barcode?.trim()) row.withBarcode++;
    if (
      p.defaultPack == null ||
      !p.sizeLabel ||
      p.sizeLabel.toLowerCase() === 'standard'
    ) {
      row.missingSizeOrPack++;
    }
  }

  const catSorted = [...catMap.values()].sort(
    (a, b) => a.group.localeCompare(b.group) || a.sub.localeCompare(b.sub),
  );
  const catHead: SheetCell[] = [
    'Category Group',
    'Sub-Category',
    'Total Products',
    'Active',
    'Archived',
    'With Barcode',
    'Missing Size / Pack',
  ];
  const catDataStart = 2;
  const catDataEnd = catDataStart + Math.max(0, catSorted.length - 1);
  const catRows: SheetCell[][] = catSorted.map((c) => [
    c.group,
    c.sub,
    c.total,
    c.active,
    c.archived,
    c.withBarcode,
    c.missingSizeOrPack,
  ]);
  const catTotalRow: SheetCell[] = catSorted.length
    ? [
        'Total',
        filterSummary ? `Filter: ${filterSummary}` : `All (${allProducts.length} in DB)`,
        { f: `SUM(C${catDataStart}:C${catDataEnd})`, v: exportedProducts.length },
        {
          f: `SUM(D${catDataStart}:D${catDataEnd})`,
          v: catSorted.reduce((a, c) => a + c.active, 0),
        },
        {
          f: `SUM(E${catDataStart}:E${catDataEnd})`,
          v: catSorted.reduce((a, c) => a + c.archived, 0),
        },
        {
          f: `SUM(F${catDataStart}:F${catDataEnd})`,
          v: catSorted.reduce((a, c) => a + c.withBarcode, 0),
        },
        {
          f: `SUM(G${catDataStart}:G${catDataEnd})`,
          v: catSorted.reduce((a, c) => a + c.missingSizeOrPack, 0),
        },
      ]
    : ['Total', '', 0, 0, 0, 0, 0];

  // Alias Directory sheet
  const aliasHead: SheetCell[] = [
    'Product ID',
    'Canonical Product',
    'Category',
    'Alias Type',
    'Alias / Source Name',
  ];
  const aliasRows: SheetCell[][] = [];
  for (const p of exportedProducts) {
    const label = formatCatalogProductLabel(p);
    for (const a of p.supplierAliases || []) {
      aliasRows.push([p.id, label, p.subCategory, 'Supplier / Receipt', a]);
    }
    for (const a of p.vendingAliases || []) {
      aliasRows.push([p.id, label, p.subCategory, 'Vending Machine', a]);
    }
  }

  const specs: ExcelSheetSpec[] = [
    {
      name: 'Master Products',
      rows: [productHead, ...productRows],
      widths: [8, 28, 15, 16, 16, 24, 13, 18, 11, 34, 34, 28],
      fmts: { 0: '#,##0', 6: '#,##0' },
      wrap: [9, 10, 11],
      freeze: 1,
      filter: productRows.length + 1,
    },
    {
      name: 'Category Summary',
      rows: [catHead, ...catRows, catTotalRow],
      widths: [18, 28, 16, 12, 12, 14, 18],
      fmts: { 2: '#,##0', 3: '#,##0', 4: '#,##0', 5: '#,##0', 6: '#,##0' },
      freeze: 1,
      totalRow: true,
    },
    {
      name: 'Alias Directory',
      rows: [aliasHead, ...aliasRows],
      widths: [12, 34, 24, 20, 40],
      fmts: { 0: '#,##0' },
      freeze: 1,
      filter: aliasRows.length + 1,
    },
  ];

  const stamp = new Date().toISOString().slice(0, 10);
  const fn = `Master-Product-Catalog_${stamp}.xlsx`;
  triggerDownload(fn, await buildXlsx(specs));
  return fn;
}

export interface ExcelCatalogImportRow {
  rowKey: string;
  rowNumber: number;
  excelId?: number | null;
  selected: boolean;
  alreadyRegistered: boolean;
  matchedExistingId?: number;
  matchedExistingLabel?: string;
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
}

export interface ExcelCatalogImportParseResult {
  rows: ExcelCatalogImportRow[];
  skippedRows: number;
  matchedColumns: string[];
  warnings: string[];
  sheetName: string;
}

const ALL_VALID_SUBCATEGORIES: ProductSubCategory[] = [
  ...ALL_SUBCATEGORIES_BY_GROUP.Drink,
  ...ALL_SUBCATEGORIES_BY_GROUP['Food & Snacks'],
  ...ALL_SUBCATEGORIES_BY_GROUP.Other,
];

function splitImportAliases(raw: string): string[] {
  return String(raw || '')
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

export function parseCatalogDelimitedText(text: string): string[][] {
  const cleanText = String(text || '').replace(/^\uFEFF/, '');
  const firstLine = cleanText.split(/\r?\n/)[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const sep = tabCount > commaCount ? '\t' : ',';

  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let inQuotes = false;

  for (let i = 0; i < cleanText.length; i++) {
    const ch = cleanText[i];
    if (inQuotes) {
      if (ch === '"') {
        if (cleanText[i + 1] === '"') {
          cell += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cell += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
    } else if (ch === sep) {
      row.push(cell.trim());
      cell = '';
    } else if (ch === '\r') {
      // handled on \n or EOF
    } else if (ch === '\n') {
      row.push(cell.trim());
      if (row.some((v) => v !== '')) {
        rows.push(row);
      }
      row = [];
      cell = '';
    } else {
      cell += ch;
    }
  }
  row.push(cell.trim());
  if (row.some((v) => v !== '')) {
    rows.push(row);
  }
  return rows;
}

export function resolveExcelSubCategory(
  rawSub: string,
  rawGroup: string,
  fallbackName: string,
  reportPrefs: ReportVendingPrefs,
): { categoryGroup: ProductCategoryGroup; subCategory: ProductSubCategory } {
  const subNorm = normCatalogText(rawSub);
  if (subNorm) {
    const exact = ALL_VALID_SUBCATEGORIES.find(
      (s) => normCatalogText(s) === subNorm,
    );
    if (exact) {
      return {
        categoryGroup: exact === 'Uncategorized' ? 'Other' : groupForSubCategory(exact),
        subCategory: exact,
      };
    }
    const partial = ALL_VALID_SUBCATEGORIES.find(
      (s) =>
        normCatalogText(s).includes(subNorm) || subNorm.includes(normCatalogText(s)),
    );
    if (partial) {
      return {
        categoryGroup: partial === 'Uncategorized' ? 'Other' : groupForSubCategory(partial),
        subCategory: partial,
      };
    }
  }

  const cls = classifyReportProduct(
    [fallbackName, rawSub, rawGroup].filter(Boolean).join(' '),
    reportPrefs,
  );
  let categoryGroup =
    cls.subCategory !== 'Uncategorized' ? groupForSubCategory(cls.subCategory) : cls.group;

  const grpNorm = normCatalogText(rawGroup);
  if (grpNorm && cls.subCategory === 'Uncategorized') {
    if (grpNorm.includes('drink') || grpNorm.includes('bev')) categoryGroup = 'Drink';
    else if (grpNorm.includes('food') || grpNorm.includes('snack')) categoryGroup = 'Food & Snacks';
    else if (grpNorm.includes('other')) categoryGroup = 'Other';
  }

  return { categoryGroup, subCategory: cls.subCategory };
}

function parseActiveCell(raw: string): boolean {
  const v = String(raw || '').trim().toLowerCase();
  if (!v) return true;
  if (/^(archived|inactive|disabled|false|no|0|off)$/.test(v)) return false;
  return true;
}

function parsePackCell(raw: string): number | null {
  const cleaned = String(raw || '').replace(/,/g, '').trim();
  if (!cleaned) return null;
  const num = Number(cleaned);
  if (!Number.isFinite(num) || num <= 0) return null;
  return Math.round(num);
}

function headerMatches(header: string, rx: RegExp): boolean {
  return rx.test(header.replace(/\s+/g, ' ').trim());
}

export function parseCatalogImportMatrix(
  matrix: string[][],
  existingProducts: CatalogProduct[],
  reportPrefs: ReportVendingPrefs,
  sheetName = 'Sheet1',
): ExcelCatalogImportParseResult {
  if (!Array.isArray(matrix) || matrix.length < 2) {
    return {
      rows: [],
      skippedRows: 0,
      matchedColumns: [],
      warnings: ['No data rows found. Add at least a header row and one product row.'],
      sheetName,
    };
  }

  const nameHeaderRx = /^(product\s*name|canonical\s*name|item\s*name|sku\s*name|product|name|item|description)$/i;
  let headerRowIdx = 0;
  for (let i = 0; i < Math.min(6, matrix.length); i++) {
    if (matrix[i].some((c) => headerMatches(String(c || ''), nameHeaderRx))) {
      headerRowIdx = i;
      break;
    }
  }

  const headers = matrix[headerRowIdx].map((c) => String(c || '').trim());
  const findCol = (rx: RegExp) => headers.findIndex((h) => h && headerMatches(h, rx));

  const cId = findCol(/^(id|product\s*id|sku\s*id|#)$/i);
  let cName = findCol(/^(product\s*name|canonical\s*name|item\s*name|sku\s*name)$/i);
  if (cName < 0) cName = findCol(/^(product|name|item|description)$/i);
  const cSize = findCol(/^(size\s*\/?\s*weight|size|weight|volume|pack\s*size|uom)$/i);
  const cBrand = findCol(/^(brand|manufacturer|maker)$/i);
  const cGroup = findCol(/^(category\s*group|group|dept|department)$/i);
  const cSub = findCol(/^(sub[\s_-]*category|category|type)$/i);
  const cPack = findCol(/^(default\s*pack|units\s*\/?\s*pack|qty\s*per\s*pack|pack|ctn\s*qty|units)$/i);
  const cBarcode = findCol(/^(barcode|ean|upc|sku\s*code|sku|code)$/i);
  const cStatus = findCol(/^(status|active)$/i);
  const cSupAliases = findCol(/^(supplier\s*aliases?|receipt\s*aliases?|supplier\s*names?)$/i);
  const cVendAliases = findCol(/^(vending\s*aliases?|machine\s*aliases?|vending\s*names?)$/i);
  const cNotes = findCol(/^(notes?|remark|remarks|comment)$/i);

  if (cName < 0) {
    return {
      rows: [],
      skippedRows: matrix.length,
      matchedColumns: [],
      warnings: [
        'Could not find a "Product Name" (or "Name" / "Product" / "Item") column in the header row.',
      ],
      sheetName,
    };
  }

  const matchedColumns = [
    ['ID', cId],
    ['Product Name', cName],
    ['Size / Weight', cSize],
    ['Brand', cBrand],
    ['Category Group', cGroup],
    ['Sub-Category', cSub],
    ['Default Pack', cPack],
    ['Barcode', cBarcode],
    ['Status', cStatus],
    ['Supplier Aliases', cSupAliases],
    ['Vending Aliases', cVendAliases],
    ['Notes', cNotes],
  ]
    .filter(([, idx]) => Number(idx) >= 0)
    .map(([label]) => String(label));

  const index = buildCatalogIndex(existingProducts);
  const dedupedMap = new Map<string, ExcelCatalogImportRow>();
  let skippedRows = 0;

  for (let rIdx = headerRowIdx + 1; rIdx < matrix.length; rIdx++) {
    const row = matrix[rIdx] || [];
    const rawName = String(row[cName] ?? '').trim();
    if (!rawName || /^total$/i.test(rawName)) {
      if (row.some((c) => String(c || '').trim())) skippedRows++;
      continue;
    }

    const excelId = cId >= 0 ? parsePackCell(String(row[cId] ?? '')) : null;
    const rawSize = cSize >= 0 ? String(row[cSize] ?? '').trim() : '';
    const cleaned = rawSize
      ? { productName: rawName, productKey: normCatalogText(rawName) }
      : cleanProductForStock(rawName);
    const canonicalName = (cleaned.productName || rawName).trim();
    const sizeParsed = rawSize
      ? normalizeCatalogSizeLabel(rawSize)
      : extractSizeWeight(rawName);

    const brand = cBrand >= 0 ? String(row[cBrand] ?? '').trim() : '';
    const rawGroup = cGroup >= 0 ? String(row[cGroup] ?? '').trim() : '';
    const rawSub = cSub >= 0 ? String(row[cSub] ?? '').trim() : '';
    const { categoryGroup, subCategory } = resolveExcelSubCategory(
      rawSub,
      rawGroup,
      canonicalName,
      reportPrefs,
    );
    const defaultPack = cPack >= 0 ? parsePackCell(String(row[cPack] ?? '')) : null;
    const barcode = cBarcode >= 0 ? String(row[cBarcode] ?? '').trim() : '';
    const active = cStatus >= 0 ? parseActiveCell(String(row[cStatus] ?? '')) : true;
    const supAliases =
      cSupAliases >= 0 ? splitImportAliases(String(row[cSupAliases] ?? '')) : [];
    const vendAliases =
      cVendAliases >= 0 ? splitImportAliases(String(row[cVendAliases] ?? '')) : [];
    const notes = cNotes >= 0 ? String(row[cNotes] ?? '').trim() : '';

    if (!rawSize && normCatalogText(canonicalName) !== normCatalogText(rawName)) {
      if (!supAliases.some((a) => normCatalogText(a) === normCatalogText(rawName))) {
        supAliases.unshift(rawName);
      }
    }

    const normKey = `${normCatalogText(canonicalName)}::${sizeParsed.sizeKey}`;
    const existing = dedupedMap.get(normKey);
    if (existing) {
      const mergeSet = (cur: string[], add: string[]) => {
        const seen = new Set(cur.map((s) => normCatalogText(s)));
        const out = [...cur];
        add.forEach((a) => {
          const nk = normCatalogText(a);
          if (a && nk && !seen.has(nk)) {
            seen.add(nk);
            out.push(a);
          }
        });
        return out;
      };
      existing.supplierAliases = mergeSet(existing.supplierAliases, supAliases);
      existing.vendingAliases = mergeSet(existing.vendingAliases, vendAliases);
      if (existing.excelId == null && excelId != null) existing.excelId = excelId;
      if (!existing.brand && brand) existing.brand = brand;
      if (existing.defaultPack == null && defaultPack != null) existing.defaultPack = defaultPack;
      if (!existing.barcode && barcode) existing.barcode = barcode;
      if (!existing.notes && notes) existing.notes = notes;
      continue;
    }

    const matchedExisting = matchCatalogProductForReceiptItem(
      { code: barcode, name: canonicalName, size: sizeParsed.sizeLabel, desc: notes },
      existingProducts,
      index,
    );

    dedupedMap.set(normKey, {
      rowKey: `${normKey}__${rIdx + 1}`,
      rowNumber: rIdx + 1,
      excelId,
      selected: true,
      alreadyRegistered: Boolean(matchedExisting),
      matchedExistingId: matchedExisting?.id,
      matchedExistingLabel: matchedExisting
        ? formatCatalogProductLabel(matchedExisting)
        : undefined,
      name: canonicalName,
      sizeLabel: sizeParsed.sizeLabel,
      brand,
      categoryGroup,
      subCategory,
      defaultPack,
      barcode,
      supplierAliases: supAliases,
      vendingAliases: vendAliases,
      active,
      notes,
    });
  }

  const rows = [...dedupedMap.values()];
  const warnings: string[] = [];
  if (rows.length === 0) {
    warnings.push('No valid product rows could be read from this file.');
  } else if (rows.length > 500) {
    warnings.push(
      `This file contains ${rows.length} products and will be imported automatically in batches of 500.`,
    );
  }

  return { rows, skippedRows, matchedColumns, warnings, sheetName };
}

function readExcelCellAsString(raw: ExcelJS.CellValue): string {
  if (raw == null) return '';
  if (typeof raw === 'string' || typeof raw === 'number' || typeof raw === 'boolean') {
    return String(raw).trim();
  }
  if (raw instanceof Date) {
    return raw.toISOString().slice(0, 10);
  }
  if (typeof raw === 'object') {
    if ('result' in raw && raw.result !== undefined) {
      return readExcelCellAsString(raw.result as ExcelJS.CellValue);
    }
    if ('richText' in raw && Array.isArray(raw.richText)) {
      return raw.richText.map((part) => part.text || '').join('').trim();
    }
    if ('text' in raw && raw.text !== undefined) {
      return typeof raw.text === 'string'
        ? raw.text.trim()
        : readExcelCellAsString(raw.text as ExcelJS.CellValue);
    }
  }
  return String(raw).trim();
}

export async function parseCatalogSpreadsheetFile(
  file: File,
  existingProducts: CatalogProduct[],
  reportPrefs: ReportVendingPrefs,
): Promise<ExcelCatalogImportParseResult> {
  const lower = file.name.toLowerCase();
  if (/\.xls$/i.test(lower)) {
    return {
      rows: [],
      skippedRows: 0,
      matchedColumns: [],
      warnings: [
        'Legacy binary .xls files are not supported in browser. Open in Excel and Save As .xlsx or .csv, then import again.',
      ],
      sheetName: file.name,
    };
  }

  if (/\.(csv|tsv|txt)$/i.test(lower)) {
    const matrix = parseCatalogDelimitedText(await file.text());
    return parseCatalogImportMatrix(matrix, existingProducts, reportPrefs, file.name);
  }

  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('Master Products') || wb.worksheets[0];
  if (!ws) {
    return {
      rows: [],
      skippedRows: 0,
      matchedColumns: [],
      warnings: ['No worksheet found inside this Excel workbook.'],
      sheetName: file.name,
    };
  }

  const matrix: string[][] = [];
  ws.eachRow({ includeEmpty: false }, (row) => {
    const arr: string[] = [];
    const maxCol = row.cellCount;
    for (let c = 1; c <= maxCol; c++) {
      arr.push(readExcelCellAsString(row.getCell(c).value));
    }
    if (arr.some((cell) => cell !== '')) {
      matrix.push(arr);
    }
  });

  return parseCatalogImportMatrix(matrix, existingProducts, reportPrefs, ws.name);
}

export async function downloadCatalogTemplateXlsx(): Promise<string> {
  const head: SheetCell[] = [
    'Product Name',
    'Size / Weight',
    'Brand',
    'Category Group',
    'Sub-Category',
    'Default Pack',
    'Barcode',
    'Status',
    'Supplier Aliases',
    'Vending Aliases',
    'Notes',
  ];

  const sampleRows: SheetCell[][] = [
    [
      'Nescafe Original',
      '240ml',
      'Nestle',
      'Drink',
      'Coffee & Tea',
      24,
      '9556001234567',
      'Active',
      'NES ORI CAN 240ML, NESCAFE ORI 240ML',
      'Nescafe Ori',
      'Can drink',
    ],
    [
      'Mamee Monster BBQ',
      '25g',
      'Mamee',
      'Food & Snacks',
      'Snacks & Chips (Jajan)',
      8,
      '9555022300123',
      'Active',
      'MAMEE MONSTER BBQ 8X25G',
      'Mamee BBQ',
      'Snack pack',
    ],
  ];

  const guideHead: SheetCell[] = ['Category Group', 'Valid Sub-Category Name'];
  const guideRows: SheetCell[][] = [];
  REPORT_CATEGORY_GROUPS.forEach((grp) => {
    ALL_SUBCATEGORIES_BY_GROUP[grp].forEach((sub) => {
      guideRows.push([grp, sub]);
    });
  });

  const specs: ExcelSheetSpec[] = [
    {
      name: 'Master Products',
      rows: [head, ...sampleRows],
      widths: [28, 15, 16, 16, 26, 13, 18, 11, 34, 34, 24],
      fmts: { 5: '#,##0' },
      wrap: [8, 9, 10],
      freeze: 1,
    },
    {
      name: 'Valid Categories',
      rows: [guideHead, ...guideRows],
      widths: [20, 32],
      freeze: 1,
    },
  ];

  const fn = 'Master-Product-Catalog-Template.xlsx';
  triggerDownload(fn, await buildXlsx(specs));
  return fn;
}


