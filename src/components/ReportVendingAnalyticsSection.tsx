import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Clock,
  Cpu,
  Layers,
  Package,
  Search,
  Tags,
  TrendingUp,
  Wallet,
} from 'lucide-react';
import type {
  ProductCategoryGroup,
  ProductSubCategory,
  ReportVendingPrefs,
} from '../types/app';
import type {
  ReportVendingAnalytics,
  StockRiskLevel,
} from '../services/reportKpiLogic';
import { fmtMoney } from '../services/storage';
import {
  SortTh,
  cmpNum,
  cmpText,
  sortByState,
  toggleSortState,
  type SortState,
} from './TableSort';

export type DrillView = 'products' | 'stock_risk' | 'slow_movers';
export type TimeChartMode = 'hour' | 'dow';

interface ReportVendingAnalyticsSectionProps {
  analytics: ReportVendingAnalytics;
  machineList: string[];
  machineFilter: string;
  onChangeMachineFilter: (machine: string) => void;
  periodLabel: string;
  currency: string;
  reportPrefs: ReportVendingPrefs;
  onOpenCategoryModal: () => void;
  onOpenExpenseModal: (initialTab?: 'opex' | 'capex') => void;
  groupFilter?: 'all' | ProductCategoryGroup;
  onChangeGroupFilter?: (grp: 'all' | ProductCategoryGroup) => void;
  subCategoryFilter?: ProductSubCategory | 'all';
  onChangeSubCategoryFilter?: (sub: ProductSubCategory | 'all') => void;
  productSearch?: string;
  onChangeProductSearch?: (q: string) => void;
  drillView?: DrillView;
  onChangeDrillView?: (view: DrillView) => void;
  timeChartMode?: TimeChartMode;
  onChangeTimeChartMode?: (mode: TimeChartMode) => void;
}

function riskLabel(risk: StockRiskLevel): { text: string; cls: string } {
  switch (risk) {
    case 'out':
      return { text: 'Out of stock', cls: 'text-[var(--bad)] font-semibold' };
    case 'critical':
      return { text: 'Critical (<3d)', cls: 'text-[var(--bad)] font-semibold' };
    case 'low':
      return { text: 'Low (<7d)', cls: 'text-[var(--warn)] font-semibold' };
    case 'healthy':
      return { text: 'Healthy', cls: 'text-[var(--ok)]' };
    default:
      return { text: 'Not tracked', cls: 'text-[var(--muted)]' };
  }
}

export const ReportVendingAnalyticsSection: React.FC<ReportVendingAnalyticsSectionProps> = ({
  analytics,
  machineList,
  machineFilter,
  onChangeMachineFilter,
  periodLabel,
  currency,
  onOpenCategoryModal,
  onOpenExpenseModal,
  groupFilter: controlledGroupFilter,
  onChangeGroupFilter,
  subCategoryFilter: controlledSubFilter,
  onChangeSubCategoryFilter,
  productSearch: controlledSearch,
  onChangeProductSearch,
  drillView: controlledDrillView,
  onChangeDrillView,
  timeChartMode: controlledTimeChartMode,
  onChangeTimeChartMode,
}) => {
  const [internalGroupFilter, setInternalGroupFilter] = useState<'all' | ProductCategoryGroup>('all');
  const [internalSubFilter, setInternalSubFilter] = useState<ProductSubCategory | 'all'>('all');
  const [internalSearch, setInternalSearch] = useState('');
  const [internalDrillView, setInternalDrillView] = useState<DrillView>('products');
  const [internalTimeMode, setInternalTimeMode] = useState<TimeChartMode>('hour');

  const groupFilter = controlledGroupFilter ?? internalGroupFilter;
  const setGroupFilter = (val: 'all' | ProductCategoryGroup) => {
    if (onChangeGroupFilter) onChangeGroupFilter(val);
    else setInternalGroupFilter(val);
  };

  const subCategoryFilter = controlledSubFilter ?? internalSubFilter;
  const setSubCategoryFilter = (
    val: ProductSubCategory | 'all' | ((cur: ProductSubCategory | 'all') => ProductSubCategory | 'all'),
  ) => {
    const resolved = typeof val === 'function' ? val(subCategoryFilter) : val;
    if (onChangeSubCategoryFilter) onChangeSubCategoryFilter(resolved);
    else setInternalSubFilter(resolved);
  };

  const productSearch = controlledSearch ?? internalSearch;
  const setProductSearch = (val: string) => {
    if (onChangeProductSearch) onChangeProductSearch(val);
    else setInternalSearch(val);
  };

  const drillView = controlledDrillView ?? internalDrillView;
  const setDrillView = (val: DrillView) => {
    if (onChangeDrillView) onChangeDrillView(val);
    else setInternalDrillView(val);
  };

  const timeChartMode = controlledTimeChartMode ?? internalTimeMode;
  const setTimeChartMode = (val: TimeChartMode) => {
    if (onChangeTimeChartMode) onChangeTimeChartMode(val);
    else setInternalTimeMode(val);
  };

  const [subSort, setSubSort] = useState<
    SortState<'group' | 'sub' | 'skus' | 'units' | 'avgPrice' | 'rev' | 'share' | 'cogs' | 'gp' | 'gm'> | null
  >(null);
  const [prodSort, setProdSort] = useState<
    SortState<'product' | 'group' | 'sub' | 'units' | 'avgPrice' | 'rev' | 'unitCost' | 'gp' | 'gm' | 'stock' | 'days'> | null
  >(null);
  const [machineSort, setMachineSort] = useState<
    SortState<'machine' | 'orders' | 'success' | 'units' | 'rev' | 'daily' | 'cashless' | 'gp' | 'gm'> | null
  >(null);

  const { kpis, categoryGroups, subCategories, products, stockAlerts, slowMovers, machines, hourly, weekday } =
    analytics;

  const filteredSubCategories = useMemo(() => {
    const list =
      groupFilter === 'all'
        ? subCategories
        : subCategories.filter((s) => s.group === groupFilter);
    return sortByState(list, subSort, {
      group: (a, b) => cmpText(a.group, b.group),
      sub: (a, b) => cmpText(a.subCategory, b.subCategory),
      skus: (a, b) => cmpNum(a.skuCount, b.skuCount),
      units: (a, b) => cmpNum(a.unitsSold, b.unitsSold),
      avgPrice: (a, b) => cmpNum(a.avgPrice, b.avgPrice),
      rev: (a, b) => cmpNum(a.revenue, b.revenue),
      share: (a, b) => cmpNum(a.revenueSharePct, b.revenueSharePct),
      cogs: (a, b) => cmpNum(a.cogs, b.cogs),
      gp: (a, b) => cmpNum(a.grossProfit, b.grossProfit),
      gm: (a, b) => cmpNum(a.grossMarginPct, b.grossMarginPct),
    });
  }, [subCategories, groupFilter, subSort]);

  const filteredProducts = useMemo(() => {
    const q = productSearch.trim().toLowerCase();
    const list = products.filter((p) => {
      if (groupFilter !== 'all' && p.group !== groupFilter) return false;
      if (subCategoryFilter !== 'all' && p.subCategory !== subCategoryFilter) return false;
      if (
        q &&
        !p.product.toLowerCase().includes(q) &&
        !p.subCategory.toLowerCase().includes(q) &&
        !p.group.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return sortByState(list, prodSort, {
      product: (a, b) => cmpText(a.product, b.product),
      group: (a, b) => cmpText(a.group, b.group),
      sub: (a, b) => cmpText(a.subCategory, b.subCategory),
      units: (a, b) => cmpNum(a.unitsSold, b.unitsSold),
      avgPrice: (a, b) => cmpNum(a.avgPrice, b.avgPrice),
      rev: (a, b) => cmpNum(a.revenue, b.revenue),
      unitCost: (a, b) => cmpNum(a.unitCost ?? -1, b.unitCost ?? -1),
      gp: (a, b) => cmpNum(a.grossProfit, b.grossProfit),
      gm: (a, b) => cmpNum(a.grossMarginPct ?? -999, b.grossMarginPct ?? -999),
      stock: (a, b) => cmpNum(a.inStock ?? -999, b.inStock ?? -999),
      days: (a, b) => cmpNum(a.daysRemaining ?? 9999, b.daysRemaining ?? 9999),
    });
  }, [products, groupFilter, subCategoryFilter, productSearch, prodSort]);

  const sortedMachines = useMemo(
    () =>
      sortByState(machines, machineSort, {
        machine: (a, b) => cmpText(a.machine, b.machine),
        orders: (a, b) => cmpNum(a.validOrders, b.validOrders),
        success: (a, b) => cmpNum(a.successRatePct, b.successRatePct),
        units: (a, b) => cmpNum(a.unitsSold, b.unitsSold),
        rev: (a, b) => cmpNum(a.revenue, b.revenue),
        daily: (a, b) => cmpNum(a.dailyAvgRevenue, b.dailyAvgRevenue),
        cashless: (a, b) => cmpNum(a.cashlessPct, b.cashlessPct),
        gp: (a, b) => cmpNum(a.grossProfit, b.grossProfit),
        gm: (a, b) => cmpNum(a.grossMarginPct, b.grossMarginPct),
      }),
    [machines, machineSort],
  );

  const drinkRow = categoryGroups.find((g) => g.group === 'Drink');
  const foodRow = categoryGroups.find((g) => g.group === 'Food & Snacks');
  const otherRow = categoryGroups.find((g) => g.group === 'Other');

  const timeSeries = timeChartMode === 'hour' ? hourly : weekday;
  const maxTimeRev = Math.max(1, ...timeSeries.map((t) => t.revenue));

  return (
    <div className="space-y-5">
      {/* Section Header & Report-Only Controls */}
      <div className="oh-panel rounded-xl p-4 flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="font-display text-sm font-bold flex items-center gap-2">
            <TrendingUp className="w-4 h-4 text-[var(--accent)]" />
            <span>Vending Machine KPIs &amp; Product Category Analytics</span>
          </h2>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Report-only metrics for <span className="font-medium text-[var(--ink)]">{periodLabel}</span> · Reconciles unit COGS, vend health, cashless payout match, and Drink / Food &amp; Snacks margins.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {machineList.length > 1 && (
            <select
              value={machineFilter}
              onChange={(e) => onChangeMachineFilter(e.target.value)}
              aria-label="Filter vending KPIs by machine"
              className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
            >
              <option value="all">All Machines ({machineList.length})</option>
              {machineList.map((m) => (
                <option key={m} value={m}>
                  {m}
                </option>
              ))}
            </select>
          )}

          <button
            type="button"
            onClick={onOpenCategoryModal}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
          >
            <Tags className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>
              Manage Categories
              {kpis.uncategorizedProductCount > 0
                ? ` (${kpis.uncategorizedProductCount} unassigned)`
                : ''}
            </span>
          </button>

          <button
            type="button"
            onClick={() => onOpenExpenseModal('opex')}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
          >
            <Wallet className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>
              OPEX &amp; CAPEX
              {kpis.operatingExpensesTotal > 0 || kpis.totalCapexInvested > 0
                ? ` (${currency} ${fmtMoney(kpis.operatingExpensesTotal)} / ${fmtMoney(kpis.totalCapexInvested)})`
                : ''}
            </span>
          </button>
        </div>
      </div>

      {!kpis.hasSales ? (
        <div className="oh-panel rounded-xl p-6 text-center space-y-2">
          <div className="text-sm font-semibold">No Vending Sales Found in {periodLabel}</div>
          <p className="text-xs text-[var(--muted)] max-w-xl mx-auto">
            Switch the period filter above or load vending machine CSV sales to view daily averages, Drink vs. Food &amp; Snacks category performance, unit gross margins, and machine rankings. You can still record upfront CAPEX or monthly OPEX using the OPEX &amp; CAPEX button above.
          </p>
        </div>
      ) : (
        <>
          {/* 4-Pillar Vending KPI Grid */}
          <div data-pdf-block="vending-kpis" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
            {/* Pillar 1: Sales & Productivity */}
            <div className="oh-panel rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="font-semibold uppercase tracking-wide text-[11px]">
                  Sales &amp; Velocity
                </span>
                <span className="font-mono-num">{kpis.activeDays} active day(s)</span>
              </div>
              <div>
                <div className="text-xl font-bold font-mono-num">
                  {currency} {fmtMoney(kpis.dailyAvgRevenue)}
                  <span className="text-xs font-normal text-[var(--muted)]"> / day</span>
                </div>
                <div className="text-xs text-[var(--muted)] font-mono-num mt-0.5">
                  {kpis.dailyAvgUnits} units/day · ATV {currency} {fmtMoney(kpis.avgTransactionValue)}
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs">
                <span className="text-[var(--muted)]">Cashless vs Cash</span>
                <span className="font-mono-num font-medium">
                  {kpis.cashlessMixPct.toFixed(1)}% QR/Card ·{' '}
                  {(100 - kpis.cashlessMixPct).toFixed(1)}% Cash
                </span>
              </div>
            </div>

            {/* Pillar 2: True Product Profitability */}
            <div className="oh-panel rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="font-semibold uppercase tracking-wide text-[11px]">
                  True Gross &amp; Net Profit
                </span>
                <span className="font-mono-num">
                  Margin {kpis.grossMarginPct.toFixed(1)}%
                </span>
              </div>
              <div>
                <div
                  className={`text-xl font-bold font-mono-num ${
                    kpis.grossProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                  }`}
                >
                  {currency} {fmtMoney(kpis.grossProfit)}
                  <span className="text-xs font-normal text-[var(--muted)]"> gross</span>
                </div>
                <div className="text-xs text-[var(--muted)] font-mono-num mt-0.5">
                  COGS {currency} {fmtMoney(kpis.reconciledCogs)} ({kpis.cogsReceiptMatchedPct.toFixed(0)}% purchase cost)
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs">
                <span className="text-[var(--muted)]">
                  Net Profit ({kpis.operatingExpensesTotal > 0 ? 'after opex' : 'opex 0'})
                </span>
                <span
                  className={`font-mono-num font-semibold ${
                    kpis.netProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                  }`}
                >
                  {currency} {fmtMoney(kpis.netProfit)} ({kpis.netMarginPct.toFixed(1)}%)
                </span>
              </div>
            </div>

            {/* Pillar 3: Machine Health & Leakage */}
            <div className="oh-panel rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="font-semibold uppercase tracking-wide text-[11px]">
                  Machine Health &amp; Leakage
                </span>
                <span className="font-mono-num">
                  {kpis.validOrderCount}/{kpis.totalAttemptedOrders} orders
                </span>
              </div>
              <div>
                <div
                  className={`text-xl font-bold font-mono-num ${
                    kpis.vendSuccessRatePct >= 97
                      ? 'text-[var(--ok)]'
                      : kpis.vendSuccessRatePct >= 92
                        ? 'text-[var(--warn)]'
                        : 'text-[var(--bad)]'
                  }`}
                >
                  {kpis.vendSuccessRatePct.toFixed(1)}%
                  <span className="text-xs font-normal text-[var(--muted)]"> vend success</span>
                </div>
                <div className="text-xs text-[var(--muted)] font-mono-num mt-0.5">
                  {kpis.failedOrderCount} failed ({currency} {fmtMoney(kpis.failedAmount)})
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs">
                <span className="text-[var(--muted)]">Unrefunded / Refunded</span>
                <span className="font-mono-num">
                  <span className={kpis.unrefundedCount > 0 ? 'text-[var(--bad)] font-semibold' : ''}>
                    {kpis.unrefundedCount} ({fmtMoney(kpis.unrefundedAmount)})
                  </span>
                  {' · '}
                  {kpis.refundedCount} ref.
                </span>
              </div>
            </div>

            {/* Pillar 4: Bank Cashless Match & Inventory Health */}
            <div className="oh-panel rounded-xl p-4 space-y-2.5">
              <div className="flex items-center justify-between text-xs text-[var(--muted)]">
                <span className="font-semibold uppercase tracking-wide text-[11px]">
                  Cashless &amp; Stock Risk
                </span>
                <span className="font-mono-num">{kpis.totalTrackedSkus} tracked SKUs</span>
              </div>
              <div>
                <div className="text-xl font-bold font-mono-num">
                  {currency} {fmtMoney(kpis.cashlessBankVariance)}
                  <span className="text-xs font-normal text-[var(--muted)]"> payout diff</span>
                </div>
                <div className="text-xs text-[var(--muted)] font-mono-num mt-0.5">
                  Bank QR {fmtMoney(kpis.bankCashlessCredits)} vs Vend {fmtMoney(kpis.cashlessRevenue)}
                </div>
              </div>
              <div className="pt-2 border-t border-[var(--line)] flex items-center justify-between text-xs">
                <span className="text-[var(--muted)]">Stockout &amp; Count Var.</span>
                <span className="font-mono-num">
                  <span
                    className={
                      kpis.outOfStockCount + kpis.criticalStockCount > 0
                        ? 'text-[var(--bad)] font-semibold'
                        : kpis.lowStockCount > 0
                          ? 'text-[var(--warn)] font-semibold'
                          : 'text-[var(--ok)]'
                    }
                  >
                    {kpis.outOfStockCount} out / {kpis.criticalStockCount + kpis.lowStockCount} low
                  </span>
                  {kpis.countedSkusCount > 0 && (
                    <span className="text-[var(--muted)]">
                      {' '}· {kpis.totalVarianceUnits >= 0 ? '+' : ''}
                      {kpis.totalVarianceUnits}u
                    </span>
                  )}
                </span>
              </div>
            </div>
          </div>

          {/* OPEX Breakdown & CAPEX / ROI Payback Progress */}
          <div data-pdf-block="opex-capex-roi" className="oh-panel rounded-xl p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-[var(--line)]">
              <div>
                <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                  <Wallet className="w-4 h-4 text-[var(--accent)]" />
                  <span>Operating Costs (OPEX) &amp; Machine ROI Payback (CAPEX)</span>
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5 tabular-nums">
                  Period OPEX: <strong className="text-[var(--ink)]">{currency} {fmtMoney(kpis.operatingExpensesTotal)}</strong>
                  {' · '}Rent {fmtMoney(kpis.operatingExpensesBreakdown.rent)}
                  {' · '}Electric {fmtMoney(kpis.operatingExpensesBreakdown.electricity)}
                  {' · '}SIM/Tech {fmtMoney(kpis.operatingExpensesBreakdown.telemetry)}
                  {' · '}Transport {fmtMoney(kpis.operatingExpensesBreakdown.restockTransport)}
                  {' · '}Other {fmtMoney(kpis.operatingExpensesBreakdown.other)}
                  {' · '}Staff hours: {currency} 0.00 (absorbed)
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => onOpenExpenseModal('opex')}
                  className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  Edit OPEX
                </button>
                <button
                  type="button"
                  onClick={() => onOpenExpenseModal('capex')}
                  className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                >
                  {kpis.totalCapexInvested > 0 ? 'Manage CAPEX' : 'Add Machine CAPEX'}
                </button>
              </div>
            </div>

            {kpis.totalCapexInvested > 0 ? (
              <div className="space-y-3">
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 text-xs tabular-nums">
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Total CAPEX Invested ({kpis.capexItemCount})
                    </div>
                    <div className="text-base font-bold font-mono-num mt-0.5">
                      {currency} {fmtMoney(kpis.totalCapexInvested)}
                    </div>
                    {kpis.periodCapexTotal > 0 && (
                      <div className="text-[11px] text-[var(--muted)] font-mono-num">
                        In period: {currency} {fmtMoney(kpis.periodCapexTotal)}
                      </div>
                    )}
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">
                      Cumulative Net Profit ({kpis.cumulativeActiveMonths} mo)
                    </div>
                    <div
                      className={`text-base font-bold font-mono-num mt-0.5 ${
                        kpis.cumulativeNetOpProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                      }`}
                    >
                      {currency} {fmtMoney(kpis.cumulativeNetOpProfit)}
                    </div>
                    <div className="text-[11px] text-[var(--muted)] font-mono-num">
                      Avg {currency} {fmtMoney(kpis.avgMonthlyNetOpProfit)}/mo
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">Remaining to Break-Even</div>
                    <div
                      className={`text-base font-bold font-mono-num mt-0.5 ${
                        kpis.roiBreakEvenReached ? 'text-[var(--ok)]' : ''
                      }`}
                    >
                      {kpis.roiBreakEvenReached
                        ? `${currency} 0.00 (ROI Reached)`
                        : `${currency} ${fmtMoney(kpis.roiRemainingAmount)}`}
                    </div>
                    <div className="text-[11px] text-[var(--muted)] font-mono-num">
                      {kpis.roiRecoveredPct.toFixed(1)}% capital recovered
                    </div>
                  </div>
                  <div>
                    <div className="text-[11px] text-[var(--muted)]">Projected ROI Payback</div>
                    <div className="text-base font-bold font-mono-num mt-0.5">
                      {kpis.roiBreakEvenReached
                        ? 'Paid Back'
                        : kpis.estimatedMonthsToRoi != null
                          ? `~${kpis.estimatedMonthsToRoi.toFixed(1)} mo left`
                          : 'Needs positive net/mo'}
                    </div>
                    <div className="text-[11px] text-[var(--muted)] font-mono-num">
                      {kpis.roiBreakEvenReached
                        ? 'Cumulative profit covers CAPEX'
                        : kpis.estimatedRoiMonth
                          ? `Est. target: ${kpis.estimatedRoiMonth}`
                          : 'Add monthly sales & OPEX'}
                    </div>
                  </div>
                </div>

                <div className="space-y-1">
                  <div className="h-2.5 rounded-full bg-[var(--line)] overflow-hidden">
                    <div
                      style={{ width: `${Math.min(100, Math.max(0, kpis.roiRecoveredPct))}%` }}
                      className={`h-full transition-all ${
                        kpis.roiBreakEvenReached ? 'bg-[var(--ok)]' : 'bg-[var(--accent)]'
                      }`}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[var(--muted)]">
                <span>
                  No machine purchase CAPEX recorded yet. Add your machine cost, installation, or deposit to track monthly ROI break-even.
                </span>
              </div>
            )}
          </div>

          {/* Drink vs Food & Snacks Category Breakdown */}
          <div data-pdf-block="category-breakdown" className="oh-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                  <Layers className="w-4 h-4 text-[var(--accent)]" />
                  <span>Drink vs. Food &amp; Snacks Category Performance</span>
                </h3>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Revenue share, units sold, and gross margin by product category. Click any sub-category row to filter the SKU table below.
                </p>
              </div>

              <div className="inline-flex rounded-lg border border-[var(--line)] overflow-hidden text-xs">
                {(['all', 'Drink', 'Food & Snacks', 'Other'] as const).map((grp) => (
                  <button
                    key={grp}
                    type="button"
                    onClick={() => {
                      setGroupFilter(grp);
                      setSubCategoryFilter('all');
                    }}
                    className={`px-3 py-1.5 cursor-pointer ${
                      groupFilter === grp
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                        : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {grp === 'all' ? 'All Groups' : grp}
                  </button>
                ))}
              </div>
            </div>

            {/* Horizontal Group Split Bar + Top Group Summary */}
            <div className="p-4 border-b border-[var(--line)] bg-[var(--field)]/30 space-y-3">
              <div className="h-3 rounded-full overflow-hidden flex bg-[var(--line)]">
                {(drinkRow?.revenueSharePct || 0) > 0 && (
                  <div
                    style={{ width: `${drinkRow!.revenueSharePct}%` }}
                    className="bg-[var(--accent)] transition-all"
                    title={`Drink: ${drinkRow!.revenueSharePct.toFixed(1)}%`}
                  />
                )}
                {(foodRow?.revenueSharePct || 0) > 0 && (
                  <div
                    style={{ width: `${foodRow!.revenueSharePct}%` }}
                    className="bg-[var(--ok)] transition-all"
                    title={`Food & Snacks: ${foodRow!.revenueSharePct.toFixed(1)}%`}
                  />
                )}
                {(otherRow?.revenueSharePct || 0) > 0 && (
                  <div
                    style={{ width: `${otherRow!.revenueSharePct}%` }}
                    className="bg-[var(--warn)] transition-all"
                    title={`Other: ${otherRow!.revenueSharePct.toFixed(1)}%`}
                  />
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                {[
                  { row: drinkRow, dotCls: 'bg-[var(--accent)]', label: 'Drink' },
                  { row: foodRow, dotCls: 'bg-[var(--ok)]', label: 'Food & Snacks' },
                  { row: otherRow, dotCls: 'bg-[var(--warn)]', label: 'Other / Uncategorized' },
                ].map(({ row, dotCls, label }) => {
                  const rev = row?.revenue || 0;
                  const share = row?.revenueSharePct || 0;
                  const units = row?.unitsSold || 0;
                  const gp = row?.grossProfit || 0;
                  const gm = row?.grossMarginPct || 0;
                  const skus = row?.skuCount || 0;
                  return (
                    <div
                      key={label}
                      className="rounded-lg border border-[var(--line)] bg-[var(--panel)] p-3 flex flex-col gap-1"
                    >
                      <div className="flex items-center justify-between text-xs">
                        <span className="inline-flex items-center gap-1.5 font-semibold">
                          <span className={`w-2.5 h-2.5 rounded-sm ${dotCls}`} />
                          {label}
                        </span>
                        <span className="font-mono-num text-[var(--muted)]">
                          {share.toFixed(1)}% share · {skus} SKU(s)
                        </span>
                      </div>
                      <div className="flex items-baseline justify-between mt-1">
                        <span className="text-base font-bold font-mono-num">
                          {currency} {fmtMoney(rev)}
                        </span>
                        <span className="text-xs font-mono-num text-[var(--muted)]">
                          {units} units
                        </span>
                      </div>
                      <div className="text-[11px] font-mono-num text-[var(--muted)] flex items-center justify-between">
                        <span>Gross profit: {currency} {fmtMoney(gp)}</span>
                        <span className={gm >= 25 ? 'text-[var(--ok)] font-medium' : ''}>
                          {gm.toFixed(1)}% margin
                        </span>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Sub-Category Performance Table */}
            <div className="overflow-auto">
              <table className="w-full text-xs border-collapse tabular-nums">
                <thead className="bg-[var(--accent2)] text-white text-left">
                  <tr>
                    <SortTh label="Group" colKey="group" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} />
                    <SortTh label="Sub-Category" colKey="sub" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} />
                    <SortTh label="SKUs" colKey="skus" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label="Units Sold" colKey="units" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label={`Avg Price (${currency})`} colKey="avgPrice" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label={`Revenue (${currency})`} colKey="rev" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label="Share %" colKey="share" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label={`COGS (${currency})`} colKey="cogs" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label={`Gross Profit (${currency})`} colKey="gp" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                    <SortTh label="Margin %" colKey="gm" sort={subSort} onSort={(k, d) => setSubSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                  </tr>
                </thead>
                <tbody>
                  {filteredSubCategories.length === 0 ? (
                    <tr>
                      <td colSpan={10} className="py-6 text-center text-[var(--muted)]">
                        No sub-category sales found for this filter.
                      </td>
                    </tr>
                  ) : (
                    filteredSubCategories.map((sc) => {
                      const active = subCategoryFilter === sc.subCategory;
                      return (
                        <tr
                          key={`${sc.group}-${sc.subCategory}`}
                          onClick={() => {
                            setSubCategoryFilter((cur) =>
                              cur === sc.subCategory ? 'all' : sc.subCategory,
                            );
                            setDrillView('products');
                          }}
                          className={`border-b border-[var(--line)] cursor-pointer ${
                            active ? 'bg-[var(--accent)]/10 font-medium' : 'hover:bg-[var(--field)]'
                          }`}
                        >
                          <td className="py-2 px-3">
                            <span
                              className={
                                sc.group === 'Drink'
                                  ? 'text-[var(--accent)] font-medium'
                                  : sc.group === 'Food & Snacks'
                                    ? 'text-[var(--ok)] font-medium'
                                    : 'text-[var(--warn)] font-medium'
                              }
                            >
                              {sc.group}
                            </span>
                          </td>
                          <td className="py-2 px-3 font-medium">
                            {sc.subCategory}
                            {active && (
                              <span className="ml-1.5 px-1.5 py-0.5 rounded bg-[var(--accent)] text-[var(--accent-ink)] text-[10px]">
                                Filtered
                              </span>
                            )}
                          </td>
                          <td className="py-2 px-3 text-right">{sc.skuCount}</td>
                          <td className="py-2 px-3 text-right">{sc.unitsSold}</td>
                          <td className="py-2 px-3 text-right">{fmtMoney(sc.avgPrice)}</td>
                          <td className="py-2 px-3 text-right font-semibold">{fmtMoney(sc.revenue)}</td>
                          <td className="py-2 px-3 text-right text-[var(--muted)]">
                            {sc.revenueSharePct.toFixed(1)}%
                          </td>
                          <td className="py-2 px-3 text-right text-[var(--muted)]">
                            {fmtMoney(sc.cogs)}
                          </td>
                          <td
                            className={`py-2 px-3 text-right font-semibold ${
                              sc.grossProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                            }`}
                          >
                            {fmtMoney(sc.grossProfit)}
                          </td>
                          <td className="py-2 px-3 text-right font-semibold">
                            {sc.grossMarginPct.toFixed(1)}%
                          </td>
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Machine Leaderboard + Peak Hour / Day-of-Week Chart */}
          <div data-pdf-block="machines-timing" className="grid grid-cols-1 lg:grid-cols-2 gap-4">
            {/* Machine Ranking */}
            <div className="oh-panel rounded-xl overflow-hidden flex flex-col">
              <div className="px-4 py-3 border-b border-[var(--line)] flex items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                    <Cpu className="w-4 h-4 text-[var(--accent)]" />
                    <span>Machine Ranking &amp; Health</span>
                  </h3>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Sales velocity, cashless mix, vend reliability, and gross margin per machine.
                  </p>
                </div>
              </div>
              <div className="overflow-auto flex-1">
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead className="bg-[var(--field)] text-[var(--muted)] text-left">
                    <tr>
                      <SortTh label="Machine" colKey="machine" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} variant="light" />
                      <SortTh label="Orders" colKey="orders" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Success" colKey="success" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label={`Revenue (${currency})`} colKey="rev" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Daily Avg" colKey="daily" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Cashless" colKey="cashless" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Margin" colKey="gm" sort={machineSort} onSort={(k, d) => setMachineSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                    </tr>
                  </thead>
                  <tbody>
                    {sortedMachines.map((m) => (
                      <tr key={m.machine} className="border-t border-[var(--line)] hover:bg-[var(--field)]/50">
                        <td className="py-2 px-3 font-medium">
                          <div>{m.machine}</div>
                          <div className="h-1.5 w-24 rounded-full bg-[var(--line)] overflow-hidden mt-1">
                            <div
                              style={{ width: `${Math.min(100, m.revenueSharePct)}%` }}
                              className="h-full bg-[var(--accent)]"
                            />
                          </div>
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
                        <td className="py-2 px-3 text-right font-semibold">{fmtMoney(m.revenue)}</td>
                        <td className="py-2 px-3 text-right text-[var(--muted)]">
                          {fmtMoney(m.dailyAvgRevenue)}
                        </td>
                        <td className="py-2 px-3 text-right">{m.cashlessPct.toFixed(0)}%</td>
                        <td className="py-2 px-3 text-right font-semibold">
                          {m.grossMarginPct.toFixed(1)}%
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>

            {/* Hourly & Day-of-Week Chart */}
            <div className="oh-panel rounded-xl p-4 flex flex-col justify-between gap-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="font-display text-sm font-semibold flex items-center gap-2">
                    <Clock className="w-4 h-4 text-[var(--accent)]" />
                    <span>Sales Timing &amp; Restock Window</span>
                  </h3>
                  <p className="text-xs text-[var(--muted)] mt-0.5 font-mono-num">
                    {kpis.peakHour
                      ? `Peak hour: ${kpis.peakHour.label} (${currency} ${fmtMoney(kpis.peakHour.revenue)})`
                      : 'Peak hour: —'}
                    {kpis.bestDow
                      ? ` · Best day: ${kpis.bestDow.label} (${currency} ${fmtMoney(kpis.bestDow.revenue)})`
                      : ''}
                  </p>
                </div>
                <div className="inline-flex rounded-lg border border-[var(--line)] overflow-hidden text-xs">
                  <button
                    type="button"
                    onClick={() => setTimeChartMode('hour')}
                    className={`px-2.5 py-1 cursor-pointer ${
                      timeChartMode === 'hour'
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                        : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    By Hour
                  </button>
                  <button
                    type="button"
                    onClick={() => setTimeChartMode('dow')}
                    className={`px-2.5 py-1 cursor-pointer ${
                      timeChartMode === 'dow'
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                        : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    By Weekday
                  </button>
                </div>
              </div>

              {(() => {
                const w = 520;
                const h = 154;
                const padL = 10;
                const padR = 10;
                const padT = 12;
                const padB = 24;
                const plotW = w - padL - padR;
                const plotH = h - padT - padB;
                const slotW = plotW / timeSeries.length;
                const barW = Math.max(8, Math.min(34, slotW - 4));
                const peakKey =
                  timeChartMode === 'hour' ? kpis.peakHour?.key : kpis.bestDow?.key;

                return (
                  <svg viewBox={`0 0 ${w} ${h}`} className="w-full h-auto max-h-[180px] block">
                    <line
                      x1={padL}
                      y1={h - padB}
                      x2={w - padR}
                      y2={h - padB}
                      stroke="var(--line)"
                    />
                    {timeSeries.map((bucket, idx) => {
                      const bh = bucket.revenue > 0 ? Math.max(3, (plotH * bucket.revenue) / maxTimeRev) : 0;
                      const bx = padL + idx * slotW + (slotW - barW) / 2;
                      const by = h - padB - bh;
                      const isPeak = peakKey === bucket.key && bucket.revenue > 0;
                      const showLabel =
                        timeChartMode === 'dow' || idx % 3 === 0 || isPeak;
                      return (
                        <g key={bucket.key}>
                          <rect
                            x={bx}
                            y={by}
                            width={barW}
                            height={bh}
                            rx={2}
                            fill={isPeak ? 'var(--ok)' : 'var(--accent)'}
                            opacity={isPeak ? 1 : 0.78}
                          >
                            <title>
                              {bucket.label}: {currency} {fmtMoney(bucket.revenue)} ({bucket.units} units · {bucket.orders} orders)
                            </title>
                          </rect>
                          {showLabel && (
                            <text
                              x={padL + idx * slotW + slotW / 2}
                              y={h - 7}
                              textAnchor="middle"
                              fontSize={timeChartMode === 'hour' ? 9 : 10}
                              fontWeight={isPeak ? 'bold' : 'normal'}
                              fill={isPeak ? 'var(--ok)' : 'var(--muted)'}
                            >
                              {timeChartMode === 'hour'
                                ? String(bucket.key).padStart(2, '0')
                                : bucket.label}
                            </text>
                          )}
                        </g>
                      );
                    })}
                  </svg>
                );
              })()}
            </div>
          </div>

          {/* Product Profitability / Stockout Risk / Slow Movers Drilldown */}
          <div data-pdf-block="drilldown" className="oh-panel rounded-xl overflow-hidden">
            <div className="px-4 py-3 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1.5">
                {(
                  [
                    ['products', `Product Profitability (${filteredProducts.length})`],
                    ['stock_risk', `Stockout Risk (${stockAlerts.length})`],
                    ['slow_movers', `Slow Movers (${slowMovers.length})`],
                  ] as [DrillView, string][]
                ).map(([k, lbl]) => (
                  <button
                    key={k}
                    type="button"
                    onClick={() => setDrillView(k)}
                    className={`px-3 py-1.5 rounded-lg text-xs cursor-pointer ${
                      drillView === k
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {lbl}
                  </button>
                ))}
                {subCategoryFilter !== 'all' && (
                  <button
                    type="button"
                    onClick={() => setSubCategoryFilter('all')}
                    className="ml-1 px-2 py-1 rounded-md border border-[var(--accent)] text-[var(--accent)] text-[11px] font-medium cursor-pointer"
                  >
                    Sub-category: {subCategoryFilter} ×
                  </button>
                )}
              </div>

              {drillView === 'products' && (
                <div className="relative min-w-[210px]">
                  <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={productSearch}
                    onChange={(e) => setProductSearch(e.target.value)}
                    placeholder="Search SKU or category…"
                    className="w-full pl-8 pr-3 py-1.5 rounded-lg oh-field text-xs"
                  />
                </div>
              )}
            </div>

            <div className="overflow-auto max-h-[440px] pdf-unscroll">
              {drillView === 'products' && (
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead className="sticky top-0 bg-[var(--field)] text-[var(--muted)] text-left">
                    <tr>
                      <SortTh label="Product" colKey="product" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} variant="light" />
                      <SortTh label="Group" colKey="group" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} variant="light" />
                      <SortTh label="Sub-Category" colKey="sub" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} variant="light" />
                      <SortTh label="Units" colKey="units" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label={`Price`} colKey="avgPrice" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label={`Revenue`} colKey="rev" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Unit Cost" colKey="unitCost" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Gross Profit" colKey="gp" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="Margin %" colKey="gm" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" variant="light" />
                      <SortTh label="In Stock" colKey="stock" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="asc" align="right" variant="light" />
                      <SortTh label="Days Left" colKey="days" sort={prodSort} onSort={(k, d) => setProdSort((c) => toggleSortState(c, k, d))} defaultDir="asc" align="right" variant="light" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredProducts.length === 0 ? (
                      <tr>
                        <td colSpan={11} className="py-6 text-center text-[var(--muted)]">
                          No products match this filter.
                        </td>
                      </tr>
                    ) : (
                      filteredProducts.map((p) => {
                        const risk = riskLabel(p.stockRisk);
                        return (
                          <tr key={p.normProductKey} className="border-t border-[var(--line)] hover:bg-[var(--field)]/45">
                            <td className="py-2 px-3 font-medium">{p.product}</td>
                            <td className="py-2 px-3">
                              <span
                                className={
                                  p.group === 'Drink'
                                    ? 'text-[var(--accent)] font-medium'
                                    : p.group === 'Food & Snacks'
                                      ? 'text-[var(--ok)] font-medium'
                                      : 'text-[var(--warn)] font-medium'
                                }
                              >
                                {p.group}
                              </span>
                            </td>
                            <td className="py-2 px-3 text-[var(--muted)]">{p.subCategory}</td>
                            <td className="py-2 px-3 text-right">{p.unitsSold}</td>
                            <td className="py-2 px-3 text-right">{fmtMoney(p.avgPrice)}</td>
                            <td className="py-2 px-3 text-right font-semibold">{fmtMoney(p.revenue)}</td>
                            <td className="py-2 px-3 text-right">
                              {p.unitCost != null ? (
                                <span title="Purchase calculation unit cost (Total paid ÷ items purchased)">
                                  {fmtMoney(p.unitCost)}
                                </span>
                              ) : (
                                <span
                                  className="text-[var(--muted)]"
                                  title="No purchase cost matched yet"
                                >
                                  —
                                </span>
                              )}
                            </td>
                            <td
                              className={`py-2 px-3 text-right font-semibold ${
                                p.grossProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                              }`}
                            >
                              {fmtMoney(p.grossProfit)}
                            </td>
                            <td className="py-2 px-3 text-right font-semibold">
                              {p.grossMarginPct != null ? `${p.grossMarginPct.toFixed(1)}%` : '—'}
                            </td>
                            <td className="py-2 px-3 text-right">
                              {p.inStock != null ? p.inStock : '—'}
                            </td>
                            <td className={`py-2 px-3 text-right ${risk.cls}`}>
                              {p.daysRemaining != null ? `${p.daysRemaining.toFixed(1)}d` : risk.text}
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}

              {drillView === 'stock_risk' && (
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead className="sticky top-0 bg-[var(--field)] text-[var(--muted)] text-left">
                    <tr>
                      <th className="py-2 px-3">SKU</th>
                      <th className="py-2 px-3">Size</th>
                      <th className="py-2 px-3">Category</th>
                      <th className="py-2 px-3 text-right">In Stock</th>
                      <th className="py-2 px-3 text-right">Daily Velocity</th>
                      <th className="py-2 px-3 text-right">Est. Days Left</th>
                      <th className="py-2 px-3 text-right">Alert Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {stockAlerts.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--muted)]">
                          All tracked SKUs have healthy coverage (&ge;7 days of stock or above low threshold).
                        </td>
                      </tr>
                    ) : (
                      stockAlerts.map((s) => {
                        const r = riskLabel(s.risk);
                        return (
                          <tr key={s.skuKey} className="border-t border-[var(--line)]">
                            <td className="py-2 px-3 font-medium">{s.productName}</td>
                            <td className="py-2 px-3 text-[var(--muted)]">{s.sizeLabel}</td>
                            <td className="py-2 px-3">
                              {s.group} · <span className="text-[var(--muted)]">{s.subCategory}</span>
                            </td>
                            <td className="py-2 px-3 text-right font-semibold">{s.inStock}</td>
                            <td className="py-2 px-3 text-right">{s.dailyVelocity.toFixed(2)}/d</td>
                            <td className="py-2 px-3 text-right">
                              {s.daysRemaining != null ? `${s.daysRemaining.toFixed(1)}d` : '—'}
                            </td>
                            <td className={`py-2 px-3 text-right ${r.cls}`}>
                              <span className="inline-flex items-center gap-1 justify-end">
                                <AlertTriangle className="w-3 h-3" />
                                {r.text}
                              </span>
                            </td>
                          </tr>
                        );
                      })
                    )}
                  </tbody>
                </table>
              )}

              {drillView === 'slow_movers' && (
                <table className="w-full text-xs border-collapse tabular-nums">
                  <thead className="sticky top-0 bg-[var(--field)] text-[var(--muted)] text-left">
                    <tr>
                      <th className="py-2 px-3">SKU</th>
                      <th className="py-2 px-3">Size</th>
                      <th className="py-2 px-3">Category</th>
                      <th className="py-2 px-3 text-right">Bought</th>
                      <th className="py-2 px-3 text-right">In Stock</th>
                      <th className="py-2 px-3 text-right">Daily Velocity</th>
                      <th className="py-2 px-3 text-right">Tied Capital ({currency})</th>
                    </tr>
                  </thead>
                  <tbody>
                    {slowMovers.length === 0 ? (
                      <tr>
                        <td colSpan={7} className="py-6 text-center text-[var(--muted)]">
                          No slow-moving stock detected in this period.
                        </td>
                      </tr>
                    ) : (
                      slowMovers.map((s) => (
                        <tr key={s.skuKey} className="border-t border-[var(--line)]">
                          <td className="py-2 px-3 font-medium">{s.productName}</td>
                          <td className="py-2 px-3 text-[var(--muted)]">{s.sizeLabel}</td>
                          <td className="py-2 px-3">
                            {s.group} · <span className="text-[var(--muted)]">{s.subCategory}</span>
                          </td>
                          <td className="py-2 px-3 text-right">{s.bought}</td>
                          <td className="py-2 px-3 text-right font-semibold">{s.inStock}</td>
                          <td className="py-2 px-3 text-right text-[var(--muted)]">
                            {s.dailyVelocity.toFixed(2)}/d
                          </td>
                          <td className="py-2 px-3 text-right font-semibold">
                            {s.stockValue != null ? (
                              fmtMoney(s.stockValue)
                            ) : (
                              <span className="inline-flex items-center gap-1 text-[var(--muted)]">
                                <Package className="w-3 h-3" /> —
                              </span>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
};


