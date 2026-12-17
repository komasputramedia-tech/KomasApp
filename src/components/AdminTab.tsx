import React, { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged } from 'firebase/auth';
import {
  AlertTriangle,
  Calendar,
  Cloud,
  CloudDownload,
  CloudUpload,
  Database,
  Download,
  KeyRound,
  Loader2,
  ShieldCheck,
  Trash2,
  Upload,
  UserPlus,
  Wifi,
  WifiOff,
  X,
} from 'lucide-react';
import { auth } from '../lib/firebase';
import {
  getCloudSyncAccount,
  signInForCloudSync,
  signOutCloudSync,
  type CloudPullSummary,
  type CloudPushSummary,
  type CloudSyncAccount,
  type LocalTransferImportResult,
} from '../services/api';
import type { BackendMode } from '../services/runtimeMode';
import type {
  AccentTheme,
  AdminSubTab,
  AppConfig,
  AuditCategory,
  AuditEntry,
  AuditStatus,
  BankStatementResult,
  PermissionId,
  RaciCode,
  RaciMatrix,
  RaciModuleId,
  RbacMatrix,
  ReceiptRecord,
  RoleId,
  SessionState,
  TabId,
  ThemeMode,
  UserAccount,
  VendingSaleRow,
} from '../types/app';
import {
  DEFAULT_CONFIG,
  DEFAULT_RACI,
  DEFAULT_RBAC,
  PERMISSIONS,
  RACI_MODULES,
  ROLE_LABELS,
  ROLES,
  applyRaciToRbac,
  exportAuditFile,
} from '../services/auth';
import { loadImage, readAsDataURL } from '../services/receiptLogic';
import { ADMIN_NAV_ITEMS, NAV_TABS } from './SidebarNav';
import { BackupTab } from './BackupTab';
import { SetupTab } from './SetupTab';
import {
  SortTh,
  cmpDate,
  cmpText,
  sortByState,
  toggleSortState,
  type SortState,
} from './TableSort';

interface AdminTabProps {
  session: SessionState;
  config: AppConfig;
  logoSrc: string;
  users: UserAccount[];
  rbac: RbacMatrix;
  raci: RaciMatrix;
  audit: AuditEntry[];
  receipts: ReceiptRecord[];
  statements: BankStatementResult[];
  vendingSales: VendingSaleRow[];
  adminSub?: AdminSubTab;
  onChangeAdminSub?: (sub: AdminSubTab) => void;
  can: (perm: PermissionId) => boolean;
  onUpdateConfig: (next: AppConfig, detail: string) => void;
  onUpdateLogo: (dataUrl: string) => void;
  onUpdateUserRole: (uid: string, email: string, nextRole: RoleId) => void;
  onToggleUserActive: (uid: string, email: string, nextActive: boolean) => void;
  onDeleteUser: (uid: string, email: string) => void;
  onUpdateRbac: (next: RbacMatrix, detail: string) => void;
  onUpdateRaci: (nextRaci: RaciMatrix, nextRbac: RbacMatrix | undefined, detail: string) => void;
  onClearAudit: () => void;
  onLog: (cat: AuditCategory, action: string, detail: string, status?: AuditStatus) => void;
  onAiStatusChanged: () => void;
  onSettingsRestored: () => void;
  onResetAllData: (opts: { includeArchives: boolean; clearLocalRules: boolean }) => Promise<void>;
  onClearMonthData: (opts: {
    month: string;
    clearReceipts: boolean;
    clearStatements: boolean;
    clearSales: boolean;
  }) => Promise<void>;
  onNotify: (msg: string, tone?: 'ok' | 'bad') => void;
  backendMode: BackendMode;
  localDbPath?: string;
  onCreateLocalUser?: (input: {
    username: string;
    name: string;
    role: RoleId;
    password: string;
  }) => Promise<void>;
  onResetLocalUserPassword?: (
    uid: string,
    username: string,
    newPassword: string,
  ) => Promise<void>;
  onDownloadLocalBackup?: () => Promise<void>;
  onDownloadLocalSqlite?: () => Promise<void>;
  onImportLocalTransfer?: (
    bundle: unknown,
    mode: 'merge' | 'replace',
    includeSettings: boolean,
  ) => Promise<LocalTransferImportResult>;
  onPushLocalToCloud?: (mode: 'merge' | 'replace') => Promise<CloudPushSummary>;
  onPullCloudToLocal?: (
    mode: 'merge' | 'replace',
    includeSettings: boolean,
  ) => Promise<CloudPullSummary>;
}

type AdminSub = AdminSubTab;

export const AdminTab: React.FC<AdminTabProps> = ({
  session,
  config,
  logoSrc,
  users,
  rbac,
  raci,
  audit,
  receipts,
  statements,
  vendingSales,
  adminSub,
  onChangeAdminSub,
  can,
  onUpdateConfig,
  onUpdateLogo,
  onUpdateUserRole,
  onToggleUserActive,
  onDeleteUser,
  onUpdateRbac,
  onUpdateRaci,
  onClearAudit,
  onLog,
  onAiStatusChanged,
  onSettingsRestored,
  onResetAllData,
  onClearMonthData,
  onNotify,
  backendMode,
  localDbPath,
  onCreateLocalUser,
  onResetLocalUserPassword,
  onDownloadLocalBackup,
  onDownloadLocalSqlite,
  onImportLocalTransfer,
  onPushLocalToCloud,
  onPullCloudToLocal,
}) => {
  const pendingGuests = useMemo(
    () => users.filter((u) => u.role === 'guest' && u.active),
    [users],
  );

  const availableSubs: { id: AdminSub; label: string; visible: boolean; badge?: number }[] = [
    { id: 'cfg', label: 'Settings & Config', visible: can('act.manageConfig') },
    {
      id: 'users',
      label: 'Users & Access',
      visible: can('act.manageUsers'),
      badge: pendingGuests.length,
    },
    { id: 'rbac', label: 'Roles & RACI', visible: can('act.manageRbac') },
    { id: 'setup', label: 'AI Setup', visible: can('tab.setup') },
    { id: 'backup', label: 'Backup & Restore', visible: can('tab.backup') },
    { id: 'audit', label: 'Audit Log', visible: can('act.viewAudit') },
  ];

  const firstVisible = availableSubs.find((s) => s.visible)?.id || 'audit';
  const [localSub, setLocalSub] = useState<AdminSub>(adminSub || firstVisible);
  const currentSub = adminSub ?? localSub;
  const activeSub = availableSubs.some((s) => s.id === currentSub && s.visible)
    ? currentSub
    : firstVisible;
  const selectSub = (nextSub: AdminSub) => {
    setLocalSub(nextSub);
    onChangeAdminSub?.(nextSub);
  };

  // Draft Config state
  const [draftCfg, setDraftCfg] = useState<AppConfig>(config);
  const [cfgMsg, setCfgMsg] = useState('');
  const logoFileRef = useRef<HTMLInputElement>(null);

  // Reset All Data modal state
  const [resetModalOpen, setResetModalOpen] = useState(false);
  const [resetIncludeArchives, setResetIncludeArchives] = useState(true);
  const [resetClearRules, setResetClearRules] = useState(false);
  const [resetConfirmText, setResetConfirmText] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState('');

  // Local SQLite user management & backup state
  const [showCreateUserForm, setShowCreateUserForm] = useState(false);
  const [newUserUsername, setNewUserUsername] = useState('');
  const [newUserName, setNewUserName] = useState('');
  const [newUserRole, setNewUserRole] = useState<RoleId>('staff');
  const [newUserPassword, setNewUserPassword] = useState('');
  const [creatingUser, setCreatingUser] = useState(false);
  const [createUserErr, setCreateUserErr] = useState('');

  const [pwResetTarget, setPwResetTarget] = useState<{ id: string; username: string } | null>(
    null,
  );
  const [pwResetValue, setPwResetValue] = useState('');
  const [pwResetting, setPwResetting] = useState(false);
  const [pwResetErr, setPwResetErr] = useState('');
  const [downloadingBackup, setDownloadingBackup] = useState(false);
  const [downloadingSqlite, setDownloadingSqlite] = useState(false);

  // Offline transfer import state
  const transferFileRef = useRef<HTMLInputElement>(null);
  const [transferMode, setTransferMode] = useState<'merge' | 'replace'>('merge');
  const [transferIncludeSettings, setTransferIncludeSettings] = useState(true);
  const [importingTransfer, setImportingTransfer] = useState(false);
  const [transferStatus, setTransferStatus] = useState<{ ok: boolean; text: string } | null>(null);
  const [pendingReplaceBundle, setPendingReplaceBundle] = useState<{
    filename: string;
    bundle: unknown;
    summaryLine: string;
  } | null>(null);

  // Online Cloud Sync (Firebase <-> Local SQLite) state
  const [isOnline, setIsOnline] = useState<boolean>(() =>
    typeof navigator === 'undefined' ? true : navigator.onLine,
  );
  const [cloudAccount, setCloudAccount] = useState<CloudSyncAccount | null>(() =>
    getCloudSyncAccount(),
  );
  const [cloudSyncMode, setCloudSyncMode] = useState<'merge' | 'replace'>('merge');
  const [cloudPullSettings, setCloudPullSettings] = useState(true);
  const [cloudAuthBusy, setCloudAuthBusy] = useState(false);
  const [cloudSyncBusy, setCloudSyncBusy] = useState<'push' | 'pull' | null>(null);
  const [cloudArmedAction, setCloudArmedAction] = useState<'push' | 'pull' | null>(null);
  const [cloudStatus, setCloudStatus] = useState<{ ok: boolean; text: string } | null>(null);

  useEffect(() => {
    const onOnline = () => setIsOnline(true);
    const onOffline = () => setIsOnline(false);
    window.addEventListener('online', onOnline);
    window.addEventListener('offline', onOffline);
    const unsub = onAuthStateChanged(auth, () => {
      setCloudAccount(getCloudSyncAccount());
    });
    return () => {
      window.removeEventListener('online', onOnline);
      window.removeEventListener('offline', onOffline);
      unsub();
    };
  }, []);

  // Clear Specific Month modal state
  const availableDataMonths = useMemo(() => {
    const months = new Set<string>();
    receipts.forEach((r) => {
      const m = String(r.d?.date || '').trim().slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) months.add(m);
    });
    statements.forEach((st) => {
      (st.txns || []).forEach((t) => {
        const dt = new Date(t.date);
        if (!Number.isNaN(dt.getTime())) months.add(dt.toISOString().slice(0, 7));
      });
    });
    vendingSales.forEach((s) => {
      const m = String(s.dateIso || '').slice(0, 7);
      if (/^\d{4}-\d{2}$/.test(m)) months.add(m);
    });
    return [...months].sort().reverse();
  }, [receipts, statements, vendingSales]);

  const [clearMonthModalOpen, setClearMonthModalOpen] = useState(false);
  const [clearMonthTarget, setClearMonthTarget] = useState('');
  const [clearMonthReceipts, setClearMonthReceipts] = useState(true);
  const [clearMonthStatements, setClearMonthStatements] = useState(true);
  const [clearMonthSales, setClearMonthSales] = useState(true);
  const [clearingMonth, setClearingMonth] = useState(false);
  const [clearMonthError, setClearMonthError] = useState('');

  const selectedMonthCounts = useMemo(() => {
    const m = clearMonthTarget.trim();
    if (!/^\d{4}-\d{2}$/.test(m)) {
      return { receipts: 0, statementTxns: 0, statements: 0, sales: 0 };
    }
    const rCount = receipts.filter(
      (r) => String(r.d?.date || '').trim().slice(0, 7) === m,
    ).length;
    let stCount = 0;
    let stTxnCount = 0;
    statements.forEach((st) => {
      const hits = (st.txns || []).filter((t) => {
        const dt = new Date(t.date);
        return !Number.isNaN(dt.getTime()) && dt.toISOString().slice(0, 7) === m;
      }).length;
      if (hits > 0) {
        stCount += 1;
        stTxnCount += hits;
      }
    });
    const sCount = vendingSales.filter((s) => String(s.dateIso || '').startsWith(m)).length;
    return { receipts: rCount, statementTxns: stTxnCount, statements: stCount, sales: sCount };
  }, [clearMonthTarget, receipts, statements, vendingSales]);

  useEffect(() => {
    setDraftCfg(config);
  }, [config]);

  const handleLogoFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const img = await loadImage(await readAsDataURL(f));
      const k = Math.min(1, 300 / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')?.drawImage(img, 0, 0, c.width, c.height);
      const data = c.toDataURL('image/png');
      onUpdateLogo(data);
      setCfgMsg('Workspace logo updated across all report headers.');
      onNotify('Workspace logo updated.', 'ok');
    } catch {
      onNotify('Logo file could not be read. Try a PNG or JPG.', 'bad');
    }
  };

  // Audit & table sort states
  const [auQ, setAuQ] = useState('');
  const [auCat, setAuCat] = useState('');
  const [auStatus, setAuStatus] = useState('');
  const [clearArmed, setClearArmed] = useState(false);
  const [userSort, setUserSort] = useState<
    SortState<'username' | 'name' | 'role' | 'status' | 'lastLogin'> | null
  >(null);
  const [auditSort, setAuditSort] = useState<
    SortState<'ts' | 'user' | 'role' | 'category' | 'action' | 'status' | 'detail'> | null
  >(null);

  const sortedUsers = useMemo(
    () =>
      sortByState(users, userSort, {
        username: (a, b) => cmpText(a.username, b.username),
        name: (a, b) => cmpText(a.name, b.name),
        role: (a, b) => cmpText(a.role, b.role),
        status: (a, b) => {
          const sa = !a.active ? 'Disabled' : a.role === 'guest' ? 'Pending' : 'Approved';
          const sb = !b.active ? 'Disabled' : b.role === 'guest' ? 'Pending' : 'Approved';
          return cmpText(sa, sb);
        },
        lastLogin: (a, b) => cmpDate(a.lastLogin, b.lastLogin),
      }),
    [users, userSort],
  );

  const filteredAudit = useMemo(() => {
    const q = auQ.trim().toLowerCase();
    const list = audit.filter((e) => {
      if (auCat && e.category !== auCat) return false;
      if (auStatus && e.status !== auStatus) return false;
      if (
        q &&
        !`${e.user} ${e.role} ${e.action} ${e.detail}`.toLowerCase().includes(q)
      ) {
        return false;
      }
      return true;
    });
    return sortByState(list, auditSort, {
      ts: (a, b) => cmpDate(a.ts, b.ts),
      user: (a, b) => cmpText(a.user, b.user),
      role: (a, b) => cmpText(a.role, b.role),
      category: (a, b) => cmpText(a.category, b.category),
      action: (a, b) => cmpText(a.action, b.action),
      status: (a, b) => cmpText(a.status, b.status),
      detail: (a, b) => cmpText(a.detail, b.detail),
    });
  }, [audit, auQ, auCat, auStatus, auditSort]);

  const auditStats = useMemo(() => {
    const denied = audit.filter((e) => e.status === 'DENIED').length;
    const warns = audit.filter((e) => e.status === 'WARNING').length;
    const exportsCount = audit.filter((e) => e.category === 'EXPORT').length;
    return { total: audit.length, denied, warns, exportsCount };
  }, [audit]);

  const handleSaveCfg = () => {
    const cleanAppName =
      (draftCfg.appName || '').trim().slice(0, 80) || DEFAULT_CONFIG.appName;
    const savedCfg: AppConfig = {
      ...draftCfg,
      appName: cleanAppName,
      currency: draftCfg.currency.trim() || 'RM',
      timeoutMins: Math.max(0, Math.min(480, Number(draftCfg.timeoutMins) || 0)),
      auditCap: Math.max(100, Math.min(5000, Number(draftCfg.auditCap) || 1000)),
    };
    setDraftCfg(savedCfg);
    onUpdateConfig(
      savedCfg,
      `Updated system config (app="${cleanAppName}", theme=${savedCfg.theme}, timeout=${savedCfg.timeoutMins}m)`,
    );
    setCfgMsg('Configuration saved.');
    onNotify('Configuration saved.', 'ok');
  };

  const handleResetCfg = () => {
    setDraftCfg(DEFAULT_CONFIG);
    onUpdateConfig(DEFAULT_CONFIG, 'Reset system configuration to defaults');
    setCfgMsg('Reset to default settings.');
    onNotify('Configuration reset to defaults.', 'ok');
  };

  const handleTogglePerm = (role: RoleId, perm: PermissionId) => {
    if (role === 'superadmin') {
      onNotify('Super Admin retains all system and RACI governance permissions.', 'bad');
      return;
    }
    const next: RbacMatrix = {
      ...rbac,
      [role]: {
        ...rbac[role],
        [perm]: !rbac[role][perm],
      },
    };
    onUpdateRbac(
      next,
      `${ROLE_LABELS[role]}: ${perm} set to ${next[role][perm] ? 'allowed' : 'denied'}`,
    );
  };

  const handleChangeRaci = (modId: RaciModuleId, role: RoleId, code: RaciCode) => {
    if (role === 'superadmin') {
      onNotify('Super Admin remains Accountable (A) across all modules.', 'bad');
      return;
    }
    const nextRaci: RaciMatrix = {
      ...raci,
      [modId]: {
        ...raci[modId],
        [role]: code,
      },
    };
    const modDef = RACI_MODULES.find((m) => m.id === modId);
    onUpdateRaci(
      nextRaci,
      undefined,
      `RACI ${modDef?.label || modId}: ${ROLE_LABELS[role]} set to ${code === '-' ? 'None (—)' : code}`,
    );
  };

  const handleSyncMenuFromRaci = () => {
    const synced = applyRaciToRbac(raci, rbac);
    onUpdateRaci(
      raci,
      synced,
      'Applied RACI responsibility matrix to role menus & permissions',
    );
    onNotify('Menus and permissions updated from RACI matrix.', 'ok');
  };

  return (
    <section>
      <header className="oh-header-grad px-4 py-7">
        <div className="max-w-[1100px] mx-auto grid grid-cols-1 md:grid-cols-[1fr_auto] gap-5 items-center">
          <div>
            <h1 className="font-display text-2xl font-bold tracking-tight">
              Admin, Settings &amp; Audit
            </h1>
            <p className="text-sm text-white/90 mt-1">
              Manage theme, workspace configuration, team roles, AI setup, and review the audit trail.
            </p>
          </div>
          <dl className="grid grid-cols-2 md:grid-cols-1 gap-2 min-w-[200px]">
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Active user</dt>
              <dd className="text-sm font-semibold tabular-nums truncate max-w-[240px]">
                {session.username} · {ROLE_LABELS[session.role]}
              </dd>
            </div>
            <div className="bg-white/15 rounded-lg px-3 py-1.5">
              <dt className="text-[11px] text-white/80">Audit events</dt>
              <dd className="text-sm font-semibold tabular-nums">{audit.length}</dd>
            </div>
          </dl>
        </div>
      </header>

      <div className="max-w-[1100px] mx-auto px-4 py-6 pb-16">
        <div className="flex flex-wrap gap-2 pb-3 mb-5 border-b border-[var(--line)]">
          {availableSubs
            .filter((s) => s.visible)
            .map((s) => (
              <button
                key={s.id}
                type="button"
                onClick={() => selectSub(s.id)}
                className={`px-4 py-1.5 rounded-lg text-sm font-medium border transition-colors whitespace-nowrap shrink-0 cursor-pointer inline-flex items-center gap-1.5 ${
                  activeSub === s.id
                    ? 'bg-[var(--accent)] text-[var(--accent-ink)] border-[var(--accent)] font-semibold'
                    : 'bg-[var(--panel)] text-[var(--muted)] border-[var(--line)] hover:text-[var(--ink)]'
                }`}
              >
                <span>{s.label}</span>
                {!!s.badge && s.badge > 0 && (
                  <span className="px-1.5 py-0.5 rounded bg-[var(--warnbg)] text-[var(--warn)] text-[11px] font-semibold tabular-nums leading-none">
                    {s.badge}
                  </span>
                )}
              </button>
            ))}
        </div>

        {/* SUBTAB 1: SETTINGS & CONFIG */}
        {activeSub === 'cfg' && (
          <div className="space-y-6">
            <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
              <div className="oh-panel rounded-xl p-5">
                <h2 className="font-display text-base font-semibold">
                  Appearance &amp; Workspace
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5 mb-4">
                  Personalize app name, theme mode, logo branding, landing view and workspace label.
                </p>

                <div className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="cfg-app-name"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      App / workspace name (sidebar, login &amp; tab title)
                    </label>
                    <input
                      id="cfg-app-name"
                      maxLength={80}
                      value={draftCfg.appName || ''}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, appName: e.target.value })
                      }
                      placeholder="e.g. Komas Putra Workspace"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>

                  <div>
                    <div className="text-xs font-semibold text-[var(--muted)] mb-1.5">
                      Company / workspace logo (Admin only)
                    </div>
                    <div className="flex items-center gap-3">
                      <div className="w-16 h-16 rounded-xl border border-[var(--line)] bg-[var(--field)] flex items-center justify-center overflow-hidden shrink-0">
                        {logoSrc ? (
                          <img
                            src={logoSrc}
                            alt="Workspace logo"
                            referrerPolicy="no-referrer"
                            className="max-w-full max-h-full object-contain"
                          />
                        ) : (
                          <span className="text-[11px] text-[var(--muted)] text-center px-1">
                            No logo
                          </span>
                        )}
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <button
                          type="button"
                          onClick={() => logoFileRef.current?.click()}
                          className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                        >
                          {logoSrc ? 'Change logo' : 'Upload logo'}
                        </button>
                        {logoSrc && (
                          <button
                            type="button"
                            onClick={() => {
                              onUpdateLogo('');
                              setCfgMsg('Workspace logo removed.');
                              onNotify('Workspace logo removed.', 'ok');
                            }}
                            className="px-3 py-1.5 rounded-lg oh-btn-danger text-xs cursor-pointer"
                          >
                            Remove
                          </button>
                        )}
                      </div>
                      <input
                        ref={logoFileRef}
                        type="file"
                        accept="image/*"
                        onChange={handleLogoFile}
                        hidden
                      />
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={draftCfg.themeEnabled}
                      onChange={(e) => {
                        const updated = { ...draftCfg, themeEnabled: e.target.checked };
                        setDraftCfg(updated);
                        onUpdateConfig(
                          updated,
                          `CSS theme switcher ${e.target.checked ? 'enabled' : 'disabled'} for users`,
                        );
                      }}
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                    <span>Enable CSS theme switcher in header &amp; profile</span>
                  </label>

                  <div>
                    <div className="text-xs font-semibold text-[var(--muted)] mb-1">
                      Theme mode
                    </div>
                    <div className="inline-flex border border-[var(--line)] rounded-lg overflow-hidden bg-[var(--field)]">
                      {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                        <button
                          key={m}
                          type="button"
                          onClick={() => {
                            const updated = { ...draftCfg, theme: m };
                            setDraftCfg(updated);
                            onUpdateConfig(updated, `Theme changed to ${m}`);
                          }}
                          className={`px-3 py-1.5 text-xs font-medium capitalize cursor-pointer ${
                            draftCfg.theme === m
                              ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                              : 'text-[var(--muted)] hover:text-[var(--ink)]'
                          }`}
                        >
                          {m}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      htmlFor="cfg-accent"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      CSS accent palette
                    </label>
                    <select
                      id="cfg-accent"
                      value={draftCfg.accentTheme}
                      onChange={(e) => {
                        const accentTheme = e.target.value as AccentTheme;
                        const updated = { ...draftCfg, accentTheme };
                        setDraftCfg(updated);
                        onUpdateConfig(updated, `CSS accent theme set to ${accentTheme}`);
                      }}
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    >
                      <option value="teal">Emerald Green / Teal (Default)</option>
                      <option value="komas">Komas Putra (Royal Blue · Green · Gold)</option>
                      <option value="blue">Ocean Blue</option>
                      <option value="indigo">Cobalt Indigo</option>
                      <option value="amber">Warm Amber</option>
                      <option value="slate">Graphite Slate</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="cfg-default-tab"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Default landing tab after sign in
                    </label>
                    <select
                      id="cfg-default-tab"
                      value={draftCfg.defaultTab}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, defaultTab: e.target.value as TabId })
                      }
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    >
                      <option value="receipts">Supplier receipts</option>
                      <option value="statements">Bank statements</option>
                      <option value="vending">Vending sales</option>
                      <option value="stock">Stock inventory</option>
                      <option value="match">Match payments</option>
                      <option value="reports">Reports &amp; History</option>
                      <option value="remarks">Remarks</option>
                      <option value="admin">Admin &amp; Settings</option>
                    </select>
                  </div>

                  <div>
                    <label
                      htmlFor="cfg-env"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Workspace label (shown on login screen)
                    </label>
                    <input
                      id="cfg-env"
                      value={draftCfg.envLabel}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, envLabel: e.target.value })
                      }
                      placeholder="e.g. Branch HQ, Production"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>

                  <div>
                    <label
                      htmlFor="cfg-cur"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Display currency prefix
                    </label>
                    <input
                      id="cfg-cur"
                      value={draftCfg.currency}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, currency: e.target.value })
                      }
                      placeholder="RM"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                </div>
              </div>

              <div className="oh-panel rounded-xl p-5">
                <h2 className="font-display text-base font-semibold">
                  Security &amp; Session Config
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5 mb-4">
                  Manage idle session timeouts and {backendMode === 'local' ? 'local workspace authentication' : 'Google identity access rules'}.
                </p>
                <div className="space-y-3.5">
                  <div>
                    <label
                      htmlFor="cfg-timeout"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Idle session auto-logout (minutes, 0 = disabled)
                    </label>
                    <input
                      id="cfg-timeout"
                      type="number"
                      min={0}
                      max={480}
                      value={draftCfg.timeoutMins}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, timeoutMins: +e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm tabular-nums"
                    />
                  </div>

                  <div className="rounded-lg border border-[var(--line)] bg-[var(--field)] p-3 text-xs text-[var(--muted)] leading-relaxed">
                    <div className="font-semibold text-[var(--ink)] mb-1 flex items-center gap-1.5">
                      {backendMode === 'local' ? (
                        <Database className="w-3.5 h-3.5 text-[var(--accent)]" />
                      ) : (
                        <ShieldCheck className="w-3.5 h-3.5 text-[var(--accent)]" />
                      )}
                      <span>
                        {backendMode === 'local'
                          ? 'Local SQLite Authentication'
                          : 'Google Sign-In Enforcement'}
                      </span>
                    </div>
                    {backendMode === 'local' ? (
                      <>
                        All requests are authenticated on this PC against your embedded SQLite database (
                        <code className="font-mono-num">{localDbPath || 'data/workspace.db'}</code>
                        ) using per-user salted scrypt password hashes and Bearer session tokens.
                      </>
                    ) : (
                      'Every API request is verified on the server using signed Firebase ID tokens. Password management and MFA are handled directly by Google Workspace / Google Accounts.'
                    )}
                  </div>
                </div>
              </div>

              <div className="oh-panel rounded-xl p-5">
                <h2 className="font-display text-base font-semibold">
                  Audit &amp; Safety Config
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5 mb-4">
                  Control audit log retention and event logging rules.
                </p>
                <div className="space-y-3">
                  <div>
                    <label
                      htmlFor="cfg-cap"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Maximum audit entries returned
                    </label>
                    <input
                      id="cfg-cap"
                      type="number"
                      min={100}
                      max={5000}
                      step={100}
                      value={draftCfg.auditCap}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, auditCap: +e.target.value })
                      }
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm tabular-nums"
                    />
                  </div>
                  <label className="flex items-center gap-2.5 text-sm cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={draftCfg.logExports}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, logExports: e.target.checked })
                      }
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                    <span>Record Excel / CSV exports in audit log</span>
                  </label>
                  <label className="flex items-center gap-2.5 text-sm cursor-pointer">
                    <input
                      type="checkbox"
                      checked={draftCfg.logDenied}
                      onChange={(e) =>
                        setDraftCfg({ ...draftCfg, logDenied: e.target.checked })
                      }
                      className="accent-[var(--accent)] w-4 h-4"
                    />
                    <span>Record permission-denied attempts in audit log</span>
                  </label>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-3">
              <button
                type="button"
                onClick={handleSaveCfg}
                className="px-4 py-2 rounded-lg oh-btn-primary text-sm cursor-pointer"
              >
                Save configuration
              </button>
              <button
                type="button"
                onClick={handleResetCfg}
                className="px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer"
              >
                Reset config defaults
              </button>
              {cfgMsg && <span className="text-xs text-[var(--muted)]">{cfgMsg}</span>}
            </div>

            {/* DANGER ZONE: CLEAR SPECIFIC MONTH OR RESET ALL DATA */}
            <div className="oh-panel rounded-xl p-5 md:p-6 border border-[var(--bad)]/40 bg-[var(--bad)]/[0.03] space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div className="space-y-1 max-w-2xl">
                  <h2 className="font-display text-base font-semibold text-[var(--bad)] flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0" />
                    <span>Danger Zone · Clear Month or Reset All Data</span>
                  </h2>
                  <p className="text-xs text-[var(--muted)] leading-relaxed">
                    Clear records for a single month (keeping all other months, stock adjustments, and settings), or wipe all supplier receipts, bank statements, vending sales, stock adjustments, and saved archives from {backendMode === 'local' ? 'your local SQLite database' : 'cloud storage'} to start completely fresh. Team accounts, role permissions, app configuration, company logo, and audit history remain intact.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={!can('act.resetWorkspace')}
                    onClick={() => {
                      const defMonth =
                        availableDataMonths[0] || new Date().toISOString().slice(0, 7);
                      setClearMonthTarget(defMonth);
                      setClearMonthReceipts(true);
                      setClearMonthStatements(true);
                      setClearMonthSales(true);
                      setClearMonthError('');
                      setClearMonthModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg oh-btn-danger text-sm cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    <Calendar className="w-4 h-4" />
                    <span>Clear specific month</span>
                  </button>
                  <button
                    type="button"
                    disabled={!can('act.resetWorkspace')}
                    onClick={() => {
                      setResetIncludeArchives(true);
                      setResetClearRules(false);
                      setResetConfirmText('');
                      setResetError('');
                      setResetModalOpen(true);
                    }}
                    className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--bad)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
                  >
                    <Trash2 className="w-4 h-4" />
                    <span>Reset all data</span>
                  </button>
                </div>
              </div>
              {!can('act.resetWorkspace') && (
                <p className="text-xs text-[var(--bad)]">
                  Super Admin / workspace reset permission (<code className="font-mono-num">act.resetWorkspace</code>) is required to clear monthly data or reset the database.
                </p>
              )}
            </div>
          </div>
        )}

        {/* SUBTAB: AI SETUP */}
        {activeSub === 'setup' && (
          <SetupTab
            embedded
            onAiStatusChanged={onAiStatusChanged}
            onLog={(a, d) => onLog('CONFIG', a, d, 'SUCCESS')}
          />
        )}

        {/* SUBTAB: BACKUP */}
        {activeSub === 'backup' && (
          <div className="space-y-5">
            {backendMode === 'local' && onDownloadLocalBackup && (
              <>
                <div className="oh-panel rounded-xl p-5 space-y-5">
                  <div className="flex flex-wrap items-start justify-between gap-4">
                    <div className="space-y-1 max-w-2xl">
                      <h2 className="font-display text-base font-semibold flex items-center gap-2">
                        <Database className="w-4 h-4 text-[var(--accent)]" />
                        <span>PC-to-PC Offline Transfer (No Internet Required)</span>
                      </h2>
                      <p className="text-xs text-[var(--muted)] leading-relaxed">
                        Move or share your workspace with another PC via USB or shared folder. Download a portable JSON transfer package or a standalone SQLite{' '}
                        <code className="font-mono-num">.db</code> snapshot (live file at{' '}
                        <code className="font-mono-num">{localDbPath || 'data/workspace.db'}</code>
                        ). Local usernames and passwords stay private to each PC.
                      </p>
                    </div>
                    <div className="flex flex-wrap gap-2 shrink-0">
                      <button
                        type="button"
                        disabled={downloadingBackup}
                        onClick={async () => {
                          setDownloadingBackup(true);
                          try {
                            await onDownloadLocalBackup();
                          } finally {
                            setDownloadingBackup(false);
                          }
                        }}
                        className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-60"
                      >
                        {downloadingBackup ? (
                          <Loader2 className="w-4 h-4 animate-spin" />
                        ) : (
                          <Download className="w-4 h-4" />
                        )}
                        <span>
                          {downloadingBackup
                            ? 'Preparing JSON…'
                            : 'Download Transfer Package (.json)'}
                        </span>
                      </button>
                      {onDownloadLocalSqlite && (
                        <button
                          type="button"
                          disabled={downloadingSqlite}
                          onClick={async () => {
                            setDownloadingSqlite(true);
                            try {
                              await onDownloadLocalSqlite();
                            } finally {
                              setDownloadingSqlite(false);
                            }
                          }}
                          className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg oh-btn-alt text-xs font-semibold cursor-pointer disabled:opacity-60"
                        >
                          {downloadingSqlite ? (
                            <Loader2 className="w-4 h-4 animate-spin" />
                          ) : (
                            <Database className="w-4 h-4" />
                          )}
                          <span>
                            {downloadingSqlite ? 'Snapshotting…' : 'Download SQLite File (.db)'}
                          </span>
                        </button>
                      )}
                    </div>
                  </div>

                  {onImportLocalTransfer && can('act.edit') && (
                    <div className="pt-4 border-t border-[var(--line)] space-y-3">
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <h3 className="text-xs font-semibold text-[var(--ink)]">
                            Import Transfer Package onto This PC
                          </h3>
                          <p className="text-[11px] text-[var(--muted)] mt-0.5">
                            Load a <code className="font-mono-num">.json</code> backup exported from another PC.
                          </p>
                        </div>
                        <div className="flex flex-wrap items-center gap-2">
                          <div className="inline-flex border border-[var(--line)] rounded-lg overflow-hidden bg-[var(--field)]">
                            <button
                              type="button"
                              onClick={() => {
                                setTransferMode('merge');
                                setPendingReplaceBundle(null);
                              }}
                              className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                                transferMode === 'merge'
                                  ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              Add &amp; Merge
                            </button>
                            <button
                              type="button"
                              disabled={!can('act.manageConfig') && !can('act.resetWorkspace')}
                              onClick={() => setTransferMode('replace')}
                              className={`px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                transferMode === 'replace'
                                  ? 'bg-[var(--bad)] text-white'
                                  : 'text-[var(--muted)] hover:text-[var(--ink)]'
                              }`}
                            >
                              Replace This PC
                            </button>
                          </div>

                          <button
                            type="button"
                            disabled={importingTransfer}
                            onClick={() => {
                              setTransferStatus(null);
                              transferFileRef.current?.click();
                            }}
                            className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs font-semibold cursor-pointer disabled:opacity-55"
                          >
                            {importingTransfer ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Upload className="w-3.5 h-3.5" />
                            )}
                            <span>
                              {importingTransfer
                                ? 'Importing…'
                                : 'Choose .json File & Import'}
                            </span>
                          </button>

                          <input
                            ref={transferFileRef}
                            type="file"
                            accept=".json,application/json"
                            hidden
                            onChange={async (e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (!file || !onImportLocalTransfer) return;
                              setTransferStatus(null);
                              setPendingReplaceBundle(null);
                              try {
                                const text = await file.text();
                                const parsed = JSON.parse(text) as Record<string, unknown>;
                                if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
                                  throw new Error('Selected JSON file is not a workspace transfer package.');
                                }
                                if (transferMode === 'replace') {
                                  const prodCnt = Array.isArray(parsed.products) ? parsed.products.length : 0;
                                  const recCnt = Array.isArray(parsed.receipts) ? parsed.receipts.length : 0;
                                  const stCnt = Array.isArray(parsed.statements) ? parsed.statements.length : 0;
                                  const archCnt = Array.isArray(parsed.archives) ? parsed.archives.length : 0;
                                  setPendingReplaceBundle({
                                    filename: file.name,
                                    bundle: parsed,
                                    summaryLine: `${prodCnt} products, ${recCnt} receipts, ${stCnt} statements, ${archCnt} archives`,
                                  });
                                  return;
                                }
                                setImportingTransfer(true);
                                const res = await onImportLocalTransfer(
                                  parsed,
                                  'merge',
                                  transferIncludeSettings,
                                );
                                setTransferStatus({
                                  ok: true,
                                  text: `Merged "${file.name}": +${res.summary.productsAdded} products (${res.summary.productsUpdated} updated), +${res.summary.receiptsAdded} receipts, +${res.summary.statementsAdded} statements, +${res.summary.salesAdded} vending sales, +${res.summary.archivesAdded} archives.`,
                                });
                              } catch (err: unknown) {
                                setTransferStatus({
                                  ok: false,
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Could not import transfer file.',
                                });
                              } finally {
                                setImportingTransfer(false);
                              }
                            }}
                          />
                        </div>
                      </div>

                      <label className="inline-flex items-center gap-2 text-xs text-[var(--muted)] cursor-pointer">
                        <input
                          type="checkbox"
                          checked={transferIncludeSettings}
                          onChange={(e) => setTransferIncludeSettings(e.target.checked)}
                          className="accent-[var(--accent)] w-3.5 h-3.5"
                        />
                        <span>Include workspace config, roles, report category rules &amp; remarks</span>
                      </label>

                      {pendingReplaceBundle && (
                        <div className="rounded-lg border border-[var(--bad)]/45 bg-[var(--bad)]/10 p-3 flex flex-wrap items-center justify-between gap-3">
                          <div className="text-xs">
                            <div className="font-semibold text-[var(--bad)]">
                              Confirm Replace This PC from "{pendingReplaceBundle.filename}"
                            </div>
                            <div className="text-[var(--muted)] mt-0.5">
                              This overwrites active local receipts, statements, vending data, catalog, and archives with ({pendingReplaceBundle.summaryLine}). Local login accounts are kept.
                            </div>
                          </div>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => setPendingReplaceBundle(null)}
                              className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                            >
                              Cancel
                            </button>
                            <button
                              type="button"
                              disabled={importingTransfer}
                              onClick={async () => {
                                if (!onImportLocalTransfer) return;
                                setImportingTransfer(true);
                                try {
                                  const res = await onImportLocalTransfer(
                                    pendingReplaceBundle.bundle,
                                    'replace',
                                    transferIncludeSettings,
                                  );
                                  setTransferStatus({
                                    ok: true,
                                    text: `Replaced workspace from "${pendingReplaceBundle.filename}": ${res.summary.productsAdded} products, ${res.summary.receiptsAdded} receipts, ${res.summary.statementsAdded} statements, ${res.summary.salesAdded} vending sales, ${res.summary.archivesAdded} archives.`,
                                  });
                                  setPendingReplaceBundle(null);
                                } catch (err: unknown) {
                                  setTransferStatus({
                                    ok: false,
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : 'Replace import failed.',
                                  });
                                } finally {
                                  setImportingTransfer(false);
                                }
                              }}
                              className="px-3 py-1.5 rounded-lg bg-[var(--bad)] text-white text-xs font-semibold cursor-pointer disabled:opacity-55"
                            >
                              {importingTransfer ? 'Replacing…' : 'Confirm Replace'}
                            </button>
                          </div>
                        </div>
                      )}

                      {transferStatus && (
                        <div
                          className={`rounded-lg border px-3 py-2 text-xs ${
                            transferStatus.ok
                              ? 'border-[var(--ok)]/40 bg-[var(--ok)]/10 text-[var(--ink)]'
                              : 'border-[var(--bad)]/40 bg-[var(--bad)]/10 text-[var(--bad)]'
                          }`}
                        >
                          {transferStatus.text}
                        </div>
                      )}
                    </div>
                  )}
                </div>

                {/* Cloud Sync Across PCs (Optional Online Push / Pull via Firebase) */}
                {onPushLocalToCloud && onPullCloudToLocal && can('act.edit') && (
                  <div className="oh-panel rounded-xl p-5 space-y-4">
                    <div className="flex flex-wrap items-start justify-between gap-4">
                      <div className="space-y-1 max-w-2xl">
                        <h2 className="font-display text-base font-semibold flex items-center gap-2">
                          <Cloud className="w-4 h-4 text-[var(--accent)]" />
                          <span>Cloud Sync Across PCs (When Internet Available)</span>
                        </h2>
                        <p className="text-xs text-[var(--muted)] leading-relaxed">
                          Sync your local SQLite workspace between multiple PCs through Firebase Cloud without switching away from Local SQLite Mode. Push updates from PC A, then Pull onto PC B. Local PC login accounts stay separate.
                        </p>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <span
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-[11px] font-semibold border ${
                            isOnline
                              ? 'bg-[var(--field)] text-[var(--ok)] border-[var(--ok)]/40'
                              : 'bg-[var(--warnbg)] text-[var(--warn)] border-[var(--warn)]/40'
                          }`}
                        >
                          {isOnline ? (
                            <Wifi className="w-3.5 h-3.5" />
                          ) : (
                            <WifiOff className="w-3.5 h-3.5" />
                          )}
                          <span>{isOnline ? 'Internet Online' : 'Offline'}</span>
                        </span>

                        {cloudAccount ? (
                          <div className="inline-flex items-center gap-2 px-2.5 py-1 rounded-md bg-[var(--field)] border border-[var(--line)] text-xs">
                            <span className="truncate max-w-[180px]" title={cloudAccount.email}>
                              {cloudAccount.email}
                            </span>
                            <button
                              type="button"
                              onClick={async () => {
                                await signOutCloudSync();
                                setCloudAccount(null);
                                setCloudArmedAction(null);
                              }}
                              className="text-[11px] font-semibold text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                            >
                              Disconnect
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={!isOnline || cloudAuthBusy}
                            onClick={async () => {
                              setCloudAuthBusy(true);
                              setCloudStatus(null);
                              try {
                                const acc = await signInForCloudSync();
                                setCloudAccount(acc);
                              } catch (err: unknown) {
                                setCloudStatus({
                                  ok: false,
                                  text:
                                    err instanceof Error
                                      ? err.message
                                      : 'Google sign-in failed.',
                                });
                              } finally {
                                setCloudAuthBusy(false);
                              }
                            }}
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                          >
                            {cloudAuthBusy ? (
                              <Loader2 className="w-3.5 h-3.5 animate-spin" />
                            ) : (
                              <Cloud className="w-3.5 h-3.5" />
                            )}
                            <span>Connect Google Account</span>
                          </button>
                        )}
                      </div>
                    </div>

                    {cloudAccount && (
                      <div className="pt-3 border-t border-[var(--line)] space-y-3">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="flex flex-wrap items-center gap-3">
                            <div className="inline-flex border border-[var(--line)] rounded-lg overflow-hidden bg-[var(--field)]">
                              <button
                                type="button"
                                onClick={() => {
                                  setCloudSyncMode('merge');
                                  setCloudArmedAction(null);
                                }}
                                className={`px-3 py-1.5 text-xs font-medium cursor-pointer ${
                                  cloudSyncMode === 'merge'
                                    ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                Add &amp; Merge
                              </button>
                              <button
                                type="button"
                                disabled={!can('act.manageConfig') && !can('act.resetWorkspace')}
                                onClick={() => {
                                  setCloudSyncMode('replace');
                                  setCloudArmedAction(null);
                                }}
                                className={`px-3 py-1.5 text-xs font-medium cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed ${
                                  cloudSyncMode === 'replace'
                                    ? 'bg-[var(--bad)] text-white'
                                    : 'text-[var(--muted)] hover:text-[var(--ink)]'
                                }`}
                              >
                                Overwrite Target
                              </button>
                            </div>

                            <label className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] cursor-pointer">
                              <input
                                type="checkbox"
                                checked={cloudPullSettings}
                                onChange={(e) => setCloudPullSettings(e.target.checked)}
                                className="accent-[var(--accent)] w-3.5 h-3.5"
                              />
                              <span>Include settings when pulling</span>
                            </label>
                          </div>

                          <div className="flex flex-wrap items-center gap-2">
                            <button
                              type="button"
                              disabled={!isOnline || cloudSyncBusy !== null}
                              onClick={async () => {
                                if (cloudSyncMode === 'replace' && cloudArmedAction !== 'push') {
                                  setCloudArmedAction('push');
                                  return;
                                }
                                setCloudArmedAction(null);
                                setCloudSyncBusy('push');
                                setCloudStatus(null);
                                try {
                                  const res = await onPushLocalToCloud(cloudSyncMode);
                                  const skipped =
                                    res.skippedSections.length > 0
                                      ? ` Skipped: ${res.skippedSections.join(', ')}.`
                                      : '';
                                  setCloudStatus({
                                    ok: true,
                                    text: `Pushed to Cloud as ${res.cloudUser} (${res.mode}): +${res.summary.productsUploaded} products, +${res.summary.receiptsUploaded} receipts, +${res.summary.statementsUploaded} statements, +${res.summary.salesUploaded} vending sales, +${res.summary.archivesUploaded} archives.${skipped}`,
                                  });
                                } catch (err: unknown) {
                                  setCloudStatus({
                                    ok: false,
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : 'Cloud push failed.',
                                  });
                                } finally {
                                  setCloudSyncBusy(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {cloudSyncBusy === 'push' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CloudUpload className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {cloudSyncBusy === 'push'
                                  ? 'Pushing…'
                                  : cloudArmedAction === 'push'
                                    ? 'Confirm Overwrite Cloud'
                                    : 'Push This PC → Cloud'}
                              </span>
                            </button>

                            <button
                              type="button"
                              disabled={!isOnline || cloudSyncBusy !== null}
                              onClick={async () => {
                                if (cloudSyncMode === 'replace' && cloudArmedAction !== 'pull') {
                                  setCloudArmedAction('pull');
                                  return;
                                }
                                setCloudArmedAction(null);
                                setCloudSyncBusy('pull');
                                setCloudStatus(null);
                                try {
                                  const res = await onPullCloudToLocal(
                                    cloudSyncMode,
                                    cloudPullSettings,
                                  );
                                  setCloudStatus({
                                    ok: true,
                                    text: `Pulled from Cloud (${res.cloudUser}, ${res.mode}): +${res.summary.productsAdded} products (${res.summary.productsUpdated} updated), +${res.summary.receiptsAdded} receipts, +${res.summary.statementsAdded} statements, +${res.summary.salesAdded} vending sales, +${res.summary.archivesAdded} archives.`,
                                  });
                                } catch (err: unknown) {
                                  setCloudStatus({
                                    ok: false,
                                    text:
                                      err instanceof Error
                                        ? err.message
                                        : 'Cloud pull failed.',
                                  });
                                } finally {
                                  setCloudSyncBusy(null);
                                }
                              }}
                              className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-lg oh-btn-alt text-xs font-semibold cursor-pointer disabled:opacity-50"
                            >
                              {cloudSyncBusy === 'pull' ? (
                                <Loader2 className="w-3.5 h-3.5 animate-spin" />
                              ) : (
                                <CloudDownload className="w-3.5 h-3.5" />
                              )}
                              <span>
                                {cloudSyncBusy === 'pull'
                                  ? 'Pulling…'
                                  : cloudArmedAction === 'pull'
                                    ? 'Confirm Overwrite This PC'
                                    : 'Pull Cloud → This PC'}
                              </span>
                            </button>
                          </div>
                        </div>

                        {cloudArmedAction && (
                          <div className="rounded-lg border border-[var(--bad)]/40 bg-[var(--bad)]/10 px-3 py-2 text-xs flex flex-wrap items-center justify-between gap-2">
                            <span className="text-[var(--bad)] font-medium">
                              {cloudArmedAction === 'push'
                                ? 'Overwrite mode will replace Cloud records with this PC’s data. Click "Confirm Overwrite Cloud" to proceed.'
                                : 'Overwrite mode will replace this PC’s local records with Cloud data. Click "Confirm Overwrite This PC" to proceed.'}
                            </span>
                            <button
                              type="button"
                              onClick={() => setCloudArmedAction(null)}
                              className="px-2.5 py-1 rounded oh-btn-alt text-[11px] cursor-pointer"
                            >
                              Cancel
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {cloudStatus && (
                      <div
                        className={`rounded-lg border px-3 py-2 text-xs ${
                          cloudStatus.ok
                            ? 'border-[var(--ok)]/40 bg-[var(--ok)]/10 text-[var(--ink)]'
                            : 'border-[var(--bad)]/40 bg-[var(--bad)]/10 text-[var(--bad)]'
                        }`}
                      >
                        {cloudStatus.text}
                      </div>
                    )}
                  </div>
                )}
              </>
            )}
            <BackupTab
              embedded
              onSettingsRestored={onSettingsRestored}
              onLog={(cat, a, d) => onLog(cat, a, d, 'SUCCESS')}
            />
          </div>
        )}

        {/* SUBTAB: USERS */}
        {activeSub === 'users' && (
          <div className="space-y-5">
            <div className="oh-panel rounded-xl p-5 flex flex-wrap items-start justify-between gap-4">
              <div className="flex items-start gap-3 max-w-2xl">
                <ShieldCheck className="w-5 h-5 text-[var(--accent)] shrink-0 mt-0.5" />
                <div>
                  <h2 className="font-display text-base font-semibold">
                    Team Access &amp; Admin Approval Directory
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-1 leading-relaxed">
                    {backendMode === 'local' ? (
                      <>
                        Team accounts are stored in your local SQLite database. Admins can add accounts directly below, or team members can self-register on the sign-in screen in <strong>Guest (Pending)</strong> view-only mode until approved here as <strong>Staff</strong>, <strong>Manager</strong>, <strong>Auditor</strong>, or <strong>Admin</strong>.
                      </>
                    ) : (
                      <>
                        Team members sign in with Google and appear here automatically. The first account becomes <strong>Super Admin</strong>; all subsequent new users start in <strong>Guest (Pending)</strong> view-only mode until an Admin approves them as <strong>Staff</strong>, <strong>Manager</strong>, <strong>Auditor</strong>, or <strong>Admin</strong>.
                      </>
                    )}
                  </p>
                </div>
              </div>
              {backendMode === 'local' && onCreateLocalUser && (
                <button
                  type="button"
                  onClick={() => {
                    setShowCreateUserForm((v) => !v);
                    setCreateUserErr('');
                  }}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer shrink-0"
                >
                  <UserPlus className="w-3.5 h-3.5" />
                  <span>{showCreateUserForm ? 'Hide form' : 'Add Local User'}</span>
                </button>
              )}
            </div>

            {backendMode === 'local' && onCreateLocalUser && showCreateUserForm && (
              <form
                onSubmit={async (e) => {
                  e.preventDefault();
                  setCreateUserErr('');
                  setCreatingUser(true);
                  try {
                    await onCreateLocalUser({
                      username: newUserUsername.trim(),
                      name: newUserName.trim() || newUserUsername.trim(),
                      role: newUserRole,
                      password: newUserPassword,
                    });
                    setNewUserUsername('');
                    setNewUserName('');
                    setNewUserRole('staff');
                    setNewUserPassword('');
                    setShowCreateUserForm(false);
                  } catch (err: unknown) {
                    setCreateUserErr(
                      err instanceof Error ? err.message : 'Failed to create local user.',
                    );
                  } finally {
                    setCreatingUser(false);
                  }
                }}
                className="oh-panel rounded-xl p-5 space-y-4 border border-[var(--accent)]/35"
              >
                <div className="flex items-center justify-between gap-2">
                  <h3 className="font-display text-sm font-semibold">
                    Create Local SQLite User Account
                  </h3>
                  <button
                    type="button"
                    onClick={() => setShowCreateUserForm(false)}
                    className="p-1 rounded-md text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
                    aria-label="Close add user form"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                {createUserErr && (
                  <div className="rounded-lg border border-[var(--bad)] bg-[var(--badbg)] px-3 py-2 text-xs text-[var(--bad)]">
                    {createUserErr}
                  </div>
                )}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div>
                    <label
                      htmlFor="new-local-username"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Username
                    </label>
                    <input
                      id="new-local-username"
                      type="text"
                      required
                      value={newUserUsername}
                      onChange={(e) => setNewUserUsername(e.target.value)}
                      placeholder="e.g. ahmad"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-local-name"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Display Name
                    </label>
                    <input
                      id="new-local-name"
                      type="text"
                      value={newUserName}
                      onChange={(e) => setNewUserName(e.target.value)}
                      placeholder="e.g. Ahmad Staff"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                  <div>
                    <label
                      htmlFor="new-local-role"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Role
                    </label>
                    <select
                      id="new-local-role"
                      value={newUserRole}
                      onChange={(e) => setNewUserRole(e.target.value as RoleId)}
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    >
                      {ROLES.filter(
                        (r) => r.id !== 'superadmin' || session.role === 'superadmin',
                      ).map((r) => (
                        <option key={r.id} value={r.id}>
                          {r.label}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div>
                    <label
                      htmlFor="new-local-pw"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Password (min 6 chars)
                    </label>
                    <input
                      id="new-local-pw"
                      type="password"
                      required
                      minLength={6}
                      value={newUserPassword}
                      onChange={(e) => setNewUserPassword(e.target.value)}
                      placeholder="Temporary password"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                </div>
                <div className="flex items-center justify-end gap-2">
                  <button
                    type="button"
                    onClick={() => setShowCreateUserForm(false)}
                    className="px-3.5 py-1.5 rounded-lg oh-btn-alt text-xs cursor-pointer"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={creatingUser}
                    className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer disabled:opacity-60"
                  >
                    {creatingUser ? 'Creating…' : 'Create User'}
                  </button>
                </div>
              </form>
            )}

            {pendingGuests.length > 0 && (
              <div className="rounded-xl border border-[var(--warn)] bg-[var(--warnbg)] p-4 text-xs text-[var(--warn)]">
                <strong>
                  {pendingGuests.length} user{pendingGuests.length === 1 ? '' : 's'} awaiting Admin approval:
                </strong>{' '}
                Click <strong>Approve (Staff)</strong> or pick a role in the table below to grant full access. Until approved, they can only view existing records as a Guest.
              </div>
            )}

            <div className="oh-panel rounded-xl overflow-hidden">
              <div className="overflow-x-auto">
                <table className="w-full text-sm border-collapse">
                  <thead>
                    <tr className="bg-[var(--accent2)] text-white text-left text-xs">
                      <SortTh label="Email / Account" colKey="username" sort={userSort} onSort={(k, d) => setUserSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Name" colKey="name" sort={userSort} onSort={(k, d) => setUserSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Role" colKey="role" sort={userSort} onSort={(k, d) => setUserSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Status" colKey="status" sort={userSort} onSort={(k, d) => setUserSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Last sign-in" colKey="lastLogin" sort={userSort} onSort={(k, d) => setUserSort((c) => toggleSortState(c, k, d))} defaultDir="desc" className="py-2.5 px-3" />
                      <th className="py-2.5 px-3 font-semibold">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {sortedUsers.map((u) => {
                      const isSelf = u.id === session.userId;
                      const protectedSuper = u.role === 'superadmin' && session.role !== 'superadmin';
                      const lockedRow = isSelf || protectedSuper;
                      const isPending = u.role === 'guest' && u.active;
                      return (
                        <tr
                          key={u.id}
                          className={`border-b border-[var(--line)] hover:bg-[var(--field)]/60 ${
                            isPending ? 'bg-[var(--warnbg)]/35' : ''
                          }`}
                        >
                          <td className="py-2.5 px-3 font-mono-num text-xs font-medium">
                            {u.username}
                            {isSelf && (
                              <span className="text-[var(--muted)] font-sans ml-1">
                                (you)
                              </span>
                            )}
                          </td>
                          <td className="py-2.5 px-3">{u.name}</td>
                          <td className="py-2.5 px-3">
                            <select
                              value={u.role}
                              disabled={lockedRow}
                              aria-label={`Role for ${u.username}`}
                              onChange={(e) => {
                                const r = e.target.value as RoleId;
                                onUpdateUserRole(u.id, u.username, r);
                              }}
                              className="px-2 py-1 rounded-md oh-field text-xs disabled:opacity-60"
                            >
                              {ROLES.map((r) => (
                                <option
                                  key={r.id}
                                  value={r.id}
                                  disabled={
                                    r.id === 'superadmin' && session.role !== 'superadmin'
                                  }
                                >
                                  {r.label}
                                </option>
                              ))}
                            </select>
                          </td>
                          <td className="py-2.5 px-3 text-xs">
                            {!u.active ? (
                              <span className="text-[var(--bad)] font-medium">
                                Disabled
                              </span>
                            ) : isPending ? (
                              <span className="text-[var(--warn)] font-semibold">
                                Pending Approval
                              </span>
                            ) : (
                              <span className="text-[var(--ok)] font-medium">Approved</span>
                            )}
                          </td>
                          <td className="py-2.5 px-3 text-xs text-[var(--muted)] tabular-nums">
                            {u.lastLogin
                              ? new Date(u.lastLogin).toLocaleString('en-GB')
                              : 'Never'}
                          </td>
                          <td className="py-2.5 px-3">
                            {!lockedRow ? (
                              <div className="flex flex-wrap gap-1.5">
                                {isPending && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      onUpdateUserRole(u.id, u.username, 'staff')
                                    }
                                    className="px-2.5 py-1 rounded-md oh-btn-primary text-xs cursor-pointer"
                                  >
                                    Approve (Staff)
                                  </button>
                                )}
                                {backendMode === 'local' && onResetLocalUserPassword && (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setPwResetTarget({ id: u.id, username: u.username });
                                      setPwResetValue('');
                                      setPwResetErr('');
                                    }}
                                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md oh-btn-alt text-xs cursor-pointer"
                                  >
                                    <KeyRound className="w-3 h-3" />
                                    <span>Reset pw</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  onClick={() =>
                                    onToggleUserActive(u.id, u.username, !u.active)
                                  }
                                  className="px-2.5 py-1 rounded-md oh-btn-alt text-xs cursor-pointer"
                                >
                                  {u.active ? 'Disable' : 'Enable'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => onDeleteUser(u.id, u.username)}
                                  className="px-2.5 py-1 rounded-md oh-btn-danger text-xs cursor-pointer"
                                >
                                  Remove
                                </button>
                              </div>
                            ) : (
                              <span className="text-xs text-[var(--muted)]">
                                {protectedSuper ? 'Super Admin locked' : '—'}
                              </span>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          </div>
        )}

        {/* SUBTAB 3: ROLES, RACI & MENU MATRIX */}
        {activeSub === 'rbac' && (
          <div className="space-y-6">
            {/* Live Menu Differentiation Preview */}
            <div className="oh-panel rounded-xl p-5 space-y-3">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    Sidebar Menu Preview by Role
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Shows which sidebar items each user role sees right now. Super Admin, Admin, Manager, Staff, and Auditor automatically see differentiated menus.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={handleSyncMenuFromRaci}
                  className="px-3.5 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold cursor-pointer shrink-0"
                >
                  Sync Menu &amp; Permissions from RACI
                </button>
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-2.5">
                {ROLES.map((r) => {
                  const rolePerms = rbac[r.id] || DEFAULT_RBAC[r.id];
                  const mainMenus = NAV_TABS.filter((t) => rolePerms[t.perm]).map((t) => t.label);
                  const adminMenus = rolePerms['tab.admin']
                    ? ADMIN_NAV_ITEMS.filter((a) => rolePerms[a.perm]).map((a) => a.label)
                    : [];
                  return (
                    <div
                      key={r.id}
                      className="rounded-xl border border-[var(--line)] bg-[var(--field)]/60 p-3 space-y-1.5"
                    >
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-bold text-[var(--ink)]">{r.label}</span>
                        <span className="text-[11px] font-medium text-[var(--accent)] tabular-nums">
                          {mainMenus.length + adminMenus.length} menu item(s)
                        </span>
                      </div>
                      <p className="text-[11px] text-[var(--muted)] leading-snug">{r.desc}</p>
                      <div className="text-[11px] pt-1 space-y-1">
                        <div>
                          <span className="font-semibold text-[var(--ink)]">Workspace: </span>
                          <span className="text-[var(--muted)]">
                            {mainMenus.length ? mainMenus.join(', ') : 'None'}
                          </span>
                        </div>
                        <div>
                          <span className="font-semibold text-[var(--ink)]">Administration: </span>
                          <span className={adminMenus.length ? 'text-[var(--accent)] font-medium' : 'text-[var(--muted)]'}>
                            {adminMenus.length ? adminMenus.join(', ') : 'Hidden (Normal user)'}
                          </span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>

            {/* RACI Functional Responsibility Matrix */}
            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold">
                    RACI Responsibility Matrix
                  </h2>
                  <p className="text-xs text-[var(--muted)] mt-0.5">
                    Assign <strong>A</strong> (Accountable · full control), <strong>R</strong> (Responsible · execute/edit), <strong>C</strong> (Consulted · review/export), <strong>I</strong> (Informed · read-only), or <strong>—</strong> (Hidden/No access), then click <strong>Sync Menu &amp; Permissions from RACI</strong>.
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded border border-[var(--accent)]/40 bg-[var(--accent)]/12 text-[var(--accent)] font-semibold">A · Accountable</span>
                  <span className="px-2 py-0.5 rounded border border-[var(--ok)]/40 bg-[var(--okbg)] text-[var(--ok)] font-semibold">R · Responsible</span>
                  <span className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--field)] text-[var(--ink)] font-semibold">C · Consulted</span>
                  <span className="px-2 py-0.5 rounded border border-[var(--line)] bg-[var(--panel)] text-[var(--muted)] font-semibold">I · Informed</span>
                  <span className="px-2 py-0.5 rounded border border-[var(--line)] text-[var(--muted)]">— · Hidden</span>
                </div>
              </div>

              <div className="oh-panel rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-xs border-collapse">
                    <thead>
                      <tr className="bg-[var(--accent2)] text-white text-left">
                        <th className="py-2.5 px-4 font-semibold min-w-[230px]">Function / Module</th>
                        {ROLES.map((r) => (
                          <th key={r.id} className="py-2.5 px-2.5 font-semibold text-center w-28">
                            {r.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(['Operations', 'Reconciliation', 'Administration'] as const).map((grp) => (
                        <React.Fragment key={grp}>
                          <tr className="bg-[var(--field)]">
                            <td
                              colSpan={ROLES.length + 1}
                              className="py-1.5 px-4 text-[11px] font-semibold text-[var(--accent)]"
                            >
                              {grp}
                            </td>
                          </tr>
                          {RACI_MODULES.filter((m) => m.group === grp).map((m) => (
                            <tr
                              key={m.id}
                              className="border-b border-[var(--line)] hover:bg-[var(--field)]/40"
                            >
                              <td className="py-2 px-4">
                                <div className="font-medium text-[var(--ink)]">{m.label}</div>
                                <div className="text-[11px] text-[var(--muted)]">{m.desc}</div>
                              </td>
                              {ROLES.map((r) => {
                                const code = raci[m.id]?.[r.id] || '-';
                                const locked = r.id === 'superadmin';
                                const toneClass =
                                  code === 'A'
                                    ? 'border-[var(--accent)]/50 bg-[var(--accent)]/12 text-[var(--accent)] font-bold'
                                    : code === 'R'
                                      ? 'border-[var(--ok)]/40 bg-[var(--okbg)] text-[var(--ok)] font-semibold'
                                      : code === 'C'
                                        ? 'border-[var(--line)] bg-[var(--field)] text-[var(--ink)] font-semibold'
                                        : 'border-[var(--line)] bg-[var(--panel)] text-[var(--muted)]';
                                return (
                                  <td key={r.id} className="py-2 px-2 text-center">
                                    <select
                                      value={code}
                                      disabled={locked}
                                      aria-label={`RACI ${m.label} for ${r.label}`}
                                      onChange={(e) =>
                                        handleChangeRaci(
                                          m.id,
                                          r.id,
                                          e.target.value as RaciCode,
                                        )
                                      }
                                      className={`w-16 px-2 py-1 rounded-md border text-xs text-center cursor-pointer disabled:opacity-75 disabled:cursor-not-allowed ${toneClass}`}
                                    >
                                      <option value="A">A</option>
                                      <option value="R">R</option>
                                      <option value="C">C</option>
                                      <option value="I">I</option>
                                      <option value="-">—</option>
                                    </select>
                                  </td>
                                );
                              })}
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>

            {/* Granular Menu & Action Permissions (RBAC) */}
            <div className="space-y-3">
              <div>
                <h2 className="font-display text-base font-semibold">
                  Menu &amp; Action Permissions (Fine-Grain RBAC)
                </h2>
                <p className="text-xs text-[var(--muted)] mt-0.5">
                  Fine-tune individual sidebar menus and actions per role. Changes save immediately across the cloud workspace.
                </p>
              </div>
              <div className="oh-panel rounded-xl overflow-hidden">
                <div className="overflow-x-auto">
                  <table className="w-full text-sm border-collapse">
                    <thead>
                      <tr className="bg-[var(--accent2)] text-white text-left text-xs">
                        <th className="py-2.5 px-4 font-semibold">Permission / Menu</th>
                        {ROLES.map((r) => (
                          <th key={r.id} className="py-2.5 px-3 font-semibold text-center w-24">
                            {r.label}
                          </th>
                        ))}
                      </tr>
                    </thead>
                    <tbody>
                      {(['Workspace Tabs', 'Actions & Admin'] as const).map((grp) => (
                        <React.Fragment key={grp}>
                          <tr className="bg-[var(--field)]">
                            <td
                              colSpan={ROLES.length + 1}
                              className="py-2 px-4 text-xs font-semibold text-[var(--accent)]"
                            >
                              {grp}
                            </td>
                          </tr>
                          {PERMISSIONS.filter((p) => p.group === grp).map((p) => (
                            <tr
                              key={p.id}
                              className="border-b border-[var(--line)] hover:bg-[var(--field)]/40"
                            >
                              <td className="py-2.5 px-4 text-xs">{p.label}</td>
                              {ROLES.map((r) => (
                                <td key={r.id} className="py-2.5 px-3 text-center">
                                  <input
                                    type="checkbox"
                                    checked={!!rbac[r.id]?.[p.id]}
                                    disabled={r.id === 'superadmin'}
                                    onChange={() => handleTogglePerm(r.id, p.id)}
                                    aria-label={`${r.label}: ${p.label}`}
                                    className="w-4 h-4 accent-[var(--accent)] cursor-pointer disabled:opacity-65 disabled:cursor-not-allowed"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </React.Fragment>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateRaci(
                      structuredClone(DEFAULT_RACI),
                      structuredClone(DEFAULT_RBAC),
                      'Reset RACI and RBAC permissions to defaults',
                    );
                    onNotify('RACI and RBAC permissions reset to defaults.', 'ok');
                  }}
                  className="px-3.5 py-1.5 rounded-lg oh-btn-danger text-xs cursor-pointer"
                >
                  Reset RACI &amp; roles to defaults
                </button>
              </div>
            </div>
          </div>
        )}

        {/* SUBTAB 4: AUDIT LOG */}
        {activeSub === 'audit' && (
          <div>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-4">
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Total recorded events</div>
                <div className="text-xl font-bold tabular-nums mt-0.5">
                  {auditStats.total}
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Exports tracked</div>
                <div className="text-xl font-bold tabular-nums mt-0.5">
                  {auditStats.exportsCount}
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Warnings</div>
                <div className="text-xl font-bold tabular-nums text-[var(--warn)] mt-0.5">
                  {auditStats.warns}
                </div>
              </div>
              <div className="oh-panel rounded-xl p-3.5">
                <div className="text-xs text-[var(--muted)]">Permission denied</div>
                <div className="text-xl font-bold tabular-nums text-[var(--bad)] mt-0.5">
                  {auditStats.denied}
                </div>
              </div>
            </div>

            <div className="oh-panel rounded-xl p-3 mb-4 flex flex-wrap gap-2.5 items-center">
              <input
                value={auQ}
                onChange={(e) => setAuQ(e.target.value)}
                placeholder="Search user, action, detail…"
                aria-label="Search audit log"
                className="flex-1 min-w-[200px] px-3 py-1.5 rounded-lg oh-field text-sm"
              />
              <select
                value={auCat}
                onChange={(e) => setAuCat(e.target.value)}
                aria-label="Filter by category"
                className="px-3 py-1.5 rounded-lg oh-field text-sm"
              >
                <option value="">All categories</option>
                <option value="AUTH">AUTH</option>
                <option value="RBAC">RBAC</option>
                <option value="CONFIG">CONFIG</option>
                <option value="DATA">DATA</option>
                <option value="EXPORT">EXPORT</option>
                <option value="SECURITY">SECURITY</option>
              </select>
              <select
                value={auStatus}
                onChange={(e) => setAuStatus(e.target.value)}
                aria-label="Filter by status"
                className="px-3 py-1.5 rounded-lg oh-field text-sm"
              >
                <option value="">All statuses</option>
                <option value="SUCCESS">SUCCESS</option>
                <option value="DENIED">DENIED</option>
                <option value="WARNING">WARNING</option>
              </select>

              {can('act.exportAudit') && (
                <>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportAuditFile(filteredAudit, 'xlsx');
                      onLog('EXPORT', 'Exported Audit Log (XLSX)', `${filteredAudit.length} events`);
                    }}
                    className="px-3 py-1.5 rounded-lg oh-btn-primary text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Download Excel
                  </button>
                  <button
                    type="button"
                    onClick={async () => {
                      await exportAuditFile(filteredAudit, 'csv');
                      onLog('EXPORT', 'Exported Audit Log (CSV)', `${filteredAudit.length} events`);
                    }}
                    className="px-3 py-1.5 rounded-lg oh-btn-alt text-xs whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    CSV
                  </button>
                </>
              )}

              {can('act.clearAudit') && (
                <button
                  type="button"
                  onClick={() => {
                    if (!clearArmed) {
                      setClearArmed(true);
                      setTimeout(() => setClearArmed(false), 4000);
                      return;
                    }
                    setClearArmed(false);
                    onClearAudit();
                  }}
                  className="px-3 py-1.5 rounded-lg oh-btn-danger text-xs whitespace-nowrap shrink-0 cursor-pointer"
                >
                  {clearArmed ? 'Click again to clear' : 'Clear log'}
                </button>
              )}
            </div>

            <div className="oh-panel rounded-xl overflow-hidden">
              <div className="overflow-auto max-h-[500px]">
                <table className="w-full text-xs border-collapse">
                  <thead className="sticky top-0 z-10 bg-[var(--accent2)] text-white text-left">
                    <tr>
                      <SortTh label="Timestamp" colKey="ts" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} defaultDir="desc" className="py-2.5 px-3" />
                      <SortTh label="User" colKey="user" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Role" colKey="role" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Category" colKey="category" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Action" colKey="action" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Status" colKey="status" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                      <SortTh label="Detail" colKey="detail" sort={auditSort} onSort={(k, d) => setAuditSort((c) => toggleSortState(c, k, d))} className="py-2.5 px-3" />
                    </tr>
                  </thead>
                  <tbody>
                    {filteredAudit.length === 0 ? (
                      <tr>
                        <td
                          colSpan={7}
                          className="py-8 text-center text-[var(--muted)]"
                        >
                          No audit events match the current filter.
                        </td>
                      </tr>
                    ) : (
                      filteredAudit.slice(0, 400).map((e) => (
                        <tr
                          key={e.id}
                          className="border-b border-[var(--line)] hover:bg-[var(--field)]/50"
                        >
                          <td className="py-2 px-3 font-mono-num whitespace-nowrap text-[var(--muted)]">
                            {new Date(e.ts).toLocaleString('en-GB')}
                          </td>
                          <td className="py-2 px-3 font-medium whitespace-nowrap">
                            {e.user}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap text-[var(--muted)]">
                            {e.role}
                          </td>
                          <td className="py-2 px-3 font-mono-num whitespace-nowrap">
                            {e.category}
                          </td>
                          <td className="py-2 px-3 font-medium whitespace-nowrap">
                            {e.action}
                          </td>
                          <td className="py-2 px-3 whitespace-nowrap font-semibold">
                            <span
                              className={
                                e.status === 'SUCCESS'
                                  ? 'text-[var(--ok)]'
                                  : e.status === 'DENIED'
                                    ? 'text-[var(--bad)]'
                                    : 'text-[var(--warn)]'
                              }
                            >
                              {e.status}
                            </span>
                          </td>
                          <td className="py-2 px-3 text-[var(--muted)]">{e.detail}</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </div>
            <p className="text-xs text-[var(--muted)] mt-2">
              Showing {Math.min(filteredAudit.length, 400)} of {filteredAudit.length} matching events.
            </p>
          </div>
        )}
      </div>

      {resetModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-all-modal-title"
          onClick={() => {
            if (!resetting) setResetModalOpen(false);
          }}
        >
          <div
            className="oh-panel rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl border border-[var(--bad)]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[var(--bad)]">
                <div className="w-9 h-9 rounded-xl bg-[var(--bad)]/12 flex items-center justify-center shrink-0">
                  <AlertTriangle className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="reset-all-modal-title" className="font-display text-base font-semibold text-[var(--ink)]">
                    Reset all workspace data?
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    This action cannot be undone.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
                aria-label="Close reset dialog"
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--field)] cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--field)] p-3.5 text-xs space-y-2">
              <div className="font-semibold text-[var(--ink)]">
                The following {backendMode === 'local' ? 'local SQLite' : 'cloud'} &amp; cached data will be permanently deleted:
              </div>
              <ul className="list-disc pl-5 space-y-1 text-[var(--muted)]">
                <li>All Supplier Receipts and extracted line items / breakdowns</li>
                <li>All Bank Statements and parsed transactions</li>
                <li>All Vending Machine sales, purchase files, product mappings, and stock opening/counted adjustments</li>
              </ul>
              <div className="pt-1 text-[11px] text-[var(--ok)]">
                Team user accounts, RBAC roles, app configuration, company logo, and audit history will be kept intact.
              </div>
            </div>

            <div className="space-y-2.5 text-xs">
              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={resetIncludeArchives}
                  disabled={resetting}
                  onChange={(e) => setResetIncludeArchives(e.target.checked)}
                  className="mt-0.5 accent-[var(--bad)] w-4 h-4"
                />
                <span>
                  <strong className="text-[var(--ink)]">Also delete all saved monthly archives</strong>
                  <span className="block text-[var(--muted)]">
                    Uncheck if you want to keep past archived snapshots in Reports while clearing only active entries.
                  </span>
                </span>
              </label>

              <label className="flex items-start gap-2.5 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={resetClearRules}
                  disabled={resetting}
                  onChange={(e) => setResetClearRules(e.target.checked)}
                  className="mt-0.5 accent-[var(--bad)] w-4 h-4"
                />
                <span>
                  <strong className="text-[var(--ink)]">Also clear local learned receipt memory &amp; custom rules</strong>
                  <span className="block text-[var(--muted)]">
                    Resets remembered supplier item names, custom brands, and bank category rules saved in this browser.
                  </span>
                </span>
              </label>
            </div>

            <div className="space-y-1.5">
              <label htmlFor="reset-confirm-input" className="block text-xs font-medium text-[var(--ink)]">
                Type <code className="px-1.5 py-0.5 rounded bg-[var(--field)] border border-[var(--line)] font-mono-num text-[var(--bad)]">RESET</code> to confirm:
              </label>
              <input
                id="reset-confirm-input"
                type="text"
                value={resetConfirmText}
                disabled={resetting}
                onChange={(e) => setResetConfirmText(e.target.value)}
                placeholder="Type RESET"
                autoComplete="off"
                className="w-full px-3 py-2 rounded-lg border border-[var(--line)] bg-[var(--field)] text-sm font-mono-num focus:outline-none focus:border-[var(--bad)]"
              />
            </div>

            {resetError && (
              <div className="rounded-lg border border-[var(--bad)] bg-[var(--bad)]/10 px-3 py-2 text-xs text-[var(--bad)]">
                {resetError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={resetting}
                onClick={() => setResetModalOpen(false)}
                className="px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={resetting || resetConfirmText.trim().toUpperCase() !== 'RESET'}
                onClick={async () => {
                  setResetError('');
                  setResetting(true);
                  try {
                    await onResetAllData({
                      includeArchives: resetIncludeArchives,
                      clearLocalRules: resetClearRules,
                    });
                    setResetModalOpen(false);
                  } catch (err: unknown) {
                    setResetError(
                      err instanceof Error ? err.message : 'Failed to reset workspace data.',
                    );
                  } finally {
                    setResetting(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--bad)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {resetting ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Resetting…</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Confirm &amp; reset all data</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {clearMonthModalOpen && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="clear-month-modal-title"
          onClick={() => {
            if (!clearingMonth) setClearMonthModalOpen(false);
          }}
        >
          <div
            className="oh-panel rounded-2xl w-full max-w-lg p-6 space-y-4 shadow-2xl border border-[var(--bad)]/40"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5 text-[var(--bad)]">
                <div className="w-9 h-9 rounded-xl bg-[var(--bad)]/12 flex items-center justify-center shrink-0">
                  <Calendar className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="clear-month-modal-title" className="font-display text-base font-semibold text-[var(--ink)]">
                    Clear data for a specific month
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    Only records in the selected month will be removed from {backendMode === 'local' ? 'local SQLite storage' : 'cloud storage'}.
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={clearingMonth}
                onClick={() => setClearMonthModalOpen(false)}
                aria-label="Close clear month dialog"
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] hover:bg-[var(--field)] cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              <label htmlFor="clear-month-input" className="block text-xs font-medium text-[var(--ink)]">
                Select month (YYYY-MM)
              </label>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  id="clear-month-input"
                  type="month"
                  value={clearMonthTarget}
                  disabled={clearingMonth}
                  onChange={(e) => setClearMonthTarget(e.target.value)}
                  className="px-3 py-2 rounded-lg oh-field text-sm font-mono-num"
                />
                {availableDataMonths.slice(0, 6).map((m) => (
                  <button
                    key={m}
                    type="button"
                    disabled={clearingMonth}
                    onClick={() => setClearMonthTarget(m)}
                    className={`px-2.5 py-1.5 rounded-lg text-xs font-mono-num border cursor-pointer ${
                      clearMonthTarget === m
                        ? 'border-[var(--bad)] bg-[var(--bad)]/10 text-[var(--bad)] font-semibold'
                        : 'border-[var(--line)] text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div className="rounded-xl border border-[var(--line)] bg-[var(--field)] p-3.5 space-y-2.5 text-xs">
              <div className="font-semibold text-[var(--ink)]">
                Choose what to clear for {clearMonthTarget || 'selected month'}:
              </div>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={clearMonthReceipts}
                    disabled={clearingMonth}
                    onChange={(e) => setClearMonthReceipts(e.target.checked)}
                    className="accent-[var(--bad)] w-4 h-4"
                  />
                  <span>Supplier Receipts</span>
                </span>
                <span className="font-mono-num text-[var(--muted)]">
                  {selectedMonthCounts.receipts} receipt(s)
                </span>
              </label>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={clearMonthSales}
                    disabled={clearingMonth}
                    onChange={(e) => setClearMonthSales(e.target.checked)}
                    className="accent-[var(--bad)] w-4 h-4"
                  />
                  <span>Vending Machine Sales</span>
                </span>
                <span className="font-mono-num text-[var(--muted)]">
                  {selectedMonthCounts.sales} sale row(s)
                </span>
              </label>
              <label className="flex items-center justify-between gap-2 cursor-pointer">
                <span className="flex items-center gap-2">
                  <input
                    type="checkbox"
                    checked={clearMonthStatements}
                    disabled={clearingMonth}
                    onChange={(e) => setClearMonthStatements(e.target.checked)}
                    className="accent-[var(--bad)] w-4 h-4"
                  />
                  <span>Bank Statement Transactions</span>
                </span>
                <span className="font-mono-num text-[var(--muted)]">
                  {selectedMonthCounts.statementTxns} txn(s)
                </span>
              </label>
              <div className="pt-1 text-[11px] text-[var(--ok)]">
                All other months, stock adjustments, product mappings, saved archives, and settings stay untouched.
              </div>
            </div>

            {clearMonthError && (
              <div className="rounded-lg border border-[var(--bad)] bg-[var(--bad)]/10 px-3 py-2 text-xs text-[var(--bad)]">
                {clearMonthError}
              </div>
            )}

            <div className="flex items-center justify-end gap-2.5 pt-1">
              <button
                type="button"
                disabled={clearingMonth}
                onClick={() => setClearMonthModalOpen(false)}
                className="px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={
                  clearingMonth ||
                  !/^\d{4}-\d{2}$/.test(clearMonthTarget) ||
                  (!clearMonthReceipts && !clearMonthStatements && !clearMonthSales) ||
                  ((clearMonthReceipts ? selectedMonthCounts.receipts : 0) +
                    (clearMonthSales ? selectedMonthCounts.sales : 0) +
                    (clearMonthStatements ? selectedMonthCounts.statementTxns : 0) ===
                    0)
                }
                onClick={async () => {
                  setClearMonthError('');
                  setClearingMonth(true);
                  try {
                    await onClearMonthData({
                      month: clearMonthTarget,
                      clearReceipts: clearMonthReceipts,
                      clearStatements: clearMonthStatements,
                      clearSales: clearMonthSales,
                    });
                    setClearMonthModalOpen(false);
                  } catch (err: unknown) {
                    setClearMonthError(
                      err instanceof Error ? err.message : 'Failed to clear month data.',
                    );
                  } finally {
                    setClearingMonth(false);
                  }
                }}
                className="inline-flex items-center gap-2 px-4 py-2 rounded-lg bg-[var(--bad)] text-white text-sm font-medium hover:opacity-90 disabled:opacity-45 disabled:cursor-not-allowed cursor-pointer"
              >
                {clearingMonth ? (
                  <>
                    <Loader2 className="w-4 h-4 animate-spin" />
                    <span>Clearing…</span>
                  </>
                ) : (
                  <>
                    <Trash2 className="w-4 h-4" />
                    <span>Clear {clearMonthTarget || 'month'} data</span>
                  </>
                )}
              </button>
            </div>
          </div>
        </div>
      )}
      {pwResetTarget && onResetLocalUserPassword && (
        <div
          className="fixed inset-0 z-50 bg-black/50 backdrop-blur-[2px] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-labelledby="pw-reset-modal-title"
          onClick={() => {
            if (!pwResetting) setPwResetTarget(null);
          }}
        >
          <form
            onSubmit={async (e) => {
              e.preventDefault();
              setPwResetErr('');
              setPwResetting(true);
              try {
                await onResetLocalUserPassword(
                  pwResetTarget.id,
                  pwResetTarget.username,
                  pwResetValue,
                );
                setPwResetTarget(null);
              } catch (err: unknown) {
                setPwResetErr(
                  err instanceof Error ? err.message : 'Failed to reset password.',
                );
              } finally {
                setPwResetting(false);
              }
            }}
            onClick={(e) => e.stopPropagation()}
            className="oh-panel rounded-2xl w-full max-w-md p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-9 h-9 rounded-xl bg-[var(--accent)]/12 text-[var(--accent)] flex items-center justify-center shrink-0">
                  <KeyRound className="w-5 h-5" />
                </div>
                <div>
                  <h3 id="pw-reset-modal-title" className="font-display text-base font-semibold">
                    Reset Local Password
                  </h3>
                  <p className="text-xs text-[var(--muted)]">
                    Set a new password for <strong className="text-[var(--ink)]">{pwResetTarget.username}</strong>
                  </p>
                </div>
              </div>
              <button
                type="button"
                disabled={pwResetting}
                onClick={() => setPwResetTarget(null)}
                aria-label="Close reset password dialog"
                className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer disabled:opacity-40"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {pwResetErr && (
              <div className="rounded-lg border border-[var(--bad)] bg-[var(--badbg)] px-3 py-2 text-xs text-[var(--bad)]">
                {pwResetErr}
              </div>
            )}

            <div>
              <label
                htmlFor="pw-reset-input"
                className="block text-xs font-semibold text-[var(--muted)] mb-1"
              >
                New password (min 6 characters)
              </label>
              <input
                id="pw-reset-input"
                type="password"
                required
                minLength={6}
                disabled={pwResetting}
                value={pwResetValue}
                onChange={(e) => setPwResetValue(e.target.value)}
                placeholder="Enter new password"
                autoComplete="new-password"
                className="w-full px-3 py-2 rounded-lg oh-field text-sm"
              />
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button
                type="button"
                disabled={pwResetting}
                onClick={() => setPwResetTarget(null)}
                className="px-4 py-2 rounded-lg oh-btn-alt text-xs cursor-pointer disabled:opacity-40"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={pwResetting || pwResetValue.length < 6}
                className="px-4 py-2 rounded-lg oh-btn-primary text-xs cursor-pointer disabled:opacity-50"
              >
                {pwResetting ? 'Saving…' : 'Save new password'}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
};

