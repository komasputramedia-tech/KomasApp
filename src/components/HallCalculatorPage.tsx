import { useEffect, useMemo, useState } from 'react';
import {
  Check,
  Copy,
  Images,
  MessageCircle,
  Minus,
  Plus,
  RotateCcw,
  SlidersHorizontal,
} from 'lucide-react';
import type { HallPricingConfig } from '../types/studio';

interface HallCalculatorPageProps {
  config: HallPricingConfig;
  onUpdateConfig: (next: HallPricingConfig) => void;
  onResetConfig: () => void;
  onOpenGallery?: () => void;
}

const FIXED_WA_DIGITS = '60193033770';
const FIXED_WA_DISPLAY = '019-3033 770';

function formatRm(amount: number): string {
  return `RM${Math.round(amount).toLocaleString('en-US')}`;
}

export function HallCalculatorPage({
  config,
  onUpdateConfig,
  onResetConfig,
  onOpenGallery,
}: HallCalculatorPageProps) {
  const defaultPkgIndex = useMemo(() => {
    const idx = config.packages.findIndex((p) => p.pax === 600);
    return idx >= 0 ? idx : Math.min(4, Math.max(0, config.packages.length - 1));
  }, [config.packages]);

  const [selectedIdx, setSelectedIdx] = useState<number>(defaultPkgIndex);
  const [hours, setHours] = useState<8 | 4>(8);
  const [extraHours, setExtraHours] = useState<number>(0);
  const [includeEmcee, setIncludeEmcee] = useState<boolean>(false);
  const [includePhoto, setIncludePhoto] = useState<boolean>(false);

  // Buyer/renter details included in WhatsApp message sent to 019 3033 770
  const [requesterName, setRequesterName] = useState<string>('');
  const [eventDate, setEventDate] = useState<string>('');

  // Editable custom message override
  const [customQuoteOverride, setCustomQuoteOverride] = useState<string | null>(null);
  const [copiedQuote, setCopiedQuote] = useState(false);

  // Rate editor panel toggle
  const [showRateEditor, setShowRateEditor] = useState(false);

  const safeIdx = Math.min(selectedIdx, Math.max(0, config.packages.length - 1));
  const pkg = config.packages[safeIdx] ?? { pax: 600, rate: 17, big: true };

  useEffect(() => {
    if (extraHours > config.maxExtra) {
      setExtraHours(config.maxExtra);
    }
  }, [config.maxExtra, extraHours]);

  const calc = useMemo(() => {
    const hall = hours === 8 ? config.hall8 : config.hall4;
    const cater = pkg.pax * pkg.rate;
    const over = extraHours * config.extraHour;
    const em = includeEmcee ? config.emcee : 0;
    const ph = includePhoto ? config.photo : 0;
    const total = hall + cater + config.pelamin + config.pa + over + em + ph;
    const perPax = Math.round(total / pkg.pax);
    const buffetLine = pkg.big
      ? '2 station buffet, 4 dome VIP (10 orang setiap dome)'
      : '1 station buffet, 2 dome VIP (20 orang setiap dome)';
    const cakeLine = pkg.big ? 'Kek pengantin 3 tingkat' : null;
    return {
      hall,
      cater,
      over,
      em,
      ph,
      total,
      perPax,
      buffetLine,
      cakeLine,
    };
  }, [config, pkg, hours, extraHours, includeEmcee, includePhoto]);

  const generatedQuoteText = useMemo(() => {
    const lines: string[] = [];
    lines.push('*Pertanyaan & Sebut Harga Pakej Perkahwinan*');
    lines.push(config.venue);
    if (requesterName.trim()) {
      lines.push(`Nama Pemohon: ${requesterName.trim()}`);
    }
    if (eventDate.trim()) {
      lines.push(`Tarikh Cadangan: ${eventDate.trim()}`);
    }
    lines.push('');
    lines.push(`Bilangan tetamu: ${pkg.pax.toLocaleString('en-US')} pax`);
    lines.push(
      `Tempoh sewa dewan: ${hours} jam${hours === 8 ? ' (8 pagi - 4 petang)' : ''}`
    );
    lines.push('');
    lines.push('*Pakej termasuk:*');
    lines.push(`- Sewa Dewan: ${formatRm(calc.hall)}`);
    lines.push(
      `- Katering (Menu Utama + Menu Pengantin + Coffee Corner): ${formatRm(pkg.rate)} x ${pkg.pax.toLocaleString('en-US')} pax = ${formatRm(calc.cater)}`
    );
    lines.push(`- ${calc.buffetLine}`);
    lines.push(`- ${calc.cakeLine || 'Kek pengantin: tidak termasuk'}`);
    lines.push(`- Pelamin & Pintu Gerbang: ${formatRm(config.pelamin)}`);
    lines.push(`- PA System: ${formatRm(config.pa)}`);
    lines.push(
      extraHours > 0
        ? `- Lebih masa ${extraHours} jam selepas 4 ptg: ${formatRm(calc.over)}`
        : `- Lebih masa selepas 4 ptg: tiada (${formatRm(config.extraHour)}/jam, maksimum hingga 6 ptg)`
    );
    lines.push(
      includeEmcee
        ? `- Emcee & Soundman: ${formatRm(calc.em)}`
        : `- Emcee & Soundman: tidak termasuk (tambahan ${formatRm(config.emcee)})`
    );
    lines.push(
      includePhoto
        ? `- Photographer (termasuk outdoor): ${formatRm(calc.ph)}`
        : `- Photographer: tidak termasuk (tambahan ${formatRm(config.photo)})`
    );
    lines.push('');
    lines.push(`*JUMLAH KESELURUHAN: ${formatRm(calc.total)}*`);
    lines.push('');
    lines.push('Boleh semak kekosongan tarikh dewan untuk majlis ini? Terima kasih!');

    return lines.join('\n');
  }, [
    requesterName,
    eventDate,
    config,
    pkg,
    hours,
    extraHours,
    includeEmcee,
    includePhoto,
    calc,
  ]);

  const activeQuoteText = customQuoteOverride ?? generatedQuoteText;
  const resetOverride = () => setCustomQuoteOverride(null);

  // Always sends directly to 019 3033 770
  const waHref = `https://wa.me/${FIXED_WA_DIGITS}?text=${encodeURIComponent(activeQuoteText)}`;

  const handleCopyQuote = async () => {
    try {
      await navigator.clipboard.writeText(activeQuoteText);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = activeQuoteText;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedQuote(true);
    setTimeout(() => setCopiedQuote(false), 1800);
  };

  const updatePackageRate = (index: number, nextRate: number) => {
    const nextPackages = config.packages.map((item, i) =>
      i === index ? { ...item, rate: Math.max(0, nextRate) } : item
    );
    onUpdateConfig({ ...config, packages: nextPackages });
    resetOverride();
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-8">
      {/* Header & Hall Context for Potential Renters / Buyers */}
      <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div className="space-y-2 max-w-3xl">
          <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#008744] dark:text-emerald-400">
            Kalkulator Pakej Perkahwinan &amp; Sewaan Dewan
          </p>
          <h1 className="font-display text-2xl sm:text-3xl font-bold text-slate-950 dark:text-white">
            {config.venue}
          </h1>
          <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
            Untuk bakal pengantin dan penyewa dewan: setiap pakej merangkumi sewa dewan berhawa dingin penuh di Masjid Putra Nilai, pelamin &amp; pintu gerbang, PA system, hidangan pengantin, serta kemudahan parkir luas. Pilih tetamu dan tambahan di bawah, kemudian hantarkan terus ke WhatsApp rasmi{' '}
            <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
              {FIXED_WA_DISPLAY}
            </span>
            .
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenGallery && (
            <button
              type="button"
              onClick={onOpenGallery}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-[#0054A6]/40 bg-white dark:bg-[#0B1520] text-[#0054A6] dark:text-sky-300 text-xs font-semibold hover:border-[#0054A6] transition-colors cursor-pointer whitespace-nowrap"
            >
              <Images className="w-3.5 h-3.5" />
              <span>Lihat Galeri Gambar Dewan</span>
            </button>
          )}

          <button
            type="button"
            onClick={() => setShowRateEditor((prev) => !prev)}
            className={`inline-flex items-center gap-2 px-3.5 py-2 rounded-lg text-xs font-semibold border transition-colors cursor-pointer whitespace-nowrap ${
              showRateEditor
                ? 'komas-brand-gradient text-white border-transparent shadow-sm'
                : 'bg-white dark:bg-[#0B1520] border-slate-300 dark:border-slate-700 text-slate-800 dark:text-slate-200 hover:border-[#00A651]'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
            <span>{showRateEditor ? 'Tutup Editor Harga' : 'Ubah Kadar Harga'}</span>
          </button>
        </div>
      </div>

      {/* Collapsible Pricing & Venue Editor */}
      {showRateEditor && (
        <section className="rounded-2xl border border-emerald-600/30 dark:border-emerald-500/30 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-5 shadow-sm">
          <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-slate-200 dark:border-slate-800">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Tetapan Harga Dewan &amp; Pakej
              </h2>
              <p className="text-xs text-slate-600 dark:text-slate-400">
                Pautan WhatsApp pertanyaan sentiasa disalurkan ke talian rasmi {FIXED_WA_DISPLAY}.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                onResetConfig();
                resetOverride();
              }}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-slate-300 dark:border-slate-700 text-xs font-semibold text-slate-700 dark:text-slate-300 hover:border-amber-500 cursor-pointer"
            >
              <RotateCcw className="w-3.5 h-3.5" />
              Reset Harga Asal
            </button>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
            <label className="block space-y-1 sm:col-span-2">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Nama Dewan / Venue
              </span>
              <input
                type="text"
                value={config.venue}
                onChange={(e) => {
                  onUpdateConfig({ ...config, venue: e.target.value });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Maksimum Jam Lebih Masa
              </span>
              <input
                type="number"
                min={0}
                max={8}
                value={config.maxExtra}
                onChange={(e) => {
                  onUpdateConfig({ ...config, maxExtra: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Sewa Dewan 8 Jam (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.hall8}
                onChange={(e) => {
                  onUpdateConfig({ ...config, hall8: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Sewa Dewan 4 Jam (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.hall4}
                onChange={(e) => {
                  onUpdateConfig({ ...config, hall4: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Pelamin &amp; Pintu Gerbang (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.pelamin}
                onChange={(e) => {
                  onUpdateConfig({ ...config, pelamin: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                PA System (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.pa}
                onChange={(e) => {
                  onUpdateConfig({ ...config, pa: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Lebih Masa / Jam (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.extraHour}
                onChange={(e) => {
                  onUpdateConfig({ ...config, extraHour: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Emcee &amp; Soundman (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.emcee}
                onChange={(e) => {
                  onUpdateConfig({ ...config, emcee: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>

            <label className="block space-y-1">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Photographer + Outdoor (RM)
              </span>
              <input
                type="number"
                min={0}
                value={config.photo}
                onChange={(e) => {
                  onUpdateConfig({ ...config, photo: Math.max(0, Number(e.target.value) || 0) });
                  resetOverride();
                }}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white tabular-nums"
              />
            </label>
          </div>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800 space-y-2">
            <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block">
              Kadar Katering Per Pax (RM)
            </span>
            <div className="grid grid-cols-2 sm:grid-cols-4 lg:grid-cols-7 gap-3">
              {config.packages.map((tier, idx) => (
                <label
                  key={tier.pax}
                  className="block rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] p-2.5 space-y-1"
                >
                  <span className="text-xs font-semibold text-slate-700 dark:text-slate-300 block tabular-nums">
                    {tier.pax.toLocaleString('en-US')} pax
                  </span>
                  <input
                    type="number"
                    min={0}
                    value={tier.rate}
                    onChange={(e) =>
                      updatePackageRate(idx, Number(e.target.value) || 0)
                    }
                    className="w-full rounded border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1520] px-2 py-1 text-sm font-semibold text-slate-900 dark:text-white tabular-nums"
                  />
                </label>
              ))}
            </div>
          </div>
        </section>
      )}

      {/* Main Calculator Two-Column Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-7 items-start">
        {/* Left Controls Column */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Guest Pax Selection */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Bilangan tetamu
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Kadar katering berbeza mengikut pakej.
              </p>
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {config.packages.map((tier, idx) => {
                const isSelected = idx === safeIdx;
                return (
                  <button
                    key={tier.pax}
                    type="button"
                    aria-pressed={isSelected}
                    onClick={() => {
                      setSelectedIdx(idx);
                      resetOverride();
                    }}
                    className={`text-left rounded-xl border p-3 transition-all cursor-pointer ${
                      isSelected
                        ? 'border-[#00A651] bg-emerald-50/90 dark:bg-emerald-950/40 ring-1 ring-[#00A651]'
                        : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#060E17] hover:border-[#00A651]/60'
                    }`}
                  >
                    <span className="block font-display text-base font-bold text-slate-900 dark:text-white tabular-nums">
                      {tier.pax.toLocaleString('en-US')} pax
                    </span>
                    <span className="block text-xs text-slate-600 dark:text-slate-400 tabular-nums">
                      {formatRm(tier.rate)} sepax
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2. Hall Rental Duration & Overtime */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-5">
            <div className="space-y-2.5">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Tempoh sewa dewan
              </h2>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {[
                  { h: 8 as const, amount: config.hall8, desc: '8 pagi - 4 petang' },
                  { h: 4 as const, amount: config.hall4, desc: 'Sesi separuh hari' },
                ].map((opt) => {
                  const isSelected = hours === opt.h;
                  return (
                    <button
                      key={opt.h}
                      type="button"
                      aria-pressed={isSelected}
                      onClick={() => {
                        setHours(opt.h);
                        resetOverride();
                      }}
                      className={`text-left rounded-xl border p-3.5 transition-all cursor-pointer ${
                        isSelected
                          ? 'border-[#00A651] bg-emerald-50/90 dark:bg-emerald-950/40 ring-1 ring-[#00A651]'
                          : 'border-slate-200 dark:border-slate-700 bg-slate-50/60 dark:bg-[#060E17] hover:border-[#00A651]/60'
                      }`}
                    >
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="font-display text-base font-bold text-slate-900 dark:text-white">
                          {opt.h} jam
                        </span>
                        <span className="font-semibold text-sm text-[#008744] dark:text-emerald-300 tabular-nums">
                          {formatRm(opt.amount)}
                        </span>
                      </div>
                      <span className="block text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                        {opt.desc}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-base font-bold text-slate-900 dark:text-white">
                  Lebih masa selepas 4 petang
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                  {formatRm(config.extraHour)} sejam, maksimum {config.maxExtra} jam (hingga 6 petang).
                </p>
              </div>

              <div className="inline-flex items-center gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-1.5 w-max">
                <button
                  type="button"
                  aria-label="Kurangkan jam"
                  disabled={extraHours <= 0}
                  onClick={() => {
                    setExtraHours((v) => Math.max(0, v - 1));
                    resetOverride();
                  }}
                  className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1520] text-slate-800 dark:text-white flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Minus className="w-4 h-4" />
                </button>
                <span className="min-w-[56px] text-center font-bold text-sm text-slate-900 dark:text-white tabular-nums">
                  {extraHours} jam
                </span>
                <button
                  type="button"
                  aria-label="Tambah jam"
                  disabled={extraHours >= config.maxExtra}
                  onClick={() => {
                    setExtraHours((v) => Math.min(config.maxExtra, v + 1));
                    resetOverride();
                  }}
                  className="w-8 h-8 rounded-lg border border-slate-300 dark:border-slate-600 bg-white dark:bg-[#0B1520] text-slate-800 dark:text-white flex items-center justify-center disabled:opacity-35 cursor-pointer disabled:cursor-not-allowed"
                >
                  <Plus className="w-4 h-4" />
                </button>
              </div>
            </div>
          </section>

          {/* 3. Optional Add-Ons */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-3">
            <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
              Tambahan (pilihan)
            </h2>

            <div className="space-y-2.5">
              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#060E17] p-3.5 cursor-pointer hover:border-[#00A651]/60">
                <input
                  type="checkbox"
                  checked={includeEmcee}
                  onChange={(e) => {
                    setIncludeEmcee(e.target.checked);
                    resetOverride();
                  }}
                  className="mt-1 w-4 h-4 accent-[#00A651]"
                />
                <div className="flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">
                      Emcee &amp; Soundman
                    </span>
                    <span className="text-xs font-semibold text-[#008744] dark:text-emerald-300 tabular-nums">
                      + {formatRm(config.emcee)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Pengacara majlis &amp; kawalan audio sepanjang majlis.
                  </p>
                </div>
              </label>

              <label className="flex items-start gap-3 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-[#060E17] p-3.5 cursor-pointer hover:border-[#00A651]/60">
                <input
                  type="checkbox"
                  checked={includePhoto}
                  onChange={(e) => {
                    setIncludePhoto(e.target.checked);
                    resetOverride();
                  }}
                  className="mt-1 w-4 h-4 accent-[#00A651]"
                />
                <div className="flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="font-semibold text-sm text-slate-900 dark:text-white">
                      Photographer
                    </span>
                    <span className="text-xs font-semibold text-[#008744] dark:text-emerald-300 tabular-nums">
                      + {formatRm(config.photo)}
                    </span>
                  </div>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Liputan penuh majlis termasuk sesi outdoor.
                  </p>
                </div>
              </label>
            </div>
          </section>

          {/* 4. Buyer / Renter Context Fields */}
          <section className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-3">
            <div>
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Maklumat Pemohon (Pilihan)
              </h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Isi nama dan tarikh cadangan supaya pihak pengurusan dewan terus dapat menyemak kekosongan tarikh bila anda tekan butang WhatsApp ({FIXED_WA_DISPLAY}).
              </p>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Nama Pemohon / Pasangan
                </span>
                <input
                  type="text"
                  value={requesterName}
                  onChange={(e) => {
                    setRequesterName(e.target.value);
                    resetOverride();
                  }}
                  placeholder="cth: Ahmad & Aisyah"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                  Tarikh Cadangan Majlis
                </span>
                <input
                  type="text"
                  value={eventDate}
                  onChange={(e) => {
                    setEventDate(e.target.value);
                    resetOverride();
                  }}
                  placeholder="cth: 15 Nov 2026"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-white"
                />
              </label>
            </div>
          </section>
        </div>

        {/* Right Summary & WhatsApp Quote Column */}
        <aside className="lg:col-span-5 lg:sticky lg:top-20 rounded-2xl border border-emerald-600/35 dark:border-emerald-500/35 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-4 shadow-sm">
          <div>
            <div className="flex items-baseline justify-between gap-2">
              <h2 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                Anggaran harga
              </h2>
              <span className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {pkg.pax.toLocaleString('en-US')} pax · {hours} jam
              </span>
            </div>
            <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
              Pakej {pkg.pax.toLocaleString('en-US')} pax, dewan {hours} jam
            </p>
          </div>

          <ul className="divide-y divide-slate-200 dark:divide-slate-800 text-sm">
            <li className="py-2 flex items-center justify-between gap-3">
              <span className="text-slate-700 dark:text-slate-300">Sewa dewan ({hours} jam)</span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatRm(calc.hall)}
              </span>
            </li>
            <li className="py-2 flex items-center justify-between gap-3">
              <span className="text-slate-700 dark:text-slate-300">
                Katering {pkg.pax.toLocaleString('en-US')} x {formatRm(pkg.rate)}
              </span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatRm(calc.cater)}
              </span>
            </li>
            <li className="py-2 flex items-center justify-between gap-3">
              <span className="text-slate-700 dark:text-slate-300">Pelamin &amp; Pintu Gerbang</span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatRm(config.pelamin)}
              </span>
            </li>
            <li className="py-2 flex items-center justify-between gap-3">
              <span className="text-slate-700 dark:text-slate-300">PA System</span>
              <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatRm(config.pa)}
              </span>
            </li>
            {extraHours > 0 && (
              <li className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">
                  Lebih masa ({extraHours} jam)
                </span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatRm(calc.over)}
                </span>
              </li>
            )}
            {includeEmcee && (
              <li className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">Emcee &amp; Soundman</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatRm(calc.em)}
                </span>
              </li>
            )}
            {includePhoto && (
              <li className="py-2 flex items-center justify-between gap-3">
                <span className="text-slate-700 dark:text-slate-300">Photographer</span>
                <span className="font-semibold text-slate-900 dark:text-white tabular-nums">
                  {formatRm(calc.ph)}
                </span>
              </li>
            )}
          </ul>

          <div className="pt-2 border-t border-slate-200 dark:border-slate-800">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-sm font-semibold text-slate-700 dark:text-slate-300">
                Jumlah
              </span>
              <strong className="font-display text-3xl font-bold text-[#008744] dark:text-emerald-300 tabular-nums tracking-tight">
                {formatRm(calc.total)}
              </strong>
            </div>
            <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5 tabular-nums">
              Kira-kira {formatRm(calc.perPax)} bagi setiap tetamu.
            </p>
          </div>

          <div className="rounded-xl bg-emerald-50/90 dark:bg-emerald-950/35 border border-emerald-200 dark:border-emerald-800/60 p-3.5 text-xs text-slate-800 dark:text-emerald-100 space-y-1">
            <p className="font-bold text-slate-900 dark:text-white">Termasuk dalam pakej</p>
            <p>{calc.buffetLine}</p>
            <p>{calc.cakeLine || 'Tiada kek pengantin'}</p>
            <p>Menu Utama, Menu Pengantin, Coffee Corner</p>
          </div>

          {/* Editable WhatsApp Quote Preview */}
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="font-semibold text-slate-700 dark:text-slate-300">
                Pratonton Mesej WhatsApp ({FIXED_WA_DISPLAY})
              </span>
              {customQuoteOverride !== null && (
                <button
                  type="button"
                  onClick={resetOverride}
                  className="text-[#0054A6] dark:text-sky-400 hover:underline cursor-pointer"
                >
                  Auto-sync balik
                </button>
              )}
            </div>
            <textarea
              rows={6}
              value={activeQuoteText}
              onChange={(e) => setCustomQuoteOverride(e.target.value)}
              className="w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] p-3 text-xs font-mono text-slate-800 dark:text-slate-200 leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#00A651]"
            />
          </div>

          <div className="space-y-2.5 pt-1">
            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 rounded-xl komas-brand-gradient text-white font-semibold text-sm shadow-sm ring-1 ring-amber-400/35 hover:brightness-110 transition-all"
            >
              <MessageCircle className="w-4 h-4" />
              <span>Hantar ke WhatsApp {FIXED_WA_DISPLAY}</span>
            </a>

            <button
              type="button"
              onClick={handleCopyQuote}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-2.5 rounded-xl border border-[#00A651] bg-white dark:bg-[#060E17] text-[#008744] dark:text-emerald-300 font-semibold text-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors cursor-pointer"
            >
              {copiedQuote ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
              <span>{copiedQuote ? 'Sebut harga disalin' : 'Salin sebut harga'}</span>
            </button>
          </div>

          <p className="text-xs text-slate-500 dark:text-slate-400">
            Harga ini anggaran dan tertakluk kepada kekosongan tarikh. Hubungi kami di {FIXED_WA_DISPLAY} untuk pengesahan.
          </p>
        </aside>
      </div>
    </div>
  );
}
