import { useCallback, useEffect, useMemo, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut } from 'firebase/auth';
import { AlertCircle, Lock, LogOut, Moon, Sun, X } from 'lucide-react';
import { TopBar } from './components/TopBar';
import { HomeDirectoryPage } from './components/HomeDirectoryPage';
import { HallGalleryPage } from './components/HallGalleryPage';
import { HallCalculatorPage } from './components/HallCalculatorPage';
import { ImageStudioPage } from './components/ImageStudioPage';
import { QrGeneratorPage } from './components/QrGeneratorPage';
import { QrReaderPage } from './components/QrReaderPage';
import { LibraryPage } from './components/LibraryPage';
import { SettingsPage } from './components/SettingsPage';
import { OperationsWorkspace } from './components/OperationsWorkspace';
import { PluginViewerPage } from './components/PluginViewerPage';
import { AdminAccessGate } from './components/AdminAccessGate';
import { ErrorBoundary } from './components/ErrorBoundary';
import { auth, googleAuthProvider } from './lib/firebase';
import {
  buildBuiltinDefaultCards,
  canAccessDirectoryCard,
  filterVisibleDirectoryCards,
  isSuperAdminIdentity,
  resolveDirectoryAccess,
} from './plugins/directoryCmsLogic';
import { syncSignedInGoogleUser } from './services/googleUsersService';
import {
  loadInitialDirectoryCards,
  saveDirectoryCardsToLocalServer,
} from './plugins/directoryCmsService';
import { formatAuthErrorMessage } from './services/authError';
import { ALL_NATIVE_PLUGINS } from './plugins/registry';
import type { DirectoryCardConfig } from './plugins/types';
import type {
  DecodedQrRecord,
  GeneratedImageRecord,
  HallPricingConfig,
  ImageStudioPreset,
  PublicShortLinkRecord,
  QrGeneratorPreset,
  SavedQrRecord,
  StudioBranding,
  StudioPage,
} from './types/studio';
import {
  clearAllLocalData,
  deletePublicShortLink,
  deleteQrRecord,
  deleteSavedImage,
  deleteScanRecord,
  importLocalBackup,
  loadBranding,
  loadHallPricingConfig,
  loadPublicShortLinks,
  loadSavedImages,
  loadSavedQrCodes,
  loadScanHistory,
  loadTheme,
  resetBranding,
  resetHallPricingConfig,
  saveBranding,
  saveGeneratedImage,
  saveHallPricingConfig,
  savePublicShortLink,
  saveQrRecord,
  saveScanRecord,
  saveTheme,
} from './utils/storage';

function readRouteFromHash(): { page: StudioPage; pluginId: string | null } {
  const hash = window.location.hash.replace(/^#/, '');
  if (hash.startsWith('plugin/')) {
    const id = hash.slice('plugin/'.length).trim();
    if (id) {
      return { page: 'plugin', pluginId: id };
    }
  }
  if (
    hash === 'home' ||
    hash === 'hall-gallery' ||
    hash === 'hall-calculator' ||
    hash === 'image-studio' ||
    hash === 'qr-generator' ||
    hash === 'qr-reader' ||
    hash === 'library' ||
    hash === 'settings' ||
    hash === 'operations'
  ) {
    return { page: hash, pluginId: null };
  }
  return { page: 'home', pluginId: null };
}

export default function App() {
  const initialRoute = readRouteFromHash();
  const [activePage, setActivePage] = useState<StudioPage>(initialRoute.page);
  const [activePluginId, setActivePluginId] = useState<string | null>(initialRoute.pluginId);
  const [theme, setTheme] = useState<'dark' | 'light'>(loadTheme);
  const [branding, setBranding] = useState<StudioBranding>(loadBranding);
  const [hallPricing, setHallPricing] = useState<HallPricingConfig>(loadHallPricingConfig);
  const [hasServerApiKey, setHasServerApiKey] = useState<boolean | null>(null);

  const [savedImages, setSavedImages] = useState<GeneratedImageRecord[]>(loadSavedImages);
  const [savedQrCodes, setSavedQrCodes] = useState<SavedQrRecord[]>(loadSavedQrCodes);
  const [scanHistory, setScanHistory] = useState<DecodedQrRecord[]>(loadScanHistory);
  const [publicShortLinks, setPublicShortLinks] = useState<PublicShortLinkRecord[]>(
    loadPublicShortLinks,
  );

  const [directoryCards, setDirectoryCards] = useState<DirectoryCardConfig[]>(() =>
    buildBuiltinDefaultCards(ALL_NATIVE_PLUGINS),
  );
  const [localPluginEngine, setLocalPluginEngine] = useState<'sqlite' | 'json' | 'browser'>('sqlite');
  const [localPluginDbPath, setLocalPluginDbPath] = useState<string>('data/plugins.db');
  const [authUserInfo, setAuthUserInfo] = useState<{
    uid: string;
    email: string | null;
    emailVerified: boolean;
    firestoreRole: string | null;
    firestoreActive: boolean | null;
  } | null>(null);
  const [authBusy, setAuthBusy] = useState(false);
  const [authActionError, setAuthActionError] = useState<string | null>(null);

  const [pendingQrLogo, setPendingQrLogo] = useState<string | null>(null);
  const [pendingQrPayload, setPendingQrPayload] = useState<string | null>(null);
  const [pendingQrPreset, setPendingQrPreset] = useState<QrGeneratorPreset | null>(null);
  const [pendingImagePreset, setPendingImagePreset] = useState<ImageStudioPreset | null>(null);

  const isLocalHost =
    typeof window !== 'undefined' &&
    (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') &&
    new URLSearchParams(window.location.search).get('preview') !== 'public';

  const directoryAccess = useMemo(
    () =>
      resolveDirectoryAccess({
        isLocalHost,
        emailVerified: Boolean(authUserInfo?.emailVerified),
        email: authUserInfo?.email,
        firestoreRole: authUserInfo?.firestoreRole,
        firestoreActive: authUserInfo?.firestoreActive,
      }),
    [isLocalHost, authUserInfo],
  );

  const isSuperAdmin = useMemo(
    () =>
      isSuperAdminIdentity({
        emailVerified: Boolean(authUserInfo?.emailVerified),
        email: authUserInfo?.email,
        firestoreRole: authUserInfo?.firestoreRole,
        firestoreActive: authUserInfo?.firestoreActive,
      }),
    [authUserInfo],
  );

  // Sync dark class on <html>
  useEffect(() => {
    const root = document.documentElement;
    if (theme === 'dark') {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
    saveTheme(theme);
  }, [theme]);

  // Sync dynamic App Name & Favicon (.ico / PNG / SVG)
  useEffect(() => {
    if (activePage !== 'operations') {
      document.title = `${branding.appName} — High-Res Image & QR Suite`;
    }
    const link = document.getElementById('app-favicon') as HTMLLinkElement | null;
    if (link) {
      link.href = branding.faviconDataUrl || '/assets/aistudio/KomasPutra-300_db39d4ae.png';
    }
  }, [branding, activePage]);

  // Sync URL hash for back/forward navigation
  useEffect(() => {
    const handleHashChange = () => {
      const next = readRouteFromHash();
      setActivePage(next.page);
      setActivePluginId(next.pluginId);
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

  // Refresh Main Directory CMS cards from Local PC SQLite & Central Firestore
  const refreshDirectoryCards = useCallback(async (includeProtected: boolean) => {
    try {
      const res = await loadInitialDirectoryCards(ALL_NATIVE_PLUGINS, {
        includeStaffAndAdmin: includeProtected,
      });
      setDirectoryCards(res.cards);
      setLocalPluginEngine(res.localEngine);
      setLocalPluginDbPath(res.localDbPath);
    } catch {
      // Keep current cards if offline
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void refreshDirectoryCards(isLocalHost);
    const unsub = onAuthStateChanged(auth, async (fbUser) => {
      if (!fbUser) {
        if (!cancelled) {
          setAuthUserInfo(null);
          void refreshDirectoryCards(isLocalHost);
        }
        return;
      }

      if (!fbUser.emailVerified) {
        if (!cancelled) {
          setAuthUserInfo(null);
          setAuthActionError(
            'Your Google account email is not verified. Please sign in with a verified Google account.',
          );
          void refreshDirectoryCards(isLocalHost);
        }
        return;
      }

      const bootstrapMatch = isSuperAdminIdentity({
        emailVerified: true,
        email: fbUser.email,
      });

      if (!cancelled) {
        setAuthActionError(null);
        setAuthUserInfo({
          uid: fbUser.uid,
          email: fbUser.email,
          emailVerified: true,
          firestoreRole: bootstrapMatch ? 'superadmin' : null,
          firestoreActive: true,
        });
      }

      let firestoreRole: string | null = bootstrapMatch ? 'superadmin' : null;
      let firestoreActive: boolean | null = true;
      try {
        const synced = await syncSignedInGoogleUser({
          uid: fbUser.uid,
          email: fbUser.email,
          displayName: fbUser.displayName,
          emailVerified: fbUser.emailVerified,
        });
        firestoreRole = synced.firestoreRole;
        firestoreActive = synced.firestoreActive;
        if (!cancelled && synced.firestoreActive === false) {
          setAuthActionError(
            'This Google account has been rejected or disabled by an administrator.',
          );
        }
      } catch (err) {
        if (!cancelled && !bootstrapMatch) {
          setAuthActionError(formatAuthErrorMessage(err));
        }
      }

      if (cancelled) return;
      const nextInfo = {
        uid: fbUser.uid,
        email: fbUser.email,
        emailVerified: fbUser.emailVerified,
        firestoreRole,
        firestoreActive,
      };
      setAuthUserInfo(nextInfo);
      const nextAccess = resolveDirectoryAccess({
        isLocalHost,
        emailVerified: nextInfo.emailVerified,
        email: nextInfo.email,
        firestoreRole,
        firestoreActive,
      });
      void refreshDirectoryCards(nextAccess.isStaffAccess || nextAccess.isAdminAccess);
    });
    return () => {
      cancelled = true;
      unsub();
    };
  }, [refreshDirectoryCards, isLocalHost]);

  // Check local server health / API key presence
  useEffect(() => {
    fetch('/api/health')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && typeof data.hasApiKey === 'boolean') {
          setHasServerApiKey(data.hasApiKey);
        }
      })
      .catch(() => {
        // Ignore if static preview
      });
  }, []);

  const navigate = (page: StudioPage, pluginId?: string) => {
    setActivePage(page);
    if (page === 'plugin' && pluginId) {
      setActivePluginId(pluginId);
      const targetHash = `plugin/${pluginId}`;
      if (window.location.hash !== `#${targetHash}`) {
        window.location.hash = targetHash;
      }
    } else {
      setActivePluginId(null);
      if (window.location.hash !== `#${page}`) {
        window.location.hash = page;
      }
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const handleOpenDirectoryCard = (card: DirectoryCardConfig) => {
    if (card.kind === 'builtin') {
      if (
        card.id === 'hall-gallery' ||
        card.id === 'hall-calculator' ||
        card.id === 'image-studio' ||
        card.id === 'operations'
      ) {
        navigate(card.id);
        return;
      }
    }
    if (card.kind === 'external-url' && card.target) {
      window.location.assign(card.target);
      return;
    }
    navigate('plugin', card.id);
  };

  const handleSaveDirectoryCards = async (next: DirectoryCardConfig[]) => {
    setDirectoryCards(next);
    await saveDirectoryCardsToLocalServer(next);
  };

  const handleResetDirectoryCards = async () => {
    const defaults = buildBuiltinDefaultCards(ALL_NATIVE_PLUGINS);
    setDirectoryCards(defaults);
    await saveDirectoryCardsToLocalServer(defaults);
  };

  const handleGoogleSignIn = async () => {
    setAuthBusy(true);
    setAuthActionError(null);
    try {
      await signInWithPopup(auth, googleAuthProvider);
    } catch (err) {
      setAuthActionError(formatAuthErrorMessage(err));
    } finally {
      setAuthBusy(false);
    }
  };

  const handleGoogleSignOut = async () => {
    setAuthActionError(null);
    await signOut(auth);
  };

  const visibleDirectoryCards = useMemo(
    () =>
      filterVisibleDirectoryCards(directoryCards, {
        isAuthenticated: directoryAccess.isStaffAccess,
        isAdmin: directoryAccess.isAdminAccess,
      }),
    [directoryCards, directoryAccess],
  );

  const activePluginCard = useMemo(
    () =>
      activePage === 'plugin' && activePluginId
        ? directoryCards.find((c) => c.id === activePluginId) || null
        : null,
    [activePage, activePluginId, directoryCards],
  );

  const handleUseImageAsQrLogo = (dataUrl: string) => {
    setPendingQrLogo(dataUrl);
    navigate('qr-generator');
  };

  const handleEditInGenerator = (payload: string) => {
    setPendingQrPayload(payload);
    navigate('qr-generator');
  };

  const handleOpenSavedQr = (record: SavedQrRecord) => {
    setPendingQrPreset({
      id: record.id,
      payload: record.payload,
      payloadType: record.payloadType,
      design: record.design,
      clearUrlForReuse: false,
    });
    navigate('qr-generator');
  };

  const handleReuseQrStyleForNewUrl = (record: SavedQrRecord) => {
    setPendingQrPreset({
      design: record.design,
      payloadType: 'url',
      clearUrlForReuse: true,
    });
    navigate('qr-generator');
  };

  const handleDuplicateQr = (record: SavedQrRecord) => {
    const copy: SavedQrRecord = {
      ...record,
      id: `qr-${Date.now()}`,
      label: `${record.label} (Copy)`,
      createdAt: new Date().toISOString(),
    };
    setSavedQrCodes(saveQrRecord(copy));
  };

  const handleReuseImageStyle = (record: GeneratedImageRecord) => {
    setPendingImagePreset({
      prompt: record.prompt,
      imageSize: record.imageSize,
      aspectRatio: record.aspectRatio,
      referenceImageDataUrl: record.imageDataUrl,
      title: record.title,
    });
    navigate('image-studio');
  };

  const handleDuplicateImage = (record: GeneratedImageRecord) => {
    const copy: GeneratedImageRecord = {
      ...record,
      id: `gen-${Date.now()}`,
      title: `${record.title || 'Generated Image'} (Copy)`,
      createdAt: new Date().toISOString(),
    };
    setSavedImages(saveGeneratedImage(copy));
  };

  const isWeddingMode =
    activePage === 'hall-gallery' || activePage === 'hall-calculator';

  if (activePage === 'operations') {
    return (
      <ErrorBoundary>
        <OperationsWorkspace
          hostTheme={theme}
          onBackToDirectory={() => navigate('home')}
        />
      </ErrorBoundary>
    );
  }

  if (activePage === 'plugin') {
    const fallbackCard: DirectoryCardConfig = activePluginCard || {
      id: activePluginId || 'unknown-plugin',
      kind: 'native-plugin',
      title: activePluginId || 'Plugin',
      badge: 'Plugin',
      description: '',
      footerLabel: '',
      ctaLabel: 'Open',
      accent: 'emerald',
      icon: 'blocks',
      target: activePluginId || '',
      htmlContent: '',
      coverImage: '',
      visibility: 'public',
      enabled: true,
      order: 999,
      builtin: false,
      updatedAt: new Date().toISOString(),
    };
    const canViewPlugin = canAccessDirectoryCard(fallbackCard, {
      isAuthenticated: directoryAccess.isStaffAccess,
      isAdmin: directoryAccess.isAdminAccess,
    });
    if (!canViewPlugin) {
      return (
        <div className="min-h-screen flex flex-col komas-light-canvas komas-dark-canvas text-slate-900 dark:text-slate-100">
          <TopBar
            activePage={activePage}
            onNavigate={(page) => navigate(page)}
            branding={branding}
            theme={theme}
            onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          />
          <main className="flex-1">
            <AdminAccessGate
              title={`${fallbackCard.title} — Restricted App`}
              description={
                fallbackCard.visibility === 'admin'
                  ? 'This app card is restricted to Administrators only.'
                  : 'This app card is restricted to authorized Staff and Administrators.'
              }
              signedInEmail={authUserInfo?.email}
              roleLabel={directoryAccess.roleLabel}
              authError={authActionError}
              busy={authBusy}
              onGoogleSignIn={() => void handleGoogleSignIn()}
              onSignOut={() => void handleGoogleSignOut()}
              onBackToDirectory={() => navigate('home')}
            />
          </main>
        </div>
      );
    }
    return (
      <ErrorBoundary>
        <PluginViewerPage
          card={fallbackCard}
          branding={branding}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
          onNavigate={(page) => navigate(page)}
        />
      </ErrorBoundary>
    );
  }

  return (
    <div className="min-h-screen flex flex-col komas-light-canvas komas-dark-canvas text-slate-900 dark:text-slate-100 transition-colors duration-150">
      {/* Top gradient bar when on Home Directory (no menu), full TopBar otherwise */}
      {activePage === 'home' ? (
        <div aria-hidden="true" className="h-[3px] w-full komas-ribbon-gradient" />
      ) : (
        <TopBar
          activePage={activePage}
          onNavigate={(page) => navigate(page)}
          branding={branding}
          theme={theme}
          onToggleTheme={() => setTheme((prev) => (prev === 'dark' ? 'light' : 'dark'))}
        />
      )}

      <main className="flex-1">
        {activePage === 'home' && (
          <HomeDirectoryPage
            branding={branding}
            savedImages={savedImages}
            savedQrCodes={savedQrCodes}
            scanHistory={scanHistory}
            hallConfig={hallPricing}
            cards={visibleDirectoryCards}
            onOpenCard={handleOpenDirectoryCard}
            canManageCms={directoryAccess.isAdminAccess}
            onOpenManageCms={() => navigate('settings')}
          />
        )}

        {activePage === 'hall-gallery' && (
          <HallGalleryPage
            config={hallPricing}
            onGoToCalculator={() => navigate('hall-calculator')}
          />
        )}

        {activePage === 'hall-calculator' && (
          <HallCalculatorPage
            config={hallPricing}
            onUpdateConfig={(next) => setHallPricing(saveHallPricingConfig(next))}
            onResetConfig={() => setHallPricing(resetHallPricingConfig())}
            onOpenGallery={() => navigate('hall-gallery')}
          />
        )}

        {activePage === 'image-studio' && (
          <ImageStudioPage
            savedImages={savedImages}
            onImageGenerated={(record) => setSavedImages(saveGeneratedImage(record))}
            onUseAsQrLogo={handleUseImageAsQrLogo}
            initialPreset={pendingImagePreset}
            onClearInitialPreset={() => setPendingImagePreset(null)}
            hasServerApiKey={hasServerApiKey}
          />
        )}

        {activePage === 'qr-generator' && (
          <QrGeneratorPage
            initialLogoDataUrl={pendingQrLogo}
            onClearInitialLogo={() => setPendingQrLogo(null)}
            initialPayloadText={pendingQrPayload}
            onClearInitialPayload={() => setPendingQrPayload(null)}
            initialPreset={pendingQrPreset}
            onClearInitialPreset={() => setPendingQrPreset(null)}
            onSaveQr={(record) => setSavedQrCodes(saveQrRecord(record))}
              onPublicLinkCreated={(link) =>
                setPublicShortLinks(savePublicShortLink(link))
              }
              onOpenShortLinkSettings={
                directoryAccess.isAdminAccess ? () => navigate('settings') : undefined
              }
            />
          )}

        {activePage === 'qr-reader' && (
          <QrReaderPage
            recentScans={scanHistory}
            onScanDecoded={(record) => setScanHistory(saveScanRecord(record))}
            onEditInGenerator={handleEditInGenerator}
          />
        )}

        {activePage === 'library' && (
          <LibraryPage
            savedImages={savedImages}
            savedQrCodes={savedQrCodes}
            scanHistory={scanHistory}
            onDeleteImage={(id) => setSavedImages(deleteSavedImage(id))}
            onDeleteQr={(id) => setSavedQrCodes(deleteQrRecord(id))}
            onDeleteScan={(id) => setScanHistory(deleteScanRecord(id))}
            onClearAll={() => {
              clearAllLocalData();
              setSavedImages([]);
              setSavedQrCodes([]);
              setScanHistory([]);
            }}
            onSendQrToGenerator={handleEditInGenerator}
            onOpenSavedQr={handleOpenSavedQr}
            onReuseQrStyleForNewUrl={handleReuseQrStyleForNewUrl}
            onDuplicateQr={handleDuplicateQr}
            onReuseImageStyle={handleReuseImageStyle}
            onDuplicateImage={handleDuplicateImage}
            onUseImageAsLogo={handleUseImageAsQrLogo}
            onOpenSettings={
              directoryAccess.isAdminAccess ? () => navigate('settings') : undefined
            }
          />
        )}

        {activePage === 'settings' &&
          (directoryAccess.isAdminAccess ? (
            <SettingsPage
              branding={branding}
              onUpdateBranding={(next) => setBranding(saveBranding(next))}
              onResetBranding={() => setBranding(resetBranding())}
              publicShortLinks={publicShortLinks}
              onDeletePublicShortLink={(id) =>
                setPublicShortLinks(deletePublicShortLink(id))
              }
              onSendUrlToQr={handleEditInGenerator}
              savedImages={savedImages}
              savedQrCodes={savedQrCodes}
              scanHistory={scanHistory}
              onImportBackup={(raw) => {
                const restored = importLocalBackup(raw);
                if (restored.branding) setBranding(restored.branding);
                if (restored.savedImages) setSavedImages(restored.savedImages);
                if (restored.savedQrCodes) setSavedQrCodes(restored.savedQrCodes);
                if (restored.scanHistory) setScanHistory(restored.scanHistory);
                if (restored.publicShortLinks) setPublicShortLinks(restored.publicShortLinks);
              }}
              directoryCards={directoryCards}
              localPluginEngine={localPluginEngine}
              localPluginDbPath={localPluginDbPath}
              onSaveDirectoryCards={handleSaveDirectoryCards}
              onResetDirectoryCards={handleResetDirectoryCards}
              onOpenDirectoryCard={handleOpenDirectoryCard}
              authUser={authUserInfo}
              isSuperAdmin={isSuperAdmin}
              authBusy={authBusy}
              onGoogleSignIn={() => void handleGoogleSignIn()}
            />
          ) : (
            <AdminAccessGate
              signedInEmail={authUserInfo?.email}
              roleLabel={directoryAccess.roleLabel}
              authError={authActionError}
              busy={authBusy}
              onGoogleSignIn={() => void handleGoogleSignIn()}
              onSignOut={() => void handleGoogleSignOut()}
              onBackToDirectory={() => navigate('home')}
            />
          ))}
      </main>

      {authActionError && activePage !== 'settings' && (
        <div
          role="alert"
          className="max-w-[1440px] w-full mx-auto px-4 sm:px-8 pb-3"
        >
          <div className="rounded-xl border border-rose-500/35 bg-rose-50 dark:bg-rose-950/35 px-4 py-2.5 text-xs text-rose-700 dark:text-rose-200 flex items-center justify-between gap-3 shadow-xs">
            <div className="flex items-center gap-2 min-w-0">
              <AlertCircle className="w-4 h-4 shrink-0 text-rose-500" />
              <span className="break-words [overflow-wrap:anywhere]">{authActionError}</span>
            </div>
            <button
              type="button"
              onClick={() => setAuthActionError(null)}
              aria-label="Dismiss sign-in notice"
              className="p-1 rounded-md hover:bg-rose-500/15 shrink-0 cursor-pointer"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      )}

      {/* Branded Footer with Copyright, Quick Links & Theme Control */}
      <footer className="border-t border-emerald-900/10 dark:border-emerald-500/20 bg-white/90 dark:bg-[#060E17]/95 backdrop-blur-sm">
        <div aria-hidden="true" className="h-[2px] w-full komas-ribbon-gradient opacity-85" />
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-5 flex flex-col md:flex-row items-center justify-between gap-4 text-xs text-slate-600 dark:text-slate-400">
          <div className="flex flex-wrap items-center justify-center md:justify-start gap-3">
            {branding.logoDataUrl && (
              <span className="inline-flex items-center justify-center w-6 h-6 rounded-md bg-white p-0.5 ring-1 ring-emerald-600/25 shadow-xs shrink-0">
                <img
                  src={branding.logoDataUrl}
                  alt={branding.appName}
                  className="w-full h-full object-contain"
                />
              </span>
            )}
            <span className="font-semibold text-slate-900 dark:text-white">
              {branding.appName}
            </span>
            <span aria-hidden="true" className="text-amber-500">·</span>
            <span className="font-medium bg-gradient-to-r from-[#008744] via-[#0054A6] to-[#B45309] dark:from-emerald-400 dark:via-sky-400 dark:to-amber-300 bg-clip-text text-transparent">
              &copy; {new Date().getFullYear()} Agentic by Komas Putra Nilai
            </span>
            <span aria-hidden="true">·</span>
            {activePage !== 'home' && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('home')}
                  className="hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
                >
                  Main Directory
                </button>
                <span aria-hidden="true">·</span>
              </>
            )}
            {!isWeddingMode && activePage !== 'home' && (
              <>
                <button
                  type="button"
                  onClick={() => navigate('qr-generator')}
                  className="hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
                >
                  QR Generator
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => navigate('qr-reader')}
                  className="hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
                >
                  QR Reader
                </button>
                <span aria-hidden="true">·</span>
              </>
            )}
            {directoryAccess.isAdminAccess ? (
              <button
                type="button"
                onClick={() => navigate('settings')}
                className="hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
              >
                Settings &amp; Config
              </button>
            ) : authUserInfo ? (
              <>
                <button
                  type="button"
                  onClick={() => navigate('settings')}
                  className={`transition-colors cursor-pointer ${
                    directoryAccess.roleLabel === 'Rejected'
                      ? 'text-rose-500 hover:underline'
                      : 'text-amber-600 dark:text-amber-400 hover:underline'
                  }`}
                  title={`Signed in as ${authUserInfo.email || authUserInfo.uid} (${directoryAccess.roleLabel})`}
                >
                  {directoryAccess.roleLabel === 'Pending'
                    ? 'Pending Approval'
                    : directoryAccess.roleLabel === 'Rejected'
                      ? 'Access Rejected'
                      : directoryAccess.roleLabel}
                </button>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => void handleGoogleSignOut()}
                  className="inline-flex items-center gap-1 hover:text-rose-500 transition-colors cursor-pointer"
                  title={`Sign out ${authUserInfo.email || authUserInfo.uid}`}
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => void handleGoogleSignIn()}
                disabled={authBusy}
                className="inline-flex items-center gap-1 text-slate-400 dark:text-slate-500 hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
                title="Staff or Admin Google Sign-In"
              >
                <Lock className="w-3 h-3" />
                <span>{authBusy ? 'Signing in...' : 'Admin Login'}</span>
              </button>
            )}
            {directoryAccess.isAdminAccess && authUserInfo && (
              <>
                <span aria-hidden="true">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  {isSuperAdmin ? 'Super Admin' : 'Admin'} ({authUserInfo.email})
                </span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={() => void handleGoogleSignOut()}
                  className="inline-flex items-center gap-1 hover:text-rose-500 transition-colors cursor-pointer"
                  title={`Signed in as ${authUserInfo.email || authUserInfo.uid}`}
                >
                  <LogOut className="w-3 h-3" />
                  <span>Sign Out</span>
                </button>
              </>
            )}
          </div>

          <div className="inline-flex items-center gap-1 p-1 rounded-lg border border-emerald-900/15 dark:border-emerald-500/25 bg-slate-100/90 dark:bg-[#0B1520]">
            <button
              type="button"
              onClick={() => setTheme('light')}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                theme === 'light'
                  ? 'komas-brand-gradient text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
              }`}
            >
              <Sun className="w-3.5 h-3.5" />
              Light
            </button>
            <button
              type="button"
              onClick={() => setTheme('dark')}
              className={`px-2.5 py-1 rounded-md inline-flex items-center gap-1.5 text-xs font-medium transition-colors cursor-pointer ${
                theme === 'dark'
                  ? 'komas-brand-gradient text-white shadow-sm ring-1 ring-amber-400/35'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900'
              }`}
            >
              <Moon className="w-3.5 h-3.5" />
              Dark
            </button>
          </div>
        </div>
      </footer>
    </div>
  );
}
