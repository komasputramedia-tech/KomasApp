import { useCallback, useEffect, useRef, useState } from 'react';
import {
  Activity,
  BarChart3,
  Check,
  Copy,
  Download,
  ExternalLink,
  FileCode2,
  Image as ImageIcon,
  Link2,
  Pause,
  Pencil,
  Play,
  Plus,
  Power,
  QrCode,
  RefreshCw,
  RotateCcw,
  Terminal,
  Trash2,
  Upload,
} from 'lucide-react';
import type {
  AiEndpointInfo,
  DecodedQrRecord,
  DynamicShortLinkRecord,
  GeneratedImageRecord,
  PublicShortLinkRecord,
  SavedQrRecord,
  StudioBranding,
} from '../types/studio';
import {
  downloadCookbookHtml,
  downloadStopServer5002Bat,
  downloadWindowsBat,
} from '../utils/pcLauncherFiles';
import type { DirectoryCardConfig } from '../plugins/types';
import { DirectoryCmsSection } from './DirectoryCmsSection';
import { UserManagementSection } from './UserManagementSection';

interface SettingsPageProps {
  branding: StudioBranding;
  onUpdateBranding: (next: StudioBranding) => void;
  onResetBranding: () => void;
  publicShortLinks: PublicShortLinkRecord[];
  onDeletePublicShortLink: (id: string) => void;
  onSendUrlToQr: (url: string) => void;
  savedImages: GeneratedImageRecord[];
  savedQrCodes: SavedQrRecord[];
  scanHistory: DecodedQrRecord[];
  onImportBackup: (raw: unknown) => void;
  directoryCards: DirectoryCardConfig[];
  localPluginEngine: 'sqlite' | 'json' | 'browser';
  localPluginDbPath: string;
  onSaveDirectoryCards: (next: DirectoryCardConfig[]) => Promise<void>;
  onResetDirectoryCards: () => Promise<void>;
  onOpenDirectoryCard: (card: DirectoryCardConfig) => void;
  authUser?: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    firestoreRole: string | null;
    firestoreActive: boolean | null;
  } | null;
  isSuperAdmin?: boolean;
  authBusy?: boolean;
  onGoogleSignIn?: () => void;
}

export function SettingsPage({
  branding,
  onUpdateBranding,
  onResetBranding,
  publicShortLinks,
  onDeletePublicShortLink,
  onSendUrlToQr,
  savedImages,
  savedQrCodes,
  scanHistory,
  onImportBackup,
  directoryCards,
  localPluginEngine,
  localPluginDbPath,
  onSaveDirectoryCards,
  onResetDirectoryCards,
  onOpenDirectoryCard,
  authUser = null,
  isSuperAdmin = false,
  authBusy = false,
  onGoogleSignIn = () => {},
}: SettingsPageProps) {
  const [endpoints, setEndpoints] = useState<AiEndpointInfo[]>([]);
  const [dynamicLinks, setDynamicLinks] = useState<DynamicShortLinkRecord[]>([]);
  const [publicBaseUrl, setPublicBaseUrl] = useState<string>(window.location.origin);
  const [loadingLinks, setLoadingLinks] = useState(false);

  const [newTargetUrl, setNewTargetUrl] = useState('');
  const [newSlug, setNewSlug] = useState('');
  const [linkError, setLinkError] = useState<string | null>(null);
  const [creatingLink, setCreatingLink] = useState(false);

  const [editingId, setEditingId] = useState<string | null>(null);
  const [editTargetUrl, setEditTargetUrl] = useState('');
  const [editSlug, setEditSlug] = useState('');
  const [expandedActivityId, setExpandedActivityId] = useState<string | null>(null);

  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [copiedCmd, setCopiedCmd] = useState(false);
  const [copiedVsCodeCmd, setCopiedVsCodeCmd] = useState(false);
  const [backupNotice, setBackupNotice] = useState<string | null>(null);
  const [updateStatus, setUpdateStatus] = useState<{
    isLocal: boolean;
    isGitRepo: boolean;
    branch?: string;
    latestCommit?: string;
    behindCount?: number;
    message: string;
  } | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [pullingUpdate, setPullingUpdate] = useState(false);
  const [pullResult, setPullResult] = useState<{ ok: boolean; text: string } | null>(null);

  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const faviconInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);

  const fetchShortLinks = useCallback(async () => {
    setLoadingLinks(true);
    try {
      const res = await fetch('/api/short-links');
      if (res.ok) {
        const data = await res.json();
        setDynamicLinks(Array.isArray(data.links) ? data.links : []);
        if (typeof data.publicBaseUrl === 'string' && data.publicBaseUrl) {
          setPublicBaseUrl(data.publicBaseUrl);
        }
      }
    } catch {
      // Ignore if offline static
    } finally {
      setLoadingLinks(false);
    }
  }, []);

  const fetchLocalUpdateStatus = useCallback(async () => {
    setCheckingUpdate(true);
    try {
      const res = await fetch('/api/local-update/status');
      if (res.ok) {
        const data = await res.json();
        setUpdateStatus(data);
      }
    } catch {
      // Ignore
    } finally {
      setCheckingUpdate(false);
    }
  }, []);

  useEffect(() => {
    fetchShortLinks();
    fetchLocalUpdateStatus();
    fetch('/api/ai-endpoints')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.endpoints)) {
          setEndpoints(data.endpoints);
        }
      })
      .catch(() => {
        // Ignore
      });
  }, [fetchShortLinks, fetchLocalUpdateStatus]);

  const handleBrandingFile = (file: File, target: 'logoDataUrl' | 'faviconDataUrl') => {
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      if (!dataUrl) return;
      onUpdateBranding({
        ...branding,
        [target]: dataUrl,
      });
    };
    reader.readAsDataURL(file);
  };

  const handleCreateDynamicLink = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newTargetUrl.trim() || creatingLink) return;
    setCreatingLink(true);
    setLinkError(null);
    try {
      const res = await fetch('/api/short-links', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: newTargetUrl.trim(),
          slug: newSlug.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLinkError(data?.message || 'Could not create short link.');
        return;
      }
      setDynamicLinks((prev) => [data.link, ...prev]);
      setNewTargetUrl('');
      setNewSlug('');
    } catch {
      setLinkError('Could not reach the local server.');
    } finally {
      setCreatingLink(false);
    }
  };

  const handleSaveEdit = async (id: string) => {
    setLinkError(null);
    try {
      const res = await fetch(`/api/short-links/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          targetUrl: editTargetUrl.trim(),
          slug: editSlug.trim(),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setLinkError(data?.message || 'Failed to update short link.');
        return;
      }
      setDynamicLinks((prev) => prev.map((item) => (item.id === id ? data.link : item)));
      setEditingId(null);
    } catch {
      setLinkError('Failed to save changes.');
    }
  };

  const handleToggleActive = async (link: DynamicShortLinkRecord) => {
    try {
      const res = await fetch(`/api/short-links/${encodeURIComponent(link.id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ active: !link.active }),
      });
      const data = await res.json();
      if (res.ok && data.link) {
        setDynamicLinks((prev) => prev.map((item) => (item.id === link.id ? data.link : item)));
      }
    } catch {
      // Ignore
    }
  };

  const handleResetStats = async (id: string) => {
    try {
      const res = await fetch(`/api/short-links/${encodeURIComponent(id)}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ resetStats: true }),
      });
      const data = await res.json();
      if (res.ok && data.link) {
        setDynamicLinks((prev) => prev.map((item) => (item.id === id ? data.link : item)));
      }
    } catch {
      // Ignore
    }
  };

  const handleDeleteDynamicLink = async (id: string) => {
    try {
      const res = await fetch(`/api/short-links/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      });
      if (res.ok) {
        setDynamicLinks((prev) => prev.filter((item) => item.id !== id));
      }
    } catch {
      // Ignore
    }
  };

  const handleCopyText = async (text: string, id: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedId(id);
      setTimeout(() => setCopiedId(null), 1600);
    } catch {
      // Ignore
    }
  };

  const localCommandBlock = `npm.cmd install --legacy-peer-deps
copy .env.example .env
# Optional: configure GEMINI_API_KEY, OPENAI_API_KEY, HF_API_TOKEN, or CUSTOM_AI_IMAGE_URL in .env
npm.cmd run dev`;

  const handleCopyCommands = async () => {
    try {
      await navigator.clipboard.writeText(localCommandBlock);
      setCopiedCmd(true);
      setTimeout(() => setCopiedCmd(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleExportJsonBackup = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      branding,
      savedImages,
      savedQrCodes,
      scanHistory,
      dynamicLinks,
      publicShortLinks,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `kroma-studio-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handlePullGitUpdate = async () => {
    if (pullingUpdate) return;
    setPullingUpdate(true);
    setPullResult(null);
    try {
      const res = await fetch('/api/local-update/pull', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) {
        setPullResult({ ok: false, text: data?.message || 'Git pull failed.' });
      } else {
        setPullResult({
          ok: true,
          text: data.updated
            ? `${data.output}${data.needsInstall ? ' — package.json changed: run npm.cmd install --legacy-peer-deps and restart.' : ' — Restart the local server to apply backend changes.'}`
            : data.output || 'Already up to date.',
        });
        fetchLocalUpdateStatus();
      }
    } catch {
      setPullResult({ ok: false, text: 'Could not reach the local server.' });
    } finally {
      setPullingUpdate(false);
    }
  };

  const vsCodeUpdateCommand = 'git pull --ff-only && npm.cmd install --legacy-peer-deps';

  const handleCopyVsCodeCmd = async () => {
    try {
      await navigator.clipboard.writeText(vsCodeUpdateCommand);
      setCopiedVsCodeCmd(true);
      setTimeout(() => setCopiedVsCodeCmd(false), 1800);
    } catch {
      // Ignore
    }
  };

  const handleImportJsonBackup = (file: File) => {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result ?? '{}'));
        onImportBackup(parsed);
        setBackupNotice('Backup restored into local browser storage.');
        setTimeout(() => setBackupNotice(null), 3000);
      } catch {
        setBackupNotice('Could not import file: invalid JSON backup.');
      }
    };
    reader.readAsText(file);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            Settings &amp; Configuration
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Manage workspace branding, editable short links with click analytics, AI provider endpoints, and local PC setup files.
          </p>
          {backupNotice && (
            <p className="text-xs font-medium text-blue-600 dark:text-blue-400">{backupNotice}</p>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2 shrink-0">
          <input
            ref={backupInputRef}
            type="file"
            accept="application/json,.json"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleImportJsonBackup(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => backupInputRef.current?.click()}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Upload className="w-3.5 h-3.5" />
            Import JSON Backup
          </button>
          <button
            type="button"
            onClick={handleExportJsonBackup}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export Full JSON Backup
          </button>
        </div>
      </div>

      {/* Google Accounts, Admin Roles & Approvals */}
      <UserManagementSection
        authUser={authUser}
        isSuperAdmin={isSuperAdmin}
        authBusy={authBusy}
        onGoogleSignIn={onGoogleSignIn}
      />

      {/* 00. Main Directory CMS & Plug-and-Play Plugins */}
      <DirectoryCmsSection
        cards={directoryCards}
        localEngine={localPluginEngine}
        localDbPath={localPluginDbPath}
        onSaveCards={onSaveDirectoryCards}
        onResetCards={onResetDirectoryCards}
        onOpenCard={onOpenDirectoryCard}
      />

      {/* 01. Workspace Branding */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-0.5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              01. App Name, Logo &amp; Browser Icon (.ico)
            </h2>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Customize live in your browser, or replace <span className="font-mono">public/favicon.svg</span> / <span className="font-mono">index.html</span> in code for permanent Git branding.
            </p>
          </div>
          <button
            type="button"
            onClick={onResetBranding}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Branding
          </button>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-5">
          <div className="space-y-1.5">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              App Name (Header, Footer &amp; Tab Title)
            </label>
            <input
              type="text"
              value={branding.appName}
              onChange={(e) => onUpdateBranding({ ...branding, appName: e.target.value })}
              placeholder="Komas Kroma Studio"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
              Top Bar Logo (PNG / SVG / WebP)
            </span>
            <input
              ref={logoInputRef}
              type="file"
              accept="image/*"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleBrandingFile(file, 'logoDataUrl');
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-2">
              {branding.logoDataUrl && (
                <img
                  src={branding.logoDataUrl}
                  alt="Brand logo preview"
                  className="w-9 h-9 rounded-md object-contain border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] p-0.5 shrink-0"
                />
              )}
              <button
                type="button"
                onClick={() => logoInputRef.current?.click()}
                className="flex-1 py-2 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ImageIcon className="w-3.5 h-3.5" />
                {branding.logoDataUrl ? 'Change Logo' : 'Upload Logo'}
              </button>
              {branding.logoDataUrl && (
                <button
                  type="button"
                  onClick={() => onUpdateBranding({ ...branding, logoDataUrl: null })}
                  aria-label="Remove logo"
                  className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-500 hover:bg-red-500/10 cursor-pointer"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              )}
            </div>
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
              Tab Favicon (.ico / PNG / SVG)
            </span>
            <input
              ref={faviconInputRef}
              type="file"
              accept=".ico,image/x-icon,image/vnd.microsoft.icon,image/png,image/svg+xml"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) handleBrandingFile(file, 'faviconDataUrl');
                e.target.value = '';
              }}
            />
            <div className="flex items-center gap-2">
              <img
                src={branding.faviconDataUrl || '/assets/aistudio/KomasPutra-300_db39d4ae.png'}
                alt="Favicon preview"
                className="w-9 h-9 rounded-md object-contain border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] p-1 shrink-0"
              />
              <button
                type="button"
                onClick={() => faviconInputRef.current?.click()}
                className="flex-1 py-2 px-3 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 cursor-pointer"
              >
                Upload .ico
              </button>
              {branding.logoDataUrl && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdateBranding({ ...branding, faviconDataUrl: branding.logoDataUrl })
                  }
                  title="Copy logo as browser tab icon"
                  className="px-2.5 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 whitespace-nowrap cursor-pointer"
                >
                  Use Logo
                </button>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 02. Short Link Manager & Click Analytics */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-6">
        <div className="flex flex-wrap items-start justify-between gap-4">
          <div className="space-y-1 max-w-3xl">
            <div className="flex items-center gap-2">
              <BarChart3 className="w-4 h-4 text-blue-500" />
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                02. Short Link Manager &amp; Click / Unique User Tracking
              </h2>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              <strong>Dynamic <span className="font-mono">/r/slug</span> links</strong> run through this server so you can <strong>edit destination URLs, rename slugs, pause, delete</strong>, and track <strong>total clicks, unique users, and single-visit vs repeat activity</strong>. External <span className="font-mono">is.gd</span> links are permanent on <span className="font-mono">is.gd</span> servers and cannot be edited or tracked remotely.
            </p>
          </div>
          <button
            type="button"
            onClick={fetchShortLinks}
            disabled={loadingLinks}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loadingLinks ? 'animate-spin' : ''}`} />
            Refresh Stats
          </button>
        </div>

        {/* Create Dynamic Short Link Form */}
        <form
          onSubmit={handleCreateDynamicLink}
          className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] grid grid-cols-1 md:grid-cols-12 gap-3 items-end"
        >
          <div className="md:col-span-6 space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Destination URL
            </label>
            <input
              type="url"
              required
              value={newTargetUrl}
              onChange={(e) => {
                setNewTargetUrl(e.target.value);
                setLinkError(null);
              }}
              placeholder="https://example.com/menu"
              className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
            />
          </div>

          <div className="md:col-span-4 space-y-1">
            <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
              Custom Slug (optional)
            </label>
            <div className="flex items-center rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-3 py-2 text-xs font-mono">
              <span className="text-slate-400 select-none mr-0.5">/r/</span>
              <input
                type="text"
                value={newSlug}
                onChange={(e) => {
                  setNewSlug(e.target.value);
                  setLinkError(null);
                }}
                placeholder="promo-2026"
                className="w-full bg-transparent text-slate-900 dark:text-slate-100 focus:outline-none"
              />
            </div>
          </div>

          <div className="md:col-span-2">
            <button
              type="submit"
              disabled={creatingLink || !newTargetUrl.trim()}
              className="w-full py-2 px-3 rounded-lg komas-brand-gradient hover:brightness-110 disabled:opacity-50 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shadow-sm"
            >
              <Plus className="w-3.5 h-3.5" />
              Create Link
            </button>
          </div>
        </form>

        {linkError && (
          <p className="text-xs text-red-600 dark:text-red-400">{linkError}</p>
        )}

        {/* Dynamic Links List */}
        {dynamicLinks.length === 0 ? (
          <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-1">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No trackable dynamic links created yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Create one above or pick &ldquo;Dynamic (/r/slug)&rdquo; in QR Generator to track clicks, edit targets, or pause/delete anytime.
            </p>
          </div>
        ) : (
          <div className="space-y-3">
            {dynamicLinks.map((link) => {
              const fullUrl = `${publicBaseUrl}/r/${link.slug}`;
              const isEditing = editingId === link.id;
              const isExpanded = expandedActivityId === link.id;

              return (
                <div
                  key={link.id}
                  className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#060E17] space-y-3"
                >
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-3">
                    <div className="space-y-1 min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold text-blue-600 dark:text-blue-400 break-all">
                          {fullUrl}
                        </span>
                        <span
                          className={`text-[11px] font-medium px-2 py-0.5 rounded ${
                            link.active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                              : 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                          }`}
                        >
                          {link.active ? 'Active' : 'Paused'}
                        </span>
                      </div>
                      {!isEditing && (
                        <p className="text-xs font-mono text-slate-600 dark:text-slate-400 truncate max-w-2xl">
                          → {link.targetUrl}
                        </p>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleCopyText(fullUrl, link.id)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {copiedId === link.id ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                        {copiedId === link.id ? 'Copied' : 'Copy'}
                      </button>

                      <a
                        href={fullUrl}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Test
                      </a>

                      <button
                        type="button"
                        onClick={() => onSendUrlToQr(fullUrl)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <QrCode className="w-3.5 h-3.5" />
                        Make QR
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isEditing) {
                            setEditingId(null);
                          } else {
                            setEditingId(link.id);
                            setEditTargetUrl(link.targetUrl);
                            setEditSlug(link.slug);
                          }
                        }}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>

                      <button
                        type="button"
                        onClick={() => handleToggleActive(link)}
                        className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                      >
                        {link.active ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                        {link.active ? 'Pause' : 'Resume'}
                      </button>

                      <button
                        type="button"
                        onClick={() => handleDeleteDynamicLink(link.id)}
                        aria-label="Delete short link"
                        className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-red-500 hover:bg-red-500/10 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>

                  {isEditing && (
                    <div className="p-3 rounded-lg border border-blue-500/30 bg-white dark:bg-[#0B1520] grid grid-cols-1 md:grid-cols-12 gap-3 items-end">
                      <div className="md:col-span-6 space-y-1">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          New Destination URL
                        </label>
                        <input
                          type="url"
                          value={editTargetUrl}
                          onChange={(e) => setEditTargetUrl(e.target.value)}
                          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="md:col-span-3 space-y-1">
                        <label className="text-[11px] font-medium text-slate-600 dark:text-slate-400">
                          Slug (/r/...)
                        </label>
                        <input
                          type="text"
                          value={editSlug}
                          onChange={(e) => setEditSlug(e.target.value)}
                          className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-2.5 py-1.5 text-xs font-mono text-slate-900 dark:text-slate-100"
                        />
                      </div>
                      <div className="md:col-span-3 flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => handleSaveEdit(link.id)}
                          className="flex-1 py-1.5 px-3 rounded-md bg-blue-600 hover:bg-blue-700 text-white text-xs font-semibold cursor-pointer"
                        >
                          Save
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingId(null)}
                          className="py-1.5 px-3 rounded-md border border-slate-300 dark:border-slate-700 text-xs text-slate-600 dark:text-slate-300 cursor-pointer"
                        >
                          Cancel
                        </button>
                      </div>
                    </div>
                  )}

                  {/* Click & Unique User Stats Bar */}
                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-slate-200 dark:border-slate-800 text-xs">
                    <div className="flex flex-wrap items-center gap-4 font-mono tabular-nums text-slate-600 dark:text-slate-400">
                      <span>
                        <strong className="text-slate-900 dark:text-slate-100">{link.totalClicks}</strong> total clicks
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-slate-900 dark:text-slate-100">{link.uniqueUsers}</strong> unique users
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-slate-900 dark:text-slate-100">{link.singleVisitUsers}</strong> single-visit
                      </span>
                      <span aria-hidden="true">·</span>
                      <span>
                        <strong className="text-slate-900 dark:text-slate-100">{link.repeatUsers}</strong> repeat
                      </span>
                    </div>

                    <div className="flex items-center gap-3">
                      {link.totalClicks > 0 && (
                        <button
                          type="button"
                          onClick={() => handleResetStats(link.id)}
                          className="text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 cursor-pointer"
                        >
                          Reset Stats
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setExpandedActivityId(isExpanded ? null : link.id)}
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Activity className="w-3.5 h-3.5" />
                        {isExpanded ? 'Hide Activity' : `Activity (${link.recentActivity.length})`}
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="rounded-md border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-x-auto">
                      {link.recentActivity.length === 0 ? (
                        <p className="p-3 text-xs text-slate-500">No clicks recorded yet.</p>
                      ) : (
                        <table className="w-full text-left border-collapse text-xs">
                          <thead>
                            <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500">
                              <th className="py-2 px-3 font-medium">User Hash</th>
                              <th className="py-2 px-3 font-medium">Activity Type</th>
                              <th className="py-2 px-3 font-medium">Device / Browser</th>
                              <th className="py-2 px-3 font-medium text-right">Time</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {link.recentActivity.map((act, idx) => (
                              <tr key={`${act.timestamp}-${idx}`}>
                                <td className="py-2 px-3 font-mono text-slate-700 dark:text-slate-300">
                                  #{act.visitorHash}
                                </td>
                                <td className="py-2 px-3">
                                  {act.visitNumberForVisitor === 1
                                    ? 'Single / First Visit'
                                    : `Repeat Visit (#${act.visitNumberForVisitor})`}
                                </td>
                                <td className="py-2 px-3 text-slate-600 dark:text-slate-400">
                                  {act.device}
                                </td>
                                <td className="py-2 px-3 text-right font-mono tabular-nums text-slate-500">
                                  {new Date(act.timestamp).toLocaleString()}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}

        {/* Locally Recorded Public (is.gd) Links */}
        {publicShortLinks.length > 0 && (
          <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Recorded Public Short Links (is.gd / TinyURL — Read-only Externally)
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {publicShortLinks.length} saved
              </span>
            </div>
            <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800">
              {publicShortLinks.map((pub) => (
                <div
                  key={pub.id}
                  className="p-3 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <div className="font-mono font-medium text-slate-900 dark:text-slate-100">
                      {pub.shortUrl}
                    </div>
                    <div className="font-mono text-slate-500 truncate max-w-xl">
                      → {pub.originalUrl}
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleCopyText(pub.shortUrl, pub.id)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                    >
                      {copiedId === pub.id ? 'Copied' : 'Copy'}
                    </button>
                    <button
                      type="button"
                      onClick={() => onSendUrlToQr(pub.shortUrl)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-blue-600 dark:text-blue-400 cursor-pointer"
                    >
                      Make QR
                    </button>
                    <button
                      type="button"
                      onClick={() => onDeletePublicShortLink(pub.id)}
                      className="px-2 py-1 rounded border border-slate-200 dark:border-slate-700 text-red-500 cursor-pointer"
                      title="Remove from local history list (cannot delete on is.gd servers)"
                    >
                      Remove
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* 03. Multi-AI Endpoint Status (.env) */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-4">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <Link2 className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              03. Multi-AI Image Endpoints (.env / Secrets)
            </h2>
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Configure API keys and endpoints in <span className="font-mono">.env</span> (locally) or <strong>Settings &gt; Secrets</strong>. Image Studio automatically fails over between active endpoints if tokens or quota run out.
          </p>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {endpoints.map((ep) => (
            <div
              key={ep.id}
              className="p-3.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] flex items-center justify-between gap-2"
            >
              <div className="min-w-0">
                <div className="text-xs font-semibold text-slate-900 dark:text-slate-100 truncate">
                  {ep.label}
                </div>
                <div className="text-[11px] font-mono text-slate-500 truncate">{ep.model}</div>
              </div>
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded shrink-0 ${
                  ep.configured
                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                {ep.configured ? 'Ready' : 'Not set'}
              </span>
            </div>
          ))}
        </div>
      </section>

      {/* 04. Local PC Launcher & Cookbook */}
      <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-6">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-2.5">
            <Terminal className="w-4 h-4 text-blue-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              04. Windows PC Launcher &amp; Setup Cookbook
            </h2>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={downloadWindowsBat}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer shadow-sm"
            >
              <Download className="w-3.5 h-3.5" />
              Download .bat Launcher
            </button>

            <button
              type="button"
              onClick={downloadStopServer5002Bat}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg border border-rose-200 dark:border-rose-900/60 bg-rose-50 dark:bg-rose-950/30 hover:bg-rose-100 dark:hover:bg-rose-950/50 text-rose-700 dark:text-rose-300 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Power className="w-3.5 h-3.5" />
              Download Stop :5002 .bat
            </button>

            <button
              type="button"
              onClick={downloadCookbookHtml}
              className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-950 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <FileCode2 className="w-3.5 h-3.5" />
              Download Cookbook HTML
            </button>

            <button
              type="button"
              onClick={handleCopyCommands}
              className="px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              {copiedCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
              {copiedCmd ? 'Copied' : 'Copy Commands'}
            </button>
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              What Needs to Be Installed
            </h3>
            <ul className="space-y-2 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-200">Node.js LTS (v20+)</span> from{' '}
                <span className="font-mono">nodejs.org</span> (includes <span className="font-mono">npm.cmd</span>; reopen terminals after installing).
              </li>
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-200">Modern Browser</span> (Chrome, Edge, Firefox, or Brave) for QR canvas rendering and webcam scanning.
              </li>
              <li>
                <span className="font-medium text-slate-900 dark:text-slate-200">Optional AI API Keys</span> in <span className="font-mono">.env</span> for Image Studio. QR tools &amp; click tracking run locally without any key.
              </li>
            </ul>
          </div>

          <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] space-y-2.5">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              4-Step Cookbook for Any User
            </h3>
            <ol className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-decimal pl-4">
              <li>Install Node.js LTS once using default settings.</li>
              <li>
                Extract into its <span className="font-medium text-slate-900 dark:text-slate-200">own clean folder</span> (never over another app), with <span className="font-mono">launch-kroma-studio.bat</span> next to <span className="font-mono">package.json</span>.
              </li>
              <li>
                Double-click <span className="font-mono">launch-kroma-studio.bat</span> — it auto-detects Node, runs <span className="font-mono">npm.cmd install</span>, picks a free port (5001 or 5002), and opens the browser.
              </li>
              <li>
                Optional: use <span className="font-mono">npm.cmd</span> in PowerShell if <span className="font-mono">npm.ps1</span> is blocked, and configure AI keys or <span className="font-mono">PUBLIC_SHORTLINK_BASE_URL</span> in <span className="font-mono">.env</span>.
              </li>
            </ol>
          </div>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] space-y-2">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
            How Local PC Data Is Stored, Edited &amp; Deleted
          </h3>
          <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-200">Saved QR Codes, Images, Scans &amp; Branding:</span>{' '}
              Stored directly in your browser&apos;s <span className="font-mono">localStorage</span> on that PC. Edit any Saved QR via <strong>Library &rarr; Edit</strong> (updates in place with <strong>Update</strong>, or duplicates with <strong>Save as New Copy</strong>) and remove items individually or via <strong>Clear Local History</strong>.
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-200">Dynamic Short Links &amp; Click Logs (<span className="font-mono">/r/slug</span>):</span>{' '}
              Stored as plain JSON inside your app folder at <span className="font-mono">data/short-links.json</span>. Create, edit target URL or slug, pause, reset stats, or delete directly in <strong>Section 02</strong> above (or edit/back up the JSON file directly).
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-200">Moving Between Browsers or PCs:</span>{' '}
              Use <strong>Export Full JSON Backup</strong> and <strong>Import JSON Backup</strong> above to copy your Library &amp; Branding anytime.
            </li>
          </ul>
        </div>

        <div className="p-4 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-0.5">
              <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
                Update Your Local PC Folder (Git / VS Code / ZIP)
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                {updateStatus?.message || 'Check whether your local folder is connected to Git for one-click updates.'}
              </p>
              {updateStatus?.latestCommit && (
                <p className="text-[11px] font-mono text-slate-500">
                  Branch: {updateStatus.branch} · {updateStatus.latestCommit}
                </p>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={fetchLocalUpdateStatus}
                disabled={checkingUpdate}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${checkingUpdate ? 'animate-spin' : ''}`} />
                Check Update
              </button>

              {updateStatus?.isLocal && updateStatus?.isGitRepo && (
                <button
                  type="button"
                  onClick={handlePullGitUpdate}
                  disabled={pullingUpdate}
                  className="px-3 py-1.5 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 disabled:opacity-50 text-white inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                >
                  <Download className="w-3.5 h-3.5" />
                  {pullingUpdate ? 'Pulling...' : 'Pull Latest Update'}
                </button>
              )}

              <button
                type="button"
                onClick={handleCopyVsCodeCmd}
                className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
              >
                {copiedVsCodeCmd ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copiedVsCodeCmd ? 'Copied VS Code Cmd' : 'Copy VS Code Update Cmd'}
              </button>
            </div>
          </div>

          {pullResult && (
            <p
              className={`text-xs font-mono ${
                pullResult.ok
                  ? 'text-emerald-600 dark:text-emerald-400'
                  : 'text-amber-600 dark:text-amber-400'
              }`}
            >
              {pullResult.text}
            </p>
          )}

          <ul className="space-y-1 text-xs text-slate-600 dark:text-slate-400 list-disc pl-4">
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-200">From AI Studio to GitHub / VS Code:</span>{' '}
              First push or export the updated code from AI Studio to your GitHub repo, then click <strong>Pull Latest Update</strong> above (or run <span className="font-mono">git pull --ff-only &amp;&amp; npm.cmd install --legacy-peer-deps</span> in VS Code Terminal).
            </li>
            <li>
              <span className="font-medium text-slate-900 dark:text-slate-200">From AI Studio ZIP Download:</span>{' '}
              Download the latest ZIP and extract it over your local Komas Kroma Studio folder — your <span className="font-mono">.env</span>, <span className="font-mono">data/short-links.json</span>, and browser Library stay intact.
            </li>
          </ul>
        </div>

        <pre className="p-4 rounded-lg bg-slate-100 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto">
          {localCommandBlock}
        </pre>
      </section>
    </div>
  );
}
