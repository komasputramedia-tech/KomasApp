import { ArrowLeft, MessageCircle, Moon, Sun } from 'lucide-react';
import type { StudioBranding, StudioPage } from '../types/studio';

interface TopBarProps {
  activePage: StudioPage;
  onNavigate: (page: StudioPage) => void;
  branding: StudioBranding;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
}

const WEDDING_NAV_ITEMS: Array<{ id: StudioPage; label: string }> = [
  { id: 'hall-gallery', label: 'Wedding Hall Gallery' },
  { id: 'hall-calculator', label: 'Wedding Package Calculator' },
];

const STUDIO_NAV_ITEMS: Array<{ id: StudioPage; label: string }> = [
  { id: 'image-studio', label: 'Image Studio' },
  { id: 'qr-generator', label: 'QR Generator' },
  { id: 'qr-reader', label: 'QR Reader' },
  { id: 'library', label: 'Library' },
];

export function TopBar({
  activePage,
  onNavigate,
  branding,
  theme,
  onToggleTheme,
}: TopBarProps) {
  const isWeddingMode =
    activePage === 'hall-gallery' || activePage === 'hall-calculator';

  const navItems = isWeddingMode ? WEDDING_NAV_ITEMS : STUDIO_NAV_ITEMS;

  const primaryActionTarget: StudioPage =
    activePage === 'qr-generator' ? 'qr-reader' : 'qr-generator';
  const primaryActionLabel =
    activePage === 'qr-generator' ? 'Scan QR Code' : 'Create QR Code';

  return (
    <header className="sticky top-0 z-30 border-b border-emerald-900/10 dark:border-emerald-500/20 bg-white/92 dark:bg-[#07111C]/92 backdrop-blur-md">
      {/* Top Green -> Blue -> Gold Brand Ribbon */}
      <div aria-hidden="true" className="h-[3px] w-full komas-ribbon-gradient" />

      <div className="max-w-[1440px] mx-auto px-4 sm:px-8 h-16 flex items-center justify-between gap-4">
        {/* Zone 1: Back to Main Directory + Brand Logo */}
        <div className="flex items-center gap-3 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate('home')}
            title="Back to Main Directory"
            className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#0D1A29] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#00A651] transition-colors cursor-pointer whitespace-nowrap"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Main Directory</span>
          </button>

          <button
            type="button"
            onClick={() => onNavigate('home')}
            className="inline-flex items-center gap-2.5 font-display text-base sm:text-lg font-bold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A651] rounded-lg"
          >
            {branding.logoDataUrl && (
              <span className="inline-flex items-center justify-center w-9 h-9 rounded-lg bg-white p-1 ring-1 ring-emerald-600/25 dark:ring-amber-400/40 shadow-sm shrink-0">
                <img
                  src={branding.logoDataUrl}
                  alt={`${branding.appName} logo`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </span>
            )}
            <span className="bg-gradient-to-r from-[#008744] via-[#0054A6] to-[#B45309] dark:from-[#34D399] dark:via-[#60A5FA] dark:to-[#FDE047] bg-clip-text text-transparent">
              {branding.appName}
            </span>
          </button>
        </div>

        {/* Zone 2: Isolated Mode Navigation (Settings lives in Footer only) */}
        <nav
          aria-label="Primary"
          className="hidden lg:flex items-center gap-6 text-sm font-medium"
        >
          {navItems.map((item) => {
            const isActive = activePage === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => onNavigate(item.id)}
                className={`relative py-5 transition-colors whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A651] rounded-sm ${
                  isActive
                    ? 'text-[#0054A6] dark:text-[#FDE047] font-semibold'
                    : 'text-slate-600 dark:text-slate-300 hover:text-[#008744] dark:hover:text-emerald-300'
                }`}
              >
                {item.label}
                {isActive && (
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 -bottom-px h-0.5 komas-ribbon-gradient"
                  />
                )}
              </button>
            );
          })}
        </nav>

        {/* Zone 3: Theme Toggle + Mode-Specific Action Button */}
        <div className="flex items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
            title={theme === 'dark' ? 'Switch to Light theme' : 'Switch to Dark theme'}
            className="p-2 rounded-lg border border-emerald-900/15 dark:border-amber-400/25 bg-white dark:bg-[#0D1A29] text-[#0054A6] dark:text-[#FDE047] hover:border-[#00A651] dark:hover:border-amber-300 transition-colors cursor-pointer"
          >
            {theme === 'dark' ? <Sun className="w-4 h-4" /> : <Moon className="w-4 h-4" />}
          </button>

          {isWeddingMode ? (
            <a
              href="https://wa.me/60193033770"
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 text-sm font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white shadow-sm ring-1 ring-amber-400/35 transition-all whitespace-nowrap shrink-0 tabular-nums"
            >
              <MessageCircle className="w-4 h-4" />
              <span>019-3033 770</span>
            </a>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate(primaryActionTarget)}
              className="px-4 py-2 text-sm font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white shadow-sm ring-1 ring-amber-400/35 transition-all whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A651] focus-visible:ring-offset-2 dark:focus-visible:ring-offset-[#050C14]"
            >
              {primaryActionLabel}
            </button>
          )}
        </div>
      </div>

      {/* Mobile & Tablet navigation strip */}
      <nav
        aria-label="Mobile navigation"
        className="lg:hidden border-t border-emerald-900/10 dark:border-emerald-500/15 px-4 py-2 flex items-center gap-2.5 overflow-x-auto"
      >
        {navItems.map((item) => {
          const isActive = activePage === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => onNavigate(item.id)}
              className={`px-2.5 py-1.5 text-xs font-medium whitespace-nowrap shrink-0 rounded-md transition-colors cursor-pointer ${
                isActive
                  ? 'komas-brand-gradient text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </nav>
    </header>
  );
}
