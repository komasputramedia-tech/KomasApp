import type { WorkspaceRemarkItem } from '../types/app.ts';

export const ASSESSMENT_STRENGTHS: Array<{ title: string; detail: string }> = [
  {
    title: 'Complete monthly workflow in one place',
    detail:
      'Covers supplier receipts, product catalog, bank statements, vending sales, pooled stock, payment matching, and monthly P&L reports inside one workspace.',
  },
  {
    title: 'Deterministic math & balance checks',
    detail:
      'Receipt totals, bank running balances, and printed statement footer totals are recomputed directly in code rather than left to AI output.',
  },
  {
    title: 'Manual correction controls',
    detail:
      'Quantities, pack multipliers, mixed-pack breakdowns, SKU mappings, physical stock counts, and category overrides can be edited by hand across pages.',
  },
  {
    title: 'Role governance & audit trail',
    detail:
      'Includes RBAC/RACI role permissions, an immutable audit log, and Firestore security rules validating schema shape and actor identity.',
  },
  {
    title: 'Mature pack-size & bank parsing',
    detail:
      'Extraction rules for carton/pack sizing and Bank Rakyat / Maybank PDF statement parsing handle real-world variations reliably.',
  },
];

export const ASSESSMENT_POSTURE = {
  suitingTitle: 'Who it suits right now',
  suitingBody:
    'Best suited for a single operator running monthly paperwork once or twice a month, entering supplier purchases on Receipts and cross-checking vending totals against the Nuboxtech report by eye. Wait to use it with multiple concurrent staff or as the sole accounting master record until the high-priority save, limit, and security items below are completed.',
  roadmapSummary:
    'Recommended order to become dependable: fix per-record saving & live listeners so concurrent users cannot erase each other’s work, add Nuboxtech printed-total checks and clearer purchase import errors, require sign-in on AI routes and remove public sample files, and add unit tests for the financial parsers and math.',
};

export const DEFAULT_WORKSPACE_REMARKS: WorkspaceRemarkItem[] = [
  {
    id: 'rem_overwrite_saves',
    title: 'Saving can wipe out other people’s work',
    category: 'Data Safety',
    severity: 'High',
    status: 'Open',
    detail:
      'Each save currently syncs the whole stored list with whatever one browser holds in memory and deletes missing receipts or statements, with no live listener for changes from other users or stale tabs.',
    note: 'Priority 1: switch receipts and statements to per-record saves/deletes, split vending sales out of a single document, and attach live sync listeners.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'rem_silent_caps',
    title: 'Silent limits on sales (10,000 rows) and receipts (1,000)',
    category: 'Limits',
    severity: 'High',
    status: 'Open',
    detail:
      'Vending sales slice at 10,000 rows (inside a single Firestore document with a 1 MB ceiling) and receipt queries cap at 1,000 rows without warning the user when records exceed the cap.',
    note: 'Priority 1: surface clear capacity warnings and paginate or split large collections instead of silently dropping overflow rows.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'rem_security_ai_public',
    title: 'AI proxy sign-in check & public sample assets',
    category: 'Security',
    severity: 'High',
    status: 'Open',
    detail:
      'Server-side AI endpoints (/api/gemini/*) do not yet verify a Firebase ID token, and uploaded sample CSV/receipt files in the public assets folder are accessible without signing in.',
    note: 'Priority 2: verify Firebase Auth Bearer tokens on AI routes and move sensitive sample files out of the public static directory.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'rem_automated_tests',
    title: 'Automated tests cover rules only, not financial math or parsers',
    category: 'Testing',
    severity: 'Medium',
    status: 'Open',
    detail:
      'Only Firestore security rules have test coverage today. Pack-size math, receipt checks, bank statement parsers, stock formulas, and payment matching lack unit tests to catch regressions.',
    note: 'Add automated tests for receiptLogic, bankLogic, vendingLogic, stockCore, and matchLogic.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'rem_vending_verification',
    title: 'Vending totals cross-check, purchase import, and match warnings',
    category: 'Verification',
    severity: 'Medium',
    status: 'Open',
    detail:
      'Nuboxtech CSV parsing stops before printed summary/total rows instead of comparing parsed totals against printed report totals; purchase file imports give minimal feedback, and fuzzy SKU matches pass without a warning.',
    note: 'Add printed-total reconciliation banners on Vending CSV import, validate purchase-sheet columns explicitly, and highlight auto-matched products for review.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
  {
    id: 'rem_docs_outdated',
    title: 'Documentation out of date on database and QR matching',
    category: 'Documentation',
    severity: 'Low',
    status: 'Open',
    detail:
      'DOCUMENTATION.md still references PostgreSQL (Cloud SQL) and removed REST routes instead of Firebase Firestore, and describes QR settlement matching in Payment Matching even though matching only covers supplier receipts against bank debits.',
    note: 'Update DOCUMENTATION.md to describe Firebase Firestore collections and current debit-only payment matching accurately.',
    source: 'assessment',
    authorEmail: 'system-assessment',
    updatedAt: '2026-12-09T00:00:00.000Z',
  },
];


