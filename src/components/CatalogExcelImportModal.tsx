import React, { useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  Maximize2,
  Minimize2,
  Search,
  Upload,
  X,
} from 'lucide-react';
import type {
  CatalogProduct,
  CatalogProductInput,
  ProductCategoryGroup,
  ProductSubCategory,
  ReportVendingPrefs,
} from '../types/app';
import {
  ALL_SUBCATEGORIES_BY_GROUP,
  REPORT_CATEGORY_GROUPS,
  groupForSubCategory,
} from '../services/reportKpiLogic';
import {
  downloadCatalogTemplateXlsx,
  parseCatalogSpreadsheetFile,
  sanitizeProductInputClient,
  type ExcelCatalogImportRow,
} from '../services/productCatalogLogic';

interface CatalogExcelImportModalProps {
  open: boolean;
  onClose: () => void;
  existingProducts: CatalogProduct[];
  reportPrefs: ReportVendingPrefs;
  canManage: boolean;
  onBulkImportProducts: (
    items: CatalogProductInput[],
  ) => Promise<{ createdCount: number; updatedCount: number }>;
  onImportComplete: (summary: {
    createdCount: number;
    updatedCount: number;
    fileName: string;
    totalSubmitted: number;
  }) => void;
  onLogData?: (
    action: string,
    detail: string,
    status?: 'SUCCESS' | 'WARNING',
  ) => void;
}

const BULK_BATCH_SIZE = 500;

export const CatalogExcelImportModal: React.FC<CatalogExcelImportModalProps> = ({
  open,
  onClose,
  existingProducts,
  reportPrefs,
  canManage,
  onBulkImportProducts,
  onImportComplete,
  onLogData,
}) => {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [expanded, setExpanded] = useState(false);
  const [dragOver, setDragOver] = useState(false);
  const [parsing, setParsing] = useState(false);
  const [downloadingTemplate, setDownloadingTemplate] = useState(false);
  const [importing, setImporting] = useState(false);
  const [importProgress, setImportProgress] = useState<string>('');
  const [fileName, setFileName] = useState<string>('');
  const [sheetName, setSheetName] = useState<string>('');
  const [matchedColumns, setMatchedColumns] = useState<string[]>([]);
  const [skippedRows, setSkippedRows] = useState(0);
  const [warnings, setWarnings] = useState<string[]>([]);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [rows, setRows] = useState<ExcelCatalogImportRow[]>([]);
  const [aliasDrafts, setAliasDrafts] = useState<
    Record<string, { sup?: string; vend?: string }>
  >({});
  const [search, setSearch] = useState('');
  const [onlyNew, setOnlyNew] = useState(false);

  const visibleRows = useMemo(() => {
    const q = search.trim().toLowerCase();
    return rows.filter((r) => {
      if (onlyNew && r.alreadyRegistered) return false;
      if (!q) return true;
      const hay = [
        r.excelId != null ? `#${r.excelId} ${r.excelId}` : '',
        r.name,
        r.sizeLabel,
        r.brand,
        r.categoryGroup,
        r.subCategory,
        r.barcode,
        r.supplierAliases.join(' '),
        r.vendingAliases.join(' '),
        r.notes,
        r.matchedExistingLabel || '',
      ]
        .join(' ')
        .toLowerCase();
      return hay.includes(q);
    });
  }, [rows, search, onlyNew]);

  const counts = useMemo(() => {
    let selected = 0;
    let selectedNew = 0;
    let selectedExisting = 0;
    let totalNew = 0;
    let totalExisting = 0;
    for (const r of rows) {
      if (r.alreadyRegistered) totalExisting++;
      else totalNew++;
      if (r.selected && r.name.trim()) {
        selected++;
        if (r.alreadyRegistered) selectedExisting++;
        else selectedNew++;
      }
    }
    return {
      total: rows.length,
      totalNew,
      totalExisting,
      selected,
      selectedNew,
      selectedExisting,
    };
  }, [rows]);

  if (!open) return null;

  const splitAliasDraft = (raw: string): string[] =>
    raw
      .split(/[\n,;]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const resetLoadedFile = () => {
    setFileName('');
    setSheetName('');
    setMatchedColumns([]);
    setSkippedRows(0);
    setWarnings([]);
    setErrorMsg('');
    setRows([]);
    setAliasDrafts({});
    setSearch('');
    setOnlyNew(false);
    setImportProgress('');
    if (fileInputRef.current) {
      fileInputRef.current.value = '';
    }
  };

  const handleClose = () => {
    if (importing || parsing) return;
    resetLoadedFile();
    onClose();
  };

  const handleFileLoad = async (file: File) => {
    if (!file || parsing || importing) return;
    setParsing(true);
    setErrorMsg('');
    setWarnings([]);
    try {
      const parsed = await parseCatalogSpreadsheetFile(
        file,
        existingProducts,
        reportPrefs,
      );
      setFileName(file.name);
      setSheetName(parsed.sheetName);
      setMatchedColumns(parsed.matchedColumns);
      setSkippedRows(parsed.skippedRows);
      setWarnings(parsed.warnings);
      setRows(parsed.rows);
      setSearch('');
      setOnlyNew(false);
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Could not read spreadsheet file. Ensure it is a valid .xlsx, .xlsm, or .csv file.',
      );
      setRows([]);
    } finally {
      setParsing(false);
    }
  };

  const handleDownloadTemplate = async () => {
    setDownloadingTemplate(true);
    setErrorMsg('');
    try {
      await downloadCatalogTemplateXlsx();
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error ? err.message : 'Failed to generate Excel template.',
      );
    } finally {
      setDownloadingTemplate(false);
    }
  };

  const updateRow = (
    rowKey: string,
    patch: Partial<ExcelCatalogImportRow>,
  ) => {
    setRows((prev) =>
      prev.map((r) => (r.rowKey === rowKey ? { ...r, ...patch } : r)),
    );
  };

  const toggleAllVisible = (checked: boolean) => {
    const visibleKeys = new Set(visibleRows.map((r) => r.rowKey));
    setRows((prev) =>
      prev.map((r) => (visibleKeys.has(r.rowKey) ? { ...r, selected: checked } : r)),
    );
  };

  const handleConfirmImport = async () => {
    if (!canManage || importing) return;
    const chosen = rows.filter((r) => r.selected && r.name.trim());
    if (chosen.length === 0) return;

    const payload = chosen.map((r) =>
      sanitizeProductInputClient({
        name: r.name,
        sizeLabel: r.sizeLabel,
        brand: r.brand,
        categoryGroup: r.categoryGroup,
        subCategory: r.subCategory,
        defaultPack: r.defaultPack,
        barcode: r.barcode,
        supplierAliases: r.supplierAliases,
        vendingAliases: r.vendingAliases,
        active: r.active,
        notes: r.notes,
      }),
    );

    setImporting(true);
    setErrorMsg('');
    try {
      let createdCount = 0;
      let updatedCount = 0;
      const totalBatches = Math.ceil(payload.length / BULK_BATCH_SIZE);

      for (let i = 0; i < payload.length; i += BULK_BATCH_SIZE) {
        const batchIdx = Math.floor(i / BULK_BATCH_SIZE) + 1;
        if (totalBatches > 1) {
          setImportProgress(
            `Importing batch ${batchIdx} of ${totalBatches}…`,
          );
        } else {
          setImportProgress(`Importing ${payload.length} product(s)…`);
        }
        const slice = payload.slice(i, i + BULK_BATCH_SIZE);
        const res = await onBulkImportProducts(slice);
        createdCount += Number(res.createdCount) || 0;
        updatedCount += Number(res.updatedCount) || 0;
      }

      onLogData?.(
        'Imported Excel product catalog',
        `${fileName || 'Spreadsheet'}: ${createdCount} created, ${updatedCount} merged/updated (${payload.length} submitted)`,
        'SUCCESS',
      );
      resetLoadedFile();
      onImportComplete({
        createdCount,
        updatedCount,
        fileName: fileName || 'Spreadsheet',
        totalSubmitted: payload.length,
      });
    } catch (err: unknown) {
      setErrorMsg(
        err instanceof Error
          ? err.message
          : 'Failed to import selected spreadsheet products.',
      );
    } finally {
      setImporting(false);
      setImportProgress('');
    }
  };

  return (
    <div
      className={`fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center ${
        expanded ? 'p-0' : 'p-4'
      }`}
    >
      <div
        className={`bg-[var(--card)] border border-[var(--line)] shadow-2xl overflow-hidden flex flex-col transition-all ${
          expanded
            ? 'w-full h-full max-w-none max-h-none rounded-none'
            : 'rounded-2xl w-full max-w-6xl max-h-[90vh]'
        }`}
      >
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-[var(--line)] flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-bold text-[var(--ink)] flex items-center gap-2">
              <FileSpreadsheet className="w-4 h-4 text-[var(--accent)] shrink-0" />
              <span>Import Master Products from Excel / CSV</span>
            </h3>
            <p className="text-[11px] text-[var(--muted)] mt-0.5">
              Upload .xlsx, .xlsm, .csv, or files exported from Export Excel. Matching items merge aliases and fill blank attributes without overwriting existing fields.
            </p>
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              disabled={downloadingTemplate || importing}
              onClick={() => void handleDownloadTemplate()}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer disabled:opacity-50"
              title="Download formatted .xlsx template with Valid Categories reference tab"
            >
              <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>
                {downloadingTemplate ? 'Preparing…' : 'Template (.xlsx)'}
              </span>
            </button>
            <button
              type="button"
              onClick={() => setExpanded((e) => !e)}
              title={expanded ? 'Restore window size' : 'Fullscreen preview'}
              aria-label={expanded ? 'Restore window size' : 'Fullscreen preview'}
              className="p-1.5 rounded-lg hover:bg-[var(--field)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
            >
              {expanded ? (
                <Minimize2 className="w-4 h-4" />
              ) : (
                <Maximize2 className="w-4 h-4" />
              )}
            </button>
            <button
              type="button"
              disabled={importing || parsing}
              onClick={handleClose}
              aria-label="Close Excel import modal"
              className="p-1.5 rounded-lg hover:bg-[var(--field)] text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Hidden file input */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".xlsx,.xlsm,.csv,.tsv,.txt"
          className="hidden"
          onChange={(e) => {
            const f = e.target.files?.[0];
            if (f) void handleFileLoad(f);
          }}
        />

        {/* Body */}
        <div className="flex-1 min-h-0 flex flex-col overflow-hidden">
          {!fileName ? (
            <div className="p-6 flex-1 flex flex-col items-center justify-center overflow-y-auto">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragOver(true);
                }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setDragOver(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) void handleFileLoad(f);
                }}
                className={`w-full max-w-2xl rounded-2xl border-2 border-dashed p-8 text-center transition-colors ${
                  dragOver
                    ? 'border-[var(--accent)] bg-[var(--accent)]/8'
                    : 'border-[var(--line)] bg-[var(--field)]/45 hover:border-[var(--accent)]/50'
                }`}
              >
                <div className="w-12 h-12 rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center mx-auto mb-3">
                  <Upload className="w-6 h-6" />
                </div>
                <div className="text-sm font-bold text-[var(--ink)]">
                  {parsing
                    ? 'Reading spreadsheet…'
                    : 'Drop your Excel (.xlsx) or CSV spreadsheet here'}
                </div>
                <p className="text-xs text-[var(--muted)] mt-1 max-w-md mx-auto">
                  Needs at least a <strong>Product Name</strong> column. ID, Size / Weight, Brand, Category Group, Sub-Category, Default Pack, Barcode, Status, Supplier Aliases, Vending Aliases, and Notes are mapped automatically.
                </p>

                <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
                  <button
                    type="button"
                    disabled={parsing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                  >
                    <FileSpreadsheet className="w-3.5 h-3.5" />
                    <span>{parsing ? 'Parsing…' : 'Choose Excel / CSV File'}</span>
                  </button>
                  <button
                    type="button"
                    disabled={downloadingTemplate}
                    onClick={() => void handleDownloadTemplate()}
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Download Excel Template</span>
                  </button>
                </div>
              </div>

              {errorMsg && (
                <div className="mt-4 w-full max-w-2xl rounded-xl border border-[var(--bad)]/40 bg-[var(--bad)]/10 px-4 py-2.5 text-xs text-[var(--bad)] flex items-center gap-2">
                  <AlertTriangle className="w-4 h-4 shrink-0" />
                  <span>{errorMsg}</span>
                </div>
              )}
            </div>
          ) : (
            <>
              {/* Toolbar */}
              <div className="px-5 py-3 border-b border-[var(--line)] bg-[var(--field)]/35 flex flex-wrap items-center justify-between gap-3 shrink-0">
                <div className="flex flex-wrap items-center gap-2 text-xs">
                  <button
                    type="button"
                    disabled={parsing || importing}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer"
                  >
                    <Upload className="w-3.5 h-3.5 text-[var(--accent)]" />
                    <span>Choose Another File</span>
                  </button>
                  <div className="text-[var(--ink)] font-semibold truncate max-w-[240px]">
                    {fileName}
                    {sheetName && sheetName !== fileName ? ` · ${sheetName}` : ''}
                  </div>
                  <span className="text-[var(--muted)]">
                    {counts.total} parsed ({counts.totalNew} new · {counts.totalExisting} match existing)
                    {skippedRows > 0 ? ` · ${skippedRows} skipped` : ''}
                  </span>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <div className="relative">
                    <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-2.5 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Filter rows…"
                      className="pl-8 pr-3 py-1.5 rounded-lg bg-[var(--card)] border border-[var(--line)] text-xs w-44"
                    />
                  </div>
                  <label className="inline-flex items-center gap-1.5 text-xs text-[var(--ink)] cursor-pointer select-none px-2 py-1 rounded-lg border border-[var(--line)] bg-[var(--card)]">
                    <input
                      type="checkbox"
                      checked={onlyNew}
                      onChange={(e) => setOnlyNew(e.target.checked)}
                    />
                    <span>New only ({counts.totalNew})</span>
                  </label>
                  <button
                    type="button"
                    onClick={() => toggleAllVisible(true)}
                    disabled={visibleRows.length === 0}
                    className="px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer disabled:opacity-50"
                  >
                    Select visible
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleAllVisible(false)}
                    disabled={visibleRows.length === 0}
                    className="px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer disabled:opacity-50"
                  >
                    Deselect visible
                  </button>
                </div>
              </div>

              {/* Warnings / Mapped Columns */}
              {(matchedColumns.length > 0 || warnings.length > 0 || errorMsg) && (
                <div className="px-5 py-2 border-b border-[var(--line)] bg-[var(--card)] space-y-1.5 shrink-0">
                  {matchedColumns.length > 0 && (
                    <div className="text-[11px] text-[var(--muted)] flex flex-wrap items-center gap-1.5">
                      <CheckCircle2 className="w-3.5 h-3.5 text-[var(--good)] shrink-0" />
                      <span>Mapped columns: {matchedColumns.join(', ')}</span>
                    </div>
                  )}
                  {warnings.map((w, idx) => (
                    <div
                      key={idx}
                      className="text-xs text-[var(--warn)] flex items-center gap-1.5"
                    >
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{w}</span>
                    </div>
                  ))}
                  {errorMsg && (
                    <div className="text-xs text-[var(--bad)] flex items-center gap-1.5">
                      <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
                      <span>{errorMsg}</span>
                    </div>
                  )}
                </div>
              )}

              {/* Preview Table */}
              <div className="flex-1 min-h-0 overflow-auto">
                {visibleRows.length === 0 ? (
                  <div className="py-12 px-4 text-center text-xs text-[var(--muted)]">
                    {rows.length === 0
                      ? 'No valid product rows found in this file. Check that your header row contains a Product Name column.'
                      : 'No rows match the current filter.'}
                  </div>
                ) : (
                  <table className="w-full text-xs text-left border-collapse">
                    <thead className="sticky top-0 z-10 bg-[var(--field)] text-[var(--muted)] text-[11px] uppercase tracking-wider border-b border-[var(--line)]">
                      <tr>
                        <th className="py-2 px-3 w-10 text-center">Pick</th>
                        <th className="py-2 px-2 min-w-[60px] text-center">ID</th>
                        <th className="py-2 px-2.5 min-w-[100px]">Match</th>
                        <th className="py-2 px-2.5 min-w-[200px]">Product Name</th>
                        <th className="py-2 px-2.5 min-w-[110px]">Size / Weight</th>
                        <th className="py-2 px-2.5 min-w-[115px]">Brand</th>
                        <th className="py-2 px-2.5 min-w-[145px]">Category Group</th>
                        <th className="py-2 px-2.5 min-w-[195px]">Sub-Category</th>
                        <th className="py-2 px-2.5 min-w-[96px]">Default Pack</th>
                        <th className="py-2 px-2.5 min-w-[152px]">Barcode</th>
                        <th className="py-2 px-2.5 min-w-[90px]">Status</th>
                        <th className="py-2 px-2.5 min-w-[220px]">Supplier Aliases</th>
                        <th className="py-2 px-2.5 min-w-[220px]">Vending Aliases</th>
                        <th className="py-2 px-2.5 min-w-[200px]">Notes</th>
                      </tr>
                    </thead>
                    <tbody>
                      {visibleRows.map((row) => {
                        const supDraft =
                          aliasDrafts[row.rowKey]?.sup ?? row.supplierAliases.join(', ');
                        const vendDraft =
                          aliasDrafts[row.rowKey]?.vend ?? row.vendingAliases.join(', ');
                        return (
                          <tr
                            key={row.rowKey}
                            className={`border-b border-[var(--line)]/70 hover:bg-[var(--field)]/35 ${
                              row.selected ? '' : 'opacity-55'
                            }`}
                          >
                            <td className="py-1.5 px-3 text-center">
                              <input
                                type="checkbox"
                                checked={row.selected}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { selected: e.target.checked })
                                }
                              />
                            </td>
                            <td className="py-1.5 px-2 text-center text-[11px] font-mono text-[var(--muted)] whitespace-nowrap">
                              {row.excelId != null ? `#${row.excelId}` : '—'}
                            </td>
                            <td className="py-1.5 px-2.5 whitespace-nowrap">
                              {row.alreadyRegistered ? (
                                <span
                                  className="inline-block px-2 py-0.5 rounded bg-[var(--warn)]/15 text-[var(--warn)] text-[10px] font-semibold"
                                  title={
                                    row.matchedExistingLabel
                                      ? `Matches existing #${row.matchedExistingId}: ${row.matchedExistingLabel}`
                                      : undefined
                                  }
                                >
                                  Merge #{row.matchedExistingId}
                                </span>
                              ) : (
                                <span className="inline-block px-2 py-0.5 rounded bg-[var(--good)]/15 text-[var(--good)] text-[10px] font-semibold">
                                  New SKU
                                </span>
                              )}
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={row.name}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { name: e.target.value })
                                }
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs font-medium text-[var(--ink)]"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={row.sizeLabel}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { sizeLabel: e.target.value })
                                }
                                placeholder="Standard"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={row.brand}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { brand: e.target.value })
                                }
                                placeholder="—"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <select
                                value={row.categoryGroup}
                                onChange={(e) => {
                                  const grp = e.target.value as ProductCategoryGroup;
                                  const validSubs = ALL_SUBCATEGORIES_BY_GROUP[grp];
                                  const nextSub = validSubs.includes(row.subCategory)
                                    ? row.subCategory
                                    : validSubs[0];
                                  updateRow(row.rowKey, {
                                    categoryGroup: grp,
                                    subCategory: nextSub,
                                  });
                                }}
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              >
                                {REPORT_CATEGORY_GROUPS.map((grp) => (
                                  <option key={grp} value={grp}>
                                    {grp}
                                  </option>
                                ))}
                              </select>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <select
                                value={row.subCategory}
                                onChange={(e) => {
                                  const sub = e.target.value as ProductSubCategory;
                                  updateRow(row.rowKey, {
                                    subCategory: sub,
                                    categoryGroup: groupForSubCategory(sub),
                                  });
                                }}
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              >
                                {REPORT_CATEGORY_GROUPS.map((grp) => (
                                  <optgroup key={grp} label={grp}>
                                    {ALL_SUBCATEGORIES_BY_GROUP[grp].map((sub) => (
                                      <option key={sub} value={sub}>
                                        {sub}
                                      </option>
                                    ))}
                                  </optgroup>
                                ))}
                              </select>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="number"
                                min={1}
                                value={row.defaultPack ?? ''}
                                onChange={(e) => {
                                  const v = e.target.value.trim();
                                  const num = v ? Math.max(1, Math.round(Number(v))) : null;
                                  updateRow(row.rowKey, {
                                    defaultPack:
                                      num && Number.isFinite(num) ? num : null,
                                  });
                                }}
                                placeholder="—"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs text-right"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={row.barcode}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { barcode: e.target.value })
                                }
                                placeholder="—"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs font-mono"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <button
                                type="button"
                                onClick={() =>
                                  updateRow(row.rowKey, { active: !row.active })
                                }
                                className={`px-2 py-0.5 rounded text-[11px] font-semibold cursor-pointer ${
                                  row.active
                                    ? 'bg-[var(--good)]/15 text-[var(--good)]'
                                    : 'bg-[var(--muted)]/15 text-[var(--muted)]'
                                }`}
                              >
                                {row.active ? 'Active' : 'Archived'}
                              </button>
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={supDraft}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setAliasDrafts((prev) => ({
                                    ...prev,
                                    [row.rowKey]: { ...prev[row.rowKey], sup: val },
                                  }));
                                  updateRow(row.rowKey, {
                                    supplierAliases: splitAliasDraft(val),
                                  });
                                }}
                                placeholder="Comma-separated aliases…"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={vendDraft}
                                onChange={(e) => {
                                  const val = e.target.value;
                                  setAliasDrafts((prev) => ({
                                    ...prev,
                                    [row.rowKey]: { ...prev[row.rowKey], vend: val },
                                  }));
                                  updateRow(row.rowKey, {
                                    vendingAliases: splitAliasDraft(val),
                                  });
                                }}
                                placeholder="Comma-separated vending names…"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              />
                            </td>
                            <td className="py-1.5 px-2.5">
                              <input
                                type="text"
                                value={row.notes}
                                onChange={(e) =>
                                  updateRow(row.rowKey, { notes: e.target.value })
                                }
                                placeholder="—"
                                className="w-full px-2 py-1 rounded bg-[var(--field)] border border-[var(--line)] text-xs"
                              />
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                )}
              </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="px-5 py-3 border-t border-[var(--line)] bg-[var(--field)]/40 flex flex-wrap items-center justify-between gap-3 shrink-0">
          <div className="text-xs text-[var(--muted)]">
            {importProgress ? (
              <span className="font-semibold text-[var(--accent)]">
                {importProgress}
              </span>
            ) : rows.length > 0 ? (
              <span>
                {counts.selected} selected ({counts.selectedNew} new · {counts.selectedExisting} existing merge)
              </span>
            ) : (
              <span>Select an .xlsx, .xlsm, or .csv file to preview rows before saving.</span>
            )}
          </div>
          <div className="flex items-center gap-2">
            <button
              type="button"
              disabled={importing || parsing}
              onClick={handleClose}
              className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs font-medium cursor-pointer disabled:opacity-50"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={importing || parsing || counts.selected === 0 || !canManage}
              onClick={() => void handleConfirmImport()}
              className="inline-flex items-center gap-1.5 px-4 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
            >
              <Upload className="w-3.5 h-3.5" />
              <span>
                {importing
                  ? 'Importing…'
                  : `Import ${counts.selected} Product${counts.selected === 1 ? '' : 's'}`}
              </span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
