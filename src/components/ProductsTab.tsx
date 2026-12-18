import React, { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Archive,
  CheckCircle2,
  Download,
  Edit3,
  FileSpreadsheet,
  GitMerge,
  Layers,
  Maximize2,
  Minimize2,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  Upload,
  X,
} from 'lucide-react';
import type {
  CatalogProduct,
  CatalogProductInput,
  ProductCategoryGroup,
  ProductSubCategory,
  ReceiptRecord,
  ReportVendingPrefs,
  VendingWorkspaceData,
  WorkspaceArchiveRecord,
} from '../types/app';
import {
  ALL_SUBCATEGORIES_BY_GROUP,
  REPORT_CATEGORY_GROUPS,
  groupForSubCategory,
} from '../services/reportKpiLogic';
import {
  collectLegacyProductCandidates,
  collectUnlinkedVendingNames,
  computeLegacyMemoryCandidateKey,
  exportCatalogProductsXlsx,
  formatCatalogProductLabel,
  normCatalogText,
  normalizeCatalogSizeLabel,
  sanitizeProductInputClient,
  type LegacyImportCandidate,
} from '../services/productCatalogLogic';
import { CatalogProductPicker } from './CatalogProductPicker';
import { CatalogExcelImportModal } from './CatalogExcelImportModal';
import { loadMemory, saveMemory } from '../services/receiptLogic';
import {
  SortTh,
  cmpNum,
  cmpText,
  sortByState,
  toggleSortState,
  type SortState,
} from './TableSort';

interface ProductsTabProps {
  products: CatalogProduct[];
  receipts: ReceiptRecord[];
  archives: WorkspaceArchiveRecord[];
  vendingData: VendingWorkspaceData;
  reportPrefs: ReportVendingPrefs;
  dismissedLegacyKeys: string[];
  canManage: boolean;
  canExport?: boolean;
  onGuardExport?: () => boolean;
  onCreateProduct: (input: CatalogProductInput) => Promise<CatalogProduct>;
  onUpdateProduct: (
    id: number,
    input: CatalogProductInput,
  ) => Promise<CatalogProduct>;
  onDeleteProduct: (id: number, label: string) => Promise<void>;
  onBulkImportProducts: (
    items: CatalogProductInput[],
  ) => Promise<{ createdCount: number; updatedCount: number }>;
  onMergeProducts: (
    targetId: number,
    sourceIds: number[],
  ) => Promise<{ updatedReceiptsCount: number }>;
  onUpdateDismissedLegacyKeys: (
    keys: string[],
    detail?: string,
  ) => Promise<void>;
  onLearnCatalogAliases?: (
    updates: Array<{
      catalogProductId: number;
      supplierAliases?: string[];
      vendingAliases?: string[];
    }>,
  ) => Promise<void> | void;
  onLogData?: (
    action: string,
    detail: string,
    status?: 'SUCCESS' | 'WARNING',
  ) => void;
  onLogExport?: (action: string, detail: string) => void;
}

type ProductSortKey =
  | 'name'
  | 'sizeLabel'
  | 'brand'
  | 'category'
  | 'defaultPack'
  | 'barcode'
  | 'aliases'
  | 'active';

type ImportSortKey =
  | 'selected'
  | 'source'
  | 'name'
  | 'sizeLabel'
  | 'brand'
  | 'subCategory'
  | 'defaultPack'
  | 'barcode'
  | 'aliases';

type MergeSortKey =
  | 'selected'
  | 'match'
  | 'name'
  | 'sizeLabel'
  | 'brand'
  | 'subCategory'
  | 'aliases';

interface ProductFormState {
  id: number | null;
  name: string;
  sizeLabel: string;
  brand: string;
  categoryGroup: ProductCategoryGroup;
  subCategory: ProductSubCategory;
  defaultPackStr: string;
  barcode: string;
  supplierAliasesText: string;
  vendingAliasesText: string;
  active: boolean;
  notes: string;
}

const ALL_SUBCATEGORIES: ProductSubCategory[] = [
  ...ALL_SUBCATEGORIES_BY_GROUP.Drink,
  ...ALL_SUBCATEGORIES_BY_GROUP['Food & Snacks'],
  ...ALL_SUBCATEGORIES_BY_GROUP.Other,
];

function splitAliasesText(raw: string): string[] {
  return raw
    .split(/[\n,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function emptyFormState(): ProductFormState {
  return {
    id: null,
    name: '',
    sizeLabel: 'Standard',
    brand: '',
    categoryGroup: 'Drink',
    subCategory: ALL_SUBCATEGORIES_BY_GROUP.Drink[0],
    defaultPackStr: '',
    barcode: '',
    supplierAliasesText: '',
    vendingAliasesText: '',
    active: true,
    notes: '',
  };
}

function productToFormState(p: CatalogProduct): ProductFormState {
  return {
    id: p.id,
    name: p.name,
    sizeLabel: p.sizeLabel || 'Standard',
    brand: p.brand || '',
    categoryGroup: p.categoryGroup,
    subCategory: p.subCategory,
    defaultPackStr: p.defaultPack != null ? String(p.defaultPack) : '',
    barcode: p.barcode || '',
    supplierAliasesText: (p.supplierAliases || []).join(', '),
    vendingAliasesText: (p.vendingAliases || []).join(', '),
    active: p.active !== false,
    notes: p.notes || '',
  };
}

export const ProductsTab: React.FC<ProductsTabProps> = ({
  products,
  receipts,
  archives,
  vendingData,
  reportPrefs,
  dismissedLegacyKeys,
  canManage,
  canExport = true,
  onGuardExport,
  onCreateProduct,
  onUpdateProduct,
  onDeleteProduct,
  onBulkImportProducts,
  onMergeProducts,
  onUpdateDismissedLegacyKeys,
  onLearnCatalogAliases,
  onLogData,
  onLogExport,
}) => {
  const [exporting, setExporting] = useState(false);
  const [search, setSearch] = useState('');
  const [groupFilter, setGroupFilter] = useState<'all' | ProductCategoryGroup>(
    'all',
  );
  const [subFilter, setSubFilter] = useState<'all' | ProductSubCategory>('all');
  const [brandFilter, setBrandFilter] = useState<string>('all');
  const [statusFilter, setStatusFilter] = useState<'active' | 'archived' | 'all'>(
    'active',
  );
  const [sort, setSort] = useState<SortState<ProductSortKey> | null>({
    key: 'name',
    dir: 'asc',
  });

  const [statusMsg, setStatusMsg] = useState<{
    text: string;
    tone: 'ok' | 'bad';
  } | null>(null);

  // Add / Edit modal
  const [formModal, setFormModal] = useState<ProductFormState | null>(null);
  const [savingForm, setSavingForm] = useState(false);

  // Delete 2-step confirmation
  const [deleteArmedId, setDeleteArmedId] = useState<number | null>(null);

  // Merge duplicates modal
  const [mergeOpen, setMergeOpen] = useState(false);
  const [mergeTargetId, setMergeTargetId] = useState<number | ''>('');
  const [mergeSourceIds, setMergeSourceIds] = useState<number[]>([]);
  const [mergeSearch, setMergeSearch] = useState('');
  const [mergeOnlySimilar, setMergeOnlySimilar] = useState(false);
  const [mergeSort, setMergeSort] = useState<SortState<MergeSortKey> | null>({
    key: 'match',
    dir: 'desc',
  });
  const [merging, setMerging] = useState(false);

  // Review & Confirm Legacy Import Wizard
  const [importOpen, setImportOpen] = useState(false);
  const [excelImportOpen, setExcelImportOpen] = useState(false);
  const [importExpanded, setImportExpanded] = useState(false);
  const [importCandidates, setImportCandidates] = useState<
    LegacyImportCandidate[]
  >([]);
  const [importShowOnlyNew, setImportShowOnlyNew] = useState(true);
  const [importSearch, setImportSearch] = useState('');
  const [importSort, setImportSort] = useState<SortState<ImportSortKey> | null>({
    key: 'name',
    dir: 'asc',
  });
  const [importSortEpoch, setImportSortEpoch] = useState(0);
  const [clearMemoryAfterImport, setClearMemoryAfterImport] = useState(false);
  const [importing, setImporting] = useState(false);
  const [deletingLegacy, setDeletingLegacy] = useState(false);
  const [deleteSelectedArmed, setDeleteSelectedArmed] = useState(false);
  const [deleteLeftBehindArmed, setDeleteLeftBehindArmed] = useState(false);
  const [importOrigNames, setImportOrigNames] = useState<Record<string, string>>({});
  const [importModalNote, setImportModalNote] = useState<{
    text: string;
    tone: 'ok' | 'bad';
  } | null>(null);
  const [memoryEpoch, setMemoryEpoch] = useState(0);
  const [vendingBindOpen, setVendingBindOpen] = useState(false);
  const [vendingBindSearch, setVendingBindSearch] = useState('');
  const [vendingBindBusyKey, setVendingBindBusyKey] = useState<string | null>(null);

  const memorySnapshot = useMemo(() => {
    void memoryEpoch;
    return loadMemory();
  }, [memoryEpoch]);

  const legacySummary = useMemo(() => {
    const candidates = collectLegacyProductCandidates({
      existingProducts: products,
      memory: memorySnapshot,
      receipts,
      archives,
      vendingData,
      reportPrefs,
      dismissedKeys: dismissedLegacyKeys,
    });
    const newCount = candidates.filter((c) => !c.alreadyRegistered).length;
    return {
      candidates,
      totalCount: candidates.length,
      newCount,
      memoryCount: Object.keys(memorySnapshot || {}).length,
    };
  }, [
    products,
    memorySnapshot,
    receipts,
    archives,
    vendingData,
    reportPrefs,
    dismissedLegacyKeys,
  ]);

  const unlinkedVendingCandidates = useMemo(
    () =>
      collectUnlinkedVendingNames({
        existingProducts: products,
        sales: vendingData.sales || [],
        archives,
        mappings: vendingData.mappings || {},
      }),
    [products, vendingData.sales, vendingData.mappings, archives],
  );

  const visibleUnlinkedVending = useMemo(() => {
    const q = vendingBindSearch.trim().toLowerCase();
    if (!q) return unlinkedVendingCandidates;
    return unlinkedVendingCandidates.filter((c) =>
      `${c.name} ${c.sampleRaw} ${c.machines.join(' ')} ${c.legacyMappedTarget}`
        .toLowerCase()
        .includes(q),
    );
  }, [unlinkedVendingCandidates, vendingBindSearch]);

  const brandOptions = useMemo(() => {
    const set = new Set<string>();
    products.forEach((p) => {
      if (p.brand?.trim()) set.add(p.brand.trim());
    });
    return [...set].sort((a, b) => a.localeCompare(b));
  }, [products]);

  const kpis = useMemo(() => {
    let activeCount = 0;
    let archivedCount = 0;
    let drinkCount = 0;
    let foodCount = 0;
    let otherCount = 0;
    let missingPackOrSize = 0;
    for (const p of products) {
      if (p.active) {
        activeCount++;
        if (p.categoryGroup === 'Drink') drinkCount++;
        else if (p.categoryGroup === 'Food & Snacks') foodCount++;
        else otherCount++;
        if (
          p.defaultPack == null ||
          !p.sizeLabel ||
          p.sizeLabel.toLowerCase() === 'standard'
        ) {
          missingPackOrSize++;
        }
      } else {
        archivedCount++;
      }
    }
    return {
      total: products.length,
      activeCount,
      archivedCount,
      drinkCount,
      foodCount,
      otherCount,
      missingPackOrSize,
    };
  }, [products]);

  const availableSubOptions = useMemo(() => {
    if (groupFilter === 'all') return ALL_SUBCATEGORIES;
    return ALL_SUBCATEGORIES_BY_GROUP[groupFilter];
  }, [groupFilter]);

  const filteredProducts = useMemo(() => {
    const q = search.trim().toLowerCase();
    return products.filter((p) => {
      if (statusFilter === 'active' && !p.active) return false;
      if (statusFilter === 'archived' && p.active) return false;
      if (groupFilter !== 'all' && p.categoryGroup !== groupFilter) return false;
      if (subFilter !== 'all' && p.subCategory !== subFilter) return false;
      if (brandFilter !== 'all' && p.brand !== brandFilter) return false;
      if (!q) return true;
      const hay = [
        p.name,
        p.sizeLabel,
        p.brand,
        p.categoryGroup,
        p.subCategory,
        p.barcode,
        p.notes,
        ...(p.supplierAliases || []),
        ...(p.vendingAliases || []),
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [products, search, statusFilter, groupFilter, subFilter, brandFilter]);

  const sortedProducts = useMemo(
    () =>
      sortByState(filteredProducts, sort, {
        name: (a, b) => cmpText(a.name, b.name),
        sizeLabel: (a, b) => cmpText(a.sizeLabel, b.sizeLabel),
        brand: (a, b) => cmpText(a.brand, b.brand),
        category: (a, b) =>
          cmpText(a.categoryGroup, b.categoryGroup) ||
          cmpText(a.subCategory, b.subCategory),
        defaultPack: (a, b) => cmpNum(a.defaultPack, b.defaultPack),
        barcode: (a, b) => cmpText(a.barcode, b.barcode),
        aliases: (a, b) =>
          cmpNum(
            (a.supplierAliases?.length || 0) + (a.vendingAliases?.length || 0),
            (b.supplierAliases?.length || 0) + (b.vendingAliases?.length || 0),
          ),
        active: (a, b) => Number(b.active) - Number(a.active),
      }),
    [filteredProducts, sort],
  );

  const mergeCandidates = useMemo(() => {
    const targetIdNum = mergeTargetId !== '' ? Number(mergeTargetId) : null;
    const target =
      targetIdNum != null ? products.find((p) => p.id === targetIdNum) || null : null;
    const targetNormName = target ? normCatalogText(target.name) : '';
    const targetTokens = new Set(
      targetNormName.split(' ').filter((t) => t.length >= 2),
    );
    const targetBrand = target ? normCatalogText(target.brand || '') : '';
    const targetSize = target
      ? normalizeCatalogSizeLabel(target.sizeLabel).sizeKey
      : '';
    const selectedSet = new Set(mergeSourceIds);
    const q = mergeSearch.trim().toLowerCase();

    const rows = products
      .filter((p) => p.id !== targetIdNum)
      .map((p) => {
        let matchScore = 0;
        let matchLabel = '—';
        if (target) {
          const pNorm = normCatalogText(p.name);
          const pTokens = pNorm.split(' ').filter((t) => t.length >= 2);
          if (targetNormName && pNorm === targetNormName) {
            matchScore += 100;
          } else {
            for (const pt of pTokens) {
              if (targetTokens.has(pt)) {
                matchScore += 25;
              } else if (
                pt.length >= 3 &&
                [...targetTokens].some(
                  (tt) => tt.length >= 3 && (tt.includes(pt) || pt.includes(tt)),
                )
              ) {
                matchScore += 12;
              }
            }
          }
          if (targetBrand && normCatalogText(p.brand || '') === targetBrand) {
            matchScore += 10;
          }
          if (
            targetSize &&
            targetSize !== 'STANDARD' &&
            normalizeCatalogSizeLabel(p.sizeLabel).sizeKey === targetSize
          ) {
            matchScore += 15;
          }
          if (matchScore >= 100) matchLabel = 'Same name';
          else if (matchScore >= 25) matchLabel = 'Similar';
        }
        return {
          p,
          selected: selectedSet.has(p.id),
          matchScore,
          matchLabel,
          aliasCount:
            (p.supplierAliases?.length || 0) + (p.vendingAliases?.length || 0),
        };
      })
      .filter(({ p, matchScore, selected }) => {
        if (mergeOnlySimilar && target && matchScore < 25 && !selected) {
          return false;
        }
        if (!q) return true;
        const hay = [
          p.name,
          p.sizeLabel,
          p.brand,
          p.subCategory,
          p.categoryGroup,
          p.barcode,
          ...(p.supplierAliases || []),
          ...(p.vendingAliases || []),
        ]
          .join(' ')
          .toLowerCase();
        return hay.includes(q);
      });

    return sortByState(rows, mergeSort, {
      selected: (a, b) =>
        Number(b.selected) - Number(a.selected) ||
        cmpText(a.p.name, b.p.name),
      match: (a, b) =>
        cmpNum(a.matchScore, b.matchScore) ||
        cmpText(a.p.name, b.p.name) ||
        cmpText(a.p.sizeLabel, b.p.sizeLabel),
      name: (a, b) =>
        cmpText(a.p.name, b.p.name) || cmpText(a.p.sizeLabel, b.p.sizeLabel),
      sizeLabel: (a, b) =>
        cmpText(a.p.sizeLabel, b.p.sizeLabel) || cmpText(a.p.name, b.p.name),
      brand: (a, b) =>
        cmpText(a.p.brand, b.p.brand) || cmpText(a.p.name, b.p.name),
      subCategory: (a, b) =>
        cmpText(a.p.subCategory, b.p.subCategory) ||
        cmpText(a.p.name, b.p.name),
      aliases: (a, b) =>
        cmpNum(a.aliasCount, b.aliasCount) || cmpText(a.p.name, b.p.name),
    });
  }, [
    products,
    mergeTargetId,
    mergeSourceIds,
    mergeSearch,
    mergeOnlySimilar,
    mergeSort,
  ]);

  const openImportWizard = () => {
    const origMap: Record<string, string> = {};
    legacySummary.candidates.forEach((c) => {
      origMap[c.key] = c.name;
    });
    setImportOrigNames(origMap);
    setImportCandidates(
      legacySummary.candidates.map((c) => ({
        ...c,
        supplierAliases: [...c.supplierAliases],
        vendingAliases: [...c.vendingAliases],
        sources: [...c.sources],
      })),
    );
    setImportShowOnlyNew(legacySummary.newCount > 0);
    setImportSearch('');
    setImportSort({ key: 'name', dir: 'asc' });
    setImportSortEpoch((x) => x + 1);
    setImportExpanded(false);
    setClearMemoryAfterImport(false);
    setDeleteSelectedArmed(false);
    setDeleteLeftBehindArmed(false);
    setImportModalNote(null);
    setImportOpen(true);
  };

  const handleSaveForm = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!formModal || !canManage) return;
    if (!formModal.name.trim()) {
      setStatusMsg({ text: 'Product name is required.', tone: 'bad' });
      return;
    }

    const parsedPack = formModal.defaultPackStr.trim()
      ? Number(formModal.defaultPackStr.trim())
      : null;

    const payload = sanitizeProductInputClient({
      name: formModal.name,
      sizeLabel: formModal.sizeLabel,
      brand: formModal.brand,
      categoryGroup: formModal.categoryGroup,
      subCategory: formModal.subCategory,
      defaultPack: parsedPack,
      barcode: formModal.barcode,
      supplierAliases: splitAliasesText(formModal.supplierAliasesText),
      vendingAliases: splitAliasesText(formModal.vendingAliasesText),
      active: formModal.active,
      notes: formModal.notes,
    });

    setSavingForm(true);
    try {
      if (formModal.id != null) {
        const updated = await onUpdateProduct(formModal.id, payload);
        setStatusMsg({
          text: `Updated "${formatCatalogProductLabel(updated)}".`,
          tone: 'ok',
        });
      } else {
        const created = await onCreateProduct(payload);
        setStatusMsg({
          text: `Added "${formatCatalogProductLabel(created)}" to master catalog.`,
          tone: 'ok',
        });
      }
      setFormModal(null);
    } catch (err: unknown) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Failed to save product.',
        tone: 'bad',
      });
    } finally {
      setSavingForm(false);
    }
  };

  const handleToggleArchive = async (p: CatalogProduct) => {
    if (!canManage) return;
    try {
      const nextActive = !p.active;
      await onUpdateProduct(p.id, {
        name: p.name,
        sizeLabel: p.sizeLabel,
        brand: p.brand,
        categoryGroup: p.categoryGroup,
        subCategory: p.subCategory,
        defaultPack: p.defaultPack,
        barcode: p.barcode,
        supplierAliases: p.supplierAliases,
        vendingAliases: p.vendingAliases,
        active: nextActive,
        notes: p.notes,
      });
      setStatusMsg({
        text: `${nextActive ? 'Restored' : 'Archived'} "${formatCatalogProductLabel(p)}".`,
        tone: 'ok',
      });
    } catch (err: unknown) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Failed to update status.',
        tone: 'bad',
      });
    }
  };

  const handleConfirmDelete = async (p: CatalogProduct) => {
    if (!canManage) return;
    const label = formatCatalogProductLabel(p);
    if (deleteArmedId !== p.id) {
      setDeleteArmedId(p.id);
      window.setTimeout(
        () => setDeleteArmedId((cur) => (cur === p.id ? null : cur)),
        4000,
      );
      return;
    }
    setDeleteArmedId(null);
    try {
      await onDeleteProduct(p.id, label);
      setStatusMsg({ text: `Deleted "${label}".`, tone: 'ok' });
    } catch (err: unknown) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Failed to delete product.',
        tone: 'bad',
      });
    }
  };

  const handleConfirmImport = async () => {
    if (!canManage) return;
    const picked = importCandidates.filter((c) => c.selected && c.name.trim());
    if (!picked.length) return;
    const payload = picked.map((c) => {
      const origName = (importOrigNames[c.key] || '').trim();
      const renamedFromOrig =
        origName && normCatalogText(c.name) !== normCatalogText(origName);
      const supAliases = renamedFromOrig
        ? [...c.supplierAliases, origName]
        : c.supplierAliases;
      return sanitizeProductInputClient({
        name: c.name,
        sizeLabel: c.sizeLabel,
        brand: c.brand,
        categoryGroup: c.categoryGroup,
        subCategory: c.subCategory,
        defaultPack: c.defaultPack,
        barcode: c.barcode,
        supplierAliases: supAliases,
        vendingAliases: c.vendingAliases,
        active: true,
        notes: c.notes,
      });
    });

    setImporting(true);
    try {
      const res = await onBulkImportProducts(payload);
      if (clearMemoryAfterImport) {
        saveMemory({});
        setMemoryEpoch((x) => x + 1);
        onLogData?.(
          'Cleared legacy product memory',
          `Cleared ${legacySummary.memoryCount} legacy memory entry(s) after registering Master Product Catalog`,
          'WARNING',
        );
      }
      setImportOpen(false);
      setStatusMsg({
        text: `Catalog registration confirmed: ${res.createdCount} created, ${res.updatedCount} merged/updated.`,
        tone: 'ok',
      });
    } catch (err: unknown) {
      setStatusMsg({
        text:
          err instanceof Error
            ? err.message
            : 'Failed to register selected products.',
        tone: 'bad',
      });
    } finally {
      setImporting(false);
    }
  };

  const handleDeleteLegacyCandidates = async (
    targets: LegacyImportCandidate[],
  ) => {
    if (!canManage || targets.length === 0 || deletingLegacy) return;
    const targetKeySet = new Set(
      targets.map((t) => t.key.trim().toUpperCase()).filter(Boolean),
    );
    if (targetKeySet.size === 0) return;

    const targetSupAliasNorms = new Set<string>();
    targets.forEach((t) => {
      (t.supplierAliases || []).forEach((a) => {
        const nk = normCatalogText(a);
        if (nk) targetSupAliasNorms.add(nk);
      });
    });

    setDeletingLegacy(true);
    setDeleteSelectedArmed(false);
    setDeleteLeftBehindArmed(false);
    try {
      const nextDismissedSet = new Set(
        dismissedLegacyKeys.map((k) => k.trim().toUpperCase()).filter(Boolean),
      );
      targetKeySet.forEach((k) => nextDismissedSet.add(k));

      const detail =
        targets.length === 1
          ? `Removed legacy import candidate "${targets[0].name}"`
          : `Removed ${targets.length} legacy import candidates`;

      await onUpdateDismissedLegacyKeys([...nextDismissedSet], detail);

      // Also prune matching entries from local Product Memory (rc_memory)
      const curMem = loadMemory();
      const nextMem: typeof curMem = {};
      let removedMemCount = 0;
      for (const [mk, mv] of Object.entries(curMem)) {
        const computedKey = computeLegacyMemoryCandidateKey(mv);
        const matchesKey =
          computedKey != null && targetKeySet.has(computedKey.toUpperCase());
        const matchesAlias = targetSupAliasNorms.has(normCatalogText(mv.name));
        if (matchesKey || matchesAlias) {
          removedMemCount++;
        } else {
          nextMem[mk] = mv;
        }
      }
      if (removedMemCount > 0) {
        saveMemory(nextMem);
        setMemoryEpoch((x) => x + 1);
      }

      setImportCandidates((prev) =>
        prev.filter((c) => !targetKeySet.has(c.key.toUpperCase())),
      );

      const noteText =
        targets.length === 1
          ? `Deleted "${targets[0].name}" from legacy import${
              removedMemCount > 0 ? ' and Product memory' : ''
            }.`
          : `Deleted ${targets.length} left-behind item(s) from legacy import${
              removedMemCount > 0 ? ` (removed ${removedMemCount} Product memory entry(s))` : ''
            }.`;
      setImportModalNote({ text: noteText, tone: 'ok' });
      setStatusMsg({ text: noteText, tone: 'ok' });
    } catch (err: unknown) {
      setImportModalNote({
        text:
          err instanceof Error
            ? err.message
            : 'Failed to delete legacy import candidate(s).',
        tone: 'bad',
      });
    } finally {
      setDeletingLegacy(false);
    }
  };

  const handleRestoreDismissedLegacy = async () => {
    if (!canManage || dismissedLegacyKeys.length === 0 || deletingLegacy) return;
    setDeletingLegacy(true);
    try {
      await onUpdateDismissedLegacyKeys(
        [],
        `Restored ${dismissedLegacyKeys.length} dismissed legacy import item(s)`,
      );
      const restoredAll = collectLegacyProductCandidates({
        existingProducts: products,
        memory: loadMemory(),
        receipts,
        archives,
        vendingData,
        reportPrefs,
        dismissedKeys: [],
      });
      setImportCandidates((prev) => {
        const byKey = new Map(prev.map((c) => [c.key, c]));
        const next: LegacyImportCandidate[] = [];
        for (const r of restoredAll) {
          next.push(byKey.get(r.key) || r);
        }
        return next;
      });
      setImportOrigNames((prev) => {
        const next = { ...prev };
        restoredAll.forEach((r) => {
          if (!next[r.key]) next[r.key] = r.name;
        });
        return next;
      });
      setImportModalNote({
        text: 'Restored all previously dismissed legacy import candidates.',
        tone: 'ok',
      });
    } catch (err: unknown) {
      setImportModalNote({
        text:
          err instanceof Error
            ? err.message
            : 'Failed to restore dismissed legacy items.',
        tone: 'bad',
      });
    } finally {
      setDeletingLegacy(false);
    }
  };

  const handleExportExcel = async () => {
    if (exporting) return;
    if (onGuardExport && !onGuardExport()) return;
    if (!canExport) return;
    if (sortedProducts.length === 0) {
      setStatusMsg({
        text: 'No matching products to export. Clear or adjust filters first.',
        tone: 'bad',
      });
      return;
    }

    setExporting(true);
    try {
      const parts: string[] = [];
      if (statusFilter !== 'all') parts.push(statusFilter);
      if (groupFilter !== 'all') parts.push(groupFilter);
      if (subFilter !== 'all') parts.push(subFilter);
      if (brandFilter !== 'all') parts.push(`brand:${brandFilter}`);
      if (search.trim()) parts.push(`q:"${search.trim()}"`);
      const filterSummary = parts.length ? parts.join(', ') : '';

      const fn = await exportCatalogProductsXlsx(
        sortedProducts,
        products,
        filterSummary,
      );
      onLogExport?.(
        'Exported Master Product Catalog (.xlsx)',
        `${sortedProducts.length} product(s) exported to ${fn}`,
      );
      setStatusMsg({
        text: `Exported ${sortedProducts.length} product(s) to ${fn}.`,
        tone: 'ok',
      });
    } catch (err: unknown) {
      setStatusMsg({
        text:
          err instanceof Error
            ? err.message
            : 'Failed to export product catalog to Excel.',
        tone: 'bad',
      });
    } finally {
      setExporting(false);
    }
  };

  const handleConfirmMerge = async () => {
    if (!canManage || !mergeTargetId || mergeSourceIds.length === 0) return;
    setMerging(true);
    try {
      const res = await onMergeProducts(Number(mergeTargetId), mergeSourceIds);
      setMergeOpen(false);
      setMergeTargetId('');
      setMergeSourceIds([]);
      setStatusMsg({
        text: `Merged ${mergeSourceIds.length} duplicate product(s) and updated ${res.updatedReceiptsCount} receipt(s).`,
        tone: 'ok',
      });
    } catch (err: unknown) {
      setStatusMsg({
        text: err instanceof Error ? err.message : 'Failed to merge products.',
        tone: 'bad',
      });
    } finally {
      setMerging(false);
    }
  };

  const handleImportSort = (key: ImportSortKey, defaultDir: 'asc' | 'desc' = 'asc') => {
    setImportSort((cur) => toggleSortState(cur, key, defaultDir));
    setImportSortEpoch((x) => x + 1);
  };

  // Compute sorted key order on open / filter / header-sort clicks so inline edits do not jump mid-typing
  const orderedImportKeys = useMemo(() => {
    void importSortEpoch;
    const sorted = sortByState(importCandidates, importSort, {
      selected: (a, b) =>
        Number(b.selected) - Number(a.selected) || cmpText(a.name, b.name),
      source: (a, b) =>
        cmpText(a.sources.join(', '), b.sources.join(', ')) ||
        Number(a.alreadyRegistered) - Number(b.alreadyRegistered) ||
        cmpText(a.name, b.name),
      name: (a, b) =>
        cmpText(a.name, b.name) || cmpText(a.sizeLabel, b.sizeLabel),
      sizeLabel: (a, b) =>
        cmpText(a.sizeLabel, b.sizeLabel) || cmpText(a.name, b.name),
      brand: (a, b) => cmpText(a.brand, b.brand) || cmpText(a.name, b.name),
      subCategory: (a, b) =>
        cmpText(a.subCategory, b.subCategory) || cmpText(a.name, b.name),
      defaultPack: (a, b) =>
        cmpNum(a.defaultPack, b.defaultPack) || cmpText(a.name, b.name),
      barcode: (a, b) =>
        cmpText(a.barcode, b.barcode) || cmpText(a.name, b.name),
      aliases: (a, b) =>
        cmpNum(
          a.supplierAliases.length + a.vendingAliases.length,
          b.supplierAliases.length + b.vendingAliases.length,
        ) || cmpText(a.name, b.name),
    });
    return sorted.map((c) => c.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [importSort, importSortEpoch]);

  const visibleImportCandidates = useMemo(() => {
    const q = importSearch.trim().toLowerCase();
    const byKey = new Map(importCandidates.map((c) => [c.key, c]));
    const ordered: LegacyImportCandidate[] = [];
    const seen = new Set<string>();
    for (const k of orderedImportKeys) {
      const item = byKey.get(k);
      if (item) {
        ordered.push(item);
        seen.add(k);
      }
    }
    for (const c of importCandidates) {
      if (!seen.has(c.key)) ordered.push(c);
    }

    return ordered.filter((c) => {
      if (importShowOnlyNew && c.alreadyRegistered) return false;
      if (!q) return true;
      const hay = [
        c.name,
        c.sizeLabel,
        c.brand,
        c.subCategory,
        c.barcode,
        ...c.supplierAliases,
        ...c.vendingAliases,
        ...c.sources,
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [importCandidates, orderedImportKeys, importShowOnlyNew, importSearch]);

  const selectedImportCount = importCandidates.filter(
    (c) => c.selected && c.name.trim(),
  ).length;
  const unregisteredImportCandidates = importCandidates.filter(
    (c) => !c.alreadyRegistered,
  );

  return (
    <div className="max-w-[1280px] mx-auto px-4 sm:px-6 py-6 space-y-5">
      {/* Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1 className="font-display text-xl font-bold text-[var(--ink)] flex items-center gap-2">
            <Layers className="w-5 h-5 text-[var(--accent)]" />
            <span>Master Product Catalog</span>
          </h1>
          <p className="text-xs text-[var(--muted)] mt-1 max-w-3xl">
            Single source of truth for canonical product names, size/weight, brands, categories, and supplier or vending aliases. Select registered products during receipt insertion, itemized breakdown splits, vending matching, and stock adjustments; units per pack stay entered per receipt line.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={!canExport || sortedProducts.length === 0 || exporting}
            onClick={() => void handleExportExcel()}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer disabled:opacity-50"
            title={
              sortedProducts.length === 0
                ? 'No products in current filter to export'
                : `Export ${sortedProducts.length} shown product(s) to Excel (.xlsx)`
            }
          >
            <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
            <span>
              {exporting ? 'Exporting…' : `Export Excel (.xlsx)`}
            </span>
          </button>
          {canManage && (
            <>
              <button
                type="button"
                onClick={() => setExcelImportOpen(true)}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
                title="Import products from an Excel (.xlsx, .xlsm) or CSV spreadsheet"
              >
                <FileSpreadsheet className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>Import Excel</span>
              </button>
              <button
                type="button"
                onClick={openImportWizard}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
              >
                <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                <span>
                  Review & Confirm Import
                  {legacySummary.newCount > 0 ? ` (${legacySummary.newCount})` : ''}
                </span>
              </button>
              {unlinkedVendingCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    setVendingBindSearch('');
                    setVendingBindOpen(true);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
                >
                  <GitMerge className="w-3.5 h-3.5 text-[var(--warn)]" />
                  <span>Bind Vending Names ({unlinkedVendingCandidates.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => {
                  setMergeTargetId(products[0]?.id ?? '');
                  setMergeSourceIds([]);
                  setMergeSearch('');
                  setMergeOnlySimilar(false);
                  setMergeSort({ key: 'match', dir: 'desc' });
                  setMergeOpen(true);
                }}
                disabled={products.length < 2}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer disabled:opacity-50"
              >
                <GitMerge className="w-3.5 h-3.5" />
                <span>Merge Duplicates</span>
              </button>
              <button
                type="button"
                onClick={() => setFormModal(emptyFormState())}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add Product</span>
              </button>
            </>
          )}
        </div>
      </div>

      {!canManage && (
        <div className="oh-panel rounded-xl px-4 py-3 text-xs text-[var(--muted)] flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0" />
          <span>
            Catalog view is read-only for your role. You can search products here and select them in Receipts, Vending Sales, and Stock dropdowns; Managers or Admins handle creating, editing, merging, and importing master products.
          </span>
        </div>
      )}

      {/* First-time Legacy Registration Prompt */}
      {canManage && legacySummary.newCount > 0 && (
        <div className="rounded-xl border border-[var(--accent)]/40 bg-[var(--accent)]/8 px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-semibold text-[var(--ink)]">
                {legacySummary.newCount} unregistered product
                {legacySummary.newCount === 1 ? '' : 's'} detected from your
                existing Product Memory, Receipts, and Stock records
              </div>
              <div className="text-[var(--muted)] mt-0.5">
                Review sizes/weights, brands, and categories before confirming first-time registration into the Master Catalog.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={openImportWizard}
            className="px-3.5 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer shrink-0"
          >
            Review & Confirm Items
          </button>
        </div>
      )}

      {/* Unlinked Vending Machine Names Prompt */}
      {canManage && unlinkedVendingCandidates.length > 0 && (
        <div className="rounded-xl border border-[var(--warn)]/40 bg-[var(--warnbg)] px-4 py-3 flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-start gap-2.5">
            <AlertTriangle className="w-4 h-4 text-[var(--warn)] shrink-0 mt-0.5" />
            <div className="text-xs">
              <div className="font-semibold text-[var(--ink)]">
                {unlinkedVendingCandidates.length} vending machine product name
                {unlinkedVendingCandidates.length === 1 ? '' : 's'} not linked to Master Catalog
              </div>
              <div className="text-[var(--muted)] mt-0.5">
                Bind short machine slot names once as Vending Machine Aliases so Vending Sales, Stock deductions, and Reports standardize automatically every month.
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              setVendingBindSearch('');
              setVendingBindOpen(true);
            }}
            className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs font-semibold cursor-pointer shrink-0"
          >
            Link Machine Names
          </button>
        </div>
      )}

      {statusMsg && (
        <div
          role="status"
          className={`rounded-xl border px-4 py-2.5 text-xs flex items-center justify-between gap-3 ${
            statusMsg.tone === 'bad'
              ? 'border-[var(--bad)] bg-[var(--badbg)] text-[var(--bad)]'
              : 'border-[var(--ok)] bg-[var(--okbg)] text-[var(--ok)]'
          }`}
        >
          <span className="flex items-center gap-2">
            {statusMsg.tone === 'ok' ? (
              <CheckCircle2 className="w-4 h-4 shrink-0" />
            ) : (
              <AlertTriangle className="w-4 h-4 shrink-0" />
            )}
            <span>{statusMsg.text}</span>
          </span>
          <button
            type="button"
            onClick={() => setStatusMsg(null)}
            className="cursor-pointer opacity-75 hover:opacity-100"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3 tabular-nums">
        <div className="oh-panel rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">
            Catalog Products
          </div>
          <div className="text-2xl font-bold text-[var(--ink)] mt-0.5">
            {kpis.activeCount}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {kpis.archivedCount > 0
              ? `${kpis.archivedCount} archived · ${kpis.total} total`
              : 'Active canonical SKUs'}
          </div>
        </div>
        <div className="oh-panel rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">
            Beverages (Drink)
          </div>
          <div className="text-2xl font-bold text-[var(--ink)] mt-0.5">
            {kpis.drinkCount}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            Active drink products
          </div>
        </div>
        <div className="oh-panel rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">
            Food & Snacks
          </div>
          <div className="text-2xl font-bold text-[var(--ink)] mt-0.5">
            {kpis.foodCount}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {kpis.otherCount > 0
              ? `+ ${kpis.otherCount} Other / Uncategorized`
              : 'Active food & snack items'}
          </div>
        </div>
        <div className="oh-panel rounded-xl px-4 py-3">
          <div className="text-[11px] font-medium text-[var(--muted)]">
            Missing Size or Pack
          </div>
          <div
            className={`text-2xl font-bold mt-0.5 ${
              kpis.missingPackOrSize > 0
                ? 'text-[var(--warn)]'
                : 'text-[var(--ok)]'
            }`}
          >
            {kpis.missingPackOrSize}
          </div>
          <div className="text-[11px] text-[var(--muted)] mt-0.5">
            {kpis.missingPackOrSize === 0
              ? 'All active SKUs complete'
              : 'Standard size or no default pack'}
          </div>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="oh-panel rounded-xl overflow-hidden">
        <div className="p-3.5 border-b border-[var(--line)] flex flex-wrap items-center gap-2.5">
          <div className="relative flex-1 min-w-[220px]">
            <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder="Search name, size, brand, barcode, supplier/vending alias…"
              className="w-full pl-8 pr-3 py-1.5 rounded-lg oh-field text-xs"
            />
          </div>

          <select
            value={groupFilter}
            onChange={(e) => {
              const g = e.target.value as 'all' | ProductCategoryGroup;
              setGroupFilter(g);
              setSubFilter('all');
            }}
            aria-label="Filter by group"
            className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
          >
            <option value="all">All groups</option>
            {REPORT_CATEGORY_GROUPS.map((g) => (
              <option key={g} value={g}>
                {g}
              </option>
            ))}
          </select>

          <select
            value={subFilter}
            onChange={(e) =>
              setSubFilter(e.target.value as 'all' | ProductSubCategory)
            }
            aria-label="Filter by sub-category"
            className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
          >
            <option value="all">All sub-categories</option>
            {availableSubOptions.map((s) => (
              <option key={s} value={s}>
                {s}
              </option>
            ))}
          </select>

          <select
            value={brandFilter}
            onChange={(e) => setBrandFilter(e.target.value)}
            aria-label="Filter by brand"
            className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
          >
            <option value="all">All brands</option>
            {brandOptions.map((b) => (
              <option key={b} value={b}>
                {b}
              </option>
            ))}
          </select>

          <select
            value={statusFilter}
            onChange={(e) =>
              setStatusFilter(e.target.value as 'active' | 'archived' | 'all')
            }
            aria-label="Filter by status"
            className="px-2.5 py-1.5 rounded-lg oh-field text-xs"
          >
            <option value="active">Active</option>
            <option value="archived">Archived</option>
            <option value="all">All statuses</option>
          </select>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-xs border-collapse tabular-nums">
            <thead className="bg-[var(--accent2)] text-white text-left">
              <tr>
                <SortTh
                  label="Product Name"
                  colKey="name"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Size / Weight"
                  colKey="sizeLabel"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Brand"
                  colKey="brand"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Category"
                  colKey="category"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Default Pack"
                  colKey="defaultPack"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                  align="right"
                />
                <SortTh
                  label="Barcode"
                  colKey="barcode"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Aliases"
                  colKey="aliases"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                <SortTh
                  label="Status"
                  colKey="active"
                  sort={sort}
                  onSort={(k, d) => setSort((c) => toggleSortState(c, k, d))}
                />
                {canManage && <th className="py-2 px-3 text-right">Actions</th>}
              </tr>
            </thead>
            <tbody>
              {sortedProducts.length === 0 ? (
                <tr>
                  <td
                    colSpan={canManage ? 9 : 8}
                    className="py-10 px-4 text-center text-[var(--muted)]"
                  >
                    {products.length === 0 ? (
                      <div className="space-y-2">
                        <div>No master products registered yet.</div>
                        {canManage && (
                          <div className="flex flex-wrap items-center justify-center gap-2">
                            <button
                              type="button"
                              onClick={() => setExcelImportOpen(true)}
                              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg oh-btn-primary text-xs font-medium cursor-pointer"
                            >
                              <FileSpreadsheet className="w-3.5 h-3.5" />
                              <span>Import from Excel</span>
                            </button>
                            {legacySummary.totalCount > 0 && (
                              <button
                                type="button"
                                onClick={openImportWizard}
                                className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
                              >
                                Review & Confirm Import ({legacySummary.totalCount})
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => setFormModal(emptyFormState())}
                              className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
                            >
                              Add Product Manually
                            </button>
                          </div>
                        )}
                      </div>
                    ) : (
                      'No catalog products match the current filters.'
                    )}
                  </td>
                </tr>
              ) : (
                sortedProducts.map((p) => {
                  const sCount = p.supplierAliases?.length || 0;
                  const vCount = p.vendingAliases?.length || 0;
                  const aliasTitle = [
                    sCount > 0 ? `Supplier: ${p.supplierAliases.join(', ')}` : '',
                    vCount > 0 ? `Vending: ${p.vendingAliases.join(', ')}` : '',
                  ]
                    .filter(Boolean)
                    .join(' | ');
                  return (
                    <tr
                      key={p.id}
                      className="border-t border-[var(--line)] hover:bg-[var(--field)]/45"
                    >
                      <td className="py-2 px-3">
                        <div className="font-semibold text-[var(--ink)]">
                          {p.name}
                        </div>
                        {p.notes && (
                          <div className="text-[11px] text-[var(--muted)] truncate max-w-[240px]">
                            {p.notes}
                          </div>
                        )}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap text-[var(--ink)]">
                        {p.sizeLabel || 'Standard'}
                      </td>
                      <td className="py-2 px-3 text-[var(--ink)]">
                        {p.brand || (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3">
                        <div className="text-[var(--ink)]">
                          {p.subCategory}
                        </div>
                        <div className="text-[11px] text-[var(--muted)]">
                          {p.categoryGroup}
                        </div>
                      </td>
                      <td className="py-2 px-3 text-right">
                        {p.defaultPack != null ? (
                          p.defaultPack
                        ) : (
                          <span className="text-[var(--muted)]">—</span>
                        )}
                      </td>
                      <td className="py-2 px-3 font-mono-num text-[var(--muted)]">
                        {p.barcode || '—'}
                      </td>
                      <td
                        className="py-2 px-3 text-[var(--muted)] whitespace-nowrap"
                        title={aliasTitle || 'No aliases recorded'}
                      >
                        {sCount === 0 && vCount === 0
                          ? '—'
                          : `Sup ${sCount} · Vend ${vCount}`}
                      </td>
                      <td className="py-2 px-3 whitespace-nowrap">
                        <span
                          className={
                            p.active
                              ? 'font-semibold text-[var(--ok)]'
                              : 'text-[var(--muted)]'
                          }
                        >
                          {p.active ? 'Active' : 'Archived'}
                        </span>
                      </td>
                      {canManage && (
                        <td className="py-2 px-3 text-right whitespace-nowrap">
                          <div className="inline-flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => setFormModal(productToFormState(p))}
                              title="Edit product"
                              className="p-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleToggleArchive(p)}
                              title={p.active ? 'Archive product' : 'Restore product'}
                              className="p-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                            >
                              {p.active ? (
                                <Archive className="w-3.5 h-3.5" />
                              ) : (
                                <RotateCcw className="w-3.5 h-3.5" />
                              )}
                            </button>
                            <button
                              type="button"
                              onClick={() => handleConfirmDelete(p)}
                              title={
                                deleteArmedId === p.id
                                  ? 'Click again to delete permanently'
                                  : 'Delete product'
                              }
                              className={`px-2 py-1.5 rounded-lg text-xs cursor-pointer ${
                                deleteArmedId === p.id
                                  ? 'oh-btn-danger font-semibold'
                                  : 'oh-btn-alt text-[var(--bad)]'
                              }`}
                            >
                              {deleteArmedId === p.id ? (
                                'Confirm?'
                              ) : (
                                <Trash2 className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>

        <div className="px-4 py-2.5 border-t border-[var(--line)] text-[11px] text-[var(--muted)] flex flex-wrap items-center justify-between gap-2">
          <span>
            Showing {sortedProducts.length} of {products.length} catalog
            product(s)
          </span>
          {legacySummary.memoryCount > 0 && (
            <span>
              Legacy local Product Memory still has {legacySummary.memoryCount}{' '}
              entry(s)
            </span>
          )}
        </div>
      </div>

      {/* Add / Edit Product Modal */}
      {formModal && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={
            formModal.id != null ? 'Edit catalog product' : 'Add catalog product'
          }
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-4"
          onClick={() => !savingForm && setFormModal(null)}
        >
          <form
            onSubmit={handleSaveForm}
            onClick={(e) => e.stopPropagation()}
            className="oh-panel rounded-2xl w-full max-w-2xl max-h-[90vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-center justify-between gap-3">
              <div>
                <h2 className="font-display text-base font-semibold">
                  {formModal.id != null
                    ? 'Edit Catalog Product'
                    : 'Register New Master Product'}
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Canonical product details referenced across receipts, vending sales, stock, and reports.
                </p>
              </div>
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setFormModal(null)}
                className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-5 overflow-y-auto space-y-3.5 text-xs">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">
                    Canonical Product Name <span className="text-[var(--bad)]">*</span>
                  </label>
                  <input
                    required
                    value={formModal.name}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, name: e.target.value } : cur,
                      )
                    }
                    placeholder="e.g. Nescafe Original, Mamee Monster BBQ"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                </div>
                <div>
                  <label className="block font-semibold mb-1">
                    Size / Weight
                  </label>
                  <input
                    value={formModal.sizeLabel}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, sizeLabel: e.target.value } : cur,
                      )
                    }
                    placeholder="240ml, 60g, Standard"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                  <div className="text-[11px] text-[var(--muted)] mt-0.5">
                    Normalized: {normalizeCatalogSizeLabel(formModal.sizeLabel).sizeLabel}
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div>
                  <label className="block font-semibold mb-1">Brand</label>
                  <input
                    value={formModal.brand}
                    list="catalog-brand-suggestions"
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, brand: e.target.value } : cur,
                      )
                    }
                    placeholder="e.g. Nestle, F&N, Mamee"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                  <datalist id="catalog-brand-suggestions">
                    {brandOptions.map((b) => (
                      <option key={b} value={b} />
                    ))}
                  </datalist>
                </div>

                <div>
                  <label className="block font-semibold mb-1">
                    Default Units / Pack
                  </label>
                  <input
                    type="number"
                    min="1"
                    step="1"
                    value={formModal.defaultPackStr}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, defaultPackStr: e.target.value } : cur,
                      )
                    }
                    placeholder="Optional (e.g. 24)"
                    className="w-full px-3 py-1.5 rounded-lg oh-field tabular-nums"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">Barcode / SKU Code</label>
                  <input
                    value={formModal.barcode}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, barcode: e.target.value } : cur,
                      )
                    }
                    placeholder="Optional EAN/UPC"
                    className="w-full px-3 py-1.5 rounded-lg oh-field font-mono-num"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    Category Group
                  </label>
                  <select
                    value={formModal.categoryGroup}
                    onChange={(e) => {
                      const nextGroup = e.target.value as ProductCategoryGroup;
                      const subs = ALL_SUBCATEGORIES_BY_GROUP[nextGroup];
                      setFormModal((cur) =>
                        cur
                          ? {
                              ...cur,
                              categoryGroup: nextGroup,
                              subCategory: subs.includes(cur.subCategory)
                                ? cur.subCategory
                                : subs[0],
                            }
                          : cur,
                      );
                    }}
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  >
                    {REPORT_CATEGORY_GROUPS.map((g) => (
                      <option key={g} value={g}>
                        {g}
                      </option>
                    ))}
                  </select>
                </div>

                <div>
                  <label className="block font-semibold mb-1">
                    Sub-Category
                  </label>
                  <select
                    value={formModal.subCategory}
                    onChange={(e) => {
                      const nextSub = e.target.value as ProductSubCategory;
                      setFormModal((cur) =>
                        cur
                          ? {
                              ...cur,
                              subCategory: nextSub,
                              categoryGroup:
                                nextSub === 'Uncategorized'
                                  ? 'Other'
                                  : groupForSubCategory(nextSub),
                            }
                          : cur,
                      );
                    }}
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  >
                    {ALL_SUBCATEGORIES.map((s) => (
                      <option key={s} value={s}>
                        {s}
                      </option>
                    ))}
                  </select>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block font-semibold mb-1">
                    Supplier Receipt Aliases
                  </label>
                  <textarea
                    rows={3}
                    value={formModal.supplierAliasesText}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur
                          ? { ...cur, supplierAliasesText: e.target.value }
                          : cur,
                      )
                    }
                    placeholder="Comma or newline separated receipt names (e.g. NES ORI CAN 240ML)"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                </div>

                <div>
                  <label className="block font-semibold mb-1">
                    Vending Machine Aliases
                  </label>
                  <textarea
                    rows={3}
                    value={formModal.vendingAliasesText}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur
                          ? { ...cur, vendingAliasesText: e.target.value }
                          : cur,
                      )
                    }
                    placeholder="Comma or newline separated machine slot names (e.g. Nescafe Ori)"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                <div className="sm:col-span-2">
                  <label className="block font-semibold mb-1">Notes</label>
                  <input
                    value={formModal.notes}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, notes: e.target.value } : cur,
                      )
                    }
                    placeholder="Flavour, supplier packaging note…"
                    className="w-full px-3 py-1.5 rounded-lg oh-field"
                  />
                </div>
                <label className="inline-flex items-center gap-2 pt-5 cursor-pointer select-none">
                  <input
                    type="checkbox"
                    checked={formModal.active}
                    onChange={(e) =>
                      setFormModal((cur) =>
                        cur ? { ...cur, active: e.target.checked } : cur,
                      )
                    }
                  />
                  <span className="font-medium">Active in pickers</span>
                </label>
              </div>
            </div>

            <div className="px-5 py-3.5 border-t border-[var(--line)] bg-[var(--field)]/40 flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={savingForm}
                onClick={() => setFormModal(null)}
                className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={savingForm || !formModal.name.trim()}
                className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {savingForm
                  ? 'Saving…'
                  : formModal.id != null
                    ? 'Save Changes'
                    : 'Register Product'}
              </button>
            </div>
          </form>
        </div>
      )}

      {/* Review & Confirm Legacy Import Wizard */}
      {importOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Review and confirm legacy product import"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-2 sm:p-4"
          onClick={() => !importing && setImportOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className={`oh-panel rounded-2xl resize overflow-hidden min-w-[340px] sm:min-w-[680px] min-h-[420px] max-w-[98vw] max-h-[96vh] flex flex-col shadow-2xl ${
              importExpanded ? 'w-[98vw] h-[95vh]' : 'w-[min(95vw,1320px)] h-[88vh]'
            }`}
          >
            <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-start justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Review &amp; Confirm Legacy Product Import
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Verify names, weights/sizes (e.g. 240ml, 60g), brands, default pack, and categories before registering into the cloud catalog. Click any column header to sort, drag bottom-right corner to resize, or expand to full view.
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => setImportExpanded((v) => !v)}
                  title={importExpanded ? 'Restore default modal size' : 'Expand to fit screen'}
                  aria-label={importExpanded ? 'Restore default modal size' : 'Expand to fit screen'}
                  className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-1.5 rounded-lg hover:bg-[var(--field)]"
                >
                  {importExpanded ? (
                    <Minimize2 className="w-4 h-4" />
                  ) : (
                    <Maximize2 className="w-4 h-4" />
                  )}
                </button>
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setImportOpen(false)}
                  aria-label="Close modal"
                  className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-1.5 rounded-lg hover:bg-[var(--field)]"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            <div className="px-5 py-2.5 border-b border-[var(--line)] bg-[var(--field)]/40 flex flex-wrap items-center justify-between gap-2.5 text-xs shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="search"
                  value={importSearch}
                  onChange={(e) => setImportSearch(e.target.value)}
                  placeholder="Filter candidates…"
                  className="w-56 px-2.5 py-1 rounded-lg oh-field text-xs"
                />
                <label className="inline-flex items-center gap-1.5 cursor-pointer select-none whitespace-nowrap">
                  <input
                    type="checkbox"
                    checked={importShowOnlyNew}
                    onChange={(e) => setImportShowOnlyNew(e.target.checked)}
                  />
                  <span>Show new only ({legacySummary.newCount})</span>
                </label>
                <span className="text-[11px] text-[var(--muted)] tabular-nums whitespace-nowrap">
                  {visibleImportCandidates.length} shown
                </span>
                {dismissedLegacyKeys.length > 0 && (
                  <button
                    type="button"
                    disabled={deletingLegacy || importing}
                    onClick={() => void handleRestoreDismissedLegacy()}
                    className="px-2 py-1 rounded-lg oh-btn-alt text-[11px] cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                  >
                    Restore dismissed ({dismissedLegacyKeys.length})
                  </button>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  disabled={importing || deletingLegacy}
                  onClick={() =>
                    setImportCandidates((prev) =>
                      prev.map((c) =>
                        !c.alreadyRegistered ? { ...c, selected: true } : c,
                      ),
                    )
                  }
                  className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Select all new
                </button>
                <button
                  type="button"
                  disabled={importing || deletingLegacy}
                  onClick={() =>
                    setImportCandidates((prev) =>
                      prev.map((c) => ({ ...c, selected: false })),
                    )
                  }
                  className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50"
                >
                  Deselect all
                </button>
                {selectedImportCount > 0 && (
                  <button
                    type="button"
                    disabled={importing || deletingLegacy}
                    onClick={() => {
                      const pickedToDelete = importCandidates.filter(
                        (c) => c.selected,
                      );
                      if (!deleteSelectedArmed) {
                        setDeleteSelectedArmed(true);
                        setDeleteLeftBehindArmed(false);
                        window.setTimeout(
                          () => setDeleteSelectedArmed(false),
                          4000,
                        );
                        return;
                      }
                      void handleDeleteLegacyCandidates(pickedToDelete);
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      deleteSelectedArmed
                        ? 'oh-btn-danger font-semibold'
                        : 'oh-btn-alt text-[var(--bad)]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deleteSelectedArmed
                        ? `Confirm delete (${selectedImportCount})?`
                        : `Delete selected (${selectedImportCount})`}
                    </span>
                  </button>
                )}
                {unregisteredImportCandidates.length > 0 && (
                  <button
                    type="button"
                    disabled={importing || deletingLegacy}
                    onClick={() => {
                      if (!deleteLeftBehindArmed) {
                        setDeleteLeftBehindArmed(true);
                        setDeleteSelectedArmed(false);
                        window.setTimeout(
                          () => setDeleteLeftBehindArmed(false),
                          4000,
                        );
                        return;
                      }
                      void handleDeleteLegacyCandidates(
                        unregisteredImportCandidates,
                      );
                    }}
                    className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-lg text-xs cursor-pointer whitespace-nowrap shrink-0 disabled:opacity-50 ${
                      deleteLeftBehindArmed
                        ? 'oh-btn-danger font-semibold'
                        : 'oh-btn-alt text-[var(--bad)]'
                    }`}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>
                      {deleteLeftBehindArmed
                        ? `Confirm delete all (${unregisteredImportCandidates.length})?`
                        : `Delete all left behind (${unregisteredImportCandidates.length})`}
                    </span>
                  </button>
                )}
              </div>
            </div>

            {importModalNote && (
              <div
                role="status"
                className={`mx-4 mt-3 rounded-xl border px-3.5 py-2 text-xs flex items-center justify-between gap-2 shrink-0 ${
                  importModalNote.tone === 'bad'
                    ? 'border-[var(--bad)] bg-[var(--badbg)] text-[var(--bad)]'
                    : 'border-[var(--ok)] bg-[var(--okbg)] text-[var(--ok)]'
                }`}
              >
                <span>{importModalNote.text}</span>
                <button
                  type="button"
                  onClick={() => setImportModalNote(null)}
                  className="cursor-pointer opacity-75 hover:opacity-100"
                  aria-label="Dismiss note"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              </div>
            )}

            <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col">
              {visibleImportCandidates.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-12 text-center text-xs text-[var(--muted)] border border-[var(--line)] rounded-xl">
                  {importCandidates.length === 0
                    ? 'No legacy product candidates remaining in Product memory, Receipts, Vending, or Stock.'
                    : 'All candidates in this filter are already registered. Uncheck "Show new only" to inspect existing matches.'}
                </div>
              ) : (
                <div className="flex-1 min-h-0 border border-[var(--line)] rounded-xl overflow-auto">
                  <table className="w-full min-w-[1120px] text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 z-10 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh
                          label="Pick"
                          colKey="selected"
                          sort={importSort}
                          onSort={handleImportSort}
                          align="center"
                          className="py-2 px-2 w-12"
                        />
                        <SortTh
                          label="Source"
                          colKey="source"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[125px]"
                        />
                        <SortTh
                          label="Canonical Name"
                          colKey="name"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[180px]"
                        />
                        <SortTh
                          label="Size / Weight"
                          colKey="sizeLabel"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[100px]"
                        />
                        <SortTh
                          label="Brand"
                          colKey="brand"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[110px]"
                        />
                        <SortTh
                          label="Sub-Category"
                          colKey="subCategory"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[175px]"
                        />
                        <SortTh
                          label="Pack"
                          colKey="defaultPack"
                          sort={importSort}
                          onSort={handleImportSort}
                          defaultDir="desc"
                          align="right"
                          className="py-2 px-2.5 w-20"
                        />
                        <SortTh
                          label="Barcode"
                          colKey="barcode"
                          sort={importSort}
                          onSort={handleImportSort}
                          className="py-2 px-2.5 min-w-[115px]"
                        />
                        <SortTh
                          label="Aliases (Sup / Vend)"
                          colKey="aliases"
                          sort={importSort}
                          onSort={handleImportSort}
                          defaultDir="desc"
                          className="py-2 px-2.5 min-w-[180px]"
                        />
                        <th className="py-2 px-2 w-14 text-center whitespace-nowrap">
                          Delete
                        </th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleImportCandidates.map((cand) => {
                        const updateCand = (
                          patch: Partial<LegacyImportCandidate>,
                        ) => {
                          setImportCandidates((prev) =>
                            prev.map((x) =>
                              x.key === cand.key ? { ...x, ...patch } : x,
                            ),
                          );
                        };
                        return (
                          <tr
                            key={cand.key}
                            className={`border-t border-[var(--line)] ${
                              cand.alreadyRegistered ? 'bg-[var(--field)]/45' : ''
                            }`}
                          >
                            <td className="p-2 text-center">
                              <input
                                type="checkbox"
                                checked={cand.selected}
                                onChange={(e) =>
                                  updateCand({ selected: e.target.checked })
                                }
                              />
                            </td>
                            <td className="p-2 whitespace-nowrap">
                              <div className="text-[11px] text-[var(--muted)]">
                                {cand.sources.join(', ')}
                              </div>
                              {cand.alreadyRegistered && (
                                <div className="text-[10px] font-semibold text-[var(--ok)]">
                                  Already registered
                                </div>
                              )}
                            </td>
                            <td className="p-1.5">
                              <input
                                value={cand.name}
                                onChange={(e) =>
                                  updateCand({ name: e.target.value })
                                }
                                className="w-full min-w-[165px] px-2 py-1 rounded oh-field text-xs font-medium"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                value={cand.sizeLabel}
                                onChange={(e) =>
                                  updateCand({ sizeLabel: e.target.value })
                                }
                                placeholder="240ml, 60g"
                                className="w-full min-w-[88px] px-2 py-1 rounded oh-field text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                value={cand.brand}
                                onChange={(e) =>
                                  updateCand({ brand: e.target.value })
                                }
                                placeholder="Brand"
                                className="w-full min-w-[96px] px-2 py-1 rounded oh-field text-xs"
                              />
                            </td>
                            <td className="p-1.5">
                              <select
                                value={cand.subCategory}
                                onChange={(e) => {
                                  const sub = e.target.value as ProductSubCategory;
                                  updateCand({
                                    subCategory: sub,
                                    categoryGroup:
                                      sub === 'Uncategorized'
                                        ? 'Other'
                                        : groupForSubCategory(sub),
                                  });
                                }}
                                className="w-full min-w-[165px] px-2 py-1 rounded oh-field text-xs"
                              >
                                {ALL_SUBCATEGORIES.map((s) => (
                                  <option key={s} value={s}>
                                    {s}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="p-1.5">
                              <input
                                type="number"
                                min="1"
                                step="1"
                                value={cand.defaultPack ?? ''}
                                onChange={(e) => {
                                  const v = parseInt(e.target.value, 10);
                                  updateCand({
                                    defaultPack:
                                      Number.isFinite(v) && v > 0 ? v : null,
                                  });
                                }}
                                placeholder="—"
                                className="w-full min-w-[64px] px-2 py-1 rounded oh-field text-xs text-right"
                              />
                            </td>
                            <td className="p-1.5">
                              <input
                                value={cand.barcode}
                                onChange={(e) =>
                                  updateCand({ barcode: e.target.value })
                                }
                                placeholder="Barcode"
                                className="w-full min-w-[104px] px-2 py-1 rounded oh-field text-xs font-mono-num"
                              />
                            </td>
                            <td className="p-1.5 text-[11px] text-[var(--muted)] max-w-[240px]">
                              {cand.supplierAliases.length > 0 && (
                                <div className="truncate" title={cand.supplierAliases.join(', ')}>
                                  Sup: {cand.supplierAliases.join(', ')}
                                </div>
                              )}
                              {cand.vendingAliases.length > 0 && (
                                <div className="truncate" title={cand.vendingAliases.join(', ')}>
                                  Vend: {cand.vendingAliases.join(', ')}
                                </div>
                              )}
                              {cand.supplierAliases.length === 0 &&
                                cand.vendingAliases.length === 0 &&
                                '—'}
                            </td>
                            <td className="p-1.5 text-center">
                              <button
                                type="button"
                                disabled={importing || deletingLegacy}
                                onClick={() =>
                                  void handleDeleteLegacyCandidates([cand])
                                }
                                title="Delete left-behind item from legacy import & memory (does not delete historical receipts or registered catalog products)"
                                aria-label={`Delete ${cand.name} from legacy import`}
                                className="p-1.5 rounded-lg oh-btn-alt text-[var(--bad)] hover:bg-[var(--badbg)] cursor-pointer disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 pr-7 border-t border-[var(--line)] bg-[var(--field)]/40 flex flex-wrap items-center justify-between gap-3 text-xs shrink-0">
              <label className="inline-flex items-center gap-2 cursor-pointer select-none text-[var(--muted)]">
                <input
                  type="checkbox"
                  checked={clearMemoryAfterImport}
                  disabled={legacySummary.memoryCount === 0}
                  onChange={(e) =>
                    setClearMemoryAfterImport(e.target.checked)
                  }
                />
                <span>
                  Clear legacy Product memory list after registering ({legacySummary.memoryCount} item(s))
                </span>
              </label>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={importing}
                  onClick={() => setImportOpen(false)}
                  className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  disabled={importing || selectedImportCount === 0}
                  onClick={handleConfirmImport}
                  className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                >
                  {importing
                    ? 'Registering…'
                    : `Confirm & Register (${selectedImportCount})`}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Merge Duplicates Modal */}
      {mergeOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Merge duplicate catalog products"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-2 sm:p-4"
          onClick={() => !merging && setMergeOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="oh-panel rounded-2xl resize overflow-hidden min-w-[340px] sm:min-w-[640px] min-h-[420px] max-w-[98vw] max-h-[96vh] w-[min(95vw,960px)] h-[86vh] flex flex-col shadow-2xl"
          >
            <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Merge Duplicate Products
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Consolidates aliases, relinks supplier receipts and vending mappings in cloud storage, and removes the redundant rows.
                </p>
              </div>
              <button
                type="button"
                disabled={merging}
                onClick={() => setMergeOpen(false)}
                aria-label="Close modal"
                className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-3 border-b border-[var(--line)] bg-[var(--field)]/30 space-y-2.5 text-xs shrink-0">
              <div className="grid grid-cols-1 md:grid-cols-[1fr_auto] gap-3 items-end">
                <div>
                  <label className="block font-semibold mb-1">
                    Keep Target Canonical Product
                  </label>
                  <CatalogProductPicker
                    products={products}
                    includeInactive
                    selectedId={mergeTargetId !== '' ? Number(mergeTargetId) : null}
                    allowClear={false}
                    placeholder="Search & choose target product…"
                    onSelect={(prod) => {
                      if (!prod) return;
                      setMergeTargetId(prod.id);
                      setMergeSourceIds((prev) =>
                        prev.filter((x) => x !== prod.id),
                      );
                    }}
                  />
                </div>
                <div className="text-[11px] text-[var(--muted)] tabular-nums">
                  {mergeCandidates.length} shown · {mergeSourceIds.length} selected to merge
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="search"
                    value={mergeSearch}
                    onChange={(e) => setMergeSearch(e.target.value)}
                    placeholder="Search duplicates by name, size, brand, alias…"
                    className="w-64 px-2.5 py-1 rounded-lg oh-field text-xs"
                  />
                  <label className="inline-flex items-center gap-1.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      checked={mergeOnlySimilar}
                      disabled={mergeTargetId === ''}
                      onChange={(e) => setMergeOnlySimilar(e.target.checked)}
                    />
                    <span>Similar to target only</span>
                  </label>
                </div>

                {mergeSourceIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setMergeSourceIds([])}
                    className="px-2.5 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer"
                  >
                    Clear selection ({mergeSourceIds.length})
                  </button>
                )}
              </div>
            </div>

            <div className="flex-1 min-h-0 p-3 sm:p-4 flex flex-col">
              {mergeCandidates.length === 0 ? (
                <div className="flex-1 flex items-center justify-center py-10 text-center text-xs text-[var(--muted)] border border-[var(--line)] rounded-xl">
                  {mergeOnlySimilar
                    ? 'No products closely match the selected target name. Uncheck "Similar to target only" or search manually.'
                    : 'No duplicate candidate products match your search.'}
                </div>
              ) : (
                <div className="flex-1 min-h-0 border border-[var(--line)] rounded-xl overflow-auto">
                  <table className="w-full min-w-[680px] text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 z-10 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh
                          label="Pick"
                          colKey="selected"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          defaultDir="desc"
                          align="center"
                          className="py-2 px-2 w-12"
                        />
                        <SortTh
                          label="Match"
                          colKey="match"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          defaultDir="desc"
                          className="py-2 px-2.5 w-24"
                        />
                        <SortTh
                          label="Product Name"
                          colKey="name"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          className="py-2 px-2.5"
                        />
                        <SortTh
                          label="Size / Weight"
                          colKey="sizeLabel"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          className="py-2 px-2.5"
                        />
                        <SortTh
                          label="Brand"
                          colKey="brand"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          className="py-2 px-2.5"
                        />
                        <SortTh
                          label="Sub-Category"
                          colKey="subCategory"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          className="py-2 px-2.5"
                        />
                        <SortTh
                          label="Aliases"
                          colKey="aliases"
                          sort={mergeSort}
                          onSort={(k, d) =>
                            setMergeSort((c) => toggleSortState(c, k, d))
                          }
                          defaultDir="desc"
                          align="right"
                          className="py-2 px-2.5 w-20"
                        />
                      </tr>
                    </thead>
                    <tbody>
                      {mergeCandidates.map(({ p, selected, matchLabel, aliasCount }) => {
                        const toggleRow = () => {
                          setMergeSourceIds((prev) =>
                            prev.includes(p.id)
                              ? prev.filter((x) => x !== p.id)
                              : [...prev, p.id],
                          );
                        };
                        return (
                          <tr
                            key={p.id}
                            onClick={toggleRow}
                            className={`border-t border-[var(--line)] cursor-pointer hover:bg-[var(--field)]/55 ${
                              selected ? 'bg-[var(--accent)]/10' : ''
                            }`}
                          >
                            <td
                              className="py-2 px-2 text-center"
                              onClick={(e) => e.stopPropagation()}
                            >
                              <input
                                type="checkbox"
                                checked={selected}
                                aria-label={`Select ${formatCatalogProductLabel(p)}`}
                                onChange={toggleRow}
                              />
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              <span
                                className={
                                  matchLabel === 'Same name'
                                    ? 'font-semibold text-[var(--warn)]'
                                    : matchLabel === 'Similar'
                                      ? 'font-medium text-[var(--accent)]'
                                      : 'text-[var(--muted)]'
                                }
                              >
                                {matchLabel}
                              </span>
                            </td>
                            <td className="py-2 px-2.5 font-medium text-[var(--ink)]">
                              <div>{p.name}</div>
                              {!p.active && (
                                <div className="text-[10px] text-[var(--muted)]">
                                  Archived
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-2.5 whitespace-nowrap">
                              {p.sizeLabel || 'Standard'}
                            </td>
                            <td className="py-2 px-2.5 text-[var(--muted)]">
                              {p.brand || '—'}
                            </td>
                            <td className="py-2 px-2.5 text-[var(--muted)]">
                              {p.subCategory}
                            </td>
                            <td className="py-2 px-2.5 text-right text-[var(--muted)]">
                              {aliasCount}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-3.5 pr-7 border-t border-[var(--line)] bg-[var(--field)]/40 flex items-center justify-end gap-2 shrink-0">
              <button
                type="button"
                disabled={merging}
                onClick={() => setMergeOpen(false)}
                className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  merging || !mergeTargetId || mergeSourceIds.length === 0
                }
                onClick={handleConfirmMerge}
                className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
              >
                {merging
                  ? 'Merging…'
                  : `Merge ${mergeSourceIds.length} Product(s)`}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Unlinked Vending Machine Names Binder Modal */}
      {vendingBindOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label="Bind unlinked vending machine names"
          className="fixed inset-0 z-50 bg-black/55 flex items-center justify-center p-3 sm:p-4"
          onClick={() => !vendingBindBusyKey && setVendingBindOpen(false)}
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="oh-panel rounded-2xl w-[min(95vw,980px)] max-h-[88vh] flex flex-col shadow-2xl overflow-hidden"
          >
            <div className="px-5 py-4 border-b border-[var(--line)] flex items-start justify-between gap-3 shrink-0">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Bind Vending Machine Names to Master Catalog
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Pick the canonical catalog product for each short machine name. Saved aliases automatically bind Vending Sales, Stock deductions, and Reports across all months.
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(vendingBindBusyKey)}
                onClick={() => setVendingBindOpen(false)}
                aria-label="Close modal"
                className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer p-1"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="px-5 py-2.5 border-b border-[var(--line)] bg-[var(--field)]/40 flex flex-wrap items-center justify-between gap-2 text-xs shrink-0">
              <input
                type="search"
                value={vendingBindSearch}
                onChange={(e) => setVendingBindSearch(e.target.value)}
                placeholder="Filter unlinked machine names…"
                className="w-64 px-2.5 py-1 rounded-lg oh-field text-xs"
              />
              <span className="text-[11px] text-[var(--muted)] tabular-nums">
                {visibleUnlinkedVending.length} unlinked name(s)
              </span>
            </div>

            <div className="flex-1 min-h-0 p-4 overflow-auto">
              {visibleUnlinkedVending.length === 0 ? (
                <div className="py-12 text-center text-xs text-[var(--muted)] border border-[var(--line)] rounded-xl">
                  {unlinkedVendingCandidates.length === 0
                    ? 'All vending machine product names are linked to Master Catalog products.'
                    : 'No unlinked machine names match your search.'}
                </div>
              ) : (
                <div className="border border-[var(--line)] rounded-xl overflow-x-auto">
                  <table className="w-full min-w-[700px] text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 z-10 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <th className="py-2 px-3">Machine Name (CSV)</th>
                        <th className="py-2 px-3">Machines</th>
                        <th className="py-2 px-3 text-right">Units Sold</th>
                        <th className="py-2 px-3 min-w-[290px]">Link to Master Product</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleUnlinkedVending.map((cand) => {
                        const busy = vendingBindBusyKey === cand.normKey;
                        return (
                          <tr
                            key={cand.normKey}
                            className="border-t border-[var(--line)] hover:bg-[var(--field)]/40"
                          >
                            <td className="py-2 px-3">
                              <div className="font-semibold text-[var(--ink)]">
                                {cand.name}
                              </div>
                              {cand.sampleRaw && cand.sampleRaw !== cand.name && (
                                <div className="text-[11px] text-[var(--muted)]">
                                  Raw: {cand.sampleRaw}
                                </div>
                              )}
                              {cand.legacyMappedTarget && (
                                <div className="text-[11px] text-[var(--muted)]">
                                  Legacy map: {cand.legacyMappedTarget}
                                </div>
                              )}
                            </td>
                            <td className="py-2 px-3 text-[var(--muted)]">
                              {cand.machines.length > 0 ? cand.machines.join(', ') : '—'}
                            </td>
                            <td className="py-2 px-3 text-right font-semibold">
                              {cand.unitsSold}
                            </td>
                            <td className="py-1.5 px-3">
                              <CatalogProductPicker
                                products={products}
                                selectedId={null}
                                queryHint={cand.name}
                                placeholder="Pick catalog product to bind…"
                                allowClear={false}
                                compact
                                disabled={busy}
                                onSelect={async (prod) => {
                                  if (!prod || !onLearnCatalogAliases) return;
                                  setVendingBindBusyKey(cand.normKey);
                                  try {
                                    await onLearnCatalogAliases([
                                      {
                                        catalogProductId: prod.id,
                                        vendingAliases: [cand.name],
                                      },
                                    ]);
                                    setStatusMsg({
                                      text: `Bound machine name "${cand.name}" to "${formatCatalogProductLabel(prod)}".`,
                                      tone: 'ok',
                                    });
                                  } finally {
                                    setVendingBindBusyKey(null);
                                  }
                                }}
                                onQuickCreate={(seed) => {
                                  setVendingBindOpen(false);
                                  setFormModal({
                                    ...emptyFormState(),
                                    name: (seed || cand.name).trim(),
                                    vendingAliasesText: cand.name,
                                  });
                                }}
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </div>

            <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--field)]/40 flex items-center justify-end shrink-0">
              <button
                type="button"
                disabled={Boolean(vendingBindBusyKey)}
                onClick={() => setVendingBindOpen(false)}
                className="px-4 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
              >
                Done
              </button>
            </div>
          </div>
        </div>
      )}

      <CatalogExcelImportModal
        open={excelImportOpen}
        onClose={() => setExcelImportOpen(false)}
        existingProducts={products}
        reportPrefs={reportPrefs}
        canManage={canManage}
        onBulkImportProducts={onBulkImportProducts}
        onLogData={onLogData}
        onImportComplete={({ createdCount, updatedCount, fileName }) => {
          setExcelImportOpen(false);
          setStatusMsg({
            text: `Imported "${fileName}": ${createdCount} created, ${updatedCount} merged/updated.`,
            tone: 'ok',
          });
        }}
      />
    </div>
  );
};


