import {
  ArrowRight,
  BarChart3,
  Blocks,
  Calculator,
  Database,
  ExternalLink,
  FileCode2,
  Globe,
  Images,
  Landmark,
  Package,
  Receipt,
  Settings,
  Sparkles,
  Store,
  Wrench,
} from 'lucide-react';
import type {
  DirectoryCardConfig,
  PluginAccent,
  PluginIconName,
} from '../plugins/types';
import type {
  DecodedQrRecord,
  GeneratedImageRecord,
  HallPricingConfig,
  SavedQrRecord,
  StudioBranding,
} from '../types/studio';
import { DEFAULT_WEDDING_PHOTOS } from '../utils/storage';
import weddingCalculatorHeroImg from '../assets/images/wedding_calculator_hero_1797474868836.jpg';
import imageStudioHeroImg from '../assets/images/image_studio_hero_1797474869066.jpg';

interface HomeDirectoryPageProps {
  branding: StudioBranding;
  savedImages: GeneratedImageRecord[];
  savedQrCodes: SavedQrRecord[];
  scanHistory: DecodedQrRecord[];
  hallConfig: HallPricingConfig;
  cards: DirectoryCardConfig[];
  onOpenCard: (card: DirectoryCardConfig) => void;
  canManageCms?: boolean;
  onOpenManageCms?: () => void;
}

function renderCardIcon(icon: PluginIconName) {
  switch (icon) {
    case 'images':
      return <Images className="w-5 h-5" />;
    case 'calculator':
      return <Calculator className="w-5 h-5" />;
    case 'sparkles':
      return <Sparkles className="w-5 h-5" />;
    case 'package':
      return <Package className="w-5 h-5" />;
    case 'globe':
      return <Globe className="w-5 h-5" />;
    case 'filecode':
      return <FileCode2 className="w-5 h-5" />;
    case 'database':
      return <Database className="w-5 h-5" />;
    case 'wrench':
      return <Wrench className="w-5 h-5" />;
    default:
      return <Blocks className="w-5 h-5" />;
  }
}

function getAccentClasses(accent: PluginAccent) {
  switch (accent) {
    case 'amber':
      return {
        border: 'border-amber-500/30 dark:border-amber-400/30 hover:border-amber-500',
        label: 'text-[#B45309] dark:text-amber-300',
        heroBg: 'from-[#2A1B05] via-[#4A2D0B] to-[#0B1520]',
        button:
          'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-[#0054A6] dark:hover:bg-amber-300',
      };
    case 'sky':
      return {
        border: 'border-sky-700/20 dark:border-sky-500/30 hover:border-[#0054A6]',
        label: 'text-[#0054A6] dark:text-sky-400',
        heroBg: 'from-[#061B38] via-[#072B47] to-[#0B1520]',
        button:
          'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-[#0054A6] dark:hover:bg-sky-300',
      };
    case 'indigo':
      return {
        border: 'border-indigo-500/25 dark:border-indigo-400/30 hover:border-indigo-500',
        label: 'text-indigo-700 dark:text-indigo-300',
        heroBg: 'from-[#18163B] via-[#1E295E] to-[#0B1520]',
        button:
          'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-indigo-600 dark:hover:bg-indigo-300',
      };
    case 'rose':
      return {
        border: 'border-rose-500/25 dark:border-rose-400/30 hover:border-rose-500',
        label: 'text-rose-700 dark:text-rose-300',
        heroBg: 'from-[#330E1D] via-[#4C172B] to-[#0B1520]',
        button:
          'bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-rose-600 dark:hover:bg-rose-300',
      };
    default:
      return {
        border: 'border-emerald-600/25 dark:border-emerald-500/30 hover:border-[#00A651]',
        label: 'text-[#008744] dark:text-emerald-400',
        heroBg: 'from-[#06241B] via-[#072B47] to-[#0B1520]',
        button: 'komas-brand-gradient text-white shadow-sm hover:brightness-110',
      };
  }
}

export function HomeDirectoryPage({
  branding,
  savedImages,
  savedQrCodes,
  scanHistory,
  hallConfig,
  cards,
  onOpenCard,
  canManageCms = false,
  onOpenManageCms,
}: HomeDirectoryPageProps) {
  const lowestCateringRate = Math.min(...hallConfig.packages.map((p) => p.rate));
  const pkg600 =
    hallConfig.packages.find((p) => p.pax === 600) ?? hallConfig.packages[0];
  const sampleTotal600 =
    hallConfig.hall8 +
    pkg600.pax * pkg600.rate +
    hallConfig.pelamin +
    hallConfig.pa;

  return (
    <div className="min-h-[calc(100vh-76px)] flex flex-col justify-center max-w-[1320px] mx-auto px-4 sm:px-8 py-10 sm:py-14 space-y-10">
      {/* Top Brand Ribbon & Clean Main-Body Intro (No Top Menu) */}
      <header className="flex flex-col md:flex-row md:items-end justify-between gap-6 pb-8 border-b border-emerald-900/10 dark:border-emerald-500/20">
        <div className="space-y-4">
          <div className="flex items-center gap-4">
            {branding.logoDataUrl && (
              <div className="w-16 h-16 rounded-2xl bg-white p-1.5 ring-1 ring-emerald-600/25 dark:ring-amber-400/35 shadow-sm shrink-0">
                <img
                  src={branding.logoDataUrl}
                  alt={`${branding.appName} logo`}
                  referrerPolicy="no-referrer"
                  className="w-full h-full object-contain"
                />
              </div>
            )}
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#008744] dark:text-emerald-400">
                Agentic by Komas Putra Nilai
              </p>
              <p className="text-sm text-slate-600 dark:text-slate-400">
                {hallConfig.venue} · Creative Studio
              </p>
            </div>
          </div>

          <h1
            className="font-display font-bold tracking-tight text-slate-950 dark:text-white leading-[1.08]"
            style={{
              fontSize: 'clamp(2.1rem, 3.8vw, 3.35rem)',
              textWrap: 'balance',
            }}
          >
            {branding.appName}
          </h1>

          <p className="text-base text-slate-600 dark:text-slate-300 max-w-2xl leading-relaxed">
            {cards.some((c) => c.id === 'operations')
              ? 'Choose a destination below to view the wedding hall photo gallery, calculate Majlis Kahwin package pricing, open the creative image & QR studio, or manage vending & finance operations.'
              : 'Choose a destination below to view the wedding hall photo gallery, calculate Majlis Kahwin package pricing, or open the creative image & QR studio.'}
          </p>
        </div>

        <div className="flex flex-col items-start md:items-end gap-3 shrink-0">
          <div className="text-left md:text-right">
            <p className="text-xs font-semibold uppercase tracking-[0.12em] text-[#B45309] dark:text-amber-300">
              Dewan Enquiry Line
            </p>
            <a
              href="https://wa.me/60193033770"
              target="_blank"
              rel="noopener noreferrer"
              className="font-display text-xl font-bold text-slate-900 dark:text-white hover:text-[#008744] dark:hover:text-emerald-300 transition-colors tabular-nums"
            >
              WhatsApp 019-3033 770
            </a>
          </div>

          {canManageCms && onOpenManageCms && (
            <button
              type="button"
              onClick={onOpenManageCms}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-emerald-900/15 dark:border-emerald-500/25 bg-white/80 dark:bg-[#0B1520] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#008744] dark:hover:border-emerald-400 transition-colors cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5 text-[#008744] dark:text-emerald-400" />
              <span>Manage Apps (CMS)</span>
            </button>
          )}
        </div>
      </header>

      {/* Dynamic CMS & Plugin Directory Grid */}
      <section
        aria-label="Main Directory"
        className={`grid grid-cols-1 md:grid-cols-2 gap-6 items-stretch ${
          cards.length === 3
            ? 'xl:grid-cols-3'
            : cards.length === 2
              ? 'xl:grid-cols-2'
              : cards.length <= 1
                ? 'xl:grid-cols-1 max-w-md'
                : 'xl:grid-cols-4'
        }`}
      >
        {cards.map((card) => {
          const themeStyles = getAccentClasses(card.accent);
          const isGallery = card.id === 'hall-gallery';
          const isCalculator = card.id === 'hall-calculator';
          const isImageStudio = card.id === 'image-studio';
          const isOperations = card.id === 'operations';

          const footerMeta = isGallery
            ? `${DEFAULT_WEDDING_PHOTOS.length} Hall Photos`
            : isCalculator
              ? `${hallConfig.packages.length} Pax Packages`
              : card.footerLabel;

          return (
            <article
              key={card.id}
              className={`group rounded-2xl border ${themeStyles.border} bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col justify-between shadow-sm hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300`}
            >
              <div>
                {/* Hero Visual Area */}
                {card.coverImage ? (
                  <div className="aspect-[16/10] w-full bg-slate-100 dark:bg-[#060E17] overflow-hidden border-b border-slate-200 dark:border-slate-800">
                    <img
                      src={card.coverImage}
                      alt={`${card.title} preview`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    />
                  </div>
                ) : isGallery ? (
                  <div className="aspect-[16/10] w-full bg-slate-100 dark:bg-[#060E17] overflow-hidden border-b border-slate-200 dark:border-slate-800">
                    <img
                      src={`${DEFAULT_WEDDING_PHOTOS[0]}=w1200-no`}
                      alt={`${hallConfig.venue} gallery preview`}
                      referrerPolicy="no-referrer"
                      className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    />
                  </div>
                ) : isCalculator ? (
                  <div className="aspect-[16/10] w-full bg-slate-100 dark:bg-[#060E17] overflow-hidden border-b border-slate-200 dark:border-slate-800">
                    <img
                      src={weddingCalculatorHeroImg}
                      alt="Wedding banquet planning and package pricing preview"
                      className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    />
                  </div>
                ) : isImageStudio ? (
                  <div className="aspect-[16/10] w-full bg-slate-900 overflow-hidden border-b border-slate-200 dark:border-slate-800">
                    <img
                      src={imageStudioHeroImg}
                      alt="Creative image and QR studio workspace preview"
                      className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
                    />
                  </div>
                ) : isOperations ? (
                  <div className="aspect-[16/10] w-full bg-gradient-to-br from-[#06241B] via-[#072B47] to-[#0B1520] p-4 flex flex-col justify-between border-b border-slate-200 dark:border-slate-800 relative overflow-hidden">
                    <div className="grid grid-cols-2 gap-2.5 flex-1 items-stretch">
                      <div className="rounded-xl bg-white/10 border border-white/15 p-3 flex flex-col justify-between group-hover:bg-white/15 transition-colors">
                        <Receipt className="w-5 h-5 text-emerald-300" />
                        <div>
                          <p className="text-[11px] font-semibold text-white leading-tight">
                            Supplier Receipts
                          </p>
                          <p className="text-[10px] text-emerald-200/80 mt-0.5">
                            AI OCR &amp; Catalog
                          </p>
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/10 border border-white/15 p-3 flex flex-col justify-between group-hover:bg-white/15 transition-colors">
                        <Landmark className="w-5 h-5 text-sky-300" />
                        <div>
                          <p className="text-[11px] font-semibold text-white leading-tight">
                            Bank &amp; Match
                          </p>
                          <p className="text-[10px] text-sky-200/80 mt-0.5">
                            PDF &amp; Payouts
                          </p>
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/10 border border-white/15 p-3 flex flex-col justify-between group-hover:bg-white/15 transition-colors">
                        <Store className="w-5 h-5 text-amber-300" />
                        <div>
                          <p className="text-[11px] font-semibold text-white leading-tight">
                            Vending &amp; Stock
                          </p>
                          <p className="text-[10px] text-amber-200/80 mt-0.5">
                            CSV &amp; Ledger
                          </p>
                        </div>
                      </div>
                      <div className="rounded-xl bg-white/10 border border-white/15 p-3 flex flex-col justify-between group-hover:bg-white/15 transition-colors">
                        <BarChart3 className="w-5 h-5 text-emerald-200" />
                        <div>
                          <p className="text-[11px] font-semibold text-white leading-tight">
                            P&amp;L Reports
                          </p>
                          <p className="text-[10px] text-slate-200/80 mt-0.5">
                            PDF &amp; Excel
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>
                ) : (
                  <div
                    className={`aspect-[16/10] w-full bg-gradient-to-br ${themeStyles.heroBg} p-5 flex flex-col justify-between border-b border-slate-200 dark:border-slate-800 relative overflow-hidden`}
                  >
                    <div className="w-11 h-11 rounded-xl bg-white/10 border border-white/15 flex items-center justify-center text-white">
                      {renderCardIcon(card.icon)}
                    </div>
                    <div className="space-y-1">
                      <p className="text-[11px] font-mono uppercase tracking-wider text-white/70">
                        {card.kind === 'iframe-url'
                          ? 'Embedded App'
                          : card.kind === 'external-url'
                            ? 'External App'
                            : card.kind === 'html-widget'
                              ? 'HTML Widget'
                              : 'Native Plugin'}
                      </p>
                      <p className="font-display text-lg font-bold text-white truncate">
                        {card.title}
                      </p>
                    </div>
                  </div>
                )}

                {/* Card Copy & Optional Live Stats */}
                <div className="p-6 space-y-4">
                  <div className={`flex items-center gap-2.5 ${themeStyles.label}`}>
                    {renderCardIcon(card.icon)}
                    <span className="text-xs font-semibold uppercase tracking-wider">
                      {card.badge}
                    </span>
                  </div>

                  <div className="space-y-2">
                    <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                      {card.title}
                    </h2>
                    <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {card.description}
                    </p>
                  </div>

                  {isCalculator && (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1 tabular-nums">
                      <div className="flex items-baseline justify-between text-xs text-slate-500 dark:text-slate-400">
                        <span>600 Pax · 8 Jam Dewan</span>
                        <span>From RM{lowestCateringRate}/pax</span>
                      </div>
                      <p className="font-display text-xl font-bold text-[#008744] dark:text-emerald-300">
                        RM{sampleTotal600.toLocaleString('en-US')}
                      </p>
                    </div>
                  )}

                  {isImageStudio && (
                    <div className="rounded-xl bg-slate-50 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 p-3.5 grid grid-cols-3 gap-3 tabular-nums">
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Images</p>
                        <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                          {savedImages.length}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">QRs</p>
                        <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                          {savedQrCodes.length}
                        </p>
                      </div>
                      <div>
                        <p className="text-xs text-slate-500 dark:text-slate-400">Scans</p>
                        <p className="font-display text-lg font-bold text-slate-900 dark:text-white">
                          {scanHistory.length}
                        </p>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums truncate">
                  {footerMeta}
                </span>

                {card.kind === 'external-url' ? (
                  <a
                    href={card.target}
                    target="_blank"
                    rel="noopener noreferrer"
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl ${themeStyles.button} text-sm font-semibold transition-all whitespace-nowrap`}
                  >
                    <span>{card.ctaLabel}</span>
                    <ExternalLink className="w-4 h-4" />
                  </a>
                ) : (
                  <button
                    type="button"
                    onClick={() => onOpenCard(card)}
                    className={`inline-flex items-center gap-2 px-4 py-2.5 rounded-xl ${themeStyles.button} text-sm font-semibold transition-all cursor-pointer whitespace-nowrap`}
                  >
                    <span>{card.ctaLabel}</span>
                    <ArrowRight className="w-4 h-4" />
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </section>
    </div>
  );
}
