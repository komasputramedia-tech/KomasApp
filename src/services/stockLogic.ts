import { buildXlsx, triggerDownload, type ExcelSheetSpec, type SheetCell } from './storage';
import {
  type StockReconciliationResult,
  type StockStatus,
} from './stockCore';

export * from './stockCore';

export const STOCK_AI_PROMPT = (
  unmatchedSales: string[],
  skus: { skuKey: string; label: string }[],
) => `Match each vending machine sold product name to the closest purchased stock SKU (product + size/weight) from the list below.
Pay close attention to product flavor/variant AND size/weight (e.g. 60g vs 12g, 240ml vs 250ml).
If there is no clear match, return null.

Sold products to match:
${unmatchedSales.map((x, i) => `${i + 1}. ${x}`).join('\n')}

Purchased stock SKUs (key => label):
${skus.map((x, i) => `${i + 1}. "${x.skuKey}" => ${x.label}`).join('\n')}

Reply with ONLY one JSON object: {"matches": {"<sold product exact string>": "<exact skuKey string or null>"}}`;

export async function exportStockExcel(
  res: StockReconciliationResult,
  currency: string,
  scopeLabel: string,
): Promise<string> {
  const stockHead: SheetCell[] = [
    'Product',
    'Size / Weight',
    'Brand',
    'Barcode / Code',
    'Opening',
    'Adjustment',
    'Adjustment Note',
    'Purchased',
    'Available',
    'Sold',
    'Sold At (Machines)',
    'From Old Stock',
    'In Stock',
    'Status',
    'Counted',
    'Variance',
    `Avg Unit Cost (${currency})`,
    `Stock Value (${currency})`,
  ];

  const statusText = (st: StockStatus) =>
    st === 'in_stock'
      ? 'In Stock'
      : st === 'low'
        ? 'Low Stock'
        : st === 'sold_out'
          ? 'Sold Out'
          : 'Sold + Old Stock';

  const stockRows: SheetCell[][] = res.skus.map((s) => [
    s.productName,
    s.sizeLabel,
    s.brands.join(', '),
    s.codes.join(', '),
    s.opening,
    s.adjustment,
    s.adjustNote,
    s.bought,
    s.available,
    s.sold,
    (s.machineBreakdown || []).map((m) => `${m.machine} (${m.units})`).join(', '),
    s.oldStockSold,
    s.inStock,
    statusText(s.status),
    s.counted,
    s.diff,
    s.avgUnitCost ?? '',
    s.stockValue ?? '',
  ]);

  const purchaseHead: SheetCell[] = [
    'Stock Product',
    'Size / Weight',
    'Purchase Date',
    'Supplier',
    'Receipt No',
    'Raw Item Name',
    'Code',
    'Qty',
    'Pack',
    'Total Units',
    `Unit Cost (${currency})`,
    `Amount (${currency})`,
  ];

  const purchaseRows: SheetCell[][] = [];
  res.skus.forEach((s) => {
    s.purchaseLines.forEach((p) => {
      purchaseRows.push([
        s.productName,
        s.sizeLabel,
        p.dateIso,
        p.supplier,
        p.receiptNo,
        p.isBreakdown && p.parentRawName ? `${p.rawName} (from ${p.parentRawName})` : p.rawName,
        p.code,
        p.qty ?? '',
        p.pack ?? '',
        p.units,
        p.unitCost ?? '',
        p.amount ?? '',
      ]);
    });
  });

  const salesHead: SheetCell[] = [
    'Sold Product (Vending)',
    'Sold At (Machines)',
    'Units Sold',
    `Sales (${currency})`,
    'Match Status',
    'Deducted From Stock SKU',
    'Remaining In Stock',
  ];

  const salesRows: SheetCell[][] = res.saleMatches.map((m) => [
    m.productClean,
    (m.machineBreakdown || []).map((x) => `${x.machine} (${x.units})`).join(', '),
    m.unitsSold,
    m.salesAmount,
    m.matchSource,
    m.matchedSkuLabel || 'Unmatched',
    m.skuInStock ?? '',
  ]);

  const specs: ExcelSheetSpec[] = [
    {
      name: 'Stock Inventory',
      rows: [stockHead, ...stockRows],
      widths: [32, 14, 18, 18, 10, 12, 24, 12, 12, 10, 26, 14, 12, 16, 10, 10, 16, 16],
      fmts: { 16: '#,##0.0000', 17: '#,##0.00' },
      freeze: 1,
      filter: stockRows.length + 1,
    },
    {
      name: 'Purchase Breakdown',
      rows: [purchaseHead, ...purchaseRows],
      widths: [28, 14, 13, 26, 18, 34, 16, 8, 8, 12, 14, 14],
      fmts: { 10: '#,##0.0000', 11: '#,##0.00' },
      freeze: 1,
    },
    {
      name: 'Sales Reconciliation',
      rows: [salesHead, ...salesRows],
      widths: [30, 26, 12, 14, 14, 34, 16],
      fmts: { 3: '#,##0.00' },
      freeze: 1,
    },
  ];

  const stamp = new Date().toISOString().slice(0, 10);
  const fn = `Stock-Inventory_${scopeLabel}_${stamp}.xlsx`.replace(/[^a-zA-Z0-9._-]+/g, '-');
  triggerDownload(fn, await buildXlsx(specs));
  return fn;
}

