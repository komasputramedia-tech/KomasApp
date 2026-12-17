import { useEffect, useState } from 'react';
import { Moon, Sun } from 'lucide-react';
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
import { ErrorBoundary } from './components/ErrorBoundary';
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

function readInitialPageFromHash(): StudioPage {
  const hash = window.location.hash.replace('#', '');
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
    return hash;
  }
  return 'home';
}

export default function App() {
  const [activePage, setActivePage] = useState<StudioPage>(readInitialPageFromHash);
  const [theme, setTheme] = useState<'dark' | 'light'>(loadTheme);
  const [branding, setBranding] = useState<StudioBranding>(loadBranding);
  const [hallPricing, setHallPricing] = useState<HallPricingConfig>(loadHallPricingConfig);
  const [hasServerApiKey, setHasServerApiKey] = useState<boolean | null>(null);

  const [savedImages, setSavedImages] = useState<GeneratedImageRecord[]>(loadSavedImages);
  const [savedQrCodes, setSavedQrCodes] = useState<SavedQrRecord[]>(loadSavedQrCodes);
  const [scanHistory, setScanHistory] = useState<DecodedQrRecord[]>(loadScanHistory);
  const [publicShortLinks, setPublicShortLinks] = useState<PublicShortLinkRecord[]>(
    loadPublicShortLinks
  );

  const [pendingQrLogo, setPendingQrLogo] = useState<string | null>(null);
  const [pendingQrPayload, setPendingQrPayload] = useState<string | null>(null);
  const [pendingQrPreset, setPendingQrPreset] = useState<QrGeneratorPreset | null>(null);
  const [pendingImagePreset, setPendingImagePreset] = useState<ImageStudioPreset | null>(null);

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
      setActivePage(readInitialPageFromHash());
    };
    window.addEventListener('hashchange', handleHashChange);
    return () => window.removeEventListener('hashchange', handleHashChange);
  }, []);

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

  const navigate = (page: StudioPage) => {
    setActivePage(page);
    if (window.location.hash !== `#${page}`) {
      window.location.hash = page;
    }
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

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

  return (
    <div className="min-h-screen flex flex-col komas-light-canvas komas-dark-canvas text-slate-900 dark:text-slate-100 transition-colors duration-150">
      {/* Top gradient bar when on Home Directory (no menu), full TopBar otherwise */}
      {activePage === 'home' ? (
        <div aria-hidden="true" className="h-[3px] w-full komas-ribbon-gradient" />
      ) : (
        <TopBar
          activePage={activePage}
          onNavigate={navigate}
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
            onNavigate={navigate}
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
            onOpenShortLinkSettings={() => navigate('settings')}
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
            onOpenSettings={() => navigate('settings')}
          />
        )}

        {activePage === 'settings' && (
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
          />
        )}
      </main>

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
            <button
              type="button"
              onClick={() => navigate('settings')}
              className="hover:text-[#008744] dark:hover:text-emerald-300 transition-colors cursor-pointer"
            >
              Settings &amp; Config
            </button>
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
