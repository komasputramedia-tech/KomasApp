import { useMemo } from 'react';
import { ArrowLeft, ExternalLink, Moon, Settings, Sun } from 'lucide-react';
import { createPluginStorageClient } from '../plugins/pluginDataService';
import { findNativePlugin } from '../plugins/registry';
import type { DirectoryCardConfig } from '../plugins/types';
import type { StudioBranding, StudioPage } from '../types/studio';

interface PluginViewerPageProps {
  card: DirectoryCardConfig;
  branding: StudioBranding;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onNavigate: (page: StudioPage) => void;
}

export function PluginViewerPage({
  card,
  branding,
  theme,
  onToggleTheme,
  onNavigate,
}: PluginViewerPageProps) {
  const nativeEntry = useMemo(
    () => (card.kind === 'native-plugin' ? findNativePlugin(card.target || card.id) : undefined),
    [card.id, card.kind, card.target],
  );
  const storage = useMemo(() => createPluginStorageClient(card.id), [card.id]);
  const NativeComponent = nativeEntry?.component;

  return (
    <div className="min-h-screen flex flex-col komas-light-canvas komas-dark-canvas text-slate-900 dark:text-slate-100">
      <div aria-hidden="true" className="h-[3px] w-full komas-ribbon-gradient" />
      <header className="sticky top-0 z-30 border-b border-emerald-900/10 dark:border-emerald-500/20 bg-white/92 dark:bg-[#07111C]/92 backdrop-blur-md">
        <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => onNavigate('home')}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1A29] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#00A651] transition-colors cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">Main Directory</span>
            </button>

            <div className="min-w-0">
              <p className="text-[11px] font-semibold uppercase tracking-wider text-[#008744] dark:text-emerald-400 truncate">
                {card.badge || 'Studio Plugin'}
              </p>
              <h1 className="font-display text-base sm:text-lg font-bold text-slate-900 dark:text-white truncate">
                {card.title}
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            {card.kind === 'iframe-url' && card.target && (
              <a
                href={card.target}
                target="_blank"
                rel="noopener noreferrer"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <ExternalLink className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Open in New Tab</span>
              </a>
            )}

            <button
              type="button"
              onClick={() => onNavigate('settings')}
              title="Directory CMS & Settings"
              className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-[#0D1A29] text-slate-700 dark:text-slate-200 hover:border-[#00A651] cursor-pointer"
            >
              <Settings className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
              className="p-2 rounded-lg border border-emerald-900/15 dark:border-amber-400/25 bg-white dark:bg-[#0D1A29] text-[#0054A6] dark:text-[#FDE047] hover:border-[#00A651] cursor-pointer"
            >
              {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
            </button>
          </div>
        </div>
      </header>

      <main className="flex-1 flex flex-col">
        {card.kind === 'native-plugin' && NativeComponent ? (
          <NativeComponent
            pluginId={card.id}
            card={card}
            branding={branding}
            theme={theme}
            onToggleTheme={onToggleTheme}
            onBackToDirectory={() => onNavigate('home')}
            storage={storage}
          />
        ) : card.kind === 'iframe-url' && card.target ? (
          <iframe
            title={card.title}
            src={card.target}
            sandbox="allow-scripts allow-forms allow-popups allow-downloads allow-same-origin"
            className="w-full flex-1 min-h-[calc(100vh-67px)] border-0 bg-white dark:bg-[#060E17]"
          />
        ) : card.kind === 'html-widget' && card.htmlContent ? (
          <iframe
            title={card.title}
            srcDoc={card.htmlContent}
            sandbox="allow-scripts allow-forms allow-popups allow-downloads"
            className="w-full flex-1 min-h-[calc(100vh-67px)] border-0 bg-white"
          />
        ) : (
          <div className="max-w-xl mx-auto my-16 p-6 rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-4 text-center">
            <h2 className="font-display text-xl font-bold text-slate-900 dark:text-white">
              Plugin Not Mounted
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-300">
              {card.kind === 'native-plugin'
                ? `No native component is registered for "${card.target || card.id}" in src/plugins/registry.ts yet.`
                : 'This card has no valid URL or HTML content configured yet.'}
            </p>
            <div className="flex items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => onNavigate('settings')}
                className="px-4 py-2 rounded-lg komas-brand-gradient text-white text-xs font-semibold cursor-pointer"
              >
                Open Directory CMS
              </button>
              <button
                type="button"
                onClick={() => onNavigate('home')}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold cursor-pointer"
              >
                Back to Directory
              </button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
