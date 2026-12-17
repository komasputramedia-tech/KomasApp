import React, { useMemo, useState } from 'react';
import { Copy, Plus, RotateCcw, Search, Tags, Trash2, TrendingUp, Wallet, X } from 'lucide-react';
import type {
  CapexCategory,
  ProductCategoryGroup,
  ProductSubCategory,
  ReportCapexItem,
  ReportKeywordRule,
  ReportMonthlyExpense,
  ReportVendingPrefs,
} from '../types/app';
import {
  ALL_SUBCATEGORIES_BY_GROUP,
  classifyReportProduct,
  groupForSubCategory,
  REPORT_CATEGORY_GROUPS,
  sumCapexItems,
  sumMonthlyExpense,
} from '../services/reportKpiLogic';
import { fmtMoney, round2 } from '../services/storage';
import { normKey } from '../services/vendingLogic';

interface CategoryOverridesModalProps {
  open: boolean;
  products: string[];
  prefs: ReportVendingPrefs;
  canEdit: boolean;
  onClose: () => void;
  onSave: (nextPrefs: ReportVendingPrefs, detail: string) => Promise<void>;
}

const ALL_SUBCATEGORIES: ProductSubCategory[] = [
  ...ALL_SUBCATEGORIES_BY_GROUP.Drink,
  ...ALL_SUBCATEGORIES_BY_GROUP['Food & Snacks'],
  ...ALL_SUBCATEGORIES_BY_GROUP.Other,
];

export const CategoryOverridesModal: React.FC<CategoryOverridesModalProps> = ({
  open,
  products,
  prefs,
  canEdit,
  onClose,
  onSave,
}) => {
  const [draft, setDraft] = useState<ReportVendingPrefs>(() => structuredClone(prefs));
  const [search, setSearch] = useState('');
  const [filterMode, setFilterMode] = useState<'all' | 'uncategorized' | 'override' | ProductCategoryGroup>('all');
  const [newKeyword, setNewKeyword] = useState('');
  const [newRuleSubCat, setNewRuleSubCat] = useState<ProductSubCategory>('Carbonated Soft Drinks');
  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  React.useEffect(() => {
    if (open) {
      setDraft(structuredClone(prefs));
      setErrMsg('');
    }
  }, [open, prefs]);

  const rows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products
      .map((name) => {
        const cls = classifyReportProduct(name, draft);
        const norm = normKey(name);
        return {
          name,
          norm,
          group: cls.group,
          subCategory: cls.subCategory,
          source: cls.source,
        };
      })
      .filter((r) => {
        if (filterMode === 'uncategorized' && r.group !== 'Other') return false;
        if (filterMode === 'override' && r.source !== 'override') return false;
        if (
          (filterMode === 'Drink' || filterMode === 'Food & Snacks' || filterMode === 'Other') &&
          r.group !== filterMode
        ) {
          return false;
        }
        if (q) {
          return (
            r.name.toLowerCase().includes(q) ||
            r.subCategory.toLowerCase().includes(q) ||
            r.group.toLowerCase().includes(q)
          );
        }
        return true;
      });
  }, [products, draft, search, filterMode]);

  const uncategorizedCount = useMemo(
    () =>
      products.filter((p) => classifyReportProduct(p, draft).group === 'Other').length,
    [products, draft],
  );

  if (!open) return null;

  const setProductCategory = (name: string, subCategory: ProductSubCategory) => {
    const key = normKey(name) || name;
    const group = groupForSubCategory(subCategory);
    setDraft((prev) => ({
      ...prev,
      productOverrides: {
        ...prev.productOverrides,
        [key]: { group, subCategory },
      },
    }));
  };

  const clearProductOverride = (name: string) => {
    const key = normKey(name) || name;
    setDraft((prev) => {
      const next = { ...prev.productOverrides };
      delete next[key];
      delete next[name];
      return { ...prev, productOverrides: next };
    });
  };

  const addKeywordRule = () => {
    const kw = newKeyword.trim();
    if (!kw) return;
    const group = groupForSubCategory(newRuleSubCat);
    const rule: ReportKeywordRule = {
      id: `kw_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      keyword: kw,
      group,
      subCategory: newRuleSubCat,
    };
    setDraft((prev) => ({
      ...prev,
      keywordRules: [rule, ...prev.keywordRules],
    }));
    setNewKeyword('');
  };

  const removeKeywordRule = (id: string) => {
    setDraft((prev) => ({
      ...prev,
      keywordRules: prev.keywordRules.filter((r) => r.id !== id),
    }));
  };

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    setErrMsg('');
    try {
      const overrideCount = Object.keys(draft.productOverrides).length;
      const ruleCount = draft.keywordRules.length;
      await onSave(
        draft,
        `Updated report product categorization (${overrideCount} overrides, ${ruleCount} keyword rules)`,
      );
      onClose();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save category rules.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="oh-panel rounded-xl w-full max-w-4xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <Tags className="w-4 h-4 text-[var(--accent)]" />
              <span>Report Product Categories (Report Usage Only)</span>
            </h3>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Organize vending items into Drink or Food &amp; Snacks sub-categories for reporting. Does not alter Stock, Receipts, or Vending CSV records.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--field)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {!canEdit && (
            <div className="rounded-lg px-3 py-2 text-xs bg-[var(--warnbg)] text-[var(--warn)] border border-[var(--warn)]/30">
              View-only mode: Edit permission is required to save report category changes.
            </div>
          )}

          {/* Custom Keyword Rules */}
          <div className="rounded-lg border border-[var(--line)] bg-[var(--field)]/45 p-3.5 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold">Custom Keyword Rules (Applied Automatically)</div>
                <div className="text-[11px] text-[var(--muted)]">
                  Match keywords in product names (e.g. “Kopi”, “Twisties”, “Gardenia”) across current and future months.
                </div>
              </div>
              <span className="text-[11px] font-mono-num text-[var(--muted)]">
                {draft.keywordRules.length} custom rule(s)
              </span>
            </div>

            {canEdit && (
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  value={newKeyword}
                  onChange={(e) => setNewKeyword(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      e.preventDefault();
                      addKeywordRule();
                    }
                  }}
                  placeholder="Keyword (e.g. Oatside, Mamee, Teh)"
                  className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg oh-field text-xs"
                />
                <select
                  value={newRuleSubCat}
                  onChange={(e) => setNewRuleSubCat(e.target.value as ProductSubCategory)}
                  className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
                >
                  {REPORT_CATEGORY_GROUPS.map((grp) => (
                    <optgroup key={grp} label={grp}>
                      {ALL_SUBCATEGORIES_BY_GROUP[grp].map((sc) => (
                        <option key={sc} value={sc}>
                          {sc}
                        </option>
                      ))}
                    </optgroup>
                  ))}
                </select>
                <button
                  type="button"
                  onClick={addKeywordRule}
                  disabled={!newKeyword.trim()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer disabled:opacity-50"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Rule</span>
                </button>
              </div>
            )}

            {draft.keywordRules.length > 0 && (
              <div className="flex flex-wrap gap-2">
                {draft.keywordRules.map((r) => (
                  <div
                    key={r.id}
                    className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md border border-[var(--line)] bg-[var(--panel)] text-xs"
                  >
                    <span className="font-mono-num font-semibold text-[var(--ink)]">{r.keyword}</span>
                    <span className="text-[var(--muted)]">→</span>
                    <span className="text-[var(--accent)] font-medium">
                      {r.group}: {r.subCategory}
                    </span>
                    {canEdit && (
                      <button
                        type="button"
                        onClick={() => removeKeywordRule(r.id)}
                        aria-label={`Delete rule ${r.keyword}`}
                        className="text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Product Override List */}
          <div className="space-y-3">
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="relative flex-1 min-w-[200px]">
                <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search product or category…"
                  className="w-full pl-8 pr-3 py-1.5 rounded-lg oh-field text-xs"
                />
              </div>
              <select
                value={filterMode}
                onChange={(e) =>
                  setFilterMode(
                    e.target.value as 'all' | 'uncategorized' | 'override' | ProductCategoryGroup,
                  )
                }
                className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
              >
                <option value="all">All products ({products.length})</option>
                <option value="uncategorized">Uncategorized ({uncategorizedCount})</option>
                <option value="Drink">Drink only</option>
                <option value="Food & Snacks">Food &amp; Snacks only</option>
                <option value="override">Manual overrides only</option>
              </select>
            </div>

            <div className="border border-[var(--line)] rounded-lg overflow-hidden">
              <div className="max-h-[320px] overflow-auto">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 bg-[var(--field)] text-[var(--muted)] text-left">
                    <tr>
                      <th className="py-2 px-3">Product Name</th>
                      <th className="py-2 px-3">Parent Group</th>
                      <th className="py-2 px-3">Sub-Category</th>
                      <th className="py-2 px-3">Source</th>
                      <th className="py-2 px-3 text-right">Reset</th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.length === 0 ? (
                      <tr>
                        <td colSpan={5} className="py-6 text-center text-[var(--muted)]">
                          No products match this filter.
                        </td>
                      </tr>
                    ) : (
                      rows.map((r) => (
                        <tr key={r.name} className="border-t border-[var(--line)] hover:bg-[var(--field)]/40">
                          <td className="py-2 px-3 font-medium">{r.name}</td>
                          <td className="py-2 px-3">
                            <span
                              className={`font-medium ${
                                r.group === 'Drink'
                                  ? 'text-[var(--accent)]'
                                  : r.group === 'Food & Snacks'
                                    ? 'text-[var(--ok)]'
                                    : 'text-[var(--warn)]'
                              }`}
                            >
                              {r.group}
                            </span>
                          </td>
                          <td className="py-2 px-3">
                            <select
                              value={r.subCategory}
                              disabled={!canEdit}
                              onChange={(e) =>
                                setProductCategory(r.name, e.target.value as ProductSubCategory)
                              }
                              className="px-2 py-1 rounded-md oh-field text-xs max-w-[220px] disabled:opacity-70"
                            >
                              {ALL_SUBCATEGORIES.map((sc) => (
                                <option key={sc} value={sc}>
                                  {groupForSubCategory(sc)} · {sc}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2 px-3 text-[var(--muted)]">
                            {r.source === 'override'
                              ? 'Manual override'
                              : r.source === 'custom_rule'
                                ? 'Custom rule'
                                : r.source === 'auto'
                                  ? 'Auto-detected'
                                  : 'Uncategorized'}
                          </td>
                          <td className="py-2 px-3 text-right">
                            {r.source === 'override' && canEdit && (
                              <button
                                type="button"
                                onClick={() => clearProductOverride(r.name)}
                                title="Revert to automatic detection"
                                className="inline-flex items-center gap-1 px-2 py-0.5 rounded border border-[var(--line)] text-[11px] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                              >
                                <RotateCcw className="w-3 h-3" />
                                <span>Auto</span>
                              </button>
                            )}
                          </td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
          </div>

          {errMsg && <p className="text-xs text-[var(--bad)] font-medium">{errMsg}</p>}
        </div>

        <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--field)]/40 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
          >
            Cancel
          </button>
          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save Category Rules'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

interface MonthlyExpensesModalProps {
  open: boolean;
  defaultMonth: string;
  availableMonths: string[];
  machineList?: string[];
  initialTab?: 'opex' | 'capex';
  cumulativeNetOpProfit?: number;
  prefs: ReportVendingPrefs;
  currency: string;
  canEdit: boolean;
  onClose: () => void;
  onSave: (nextPrefs: ReportVendingPrefs, detail: string) => Promise<void>;
}

const ZERO_EXPENSE: ReportMonthlyExpense = {
  rent: 0,
  electricity: 0,
  telemetry: 0,
  restockTransport: 0,
  other: 0,
  note: '',
};

const CAPEX_CATEGORIES: CapexCategory[] = [
  'Machine Purchase',
  'Delivery & Installation',
  'Cashless / Telemetry Hardware',
  'Site Deposit & Setup',
  'Other CAPEX',
];

export const MonthlyExpensesModal: React.FC<MonthlyExpensesModalProps> = ({
  open,
  defaultMonth,
  availableMonths,
  machineList = [],
  initialTab = 'opex',
  cumulativeNetOpProfit = 0,
  prefs,
  currency,
  canEdit,
  onClose,
  onSave,
}) => {
  const [activeTab, setActiveTab] = useState<'opex' | 'capex'>(initialTab);
  const [draftExpenses, setDraftExpenses] = useState<Record<string, ReportMonthlyExpense>>(() =>
    structuredClone(prefs.monthlyExpenses || {}),
  );
  const [draftCapex, setDraftCapex] = useState<ReportCapexItem[]>(() =>
    structuredClone(prefs.capexItems || []),
  );
  const [selectedMonth, setSelectedMonth] = useState<string>(
    defaultMonth || availableMonths[0] || new Date().toISOString().slice(0, 7),
  );

  // New CAPEX form state
  const [capexMonth, setCapexMonth] = useState<string>(
    defaultMonth || availableMonths[0] || new Date().toISOString().slice(0, 7),
  );
  const [capexMachine, setCapexMachine] = useState<string>('All / Shared');
  const [capexCategory, setCapexCategory] = useState<CapexCategory>('Machine Purchase');
  const [capexDesc, setCapexDesc] = useState<string>('');
  const [capexAmount, setCapexAmount] = useState<string>('');
  const [capexNote, setCapexNote] = useState<string>('');

  const [saving, setSaving] = useState(false);
  const [errMsg, setErrMsg] = useState('');

  React.useEffect(() => {
    if (open) {
      const m = defaultMonth || availableMonths[0] || new Date().toISOString().slice(0, 7);
      setActiveTab(initialTab);
      setDraftExpenses(structuredClone(prefs.monthlyExpenses || {}));
      setDraftCapex(structuredClone(prefs.capexItems || []));
      setSelectedMonth(m);
      setCapexMonth(m);
      setCapexMachine('All / Shared');
      setCapexCategory('Machine Purchase');
      setCapexDesc('');
      setCapexAmount('');
      setCapexNote('');
      setErrMsg('');
    }
  }, [open, prefs, defaultMonth, availableMonths, initialTab]);

  const machineOptions = useMemo(() => {
    const set = new Set<string>(['All / Shared', ...machineList]);
    draftCapex.forEach((c) => {
      if (c.machine?.trim()) set.add(c.machine.trim());
    });
    return [...set];
  }, [machineList, draftCapex]);

  if (!open) return null;

  const cur = draftExpenses[selectedMonth] || ZERO_EXPENSE;
  const curTotal = sumMonthlyExpense(cur);

  const patchCur = (patch: Partial<ReportMonthlyExpense>) => {
    if (!/^\d{4}-\d{2}$/.test(selectedMonth)) return;
    setDraftExpenses((prev) => ({
      ...prev,
      [selectedMonth]: {
        ...(prev[selectedMonth] || ZERO_EXPENSE),
        ...patch,
      },
    }));
  };

  const numField = (val: string) => {
    const n = parseFloat(val);
    return Number.isFinite(n) && n >= 0 ? round2(n) : 0;
  };

  const previousMonthCandidate = (() => {
    const validSaved = Object.entries(draftExpenses)
      .filter(([m, v]) => m < selectedMonth && (sumMonthlyExpense(v) > 0 || Boolean(v.note?.trim())))
      .sort((a, b) => b[0].localeCompare(a[0]));
    if (validSaved.length > 0) return validSaved[0];
    const anyOther = Object.entries(draftExpenses)
      .filter(([m, v]) => m !== selectedMonth && (sumMonthlyExpense(v) > 0 || Boolean(v.note?.trim())))
      .sort((a, b) => b[0].localeCompare(a[0]));
    return anyOther[0] || null;
  })();

  const copyFromPreviousMonth = () => {
    if (!canEdit || !previousMonthCandidate) return;
    const [, src] = previousMonthCandidate;
    patchCur({
      rent: src.rent || 0,
      electricity: src.electricity || 0,
      telemetry: src.telemetry || 0,
      restockTransport: src.restockTransport || 0,
      other: src.other || 0,
      note: src.note || '',
    });
  };

  const deleteOpexMonth = (m: string) => {
    if (!canEdit) return;
    setDraftExpenses((prev) => {
      const next = { ...prev };
      delete next[m];
      return next;
    });
  };

  const addCapexItem = () => {
    if (!canEdit) return;
    const amt = numField(capexAmount);
    const desc = capexDesc.trim() || capexCategory;
    if (!/^\d{4}-\d{2}$/.test(capexMonth) || amt <= 0) {
      setErrMsg('Enter a valid CAPEX month and amount greater than 0.');
      return;
    }
    setErrMsg('');
    const nextItem: ReportCapexItem = {
      id: `capex_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      month: capexMonth,
      machine: capexMachine.trim() || 'All / Shared',
      category: capexCategory,
      description: desc,
      amount: amt,
      ...(capexNote.trim() ? { note: capexNote.trim() } : {}),
    };
    setDraftCapex((prev) =>
      [nextItem, ...prev].sort((a, b) => b.month.localeCompare(a.month)),
    );
    setCapexDesc('');
    setCapexAmount('');
    setCapexNote('');
  };

  const updateCapexAmount = (id: string, val: string) => {
    const amt = numField(val);
    setDraftCapex((prev) => prev.map((c) => (c.id === id ? { ...c, amount: amt } : c)));
  };

  const removeCapexItem = (id: string) => {
    setDraftCapex((prev) => prev.filter((c) => c.id !== id));
  };

  const monthChips = Array.from(
    new Set(
      [
        ...availableMonths,
        ...Object.keys(draftExpenses),
        ...draftCapex.map((c) => c.month),
        selectedMonth,
      ].filter((m) => /^\d{4}-\d{2}$/.test(m)),
    ),
  )
    .sort()
    .reverse();

  const savedEntries = Object.entries(draftExpenses)
    .filter(([, v]) => sumMonthlyExpense(v) > 0 || Boolean(v.note?.trim()))
    .sort((a, b) => b[0].localeCompare(a[0]));

  const totalCapexDraft = sumCapexItems(draftCapex);
  const previewRemainingRoi =
    totalCapexDraft > 0 ? round2(Math.max(0, totalCapexDraft - cumulativeNetOpProfit)) : 0;
  const previewRecoveredPct =
    totalCapexDraft > 0 ? round2(Math.max(0, (cumulativeNetOpProfit / totalCapexDraft) * 100)) : 0;

  const handleSave = async () => {
    if (!canEdit) return;
    setSaving(true);
    setErrMsg('');
    try {
      const cleanedExpenses: Record<string, ReportMonthlyExpense> = {};
      Object.entries(draftExpenses).forEach(([m, v]) => {
        if (sumMonthlyExpense(v) > 0 || Boolean(v.note?.trim())) {
          cleanedExpenses[m] = v;
        }
      });
      const cleanedCapex = draftCapex
        .filter((c) => /^\d{4}-\d{2}$/.test(c.month) && c.amount > 0)
        .map((c) => ({
          ...c,
          description: c.description.trim() || c.category,
          machine: c.machine.trim() || 'All / Shared',
        }));

      await onSave(
        {
          ...prefs,
          monthlyExpenses: cleanedExpenses,
          capexItems: cleanedCapex,
        },
        `Updated OPEX (${Object.keys(cleanedExpenses).length} mo) & CAPEX (${cleanedCapex.length} item(s), ${currency} ${fmtMoney(sumCapexItems(cleanedCapex))})`,
      );
      onClose();
    } catch (err: unknown) {
      setErrMsg(err instanceof Error ? err.message : 'Failed to save OPEX & CAPEX.');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-black/50 flex items-center justify-center p-4">
      <div className="oh-panel rounded-xl w-full max-w-3xl max-h-[88vh] flex flex-col shadow-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
          <div>
            <h3 className="font-display text-base font-bold flex items-center gap-2">
              <Wallet className="w-4 h-4 text-[var(--accent)]" />
              <span>Operating Expenses (OPEX) &amp; Capital Costs (CAPEX)</span>
            </h3>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Separate monthly recurring operating costs from one-time machine/setup CAPEX to compute monthly Net Profit and ROI payback.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--field)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Modal Tab Switcher */}
        <div className="px-5 py-2.5 border-b border-[var(--line)] bg-[var(--field)]/40 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex rounded-lg border border-[var(--line)] overflow-hidden text-xs">
            <button
              type="button"
              onClick={() => setActiveTab('opex')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'opex'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                  : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <Wallet className="w-3.5 h-3.5" />
              <span>Monthly OPEX ({savedEntries.length} mo)</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('capex')}
              className={`inline-flex items-center gap-1.5 px-3 py-1.5 cursor-pointer whitespace-nowrap shrink-0 ${
                activeTab === 'capex'
                  ? 'bg-[var(--accent)] text-[var(--accent-ink)] font-semibold'
                  : 'bg-[var(--panel)] text-[var(--muted)] hover:text-[var(--ink)]'
              }`}
            >
              <TrendingUp className="w-3.5 h-3.5" />
              <span>CAPEX &amp; Machine ROI ({draftCapex.length})</span>
            </button>
          </div>

          <div className="text-xs font-mono-num text-[var(--muted)]">
            CAPEX Total: <strong className="text-[var(--ink)]">{currency} {fmtMoney(totalCapexDraft)}</strong>
          </div>
        </div>

        <div className="p-5 overflow-y-auto space-y-5 flex-1">
          {!canEdit && (
            <div className="rounded-lg px-3 py-2 text-xs bg-[var(--warnbg)] text-[var(--warn)] border border-[var(--warn)]/30">
              View-only mode: Edit permission is required to save OPEX or CAPEX changes.
            </div>
          )}

          {activeTab === 'opex' ? (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <label className="text-xs font-semibold text-[var(--muted)]">Month:</label>
                  <input
                    type="month"
                    value={selectedMonth}
                    onChange={(e) => setSelectedMonth(e.target.value)}
                    className="px-2.5 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                  {monthChips.slice(0, 5).map((m) => (
                    <button
                      key={m}
                      type="button"
                      onClick={() => setSelectedMonth(m)}
                      className={`px-2 py-1 rounded-md text-xs font-mono-num border cursor-pointer ${
                        selectedMonth === m
                          ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--accent)] font-semibold'
                          : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>

                {canEdit && previousMonthCandidate && (
                  <button
                    type="button"
                    onClick={copyFromPreviousMonth}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                    title={`Copy rental, electricity & SIM amounts from ${previousMonthCandidate[0]}`}
                  >
                    <Copy className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Copy from {previousMonthCandidate[0]}</span>
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 rounded-lg border border-[var(--line)] p-4 bg-[var(--field)]/35">
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    Place Rental (+ Electricity if combined) ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={cur.rent || ''}
                    onChange={(e) => patchCur({ rent: numField(e.target.value) })}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    Electricity / Utilities (if billed separately) ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={cur.electricity || ''}
                    onChange={(e) => patchCur({ electricity: numField(e.target.value) })}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    SIM Card / Internet / Telemetry ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={cur.telemetry || ''}
                    onChange={(e) => patchCur({ telemetry: numField(e.target.value) })}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    Restock Transport / Fuel ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={cur.restockTransport || ''}
                    onChange={(e) => patchCur({ restockTransport: numField(e.target.value) })}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">
                    Other Maintenance / Misc ({currency})
                  </label>
                  <input
                    type="number"
                    min={0}
                    step="0.01"
                    disabled={!canEdit}
                    value={cur.other || ''}
                    onChange={(e) => patchCur({ other: numField(e.target.value) })}
                    placeholder="0.00"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                  />
                </div>
                <div>
                  <label className="block text-[11px] text-[var(--muted)] mb-1">Notes (Optional)</label>
                  <input
                    type="text"
                    disabled={!canEdit}
                    value={cur.note || ''}
                    onChange={(e) => patchCur({ note: e.target.value })}
                    placeholder="e.g. Rental incl. elec + Maxis SIM"
                    className="w-full px-3 py-1.5 rounded-lg oh-field text-xs"
                  />
                </div>
                <div className="sm:col-span-2 pt-2 border-t border-[var(--line)] flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="text-[var(--muted)]">
                    Staff man-hours: <strong className="text-[var(--ink)]">{currency} 0.00</strong> (absorbed by existing staff)
                  </span>
                  <div className="flex items-center gap-2">
                    <span className="text-[var(--muted)]">OPEX for {selectedMonth}:</span>
                    <span className="font-bold font-mono-num text-sm">
                      {currency} {fmtMoney(curTotal)}
                    </span>
                  </div>
                </div>
              </div>

              {savedEntries.length > 0 && (
                <div className="space-y-2">
                  <div className="text-xs font-semibold text-[var(--muted)]">Recorded Monthly OPEX</div>
                  <div className="border border-[var(--line)] rounded-lg overflow-auto">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead className="bg-[var(--field)] text-[var(--muted)] text-left">
                        <tr>
                          <th className="py-1.5 px-3">Month</th>
                          <th className="py-1.5 px-3 text-right">Rent</th>
                          <th className="py-1.5 px-3 text-right">Electric</th>
                          <th className="py-1.5 px-3 text-right">SIM / Tech</th>
                          <th className="py-1.5 px-3 text-right">Transport</th>
                          <th className="py-1.5 px-3 text-right">Other</th>
                          <th className="py-1.5 px-3 text-right">Total OPEX</th>
                          {canEdit && <th className="py-1.5 px-2 text-right">Del</th>}
                        </tr>
                      </thead>
                      <tbody>
                        {savedEntries.map(([m, e]) => (
                          <tr
                            key={m}
                            onClick={() => setSelectedMonth(m)}
                            className={`border-t border-[var(--line)] cursor-pointer hover:bg-[var(--field)]/60 ${
                              m === selectedMonth ? 'bg-[var(--accent)]/10 font-semibold' : ''
                            }`}
                          >
                            <td className="py-1.5 px-3 font-mono-num">{m}</td>
                            <td className="py-1.5 px-3 text-right">{fmtMoney(e.rent)}</td>
                            <td className="py-1.5 px-3 text-right">{fmtMoney(e.electricity)}</td>
                            <td className="py-1.5 px-3 text-right">{fmtMoney(e.telemetry)}</td>
                            <td className="py-1.5 px-3 text-right">{fmtMoney(e.restockTransport)}</td>
                            <td className="py-1.5 px-3 text-right">{fmtMoney(e.other)}</td>
                            <td className="py-1.5 px-3 text-right font-semibold">
                              {fmtMoney(sumMonthlyExpense(e))}
                            </td>
                            {canEdit && (
                              <td className="py-1.5 px-2 text-right">
                                <button
                                  type="button"
                                  onClick={(ev) => {
                                    ev.stopPropagation();
                                    deleteOpexMonth(m);
                                  }}
                                  aria-label={`Remove ${m} OPEX`}
                                  className="text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                </div>
              )}
            </>
          ) : (
            <>
              {/* Live ROI Preview Banner */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 rounded-lg border border-[var(--line)] bg-[var(--field)]/45 p-3.5 text-xs">
                <div>
                  <div className="text-[11px] text-[var(--muted)]">Total CAPEX Invested</div>
                  <div className="text-base font-bold font-mono-num mt-0.5">
                    {currency} {fmtMoney(totalCapexDraft)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--muted)]">Cumulative Net Profit (Gross − OPEX)</div>
                  <div
                    className={`text-base font-bold font-mono-num mt-0.5 ${
                      cumulativeNetOpProfit >= 0 ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                    }`}
                  >
                    {currency} {fmtMoney(cumulativeNetOpProfit)}
                  </div>
                </div>
                <div>
                  <div className="text-[11px] text-[var(--muted)]">ROI Payback Preview</div>
                  <div className="text-base font-bold font-mono-num mt-0.5">
                    {totalCapexDraft > 0
                      ? `${previewRecoveredPct.toFixed(1)}% · ${currency} ${fmtMoney(previewRemainingRoi)} left`
                      : 'Add machine CAPEX below'}
                  </div>
                </div>
              </div>

              {/* Add One-Time CAPEX Item */}
              {canEdit && (
                <div className="rounded-lg border border-[var(--line)] p-4 bg-[var(--field)]/30 space-y-3">
                  <div className="text-xs font-semibold">
                    Add One-Time Capital Purchase (Machine Cost, Installation, Cashless Hardware, Site Deposit)
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                    <div>
                      <label className="block text-[11px] text-[var(--muted)] mb-1">Purchase Month</label>
                      <input
                        type="month"
                        value={capexMonth}
                        onChange={(e) => setCapexMonth(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--muted)] mb-1">Machine / Site</label>
                      <select
                        value={capexMachine}
                        onChange={(e) => setCapexMachine(e.target.value)}
                        className="w-full px-2.5 py-1.5 rounded-lg oh-field text-xs"
                      >
                        {machineOptions.map((m) => (
                          <option key={m} value={m}>
                            {m}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--muted)] mb-1">CAPEX Category</label>
                      <select
                        value={capexCategory}
                        onChange={(e) => setCapexCategory(e.target.value as CapexCategory)}
                        className="w-full px-2.5 py-1.5 rounded-lg oh-field text-xs"
                      >
                        {CAPEX_CATEGORIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--muted)] mb-1">Description</label>
                      <input
                        type="text"
                        value={capexDesc}
                        onChange={(e) => setCapexDesc(e.target.value)}
                        placeholder="e.g. Vending Machine Unit #1 (TCN-D720)"
                        className="w-full px-3 py-1.5 rounded-lg oh-field text-xs"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-[var(--muted)] mb-1">Amount ({currency})</label>
                      <input
                        type="number"
                        min={0}
                        step="0.01"
                        value={capexAmount}
                        onChange={(e) => setCapexAmount(e.target.value)}
                        placeholder="0.00"
                        className="w-full px-3 py-1.5 rounded-lg oh-field text-xs font-mono-num"
                      />
                    </div>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-[var(--muted)] mb-1">Note (Optional)</label>
                      <input
                        type="text"
                        value={capexNote}
                        onChange={(e) => setCapexNote(e.target.value)}
                        placeholder="e.g. Invoice / supplier / deposit refund terms"
                        className="w-full px-3 py-1.5 rounded-lg oh-field text-xs"
                      />
                    </div>
                    <div className="flex items-end">
                      <button
                        type="button"
                        onClick={addCapexItem}
                        className="w-full inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap"
                      >
                        <Plus className="w-3.5 h-3.5 text-[var(--accent)]" />
                        <span>Add CAPEX Item</span>
                      </button>
                    </div>
                  </div>
                </div>
              )}

              {/* CAPEX Items Ledger */}
              <div className="space-y-2">
                <div className="text-xs font-semibold text-[var(--muted)]">
                  Recorded Capital Investments ({draftCapex.length})
                </div>
                <div className="border border-[var(--line)] rounded-lg overflow-auto max-h-[260px]">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-[var(--field)] text-[var(--muted)] text-left">
                      <tr>
                        <th className="py-1.5 px-3">Month</th>
                        <th className="py-1.5 px-3">Machine</th>
                        <th className="py-1.5 px-3">Category</th>
                        <th className="py-1.5 px-3">Description</th>
                        <th className="py-1.5 px-3 text-right">Amount ({currency})</th>
                        {canEdit && <th className="py-1.5 px-2 text-right">Del</th>}
                      </tr>
                    </thead>
                    <tbody>
                      {draftCapex.length === 0 ? (
                        <tr>
                          <td colSpan={canEdit ? 6 : 5} className="py-6 text-center text-[var(--muted)]">
                            No machine or setup CAPEX recorded yet. Add your machine purchase cost above to track monthly ROI payback.
                          </td>
                        </tr>
                      ) : (
                        draftCapex.map((item) => (
                          <tr key={item.id} className="border-t border-[var(--line)] hover:bg-[var(--field)]/45">
                            <td className="py-1.5 px-3 font-mono-num">{item.month}</td>
                            <td className="py-1.5 px-3">{item.machine}</td>
                            <td className="py-1.5 px-3 text-[var(--muted)]">{item.category}</td>
                            <td className="py-1.5 px-3">
                              <div className="font-medium">{item.description}</div>
                              {item.note && (
                                <div className="text-[11px] text-[var(--muted)]">{item.note}</div>
                              )}
                            </td>
                            <td className="py-1.5 px-3 text-right">
                              {canEdit ? (
                                <input
                                  type="number"
                                  min={0}
                                  step="0.01"
                                  value={item.amount || ''}
                                  onChange={(e) => updateCapexAmount(item.id, e.target.value)}
                                  className="w-28 px-2 py-1 rounded oh-field text-right text-xs font-mono-num"
                                />
                              ) : (
                                <span className="font-semibold">{fmtMoney(item.amount)}</span>
                              )}
                            </td>
                            {canEdit && (
                              <td className="py-1.5 px-2 text-right">
                                <button
                                  type="button"
                                  onClick={() => removeCapexItem(item.id)}
                                  aria-label={`Delete ${item.description}`}
                                  className="text-[var(--muted)] hover:text-[var(--bad)] cursor-pointer"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </td>
                            )}
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </>
          )}

          {errMsg && <p className="text-xs text-[var(--bad)] font-medium">{errMsg}</p>}
        </div>

        <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--field)]/40 flex items-center justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
          >
            Cancel
          </button>
          {canEdit && (
            <button
              type="button"
              disabled={saving}
              onClick={handleSave}
              className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer disabled:opacity-50"
            >
              {saving ? 'Saving…' : 'Save OPEX & CAPEX'}
            </button>
          )}
        </div>
      </div>
    </div>
  );
};


