import React, { useMemo, useRef, useState } from 'react';
import { AlertTriangle, Cpu, Edit3, Trash2, Upload, X } from 'lucide-react';
import type {
  CatalogProduct,
  PurchaseLine,
  ReceiptRecord,
  VendingSaleRow,
  VendingStockEdit,
  VendingWorkspaceData,
} from '../types/app';
import { aiSample } from '../services/ai';
import {
  OLD_STOCK_MAPPING,
  VENDING_AI_PROMPT,
  dedupPurchases,
  exportVendingExcel,
  isFailedSale,
  mergeSalesWithDedup,
  normKey,
  parseNuboxCsv,
  parsePurchaseFile,
  purchasesFromReceipts,
  saveStoredPurchaseFiles,
  saveVendingMappings,
  saveVendingStockEdits,
  suggestPurchaseMatch,
  type MachineSaleBreakdown,
  type MachineSummary,
  type ProductSummary,
} from '../services/vendingLogic';
import {
  CAT_MAP_PREFIX,
  catalogSkuKey,
  computeReceiptPaidLineAmounts,
  computeStockReconciliation,
  formatCatalogProductLabel,
  matchCatalogProductForReceiptItem,
  matchCatalogProductForVendingName,
  parseCatalogIdFromRef,
  receiptItemCostPerUnit,
  type StockSkuRow,
} from '../services/stockCore';
import { CatalogProductPicker } from './CatalogProductPicker';
import { fmtMoney, round2 } from '../services/storage';
import {
  SortTh,
  cmpNum,
  cmpText,
  sortByState,
  toggleSortState,
  type SortState,
} from './TableSort';

interface VendingTabProps {
  receipts: ReceiptRecord[];
  products?: CatalogProduct[];
  vendingData: VendingWorkspaceData;
  setVendingData: React.Dispatch<React.SetStateAction<VendingWorkspaceData>>;
  aiReady: boolean;
  currency: string;
  canEdit: boolean;
  canManageProducts?: boolean;
  canExport: boolean;
  canDelete: boolean;
  onLearnCatalogAliases?: (
    updates: Array<{
      catalogProductId: number;
      supplierAliases?: string[];
      vendingAliases?: string[];
    }>,
  ) => Promise<void> | void;
  onGuardExport: () => boolean;
  onGuardDelete: (detail: string) => boolean;
  onLogData: (action: string, detail: string, status?: 'SUCCESS' | 'WARNING') => void;
  onLogExport: (action: string, detail: string) => void;
}

const DOW_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

const BarChartSvg: React.FC<{
  data: { label: string; value: number }[];
  currency: string;
}> = ({ data, currency }) => {
  if (!data.length) {
    return (
      <div className="h-36 flex items-center justify-center text-xs text-[var(--muted)]">
        No data
      </div>
    );
  }
  const maxVal = Math.max(1, ...data.map((d) => d.value));
  const w = 420;
  const h = 150;
  const padB = 22;
  const barW = Math.max(4, (w - 16) / data.length - 3);

  return (
    <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto block">
      <line x1={8} y1={h - padB} x2={w - 8} y2={h - padB} stroke="var(--line)" />
      {data.map((d, i) => {
        const bh = Math.max(2, ((h - padB - 14) * d.value) / maxVal);
        const x = 8 + i * ((w - 16) / data.length);
        const y = h - padB - bh;
        const isPeak = d.value === maxVal && d.value > 0;
        const showLabel =
          data.length <= 12 || i === 0 || i === data.length - 1 || i % Math.ceil(data.length / 6) === 0;
        return (
          <g key={i}>
            <title>
              {d.label}: {currency} {fmtMoney(d.value)}
            </title>
            <rect
              x={x}
              y={y}
              width={barW}
              height={bh}
              rx={2}
              fill="var(--accent)"
              opacity={isPeak ? 1 : 0.7}
            />
            {showLabel && (
              <text
                x={x + barW / 2}
                y={h - 6}
                textAnchor="middle"
                fontSize={9}
                fill="var(--muted)"
              >
                {d.label}
              </text>
            )}
          </g>
        );
      })}
    </svg>
  );
};

export const VendingTab: React.FC<VendingTabProps> = ({
  receipts,
  products = [],
  vendingData,
  setVendingData,
  aiReady,
  currency,
  canEdit,
  canManageProducts = false,
  canExport,
  canDelete,
  onLearnCatalogAliases,
  onGuardExport,
  onGuardDelete,
  onLogData,
  onLogExport,
}) => {
  const { sales, filePurchases, mappings, stockEdits } = vendingData;

  const setSales = (
    updater: VendingSaleRow[] | ((prev: VendingSaleRow[]) => VendingSaleRow[]),
  ) => {
    setVendingData((prev) => ({
      ...prev,
      sales: typeof updater === 'function' ? updater(prev.sales) : updater,
    }));
  };

  const setFilePurchases = (next: PurchaseLine[]) => {
    setVendingData((prev) => ({ ...prev, filePurchases: next }));
    saveStoredPurchaseFiles(next);
  };

  const setMappings = (next: Record<string, string>) => {
    setVendingData((prev) => ({ ...prev, mappings: next }));
    saveVendingMappings(next);
  };

  const setStockEdits = (next: Record<string, VendingStockEdit>) => {
    setVendingData((prev) => ({ ...prev, stockEdits: next }));
    saveVendingStockEdits(next);
  };

  const [pFrom, setPFrom] = useState('');
  const [pTo, setPTo] = useState('');
  const [pMsg, setPMsg] = useState('');
  const [status, setStatus] = useState<{
    text: string;
    tone: 'ok' | 'bad' | 'info';
  } | null>(null);
  const [dragOver, setDragOver] = useState(false);

  const [machineFilter, setMachineFilter] = useState('__ALL__');
  const [salesMonthFilter, setSalesMonthFilter] = useState('__ALL__');
  const [uploadMachineMode, setUploadMachineMode] = useState<'auto' | 'force'>('auto');
  const [uploadMachineLabel, setUploadMachineLabel] = useState('VM 1');
  const [renameMachine, setRenameMachine] = useState<{ from: string; to: string } | null>(null);
  const [rankBasis, setRankBasis] = useState<'sales' | 'profit'>('sales');
  const [aiMsg, setAiMsg] = useState('');
  const [salesSearch, setSalesSearch] = useState('');
  const [editingSalesRows, setEditingSalesRows] = useState(false);
  const [showAllSalesRows, setShowAllSalesRows] = useState(false);
  const [clearSalesModalOpen, setClearSalesModalOpen] = useState(false);

  const [machSort, setMachSort] = useState<
    SortState<'machine' | 'orders' | 'success' | 'units' | 'sales' | 'cost' | 'profit' | 'margin' | 'share'> | null
  >(null);
  const [prodSort, setProdSort] = useState<
    SortState<'abc' | 'name' | 'machines' | 'units' | 'sales' | 'cost' | 'profit' | 'margin' | 'share'> | null
  >(null);
  const [stockSort, setStockSort] = useState<SortState<'item' | 'opening' | 'bought' | 'sold' | 'expected' | 'counted' | 'diff'> | null>(null);
  const [mapSort, setMapSort] = useState<SortState<'clean' | 'units' | 'target' | 'status'> | null>(null);
  const [saleRowSort, setSaleRowSort] = useState<SortState<'date' | 'machine' | 'product' | 'qty' | 'price' | 'sales' | 'cost' | 'payment' | 'status'> | null>(null);
  const [paySort, setPaySort] = useState<SortState<'method' | 'count' | 'total'> | null>(null);
  const [failSort, setFailSort] = useState<SortState<'date' | 'machine' | 'product' | 'sales' | 'status'> | null>(null);

  const pFileRef = useRef<HTMLInputElement>(null);
  const sFileRef = useRef<HTMLInputElement>(null);
  const mapRef = useRef<HTMLDetailsElement>(null);

  const recPurchases = useMemo(() => purchasesFromReceipts(receipts), [receipts]);
  const allPurchases = useMemo(
    () => dedupPurchases([...recPurchases, ...filePurchases]),
    [recPurchases, filePurchases],
  );

  const availableMonths = useMemo(() => {
    const counts = new Map<string, number>();
    sales.forEach((s) => {
      const m = (s.dateIso || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) {
        counts.set(m, (counts.get(m) || 0) + 1);
      }
    });
    return [...counts.entries()]
      .sort((a, b) => b[0].localeCompare(a[0]))
      .map(([month, count]) => ({ month, count }));
  }, [sales]);

  const activeMonthFilter = useMemo(
    () =>
      salesMonthFilter === '__ALL__' ||
      availableMonths.some((m) => m.month === salesMonthFilter)
        ? salesMonthFilter
        : '__ALL__',
    [salesMonthFilter, availableMonths],
  );

  const machines = useMemo(() => {
    const set = new Set<string>();
    sales.forEach((s) => {
      const m = (s.machine || 'VM 1').trim() || 'VM 1';
      set.add(m);
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [sales]);

  const activeMachineFilter = useMemo(
    () =>
      machineFilter === '__ALL__' || machines.includes(machineFilter)
        ? machineFilter
        : '__ALL__',
    [machineFilter, machines],
  );

  const monthScopedSales = useMemo(
    () =>
      sales.filter((row) =>
        activeMonthFilter === '__ALL__' ? true : row.dateIso.startsWith(activeMonthFilter),
      ),
    [sales, activeMonthFilter],
  );

  const scopedSalesWithIdx = useMemo(
    () =>
      sales
        .map((row, idx) => ({ row, idx }))
        .filter(({ row }) => {
          const mName = (row.machine || 'VM 1').trim() || 'VM 1';
          if (activeMachineFilter !== '__ALL__' && mName !== activeMachineFilter) return false;
          if (activeMonthFilter !== '__ALL__' && !row.dateIso.startsWith(activeMonthFilter)) {
            return false;
          }
          return true;
        }),
    [sales, activeMachineFilter, activeMonthFilter],
  );

  const scopedSales = useMemo(
    () => scopedSalesWithIdx.map((x) => x.row),
    [scopedSalesWithIdx],
  );

  const salesPeriod = useMemo(() => {
    const src = scopedSales.length > 0 ? scopedSales : sales;
    const dates = src.map((s) => s.dateIso).filter(Boolean).sort();
    return {
      min: dates[0] || '',
      max: dates[dates.length - 1] || '',
    };
  }, [scopedSales, sales]);

  const filteredPurchases = useMemo(() => {
    const toLimit = pTo || salesPeriod.max;
    return allPurchases.filter((p) => {
      if (pFrom && p.dateIso && p.dateIso < pFrom) return false;
      if (toLimit && p.dateIso && p.dateIso > toLimit) return false;
      return true;
    });
  }, [allPurchases, pFrom, pTo, salesPeriod.max]);

  const catalogById = useMemo(() => {
    const m = new Map<number, CatalogProduct>();
    products.forEach((p) => m.set(p.id, p));
    return m;
  }, [products]);

  const dateFilteredReceipts = useMemo(() => {
    const toLimit = pTo || salesPeriod.max;
    return receipts.filter((r) => {
      const d = r.d?.date || '';
      if (pFrom && d && d < pFrom) return false;
      if (toLimit && d && d > toLimit) return false;
      return true;
    });
  }, [receipts, pFrom, pTo, salesPeriod.max]);

  const dateFilteredFilePurchases = useMemo(() => {
    const toLimit = pTo || salesPeriod.max;
    return filePurchases.filter((p) => {
      if (pFrom && p.dateIso && p.dateIso < pFrom) return false;
      if (toLimit && p.dateIso && p.dateIso > toLimit) return false;
      return true;
    });
  }, [filePurchases, pFrom, pTo, salesPeriod.max]);

  const vendingStockRecon = useMemo(
    () =>
      computeStockReconciliation({
        receipts: dateFilteredReceipts,
        filePurchases: dateFilteredFilePurchases,
        sales,
        mappings,
        stockEdits,
        products,
      }),
    [dateFilteredReceipts, dateFilteredFilePurchases, sales, mappings, stockEdits, products],
  );

  const { reconSkuByKey, reconSaleByClean } = useMemo(() => {
    const skuMap = new Map<string, StockSkuRow>();
    vendingStockRecon.skus.forEach((sku) => skuMap.set(sku.skuKey, sku));
    const saleMap = new Map<string, (typeof vendingStockRecon.saleMatches)[number]>();
    vendingStockRecon.saleMatches.forEach((sm) => saleMap.set(sm.productClean, sm));
    return { reconSkuByKey: skuMap, reconSaleByClean: saleMap };
  }, [vendingStockRecon]);

  const catalogPurchaseAgg = useMemo(() => {
    const map = new Map<
      number,
      { label: string; units: number; totalCost: number; costUnits: number }
    >();
    if (!products.length) return map;
    const addEntry = (
      prod: CatalogProduct,
      units: number,
      cpu: number | null,
      amt: number | null,
    ) => {
      const cur = map.get(prod.id) || {
        label: formatCatalogProductLabel(prod),
        units: 0,
        totalCost: 0,
        costUnits: 0,
      };
      cur.units += units;
      if (cpu != null && units > 0) {
        cur.totalCost += cpu * units;
        cur.costUnits += units;
      } else if (amt != null && units > 0) {
        cur.totalCost += amt;
        cur.costUnits += units;
      }
      map.set(prod.id, cur);
    };

    dateFilteredReceipts
      .filter((r) => r.status !== 'reading' && r.status !== 'queued')
      .forEach((r) => {
        const paidAmts = computeReceiptPaidLineAmounts(r);
        (r.items || []).forEach((it, itemIdx) => {
          if (!it.name?.trim()) return;
          const u =
            it.qty != null && it.pack != null && it.pack > 0
              ? it.qty * it.pack
              : (it.qty ?? 0);
          const paidAmtRaw = paidAmts[itemIdx] ?? null;
          const amt = paidAmtRaw != null ? round2(paidAmtRaw) : null;
          const cpu =
            receiptItemCostPerUnit(it, paidAmtRaw, false) ??
            (paidAmtRaw == null && (it.pack == null || it.pack === 1) ? it.unit ?? null : null);

          if (
            Array.isArray(it.breakdown) &&
            it.breakdown.some((b) => b.name.trim() && b.units > 0)
          ) {
            const valid = it.breakdown.filter((b) => b.name.trim() && b.units > 0);
            const targetU = u > 0 ? u : valid.reduce((a, b) => a + b.units, 0);
            valid.forEach((b) => {
              const cat = matchCatalogProductForReceiptItem(
                {
                  catalogProductId: b.catalogProductId,
                  code: '',
                  name: b.name,
                  size: b.size,
                },
                products,
              );
              if (!cat) return;
              const bAmt =
                amt != null && targetU > 0
                  ? round2((amt * b.units) / targetU)
                  : cpu != null
                    ? round2(cpu * b.units)
                    : null;
              addEntry(cat, b.units, cpu, bAmt);
            });
            return;
          }

          const cat = matchCatalogProductForReceiptItem(
            {
              catalogProductId: it.catalogProductId,
              code: it.code,
              name: it.name,
              size: it.size,
              desc: it.desc,
            },
            products,
          );
          if (cat) addEntry(cat, u, cpu, amt);
        });
      });

    return map;
  }, [dateFilteredReceipts, products]);

  const purchaseAgg = useMemo(() => {
    const map = new Map<
      string,
      { name: string; units: number; totalCost: number; costUnits: number }
    >();
    filteredPurchases.forEach((p) => {
      const k = normKey(p.item);
      const cur = map.get(k) || {
        name: p.item,
        units: 0,
        totalCost: 0,
        costUnits: 0,
      };
      cur.units += p.units || 0;
      if (p.costPerUnit != null && p.units > 0) {
        cur.totalCost += p.costPerUnit * p.units;
        cur.costUnits += p.units;
      } else if (p.amount != null && p.units > 0) {
        cur.totalCost += p.amount;
        cur.costUnits += p.units;
      }
      map.set(k, cur);
    });
    return map;
  }, [filteredPurchases]);

  const purchaseNames = useMemo(
    () => [...purchaseAgg.values()].map((x) => x.name).sort(),
    [purchaseAgg],
  );

  const filteredSaleEntries = useMemo(() => {
    const q = salesSearch.trim().toLowerCase();
    if (!q) return scopedSalesWithIdx;
    return scopedSalesWithIdx.filter(({ row }) =>
      `${row.dateIso} ${row.machine} ${row.productRaw} ${row.productClean} ${row.payment} ${row.status}`
        .toLowerCase()
        .includes(q),
    );
  }, [scopedSalesWithIdx, salesSearch]);

  const okSales = useMemo(
    () => scopedSales.filter((s) => !isFailedSale(s)),
    [scopedSales],
  );
  const failedSales = useMemo(
    () => scopedSales.filter((s) => isFailedSale(s)),
    [scopedSales],
  );

  const updateSaleRow = (idx: number, patch: Partial<VendingSaleRow>) => {
    if (!canEdit) return;
    setSales((prev) =>
      prev.map((row, i) => {
        if (i !== idx) return row;
        const merged = { ...row, ...patch };
        if (patch.dateIso && /^\d{4}-\d{2}-\d{2}$/.test(patch.dateIso)) {
          const [y, m, d] = patch.dateIso.split('-').map(Number);
          merged.dow = new Date(y, m - 1, d).getDay();
        }
        if (patch.status !== undefined) {
          merged.refunded = /refund/i.test(patch.status);
        }
        return merged;
      }),
    );
  };

  const deleteSaleRow = (idx: number) => {
    if (!canEdit || !onGuardDelete('delete a vending sale row')) return;
    setSales((prev) => prev.filter((_, i) => i !== idx));
    onLogData('Vending sale row deleted', `Removed sale row #${idx + 1}`, 'WARNING');
  };

  const addSaleRow = () => {
    if (!canEdit) return;
    const today = new Date();
    const iso = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, '0')}-${String(
      today.getDate(),
    ).padStart(2, '0')}`;
    const blank: VendingSaleRow = {
      machine: machineFilter !== '__ALL__' ? machineFilter : machines[0] || 'Machine 1',
      productRaw: 'New Product',
      productClean: 'New Product',
      dateIso: iso,
      hour: 12,
      dow: today.getDay(),
      qty: 1,
      price: 0,
      sales: 0,
      machineCost: 0,
      payment: 'QR',
      status: 'Success',
      refunded: false,
    };
    setSales((prev) => [blank, ...prev]);
    setEditingSalesRows(true);
    onLogData('Vending sale row added', `Added manual sale row (${blank.machine})`);
  };

  // Distinct machine products
  const machineProducts = useMemo(() => {
    const map = new Map<string, { clean: string; units: number }>();
    okSales.forEach((s) => {
      const cur = map.get(s.productClean) || {
        clean: s.productClean,
        units: 0,
      };
      cur.units += s.qty;
      map.set(s.productClean, cur);
    });
    return [...map.values()].sort((a, b) => b.units - a.units);
  }, [okSales]);

  // Resolved mapping per machine clean name
  const resolvedMaps = useMemo(() => {
    const out = new Map<
      string,
      {
        target: string;
        catId: number | null;
        displayLabel: string;
        status: 'Confirmed' | 'Old stock' | 'Suggested' | 'Unmatched';
      }
    >();
    machineProducts.forEach((mp) => {
      const hasSaved = Object.prototype.hasOwnProperty.call(mappings, mp.clean);
      const saved = hasSaved ? mappings[mp.clean] : undefined;
      if (saved === OLD_STOCK_MAPPING) {
        out.set(mp.clean, {
          target: '',
          catId: null,
          displayLabel: 'Old stock',
          status: 'Old stock',
        });
      } else if (saved && saved.trim()) {
        const trimmed = saved.trim();
        const catId = parseCatalogIdFromRef(trimmed);
        const catProd = catId ? catalogById.get(catId) : undefined;
        out.set(mp.clean, {
          target: trimmed,
          catId: catProd ? catProd.id : null,
          displayLabel: catProd ? formatCatalogProductLabel(catProd) : trimmed,
          status: 'Confirmed',
        });
      } else if (hasSaved) {
        out.set(mp.clean, {
          target: '',
          catId: null,
          displayLabel: '',
          status: 'Unmatched',
        });
      } else {
        const catMatch =
          products.length > 0
            ? matchCatalogProductForVendingName(mp.clean, mappings, products)
            : null;
        if (catMatch) {
          out.set(mp.clean, {
            target: `${CAT_MAP_PREFIX}${catMatch.product.id}`,
            catId: catMatch.product.id,
            displayLabel: formatCatalogProductLabel(catMatch.product),
            status:
              catMatch.source === 'alias' || catMatch.source === 'mapped'
                ? 'Confirmed'
                : 'Suggested',
          });
        } else {
          const sug = suggestPurchaseMatch(mp.clean, purchaseNames);
          if (sug) {
            out.set(mp.clean, {
              target: sug,
              catId: null,
              displayLabel: sug,
              status: 'Suggested',
            });
          } else {
            out.set(mp.clean, {
              target: '',
              catId: null,
              displayLabel: '',
              status: 'Unmatched',
            });
          }
        }
      }
    });
    return out;
  }, [machineProducts, mappings, purchaseNames, products, catalogById]);

  // Authoritative unit cost from Purchase Calculation (Total Paid ÷ Purchased Units)
  const resolvePurchaseCpu = useMemo(
    () =>
      (productClean: string, catId: number | null, purchaseLabel: string): number | null => {
        const sm = reconSaleByClean.get(productClean);
        if (sm && sm.matchSource !== 'ignored' && sm.matchedSkuKey) {
          const sku = reconSkuByKey.get(sm.matchedSkuKey);
          if (sku?.avgUnitCost != null) return sku.avgUnitCost;
        }
        if (catId) {
          const catSku = reconSkuByKey.get(catalogSkuKey(catId));
          if (catSku?.avgUnitCost != null) return catSku.avgUnitCost;
          const catCost = catalogPurchaseAgg.get(catId);
          if (catCost && catCost.costUnits > 0) return catCost.totalCost / catCost.costUnits;
        }
        if (purchaseLabel) {
          const pa = purchaseAgg.get(normKey(purchaseLabel));
          if (pa && pa.costUnits > 0) return pa.totalCost / pa.costUnits;
        }
        return null;
      },
    [reconSaleByClean, reconSkuByKey, catalogPurchaseAgg, purchaseAgg],
  );

  // Product Summary & ABC
  const productSummaries = useMemo<ProductSummary[]>(() => {
    const byKey = new Map<
      string,
      {
        displayName: string;
        purchaseName: string;
        catId: number | null;
        units: number;
        sales: number;
        cost: number;
        hasPurchaseCost: boolean;
        machines: Map<string, { units: number; sales: number }>;
      }
    >();

    okSales.forEach((s) => {
      const mp = resolvedMaps.get(s.productClean);
      const groupName = mp?.catId
        ? `${CAT_MAP_PREFIX}${mp.catId}`
        : mp?.target || s.productClean;
      const purchaseLabel = mp?.displayLabel || mp?.target || '';
      const cur = byKey.get(groupName) || {
        displayName: mp?.displayLabel || mp?.target || s.productClean,
        purchaseName: purchaseLabel,
        catId: mp?.catId ?? null,
        units: 0,
        sales: 0,
        cost: 0,
        hasPurchaseCost: false,
        machines: new Map(),
      };
      cur.units += s.qty;
      cur.sales = round2(cur.sales + s.sales);
      const purchaseCpu = resolvePurchaseCpu(s.productClean, cur.catId, purchaseLabel);
      if (purchaseCpu != null) {
        cur.cost = round2(cur.cost + purchaseCpu * s.qty);
        cur.hasPurchaseCost = true;
      }
      const machName = (s.machine || 'VM 1').trim() || 'VM 1';
      const curM = cur.machines.get(machName) || { units: 0, sales: 0 };
      curM.units = round2(curM.units + s.qty);
      curM.sales = round2(curM.sales + s.sales);
      cur.machines.set(machName, curM);
      byKey.set(groupName, cur);
    });

    const list = [...byKey.entries()].map(([k, v]) => {
      const cost = round2(v.cost);
      const profit = round2(v.sales - cost);
      const marginPct = v.sales > 0 ? (profit / v.sales) * 100 : 0;
      const machinesList: MachineSaleBreakdown[] = [...v.machines.entries()]
        .map(([machine, mv]) => ({ machine, units: mv.units, sales: mv.sales }))
        .sort((a, b) => b.units - a.units || a.machine.localeCompare(b.machine));
      return {
        key: k,
        displayName: v.displayName,
        purchaseName: v.purchaseName,
        units: v.units,
        sales: v.sales,
        cost,
        hasPurchaseCost: v.hasPurchaseCost,
        profit,
        marginPct,
        abc: 'C' as 'A' | 'B' | 'C',
        sharePct: 0,
        cumPct: 0,
        machines: machinesList,
      };
    });

    list.sort((a, b) =>
      rankBasis === 'profit' ? b.profit - a.profit : b.sales - a.sales,
    );
    const totalVal = list.reduce(
      (a, p) => a + Math.max(0, rankBasis === 'profit' ? p.profit : p.sales),
      0,
    );
    let cum = 0;
    list.forEach((p) => {
      const val = Math.max(0, rankBasis === 'profit' ? p.profit : p.sales);
      const share = totalVal > 0 ? (val / totalVal) * 100 : 0;
      cum += share;
      p.sharePct = share;
      p.cumPct = cum;
      p.abc = cum <= 80.01 ? 'A' : cum <= 95.01 ? 'B' : 'C';
    });
    return list;
  }, [okSales, resolvedMaps, resolvePurchaseCpu, rankBasis]);

  // Per-machine summary across the active month (lets user compare VM 1, VM 2, ... side by side)
  const machineSummaries = useMemo<MachineSummary[]>(() => {
    const accMap = new Map<
      string,
      {
        machine: string;
        validOrders: number;
        failedOrders: number;
        units: number;
        sales: number;
        cost: number;
        cashlessRevenue: number;
      }
    >();

    const ensureM = (name: string) => {
      const key = (name || 'VM 1').trim() || 'VM 1';
      let cur = accMap.get(key);
      if (!cur) {
        cur = {
          machine: key,
          validOrders: 0,
          failedOrders: 0,
          units: 0,
          sales: 0,
          cost: 0,
          cashlessRevenue: 0,
        };
        accMap.set(key, cur);
      }
      return cur;
    };

    monthScopedSales.forEach((s) => {
      const m = ensureM(s.machine);
      if (isFailedSale(s)) {
        m.failedOrders += 1;
        return;
      }
      m.validOrders += 1;
      m.units += s.qty;
      m.sales = round2(m.sales + s.sales);

      const saved = Object.prototype.hasOwnProperty.call(mappings, s.productClean)
        ? mappings[s.productClean]
        : undefined;
      let catId = saved ? parseCatalogIdFromRef(saved.trim()) : null;
      let targetLabel = saved && saved !== OLD_STOCK_MAPPING ? saved.trim() : '';
      if (!catId && !targetLabel && products.length > 0) {
        const cm = matchCatalogProductForVendingName(s.productClean, mappings, products);
        if (cm) {
          catId = cm.product.id;
          targetLabel = formatCatalogProductLabel(cm.product);
        }
      }
      if (catId && catalogById.has(catId)) {
        targetLabel = formatCatalogProductLabel(catalogById.get(catId)!);
      }
      const purchaseCpu = resolvePurchaseCpu(s.productClean, catId, targetLabel);
      const lineCost = purchaseCpu != null ? round2(purchaseCpu * s.qty) : 0;
      m.cost = round2(m.cost + lineCost);

      if (!/cash/i.test(s.payment || '') || /cashless|qr|ewallet|tng|card|paywave|duitnow/i.test(s.payment || '')) {
        if (s.payment && !/^other$/i.test(s.payment)) {
          m.cashlessRevenue = round2(m.cashlessRevenue + s.sales);
        }
      }
    });

    const totalRevAll = [...accMap.values()].reduce((a, b) => a + b.sales, 0);
    return [...accMap.values()]
      .map((m) => {
        const totOrders = m.validOrders + m.failedOrders;
        const profit = round2(m.sales - m.cost);
        return {
          machine: m.machine,
          validOrders: m.validOrders,
          failedOrders: m.failedOrders,
          successRatePct: totOrders > 0 ? (m.validOrders / totOrders) * 100 : 100,
          units: m.units,
          sales: m.sales,
          cost: m.cost,
          profit,
          marginPct: m.sales > 0 ? (profit / m.sales) * 100 : 0,
          sharePct: totalRevAll > 0 ? (m.sales / totalRevAll) * 100 : 0,
          cashlessPct: m.sales > 0 ? (m.cashlessRevenue / m.sales) * 100 : 0,
        };
      })
      .sort((a, b) => b.sales - a.sales || a.machine.localeCompare(b.machine));
  }, [monthScopedSales, mappings, products, catalogById, resolvePurchaseCpu]);

  // Stock Movement
  const stockRows = useMemo(() => {
    const items = new Set<string>();
    const labelToCatId = new Map<string, number>();
    catalogPurchaseAgg.forEach((v, id) => {
      items.add(v.label);
      labelToCatId.set(normKey(v.label), id);
    });
    purchaseAgg.forEach((v) => {
      if (!labelToCatId.has(normKey(v.name))) items.add(v.name);
    });
    productSummaries.forEach((p) => {
      if (p.purchaseName) {
        items.add(p.purchaseName);
        const cid = parseCatalogIdFromRef(p.key);
        if (cid) labelToCatId.set(normKey(p.purchaseName), cid);
      }
    });

    return [...items]
      .sort()
      .map((item) => {
        const cid = labelToCatId.get(normKey(item));
        const catPa = cid ? catalogPurchaseAgg.get(cid) : undefined;
        const pa = purchaseAgg.get(normKey(item));
        const bought = catPa ? round2(catPa.units) : pa ? round2(pa.units) : 0;
        const sold = productSummaries
          .filter((p) => normKey(p.purchaseName) === normKey(item))
          .reduce((a, p) => a + p.units, 0);
        const edit = stockEdits[item] || {};
        const opening = edit.opening ?? 0;
        const rawExpected = round2(opening + bought - sold);
        const expected = Math.max(0, rawExpected);
        const oldStockUsed = rawExpected < 0 ? round2(-rawExpected) : 0;
        const counted: number | '' = edit.counted ?? '';
        const diff: number | '' =
          counted === '' ? '' : round2(counted - expected);
        return { item, opening, bought, sold, expected, oldStockUsed, counted, diff };
      });
  }, [purchaseAgg, catalogPurchaseAgg, productSummaries, stockEdits]);

  // Charts data
  const chartDay = useMemo(() => {
    const m = new Map<string, number>();
    okSales.forEach((s) => m.set(s.dateIso, round2((m.get(s.dateIso) || 0) + s.sales)));
    return [...m.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([d, v]) => ({ label: d.slice(5), value: v }));
  }, [okSales]);

  const chartHour = useMemo(() => {
    const arr = Array.from({ length: 24 }, (_, h) => ({
      label: String(h).padStart(2, '0'),
      value: 0,
    }));
    okSales.forEach((s) => {
      if (s.hour >= 0 && s.hour < 24) arr[s.hour].value = round2(arr[s.hour].value + s.sales);
    });
    return arr;
  }, [okSales]);

  const chartDow = useMemo(() => {
    const sums = new Array(7).fill(0);
    const daySets = Array.from({ length: 7 }, () => new Set<string>());
    okSales.forEach((s) => {
      sums[s.dow] += s.sales;
      daySets[s.dow].add(s.dateIso);
    });
    return DOW_LABELS.map((label, i) => ({
      label,
      value: daySets[i].size ? round2(sums[i] / daySets[i].size) : 0,
    }));
  }, [okSales]);

  // Payments breakdown
  const payments = useMemo(() => {
    const m = new Map<string, { count: number; total: number }>();
    okSales.forEach((s) => {
      const cur = m.get(s.payment) || { count: 0, total: 0 };
      cur.count += 1;
      cur.total = round2(cur.total + s.sales);
      m.set(s.payment, cur);
    });
    return [...m.entries()]
      .map(([method, v]) => ({ method, ...v }))
      .sort((a, b) => b.total - a.total);
  }, [okSales]);

  const totals = useMemo(() => {
    const totSales = round2(productSummaries.reduce((a, p) => a + p.sales, 0));
    const totCost = round2(productSummaries.reduce((a, p) => a + p.cost, 0));
    const totProfit = round2(totSales - totCost);
    const totUnits = productSummaries.reduce((a, p) => a + p.units, 0);
    const margin = totSales > 0 ? (totProfit / totSales) * 100 : 0;
    const costCoveredSales = round2(
      productSummaries.reduce((a, p) => a + (p.hasPurchaseCost ? p.sales : 0), 0),
    );
    const costCoveragePct = totSales > 0 ? (costCoveredSales / totSales) * 100 : 0;
    return { totSales, totCost, totProfit, totUnits, margin, costCoveragePct };
  }, [productSummaries]);

  const sortedMachineSummaries = useMemo(
    () =>
      sortByState(machineSummaries, machSort, {
        machine: (a, b) => cmpText(a.machine, b.machine),
        orders: (a, b) => cmpNum(a.validOrders, b.validOrders),
        success: (a, b) => cmpNum(a.successRatePct, b.successRatePct),
        units: (a, b) => cmpNum(a.units, b.units),
        sales: (a, b) => cmpNum(a.sales, b.sales),
        cost: (a, b) => cmpNum(a.cost, b.cost),
        profit: (a, b) => cmpNum(a.profit, b.profit),
        margin: (a, b) => cmpNum(a.marginPct, b.marginPct),
        share: (a, b) => cmpNum(a.sharePct, b.sharePct),
      }),
    [machineSummaries, machSort],
  );

  const sortedProductSummaries = useMemo(
    () =>
      sortByState(productSummaries, prodSort, {
        abc: (a, b) => cmpText(a.abc, b.abc),
        name: (a, b) => cmpText(a.displayName, b.displayName),
        machines: (a, b) =>
          cmpText(
            a.machines.map((m) => `${m.machine}:${m.units}`).join(', '),
            b.machines.map((m) => `${m.machine}:${m.units}`).join(', '),
          ),
        units: (a, b) => cmpNum(a.units, b.units),
        sales: (a, b) => cmpNum(a.sales, b.sales),
        cost: (a, b) => cmpNum(a.cost, b.cost),
        profit: (a, b) => cmpNum(a.profit, b.profit),
        margin: (a, b) => cmpNum(a.marginPct, b.marginPct),
        share: (a, b) => cmpNum(a.sharePct, b.sharePct),
      }),
    [productSummaries, prodSort],
  );

  const sortedStockRows = useMemo(
    () =>
      sortByState(stockRows, stockSort, {
        item: (a, b) => cmpText(a.item, b.item),
        opening: (a, b) => cmpNum(a.opening, b.opening),
        bought: (a, b) => cmpNum(a.bought, b.bought),
        sold: (a, b) => cmpNum(a.sold, b.sold),
        expected: (a, b) => cmpNum(a.expected, b.expected),
        counted: (a, b) =>
          cmpNum(a.counted === '' ? null : a.counted, b.counted === '' ? null : b.counted),
        diff: (a, b) =>
          cmpNum(a.diff === '' ? null : a.diff, b.diff === '' ? null : b.diff),
      }),
    [stockRows, stockSort],
  );

  const sortedMachineProducts = useMemo(
    () =>
      sortByState(machineProducts, mapSort, {
        clean: (a, b) => cmpText(a.clean, b.clean),
        units: (a, b) => cmpNum(a.units, b.units),
        target: (a, b) => {
          const ta = resolvedMaps.get(a.clean)?.displayLabel || '';
          const tb = resolvedMaps.get(b.clean)?.displayLabel || '';
          return cmpText(ta, tb);
        },
        status: (a, b) =>
          cmpText(resolvedMaps.get(a.clean)?.status, resolvedMaps.get(b.clean)?.status),
      }),
    [machineProducts, mapSort, mappings, resolvedMaps],
  );

  const sortedSaleEntries = useMemo(
    () =>
      sortByState(filteredSaleEntries, saleRowSort, {
        date: (a, b) => cmpText(a.row.dateIso, b.row.dateIso),
        machine: (a, b) => cmpText(a.row.machine, b.row.machine),
        product: (a, b) => cmpText(a.row.productClean, b.row.productClean),
        qty: (a, b) => cmpNum(a.row.qty, b.row.qty),
        price: (a, b) => cmpNum(a.row.price, b.row.price),
        sales: (a, b) => cmpNum(a.row.sales, b.row.sales),
        cost: (a, b) => cmpNum(a.row.machineCost, b.row.machineCost),
        payment: (a, b) => cmpText(a.row.payment, b.row.payment),
        status: (a, b) => cmpText(a.row.status, b.row.status),
      }),
    [filteredSaleEntries, saleRowSort],
  );

  const sortedPayments = useMemo(
    () =>
      sortByState(payments, paySort, {
        method: (a, b) => cmpText(a.method, b.method),
        count: (a, b) => cmpNum(a.count, b.count),
        total: (a, b) => cmpNum(a.total, b.total),
      }),
    [payments, paySort],
  );

  const sortedFailedSales = useMemo(
    () =>
      sortByState(failedSales, failSort, {
        date: (a, b) => cmpText(a.dateIso, b.dateIso),
        machine: (a, b) => cmpText(a.machine, b.machine),
        product: (a, b) => cmpText(a.productRaw, b.productRaw),
        sales: (a, b) => cmpNum(a.sales, b.sales),
        status: (a, b) => cmpText(a.status, b.status),
      }),
    [failedSales, failSort],
  );

  const handleLoadPurchases = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!canEdit) return;
    const files = [...(e.target.files || [])];
    e.target.value = '';
    if (!files.length) return;
    const loaded: PurchaseLine[] = [];
    for (const f of files) {
      try {
        loaded.push(...(await parsePurchaseFile(f)));
      } catch {
        setPMsg(`Could not read ${f.name}.`);
      }
    }
    const merged = dedupPurchases([...filePurchases, ...loaded]);
    setFilePurchases(merged);
    setPMsg(`Loaded ${loaded.length} purchase line(s).`);
    onLogData('Vending purchase files loaded', `${loaded.length} lines`);
  };

  const handleSalesFiles = async (files: File[]) => {
    if (!canEdit) return;
    const csvs = files.filter((f) => /\.csv$/i.test(f.name) || /csv/i.test(f.type));
    if (!csvs.length) {
      setStatus({
        text: 'Please choose .csv sales report files from Nuboxtech.',
        tone: 'bad',
      });
      return;
    }
    try {
      const parsed: VendingSaleRow[] = [];
      const fallbackLabel = uploadMachineLabel.trim() || 'VM 1';
      for (const f of csvs) {
        parsed.push(
          ...parseNuboxCsv(await f.text(), {
            defaultMachine: fallbackLabel,
            forceMachine: uploadMachineMode === 'force' ? fallbackLabel : undefined,
            fileName: f.name,
          }),
        );
      }
      if (!parsed.length) {
        setStatus({
          text: 'No product rows could be found in that CSV. Make sure it is a Nuboxtech sales report with a Product name column.',
          tone: 'bad',
        });
        return;
      }
      const { merged, addedCount, skippedDuplicates } = mergeSalesWithDedup(sales, parsed);
      setSales(merged);
      const addedSlice = merged.slice(sales.length);
      const succCount = addedSlice.filter((r) => !isFailedSale(r)).length;
      const failCount = addedSlice.length - succCount;
      const loadedMachines = [...new Set(parsed.map((r) => r.machine))].sort();
      setStatus({
        text:
          addedCount === 0
            ? `All ${parsed.length} row(s) in ${csvs.length} file(s) were already loaded (${skippedDuplicates} duplicate(s) skipped).`
            : `Loaded ${addedCount} new row(s) (${succCount} successful, ${failCount} failed) for ${loadedMachines.join(', ')}${
                skippedDuplicates > 0 ? ` · skipped ${skippedDuplicates} duplicate(s)` : ''
              }. Syncing to cloud…`,
        tone: addedCount === 0 ? 'info' : 'ok',
      });
      onLogData(
        'Vending sales loaded',
        `${csvs.map((f) => f.name).join(', ')} (+${addedCount} rows${
          skippedDuplicates > 0 ? `, ${skippedDuplicates} dup skipped` : ''
        } · ${loadedMachines.join(', ')})`,
      );
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Unable to read CSV file.';
      setStatus({ text: `Could not load sales CSV: ${msg}`, tone: 'bad' });
    }
  };

  const handleRenameMachineSave = () => {
    if (!canEdit || !renameMachine) return;
    const from = renameMachine.from;
    const to = renameMachine.to.trim();
    if (!to || to === from) {
      setRenameMachine(null);
      return;
    }
    const updatedCount = sales.filter((r) => ((r.machine || 'VM 1').trim() || 'VM 1') === from).length;
    setSales((prev) =>
      prev.map((row) => {
        const curM = (row.machine || 'VM 1').trim() || 'VM 1';
        return curM === from ? { ...row, machine: to } : row;
      }),
    );
    if (machineFilter === from) setMachineFilter(to);
    setRenameMachine(null);
    setStatus({
      text: `Renamed "${from}" to "${to}" across ${updatedCount} sale row(s). Syncing to cloud…`,
      tone: 'ok',
    });
    onLogData('Machine renamed', `${from} → ${to} (${updatedCount} rows)`);
  };

  const handleAiMatch = async () => {
    if (!canEdit) return;
    if (!aiReady) {
      setAiMsg('AI is not configured yet (check Admin & Settings > AI Setup or Settings > Secrets).');
      return;
    }
    const unmatched = machineProducts
      .filter((mp) => resolvedMaps.get(mp.clean)?.status === 'Unmatched')
      .map((mp) => mp.clean);
    const catalogChoices = products
      .filter((p) => p.active !== false)
      .map((p) => ({
        label: formatCatalogProductLabel(p),
        ref: `${CAT_MAP_PREFIX}${p.id}`,
      }));
    const choiceList = catalogChoices.length > 0
      ? catalogChoices.map((c) => c.label)
      : purchaseNames;
    if (!unmatched.length || !choiceList.length) {
      setAiMsg('Nothing left to match (or no catalog/purchase items loaded).');
      return;
    }
    const labelToCatRef = new Map(catalogChoices.map((c) => [c.label, c.ref]));
    setAiMsg(`Asking AI to match ${unmatched.length} product(s)…`);
    try {
      const res = await aiSample.json(VENDING_AI_PROMPT(unmatched, choiceList));
      const m = res?.matches || {};
      const next = { ...mappings };
      const learned: Array<{ catalogProductId: number; vendingAliases: string[] }> = [];
      let hits = 0;
      Object.entries(m).forEach(([k, v]) => {
        if (typeof v === 'string' && v.trim()) {
          const trimmed = v.trim();
          const catRef = labelToCatRef.get(trimmed);
          next[k] = catRef || trimmed;
          const catId = parseCatalogIdFromRef(next[k]);
          if (catId) learned.push({ catalogProductId: catId, vendingAliases: [k] });
          hits++;
        }
      });
      setMappings(next);
      if (canManageProducts && learned.length > 0) {
        void onLearnCatalogAliases?.(learned);
      }
      setAiMsg(`AI matched ${hits} product(s).`);
    } catch {
      setAiMsg('AI matching failed. Try again or pick manually.');
    }
  };

  const unconfirmedCount = [...resolvedMaps.values()].filter(
    (v) => v.status !== 'Confirmed' && v.status !== 'Old stock',
  ).length;

  return (
    <section>
      <header className="oh-header-grad px-4 py-7">
        <div className="max-w-[1100px] mx-auto grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Vending machine sales
            </h1>
            <p className="text-sm text-white/90 mt-1">
              Sales, profit, best and slowest sellers, ABC groups and stock movement from the Nuboxtech report.
            </p>
          </div>
          <dl className="grid grid-cols-2 md:grid-cols-1 gap-2 min-w-[180px]">
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Period</dt>
              <dd className="text-xs font-semibold tabular-nums">
                {salesPeriod.min
                  ? `${salesPeriod.min} → ${salesPeriod.max}`
                  : '–'}
              </dd>
            </div>
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Products sold</dt>
              <dd className="text-sm font-semibold tabular-nums">
                {productSummaries.length}
              </dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="max-w-[1100px] mx-auto px-4 py-6 pb-16">
        <p className="text-sm text-[var(--muted)] max-w-3xl mb-4">
          Drop the sales report (.csv) downloaded from Nuboxtech. Names are cleaned automatically and matched against your supplier receipts for stock movement and true unit cost.
        </p>

        {/* Step 1: Purchases */}
        <div className="oh-panel rounded-xl p-4 mb-4">
          <div className="text-sm font-semibold">
            Step 1 · Purchases{' '}
            <span className="font-normal text-xs text-[var(--muted)]">
              (what you bought)
            </span>
          </div>
          <p className="text-xs text-[var(--muted)] mt-1 mb-3">
            Anything on the Supplier receipts tab is used automatically{canEdit ? ', or load an exported Excel (.xlsx) / Items .csv file.' : '.'}
          </p>
          <div className="flex flex-wrap items-center gap-2.5">
            {canEdit && (
              <button
                type="button"
                onClick={() => pFileRef.current?.click()}
                className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Load purchases file(s)
              </button>
            )}
            {canEdit && filePurchases.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  setFilePurchases([]);
                  saveStoredPurchaseFiles([]);
                  setPMsg('Forgot loaded purchase files.');
                }}
                className="px-3 py-1.5 rounded-lg oh-btn-danger text-xs cursor-pointer"
              >
                Forget loaded files
              </button>
            )}
            <label className="text-xs text-[var(--muted)] flex items-center gap-1.5">
              Bought from
              <input
                type="date"
                value={pFrom}
                onChange={(e) => setPFrom(e.target.value)}
                className="px-2 py-1 rounded oh-field text-xs"
              />
            </label>
            <label className="text-xs text-[var(--muted)] flex items-center gap-1.5">
              up to
              <input
                type="date"
                value={pTo}
                onChange={(e) => setPTo(e.target.value)}
                className="px-2 py-1 rounded oh-field text-xs"
              />
            </label>
          </div>
          <input
            ref={pFileRef}
            type="file"
            accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
            multiple
            onChange={handleLoadPurchases}
            hidden
          />
          <p className="text-xs text-[var(--muted)] mt-2">
            {filteredPurchases.length} purchase line(s) active ({recPurchases.length} from receipts tab, {filePurchases.length} from loaded files).
            {pMsg ? ` ${pMsg}` : ''}
          </p>
        </div>

        {/* Step 2: Sales CSV */}
        {canEdit && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
              <div className="text-sm font-semibold">
                Step 2 · Sales{' '}
                <span className="font-normal text-xs text-[var(--muted)]">
                  (multi-machine CSV import with duplicate protection)
                </span>
              </div>
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <label className="flex items-center gap-1.5 text-[var(--muted)]">
                  <span>Machine tag</span>
                  <select
                    value={uploadMachineMode}
                    onChange={(e) => setUploadMachineMode(e.target.value as 'auto' | 'force')}
                    className="px-2 py-1 rounded-lg oh-field text-xs"
                  >
                    <option value="auto">Auto from CSV / filename (fallback below)</option>
                    <option value="force">Assign all rows in upload to:</option>
                  </select>
                </label>
                <input
                  type="text"
                  list="vm-machine-suggestions"
                  value={uploadMachineLabel}
                  onChange={(e) => setUploadMachineLabel(e.target.value)}
                  placeholder="e.g. VM 1, VM 2"
                  aria-label="Machine name for uploaded CSV"
                  className="w-28 px-2 py-1 rounded-lg oh-field text-xs font-medium"
                />
                <datalist id="vm-machine-suggestions">
                  {[...new Set([...machines, 'VM 1', 'VM 2', 'VM 3', 'VM 4'])].map((m) => (
                    <option key={m} value={m} />
                  ))}
                </datalist>
              </div>
            </div>
            <div
              onClick={() => sFileRef.current?.click()}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.preventDefault();
                  sFileRef.current?.click();
                }
              }}
              onDragEnter={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragOver={(e) => {
                e.preventDefault();
                setDragOver(true);
              }}
              onDragLeave={(e) => {
                e.preventDefault();
                setDragOver(false);
              }}
              onDrop={(e) => {
                e.preventDefault();
                setDragOver(false);
                handleSalesFiles([...e.dataTransfer.files]);
              }}
              tabIndex={0}
              role="button"
              className={`oh-panel rounded-2xl border-2 border-dashed p-7 text-center cursor-pointer transition-colors ${
                dragOver
                  ? 'border-[var(--accent)] bg-[var(--field)]'
                  : 'border-[var(--line)] hover:border-[var(--accent)]'
              }`}
            >
              <Upload className="w-6 h-6 mx-auto mb-2 text-[var(--accent)]" />
              <div className="font-semibold text-base">
                Drop Nuboxtech sales report (.csv) for one or more machines here
              </div>
              <div className="text-xs text-[var(--muted)] mt-1">
                or click to choose .csv files (e.g. VM 1, VM 2) — duplicate rows on re-upload are skipped automatically
              </div>
              <div className="text-[11px] text-[var(--muted)] mt-1.5">
                Stock stays pooled centrally across all machines while sales show per machine.
              </div>
              <input
                ref={sFileRef}
                type="file"
                accept=".csv,text/csv"
                multiple
                onChange={(e) => {
                  handleSalesFiles([...(e.target.files || [])]);
                  e.target.value = '';
                }}
                hidden
              />
            </div>
          </>
        )}
        {status && (
          <div
            role={status.tone === 'bad' ? 'alert' : 'status'}
            className={`mt-3 rounded-xl px-3.5 py-2.5 text-xs font-medium border ${
              status.tone === 'bad'
                ? 'bg-[var(--badbg)] border-[var(--bad)] text-[var(--bad)]'
                : status.tone === 'ok'
                  ? 'oh-panel border-[var(--ok)] text-[var(--ok)]'
                  : 'oh-panel text-[var(--muted)]'
            }`}
          >
            {status.text}
          </div>
        )}

        {/* Controls */}
        <div className="oh-panel rounded-xl p-3.5 mt-4 flex flex-wrap items-center gap-3">
          {availableMonths.length > 0 && (
            <label className="text-xs font-semibold flex items-center gap-1.5">
              Month
              <select
                value={activeMonthFilter}
                onChange={(e) => setSalesMonthFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg oh-field text-xs tabular-nums"
              >
                <option value="__ALL__">All months ({sales.length} rows)</option>
                {availableMonths.map((m) => (
                  <option key={m.month} value={m.month}>
                    {m.month} ({m.count})
                  </option>
                ))}
              </select>
            </label>
          )}
          {machines.length >= 1 && (
            <label className="text-xs font-semibold flex items-center gap-1.5">
              Machine
              <select
                value={activeMachineFilter}
                onChange={(e) => setMachineFilter(e.target.value)}
                className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
              >
                <option value="__ALL__">
                  All machines ({machines.length})
                </option>
                {machines.map((m) => (
                  <option key={m} value={m}>
                    {m}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label className="text-xs font-semibold flex items-center gap-1.5">
            Rank products by
            <select
              value={rankBasis}
              onChange={(e) => setRankBasis(e.target.value as 'sales' | 'profit')}
              className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
            >
              <option value="sales">Sales ({currency})</option>
              <option value="profit">Profit ({currency})</option>
            </select>
          </label>
          <div className="text-xs text-[var(--muted)] px-1">
            Cost basis:{' '}
            <span className="font-semibold text-[var(--fg)]">
              Purchase calculation
            </span>
          </div>

          {sales.length > 0 && (
            <div className="flex gap-2 ml-auto">
              <button
                type="button"
                disabled={!canExport}
                onClick={async () => {
                  if (!onGuardExport()) return;
                  const fn = await exportVendingExcel(
                    productSummaries,
                    payments,
                    stockRows,
                    failedSales,
                    activeMonthFilter !== '__ALL__'
                      ? activeMonthFilter
                      : salesPeriod.max || 'report',
                    machineSummaries,
                  );
                  onLogExport('Exported vending report (XLSX)', fn);
                }}
                className="px-3.5 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer"
              >
                Download Excel (.xlsx)
              </button>
              <button
                type="button"
                disabled={!canDelete}
                onClick={() => {
                  if (!onGuardDelete('clear loaded vending sales')) return;
                  setClearSalesModalOpen(true);
                }}
                className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Clear loaded sales
              </button>
            </div>
          )}
        </div>

        {/* Report Body */}
        {sales.length > 0 && (
          <div className="space-y-6 mt-5">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Total sales</div>
                <div className="text-xl font-bold tabular-nums mt-0.5">
                  {currency} {fmtMoney(totals.totSales)}
                </div>
                <div className="text-xs text-[var(--muted)] tabular-nums">
                  {totals.totUnits} units sold
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Total cost</div>
                <div className="text-xl font-bold tabular-nums mt-0.5">
                  {currency} {fmtMoney(totals.totCost)}
                </div>
                <div className="text-xs text-[var(--muted)] tabular-nums">
                  Purchase calculation · {totals.costCoveragePct.toFixed(0)}% matched
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Gross profit</div>
                <div className="text-xl font-bold tabular-nums text-[var(--ok)] mt-0.5">
                  {currency} {fmtMoney(totals.totProfit)}
                </div>
                <div className="text-xs text-[var(--muted)] tabular-nums">
                  {totals.margin.toFixed(1)}% margin
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Failed / refunded</div>
                <div className="text-xl font-bold tabular-nums text-[var(--warn)] mt-0.5">
                  {failedSales.length}
                </div>
                <div className="text-xs text-[var(--muted)]">
                  {failedSales.filter((f) => !f.refunded).length} not marked refunded
                </div>
              </div>
            </div>

            {unconfirmedCount > 0 && (
              <div className="oh-panel rounded-xl p-3.5 flex flex-wrap items-center justify-between gap-2 text-xs">
                <span>
                  <b>{unconfirmedCount}</b> machine product name(s) are not yet confirmed against a purchase item.
                </span>
                <button
                  type="button"
                  onClick={() => {
                    if (mapRef.current) {
                      mapRef.current.open = true;
                      mapRef.current.scrollIntoView({ behavior: 'smooth' });
                    }
                  }}
                  className="px-3 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer"
                >
                  Review name matching
                </button>
              </div>
            )}

            {/* Machines Breakdown (Where Sales Happen) */}
            {machineSummaries.length > 0 && (
              <div>
                <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
                  <div>
                    <h2 className="font-display text-base font-semibold flex items-center gap-2">
                      <Cpu className="w-4 h-4 text-[var(--accent)]" />
                      <span>Vending machines ({machineSummaries.length})</span>
                    </h2>
                    <p className="text-xs text-[var(--muted)]">
                      Click a machine row to filter this view by that machine. Inventory remains pooled across all machines.
                    </p>
                  </div>
                  {activeMachineFilter !== '__ALL__' && (
                    <button
                      type="button"
                      onClick={() => setMachineFilter('__ALL__')}
                      className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer"
                    >
                      Show all machines
                    </button>
                  )}
                </div>
                <div className="oh-panel rounded-xl overflow-hidden">
                  <div className="overflow-auto">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead className="bg-[var(--accent2)] text-white text-left">
                        <tr>
                          <SortTh label="Machine" colKey="machine" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Orders" colKey="orders" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label="Success %" colKey="success" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label="Units" colKey="units" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label={`Sales (${currency})`} colKey="sales" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label={`Cost (${currency})`} colKey="cost" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label={`Profit (${currency})`} colKey="profit" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label="Margin %" colKey="margin" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label="Share %" colKey="share" sort={machSort} onSort={(k, d) => setMachSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          {canEdit && <th className="py-2 px-3 text-right">Label</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {sortedMachineSummaries.map((m) => {
                          const isSelected = activeMachineFilter === m.machine;
                          return (
                            <tr
                              key={m.machine}
                              onClick={() =>
                                setMachineFilter((cur) => (cur === m.machine ? '__ALL__' : m.machine))
                              }
                              className={`border-b border-[var(--line)] cursor-pointer transition-colors ${
                                isSelected
                                  ? 'bg-[var(--accent)]/12'
                                  : 'hover:bg-[var(--field)]/60'
                              }`}
                            >
                              <td className="py-2 px-3 font-semibold">
                                <span className={isSelected ? 'text-[var(--accent)]' : ''}>
                                  {m.machine}
                                </span>
                                {isSelected && (
                                  <span className="ml-1.5 text-[10px] font-medium text-[var(--accent)]">
                                    (filtered)
                                  </span>
                                )}
                              </td>
                              <td className="py-2 px-3 text-right">
                                {m.validOrders}
                                {m.failedOrders > 0 && (
                                  <span className="text-[var(--bad)]"> ({m.failedOrders}F)</span>
                                )}
                              </td>
                              <td
                                className={`py-2 px-3 text-right font-medium ${
                                  m.successRatePct >= 97
                                    ? 'text-[var(--ok)]'
                                    : m.successRatePct >= 92
                                      ? 'text-[var(--warn)]'
                                      : 'text-[var(--bad)]'
                                }`}
                              >
                                {m.successRatePct.toFixed(1)}%
                              </td>
                              <td className="py-2 px-3 text-right">{m.units}</td>
                              <td className="py-2 px-3 text-right font-medium">{fmtMoney(m.sales)}</td>
                              <td className="py-2 px-3 text-right">{fmtMoney(m.cost)}</td>
                              <td className="py-2 px-3 text-right font-semibold text-[var(--ok)]">
                                {fmtMoney(m.profit)}
                              </td>
                              <td className="py-2 px-3 text-right">{m.marginPct.toFixed(1)}%</td>
                              <td className="py-2 px-3 text-right">{m.sharePct.toFixed(1)}%</td>
                              {canEdit && (
                                <td className="py-1.5 px-3 text-right" onClick={(e) => e.stopPropagation()}>
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setRenameMachine({ from: m.machine, to: m.machine })
                                    }
                                    title={`Rename or merge "${m.machine}" (e.g. to VM 1)`}
                                    className="inline-flex items-center gap-1 px-2 py-0.5 rounded oh-btn-alt text-[11px] cursor-pointer"
                                  >
                                    <Edit3 className="w-3 h-3" />
                                    <span>Rename</span>
                                  </button>
                                </td>
                              )}
                            </tr>
                          );
                        })}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            )}

            {/* Charts */}
            <div>
              <h2 className="font-display text-base font-semibold mb-2">
                Sales over time
              </h2>
              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <figure className="oh-panel rounded-xl p-3">
                  <figcaption className="text-xs font-semibold mb-2">
                    Sales per day ({currency})
                  </figcaption>
                  <BarChartSvg data={chartDay} currency={currency} />
                </figure>
                <figure className="oh-panel rounded-xl p-3">
                  <figcaption className="text-xs font-semibold mb-2">
                    Sales by hour of day ({currency})
                  </figcaption>
                  <BarChartSvg data={chartHour} currency={currency} />
                </figure>
                <figure className="oh-panel rounded-xl p-3">
                  <figcaption className="text-xs font-semibold mb-2">
                    Average sales by weekday ({currency})
                  </figcaption>
                  <BarChartSvg data={chartDow} currency={currency} />
                </figure>
              </div>
            </div>

            {/* Products & ABC */}
            <div>
              <h2 className="font-display text-base font-semibold">
                Products and ABC groups
              </h2>
              <p className="text-xs text-[var(--muted)] mb-2">
                A = first 80% of total, B = next 15%, C = last 5%.
              </p>
              <div className="oh-panel rounded-xl overflow-hidden">
                <div className="overflow-auto max-h-[420px]">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="ABC" colKey="abc" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Product" colKey="name" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Where Sold" colKey="machines" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Units" colKey="units" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label={`Sales (${currency})`} colKey="sales" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label={`Cost (${currency})`} colKey="cost" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label={`Profit (${currency})`} colKey="profit" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Margin %" colKey="margin" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Share %" colKey="share" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedProductSummaries.map((p) => (
                        <tr key={p.key} className="border-b border-[var(--line)]">
                          <td className="py-1.5 px-3 font-bold">
                            <span
                              className={
                                p.abc === 'A'
                                  ? 'text-[var(--ok)]'
                                  : p.abc === 'B'
                                    ? 'text-[var(--warn)]'
                                    : 'text-[var(--muted)]'
                              }
                            >
                              {p.abc}
                            </span>
                          </td>
                          <td className="py-1.5 px-3 font-medium">{p.displayName}</td>
                          <td className="py-1.5 px-3">
                            <div className="flex flex-wrap gap-1">
                              {p.machines.map((mb) => (
                                <span
                                  key={mb.machine}
                                  className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--field)] border border-[var(--line)] text-[10px] font-medium whitespace-nowrap"
                                >
                                  <span>{mb.machine}</span>
                                  <span className="text-[var(--accent)] font-semibold">{mb.units}</span>
                                </span>
                              ))}
                            </div>
                          </td>
                          <td className="py-1.5 px-3 text-right">{p.units}</td>
                          <td className="py-1.5 px-3 text-right">{fmtMoney(p.sales)}</td>
                          <td className="py-1.5 px-3 text-right">
                            {p.hasPurchaseCost ? (
                              fmtMoney(p.cost)
                            ) : (
                              <span
                                className="text-[var(--muted)]"
                                title="No purchase cost matched yet"
                              >
                                —
                              </span>
                            )}
                          </td>
                          <td className="py-1.5 px-3 text-right font-semibold">
                            {fmtMoney(p.profit)}
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            {p.marginPct.toFixed(1)}%
                          </td>
                          <td className="py-1.5 px-3 text-right">
                            {p.sharePct.toFixed(1)}%
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Stock Movement */}
            <div>
              <h2 className="font-display text-base font-semibold">
                Stock movement
              </h2>
              <p className="text-xs text-[var(--muted)] mb-2">
                Expected left = opening stock + bought − sold. Type opening or counted stock to save automatically.
              </p>
              <div className="oh-panel rounded-xl overflow-hidden">
                <div className="overflow-auto max-h-[380px]">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="Item" colKey="item" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Opening" colKey="opening" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Bought" colKey="bought" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Sold" colKey="sold" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Expected left" colKey="expected" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Counted" colKey="counted" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Difference" colKey="diff" sort={stockSort} onSort={(k, d) => setStockSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedStockRows.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-5 text-center text-[var(--muted)]">
                            Load purchases or match machine names to see stock movement.
                          </td>
                        </tr>
                      ) : (
                        sortedStockRows.map((s) => (
                          <tr key={s.item} className="border-b border-[var(--line)]">
                            <td className="py-1.5 px-3 font-medium">{s.item}</td>
                            <td className="py-1 px-2 text-right">
                              <input
                                type="number"
                                readOnly={!canEdit}
                                value={s.opening || ''}
                                placeholder="0"
                                onChange={(e) => {
                                  if (!canEdit) return;
                                  const v = parseFloat(e.target.value);
                                  const next = {
                                    ...stockEdits,
                                    [s.item]: {
                                      ...stockEdits[s.item],
                                      opening: Number.isFinite(v) ? v : 0,
                                    },
                                  };
                                  setStockEdits(next);
                                  saveVendingStockEdits(next);
                                }}
                                className="w-16 px-1.5 py-1 rounded oh-field text-xs text-right"
                              />
                            </td>
                            <td className="py-1.5 px-3 text-right">{s.bought}</td>
                            <td className="py-1.5 px-3 text-right">{s.sold}</td>
                            <td className="py-1.5 px-3 text-right font-semibold">
                              <div>{s.expected}</div>
                              {s.oldStockUsed > 0 && (
                                <div className="text-[10px] font-normal text-[var(--warn)]">
                                  +{s.oldStockUsed} old stock
                                </div>
                              )}
                            </td>
                            <td className="py-1 px-2 text-right">
                              <input
                                type="number"
                                readOnly={!canEdit}
                                value={s.counted === '' ? '' : s.counted}
                                placeholder="–"
                                onChange={(e) => {
                                  if (!canEdit) return;
                                  const v = parseFloat(e.target.value);
                                  const next = {
                                    ...stockEdits,
                                    [s.item]: {
                                      ...stockEdits[s.item],
                                      counted:
                                        e.target.value === '' || !Number.isFinite(v)
                                          ? undefined
                                          : v,
                                    },
                                  };
                                  setStockEdits(next);
                                  saveVendingStockEdits(next);
                                }}
                                className="w-16 px-1.5 py-1 rounded oh-field text-xs text-right"
                              />
                            </td>
                            <td
                              className={`py-1.5 px-3 text-right font-semibold ${
                                typeof s.diff === 'number' && s.diff < 0
                                  ? 'text-[var(--bad)]'
                                  : ''
                              }`}
                            >
                              {s.diff === '' ? '–' : s.diff}
                            </td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Name Matching */}
            <details ref={mapRef} className="oh-panel rounded-xl px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Match machine names to purchases{' '}
                <span className="font-normal text-xs text-[var(--muted)]">
                  · {machineProducts.length} machine names · {unconfirmedCount} unconfirmed
                </span>
              </summary>
              <div className="mt-3 space-y-3">
                <p className="text-xs text-[var(--muted)]">
                  Link each machine product to a supplier receipt item, or leave Purchase item empty and click <b>Confirm</b> (or <b>Old stock</b>) for leftover previous-month stock not recorded in current receipts.
                </p>
                {canEdit && (
                  <div className="flex flex-wrap gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...mappings };
                        const learned: Array<{ catalogProductId: number; vendingAliases: string[] }> = [];
                        resolvedMaps.forEach((v, k) => {
                          if (v.status === 'Suggested' && v.target) {
                            next[k] = v.target;
                            if (v.catId) {
                              learned.push({ catalogProductId: v.catId, vendingAliases: [k] });
                            }
                          }
                        });
                        setMappings(next);
                        if (canManageProducts && learned.length > 0) {
                          void onLearnCatalogAliases?.(learned);
                        }
                      }}
                      className="px-3 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer"
                    >
                      Confirm all suggestions
                    </button>
                    <button
                      type="button"
                      onClick={handleAiMatch}
                      className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                    >
                      Ask AI to match the rest
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        const next = { ...mappings };
                        resolvedMaps.forEach((v, k) => {
                          if (v.status === 'Unmatched') next[k] = OLD_STOCK_MAPPING;
                        });
                        setMappings(next);
                      }}
                      className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                    >
                      Mark unmatched as old stock
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setMappings({});
                      }}
                      className="px-3 py-1.5 rounded-lg oh-btn-danger text-xs cursor-pointer"
                    >
                      Forget all matches
                    </button>
                  </div>
                )}
                {aiMsg && <p className="text-xs text-[var(--muted)]">{aiMsg}</p>}
                <datalist id="v-purchase-dl">
                  {purchaseNames.map((n) => (
                    <option key={n} value={n} />
                  ))}
                </datalist>
                <div className="max-h-80 overflow-auto border border-[var(--line)] rounded-lg">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="Name in machine" colKey="clean" sort={mapSort} onSort={(k, d) => setMapSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Units" colKey="units" sort={mapSort} onSort={(k, d) => setMapSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Purchase item" colKey="target" sort={mapSort} onSort={(k, d) => setMapSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Status" colKey="status" sort={mapSort} onSort={(k, d) => setMapSort((c) => toggleSortState(c, k, d))} />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedMachineProducts.map((mp) => {
                        const res = resolvedMaps.get(mp.clean)!;
                        const isRawConfirmed =
                          res.status !== 'Old stock' &&
                          res.catId == null &&
                          Boolean(mappings[mp.clean]?.trim());
                        const rawInputValue =
                          mappings[mp.clean] === OLD_STOCK_MAPPING || res.catId != null
                            ? ''
                            : mappings[mp.clean] ?? res.target;
                        return (
                          <tr key={mp.clean} className="border-b border-[var(--line)]">
                            <td className="py-1.5 px-3 font-medium">{mp.clean}</td>
                            <td className="py-1.5 px-3 text-right">{mp.units}</td>
                            <td className="py-1 px-2">
                              <div className="space-y-1 min-w-[260px]">
                                <div className="flex items-center gap-1.5">
                                  <div className="flex-1 min-w-0">
                                    <CatalogProductPicker
                                      products={products}
                                      selectedId={res.catId}
                                      queryHint={mp.clean}
                                      placeholder={
                                        res.status === 'Old stock'
                                          ? 'Old stock (not in catalog/receipt)'
                                          : isRawConfirmed
                                            ? `Receipt match: ${mappings[mp.clean]}`
                                            : 'Pick catalog product…'
                                      }
                                      compact
                                      disabled={!canEdit}
                                      onSelect={(p) => {
                                        if (!canEdit) return;
                                        const next = { ...mappings };
                                        if (p) {
                                          next[mp.clean] = `${CAT_MAP_PREFIX}${p.id}`;
                                          if (canManageProducts) {
                                            void onLearnCatalogAliases?.([
                                              { catalogProductId: p.id, vendingAliases: [mp.clean] },
                                            ]);
                                          }
                                        } else {
                                          delete next[mp.clean];
                                        }
                                        setMappings(next);
                                      }}
                                    />
                                  </div>
                                  {canEdit && res.status !== 'Old stock' && (
                                    <button
                                      type="button"
                                      title="Mark as previous-month / old stock (not in receipt)"
                                      onClick={() => {
                                        setMappings({
                                          ...mappings,
                                          [mp.clean]: OLD_STOCK_MAPPING,
                                        });
                                      }}
                                      className="px-2 py-1 rounded oh-btn-alt text-[11px] whitespace-nowrap cursor-pointer"
                                    >
                                      Old stock
                                    </button>
                                  )}
                                </div>
                                {res.catId == null && res.status !== 'Old stock' && (
                                  <input
                                    list="v-purchase-dl"
                                    readOnly={!canEdit}
                                    value={rawInputValue}
                                    placeholder="Or type/pick raw receipt item name…"
                                    onChange={(e) => {
                                      if (!canEdit) return;
                                      const next = {
                                        ...mappings,
                                        [mp.clean]: e.target.value,
                                      };
                                      setMappings(next);
                                    }}
                                    className="w-full px-2 py-1 rounded oh-field text-[11px] text-[var(--muted)]"
                                  />
                                )}
                              </div>
                            </td>
                            <td className="py-1.5 px-3">
                              <div className="flex items-center justify-between gap-2 whitespace-nowrap">
                                <span
                                  className={
                                    res.status === 'Confirmed'
                                      ? 'text-[var(--ok)] font-semibold'
                                      : res.status === 'Old stock'
                                        ? 'text-[var(--accent)] font-semibold'
                                        : res.status === 'Suggested'
                                          ? 'text-[var(--warn)] font-semibold'
                                          : 'text-[var(--muted)]'
                                  }
                                >
                                  {res.status}
                                </span>
                                {canEdit &&
                                  (res.status === 'Suggested' ||
                                    res.status === 'Unmatched') && (
                                    <button
                                      type="button"
                                      title={
                                        res.status === 'Suggested' && res.target
                                          ? `Confirm link to "${res.displayLabel || res.target}"`
                                          : 'Confirm as old stock (not in current receipts)'
                                      }
                                      onClick={() => {
                                        const nextVal =
                                          res.status === 'Suggested' && res.target
                                            ? res.target
                                            : OLD_STOCK_MAPPING;
                                        setMappings({
                                          ...mappings,
                                          [mp.clean]: nextVal,
                                        });
                                        if (
                                          canManageProducts &&
                                          res.status === 'Suggested' &&
                                          res.catId
                                        ) {
                                          void onLearnCatalogAliases?.([
                                            { catalogProductId: res.catId, vendingAliases: [mp.clean] },
                                          ]);
                                        }
                                      }}
                                      className="px-2 py-0.5 rounded oh-btn-primary text-[11px] font-medium cursor-pointer"
                                    >
                                      Confirm
                                    </button>
                                  )}
                              </div>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>

            {/* Sales Rows Verification & Amendment */}
            <details className="oh-panel rounded-xl px-4 py-3">
              <summary className="cursor-pointer text-sm font-semibold">
                Loaded sales rows — verify & amend ({filteredSaleEntries.length}
                {filteredSaleEntries.length !== scopedSales.length
                  ? ` of ${scopedSales.length}`
                  : ''}
                )
                <span className="font-normal text-xs text-[var(--muted)] ml-2">
                  Saved in cloud · amend product name, qty, price, sales, CSV cost ref or status
                </span>
              </summary>
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={salesSearch}
                    onChange={(e) => setSalesSearch(e.target.value)}
                    placeholder="Filter by product, machine, payment, status, date…"
                    className="flex-1 min-w-[210px] px-2.5 py-1.5 rounded-lg oh-field text-xs"
                  />
                  {canEdit && (
                    <button
                      type="button"
                      onClick={() => setEditingSalesRows((v) => !v)}
                      className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                        editingSalesRows ? 'oh-btn-primary' : 'oh-btn-alt'
                      }`}
                    >
                      {editingSalesRows ? 'Done editing' : 'Edit rows'}
                    </button>
                  )}
                  {canEdit && (
                    <button
                      type="button"
                      onClick={addSaleRow}
                      className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                    >
                      + Add sale row
                    </button>
                  )}
                  {filteredSaleEntries.length > 200 && (
                    <button
                      type="button"
                      onClick={() => setShowAllSalesRows((v) => !v)}
                      className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                    >
                      {showAllSalesRows
                        ? 'Show first 200'
                        : `Show all ${filteredSaleEntries.length}`}
                    </button>
                  )}
                </div>

                <div className="max-h-[420px] overflow-auto border border-[var(--line)] rounded-lg">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 z-10 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="Date" colKey="date" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} className="py-2 px-2.5" />
                        <SortTh label="Machine" colKey="machine" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} className="py-2 px-2.5" />
                        <SortTh label="Product" colKey="product" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} className="py-2 px-2.5" />
                        <SortTh label="Qty" colKey="qty" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" className="py-2 px-2.5" />
                        <SortTh label="Price" colKey="price" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" className="py-2 px-2.5" />
                        <SortTh label={`Sales (${currency})`} colKey="sales" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" className="py-2 px-2.5" />
                        <SortTh label="CSV Cost (Ref)" colKey="cost" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" className="py-2 px-2.5" />
                        <SortTh label="Payment" colKey="payment" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} className="py-2 px-2.5" />
                        <SortTh label="Status" colKey="status" sort={saleRowSort} onSort={(k, d) => setSaleRowSort((c) => toggleSortState(c, k, d))} className="py-2 px-2.5" />
                        {editingSalesRows && canEdit && <th className="py-2 px-2" />}
                      </tr>
                    </thead>
                    <tbody>
                      {(showAllSalesRows
                        ? sortedSaleEntries
                        : sortedSaleEntries.slice(0, 200)
                      ).map(({ row, idx }) => (
                        <tr
                          key={idx}
                          className={`border-b border-[var(--line)] ${
                            isFailedSale(row) && !row.refunded ? 'bg-[var(--badbg)]' : ''
                          }`}
                        >
                          <td className="py-1.5 px-2.5 font-mono-num whitespace-nowrap">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="date"
                                value={row.dateIso}
                                onChange={(e) =>
                                  updateSaleRow(idx, { dateIso: e.target.value })
                                }
                                className="px-1.5 py-0.5 rounded oh-field text-xs"
                              />
                            ) : (
                              row.dateIso
                            )}
                          </td>
                          <td className="py-1.5 px-2.5">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="text"
                                value={row.machine}
                                onChange={(e) =>
                                  updateSaleRow(idx, { machine: e.target.value })
                                }
                                className="w-28 px-1.5 py-0.5 rounded oh-field text-xs"
                              />
                            ) : (
                              row.machine
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 font-medium">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="text"
                                value={row.productClean}
                                onChange={(e) =>
                                  updateSaleRow(idx, {
                                    productClean: e.target.value,
                                    productRaw: e.target.value,
                                  })
                                }
                                className="w-44 px-1.5 py-0.5 rounded oh-field text-xs"
                              />
                            ) : (
                              row.productClean
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="number"
                                step="1"
                                value={row.qty}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  updateSaleRow(idx, {
                                    qty: Number.isFinite(v) ? v : 0,
                                  });
                                }}
                                className="w-16 px-1.5 py-0.5 rounded oh-field text-xs text-right"
                              />
                            ) : (
                              row.qty
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="number"
                                step="0.01"
                                value={row.price}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  updateSaleRow(idx, {
                                    price: Number.isFinite(v) ? round2(v) : 0,
                                  });
                                }}
                                className="w-20 px-1.5 py-0.5 rounded oh-field text-xs text-right"
                              />
                            ) : (
                              fmtMoney(row.price)
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right font-semibold">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="number"
                                step="0.01"
                                value={row.sales}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  updateSaleRow(idx, {
                                    sales: Number.isFinite(v) ? round2(v) : 0,
                                  });
                                }}
                                className="w-20 px-1.5 py-0.5 rounded oh-field text-xs text-right font-semibold"
                              />
                            ) : (
                              fmtMoney(row.sales)
                            )}
                          </td>
                          <td className="py-1.5 px-2.5 text-right">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="number"
                                step="0.01"
                                value={row.machineCost}
                                onChange={(e) => {
                                  const v = parseFloat(e.target.value);
                                  updateSaleRow(idx, {
                                    machineCost: Number.isFinite(v) ? round2(v) : 0,
                                  });
                                }}
                                className="w-20 px-1.5 py-0.5 rounded oh-field text-xs text-right"
                              />
                            ) : (
                              fmtMoney(row.machineCost)
                            )}
                          </td>
                          <td className="py-1.5 px-2.5">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="text"
                                value={row.payment}
                                onChange={(e) =>
                                  updateSaleRow(idx, { payment: e.target.value })
                                }
                                className="w-24 px-1.5 py-0.5 rounded oh-field text-xs"
                              />
                            ) : (
                              row.payment
                            )}
                          </td>
                          <td className="py-1.5 px-2.5">
                            {editingSalesRows && canEdit ? (
                              <input
                                type="text"
                                value={row.status}
                                onChange={(e) =>
                                  updateSaleRow(idx, { status: e.target.value })
                                }
                                className="w-24 px-1.5 py-0.5 rounded oh-field text-xs"
                              />
                            ) : (
                              row.status
                            )}
                          </td>
                          {editingSalesRows && canEdit && (
                            <td className="py-1.5 px-2 text-right">
                              <button
                                type="button"
                                disabled={!canDelete}
                                onClick={() => deleteSaleRow(idx)}
                                className="px-1.5 py-0.5 rounded oh-btn-danger text-[11px] cursor-pointer"
                                title="Delete sale row"
                              >
                                ×
                              </button>
                            </td>
                          )}
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </details>

            {/* Payments & Failed */}
            <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
              <div>
                <h2 className="font-display text-base font-semibold mb-2">
                  Payments
                </h2>
                <div className="oh-panel rounded-xl overflow-hidden">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="Method" colKey="method" sort={paySort} onSort={(k, d) => setPaySort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Transactions" colKey="count" sort={paySort} onSort={(k, d) => setPaySort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label={`Total (${currency})`} colKey="total" sort={paySort} onSort={(k, d) => setPaySort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedPayments.map((p) => (
                        <tr key={p.method} className="border-b border-[var(--line)]">
                          <td className="py-1.5 px-3 font-medium">{p.method}</td>
                          <td className="py-1.5 px-3 text-right">{p.count}</td>
                          <td className="py-1.5 px-3 text-right font-semibold">
                            {fmtMoney(p.total)}
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h2 className="font-display text-base font-semibold mb-2">
                  Failed sales ({failedSales.length})
                </h2>
                <div className="oh-panel rounded-xl overflow-hidden">
                  <div className="overflow-auto max-h-[280px]">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                        <tr>
                          <SortTh label="Date" colKey="date" sort={failSort} onSort={(k, d) => setFailSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Machine" colKey="machine" sort={failSort} onSort={(k, d) => setFailSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Product" colKey="product" sort={failSort} onSort={(k, d) => setFailSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Amount" colKey="sales" sort={failSort} onSort={(k, d) => setFailSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                          <SortTh label="Status" colKey="status" sort={failSort} onSort={(k, d) => setFailSort((c) => toggleSortState(c, k, d))} />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedFailedSales.length === 0 ? (
                          <tr>
                            <td colSpan={5} className="py-5 text-center text-[var(--muted)]">
                              No failed sales.
                            </td>
                          </tr>
                        ) : (
                          sortedFailedSales.map((f, i) => (
                            <tr
                              key={i}
                              className={`border-b border-[var(--line)] ${
                                !f.refunded ? 'bg-[var(--badbg)]' : ''
                              }`}
                            >
                              <td className="py-1.5 px-3 font-mono-num">{f.dateIso}</td>
                              <td className="py-1.5 px-3 whitespace-nowrap">{f.machine}</td>
                              <td className="py-1.5 px-3">{f.productRaw}</td>
                              <td className="py-1.5 px-3 text-right">
                                {fmtMoney(f.sales)}
                              </td>
                              <td className="py-1.5 px-3">{f.status}</td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>
            </div>
          </div>
        )}
      </div>

      {renameMachine && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="Rename or merge vending machine label"
          onClick={() => setRenameMachine(null)}
        >
          <div
            className="oh-panel rounded-2xl w-full max-w-sm p-5 space-y-4 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <h3 className="font-display text-base font-semibold">
                  Rename / Merge Machine
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Update the label for all sales currently under &ldquo;{renameMachine.from}&rdquo; (for example, rename &ldquo;Main machine&rdquo; to &ldquo;VM 1&rdquo;).
                </p>
              </div>
              <button
                type="button"
                onClick={() => setRenameMachine(null)}
                aria-label="Close rename modal"
                className="p-1 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div>
              <label className="block text-xs font-semibold text-[var(--muted)] mb-1">
                New machine label
              </label>
              <input
                type="text"
                list="vm-machine-suggestions"
                value={renameMachine.to}
                onChange={(e) =>
                  setRenameMachine((cur) => (cur ? { ...cur, to: e.target.value } : null))
                }
                placeholder="e.g. VM 1"
                className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === 'Enter') handleRenameMachineSave();
                }}
              />
            </div>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setRenameMachine(null)}
                className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!renameMachine.to.trim() || renameMachine.to.trim() === renameMachine.from}
                onClick={handleRenameMachineSave}
                className="px-3.5 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer disabled:opacity-50"
              >
                Save label
              </button>
            </div>
          </div>
        </div>
      )}

      {clearSalesModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-sales-modal-title"
          onClick={() => setClearSalesModalOpen(false)}
        >
          <div
            className="oh-panel rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl border border-[var(--bad)]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[var(--bad)]">
                <div className="w-9 h-9 rounded-xl bg-[var(--bad)]/12 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="clear-sales-modal-title" className="font-display text-base font-semibold text-[var(--ink)]">
                    Clear saved vending sales?
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    This removes active sales from cloud storage too.
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setClearSalesModalOpen(false)}
                aria-label="Close dialog"
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--field)] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--field)] p-3.5 text-xs space-y-1.5 text-[var(--muted)]">
              <p className="text-[var(--ink)] font-medium">
                To add next month&apos;s sales without losing previous months:
              </p>
              <ul className="list-disc pl-4 space-y-1">
                <li>
                  Upload new CSV files directly and use the <strong>Month</strong> filter — no need to clear old months.
                </li>
                <li>
                  Or go to <strong>Reports → Monthly Archive</strong> to snapshot this month into history and reset the active workspace safely.
                </li>
              </ul>
            </div>

            <div className="flex flex-col gap-2 pt-1">
              {activeMonthFilter !== '__ALL__' && scopedSales.length < sales.length && (
                <button
                  type="button"
                  onClick={() => {
                    const removed = sales.filter((r) => r.dateIso.startsWith(activeMonthFilter)).length;
                    setSales((prev) => prev.filter((r) => !r.dateIso.startsWith(activeMonthFilter)));
                    setSalesMonthFilter('__ALL__');
                    setClearSalesModalOpen(false);
                    setStatus({
                      text: `Cleared ${removed} sale row(s) from ${activeMonthFilter}.`,
                      tone: 'info',
                    });
                    onLogData('Cleared vending sales month', `${removed} rows cleared (${activeMonthFilter})`, 'WARNING');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg oh-btn-danger text-sm cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>
                    Clear only {activeMonthFilter} ({sales.filter((r) => r.dateIso.startsWith(activeMonthFilter)).length} rows)
                  </span>
                </button>
              )}
              {activeMachineFilter !== '__ALL__' && (
                <button
                  type="button"
                  onClick={() => {
                    const mTarget = activeMachineFilter;
                    const removed = sales.filter(
                      (r) => ((r.machine || 'VM 1').trim() || 'VM 1') === mTarget,
                    ).length;
                    setSales((prev) =>
                      prev.filter((r) => ((r.machine || 'VM 1').trim() || 'VM 1') !== mTarget),
                    );
                    setMachineFilter('__ALL__');
                    setClearSalesModalOpen(false);
                    setStatus({
                      text: `Cleared ${removed} sale row(s) from ${mTarget}.`,
                      tone: 'info',
                    });
                    onLogData('Cleared vending machine sales', `${removed} rows cleared (${mTarget})`, 'WARNING');
                  }}
                  className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg oh-btn-danger text-sm cursor-pointer"
                >
                  <Trash2 className="w-4 h-4" />
                  <span>
                    Clear only {activeMachineFilter} (
                    {sales.filter((r) => ((r.machine || 'VM 1').trim() || 'VM 1') === activeMachineFilter).length}{' '}
                    rows)
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  const n = sales.length;
                  setSales([]);
                  setSalesMonthFilter('__ALL__');
                  setMachineFilter('__ALL__');
                  setClearSalesModalOpen(false);
                  setStatus({ text: `Cleared all ${n} loaded sale row(s) from workspace & cloud storage.`, tone: 'info' });
                  onLogData('Cleared vending sales', `${n} sale rows cleared`, 'WARNING');
                }}
                className="w-full inline-flex items-center justify-center gap-2 px-4 py-2 rounded-lg bg-[var(--bad)] text-white text-sm font-medium hover:opacity-90 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
                <span>Clear all loaded sales ({sales.length} rows)</span>
              </button>
              <button
                type="button"
                onClick={() => setClearSalesModalOpen(false)}
                className="w-full px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer"
              >
                Cancel
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
};

