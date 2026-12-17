import React, { useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleAlert,
  Clock,
  Info,
  Pencil,
  Plus,
  RotateCcw,
  Search,
  Trash2,
} from 'lucide-react';
import type {
  RemarkCategory,
  RemarkSeverity,
  RemarkStatus,
  WorkspaceRemarkItem,
} from '../types/app';
import {
  ASSESSMENT_POSTURE,
  ASSESSMENT_STRENGTHS,
  DEFAULT_WORKSPACE_REMARKS,
} from '../services/remarksDefaults';

interface RemarksTabProps {
  remarks: WorkspaceRemarkItem[];
  currentUserEmail: string;
  canEdit: boolean;
  canDelete: boolean;
  onSaveRemarks: (items: WorkspaceRemarkItem[], detail: string) => Promise<void>;
}

const CATEGORIES: RemarkCategory[] = [
  'Data Safety',
  'Limits',
  'Security',
  'Testing',
  'Verification',
  'Documentation',
  'Operations',
];

const SEVERITIES: RemarkSeverity[] = ['High', 'Medium', 'Low', 'Note'];
const STATUSES: RemarkStatus[] = ['Open', 'In Progress', 'Resolved', 'Acknowledged'];

function formatRemarkDate(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso.slice(0, 10) || '—';
  return d.toLocaleDateString('en-MY', {
    year: 'numeric',
    month: 'short',
    day: 'numeric',
  });
}

function StatusLabel({ status }: { status: RemarkStatus }) {
  if (status === 'Resolved') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--ok)] whitespace-nowrap">
        <CheckCircle2 className="w-3.5 h-3.5 shrink-0" />
        <span>Resolved</span>
      </span>
    );
  }
  if (status === 'In Progress') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--warn)] whitespace-nowrap">
        <Clock className="w-3.5 h-3.5 shrink-0" />
        <span>In Progress</span>
      </span>
    );
  }
  if (status === 'Acknowledged') {
    return (
      <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--accent)] whitespace-nowrap">
        <Info className="w-3.5 h-3.5 shrink-0" />
        <span>Acknowledged</span>
      </span>
    );
  }
  return (
    <span className="inline-flex items-center gap-1.5 text-xs font-semibold text-[var(--bad)] whitespace-nowrap">
      <CircleAlert className="w-3.5 h-3.5 shrink-0" />
      <span>Open</span>
    </span>
  );
}

export const RemarksTab: React.FC<RemarksTabProps> = ({
  remarks,
  currentUserEmail,
  canEdit,
  canDelete,
  onSaveRemarks,
}) => {
  const [statusFilter, setStatusFilter] = useState<'All' | RemarkStatus>('All');
  const [searchQuery, setSearchQuery] = useState('');
  const [saving, setSaving] = useState(false);

  const [showAddForm, setShowAddForm] = useState(false);
  const [newTitle, setNewTitle] = useState('');
  const [newCategory, setNewCategory] = useState<RemarkCategory>('Operations');
  const [newSeverity, setNewSeverity] = useState<RemarkSeverity>('Medium');
  const [newDetail, setNewDetail] = useState('');
  const [newNote, setNewNote] = useState('');

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editDetail, setEditDetail] = useState('');
  const [editNote, setEditNote] = useState('');
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [confirmRestore, setConfirmRestore] = useState(false);

  const counts = useMemo(() => {
    let open = 0;
    let inProgress = 0;
    let resolved = 0;
    for (const r of remarks) {
      if (r.status === 'Open') open += 1;
      else if (r.status === 'In Progress') inProgress += 1;
      else if (r.status === 'Resolved') resolved += 1;
    }
    return { total: remarks.length, open, inProgress, resolved };
  }, [remarks]);

  const filteredRemarks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return remarks.filter((item) => {
      if (statusFilter !== 'All' && item.status !== statusFilter) return false;
      if (!q) return true;
      return (
        item.title.toLowerCase().includes(q) ||
        item.category.toLowerCase().includes(q) ||
        item.detail.toLowerCase().includes(q) ||
        item.note.toLowerCase().includes(q)
      );
    });
  }, [remarks, statusFilter, searchQuery]);

  const missingBaselineCount = useMemo(() => {
    const ids = new Set(remarks.map((r) => r.id));
    return DEFAULT_WORKSPACE_REMARKS.filter((d) => !ids.has(d.id)).length;
  }, [remarks]);

  const handleAddSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!canEdit || saving) return;
    const title = newTitle.trim();
    const detail = newDetail.trim();
    if (!title || !detail) return;

    const nextItem: WorkspaceRemarkItem = {
      id: `rem_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      title,
      category: newCategory,
      severity: newSeverity,
      status: 'Open',
      detail,
      note: newNote.trim(),
      source: 'custom',
      authorEmail: currentUserEmail || 'workspace-user',
      updatedAt: new Date().toISOString(),
    };

    setSaving(true);
    try {
      await onSaveRemarks([nextItem, ...remarks], `Added remark "${title}"`);
      setNewTitle('');
      setNewDetail('');
      setNewNote('');
      setNewCategory('Operations');
      setNewSeverity('Medium');
      setShowAddForm(false);
    } finally {
      setSaving(false);
    }
  };

  const handleStatusChange = async (id: string, nextStatus: RemarkStatus) => {
    if (!canEdit || saving) return;
    const target = remarks.find((r) => r.id === id);
    if (!target || target.status === nextStatus) return;

    const nextList = remarks.map((r) =>
      r.id === id
        ? {
            ...r,
            status: nextStatus,
            updatedAt: new Date().toISOString(),
            authorEmail: currentUserEmail || r.authorEmail,
          }
        : r,
    );
    setSaving(true);
    try {
      await onSaveRemarks(nextList, `Marked "${target.title}" as ${nextStatus}`);
    } finally {
      setSaving(false);
    }
  };

  const startEditing = (item: WorkspaceRemarkItem) => {
    setEditingId(item.id);
    setEditTitle(item.title);
    setEditDetail(item.detail);
    setEditNote(item.note);
    setConfirmDeleteId(null);
  };

  const handleSaveEdit = async (id: string) => {
    if (!canEdit || saving) return;
    const title = editTitle.trim();
    const detail = editDetail.trim();
    if (!title || !detail) return;

    const nextList = remarks.map((r) =>
      r.id === id
        ? {
            ...r,
            title,
            detail,
            note: editNote.trim(),
            updatedAt: new Date().toISOString(),
            authorEmail: currentUserEmail || r.authorEmail,
          }
        : r,
    );
    setSaving(true);
    try {
      await onSaveRemarks(nextList, `Updated remark "${title}"`);
      setEditingId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!canDelete || saving) return;
    const target = remarks.find((r) => r.id === id);
    if (!target) return;

    const nextList = remarks.filter((r) => r.id !== id);
    setSaving(true);
    try {
      await onSaveRemarks(nextList, `Removed remark "${target.title}"`);
      setConfirmDeleteId(null);
    } finally {
      setSaving(false);
    }
  };

  const handleRestoreBaseline = async () => {
    if (!canEdit || saving) return;
    const byId = new Map(remarks.map((r) => [r.id, r]));
    const customItems = remarks.filter((r) => r.source !== 'assessment');
    const restoredDefaults = DEFAULT_WORKSPACE_REMARKS.map((d) => byId.get(d.id) || d);
    const merged = [...customItems, ...restoredDefaults];
    setSaving(true);
    try {
      await onSaveRemarks(merged, 'Restored missing baseline assessment remarks');
      setConfirmRestore(false);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="max-w-[1140px] mx-auto px-4 sm:px-6 py-6 space-y-6">
      {/* Page Header */}
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <h1 className="font-display text-2xl font-bold tracking-tight text-[var(--ink)]">
            Workspace Remarks &amp; Assessment
          </h1>
          <p className="text-sm text-[var(--muted)] mt-1">
            Honest readiness review, verified strengths, known limitations, and tracked operational notes.
          </p>
        </div>

        {canEdit && (
          <button
            type="button"
            onClick={() => setShowAddForm((v) => !v)}
            className="min-h-[40px] px-4 py-2 rounded-lg oh-btn-primary text-sm inline-flex items-center gap-2 cursor-pointer whitespace-nowrap shrink-0"
          >
            <Plus className="w-4 h-4 shrink-0" />
            <span>{showAddForm ? 'Close Form' : 'Add Remark'}</span>
          </button>
        )}
      </div>

      {/* Summary KPI Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="oh-panel rounded-xl p-4">
          <div className="text-xs text-[var(--muted)]">Tracked Remarks</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--ink)] mt-1">
            {counts.total}
          </div>
        </div>
        <div className="oh-panel rounded-xl p-4">
          <div className="text-xs text-[var(--muted)]">Open Items</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--bad)] mt-1">
            {counts.open}
          </div>
        </div>
        <div className="oh-panel rounded-xl p-4">
          <div className="text-xs text-[var(--muted)]">In Progress</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--warn)] mt-1">
            {counts.inProgress}
          </div>
        </div>
        <div className="oh-panel rounded-xl p-4">
          <div className="text-xs text-[var(--muted)]">Resolved</div>
          <div className="text-2xl font-bold font-mono-num text-[var(--ok)] mt-1">
            {counts.resolved}
          </div>
        </div>
      </div>

      {/* Assessment Overview Split */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6 items-stretch">
        <section className="oh-panel rounded-xl p-5 flex flex-col">
          <div className="pb-3 border-b border-[var(--line)]">
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              What works well
            </h2>
            <p className="text-xs text-[var(--muted)] mt-0.5">
              Verified capabilities in the current workspace
            </p>
          </div>
          <ul className="divide-y divide-[var(--line)] flex-1">
            {ASSESSMENT_STRENGTHS.map((s) => (
              <li key={s.title} className="py-3 first:pt-3 last:pb-0">
                <div className="text-sm font-semibold text-[var(--ink)]">{s.title}</div>
                <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">{s.detail}</p>
              </li>
            ))}
          </ul>
        </section>

        <section className="oh-panel rounded-xl p-5 flex flex-col justify-between gap-5">
          <div>
            <div className="pb-3 border-b border-[var(--line)]">
              <h2 className="font-display text-base font-semibold text-[var(--ink)]">
                {ASSESSMENT_POSTURE.suitingTitle}
              </h2>
              <p className="text-xs text-[var(--muted)] mt-0.5">
                Practical scope before wider team rollout
              </p>
            </div>
            <p className="text-sm text-[var(--ink)]/90 mt-3 leading-relaxed">
              {ASSESSMENT_POSTURE.suitingBody}
            </p>
          </div>

          <div className="pt-4 border-t border-[var(--line)]">
            <h3 className="text-sm font-semibold text-[var(--ink)]">
              What it takes to be dependable
            </h3>
            <p className="text-sm text-[var(--muted)] mt-1.5 leading-relaxed">
              {ASSESSMENT_POSTURE.roadmapSummary}
            </p>
          </div>
        </section>
      </div>

      {/* Tracked Remarks List */}
      <section className="oh-panel rounded-xl overflow-hidden">
        <div className="px-5 py-4 border-b border-[var(--line)] flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-[var(--ink)]">
              Remarks &amp; Follow-up Log
            </h2>
            <div className="text-xs text-[var(--muted)] mt-0.5 font-mono-num">
              {filteredRemarks.length} of {remarks.length} item{remarks.length === 1 ? '' : 's'} shown
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <div
              role="group"
              aria-label="Filter remarks by status"
              className="inline-flex items-center gap-1 p-1 rounded-lg bg-[var(--field)] border border-[var(--line)]"
            >
              {(['All', ...STATUSES] as const).map((st) => {
                const active = statusFilter === st;
                return (
                  <button
                    key={st}
                    type="button"
                    onClick={() => setStatusFilter(st)}
                    className={`px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap shrink-0 ${
                      active
                        ? 'bg-[var(--panel)] text-[var(--ink)] shadow-sm border border-[var(--line)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {st}
                  </button>
                );
              })}
            </div>

            <div className="relative">
              <Search className="w-3.5 h-3.5 text-[var(--muted)] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="search"
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Filter remarks…"
                aria-label="Search remarks"
                className="oh-field rounded-lg pl-8 pr-3 py-1.5 text-sm w-48 sm:w-56"
              />
            </div>

            {canEdit && missingBaselineCount > 0 && (
              confirmRestore ? (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={saving}
                    onClick={handleRestoreBaseline}
                    className="min-h-[34px] px-3 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Confirm Restore ({missingBaselineCount})
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmRestore(false)}
                    className="min-h-[34px] px-2.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmRestore(true)}
                  className="min-h-[34px] px-3 py-1.5 rounded-lg oh-btn-alt text-xs inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
                >
                  <RotateCcw className="w-3.5 h-3.5 shrink-0" />
                  <span>Restore Baseline</span>
                </button>
              )
            )}
          </div>
        </div>

        {/* Inline Add Form */}
        {showAddForm && canEdit && (
          <form
            onSubmit={handleAddSubmit}
            className="p-5 border-b border-[var(--line)] bg-[var(--field)]/60 space-y-4"
          >
            <div className="grid grid-cols-1 md:grid-cols-4 gap-3">
              <div className="md:col-span-2">
                <label
                  htmlFor="remark-title"
                  className="block text-xs font-medium text-[var(--muted)] mb-1"
                >
                  Remark Title
                </label>
                <input
                  id="remark-title"
                  type="text"
                  required
                  maxLength={180}
                  value={newTitle}
                  onChange={(e) => setNewTitle(e.target.value)}
                  placeholder="Short summary of finding, limitation, or reminder"
                  className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="remark-category"
                  className="block text-xs font-medium text-[var(--muted)] mb-1"
                >
                  Area
                </label>
                <select
                  id="remark-category"
                  value={newCategory}
                  onChange={(e) => setNewCategory(e.target.value as RemarkCategory)}
                  className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {c}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label
                  htmlFor="remark-severity"
                  className="block text-xs font-medium text-[var(--muted)] mb-1"
                >
                  Priority
                </label>
                <select
                  id="remark-severity"
                  value={newSeverity}
                  onChange={(e) => setNewSeverity(e.target.value as RemarkSeverity)}
                  className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                >
                  {SEVERITIES.map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              <div>
                <label
                  htmlFor="remark-detail"
                  className="block text-xs font-medium text-[var(--muted)] mb-1"
                >
                  Details
                </label>
                <textarea
                  id="remark-detail"
                  required
                  rows={3}
                  maxLength={1200}
                  value={newDetail}
                  onChange={(e) => setNewDetail(e.target.value)}
                  placeholder="Describe what happens and why it matters…"
                  className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                />
              </div>

              <div>
                <label
                  htmlFor="remark-note"
                  className="block text-xs font-medium text-[var(--muted)] mb-1"
                >
                  Follow-up / Action Note (optional)
                </label>
                <textarea
                  id="remark-note"
                  rows={3}
                  maxLength={600}
                  value={newNote}
                  onChange={(e) => setNewNote(e.target.value)}
                  placeholder="Next step, owner, or workaround…"
                  className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                />
              </div>
            </div>

            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                onClick={() => setShowAddForm(false)}
                className="min-h-[38px] px-4 py-1.5 rounded-lg oh-btn-alt text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={saving || !newTitle.trim() || !newDetail.trim()}
                className="min-h-[38px] px-4 py-1.5 rounded-lg oh-btn-primary text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                {saving ? 'Saving…' : 'Save Remark'}
              </button>
            </div>
          </form>
        )}

        {/* List Rows */}
        {filteredRemarks.length === 0 ? (
          <div className="p-8 text-center">
            <p className="text-sm text-[var(--muted)]">
              No remarks match the current filter.
            </p>
            {(statusFilter !== 'All' || searchQuery) && (
              <button
                type="button"
                onClick={() => {
                  setStatusFilter('All');
                  setSearchQuery('');
                }}
                className="mt-3 min-h-[38px] px-4 py-1.5 rounded-lg oh-btn-alt text-sm cursor-pointer whitespace-nowrap shrink-0"
              >
                Clear filters
              </button>
            )}
          </div>
        ) : (
          <ul className="divide-y divide-[var(--line)]">
            {filteredRemarks.map((item) => {
              const isEditing = editingId === item.id;
              const isConfirmingDelete = confirmDeleteId === item.id;

              return (
                <li key={item.id} className="p-5 space-y-2.5">
                  {/* Quiet Metadata Header */}
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2 text-xs text-[var(--muted)]">
                      <StatusLabel status={item.status} />
                      <span aria-hidden="true">·</span>
                      <span className="font-medium text-[var(--ink)]/80">{item.category}</span>
                      <span aria-hidden="true">·</span>
                      <span>Priority: {item.severity}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.source === 'assessment' ? 'Assessment baseline' : 'Team note'}</span>
                      <span aria-hidden="true">·</span>
                      <span className="font-mono-num">{formatRemarkDate(item.updatedAt)}</span>
                    </div>

                    {canEdit && !isEditing && (
                      <div className="flex flex-wrap items-center gap-2">
                        <select
                          aria-label={`Status for ${item.title}`}
                          value={item.status}
                          disabled={saving}
                          onChange={(e) =>
                            handleStatusChange(item.id, e.target.value as RemarkStatus)
                          }
                          className="oh-field rounded-lg px-2.5 py-1 text-xs cursor-pointer"
                        >
                          {STATUSES.map((s) => (
                            <option key={s} value={s}>
                              {s}
                            </option>
                          ))}
                        </select>

                        <button
                          type="button"
                          onClick={() => startEditing(item)}
                          className="min-h-[32px] px-2.5 py-1 rounded-lg oh-btn-alt text-xs inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                        >
                          <Pencil className="w-3 h-3 shrink-0" />
                          <span>Edit Note</span>
                        </button>

                        {canDelete && (
                          isConfirmingDelete ? (
                            <div className="inline-flex items-center gap-1">
                              <button
                                type="button"
                                disabled={saving}
                                onClick={() => handleDelete(item.id)}
                                className="min-h-[32px] px-2.5 py-1 rounded-lg oh-btn-danger text-xs cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Confirm Remove
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteId(null)}
                                className="min-h-[32px] px-2 py-1 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <button
                              type="button"
                              aria-label={`Remove ${item.title}`}
                              onClick={() => setConfirmDeleteId(item.id)}
                              className="min-h-[32px] px-2 py-1 rounded-lg text-xs text-[var(--muted)] hover:text-[var(--bad)] hover:bg-[var(--badbg)] transition-colors inline-flex items-center gap-1 cursor-pointer whitespace-nowrap shrink-0"
                            >
                              <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            </button>
                          )
                        )}
                      </div>
                    )}
                  </div>

                  {isEditing ? (
                    <div className="pt-2 space-y-3">
                      <div>
                        <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                          Title
                        </label>
                        <input
                          type="text"
                          maxLength={180}
                          value={editTitle}
                          onChange={(e) => setEditTitle(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                          Details
                        </label>
                        <textarea
                          rows={2}
                          maxLength={1200}
                          value={editDetail}
                          onChange={(e) => setEditDetail(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                        />
                      </div>
                      <div>
                        <label className="block text-xs font-medium text-[var(--muted)] mb-1">
                          Action / Resolution Note
                        </label>
                        <textarea
                          rows={2}
                          maxLength={600}
                          value={editNote}
                          onChange={(e) => setEditNote(e.target.value)}
                          className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                        />
                      </div>
                      <div className="flex items-center justify-end gap-2">
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer whitespace-nowrap shrink-0"
                        >
                          Cancel
                        </button>
                        <button
                          type="button"
                          disabled={saving || !editTitle.trim() || !editDetail.trim()}
                          onClick={() => handleSaveEdit(item.id)}
                          className="min-h-[36px] px-3 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer whitespace-nowrap shrink-0"
                        >
                          {saving ? 'Saving…' : 'Save Changes'}
                        </button>
                      </div>
                    </div>
                  ) : (
                    <>
                      <h3 className="text-base font-semibold text-[var(--ink)]">{item.title}</h3>
                      <p className="text-sm text-[var(--ink)]/90 leading-relaxed max-w-[75ch]">
                        {item.detail}
                      </p>
                      {item.note && (
                        <p className="text-xs text-[var(--muted)] leading-relaxed pt-1">
                          <span className="font-semibold text-[var(--ink)]/80">Action note:</span>{' '}
                          {item.note}
                        </p>
                      )}
                    </>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>
    </div>
  );
};

