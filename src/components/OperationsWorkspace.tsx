import { useCallback, useEffect, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AlertCircle, CheckCircle2, Cloud, Database, Loader2, X } from 'lucide-react';
import type {
  AccentTheme,
  AdminSubTab,
  AppConfig,
  AuditCategory,
  AuditEntry,
  AuditStatus,
  BankStatementResult,
  CatalogProduct,
  CatalogProductInput,
  PermissionId,
  RaciMatrix,
  RbacMatrix,
  ReceiptRecord,
  ReportVendingPrefs,
  RoleId,
  SessionState,
  TabId,
  ThemeMode,
  UserAccount,
  VendingWorkspaceData,
  WorkspaceArchiveRecord,
  WorkspaceRemarkItem,
} from '../types/app';

const EMPTY_REPORT_PREFS: ReportVendingPrefs = {
  productOverrides: {},
  keywordRules: [],
  monthlyExpenses: {},
  capexItems: [],
};
import {
  DEFAULT_CONFIG,
  DEFAULT_RACI,
  DEFAULT_RBAC,
  ROLE_LABELS,
  applyThemeToDom,
} from '../services/auth';
import {
  archiveWorkspaceInCloud,
  bulkImportCatalogProducts,
  changeLocalOwnPassword,
  clearCloudAudit,
  clearWorkspaceMonthInCloud,
  createCatalogProduct,
  createLocalUser,
  deleteCatalogProduct,
  deleteCloudArchive,
  deleteCloudUser,
  downloadLocalSqliteDb,
  fetchLocalBackupJson,
  fetchLocalStatus,
  fetchPublicAppearance,
  fetchRuntimeInfo,
  fetchWorkspaceBootstrap,
  importLocalTransferBundle,
  localLogin,
  localLogout,
  localRegister,
  localSetupAdmin,
  mergeCatalogProducts,
  pullCloudWorkspaceToLocal,
  pushLocalWorkspaceToCloud,
  recordCloudAudit,
  resetAllWorkspaceDataInCloud,
  resetLocalUserPassword,
  saveCloudConfig,
  saveCloudLogo,
  saveCloudRaci,
  saveCloudRbac,
  saveCloudRemarks,
  saveCloudReportPrefs,
  saveDismissedLegacyKeys,
  syncReceiptsToCloud,
  syncStatementsToCloud,
  syncVendingToCloud,
  updateCatalogProduct,
  updateCloudUser,
  type CloudPullSummary,
  type CloudPushSummary,
  type LocalTransferImportResult,
  type WorkspaceBootstrap,
} from '../services/api';
import {
  getSavedModePreference,
  isLocalMode,
  setBackendMode,
  setOnLocalUnauthorized,
  type BackendMode,
} from '../services/runtimeMode';
import { DEFAULT_WORKSPACE_REMARKS } from '../services/remarksDefaults';
import { auth, googleAuthProvider } from '../lib/firebase';
import { aiSample } from '../services/ai';
import { loadSavedReceipts, persistReceipts } from '../services/receiptLogic';
import { loadSavedStatements, persistStatements } from '../services/bankLogic';
import {
  saveStoredPurchaseFiles,
  saveVendingMappings,
  saveVendingStockEdits,
} from '../services/vendingLogic';
import { lsDel, lsGet, lsSet, triggerDownload } from '../services/storage';
import { normCatalogText } from '../services/stockCore';
import { formatAuthErrorMessage } from '../services/authError';
import { LoginGate } from './LoginGate';
import { ADMIN_NAV_ITEMS, NAV_TABS, SidebarNav } from './SidebarNav';
import { ReceiptsTab } from './ReceiptsTab';
import { ProductsTab } from './ProductsTab';
import { StatementsTab } from './StatementsTab';
import { VendingTab } from './VendingTab';
import { StockTab } from './StockTab';
import { MatchTab } from './MatchTab';
import { ReportsTab } from './ReportsTab';
import { RemarksTab } from './RemarksTab';
import { AdminTab } from './AdminTab';
import { ProfileModal } from './Modals';

interface OperationsWorkspaceProps {
  onBackToDirectory?: () => void;
  hostTheme?: 'dark' | 'light';
}

export function OperationsWorkspace({
  onBackToDirectory,
  hostTheme,
}: OperationsWorkspaceProps = {}) {
  const [ready, setReady] = useState(false);
  const [runtimeLoaded, setRuntimeLoaded] = useState(false);
  const [backendMode, setBackendModeState] = useState<BackendMode>('firebase');
  const [standaloneForced, setStandaloneForced] = useState(false);
  const [localInitialized, setLocalInitialized] = useState(false);
  const [localDbPath, setLocalDbPath] = useState('data/workspace.db');
  const [authError, setAuthError] = useState<string | null>(null);
  const [signedInCloudEmail, setSignedInCloudEmail] = useState<string | null>(null);
  const [config, setConfig] = useState<AppConfig>(DEFAULT_CONFIG);
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [rbac, setRbac] = useState<RbacMatrix>(() => structuredClone(DEFAULT_RBAC));
  const [raci, setRaci] = useState<RaciMatrix>(() => structuredClone(DEFAULT_RACI));
  const [audit, setAudit] = useState<AuditEntry[]>([]);
  const [session, setSession] = useState<SessionState | null>(null);

  const [activeTab, setActiveTab] = useState<TabId>('receipts');
  const [adminSub, setAdminSub] = useState<AdminSubTab>('cfg');
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  const [aiReady, setAiReady] = useState(() => aiSample.hasKey());
  const [logoSrc, setLogoSrc] = useState('');
  const [settingsEpoch, setSettingsEpoch] = useState(0);

  // Workspace data
  const [receipts, setReceipts] = useState<ReceiptRecord[]>([]);
  const [restoredCount, setRestoredCount] = useState(0);
  const cloudHydratedRef = useRef(false);
  const skipNextReceiptsSyncRef = useRef(false);

  const [statements, setStatements] = useState<BankStatementResult[]>([]);
  const skipNextStatementsSyncRef = useRef(false);

  const [vendingData, setVendingData] = useState<VendingWorkspaceData>({
    sales: [],
    filePurchases: [],
    mappings: {},
    stockEdits: {},
  });
  const skipNextVendingSyncRef = useRef(false);
  const [products, setProducts] = useState<CatalogProduct[]>([]);
  const productsRef = useRef<CatalogProduct[]>([]);
  useEffect(() => {
    productsRef.current = products;
  }, [products]);
  const [archives, setArchives] = useState<WorkspaceArchiveRecord[]>([]);
  const [reportPrefs, setReportPrefs] = useState<ReportVendingPrefs>(EMPTY_REPORT_PREFS);
  const [remarks, setRemarks] = useState<WorkspaceRemarkItem[]>(DEFAULT_WORKSPACE_REMARKS);
  const [dismissedLegacyKeys, setDismissedLegacyKeys] = useState<string[]>([]);

  // Persistent cloud receipt sync indicator
  const [receiptSync, setReceiptSync] = useState<{
    status: 'idle' | 'pending' | 'syncing' | 'synced' | 'error';
    count: number;
    detail: string;
    updatedAt?: string;
    visible: boolean;
  }>({
    status: 'idle',
    count: 0,
    detail: '',
    visible: false,
  });
  const syncHideTimerRef = useRef<number | null>(null);

  // Modals & toast
  const [showProfile, setShowProfile] = useState(false);
  const [toast, setToast] = useState<{ msg: string; tone: 'ok' | 'bad' } | null>(
    null,
  );
  const toastTimerRef = useRef<number | null>(null);

  const notify = useCallback((msg: string, tone: 'ok' | 'bad' = 'ok') => {
    setToast({ msg, tone });
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 3500);
  }, []);

  const appendAuditLocal = useCallback(
    (entry: AuditEntry) => {
      setAudit((prev) => [entry, ...prev].slice(0, Math.max(50, config.auditCap || 1000)));
    },
    [config.auditCap],
  );

  // Refresh server-side Gemini status
  const syncAiStatus = useCallback(() => {
    aiSample.refreshServerStatus().then(() => {
      setAiReady(aiSample.hasKey());
    });
  }, []);

  useEffect(() => {
    syncAiStatus();
    const handleOnline = () => syncAiStatus();
    const handleOffline = () => setAiReady(aiSample.hasKey());
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncAiStatus]);

  const resetWorkspaceClientState = useCallback(() => {
    cloudHydratedRef.current = false;
    setSession(null);
    setUsers([]);
    setAudit([]);
    setRaci(structuredClone(DEFAULT_RACI));
    setAdminSub('cfg');
    setReceipts([]);
    setStatements([]);
    setVendingData({ sales: [], filePurchases: [], mappings: {}, stockEdits: {} });
    setProducts([]);
    setArchives([]);
    setReportPrefs(EMPTY_REPORT_PREFS);
    setRemarks(DEFAULT_WORKSPACE_REMARKS);
    setDismissedLegacyKeys([]);
    setReceiptSync({ status: 'idle', count: 0, detail: '', visible: false });
    setRestoredCount(0);
  }, []);

  const hydratePublicAppearance = useCallback(async (isActiveCheck?: () => boolean) => {
    const pub = await fetchPublicAppearance();
    if (isActiveCheck && !isActiveCheck()) return;
    if (pub) {
      const localAccent = lsGet('oh_user_accent_v1') as AccentTheme | null;
      setConfig((prev) => ({
        ...prev,
        appName: pub.appName || DEFAULT_CONFIG.appName,
        theme: pub.theme,
        themeEnabled: pub.themeEnabled,
        accentTheme: localAccent || pub.accentTheme,
        envLabel: pub.envLabel,
      }));
      setLogoSrc(pub.logoSrc || '');
    }
  }, []);

  const applyBootstrap = useCallback(
    async (
      boot: WorkspaceBootstrap,
      isActiveCheck?: () => boolean,
      options?: { preserveRoute?: boolean },
    ) => {
      if (isActiveCheck && !isActiveCheck()) return;

      setAuthError(null);
      const localAccent = lsGet('oh_user_accent_v1') as AccentTheme | null;
      setConfig(
        localAccent
          ? { ...boot.config, accentTheme: localAccent }
          : boot.config,
      );
      setRbac(boot.rbac);
      setRaci(boot.raci || structuredClone(DEFAULT_RACI));
      setLogoSrc(boot.logoSrc || '');
      setReportPrefs(boot.reportPrefs || EMPTY_REPORT_PREFS);
      setRemarks(boot.remarks || DEFAULT_WORKSPACE_REMARKS);
      setDismissedLegacyKeys(boot.dismissedLegacyKeys || []);
      setUsers(boot.users || []);
      setAudit(boot.audit || []);

      const nextSession: SessionState = {
        userId: boot.me.id,
        username: boot.me.username,
        name: boot.me.name,
        role: boot.me.role,
        loginAt: Date.now(),
        lastActivity: Date.now(),
        remember: true,
      };
      setSession(nextSession);

      // Merge local IndexedDB blobs onto receipt metadata when available
      let localReceipts: ReceiptRecord[] = [];
      try {
        localReceipts = await loadSavedReceipts();
      } catch {
        localReceipts = [];
      }
      if (isActiveCheck && !isActiveCheck()) return;

      const localBySig = new Map<string, ReceiptRecord>();
      localReceipts.forEach((lr) => {
        if (lr.sig) localBySig.set(lr.sig, lr);
      });

      const mergedReceipts: ReceiptRecord[] = (boot.receipts || []).map((cr) => {
        const localMatch =
          (cr.sig ? localBySig.get(cr.sig) : undefined) ||
          localReceipts.find((lr) => lr.id === cr.id);
        const wasInterrupted = cr.status === 'reading' || cr.status === 'queued';
        return {
          ...cr,
          status: wasInterrupted ? 'error' : cr.status,
          error: wasInterrupted ? 'Reading was interrupted. Press Read to try again.' : cr.error,
          full: localMatch?.full || cr.thumb || '',
          blobs: localMatch?.blobs || [],
        };
      });

      skipNextReceiptsSyncRef.current = true;
      setReceipts(mergedReceipts);
      setRestoredCount(mergedReceipts.length);

      skipNextStatementsSyncRef.current = true;
      setStatements(boot.statements || []);

      skipNextVendingSyncRef.current = true;
      setVendingData(
        boot.vending || {
          sales: [],
          filePurchases: [],
          mappings: {},
          stockEdits: {},
        },
      );
      setProducts(boot.products || []);
      setArchives(boot.archives || []);
      setReceiptSync({
        status: 'synced',
        count: mergedReceipts.length,
        detail: `${mergedReceipts.length} receipt(s) in ${isLocalMode() ? 'local SQLite' : 'cloud'}`,
        updatedAt: new Date().toLocaleTimeString(),
        visible: false,
      });

      if (!options?.preserveRoute) {
        const defPerm = NAV_TABS.find((t) => t.id === boot.config.defaultTab)?.perm;
        if (defPerm && boot.rbac[boot.me.role]?.[defPerm]) {
          setActiveTab(boot.config.defaultTab);
        } else {
          const first = NAV_TABS.find((t) => boot.rbac[boot.me.role]?.[t.perm]);
          if (first) setActiveTab(first.id);
        }
        const firstAdminSub =
          ADMIN_NAV_ITEMS.find((item) => boot.rbac[boot.me.role]?.[item.perm])?.sub ||
          'cfg';
        setAdminSub(firstAdminSub);
      }

      cloudHydratedRef.current = true;
      setReady(true);
    },
    [],
  );

  // Detect backend runtime capabilities (standalone local SQLite vs Firebase cloud)
  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const info = await fetchRuntimeInfo();
        if (!active) return;
        setStandaloneForced(Boolean(info.standaloneForced));
        setLocalInitialized(Boolean(info.localInitialized));
        setLocalDbPath(info.localDbPath || 'data/workspace.db');
        const savedPref = getSavedModePreference();
        const initialMode: BackendMode =
          info.standaloneForced || !navigator.onLine || savedPref === 'local'
            ? 'local'
            : info.defaultMode || 'firebase';
        setBackendMode(initialMode, false);
        setBackendModeState(initialMode);
      } catch {
        if (!active) return;
        const fallbackMode: BackendMode =
          !navigator.onLine || getSavedModePreference() === 'local' ? 'local' : 'firebase';
        setBackendMode(fallbackMode, false);
        setBackendModeState(fallbackMode);
      } finally {
        if (active) setRuntimeLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  const loadCloudWorkspace = useCallback(
    async (
      fbUser: { email: string | null; emailVerified: boolean },
      isActiveCheck?: () => boolean,
    ) => {
      setSignedInCloudEmail(fbUser.email || null);
      if (!fbUser.emailVerified) {
        setAuthError(
          'Your Google account email is not verified. Please sign in with a verified Google account.',
        );
        cloudHydratedRef.current = false;
        setSession(null);
        setReady(true);
        return;
      }

      try {
        const boot = await fetchWorkspaceBootstrap();
        await applyBootstrap(boot, isActiveCheck);
      } catch (err: unknown) {
        if (isActiveCheck && !isActiveCheck()) return;
        const message = formatAuthErrorMessage(err);
        setAuthError(message);
        cloudHydratedRef.current = false;
        setSession(null);
        setReady(true);
      }
    },
    [applyBootstrap],
  );

  // Subscribe to Firebase Auth OR initialize Local SQLite auth gate
  useEffect(() => {
    if (!runtimeLoaded) return;
    let active = true;

    if (backendMode === 'local') {
      setSignedInCloudEmail(null);
      setOnLocalUnauthorized(() => {
        resetWorkspaceClientState();
        setAuthError('Your local session expired. Please sign in again.');
        setReady(true);
      });
      resetWorkspaceClientState();
      (async () => {
        try {
          const st = await fetchLocalStatus();
          if (!active) return;
          setLocalInitialized(st.initialized);
          setLocalDbPath(st.dbPath || 'data/workspace.db');
        } catch {
          // ignore status errors
        }
        await hydratePublicAppearance(() => active);
        if (active) setReady(true);
      })();
      return () => {
        active = false;
        setOnLocalUnauthorized(null);
      };
    }

    setOnLocalUnauthorized(null);
    const unsubscribe = onAuthStateChanged(auth, async (fbUser) => {
      if (!active) return;

      if (!fbUser) {
        setSignedInCloudEmail(null);
        resetWorkspaceClientState();
        await hydratePublicAppearance(() => active);
        if (active) setReady(true);
        return;
      }

      await loadCloudWorkspace(fbUser, () => active);
    });

    return () => {
      active = false;
      unsubscribe();
    };
  }, [
    runtimeLoaded,
    backendMode,
    resetWorkspaceClientState,
    hydratePublicAppearance,
    loadCloudWorkspace,
  ]);

  // Theme application & system listener (restores Studio theme cleanly on unmount)
  useEffect(() => {
    applyThemeToDom(config.theme, config.accentTheme);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const onChange = () => {
      if (config.theme === 'system') {
        applyThemeToDom('system', config.accentTheme);
      }
    };
    mq.addEventListener?.('change', onChange);
    return () => {
      mq.removeEventListener?.('change', onChange);
    };
  }, [config.theme, config.accentTheme]);

  useEffect(() => {
    return () => {
      const root = document.documentElement;
      root.removeAttribute('data-theme');
      root.removeAttribute('data-theme-mode');
      root.removeAttribute('data-accent');
      if (hostTheme) {
        root.classList.toggle('dark', hostTheme === 'dark');
      }
    };
  }, [hostTheme]);

  // Sync browser tab title with customizable app name
  useEffect(() => {
    document.title = (config.appName || '').trim() || DEFAULT_CONFIG.appName;
  }, [config.appName]);

  const runReceiptCloudSync = useCallback(
    async (list: ReceiptRecord[]) => {
      if (syncHideTimerRef.current) {
        window.clearTimeout(syncHideTimerRef.current);
        syncHideTimerRef.current = null;
      }
      const targetLabel = isLocalMode() ? 'local SQLite' : 'cloud';
      setReceiptSync({
        status: 'syncing',
        count: list.length,
        detail: `Saving ${list.length} receipt(s) to ${targetLabel}…`,
        visible: true,
      });
      try {
        await persistReceipts(list).catch(() => {});
        const res = await syncReceiptsToCloud(list);
        const nowTime = new Date().toLocaleTimeString();
        setReceiptSync({
          status: 'synced',
          count: res.count,
          detail: `${res.count} receipt(s) saved to ${targetLabel}`,
          updatedAt: nowTime,
          visible: true,
        });
        syncHideTimerRef.current = window.setTimeout(() => {
          setReceiptSync((cur) =>
            cur.status === 'synced' ? { ...cur, visible: false } : cur,
          );
        }, 4500);
      } catch (err: unknown) {
        const message =
          err instanceof Error
            ? err.message
            : `Failed to save receipts to ${targetLabel}.`;
        setReceiptSync({
          status: 'error',
          count: list.length,
          detail: message,
          visible: true,
        });
      }
    },
    [],
  );

  // Debounced persist receipts (cloud/SQLite + local blob cache)
  useEffect(() => {
    if (!cloudHydratedRef.current) return;
    if (skipNextReceiptsSyncRef.current) {
      skipNextReceiptsSyncRef.current = false;
      return;
    }
    if (!session || !rbac[session.role]?.['act.edit']) return;
    if (syncHideTimerRef.current) {
      window.clearTimeout(syncHideTimerRef.current);
      syncHideTimerRef.current = null;
    }
    setReceiptSync({
      status: 'pending',
      count: receipts.length,
      detail: `Saving ${receipts.length} receipt(s) to ${isLocalMode() ? 'local SQLite' : 'cloud'}…`,
      visible: true,
    });
    const t = window.setTimeout(() => {
      runReceiptCloudSync(receipts);
    }, 700);
    return () => window.clearTimeout(t);
  }, [receipts, session, rbac, runReceiptCloudSync]);

  // Debounced persist statements (cloud + local cache)
  useEffect(() => {
    if (!cloudHydratedRef.current) return;
    if (skipNextStatementsSyncRef.current) {
      skipNextStatementsSyncRef.current = false;
      return;
    }
    if (!session || !rbac[session.role]?.['act.edit']) return;
    const t = window.setTimeout(() => {
      persistStatements(statements).catch(() => {});
      syncStatementsToCloud(statements).catch((err: unknown) => {
        notify(
          err instanceof Error ? err.message : 'Failed to sync bank statements to cloud.',
          'bad',
        );
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [statements, session, rbac, notify]);

  // Debounced persist vending workspace (cloud)
  useEffect(() => {
    if (!cloudHydratedRef.current) return;
    if (skipNextVendingSyncRef.current) {
      skipNextVendingSyncRef.current = false;
      return;
    }
    if (!session || !rbac[session.role]?.['act.edit']) return;
    const t = window.setTimeout(() => {
      syncVendingToCloud(vendingData).catch((err: unknown) => {
        notify(
          err instanceof Error ? err.message : 'Failed to sync vending sales to cloud.',
          'bad',
        );
      });
    }, 600);
    return () => window.clearTimeout(t);
  }, [vendingData, session, rbac, notify]);

  const logEvent = useCallback(
    (
      category: AuditCategory,
      action: string,
      detail: string,
      status: AuditStatus = 'SUCCESS',
    ) => {
      if (isLocalMode() ? !session : !auth.currentUser) return;
      recordCloudAudit(category, action, detail, status)
        .then(({ auditEntry }) => {
          appendAuditLocal(auditEntry);
        })
        .catch(() => {});
    },
    [appendAuditLocal, session],
  );

  const can = useCallback(
    (perm: PermissionId): boolean => {
      if (!session) return false;
      return !!rbac[session.role]?.[perm];
    },
    [session, rbac],
  );

  // Ensure activeTab & adminSub remain permitted if RBAC changes live
  useEffect(() => {
    if (!session) return;
    if (activeTab === 'admin') {
      if (!can('tab.admin')) {
        const fallback = NAV_TABS.find((t) => can(t.perm));
        if (fallback) setActiveTab(fallback.id);
      } else {
        const curAdminPerm = ADMIN_NAV_ITEMS.find((item) => item.sub === adminSub)?.perm;
        if (curAdminPerm && !can(curAdminPerm)) {
          const firstAllowed = ADMIN_NAV_ITEMS.find((item) => can(item.perm));
          if (firstAllowed) {
            setAdminSub(firstAllowed.sub);
          } else {
            const fallback = NAV_TABS.find((t) => can(t.perm));
            if (fallback) setActiveTab(fallback.id);
          }
        }
      }
      return;
    }
    const curPerm = NAV_TABS.find((t) => t.id === activeTab)?.perm;
    if (curPerm && !can(curPerm)) {
      const fallback = NAV_TABS.find((t) => can(t.perm));
      if (fallback) setActiveTab(fallback.id);
    }
  }, [session, rbac, activeTab, adminSub, can]);

  // Idle timeout auto-logout
  useEffect(() => {
    if (!session || !config.timeoutMins || config.timeoutMins <= 0) return;
    const ms = config.timeoutMins * 60 * 1000;
    let lastPing = Date.now();

    const bump = () => {
      lastPing = Date.now();
    };
    const timer = window.setInterval(() => {
      if (Date.now() - lastPing > ms) {
        logEvent(
          'AUTH',
          'Session timed out',
          `Auto-logged out after ${config.timeoutMins} min idle`,
          'WARNING',
        );
        if (isLocalMode()) {
          localLogout().finally(() => {
            resetWorkspaceClientState();
            setReady(true);
          });
        } else {
          signOut(auth).catch(() => {});
        }
        notify('Session timed out due to inactivity.', 'bad');
      }
    }, 15000);

    ['mousedown', 'keydown', 'touchstart'].forEach((ev) =>
      window.addEventListener(ev, bump, { passive: true }),
    );
    return () => {
      window.clearInterval(timer);
      ['mousedown', 'keydown', 'touchstart'].forEach((ev) =>
        window.removeEventListener(ev, bump),
      );
    };
  }, [session, config.timeoutMins, logEvent, notify, resetWorkspaceClientState]);

  const setThemeMode = (mode: ThemeMode) => {
    const next = { ...config, theme: mode };
    setConfig(next);
    if (session && can('act.manageConfig')) {
      saveCloudConfig(next, `Theme set to ${mode}`)
        .then(({ auditEntry }) => appendAuditLocal(auditEntry))
        .catch(() => {});
    } else if (session) {
      logEvent('CONFIG', 'Theme switched', `Theme set to ${mode}`);
    }
  };

  const cycleTheme = () => {
    const order: ThemeMode[] = ['light', 'dark', 'system'];
    const next = order[(order.indexOf(config.theme) + 1) % order.length];
    setThemeMode(next);
  };

  const setAccentTheme = (accent: AccentTheme) => {
    const next = { ...config, accentTheme: accent };
    setConfig(next);
    if (session && can('act.manageConfig')) {
      lsDel('oh_user_accent_v1');
      saveCloudConfig(next, `Color theme switched to ${accent}`)
        .then(({ auditEntry }) => appendAuditLocal(auditEntry))
        .catch(() => {});
    } else {
      lsSet('oh_user_accent_v1', accent);
      if (session) {
        logEvent('CONFIG', 'Color theme switched', `Color theme set to ${accent}`);
      }
    }
  };

  const toggleAccentTheme = () => {
    const next: AccentTheme = config.accentTheme === 'komas' ? 'teal' : 'komas';
    setAccentTheme(next);
  };

  const handleGoogleLogin = async (): Promise<string | null> => {
    setAuthError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
      return null;
    } catch (err: unknown) {
      return formatAuthErrorMessage(err);
    }
  };

  const handleRetryCloudLogin = async () => {
    const fbUser = auth.currentUser;
    if (!fbUser) {
      const err = await handleGoogleLogin();
      if (err) setAuthError(err);
      return;
    }
    setAuthError(null);
    setReady(false);
    await loadCloudWorkspace(fbUser);
  };

  const handleCloudSignOut = async () => {
    setAuthError(null);
    await signOut(auth).catch(() => {});
  };

  const handleSwitchBackendMode = (nextMode: BackendMode) => {
    if (standaloneForced && nextMode !== 'local') return;
    setAuthError(null);
    setReady(false);
    setBackendMode(nextMode, true);
    setBackendModeState(nextMode);
  };

  const handleLocalSetupAdmin = async (input: {
    username: string;
    name: string;
    password: string;
  }): Promise<string | null> => {
    setAuthError(null);
    try {
      await localSetupAdmin(input);
      setLocalInitialized(true);
      const boot = await fetchWorkspaceBootstrap();
      await applyBootstrap(boot);
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Local setup failed.';
    }
  };

  const handleLocalLogin = async (input: {
    username: string;
    password: string;
  }): Promise<string | null> => {
    setAuthError(null);
    try {
      await localLogin(input);
      const boot = await fetchWorkspaceBootstrap();
      await applyBootstrap(boot);
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Local sign-in failed.';
    }
  };

  const handleLocalRegister = async (input: {
    username: string;
    name: string;
    password: string;
  }): Promise<string | null> => {
    setAuthError(null);
    try {
      await localRegister(input);
      const boot = await fetchWorkspaceBootstrap();
      await applyBootstrap(boot);
      return null;
    } catch (err: unknown) {
      return err instanceof Error ? err.message : 'Account registration failed.';
    }
  };

  const handleCreateLocalUser = async (input: {
    username: string;
    name: string;
    role: RoleId;
    password: string;
  }) => {
    const res = await createLocalUser(input);
    setUsers((prev) => [...prev, res.user]);
    appendAuditLocal(res.auditEntry);
    notify(`Created local account "${res.user.username}".`, 'ok');
  };

  const handleResetLocalUserPassword = async (
    uid: string,
    username: string,
    newPassword: string,
  ) => {
    const res = await resetLocalUserPassword(uid, username, newPassword);
    setUsers((prev) => prev.map((u) => (u.id === uid ? res.user : u)));
    appendAuditLocal(res.auditEntry);
    notify(`Password updated for ${username}.`, 'ok');
  };

  const handleChangeLocalPassword = async (
    currentPassword: string,
    newPassword: string,
  ) => {
    const res = await changeLocalOwnPassword(currentPassword, newPassword);
    appendAuditLocal(res.auditEntry);
    notify('Your local password was updated.', 'ok');
  };

  const handleDownloadLocalBackup = async () => {
    const payload = await fetchLocalBackupJson();
    const fn = `Transfer-Package_${new Date().toISOString().slice(0, 10)}.json`;
    triggerDownload(fn, JSON.stringify(payload, null, 2));
    logExport('Downloaded local transfer package (.json)', fn);
    notify(`Downloaded ${fn}.`, 'ok');
  };

  const handleDownloadLocalSqlite = async () => {
    const { filename, blob } = await downloadLocalSqliteDb();
    triggerDownload(filename, blob);
    logExport('Downloaded local SQLite snapshot (.db)', filename);
    notify(`Downloaded ${filename}.`, 'ok');
  };

  const handleImportLocalTransfer = async (
    bundle: unknown,
    mode: 'merge' | 'replace',
    includeSettings: boolean,
  ): Promise<LocalTransferImportResult> => {
    const res = await importLocalTransferBundle(bundle, mode, includeSettings);
    const boot = await fetchWorkspaceBootstrap();
    await applyBootstrap(boot, undefined, { preserveRoute: true });
    notify(
      mode === 'replace'
        ? 'Replaced local workspace from transfer package.'
        : 'Merged transfer package into local SQLite.',
      'ok',
    );
    return res;
  };

  const handlePushLocalToCloud = async (
    mode: 'merge' | 'replace',
  ): Promise<CloudPushSummary> => {
    const res = await pushLocalWorkspaceToCloud(mode);
    notify(`Pushed local workspace to Cloud as ${res.cloudUser}.`, 'ok');
    return res;
  };

  const handlePullCloudToLocal = async (
    mode: 'merge' | 'replace',
    includeSettings: boolean,
  ): Promise<CloudPullSummary> => {
    const res = await pullCloudWorkspaceToLocal(mode, includeSettings);
    const boot = await fetchWorkspaceBootstrap();
    await applyBootstrap(boot, undefined, { preserveRoute: true });
    notify(`Pulled Cloud data into local SQLite (${res.mode}).`, 'ok');
    return res;
  };

  const handleLogout = async () => {
    if (session) {
      await recordCloudAudit(
        'AUTH',
        'User signed out',
        `${session.username} signed out`,
        'SUCCESS',
      ).catch(() => {});
    }
    setShowProfile(false);
    if (isLocalMode()) {
      await localLogout();
      resetWorkspaceClientState();
      setReady(true);
    } else {
      await signOut(auth).catch(() => {});
    }
  };

  const guardExport = () => {
    if (can('act.export')) return true;
    if (config.logDenied) {
      logEvent(
        'RBAC',
        'Export denied',
        `${session?.username} attempted to export without permission`,
        'DENIED',
      );
    }
    notify('Your role does not have permission to download exports.', 'bad');
    return false;
  };

  const guardDelete = (detail: string) => {
    if (can('act.delete')) return true;
    if (config.logDenied) {
      logEvent(
        'RBAC',
        'Delete denied',
        `${session?.username} attempted to ${detail}`,
        'DENIED',
      );
    }
    notify('Your role does not have permission to delete records.', 'bad');
    return false;
  };

  const logExport = (action: string, detail: string) => {
    if (config.logExports) {
      logEvent('EXPORT', action, detail, 'SUCCESS');
    }
  };

  const sortCatalogList = (list: CatalogProduct[]): CatalogProduct[] =>
    list
      .slice()
      .sort(
        (a, b) =>
          a.name.localeCompare(b.name) ||
          a.sizeLabel.localeCompare(b.sizeLabel) ||
          a.id - b.id,
      );

  const handleCreateProduct = async (input: CatalogProductInput): Promise<CatalogProduct> => {
    const res = await createCatalogProduct(input);
    setProducts((prev) => sortCatalogList([...prev.filter((p) => p.id !== res.product.id), res.product]));
    appendAuditLocal(res.auditEntry);
    notify(`Registered "${res.product.name} (${res.product.sizeLabel})" in catalog.`, 'ok');
    return res.product;
  };

  const handleUpdateProduct = async (
    id: number,
    input: CatalogProductInput,
  ): Promise<CatalogProduct> => {
    const res = await updateCatalogProduct(id, input);
    setProducts((prev) => sortCatalogList(prev.map((p) => (p.id === id ? res.product : p))));
    appendAuditLocal(res.auditEntry);
    notify(`Updated "${res.product.name}".`, 'ok');
    return res.product;
  };

  const handleDeleteProduct = async (id: number, label: string): Promise<void> => {
    const res = await deleteCatalogProduct(id, label);
    setProducts((prev) => prev.filter((p) => p.id !== id));
    setReceipts((prev) =>
      prev.map((r) => ({
        ...r,
        items: r.items.map((it) => ({
          ...it,
          catalogProductId: it.catalogProductId === id ? undefined : it.catalogProductId,
          breakdown: it.breakdown?.map((b) =>
            b.catalogProductId === id ? { ...b, catalogProductId: undefined } : b,
          ),
        })),
      })),
    );
    appendAuditLocal(res.auditEntry);
    notify(`Deleted "${label}" from catalog.`, 'ok');
  };

  const handleBulkImportProducts = async (
    items: CatalogProductInput[],
  ): Promise<{ createdCount: number; updatedCount: number }> => {
    const res = await bulkImportCatalogProducts(items);
    setProducts(sortCatalogList(res.products || []));
    appendAuditLocal(res.auditEntry);
    notify(
      `Imported ${res.createdCount} new product(s)${
        res.updatedCount > 0 ? ` and updated ${res.updatedCount}` : ''
      }.`,
      'ok',
    );
    return { createdCount: res.createdCount, updatedCount: res.updatedCount };
  };

  const handleMergeProducts = async (
    targetId: number,
    sourceIds: number[],
  ): Promise<{ updatedReceiptsCount: number }> => {
    const res = await mergeCatalogProducts(targetId, sourceIds);
    setProducts(sortCatalogList(res.products || []));
    appendAuditLocal(res.auditEntry);
    const removedSet = new Set(res.removedIds || sourceIds);
    setReceipts((prev) =>
      prev.map((r) => ({
        ...r,
        items: r.items.map((it) => ({
          ...it,
          catalogProductId:
            it.catalogProductId != null && removedSet.has(it.catalogProductId)
              ? res.target.id
              : it.catalogProductId,
          breakdown: it.breakdown?.map((b) =>
            b.catalogProductId != null && removedSet.has(b.catalogProductId)
              ? { ...b, catalogProductId: res.target.id }
              : b,
          ),
        })),
      })),
    );
    setVendingData((prev) => {
      const nextMaps = { ...(prev.mappings || {}) };
      let changed = false;
      Object.entries(nextMaps).forEach(([k, v]) => {
        if (typeof v === 'string' && v.startsWith('__cat__:')) {
          const cid = Number(v.slice('__cat__:'.length));
          if (removedSet.has(cid)) {
            nextMaps[k] = `__cat__:${res.target.id}`;
            changed = true;
          }
        } else if (typeof v === 'string' && v.startsWith('cat:')) {
          const cid = Number(v.slice('cat:'.length));
          if (removedSet.has(cid)) {
            nextMaps[k] = `cat:${res.target.id}`;
            changed = true;
          }
        }
      });
      return changed ? { ...prev, mappings: nextMaps } : prev;
    });
    notify(
      `Merged ${sourceIds.length} duplicate(s) into "${res.target.name}" (${res.updatedReceiptsCount} receipt(s) relinked).`,
      'ok',
    );
    return { updatedReceiptsCount: res.updatedReceiptsCount };
  };

  const handleUpdateDismissedLegacyKeys = useCallback(
    async (nextKeys: string[], detail?: string): Promise<void> => {
      const prev = dismissedLegacyKeys;
      setDismissedLegacyKeys(nextKeys);
      try {
        const res = await saveDismissedLegacyKeys(nextKeys, detail);
        setDismissedLegacyKeys(res.dismissedLegacyKeys || nextKeys);
        appendAuditLocal(res.auditEntry);
      } catch (err: unknown) {
        setDismissedLegacyKeys(prev);
        throw err;
      }
    },
    [dismissedLegacyKeys, appendAuditLocal],
  );

  const handleLearnCatalogAliases = useCallback(
    async (
      updates: Array<{
        catalogProductId: number;
        supplierAliases?: string[];
        vendingAliases?: string[];
      }>,
    ) => {
      if (!can('act.manageProducts') || updates.length === 0) return;
      const grouped = new Map<
        number,
        { supplier: Set<string>; vending: Set<string> }
      >();
      for (const u of updates) {
        if (!u.catalogProductId) continue;
        let entry = grouped.get(u.catalogProductId);
        if (!entry) {
          entry = { supplier: new Set(), vending: new Set() };
          grouped.set(u.catalogProductId, entry);
        }
        (u.supplierAliases || []).forEach((a) => {
          const t = a.trim();
          if (t) entry!.supplier.add(t);
        });
        (u.vendingAliases || []).forEach((a) => {
          const t = a.trim();
          if (t) entry!.vending.add(t);
        });
      }

      let learnedCount = 0;
      for (const [id, entry] of grouped.entries()) {
        const existing = productsRef.current.find((p) => p.id === id);
        if (!existing) continue;

        const existingSupNorm = new Set(
          (existing.supplierAliases || []).map((a) => normCatalogText(a)),
        );
        const existingVendNorm = new Set(
          (existing.vendingAliases || []).map((a) => normCatalogText(a)),
        );

        const newSup = [...entry.supplier].filter((a) => {
          const k = normCatalogText(a);
          if (!k || existingSupNorm.has(k)) return false;
          existingSupNorm.add(k);
          return true;
        });
        const newVend = [...entry.vending].filter((a) => {
          const k = normCatalogText(a);
          if (!k || existingVendNorm.has(k)) return false;
          existingVendNorm.add(k);
          return true;
        });

        if (newSup.length === 0 && newVend.length === 0) continue;

        try {
          const res = await updateCatalogProduct(id, {
            name: existing.name,
            sizeLabel: existing.sizeLabel,
            brand: existing.brand,
            categoryGroup: existing.categoryGroup,
            subCategory: existing.subCategory,
            defaultPack: existing.defaultPack,
            barcode: existing.barcode,
            supplierAliases: [...(existing.supplierAliases || []), ...newSup],
            vendingAliases: [...(existing.vendingAliases || []), ...newVend],
            active: existing.active,
            notes: existing.notes,
          });
          productsRef.current = sortCatalogList(
            productsRef.current.map((p) => (p.id === id ? res.product : p)),
          );
          setProducts((prev) =>
            sortCatalogList(prev.map((p) => (p.id === id ? res.product : p))),
          );
          appendAuditLocal(res.auditEntry);
          learnedCount += newSup.length + newVend.length;
        } catch {
          // Keep workspace link intact if catalog alias sync fails transiently
        }
      }

      if (learnedCount > 0) {
        notify(
          `Saved ${learnedCount} product alias${learnedCount === 1 ? '' : 'es'} to Master Catalog.`,
          'ok',
        );
      }
    },
    [can, appendAuditLocal, notify],
  );

  if (!ready) {
    return (
      <div className="operations-shell min-h-screen flex items-center justify-center">
        <div className="flex items-center gap-2.5 text-sm text-[var(--muted)]">
          <Loader2 className="w-4 h-4 animate-spin text-[var(--accent)]" />
          <span>Loading Operations workspace…</span>
        </div>
      </div>
    );
  }

  if (!session) {
    return (
      <div className="operations-shell min-h-screen">
        <LoginGate
          appName={config.appName}
          theme={config.theme}
          accentTheme={config.accentTheme}
          themeEnabled={config.themeEnabled}
          logoSrc={logoSrc}
          envLabel={config.envLabel}
          authError={authError}
          signedInCloudEmail={signedInCloudEmail}
          backendMode={backendMode}
          standaloneForced={standaloneForced}
          localInitialized={localInitialized}
          localDbPath={localDbPath}
          onCycleTheme={cycleTheme}
          onToggleAccentTheme={toggleAccentTheme}
          onSwitchBackendMode={handleSwitchBackendMode}
          onGoogleLogin={handleGoogleLogin}
          onRetryCloudLogin={handleRetryCloudLogin}
          onCloudSignOut={handleCloudSignOut}
          onLocalSetupAdmin={handleLocalSetupAdmin}
          onLocalLogin={handleLocalLogin}
          onLocalRegister={handleLocalRegister}
          onBackToDirectory={onBackToDirectory}
        />
        {toast && (
          <div
            role="status"
            className={`fixed bottom-4 right-4 z-50 oh-panel rounded-xl px-4 py-2.5 text-sm shadow-lg ${
              toast.tone === 'bad'
                ? 'border-[var(--bad)] text-[var(--bad)]'
                : 'border-[var(--ok)] text-[var(--ok)]'
            }`}
          >
            {toast.msg}
          </div>
        )}
      </div>
    );
  }

  const canEdit = can('act.edit');
  const pendingCount = users.filter((u) => u.role === 'guest' && u.active).length;

  return (
    <div className="operations-shell min-h-screen flex flex-col lg:flex-row">
      <SidebarNav
        appName={config.appName}
        activeTab={activeTab}
        adminSub={adminSub}
        session={session}
        theme={config.theme}
        accentTheme={config.accentTheme}
        themeEnabled={config.themeEnabled}
        logoSrc={logoSrc}
        pendingCount={can('act.manageUsers') ? pendingCount : 0}
        collapsed={sidebarCollapsed}
        onToggleCollapse={() => setSidebarCollapsed((c) => !c)}
        can={can}
        onSelectTab={setActiveTab}
        onSelectAdminSub={setAdminSub}
        onCycleTheme={cycleTheme}
        onToggleAccentTheme={toggleAccentTheme}
        onOpenProfile={() => setShowProfile(true)}
        onLogout={handleLogout}
        onBackToDirectory={onBackToDirectory}
      />

      <div className="flex-1 min-w-0 flex flex-col">
        {!canEdit && (
          <div
            role="status"
            className="bg-[var(--warnbg)] border-b border-[var(--warn)] px-4 py-2 text-xs text-[var(--warn)]"
          >
            <div className="max-w-[1140px] mx-auto">
              {session.role === 'guest' ? (
                <>
                  <strong>Guest Mode (View-Only) · Pending Admin Approval:</strong> You can browse existing workspace tabs, but uploading files, editing records, running AI reading, exporting, and Admin tools are locked until an Admin approves your account.
                </>
              ) : (
                <>
                  <strong>View-Only Access:</strong> Your role ({ROLE_LABELS[session.role]}) does not include editing permissions.
                </>
              )}
            </div>
          </div>
        )}

        <main className="flex-1 min-w-0">
        {activeTab === 'receipts' && can('tab.receipts') && (
          <ReceiptsTab
            receipts={receipts}
            setReceipts={setReceipts}
            products={products}
            aiReady={aiReady}
            currency={config.currency}
            logoSrc={logoSrc}
            restoredCount={restoredCount}
            canEdit={canEdit}
            canManageProducts={can('act.manageProducts')}
            canExport={can('act.export')}
            canDelete={can('act.delete')}
            onCreateCatalogProduct={handleCreateProduct}
            onOpenProductsTab={() => setActiveTab('products')}
            onGuardExport={guardExport}
            onGuardDelete={guardDelete}
            onLogData={(a, d, st) => logEvent('DATA', a, d, st || 'SUCCESS')}
            onLogExport={logExport}
            settingsEpoch={settingsEpoch}
            syncInfo={receiptSync}
            onRetrySync={() => runReceiptCloudSync(receipts)}
          />
        )}

        {activeTab === 'products' && can('tab.products') && (
          <ProductsTab
            products={products}
            receipts={receipts}
            archives={archives}
            vendingData={vendingData}
            reportPrefs={reportPrefs}
            dismissedLegacyKeys={dismissedLegacyKeys}
            canManage={can('act.manageProducts')}
            canExport={can('act.export')}
            onGuardExport={guardExport}
            onCreateProduct={handleCreateProduct}
            onUpdateProduct={handleUpdateProduct}
            onDeleteProduct={handleDeleteProduct}
            onBulkImportProducts={handleBulkImportProducts}
            onMergeProducts={handleMergeProducts}
            onUpdateDismissedLegacyKeys={handleUpdateDismissedLegacyKeys}
            onLearnCatalogAliases={handleLearnCatalogAliases}
            onLogData={(a, d, st) => logEvent('DATA', a, d, st || 'SUCCESS')}
            onLogExport={logExport}
          />
        )}

        {activeTab === 'statements' && can('tab.statements') && (
          <StatementsTab
            statements={statements}
            setStatements={setStatements}
            aiReady={aiReady}
            currency={config.currency}
            logoSrc={logoSrc}
            canEdit={canEdit}
            canExport={can('act.export')}
            canDelete={can('act.delete')}
            onGuardExport={guardExport}
            onGuardDelete={guardDelete}
            onLogData={(a, d, st) => logEvent('DATA', a, d, st || 'SUCCESS')}
            onLogExport={logExport}
            settingsEpoch={settingsEpoch}
          />
        )}

        {activeTab === 'vending' && can('tab.vending') && (
          <VendingTab
            receipts={receipts}
            products={products}
            vendingData={vendingData}
            setVendingData={setVendingData}
            aiReady={aiReady}
            currency={config.currency}
            canEdit={canEdit}
            canManageProducts={can('act.manageProducts')}
            canExport={can('act.export')}
            canDelete={can('act.delete')}
            onLearnCatalogAliases={handleLearnCatalogAliases}
            onGuardExport={guardExport}
            onGuardDelete={guardDelete}
            onLogData={(a, d, st) => logEvent('DATA', a, d, st || 'SUCCESS')}
            onLogExport={logExport}
          />
        )}

        {activeTab === 'stock' && can('tab.stock') && (
          <StockTab
            receipts={receipts}
            setReceipts={setReceipts}
            products={products}
            vendingData={vendingData}
            setVendingData={setVendingData}
            archives={archives}
            aiReady={aiReady}
            currency={config.currency}
            canEdit={canEdit}
            canManageProducts={can('act.manageProducts')}
            canExport={can('act.export')}
            onLearnCatalogAliases={handleLearnCatalogAliases}
            onGuardExport={guardExport}
            onLogData={(a, d, st) => logEvent('DATA', a, d, st || 'SUCCESS')}
            onLogExport={logExport}
          />
        )}

        {activeTab === 'match' && can('tab.match') && (
          <MatchTab
            receipts={receipts}
            statements={statements}
            currency={config.currency}
            canExport={can('act.export')}
            onGuardExport={guardExport}
            onLogExport={logExport}
          />
        )}

        {activeTab === 'reports' && can('tab.reports') && (
          <ReportsTab
            receipts={receipts}
            statements={statements}
            vendingData={vendingData}
            products={products}
            archives={archives}
            reportPrefs={reportPrefs}
            currency={config.currency}
            canEdit={canEdit}
            canDelete={can('act.delete')}
            canExport={can('act.export')}
            onGuardExport={guardExport}
            onUpdateReportPrefs={async (nextPrefs, detail) => {
              const prevPrefs = reportPrefs;
              setReportPrefs(nextPrefs);
              try {
                const res = await saveCloudReportPrefs(nextPrefs, detail);
                setReportPrefs(res.reportPrefs);
                appendAuditLocal(res.auditEntry);
                notify('Report preferences saved.', 'ok');
              } catch (err: unknown) {
                setReportPrefs(prevPrefs);
                const msg =
                  err instanceof Error ? err.message : 'Failed to save report preferences.';
                notify(msg, 'bad');
                throw err;
              }
            }}
            onArchiveWorkspace={async (label, resetActive, carryForwardStock = true) => {
              const res = await archiveWorkspaceInCloud(label, resetActive, carryForwardStock);
              setArchives((prev) => [res.archive, ...prev]);
              appendAuditLocal(res.auditEntry);
              if (res.resetActive) {
                const nextVend: VendingWorkspaceData = res.nextVending || {
                  sales: [],
                  filePurchases: [],
                  mappings: {},
                  stockEdits: {},
                };
                skipNextReceiptsSyncRef.current = true;
                skipNextStatementsSyncRef.current = true;
                skipNextVendingSyncRef.current = true;
                setReceipts([]);
                setStatements([]);
                setVendingData(nextVend);
                setRestoredCount(0);
                persistReceipts([]).catch(() => {});
                persistStatements([]).catch(() => {});
                saveVendingMappings(nextVend.mappings);
                saveVendingStockEdits(nextVend.stockEdits);
                saveStoredPurchaseFiles(nextVend.filePurchases);
                const storageLabel = isLocalMode() ? 'local SQLite storage' : 'cloud storage';
                setReceiptSync({
                  status: 'synced',
                  count: 0,
                  detail:
                    res.carriedSkuCount > 0
                      ? `Workspace reset · ${res.carriedSkuCount} SKU(s) retained as opening stock`
                      : `Workspace reset · batch archived in ${storageLabel}`,
                  updatedAt: new Date().toLocaleTimeString(),
                  visible: true,
                });
                notify(
                  res.carriedSkuCount > 0
                    ? `Batch archived. Workspace reset & retained ${res.carriedSkuCount} SKU(s) (${res.carriedTotalUnits} units) as opening stock.`
                    : `Batch archived to ${storageLabel} and workspace reset for fresh entries.`,
                  'ok',
                );
              } else {
                notify(
                  isLocalMode()
                    ? 'Snapshot saved to local SQLite archive history.'
                    : 'Snapshot saved to cloud archive history.',
                  'ok',
                );
              }
            }}
            onDeleteArchive={async (id, label) => {
              const res = await deleteCloudArchive(id);
              setArchives((prev) => prev.filter((a) => a.id !== id));
              appendAuditLocal(res.auditEntry);
              notify(`Removed archived batch "${label}".`, 'ok');
            }}
            onLogExport={logExport}
          />
        )}

        {activeTab === 'remarks' && can('tab.remarks') && (
          <RemarksTab
            remarks={remarks}
            currentUserEmail={session.username}
            canEdit={canEdit}
            canDelete={can('act.delete')}
            onSaveRemarks={async (nextItems, detail) => {
              const prev = remarks;
              setRemarks(nextItems);
              try {
                const res = await saveCloudRemarks(nextItems, detail);
                setRemarks(res.remarks);
                appendAuditLocal(res.auditEntry);
                notify('Remarks saved.', 'ok');
              } catch (err: unknown) {
                setRemarks(prev);
                const msg =
                  err instanceof Error ? err.message : 'Failed to save remarks.';
                notify(msg, 'bad');
                throw err;
              }
            }}
          />
        )}

        {activeTab === 'admin' && can('tab.admin') && (
          <AdminTab
            session={session}
            config={config}
            logoSrc={logoSrc}
            users={users}
            rbac={rbac}
            raci={raci}
            audit={audit}
            receipts={receipts}
            statements={statements}
            vendingSales={vendingData.sales}
            adminSub={adminSub}
            onChangeAdminSub={setAdminSub}
            can={can}
            onUpdateConfig={(next, detail) => {
              setConfig(next);
              saveCloudConfig(next, detail)
                .then(({ auditEntry }) => appendAuditLocal(auditEntry))
                .catch((err: unknown) =>
                  notify(
                    err instanceof Error ? err.message : 'Failed to save configuration.',
                    'bad',
                  ),
                );
            }}
            onUpdateLogo={(dataUrl) => {
              setLogoSrc(dataUrl);
              saveCloudLogo(dataUrl)
                .then(({ auditEntry }) => appendAuditLocal(auditEntry))
                .catch((err: unknown) =>
                  notify(
                    err instanceof Error ? err.message : 'Failed to save logo.',
                    'bad',
                  ),
                );
            }}
            onUpdateUserRole={(uid, email, nextRole) => {
              const prevUsers = users;
              setUsers((cur) =>
                cur.map((u) => (u.id === uid ? { ...u, role: nextRole } : u)),
              );
              updateCloudUser(uid, {
                role: nextRole,
                action: 'User role changed',
                detail: `${email} changed to ${ROLE_LABELS[nextRole]}`,
              })
                .then(({ user, auditEntry }) => {
                  setUsers((cur) => cur.map((u) => (u.id === uid ? user : u)));
                  appendAuditLocal(auditEntry);
                  notify(`${email} role set to ${ROLE_LABELS[nextRole]}.`, 'ok');
                })
                .catch((err: unknown) => {
                  setUsers(prevUsers);
                  notify(
                    err instanceof Error ? err.message : 'Failed to update user role.',
                    'bad',
                  );
                });
            }}
            onToggleUserActive={(uid, email, nextActive) => {
              const prevUsers = users;
              setUsers((cur) =>
                cur.map((u) => (u.id === uid ? { ...u, active: nextActive } : u)),
              );
              updateCloudUser(uid, {
                active: nextActive,
                action: nextActive ? 'User enabled' : 'User disabled',
                detail: `${email} ${nextActive ? 'enabled' : 'disabled'}`,
                status: nextActive ? 'SUCCESS' : 'WARNING',
              })
                .then(({ user, auditEntry }) => {
                  setUsers((cur) => cur.map((u) => (u.id === uid ? user : u)));
                  appendAuditLocal(auditEntry);
                  notify(`${email} ${nextActive ? 'enabled' : 'disabled'}.`, 'ok');
                })
                .catch((err: unknown) => {
                  setUsers(prevUsers);
                  notify(
                    err instanceof Error ? err.message : 'Failed to update user status.',
                    'bad',
                  );
                });
            }}
            onDeleteUser={(uid, email) => {
              const prevUsers = users;
              setUsers((cur) => cur.filter((u) => u.id !== uid));
              deleteCloudUser(uid, email)
                .then(({ auditEntry }) => {
                  appendAuditLocal(auditEntry);
                  notify(`Removed ${email}.`, 'ok');
                })
                .catch((err: unknown) => {
                  setUsers(prevUsers);
                  notify(
                    err instanceof Error ? err.message : 'Failed to remove user.',
                    'bad',
                  );
                });
            }}
            onUpdateRbac={(next, detail) => {
              setRbac(next);
              saveCloudRbac(next, detail)
                .then(({ rbac: savedRbac, auditEntry }) => {
                  setRbac(savedRbac);
                  appendAuditLocal(auditEntry);
                })
                .catch((err: unknown) =>
                  notify(
                    err instanceof Error ? err.message : 'Failed to save RBAC rules.',
                    'bad',
                  ),
                );
            }}
            onUpdateRaci={(nextRaci, nextRbac, detail) => {
              const prevRaci = raci;
              const prevRbac = rbac;
              setRaci(nextRaci);
              if (nextRbac) setRbac(nextRbac);
              saveCloudRaci(nextRaci, nextRbac, detail)
                .then(({ raci: savedRaci, rbac: savedRbac, auditEntry }) => {
                  setRaci(savedRaci);
                  if (savedRbac) setRbac(savedRbac);
                  appendAuditLocal(auditEntry);
                })
                .catch((err: unknown) => {
                  setRaci(prevRaci);
                  if (nextRbac) setRbac(prevRbac);
                  notify(
                    err instanceof Error ? err.message : 'Failed to save RACI matrix.',
                    'bad',
                  );
                });
            }}
            onClearAudit={() => {
              clearCloudAudit()
                .then(({ auditEntry }) => {
                  setAudit([auditEntry]);
                  notify('Audit log cleared.', 'ok');
                })
                .catch((err: unknown) =>
                  notify(
                    err instanceof Error ? err.message : 'Failed to clear audit log.',
                    'bad',
                  ),
                );
            }}
            onLog={(cat, a, d, st) => logEvent(cat, a, d, st || 'SUCCESS')}
            onAiStatusChanged={() => {
              setAiReady(aiSample.hasKey());
              syncAiStatus();
            }}
            onSettingsRestored={() => {
              setSettingsEpoch((x) => x + 1);
            }}
            onResetAllData={async ({ includeArchives, clearLocalRules }) => {
              const res = await resetAllWorkspaceDataInCloud({ includeArchives });
              skipNextReceiptsSyncRef.current = true;
              skipNextStatementsSyncRef.current = true;
              skipNextVendingSyncRef.current = true;
              setReceipts([]);
              setStatements([]);
              setVendingData({
                sales: [],
                filePurchases: [],
                mappings: {},
                stockEdits: {},
              });
              setRestoredCount(0);
              if (res.includeArchives) {
                setArchives([]);
              }
              appendAuditLocal(res.auditEntry);
              persistReceipts([]).catch(() => {});
              persistStatements([]).catch(() => {});
              saveVendingMappings({});
              saveVendingStockEdits({});
              saveStoredPurchaseFiles([]);
              if (clearLocalRules) {
                lsDel('rc_memory');
                lsDel('rc_brands');
                lsDel('rc_brands_dismissed');
                lsDel('bs_branches');
                lsDel('bs_rules');
                setSettingsEpoch((x) => x + 1);
              }
              setReceiptSync({
                status: 'synced',
                count: 0,
                detail: `All workspace data reset in ${isLocalMode() ? 'local SQLite' : 'cloud storage'}`,
                updatedAt: new Date().toLocaleTimeString(),
                visible: true,
              });
              notify('All workspace data has been reset.', 'ok');
            }}
            onClearMonthData={async ({ month, clearReceipts, clearStatements, clearSales }) => {
              const res = await clearWorkspaceMonthInCloud({
                month,
                clearReceipts,
                clearStatements,
                clearSales,
              });
              if (clearReceipts) {
                const nextReceipts = receipts.filter(
                  (r) => String(r.d?.date || '').trim().slice(0, 7) !== month,
                );
                if (nextReceipts.length !== receipts.length) {
                  skipNextReceiptsSyncRef.current = true;
                  setReceipts(nextReceipts);
                  setRestoredCount(nextReceipts.length);
                  persistReceipts(nextReceipts).catch(() => {});
                  setReceiptSync({
                    status: 'synced',
                    count: nextReceipts.length,
                    detail: `Cleared ${month} receipts · ${nextReceipts.length} remaining`,
                    updatedAt: new Date().toLocaleTimeString(),
                    visible: true,
                  });
                }
              }
              if (clearStatements) {
                const nextStatements = statements
                  .map((st) => {
                    const keptTxns = (st.txns || []).filter((t) => {
                      const dt = new Date(t.date);
                      if (Number.isNaN(dt.getTime())) return true;
                      return dt.toISOString().slice(0, 7) !== month;
                    });
                    if (keptTxns.length === (st.txns || []).length) return st;
                    if (keptTxns.length === 0) return null;
                    return { ...st, txns: keptTxns };
                  })
                  .filter((st): st is BankStatementResult => st !== null);
                skipNextStatementsSyncRef.current = true;
                setStatements(nextStatements);
                persistStatements(nextStatements).catch(() => {});
              }
              if (clearSales) {
                const nextSales = vendingData.sales.filter(
                  (s) => !String(s.dateIso || '').startsWith(month),
                );
                if (nextSales.length !== vendingData.sales.length) {
                  skipNextVendingSyncRef.current = true;
                  setVendingData((prev) => ({
                    ...prev,
                    sales: nextSales,
                  }));
                }
              }
              appendAuditLocal(res.auditEntry);
              notify(`Cleared selected data for ${month}.`, 'ok');
            }}
            onNotify={notify}
            backendMode={backendMode}
            localDbPath={localDbPath}
            onCreateLocalUser={backendMode === 'local' ? handleCreateLocalUser : undefined}
            onResetLocalUserPassword={
              backendMode === 'local' ? handleResetLocalUserPassword : undefined
            }
            onDownloadLocalBackup={
              backendMode === 'local' && can('tab.backup')
                ? handleDownloadLocalBackup
                : undefined
            }
            onDownloadLocalSqlite={
              backendMode === 'local' && can('tab.backup')
                ? handleDownloadLocalSqlite
                : undefined
            }
            onImportLocalTransfer={
              backendMode === 'local' && can('tab.backup') && can('act.edit')
                ? handleImportLocalTransfer
                : undefined
            }
            onPushLocalToCloud={
              backendMode === 'local' && can('tab.backup') && can('act.edit')
                ? handlePushLocalToCloud
                : undefined
            }
            onPullCloudToLocal={
              backendMode === 'local' && can('tab.backup') && can('act.edit')
                ? handlePullCloudToLocal
                : undefined
            }
          />
        )}
        </main>
      </div>

      {showProfile && (
        <ProfileModal
          session={session}
          backendMode={backendMode}
          theme={config.theme}
          accentTheme={config.accentTheme}
          themeEnabled={config.themeEnabled}
          onChangeTheme={setThemeMode}
          onChangeAccentTheme={setAccentTheme}
          onChangeLocalPassword={
            backendMode === 'local' ? handleChangeLocalPassword : undefined
          }
          onClose={() => setShowProfile(false)}
        />
      )}

      {receiptSync.visible && receiptSync.status !== 'idle' && (
        <div
          role="status"
          aria-live="polite"
          className={`fixed bottom-4 left-4 ${
            sidebarCollapsed ? 'lg:left-[92px]' : 'lg:left-[272px]'
          } z-50 w-80 max-w-[calc(100vw-2rem)] oh-panel rounded-xl px-4 py-3 text-xs shadow-lg border ${
            receiptSync.status === 'error'
              ? 'border-[var(--bad)]'
              : receiptSync.status === 'synced'
                ? 'border-[var(--ok)]'
                : 'border-[var(--accent)]'
          }`}
        >
          <div className="flex items-start gap-2.5">
            {receiptSync.status === 'pending' || receiptSync.status === 'syncing' ? (
              <Loader2 className="w-4 h-4 text-[var(--accent)] animate-spin shrink-0 mt-0.5" />
            ) : receiptSync.status === 'error' ? (
              <AlertCircle className="w-4 h-4 text-[var(--bad)] shrink-0 mt-0.5" />
            ) : (
              <CheckCircle2 className="w-4 h-4 text-[var(--ok)] shrink-0 mt-0.5" />
            )}
            <div className="flex-1 min-w-0">
              <div className="font-semibold flex items-center gap-1.5">
                {backendMode === 'local' ? (
                  <Database className="w-3.5 h-3.5 text-[var(--muted)]" />
                ) : (
                  <Cloud className="w-3.5 h-3.5 text-[var(--muted)]" />
                )}
                <span>
                  {receiptSync.status === 'pending' || receiptSync.status === 'syncing'
                    ? `Saving receipts to ${backendMode === 'local' ? 'local SQLite' : 'cloud'}`
                    : receiptSync.status === 'error'
                      ? `${backendMode === 'local' ? 'Local save' : 'Cloud sync'} failed`
                      : `Saved to ${backendMode === 'local' ? 'local SQLite' : 'cloud'}`}
                </span>
              </div>
              <div className="text-[var(--muted)] mt-0.5 break-words">
                {receiptSync.detail}
                {receiptSync.updatedAt && receiptSync.status === 'synced'
                  ? ` · ${receiptSync.updatedAt}`
                  : ''}
              </div>
            </div>
            {receiptSync.status === 'error' ? (
              <button
                type="button"
                onClick={() => runReceiptCloudSync(receipts)}
                className="px-2 py-1 rounded oh-btn-primary text-[11px] cursor-pointer shrink-0"
              >
                Retry
              </button>
            ) : (
              receiptSync.status === 'synced' && (
                <button
                  type="button"
                  onClick={() => setReceiptSync((cur) => ({ ...cur, visible: false }))}
                  aria-label="Dismiss sync status"
                  className="text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer shrink-0"
                >
                  <X className="w-3.5 h-3.5" />
                </button>
              )
            )}
          </div>
          {(receiptSync.status === 'pending' || receiptSync.status === 'syncing') && (
            <div className="mt-2.5 w-full h-1.5 rounded-full bg-[var(--line)] overflow-hidden">
              <div
                className={`h-full rounded-full bg-[var(--accent)] transition-all duration-500 ${
                  receiptSync.status === 'pending' ? 'w-1/3 animate-pulse' : 'w-4/5 animate-pulse'
                }`}
              />
            </div>
          )}
        </div>
      )}

      {toast && (
        <div
          role="status"
          className={`fixed bottom-4 right-4 z-50 oh-panel rounded-xl px-4 py-2.5 text-sm shadow-lg ${
            toast.tone === 'bad'
              ? 'border-[var(--bad)] text-[var(--bad)]'
              : 'border-[var(--ok)] text-[var(--ok)]'
          }`}
        >
          {toast.msg}
        </div>
      )}
    </div>
  );
}

