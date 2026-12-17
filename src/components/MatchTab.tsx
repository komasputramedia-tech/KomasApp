import React, { useMemo, useState } from 'react';
import type { BankStatementResult, ReceiptRecord } from '../types/app';
import {
  exportMatchExcel,
  runPaymentMatching,
  type MatchRunResult,
} from '../services/matchLogic';
import { fmtD, fmtMoney } from '../services/storage';
import {
  SortTh,
  cmpDate,
  cmpNum,
  cmpText,
  sortByState,
  toggleSortState,
  type SortState,
} from './TableSort';

interface MatchTabProps {
  receipts: ReceiptRecord[];
  statements: BankStatementResult[];
  currency: string;
  canExport: boolean;
  onGuardExport: () => boolean;
  onLogExport: (action: string, detail: string) => void;
}

export const MatchTab: React.FC<MatchTabProps> = ({
  receipts,
  statements,
  currency,
  canExport,
  onGuardExport,
  onLogExport,
}) => {
  const [beforeDays, setBeforeDays] = useState(3);
  const [afterDays, setAfterDays] = useState(14);
  const [result, setResult] = useState<MatchRunResult | null>(null);
  const [status, setStatus] = useState('');
  const [matchedSort, setMatchedSort] = useState<
    SortState<'kind' | 'supplier' | 'recDate' | 'bankDate' | 'desc' | 'amount' | 'dayDiff'> | null
  >(null);
  const [unRecSort, setUnRecSort] = useState<SortState<'date' | 'supplier' | 'total'> | null>(null);
  const [unDebSort, setUnDebSort] = useState<SortState<'date' | 'desc' | 'debit'> | null>(null);

  const recCount = useMemo(
    () =>
      receipts.filter(
        (r) =>
          r.status !== 'reading' &&
          r.status !== 'queued' &&
          r.d.total != null &&
          r.d.total > 0,
      ).length,
    [receipts],
  );

  const debitCount = useMemo(
    () =>
      statements.reduce(
        (a, s) => a + s.txns.filter((t) => t.debit > 0).length,
        0,
      ),
    [statements],
  );

  const handleRun = () => {
    if (!recCount || !debitCount) {
      setStatus(
        'Load supplier receipts with totals and at least one bank statement first.',
      );
      setResult(null);
      return;
    }
    const res = runPaymentMatching(receipts, statements, beforeDays, afterDays);
    setResult(res);
    setStatus(
      `Matched ${res.matched.length} payment(s). ${res.unmatchedReceipts.length} receipt(s) and ${res.unmatchedDebits.length} bank debit(s) remain unmatched.`,
    );
  };

  const handleExport = async () => {
    if (!result) return;
    if (!onGuardExport()) return;
    const fn = await exportMatchExcel(result);
    onLogExport('Exported payment matches (XLSX)', fn);
  };

  const sortedMatched = useMemo(
    () =>
      sortByState(result?.matched || [], matchedSort, {
        kind: (a, b) => cmpText(a.kind, b.kind),
        supplier: (a, b) =>
          cmpText(
            a.receipts.map((r) => r.d.supplier || r.name).join(', '),
            b.receipts.map((r) => r.d.supplier || r.name).join(', '),
          ),
        recDate: (a, b) =>
          cmpText(
            a.receipts.map((r) => r.d.date || '').join(', '),
            b.receipts.map((r) => r.d.date || '').join(', '),
          ),
        bankDate: (a, b) => cmpDate(a.bankTxn.date, b.bankTxn.date),
        desc: (a, b) =>
          cmpText(
            `${a.bankTxn.mnemonic} ${a.bankTxn.details.join(' ')}`,
            `${b.bankTxn.mnemonic} ${b.bankTxn.details.join(' ')}`,
          ),
        amount: (a, b) => cmpNum(a.amount, b.amount),
        dayDiff: (a, b) => cmpNum(a.dayDiff, b.dayDiff),
      }),
    [result, matchedSort],
  );

  const sortedUnmatchedReceipts = useMemo(
    () =>
      sortByState(result?.unmatchedReceipts || [], unRecSort, {
        date: (a, b) => cmpText(a.d.date, b.d.date),
        supplier: (a, b) => cmpText(a.d.supplier || a.name, b.d.supplier || b.name),
        total: (a, b) => cmpNum(a.d.total, b.d.total),
      }),
    [result, unRecSort],
  );

  const sortedUnmatchedDebits = useMemo(
    () =>
      sortByState(result?.unmatchedDebits || [], unDebSort, {
        date: (a, b) => cmpDate(a.date, b.date),
        desc: (a, b) =>
          cmpText(
            `${a.mnemonic} ${a.details.join(' ')}`,
            `${b.mnemonic} ${b.details.join(' ')}`,
          ),
        debit: (a, b) => cmpNum(a.debit, b.debit),
      }),
    [result, unDebSort],
  );

  return (
    <section>
      <header className="oh-header-grad px-4 py-7">
        <div className="max-w-[1100px] mx-auto grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Match receipts to bank payments
            </h1>
            <p className="text-sm text-white/90 mt-1">
              Finds the bank debit that paid each supplier receipt, and what is left over on both sides.
            </p>
          </div>
          <dl className="grid grid-cols-2 md:grid-cols-1 gap-2 min-w-[200px]">
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Receipts with a total</dt>
              <dd className="text-sm font-semibold tabular-nums">{recCount}</dd>
            </div>
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Bank debits loaded</dt>
              <dd className="text-sm font-semibold tabular-nums">{debitCount}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="max-w-[1100px] mx-auto px-4 py-6 pb-16">
        <p className="text-sm text-[var(--muted)] max-w-3xl mb-4">
          This uses the receipts on the Supplier receipts tab and the statements on the Bank statements tab. A receipt matches a bank debit when the amount is the same and the payment falls inside the date window. If one payment covered several receipts from the same supplier, those are matched together.
        </p>

        <div className="oh-panel rounded-xl p-4 flex flex-wrap items-center gap-2.5 mb-4">
          <label htmlFor="x-before" className="text-sm font-semibold">
            Payment may come
          </label>
          <input
            id="x-before"
            type="number"
            min={0}
            max={120}
            value={beforeDays}
            onChange={(e) => setBeforeDays(Math.max(0, +e.target.value || 0))}
            className="w-20 px-2.5 py-1.5 rounded-lg oh-field text-sm tabular-nums"
          />
          <span className="text-xs text-[var(--muted)]">
            days before the receipt date, or up to
          </span>
          <input
            type="number"
            min={0}
            max={120}
            value={afterDays}
            onChange={(e) => setAfterDays(Math.max(0, +e.target.value || 0))}
            aria-label="Days after receipt date"
            className="w-20 px-2.5 py-1.5 rounded-lg oh-field text-sm tabular-nums"
          />
          <span className="text-xs text-[var(--muted)]">days after it.</span>

          <button
            type="button"
            onClick={handleRun}
            className="px-4 py-2 rounded-lg oh-btn-primary text-sm cursor-pointer ml-auto"
          >
            Match now
          </button>
          {result && (
            <button
              type="button"
              onClick={handleExport}
              disabled={!canExport}
              className="px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer"
            >
              Download Excel (.xlsx)
            </button>
          )}
        </div>

        {status && <p className="text-sm text-[var(--muted)] mb-4">{status}</p>}

        {result && (
          <div className="space-y-6">
            <div>
              <h2 className="font-display text-base font-semibold mb-2">
                Matched payments ({result.matched.length})
              </h2>
              <div className="oh-panel rounded-xl overflow-hidden">
                <div className="overflow-auto max-h-[380px]">
                  <table className="w-full text-xs border-collapse tabular-nums">
                    <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                      <tr>
                        <SortTh label="Type" colKey="kind" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Supplier" colKey="supplier" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Receipt date(s)" colKey="recDate" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Bank date" colKey="bankDate" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label="Bank description" colKey="desc" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} />
                        <SortTh label={`Amount (${currency})`} colKey="amount" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        <SortTh label="Days apart" colKey="dayDiff" sort={matchedSort} onSort={(k, d) => setMatchedSort((c) => toggleSortState(c, k, d))} align="right" />
                      </tr>
                    </thead>
                    <tbody>
                      {sortedMatched.length === 0 ? (
                        <tr>
                          <td colSpan={7} className="py-6 text-center text-[var(--muted)]">
                            No matches found inside this date window.
                          </td>
                        </tr>
                      ) : (
                        sortedMatched.map((m) => (
                          <tr key={m.id} className="border-b border-[var(--line)]">
                            <td className="py-2 px-3 font-medium text-[var(--ok)]">
                              {m.kind}
                            </td>
                            <td className="py-2 px-3">
                              {m.receipts.map((r) => r.d.supplier || r.name).join(', ')}
                            </td>
                            <td className="py-2 px-3 font-mono-num">
                              {m.receipts.map((r) => r.d.date || '—').join(', ')}
                            </td>
                            <td className="py-2 px-3 font-mono-num">
                              {fmtD(new Date(m.bankTxn.date))}
                            </td>
                            <td className="py-2 px-3">
                              {m.bankTxn.mnemonic} {m.bankTxn.details.join(' ')}
                            </td>
                            <td className="py-2 px-3 text-right font-semibold">
                              {fmtMoney(m.amount)}
                            </td>
                            <td className="py-2 px-3 text-right">{m.dayDiff}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 lg:grid-cols-2 gap-5">
              <div>
                <h2 className="font-display text-base font-semibold mb-2">
                  Unmatched receipts ({result.unmatchedReceipts.length})
                </h2>
                <div className="oh-panel rounded-xl overflow-hidden">
                  <div className="overflow-auto max-h-[340px]">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                        <tr>
                          <SortTh label="Date" colKey="date" sort={unRecSort} onSort={(k, d) => setUnRecSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Supplier" colKey="supplier" sort={unRecSort} onSort={(k, d) => setUnRecSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label={`Total (${currency})`} colKey="total" sort={unRecSort} onSort={(k, d) => setUnRecSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedUnmatchedReceipts.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="py-5 text-center text-[var(--muted)]">
                              All receipts matched!
                            </td>
                          </tr>
                        ) : (
                          sortedUnmatchedReceipts.map((r) => (
                            <tr key={r.id} className="border-b border-[var(--line)]">
                              <td className="py-2 px-3 font-mono-num">{r.d.date || '—'}</td>
                              <td className="py-2 px-3">{r.d.supplier || r.name}</td>
                              <td className="py-2 px-3 text-right font-semibold">
                                {fmtMoney(r.d.total)}
                              </td>
                            </tr>
                          ))
                        )}
                      </tbody>
                    </table>
                  </div>
                </div>
              </div>

              <div>
                <h2 className="font-display text-base font-semibold mb-2">
                  Unmatched bank debits ({result.unmatchedDebits.length})
                </h2>
                <div className="oh-panel rounded-xl overflow-hidden">
                  <div className="overflow-auto max-h-[340px]">
                    <table className="w-full text-xs border-collapse tabular-nums">
                      <thead className="sticky top-0 bg-[var(--accent2)] text-white text-left">
                        <tr>
                          <SortTh label="Date" colKey="date" sort={unDebSort} onSort={(k, d) => setUnDebSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label="Description" colKey="desc" sort={unDebSort} onSort={(k, d) => setUnDebSort((c) => toggleSortState(c, k, d))} />
                          <SortTh label={`Debit (${currency})`} colKey="debit" sort={unDebSort} onSort={(k, d) => setUnDebSort((c) => toggleSortState(c, k, d))} defaultDir="desc" align="right" />
                        </tr>
                      </thead>
                      <tbody>
                        {sortedUnmatchedDebits.length === 0 ? (
                          <tr>
                            <td colSpan={3} className="py-5 text-center text-[var(--muted)]">
                              All debits matched!
                            </td>
                          </tr>
                        ) : (
                          sortedUnmatchedDebits.map((t, i) => (
                            <tr key={i} className="border-b border-[var(--line)]">
                              <td className="py-2 px-3 font-mono-num">
                                {fmtD(new Date(t.date))}
                              </td>
                              <td className="py-2 px-3">
                                {t.mnemonic} {t.details.join(' ')}
                              </td>
                              <td className="py-2 px-3 text-right font-semibold">
                                {fmtMoney(t.debit)}
                              </td>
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
    </section>
  );
};

