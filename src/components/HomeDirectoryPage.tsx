import {
  ArrowRight,
  BarChart3,
  Calculator,
  Images,
  Landmark,
  Package,
  Receipt,
  Sparkles,
  Store,
} from 'lucide-react';
import type {
  DecodedQrRecord,
  GeneratedImageRecord,
  HallPricingConfig,
  SavedQrRecord,
  StudioBranding,
  StudioPage,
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
  onNavigate: (page: StudioPage) => void;
}

export function HomeDirectoryPage({
  branding,
  savedImages,
  savedQrCodes,
  scanHistory,
  hallConfig,
  onNavigate,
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
            Choose a destination below to view the wedding hall photo gallery, calculate Majlis Kahwin package pricing, open the creative image &amp; QR studio, or manage vending &amp; finance operations.
          </p>
        </div>

        <div className="text-left md:text-right shrink-0">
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
      </header>

      {/* 4 Primary Directory Choices */}
      <section aria-label="Main Directory" className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-6 items-stretch">
        {/* 1. Wedding Hall Gallery */}
        <article className="group rounded-2xl border border-emerald-600/25 dark:border-emerald-500/30 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col justify-between shadow-sm hover:border-[#00A651] hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
          <div>
            <div className="aspect-[16/10] w-full bg-slate-100 dark:bg-[#060E17] overflow-hidden border-b border-slate-200 dark:border-slate-800">
              <img
                src={`${DEFAULT_WEDDING_PHOTOS[0]}=w1200-no`}
                alt={`${hallConfig.venue} gallery preview`}
                referrerPolicy="no-referrer"
                className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              />
            </div>

            <div className="p-6 space-y-3">
              <div className="flex items-center gap-2.5 text-[#008744] dark:text-emerald-400">
                <Images className="w-5 h-5" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  01 · Venue Showcase
                </span>
              </div>

              <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Wedding Hall Gallery
              </h2>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Browse {DEFAULT_WEDDING_PHOTOS.length} real photos of {hallConfig.venue}, hall capacity details, facilities for renters, and WordPress album HTML code.
              </p>
            </div>
          </div>

          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {DEFAULT_WEDDING_PHOTOS.length} Hall Photos
            </span>

            <button
              type="button"
              onClick={() => onNavigate('hall-gallery')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl komas-brand-gradient text-white text-sm font-semibold shadow-sm hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Open Gallery</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>

        {/* 2. Wedding Package Calculator */}
        <article className="group rounded-2xl border border-amber-500/30 dark:border-amber-400/30 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col justify-between shadow-sm hover:border-amber-500 hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
          <div>
            <div className="aspect-[16/10] w-full bg-slate-100 dark:bg-[#060E17] overflow-hidden border-b border-slate-200 dark:border-slate-800">
              <img
                src={weddingCalculatorHeroImg}
                alt="Wedding banquet planning and package pricing preview"
                className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              />
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-[#B45309] dark:text-amber-300">
                <Calculator className="w-5 h-5" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  02 · Majlis Kahwin Pricing
                </span>
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  Wedding Package Calculator
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Select guest count (200–1,000 pax), hall duration, and add-ons for an instant quote sent via WhatsApp 019-3033 770.
                </p>
              </div>

              <div className="rounded-xl bg-slate-50 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 p-3.5 space-y-1 tabular-nums">
                <div className="flex items-baseline justify-between text-xs text-slate-500 dark:text-slate-400">
                  <span>600 Pax · 8 Jam Dewan</span>
                  <span>From RM{lowestCateringRate}/pax</span>
                </div>
                <p className="font-display text-xl font-bold text-[#008744] dark:text-emerald-300">
                  RM{sampleTotal600.toLocaleString('en-US')}
                </p>
              </div>
            </div>
          </div>

          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400 tabular-nums">
              {hallConfig.packages.length} Pax Packages
            </span>

            <button
              type="button"
              onClick={() => onNavigate('hall-calculator')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-[#0054A6] dark:hover:bg-amber-300 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Calculate Price</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>

        {/* 3. Image Studio */}
        <article className="group rounded-2xl border border-sky-700/20 dark:border-sky-500/30 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col justify-between shadow-sm hover:border-[#0054A6] hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
          <div>
            <div className="aspect-[16/10] w-full bg-slate-900 overflow-hidden border-b border-slate-200 dark:border-slate-800">
              <img
                src={imageStudioHeroImg}
                alt="Creative image and QR studio workspace preview"
                className="w-full h-full object-cover group-hover:scale-[1.05] transition-transform duration-500 ease-[cubic-bezier(0.22,1,0.36,1)]"
              />
            </div>

            <div className="p-6 space-y-4">
              <div className="flex items-center gap-2.5 text-[#0054A6] dark:text-sky-400">
                <Sparkles className="w-5 h-5" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  03 · Media &amp; QR Workspace
                </span>
              </div>

              <div className="space-y-2">
                <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                  Image Studio
                </h2>
                <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                  Create 1K–4K promotional visuals, blend uploaded reference photos, generate branded QR codes, and manage your local library.
                </p>
              </div>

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
            </div>
          </div>

          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Studio · QR · Library
            </span>

            <button
              type="button"
              onClick={() => onNavigate('image-studio')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-[#0054A6] dark:hover:bg-sky-300 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Open Studio</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>

        {/* 4. Operations & Finance */}
        <article className="group rounded-2xl border border-emerald-700/25 dark:border-emerald-400/30 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col justify-between shadow-sm hover:border-[#008744] hover:-translate-y-0.5 hover:shadow-lg transition-all duration-300">
          <div>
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

            <div className="p-6 space-y-3">
              <div className="flex items-center gap-2.5 text-[#008744] dark:text-emerald-400">
                <Package className="w-5 h-5" />
                <span className="text-xs font-semibold uppercase tracking-wider">
                  04 · Back-Office Suite
                </span>
              </div>

              <h2 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
                Operations &amp; Finance
              </h2>

              <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                Process supplier receipts with AI OCR, reconcile bank statements, track vending machine stock &amp; sales, and export monthly KPI reports.
              </p>
            </div>
          </div>

          <div className="px-6 pb-6 pt-3 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-3">
            <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
              Cloud &amp; Local SQLite
            </span>

            <button
              type="button"
              onClick={() => onNavigate('operations')}
              className="inline-flex items-center gap-2 px-4 py-2.5 rounded-xl bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-[#008744] dark:hover:bg-emerald-300 text-sm font-semibold transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>Open Workspace</span>
              <ArrowRight className="w-4 h-4" />
            </button>
          </div>
        </article>
      </section>
    </div>
  );
}
