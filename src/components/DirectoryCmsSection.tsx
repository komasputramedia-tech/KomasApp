import { useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import {
  ArrowDown,
  ArrowUp,
  Blocks,
  BookOpen,
  Check,
  Cloud,
  Copy,
  Database,
  Eye,
  EyeOff,
  FileCode2,
  Globe,
  HardDrive,
  Loader2,
  Pencil,
  Plus,
  RotateCcw,
  Trash2,
  Upload,
} from 'lucide-react';
import { auth, googleAuthProvider } from '../lib/firebase';
import {
  reorderDirectoryCards,
  slugifyPluginId,
  validateDirectoryCardDraft,
} from '../plugins/directoryCmsLogic';
import {
  deleteDirectoryCardFromFirestore,
  fetchDirectoryCardsFromFirestore,
  pushDirectoryCardsToFirestore,
  saveDirectoryCardToFirestore,
} from '../plugins/directoryCmsService';
import { CUSTOM_NATIVE_PLUGINS } from '../plugins/registry';
import type {
  DirectoryCardConfig,
  PluginAccent,
  PluginCardKind,
  PluginIconName,
  PluginVisibility,
} from '../plugins/types';
import { formatAuthErrorMessage } from '../services/authError';

interface DirectoryCmsSectionProps {
  cards: DirectoryCardConfig[];
  localEngine: 'sqlite' | 'json' | 'browser';
  localDbPath: string;
  onSaveCards: (next: DirectoryCardConfig[]) => Promise<void>;
  onResetCards: () => Promise<void>;
  onOpenCard: (card: DirectoryCardConfig) => void;
}

const ACCENT_OPTIONS: Array<{ value: PluginAccent; label: string }> = [
  { value: 'emerald', label: 'Emerald Green' },
  { value: 'amber', label: 'Gold / Amber' },
  { value: 'sky', label: 'Royal / Sky Blue' },
  { value: 'indigo', label: 'Indigo' },
  { value: 'rose', label: 'Rose' },
];

const ICON_OPTIONS: Array<{ value: PluginIconName; label: string }> = [
  { value: 'blocks', label: 'Blocks (Plugin)' },
  { value: 'globe', label: 'Globe (Web App)' },
  { value: 'filecode', label: 'File Code (HTML)' },
  { value: 'database', label: 'Database (Records)' },
  { value: 'wrench', label: 'Wrench (Utility)' },
  { value: 'images', label: 'Images' },
  { value: 'calculator', label: 'Calculator' },
  { value: 'sparkles', label: 'Sparkles (AI)' },
  { value: 'package', label: 'Package (Operations)' },
];

const AI_STUDIO_PLUGIN_PROMPT = `Build a self-contained React + TypeScript plugin component for Komas Kroma Studio:
- Export a functional component accepting PluginComponentProps ({ pluginId, card, branding, theme, onBackToDirectory, storage }).
- Use Tailwind CSS classes supporting both light and dark mode (dark:...).
- Persist records with storage.listRecords(), storage.saveRecord({ recordKey, title, payload, visibility: 'team' }), and storage.deleteRecord(id) so data works in both Local PC SQLite and Central Firestore DB.`;

export function DirectoryCmsSection({
  cards,
  localEngine,
  localDbPath,
  onSaveCards,
  onResetCards,
  onOpenCard,
}: DirectoryCmsSectionProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [showAddForm, setShowAddForm] = useState(false);

  const [idInput, setIdInput] = useState('');
  const [kind, setKind] = useState<PluginCardKind>('iframe-url');
  const [title, setTitle] = useState('');
  const [badge, setBadge] = useState('05 · Studio Add-On');
  const [description, setDescription] = useState('');
  const [footerLabel, setFooterLabel] = useState('Plug & Play App');
  const [ctaLabel, setCtaLabel] = useState('Open App');
  const [accent, setAccent] = useState<PluginAccent>('sky');
  const [icon, setIcon] = useState<PluginIconName>('blocks');
  const [target, setTarget] = useState('');
  const [htmlContent, setHtmlContent] = useState('');
  const [coverImage, setCoverImage] = useState('');
  const [visibility, setVisibility] = useState<PluginVisibility>('public');

  const [formError, setFormError] = useState<string | null>(null);
  const [statusMsg, setStatusMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [busySync, setBusySync] = useState(false);
  const [copiedPrompt, setCopiedPrompt] = useState(false);

  const [cloudUser, setCloudUser] = useState<{ email: string; uid: string } | null>(null);
  const htmlFileRef = useRef<HTMLInputElement | null>(null);
  const coverFileRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    return onAuthStateChanged(auth, (fbUser) => {
      if (fbUser && fbUser.emailVerified) {
        setCloudUser({ email: fbUser.email || fbUser.uid, uid: fbUser.uid });
      } else {
        setCloudUser(null);
      }
    });
  }, []);

  const clearForm = () => {
    setEditingId(null);
    setIdInput('');
    setKind('iframe-url');
    setTitle('');
    setBadge(`0${cards.length + 1} · Studio Add-On`);
    setDescription('');
    setFooterLabel('Plug & Play App');
    setCtaLabel('Open App');
    setAccent('sky');
    setIcon('blocks');
    setTarget('');
    setHtmlContent('');
    setCoverImage('');
    setVisibility('public');
    setFormError(null);
  };

  const startEdit = (card: DirectoryCardConfig) => {
    setEditingId(card.id);
    setShowAddForm(true);
    setIdInput(card.id);
    setKind(card.kind);
    setTitle(card.title);
    setBadge(card.badge);
    setDescription(card.description);
    setFooterLabel(card.footerLabel);
    setCtaLabel(card.ctaLabel);
    setAccent(card.accent);
    setIcon(card.icon);
    setTarget(card.target);
    setHtmlContent(card.htmlContent);
    setCoverImage(card.coverImage);
    setVisibility(card.visibility);
    setFormError(null);
  };

  const handleSaveCardForm = async (e: React.FormEvent) => {
    e.preventDefault();
    setFormError(null);
    setStatusMsg(null);

    const resolvedId = editingId || slugifyPluginId(idInput || title);
    const resolvedTarget =
      kind === 'builtin' || kind === 'html-widget'
        ? resolvedId
        : kind === 'native-plugin'
          ? target.trim() || resolvedId
          : target.trim();

    const validation = validateDirectoryCardDraft({
      id: resolvedId,
      kind,
      title,
      target: resolvedTarget,
      htmlContent,
      coverImage,
    });
    if (validation.ok === false) {
      setFormError(validation.error);
      return;
    }

    const existing = cards.find((c) => c.id === resolvedId);
    const nextCard: DirectoryCardConfig = {
      id: resolvedId,
      kind: existing?.builtin ? 'builtin' : kind,
      title: title.trim(),
      badge: badge.trim(),
      description: description.trim(),
      footerLabel: footerLabel.trim() || 'Plugin App',
      ctaLabel: ctaLabel.trim() || 'Open App',
      accent,
      icon,
      target: resolvedTarget,
      htmlContent: kind === 'html-widget' ? htmlContent : '',
      coverImage: coverImage.trim(),
      visibility,
      enabled: existing ? existing.enabled : true,
      order: existing ? existing.order : (cards.length + 1) * 10,
      builtin: existing ? existing.builtin : false,
      updatedAt: new Date().toISOString(),
    };

    const nextList = existing
      ? cards.map((c) => (c.id === resolvedId ? nextCard : c))
      : [...cards, nextCard];

    await onSaveCards(nextList);

    if (cloudUser) {
      try {
        await saveDirectoryCardToFirestore(nextCard);
        setStatusMsg({
          ok: true,
          text: `Saved "${nextCard.title}" locally and synced to Central Firestore.`,
        });
      } catch (err) {
        setStatusMsg({
          ok: false,
          text: `Saved locally, but Central Firestore sync failed: ${formatAuthErrorMessage(err)}`,
        });
      }
    } else {
      setStatusMsg({
        ok: true,
        text: `Saved "${nextCard.title}" to Local ${localEngine === 'sqlite' ? 'SQLite' : 'storage'}.`,
      });
    }

    setShowAddForm(false);
    clearForm();
  };

  const handleToggleEnabled = async (card: DirectoryCardConfig) => {
    const updated = { ...card, enabled: !card.enabled, updatedAt: new Date().toISOString() };
    await onSaveCards(cards.map((c) => (c.id === card.id ? updated : c)));
    if (cloudUser) {
      try {
        await saveDirectoryCardToFirestore(updated);
      } catch {
        // Keep local save
      }
    }
  };

  const handleMove = async (cardId: string, dir: 'up' | 'down') => {
    const reordered = reorderDirectoryCards(cards, cardId, dir);
    await onSaveCards(reordered);
  };

  const handleDeleteCard = async (card: DirectoryCardConfig) => {
    if (card.builtin) return;
    const next = cards.filter((c) => c.id !== card.id);
    await onSaveCards(next);
    if (cloudUser) {
      try {
        await deleteDirectoryCardFromFirestore(card.id);
      } catch {
        // Ignore if not in cloud
      }
    }
    setStatusMsg({ ok: true, text: `Removed "${card.title}" from Main Directory.` });
  };

  const handlePushToCloud = async () => {
    setBusySync(true);
    setStatusMsg(null);
    try {
      const count = await pushDirectoryCardsToFirestore(cards);
      setStatusMsg({
        ok: true,
        text: `Pushed ${count} directory cards from this PC to Central Firestore.`,
      });
    } catch (err) {
      setStatusMsg({ ok: false, text: formatAuthErrorMessage(err) });
    } finally {
      setBusySync(false);
    }
  };

  const handlePullFromCloud = async () => {
    setBusySync(true);
    setStatusMsg(null);
    try {
      const cloudCards = await fetchDirectoryCardsFromFirestore({
        includeStaffAndAdmin: true,
      });
      if (cloudCards.length === 0) {
        setStatusMsg({
          ok: true,
          text: 'Central Firestore has no custom directory_cards saved yet. Push your current cards first.',
        });
        return;
      }
      await onSaveCards(cloudCards);
      setStatusMsg({
        ok: true,
        text: `Pulled ${cloudCards.length} directory cards from Central Firestore onto this PC.`,
      });
    } catch (err) {
      setStatusMsg({ ok: false, text: formatAuthErrorMessage(err) });
    } finally {
      setBusySync(false);
    }
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(AI_STUDIO_PLUGIN_PROMPT);
      setCopiedPrompt(true);
      setTimeout(() => setCopiedPrompt(false), 1800);
    } catch {
      // Ignore
    }
  };

  return (
    <section className="p-6 rounded-xl border border-emerald-600/25 dark:border-emerald-500/30 bg-white dark:bg-[#0B1520] space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex items-center gap-2">
            <Blocks className="w-4 h-4 text-[#008744] dark:text-emerald-400" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              00. Main Directory CMS &amp; Plug-and-Play App Hub
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
            Control all cards on your front page. Add future AI Studio apps via <strong>Embedded URL</strong>, <strong>New Tab Link</strong>, <strong>Single-File HTML Widget</strong>, or drop-in <strong>Native Plugins</strong> in <code className="font-mono">src/plugins/</code>.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => {
              clearForm();
              setShowAddForm((prev) => !prev);
            }}
            className="px-3.5 py-2 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
          >
            <Plus className="w-3.5 h-3.5" />
            {showAddForm ? 'Close Form' : 'Add App Card'}
          </button>

          <button
            type="button"
            onClick={() => {
              void onResetCards();
              setStatusMsg({ ok: true, text: 'Restored default 4 built-in directory cards.' });
            }}
            className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Defaults
          </button>
        </div>
      </div>

      {/* Central Firestore <-> Local PC SQLite Sync Strip */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] flex flex-wrap items-center justify-between gap-4">
        <div className="flex flex-wrap items-center gap-4 text-xs">
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <HardDrive className="w-3.5 h-3.5 text-[#008744] dark:text-emerald-400" />
            Local Store:{' '}
            <strong className="font-mono">
              {localEngine === 'sqlite' ? 'SQLite' : localEngine} ({localDbPath})
            </strong>
          </span>
          <span className="inline-flex items-center gap-1.5 text-slate-700 dark:text-slate-300">
            <Database className="w-3.5 h-3.5 text-[#0054A6] dark:text-sky-400" />
            Central Cloud:{' '}
            <strong>{cloudUser ? `Connected (${cloudUser.email})` : 'Offline / Not Signed In'}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {!cloudUser ? (
            <button
              type="button"
              onClick={async () => {
                setStatusMsg(null);
                try {
                  await signInWithPopup(auth, googleAuthProvider);
                } catch (err) {
                  setStatusMsg({ ok: false, text: formatAuthErrorMessage(err) });
                }
              }}
              className="px-3 py-1.5 text-xs font-semibold rounded-lg border border-blue-500/40 bg-blue-600/10 text-blue-700 dark:text-blue-300 hover:bg-blue-600/20 inline-flex items-center gap-1.5 cursor-pointer"
            >
              <Cloud className="w-3.5 h-3.5" />
              Connect Google for Central DB Sync
            </button>
          ) : (
            <>
              <button
                type="button"
                disabled={busySync}
                onClick={handlePushToCloud}
                className="px-3 py-1.5 text-xs font-semibold rounded-lg bg-[#008744] hover:brightness-110 text-white inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                {busySync ? <Loader2 className="w-3.5 h-3.5 animate-spin" /> : <Cloud className="w-3.5 h-3.5" />}
                Push Local → Central DB
              </button>
              <button
                type="button"
                disabled={busySync}
                onClick={handlePullFromCloud}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                Pull Central DB → Local PC
              </button>
              <button
                type="button"
                onClick={() => void signOut(auth)}
                className="px-2.5 py-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Sign out
              </button>
            </>
          )}
        </div>
      </div>

      {statusMsg && (
        <div
          className={`p-3 rounded-lg border text-xs ${
            statusMsg.ok
              ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-800 dark:text-emerald-200'
              : 'border-red-500/40 bg-red-500/10 text-red-700 dark:text-red-300'
          }`}
        >
          {statusMsg.text}
        </div>
      )}

      {/* Add / Edit Card Form */}
      {showAddForm && (
        <form
          onSubmit={handleSaveCardForm}
          className="p-5 rounded-xl border border-blue-500/30 bg-slate-50/80 dark:bg-[#060E17] space-y-4"
        >
          <div className="flex items-center justify-between gap-2">
            <h3 className="font-display text-sm font-bold text-slate-900 dark:text-white">
              {editingId ? `Edit Card: ${editingId}` : 'Add New App Card to Main Directory'}
            </h3>
            {editingId && (
              <button
                type="button"
                onClick={() => {
                  clearForm();
                  setShowAddForm(false);
                }}
                className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
              >
                Cancel Edit
              </button>
            )}
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Launch Mode
              </label>
              <select
                value={kind}
                disabled={Boolean(cards.find((c) => c.id === editingId)?.builtin)}
                onChange={(e) => setKind(e.target.value as PluginCardKind)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100 disabled:opacity-60"
              >
                <option value="iframe-url">Embedded AI Studio App (iframe)</option>
                <option value="external-url">External App Link (New Tab)</option>
                <option value="html-widget">Single-File HTML Widget</option>
                <option value="native-plugin">Native Plugin (src/plugins/)</option>
                {cards.find((c) => c.id === editingId)?.builtin && (
                  <option value="builtin">Built-in Core Suite</option>
                )}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                App Title
              </label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (!editingId && !idInput) {
                    // keep id editable separately
                  }
                }}
                placeholder="e.g. Loyalty Rewards CRM"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Card / Plugin ID
              </label>
              <input
                type="text"
                disabled={Boolean(editingId)}
                value={editingId || idInput}
                onChange={(e) => setIdInput(e.target.value)}
                placeholder={title ? slugifyPluginId(title) : 'loyalty-crm'}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 disabled:opacity-60"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Category Badge
              </label>
              <input
                type="text"
                value={badge}
                onChange={(e) => setBadge(e.target.value)}
                placeholder="05 · Customer Portal"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Button Text
              </label>
              <input
                type="text"
                required
                value={ctaLabel}
                onChange={(e) => setCtaLabel(e.target.value)}
                placeholder="Open App"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Footer Tag
              </label>
              <input
                type="text"
                value={footerLabel}
                onChange={(e) => setFooterLabel(e.target.value)}
                placeholder="Central DB · Plugin"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              />
            </div>
          </div>

          <div className="space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Description
            </label>
            <textarea
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short summary shown on the Main Directory card."
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
            />
          </div>

          {(kind === 'iframe-url' || kind === 'external-url') && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                App URL (https://...)
              </label>
              <input
                type="url"
                required
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                placeholder="https://ais-pre-....run.app"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          {kind === 'native-plugin' && (
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Registered Native Plugin ID (<code className="font-mono">src/plugins/registry.ts</code>)
              </label>
              <input
                type="text"
                value={target}
                onChange={(e) => setTarget(e.target.value)}
                list="registered-native-plugins"
                placeholder="sample-notes"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
              <datalist id="registered-native-plugins">
                {CUSTOM_NATIVE_PLUGINS.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.title}
                  </option>
                ))}
              </datalist>
            </div>
          )}

          {kind === 'html-widget' && (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Single-File HTML Source
                </label>
                <input
                  ref={htmlFileRef}
                  type="file"
                  accept=".html,.htm,text/html"
                  className="hidden"
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      setHtmlContent(await file.text());
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => htmlFileRef.current?.click()}
                  className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <Upload className="w-3 h-3" />
                  Load .html File
                </button>
              </div>
              <textarea
                rows={4}
                value={htmlContent}
                onChange={(e) => setHtmlContent(e.target.value)}
                placeholder="<!doctype html><html>...</html>"
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
              />
            </div>
          )}

          <div className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Accent Theme
              </label>
              <select
                value={accent}
                onChange={(e) => setAccent(e.target.value as PluginAccent)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {ACCENT_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Icon
              </label>
              <select
                value={icon}
                onChange={(e) => setIcon(e.target.value as PluginIconName)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                {ICON_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Audience Visibility
              </label>
              <select
                value={visibility}
                onChange={(e) => setVisibility(e.target.value as PluginVisibility)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
              >
                <option value="public">Public (Anyone)</option>
                <option value="staff">Staff (Signed-in Users)</option>
                <option value="admin">Admin Only</option>
              </select>
            </div>

            <div className="space-y-1">
              <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                Cover Image (URL or Upload)
              </label>
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  value={coverImage}
                  onChange={(e) => setCoverImage(e.target.value)}
                  placeholder="Optional https://..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-2.5 py-2 text-xs text-slate-900 dark:text-slate-100"
                />
                <input
                  ref={coverFileRef}
                  type="file"
                  accept="image/*"
                  className="hidden"
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) {
                      const reader = new FileReader();
                      reader.onload = () => setCoverImage(String(reader.result || ''));
                      reader.readAsDataURL(file);
                    }
                    e.target.value = '';
                  }}
                />
                <button
                  type="button"
                  onClick={() => coverFileRef.current?.click()}
                  title="Upload cover image"
                  className="p-2 rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer shrink-0"
                >
                  <Upload className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>
          </div>

          {formError && <p className="text-xs text-red-600 dark:text-red-400">{formError}</p>}

          <div className="flex items-center justify-end gap-2">
            <button
              type="button"
              onClick={() => {
                clearForm();
                setShowAddForm(false);
              }}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-4 py-2 text-xs font-semibold rounded-lg komas-brand-gradient text-white cursor-pointer shadow-sm"
            >
              {editingId ? 'Save Card Changes' : 'Create Directory Card'}
            </button>
          </div>
        </form>
      )}

      {/* Active Cards List */}
      <div className="space-y-2.5">
        {cards.map((card, idx) => (
          <div
            key={card.id}
            className={`p-3.5 rounded-xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
              card.enabled
                ? 'border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#060E17]'
                : 'border-dashed border-slate-300 dark:border-slate-800 bg-slate-100/60 dark:bg-[#050B12] opacity-70'
            }`}
          >
            <div className="min-w-0 space-y-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="font-display text-sm font-bold text-slate-900 dark:text-white">
                  {card.title}
                </span>
                <span className="text-[11px] font-mono px-2 py-0.5 rounded bg-slate-200/80 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                  {card.kind}
                </span>
                <span
                  className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                    card.visibility === 'public'
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                      : card.visibility === 'staff'
                        ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                        : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                  }`}
                >
                  {card.visibility}
                </span>
                {card.builtin && (
                  <span className="text-[11px] font-medium px-2 py-0.5 rounded bg-slate-900/10 dark:bg-white/10 text-slate-700 dark:text-slate-300">
                    Core Suite
                  </span>
                )}
              </div>
              <p className="text-xs text-slate-600 dark:text-slate-400 truncate max-w-2xl">
                {card.description || card.target}
              </p>
            </div>

            <div className="flex flex-wrap items-center gap-1.5 shrink-0">
              <button
                type="button"
                disabled={idx === 0}
                onClick={() => void handleMove(card.id, 'up')}
                title="Move up"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                disabled={idx === cards.length - 1}
                onClick={() => void handleMove(card.id, 'down')}
                title="Move down"
                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-35 cursor-pointer"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => void handleToggleEnabled(card)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
              >
                {card.enabled ? <Eye className="w-3.5 h-3.5" /> : <EyeOff className="w-3.5 h-3.5" />}
                {card.enabled ? 'Visible' : 'Hidden'}
              </button>
              <button
                type="button"
                onClick={() => onOpenCard(card)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20 inline-flex items-center gap-1 cursor-pointer"
              >
                <Globe className="w-3.5 h-3.5" />
                Open
              </button>
              <button
                type="button"
                onClick={() => startEdit(card)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
              >
                <Pencil className="w-3.5 h-3.5" />
                Edit
              </button>
              {!card.builtin && (
                <button
                  type="button"
                  onClick={() => void handleDeleteCard(card)}
                  aria-label="Delete card"
                  className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>
        ))}
      </div>

      {/* Quick Plugin Developer Prompt & Cookbook Reference */}
      <div className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] space-y-3">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <BookOpen className="w-4 h-4 text-[#B45309] dark:text-amber-300" />
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Plugin Developer Cookbook &amp; AI Studio Prompt (<span className="font-mono">PLUGIN_COOKBOOK.md</span>)
            </h3>
          </div>
          <button
            type="button"
            onClick={handleCopyPrompt}
            className="px-3 py-1.5 text-xs font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            {copiedPrompt ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
            {copiedPrompt ? 'Copied Prompt' : 'Copy AI Studio Plugin Prompt'}
          </button>
        </div>
        <p className="text-xs text-slate-600 dark:text-slate-400 leading-relaxed">
          Use <code className="font-mono">PLUGIN_COOKBOOK.md</code> (and starter template <code className="font-mono">src/plugins/_template/SamplePlugin.tsx</code>) when building your next app in AI Studio so it drops straight into <code className="font-mono">src/plugins/</code> and shares this Central DB + Local PC SQLite storage.
        </p>
        <div className="flex items-center gap-2 text-[11px] font-mono text-slate-500 dark:text-slate-400">
          <FileCode2 className="w-3.5 h-3.5 shrink-0" />
          <span>src/plugins/registry.ts · src/plugins/pluginDataService.ts · PLUGIN_COOKBOOK.md</span>
        </div>
      </div>
    </section>
  );
}
