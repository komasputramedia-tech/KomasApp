import ExcelJS from 'exceljs';
import type { PurchaseLine, ReceiptRecord, VendingSaleRow } from '../types/app';
import {
  buildXlsx,
  lsGet,
  lsJson,
  lsSet,
  round2,
  triggerDownload,
  type ExcelSheetSpec,
  type SheetCell,
} from './storage';
import {
  breakdownTargetUnits,
  formatBreakdownProductName,
  hasBreakdown,
  hasItem,
  totalUnits,
} from './receiptLogic';
import {
  computeReceiptPaidLineAmounts,
  receiptItemCostPerUnit,
} from './stockCore';

export const OLD_STOCK_MAPPING = '__OLD_STOCK__';

export function cleanVendingName(name: string): string {
  return String(name || '')
    .trim()
    .replace(/\s+/g, ' ')
    .replace(/[-_]+/g, ' ')
    .toLowerCase()
    .replace(/\b\w/g, (c) => c.toUpperCase())
    .trim();
}

export function normKey(name: string): string {
  return String(name || '')
    .toUpperCase()
    .replace(/[^A-Z0-9]+/g, ' ')
    .trim();
}

export function parseCsvMatrix(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let field = '';
  let inQ = false;
  const s = text.replace(/^\uFEFF/, '');
  for (let i = 0; i < s.length; i++) {
    const c = s[i];
    if (inQ) {
      if (c === '"') {
        if (s[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQ = false;
        }
      } else {
        field += c;
      }
    } else if (c === '"') {
      inQ = true;
    } else if (c === ',') {
      row.push(field.trim());
      field = '';
    } else if (c === '\n' || c === '\r') {
      if (c === '\r' && s[i + 1] === '\n') i++;
      row.push(field.trim());
      if (row.some((x) => x !== '')) rows.push(row);
      row = [];
      field = '';
    } else {
      field += c;
    }
  }
  if (field !== '' || row.length) {
    row.push(field.trim());
    if (row.some((x) => x !== '')) rows.push(row);
  }
  return rows;
}

const stripQuotes = (v: unknown): string =>
  String(v ?? '')
    .trim()
    .replace(/^['"]+|['"]+$/g, '')
    .trim();

function parseDateTimeFlex(raw: string): {
  iso: string;
  hour: number;
  dow: number;
  timeStr: string;
} | null {
  const s = stripQuotes(raw);
  if (!s) return null;
  let d: Date | null = null;
  let hasExplicitTime = false;
  let m =
    /^(\d{4})[-/](\d{1,2})[-/](\d{1,2})(?:[ T](\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/.exec(s);
  if (m) {
    hasExplicitTime = Boolean(m[4]);
    d = new Date(+m[1], +m[2] - 1, +m[3], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0));
  } else if (
    (m = /^(\d{1,2})[-/](\d{1,2})[-/](\d{2,4})(?:\s+(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?)?/.exec(
      s,
    ))
  ) {
    const yr = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    hasExplicitTime = Boolean(m[4]);
    d = new Date(yr, +m[2] - 1, +m[1], +(m[4] || 12), +(m[5] || 0), +(m[6] || 0));
  } else {
    const parsed = new Date(s);
    if (!Number.isNaN(parsed.getTime())) {
      d = parsed;
      hasExplicitTime = /\d{1,2}:\d{2}/.test(s);
    }
  }
  if (!d || Number.isNaN(d.getTime())) return null;
  const iso = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(
    d.getDate(),
  ).padStart(2, '0')}`;
  const timeStr = hasExplicitTime
    ? `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}:${String(
        d.getSeconds(),
      ).padStart(2, '0')}`
    : '';
  return { iso, hour: d.getHours(), dow: d.getDay(), timeStr };
}

const numClean = (v: unknown): number => {
  if (typeof v === 'number') return Number.isFinite(v) ? v : 0;
  const n = parseFloat(String(v || '').replace(/[^\d.\-]/g, ''));
  return Number.isFinite(n) ? n : 0;
};

export function inferMachineFromFileName(fileName: string): string {
  const base = String(fileName || '')
    .replace(/\.[^.]+$/, '')
    .trim();
  if (!base) return '';
  const vmMatch = /\b(vm|vending(?:\s*machine)?|machine)\s*[-_#]?\s*(\d{1,3}|[a-z])\b/i.exec(
    base,
  );
  if (vmMatch) {
    const prefix = /^vm$/i.test(vmMatch[1]) ? 'VM' : 'VM';
    return `${prefix} ${vmMatch[2].toUpperCase()}`;
  }
  return '';
}

export interface ParseNuboxOptions {
  defaultMachine?: string;
  forceMachine?: string;
  fileName?: string;
}

export function parseNuboxCsv(
  text: string,
  options?: ParseNuboxOptions,
): VendingSaleRow[] {
  const mat = parseCsvMatrix(text);
  if (mat.length < 2) return [];

  const isProdHeader = (h: string) =>
    /^(?:product|goods|item)\s*name$|^commodity$|^product$|^item$/i.test(stripQuotes(h));
  const isMetaColHeader = (h: string) =>
    /(?:unit|selling)\s*price|pay(?:ment)?\s*date|create\s*time|order\s*time|sale\s*status|transaction\s*id|^price$|^amount$|^qty$|^quantity$/i.test(
      stripQuotes(h),
    );

  let headIdx = mat.findIndex(
    (r) => r.length >= 3 && r.some(isProdHeader) && r.some(isMetaColHeader),
  );
  if (headIdx < 0) {
    headIdx = mat.findIndex(
      (r) =>
        r.some(isProdHeader) &&
        r.some((c) => /time|date|amount|price|total|sales/i.test(c)),
    );
  }
  const startIdx = headIdx >= 0 ? headIdx : 0;
  const headers = mat[startIdx].map((h) => stripQuotes(h).toLowerCase());

  const findCol = (patterns: RegExp[]): number => {
    for (const p of patterns) {
      const idx = headers.findIndex((h) => p.test(h));
      if (idx >= 0) return idx;
    }
    return -1;
  };

  const cProd = findCol([
    /^(?:product|goods|item)\s*name$/,
    /^(?:product|item|goods|commodity)$/,
    /product\s*name|goods\s*name|commodity|item\s*name/,
  ]);
  const cDate = findCol([
    /payment\s*date|pay\s*time|create\s*time|order\s*time|sale\s*time/,
    /date|time/,
  ]);
  const cMach = findCol([
    /machine\s*name|device\s*name|terminal\s*name|cabinet\s*name|vending\s*(?:name|id|machine)|outlet\s*name/,
    /machine|device|terminal|cabinet|outlet/,
  ]);
  const cTxId = findCol([
    /^(?:transaction|order|trade)\s*(?:id|no|number)$/,
    /transaction\s*id|order\s*(?:id|no|number)|serial\s*(?:no|number)/,
  ]);
  const cQty = findCol([/^qty$|^quantity$/, /count|pcs/]);
  const cPrice = findCol([/unit\s*price|selling\s*price|^price$/]);
  const cDisc = findCol([/discount\s*price|^discount$/]);
  const cSales = findCol([/actual\s*amount|pay\s*amount|total\s*amount|^amount$|^sales$|^total$/]);
  const cCost = findCol([/^cost$|cost\s*price|purchase\s*price/]);
  const cPay = findCol([
    /^payment\s*type$|^pay\s*type$|^pay\s*method$|^payment\s*method$|^channel$|^payment$/,
    /^payment\s*option$/,
  ]);
  const cStat = findCol([/^sale\s*status$|^status$|^state$|^result$/, /deliver/]);
  const cRefund = findCol([/^refund\s*status$|^refunded$/]);

  if (cProd < 0) return [];

  const forcedMachine = (options?.forceMachine || '').trim();
  const fileInferredMachine = options?.fileName
    ? inferMachineFromFileName(options.fileName)
    : '';
  const fallbackMachine =
    fileInferredMachine || (options?.defaultMachine || '').trim() || 'VM 1';

  const today = new Date();
  const fallbackDt = {
    iso: `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate(),
    ).padStart(2, '0')}`,
    hour: 12,
    dow: today.getDay(),
    timeStr: '',
  };

  const out: VendingSaleRow[] = [];
  for (let i = startIdx + 1; i < mat.length; i++) {
    const row = mat[i];
    const firstCell = stripQuotes(row[0] || '');
    if (
      (row.length <= 2 && /^(?:payment\s*details|summary|total)/i.test(firstCell)) ||
      /^payment\s*(?:type|option)$/i.test(firstCell)
    ) {
      break;
    }
    if (row.length <= cProd) continue;
    const prodRaw = stripQuotes(row[cProd]);
    if (!prodRaw || /^(?:total|product\s*name)$/i.test(prodRaw)) continue;

    const rawDate = cDate >= 0 ? row[cDate] : '';
    const parsedDt = parseDateTimeFlex(rawDate);
    if (cDate >= 0 && rawDate && !parsedDt && row.length < mat[startIdx].length - 2) {
      continue;
    }
    const dt = parsedDt || fallbackDt;

    const csvMach = cMach >= 0 ? stripQuotes(row[cMach]) : '';
    const machine = forcedMachine || csvMach || fallbackMachine;
    const txId = cTxId >= 0 ? stripQuotes(row[cTxId]) : '';

    const qty = cQty >= 0 ? Math.max(1, numClean(row[cQty]) || 1) : 1;
    const price = cPrice >= 0 ? numClean(row[cPrice]) : 0;
    const disc = cDisc >= 0 ? Math.max(0, numClean(row[cDisc])) : 0;
    const netUnit = Math.max(0, price - disc);
    const salesRaw = cSales >= 0 ? numClean(row[cSales]) : netUnit * qty;
    const sales = cSales >= 0 ? salesRaw || netUnit * qty : netUnit * qty;
    const machineCost = cCost >= 0 ? numClean(row[cCost]) : 0;
    const payment = (cPay >= 0 ? stripQuotes(row[cPay]) : '') || 'Other';
    const status = (cStat >= 0 ? stripQuotes(row[cStat]) : '') || 'Success';
    const refundColVal = cRefund >= 0 ? stripQuotes(row[cRefund]) : '';
    const refunded =
      /refund/i.test(status) ||
      (/refund/i.test(refundColVal) && !/not\s*yet/i.test(refundColVal));

    out.push({
      machine,
      productRaw: prodRaw,
      productClean: cleanVendingName(prodRaw),
      dateIso: dt.iso,
      hour: dt.hour,
      dow: dt.dow,
      ...(dt.timeStr ? { timeStr: dt.timeStr } : {}),
      ...(txId ? { txId } : {}),
      qty,
      price: price || (qty > 0 ? round2(sales / qty) : 0),
      sales: round2(sales),
      machineCost: round2(machineCost),
      payment,
      status,
      refunded,
    });
  }
  return out;
}

function saleRowFingerprint(r: VendingSaleRow): string {
  const m = normKey(r.machine || 'VM 1');
  if (r.txId && r.txId.trim()) {
    return `TX|${m}|${r.txId.trim().toUpperCase()}`;
  }
  return [
    m,
    r.dateIso,
    r.timeStr || String(r.hour ?? 12),
    normKey(r.productRaw || r.productClean),
    String(r.qty),
    String(round2(r.sales)),
    normKey(r.payment),
    normKey(r.status),
  ].join('|');
}

/**
 * Merges incoming CSV rows into existing rows without duplicating already-uploaded rows.
 * Uses multiset fingerprint counts so two genuinely identical rows in the same batch are preserved
 * while re-uploading an overlapping file skips already-present rows cleanly.
 */
export function mergeSalesWithDedup(
  existing: VendingSaleRow[],
  incoming: VendingSaleRow[],
): {
  merged: VendingSaleRow[];
  addedCount: number;
  skippedDuplicates: number;
} {
  const existingCounts = new Map<string, number>();
  for (const r of existing) {
    const fp = saleRowFingerprint(r);
    existingCounts.set(fp, (existingCounts.get(fp) || 0) + 1);
  }

  const batchSeen = new Map<string, number>();
  const toAdd: VendingSaleRow[] = [];
  let skippedDuplicates = 0;

  for (const r of incoming) {
    const fp = saleRowFingerprint(r);
    const nextBatchIdx = (batchSeen.get(fp) || 0) + 1;
    batchSeen.set(fp, nextBatchIdx);
    const alreadyInExisting = existingCounts.get(fp) || 0;
    if (nextBatchIdx <= alreadyInExisting) {
      skippedDuplicates += 1;
      continue;
    }
    toAdd.push(r);
  }

  return {
    merged: [...existing, ...toAdd],
    addedCount: toAdd.length,
    skippedDuplicates,
  };
}

export function isFailedSale(r: VendingSaleRow): boolean {
  return /fail|error|cancel|refund|unsuccess|not\s*dispens/i.test(r.status);
}

export function purchasesFromReceipts(receipts: ReceiptRecord[]): PurchaseLine[] {
  const out: PurchaseLine[] = [];
  receipts
    .filter((r) => r.status !== 'reading' && r.status !== 'queued')
    .forEach((r) => {
      const paidAmts = computeReceiptPaidLineAmounts(r);
      r.items.forEach((it, itemIdx) => {
        if (!hasItem(it) || !it.name) return;
        const u = totalUnits(it) ?? it.qty ?? 0;
        const paidAmtRaw = paidAmts[itemIdx] ?? null;
        const lineAmt = paidAmtRaw != null ? round2(paidAmtRaw) : null;
        const cpu =
          receiptItemCostPerUnit(it, paidAmtRaw, false) ??
          (paidAmtRaw == null && (it.pack == null || it.pack === 1) ? it.unit ?? null : null);

        if (hasBreakdown(it)) {
          const valid = (it.breakdown || []).filter((b) => b.name.trim() && b.units > 0);
          const targetU =
            breakdownTargetUnits(it) || valid.reduce((a, b) => a + b.units, 0);
          valid.forEach((b) => {
            const label = formatBreakdownProductName(b);
            const sz = (b.size || '').trim();
            const fullName = sz && !label.toLowerCase().includes(sz.toLowerCase()) ? `${label} ${sz}` : label;
            const bUnits = round2(b.units);
            const bAmt =
              lineAmt != null && targetU > 0
                ? round2((lineAmt * bUnits) / targetU)
                : cpu != null
                  ? round2(cpu * bUnits)
                  : null;
            out.push({
              source: `Receipt: ${r.name}`,
              dateIso: r.d.date || '',
              supplier: r.d.supplier || '',
              item: fullName,
              units: bUnits,
              costPerUnit: cpu,
              amount: bAmt,
            });
          });
          return;
        }

        out.push({
          source: `Receipt: ${r.name}`,
          dateIso: r.d.date || '',
          supplier: r.d.supplier || '',
          item: it.name,
          units: u,
          costPerUnit: cpu,
          amount: lineAmt,
        });
      });
    });
  return out;
}

export async function parsePurchaseFile(file: File): Promise<PurchaseLine[]> {
  const out: PurchaseLine[] = [];
  if (/\.csv$/i.test(file.name)) {
    const mat = parseCsvMatrix(await file.text());
    if (mat.length < 2) return [];
    const h = mat[0].map((x) => x.toLowerCase());
    const ci = (rx: RegExp) => h.findIndex((x) => rx.test(x));
    const cDate = ci(/^date$/i);
    const cSup = ci(/supplier/i);
    const cItem = ci(/^item$/i);
    const cUnits = ci(/total\s*units|^qty/i);
    const cCost = ci(/cost\s*per\s*unit|price/i);
    const cAmt = ci(/amount/i);
    if (cItem < 0) return [];
    for (let i = 1; i < mat.length; i++) {
      const r = mat[i];
      const item = (r[cItem] || '').trim();
      if (!item || /^total$/i.test(item)) continue;
      const dt = parseDateTimeFlex(cDate >= 0 ? r[cDate] : '');
      out.push({
        source: file.name,
        dateIso: dt ? dt.iso : '',
        supplier: cSup >= 0 ? r[cSup] || '' : '',
        item,
        units: cUnits >= 0 ? numClean(r[cUnits]) : 0,
        costPerUnit: cCost >= 0 && r[cCost] ? numClean(r[cCost]) : null,
        amount: cAmt >= 0 && r[cAmt] ? numClean(r[cAmt]) : null,
      });
    }
    return out;
  }

  // Excel .xlsx via ExcelJS
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(await file.arrayBuffer());
  const ws = wb.getWorksheet('Items') || wb.worksheets[0];
  if (!ws) return [];
  const headers: string[] = [];
  ws.getRow(1).eachCell((cell, col) => {
    headers[col] = String(cell.value || '').toLowerCase();
  });
  const colIdx = (rx: RegExp) => headers.findIndex((x) => x && rx.test(x));
  const cDate = colIdx(/^date$/i);
  const cSup = colIdx(/supplier/i);
  const cItem = colIdx(/^item$/i);
  const cUnits = colIdx(/total\s*units|^qty/i);
  const cCost = colIdx(/cost\s*per\s*unit|price/i);
  const cAmt = colIdx(/amount/i);
  if (cItem < 1) return [];

  ws.eachRow((row, rn) => {
    if (rn === 1) return;
    const val = (c: number) => {
      if (c < 1) return '';
      const v: any = row.getCell(c).value;
      if (v && typeof v === 'object' && 'result' in v) return v.result;
      return v;
    };
    const item = String(val(cItem) || '').trim();
    if (!item || /^total$/i.test(item)) return;
    const rawDt = val(cDate);
    let dateIso = '';
    if (rawDt instanceof Date) {
      dateIso = rawDt.toISOString().slice(0, 10);
    } else {
      const dt = parseDateTimeFlex(String(rawDt || ''));
      if (dt) dateIso = dt.iso;
    }
    const costRaw = val(cCost);
    const amtRaw = val(cAmt);
    out.push({
      source: file.name,
      dateIso,
      supplier: cSup > 0 ? String(val(cSup) || '') : '',
      item,
      units: cUnits > 0 ? numClean(val(cUnits)) : 0,
      costPerUnit: costRaw !== '' && costRaw != null ? numClean(costRaw) : null,
      amount: amtRaw !== '' && amtRaw != null ? numClean(amtRaw) : null,
    });
  });
  return out;
}

export function dedupPurchases(lines: PurchaseLine[]): PurchaseLine[] {
  const seen = new Set<string>();
  const out: PurchaseLine[] = [];
  for (const p of lines) {
    const k = `${p.dateIso}|${normKey(p.supplier)}|${normKey(p.item)}|${p.units}|${p.amount ?? ''}`;
    if (seen.has(k)) continue;
    seen.add(k);
    out.push(p);
  }
  return out;
}

function matchTokens(text: string): string[] {
  const joinedAmp = String(text || '').replace(/([A-Za-z0-9])&([A-Za-z0-9])/g, '$1$2');
  return normKey(joinedAmp)
    .split(' ')
    .filter((t) => t.length >= 2);
}

export function suggestPurchaseMatch(
  machineName: string,
  purchaseNames: string[],
): string {
  if (!purchaseNames.length) return '';
  const mTokens = new Set(matchTokens(machineName));
  if (!mTokens.size) return '';
  let best = '';
  let bestScore = 0;
  for (const pn of purchaseNames) {
    const pTokens = matchTokens(pn);
    if (!pTokens.length) continue;
    let hits = 0;
    mTokens.forEach((t) => {
      const exact = pTokens.includes(t);
      const partial =
        t.length >= 3 && pTokens.some((pt) => pt.length >= 3 && (pt.includes(t) || t.includes(pt)));
      if (exact || partial) {
        hits++;
      }
    });
    const score = hits / Math.max(mTokens.size, 1);
    if (hits >= 1 && score > bestScore) {
      bestScore = score;
      best = pn;
    }
  }
  return bestScore >= 0.45 ? best : '';
}

export function loadVendingMappings(): Record<string, string> {
  return lsJson<Record<string, string>>('vm_map_v1', {});
}

export function saveVendingMappings(m: Record<string, string>): void {
  lsSet('vm_map_v1', JSON.stringify(m));
}

export function loadVendingStockEdits(): Record<
  string,
  { opening?: number; counted?: number }
> {
  return lsJson('vm_stock_v1', {});
}

export function saveVendingStockEdits(
  s: Record<string, { opening?: number; counted?: number }>,
): void {
  lsSet('vm_stock_v1', JSON.stringify(s));
}

export function loadStoredPurchaseFiles(): PurchaseLine[] {
  return lsJson<PurchaseLine[]>('vm_pfiles_v1', []);
}

export function saveStoredPurchaseFiles(lines: PurchaseLine[]): void {
  lsSet('vm_pfiles_v1', JSON.stringify(lines));
}

export const VENDING_AI_PROMPT = (
  unmatched: string[],
  purchaseItems: string[],
) => `Match each vending machine product name to the closest supplier purchase item name from the list below.
If there is no clear match in the purchase list, return null for that machine product.

Machine products:
${unmatched.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Purchase items:
${purchaseItems.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Reply with ONLY one JSON object: {"matches": {"<machine product exact string>": "<purchase item exact string or null>"}}`;

export interface MachineSaleBreakdown {
  machine: string;
  units: number;
  sales: number;
}

export interface ProductSummary {
  key: string;
  displayName: string;
  purchaseName: string;
  units: number;
  sales: number;
  cost: number;
  hasPurchaseCost?: boolean;
  profit: number;
  marginPct: number;
  abc: 'A' | 'B' | 'C';
  sharePct: number;
  cumPct: number;
  machines: MachineSaleBreakdown[];
}

export interface MachineSummary {
  machine: string;
  validOrders: number;
  failedOrders: number;
  successRatePct: number;
  units: number;
  sales: number;
  cost: number;
  profit: number;
  marginPct: number;
  sharePct: number;
  cashlessPct: number;
}

export async function exportVendingExcel(
  products: ProductSummary[],
  payments: { method: string; count: number; total: number }[],
  stockRows: {
    item: string;
    opening: number;
    bought: number;
    sold: number;
    expected: number;
    counted: number | '';
    diff: number | '';
  }[],
  failed: VendingSaleRow[],
  periodLabel: string,
  machines: MachineSummary[] = [],
): Promise<string> {
  const prodHead: SheetCell[] = [
    'ABC',
    'Product',
    'Mapped Purchase Item',
    'Sold At (Machines)',
    'Units Sold',
    'Sales (RM)',
    'Cost (RM)',
    'Profit (RM)',
    'Margin %',
    'Share %',
  ];
  const prodRows: SheetCell[][] = products.map((p) => [
    p.abc,
    p.displayName,
    p.purchaseName,
    p.machines.map((m) => `${m.machine} (${m.units})`).join(', '),
    p.units,
    p.sales,
    p.cost,
    p.profit,
    round2(p.marginPct),
    round2(p.sharePct),
  ]);

  const machHead: SheetCell[] = [
    'Machine',
    'Valid Orders',
    'Failed',
    'Success %',
    'Units Sold',
    'Sales (RM)',
    'Cost (RM)',
    'Profit (RM)',
    'Margin %',
    'Share %',
    'Cashless %',
  ];
  const machRows: SheetCell[][] = machines.map((m) => [
    m.machine,
    m.validOrders,
    m.failedOrders,
    round2(m.successRatePct),
    m.units,
    m.sales,
    m.cost,
    m.profit,
    round2(m.marginPct),
    round2(m.sharePct),
    round2(m.cashlessPct),
  ]);

  const payHead: SheetCell[] = ['Payment Method', 'Transactions', 'Total (RM)'];
  const payRows: SheetCell[][] = payments.map((p) => [p.method, p.count, p.total]);

  const stkHead: SheetCell[] = [
    'Item',
    'Opening',
    'Bought',
    'Sold',
    'Expected Left',
    'Counted',
    'Difference',
  ];
  const stkRows: SheetCell[][] = stockRows.map((s) => [
    s.item,
    s.opening,
    s.bought,
    s.sold,
    s.expected,
    s.counted,
    s.diff,
  ]);

  const failHead: SheetCell[] = ['Date', 'Machine', 'Product', 'Amount (RM)', 'Status'];
  const failRows: SheetCell[][] = failed.map((f) => [
    f.dateIso,
    f.machine,
    f.productRaw,
    f.sales,
    f.status,
  ]);

  const specs: ExcelSheetSpec[] = [
    {
      name: 'Products & ABC',
      rows: [prodHead, ...prodRows],
      widths: [8, 30, 32, 28, 12, 14, 14, 14, 12, 12],
      fmts: { 5: '#,##0.00', 6: '#,##0.00', 7: '#,##0.00', 8: '0.0', 9: '0.0' },
      freeze: 1,
      filter: prodRows.length + 1,
    },
    ...(machRows.length > 0
      ? [
          {
            name: 'By Machine',
            rows: [machHead, ...machRows],
            widths: [22, 14, 10, 12, 12, 14, 14, 14, 12, 12, 12],
            fmts: { 3: '0.0', 5: '#,##0.00', 6: '#,##0.00', 7: '#,##0.00', 8: '0.0', 9: '0.0', 10: '0.0' },
            freeze: 1,
          } satisfies ExcelSheetSpec,
        ]
      : []),
    {
      name: 'Stock Movement',
      rows: [stkHead, ...stkRows],
      widths: [36, 12, 12, 12, 14, 12, 12],
      freeze: 1,
    },
    {
      name: 'Payments',
      rows: [payHead, ...payRows],
      widths: [24, 14, 16],
      fmts: { 2: '#,##0.00' },
      freeze: 1,
    },
    {
      name: 'Failed Sales',
      rows: [failHead, ...failRows],
      widths: [14, 20, 30, 14, 22],
      fmts: { 3: '#,##0.00' },
      freeze: 1,
    },
  ];
  const fn = `Vending-Sales_${periodLabel || lsGet('bs_company') || 'report'}.xlsx`.replace(
    /[^a-zA-Z0-9._-]+/g,
    '-',
  );
  triggerDownload(fn, await buildXlsx(specs));
  return fn;
}

