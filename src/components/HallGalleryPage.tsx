import { useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowRight,
  Calculator,
  Check,
  ChevronLeft,
  ChevronRight,
  Code2,
  Copy,
  ExternalLink,
  MapPin,
  MessageCircle,
  RefreshCw,
  Users,
  X,
  ZoomIn,
} from 'lucide-react';
import type {
  HallPricingConfig,
  WeddingGalleryCategory,
  WeddingGalleryPhoto,
} from '../types/studio';
import {
  DEFAULT_WEDDING_ALBUM_URL,
  DEFAULT_WEDDING_GALLERY_ITEMS,
} from '../utils/storage';

interface HallGalleryPageProps {
  config: HallPricingConfig;
  onGoToCalculator: () => void;
}

const FIXED_WA_DIGITS = '60193033770';
const FIXED_WA_DISPLAY = '019-3033 770';

const GALLERY_CATEGORIES: Array<{
  id: 'all' | WeddingGalleryCategory;
  label: string;
}> = [
  { id: 'all', label: 'Semua' },
  { id: '1-Dewan', label: 'Dewan' },
  { id: '2-Pelamin', label: 'Pelamin' },
  { id: '3-Pintu-Gerbang', label: 'Pintu Gerbang' },
  { id: '4-Katering', label: 'Katering' },
  { id: '5-Majlis', label: 'Majlis' },
];

function escapeHtmlAttr(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function buildWordPressBentoHtml(
  venue: string,
  items: WeddingGalleryPhoto[]
): string {
  const safeVenue = escapeHtmlAttr(venue);
  const categoryCounts = new Map<string, number>();
  for (const item of items) {
    categoryCounts.set(item.folder, (categoryCounts.get(item.folder) || 0) + 1);
  }

  const tabsHtml = GALLERY_CATEGORIES.map((cat) => {
    const count =
      cat.id === 'all' ? items.length : categoryCounts.get(cat.id) || 0;
    const isActive = cat.id === 'all' ? ' is-active' : '';
    return `    <button type="button" class="apg-komas-tab${isActive}" data-folder="${cat.id}">${cat.label} (${count})</button>`;
  }).join('\n');

  const figuresHtml = items
    .map((item, idx) => {
      const cap = escapeHtmlAttr(item.caption);
      const aria = escapeHtmlAttr(
        item.caption || `${venue} - Photo ${idx + 1}`
      );
      const eagerAttr = idx < 2 ? 'loading="eager" fetchpriority="high"' : 'loading="lazy"';
      return `    <figure class="apg-komas-item" data-folder="${item.folder}" style="aspect-ratio:${item.width} / ${item.height};">
      <button type="button" class="apg-komas-trigger" data-index="${idx}" data-full="${item.url}=w2048-no" data-caption="${cap}" aria-label="Open ${aria}">
        <img src="${item.url}=w1200-no" alt="${aria}" width="${item.width}" height="${item.height}" referrerpolicy="no-referrer" decoding="async" ${eagerAttr} />
      </button>${item.caption ? `\n      <figcaption class="apg-komas-cap">${cap}</figcaption>` : ''}
    </figure>`;
    })
    .join('\n');

  return `<!-- Komas Putra Nilai: Bento Wedding Hall WordPress Gallery -->
<div id="apg-komas" class="apg-komas-wrap">
<style>
  #apg-komas {
    box-sizing: border-box;
    width: 100%;
    padding: 4px 0;
    background: transparent;
    color: #111827;
    font-family: inherit;
  }
  #apg-komas *, #apg-komas *::before, #apg-komas *::after { box-sizing: border-box; }
  .apg-komas-head {
    display: flex;
    align-items: flex-end;
    justify-content: space-between;
    gap: 16px;
    margin-bottom: 18px;
    padding-bottom: 14px;
    border-bottom: 1px solid #E5E7EB;
  }
  .apg-komas-title {
    margin: 0 0 4px 0;
    font-size: clamp(1.25rem, 2.2vw, 1.75rem);
    line-height: 1.25;
    font-weight: 600;
    color: #111827;
  }
  .apg-komas-sub {
    margin: 0 0 6px 0;
    font-size: 0.95rem;
    line-height: 1.5;
    color: #6B7280;
  }
  .apg-komas-meta { margin: 0; font-size: 0.875rem; color: #6B7280; }
  .apg-komas-tabs {
    display: flex;
    flex-wrap: wrap;
    gap: 6px;
    margin-bottom: 16px;
    padding: 4px;
    background: #F4F4F5;
    border-radius: 10px;
    width: fit-content;
    max-width: 100%;
  }
  .apg-komas-tab {
    appearance: none;
    border: 0;
    background: transparent;
    color: #6B7280;
    padding: 7px 14px;
    border-radius: 7px;
    font-size: 0.8125rem;
    font-weight: 600;
    cursor: pointer;
    white-space: nowrap;
    transition: background-color 0.15s ease, color 0.15s ease;
  }
  .apg-komas-tab.is-active {
    background: #FFFFFF;
    color: #111827;
    box-shadow: 0 1px 2px rgba(0, 0, 0, 0.08);
  }
  .apg-komas-item {
    margin: 0;
    overflow: hidden;
    border-radius: 10px;
    background: #E5E7EB;
    position: relative;
    transition: transform 0.45s cubic-bezier(0.22, 1, 0.36, 1), box-shadow 0.45s cubic-bezier(0.22, 1, 0.36, 1);
  }
  .apg-komas-item:hover {
    transform: translateY(-2px);
    box-shadow: 0 16px 32px -12px rgba(0, 0, 0, 0.24);
  }
  .apg-komas-item.apg-komas-filtered { display: none !important; }
  .apg-komas-trigger {
    display: block;
    width: 100%;
    height: 100%;
    padding: 0;
    margin: 0;
    border: 0;
    background: transparent;
    cursor: zoom-in;
  }
  .apg-komas-item img {
    display: block;
    width: 100%;
    height: 100%;
    object-fit: cover;
    will-change: transform;
    transition: transform 0.65s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.45s ease;
  }
  .apg-komas-item:hover img { transform: scale(1.06); }
  .apg-komas-cap {
    position: absolute;
    left: 0;
    right: 0;
    bottom: 0;
    padding: 28px 14px 11px;
    background: linear-gradient(to top, rgba(0, 0, 0, 0.84), rgba(0, 0, 0, 0.36) 60%, transparent);
    color: #FFFFFF;
    font-size: 0.8125rem;
    line-height: 1.35;
    pointer-events: none;
    transition: transform 0.35s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.35s ease;
  }
  .apg-komas-item:hover .apg-komas-cap { transform: translateY(-1px); }
  .apg-komas-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    grid-auto-rows: 220px;
    gap: 16px;
  }
  .apg-komas-grid .apg-komas-item {
    aspect-ratio: auto !important;
    height: 100%;
  }
  .apg-komas-grid .apg-komas-item.is-hero {
    grid-column: span 2;
    grid-row: span 2;
  }
  .apg-komas-grid .apg-komas-item.is-wide {
    grid-column: span 2;
  }
  @media (max-width: 900px) {
    .apg-komas-grid {
      grid-template-columns: repeat(2, minmax(0, 1fr));
      grid-auto-rows: 180px;
    }
  }
  @media (max-width: 520px) {
    .apg-komas-grid {
      grid-template-columns: 1fr;
      grid-auto-rows: 220px;
    }
    .apg-komas-grid .apg-komas-item.is-hero,
    .apg-komas-grid .apg-komas-item.is-wide {
      grid-column: span 1;
      grid-row: span 1;
    }
  }
  .apg-komas-lb {
    position: fixed;
    inset: 0;
    z-index: 999999;
    background: rgba(10, 10, 12, 0.94);
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    padding: 24px 20px 56px;
  }
  .apg-komas-lb[hidden] { display: none; }
  .apg-komas-lb-img {
    max-width: 90vw;
    max-height: 80vh;
    object-fit: contain;
    border-radius: 6px;
    box-shadow: 0 20px 60px rgba(0, 0, 0, 0.5);
  }
  .apg-komas-lb-caption {
    margin-top: 12px;
    max-width: 72ch;
    text-align: center;
    color: rgba(255, 255, 255, 0.92);
    font-size: 14px;
    line-height: 1.45;
  }
  .apg-komas-lb-close, .apg-komas-lb-prev, .apg-komas-lb-next {
    position: fixed;
    border: 1px solid rgba(255, 255, 255, 0.22);
    background: rgba(17, 24, 39, 0.72);
    color: #FFFFFF;
    width: 44px;
    height: 44px;
    border-radius: 9999px;
    font-size: 20px;
    line-height: 1;
    cursor: pointer;
    display: flex;
    align-items: center;
    justify-content: center;
  }
  .apg-komas-lb-close { top: 18px; right: 18px; }
  .apg-komas-lb-prev { left: 18px; top: 50%; transform: translateY(-50%); }
  .apg-komas-lb-next { right: 18px; top: 50%; transform: translateY(-50%); }
  .apg-komas-lb-count {
    position: fixed;
    bottom: 16px;
    left: 50%;
    transform: translateX(-50%);
    color: rgba(255, 255, 255, 0.78);
    font-size: 13px;
    font-variant-numeric: tabular-nums;
  }
</style>
  <div class="apg-komas-head">
    <div>
      <h2 class="apg-komas-title">${safeVenue} — Wedding &amp; Event Hall</h2>
      <p class="apg-komas-sub">Dewan berhawa dingin penuh untuk majlis perkahwinan, akad nikah, dan acara rasmi. Pertanyaan WhatsApp: 019-3033 770.</p>
      <p class="apg-komas-meta">${items.length} photos</p>
    </div>
  </div>
  <div class="apg-komas-tabs" role="tablist" aria-label="Gallery categories">
${tabsHtml}
  </div>
  <div class="apg-komas-grid">
${figuresHtml}
  </div>
</div>
<script>
(function () {
  var root = document.getElementById('apg-komas');
  if (!root) return;
  var tabs = root.querySelectorAll('.apg-komas-tab');
  var allItems = root.querySelectorAll('.apg-komas-item');
  function layoutBento() {
    var visIndex = 0;
    for (var j = 0; j < allItems.length; j++) {
      allItems[j].classList.remove('is-hero', 'is-wide');
      if (!allItems[j].classList.contains('apg-komas-filtered')) {
        if (visIndex === 0) allItems[j].classList.add('is-hero');
        else if ((visIndex + 1) % 7 === 0) allItems[j].classList.add('is-wide');
        visIndex++;
      }
    }
  }
  layoutBento();
  for (var t = 0; t < tabs.length; t++) {
    tabs[t].addEventListener('click', function () {
      var folder = this.getAttribute('data-folder');
      for (var k = 0; k < tabs.length; k++) tabs[k].classList.remove('is-active');
      this.classList.add('is-active');
      for (var j = 0; j < allItems.length; j++) {
        var itemFolder = allItems[j].getAttribute('data-folder');
        if (folder === 'all' || itemFolder === folder) allItems[j].classList.remove('apg-komas-filtered');
        else allItems[j].classList.add('apg-komas-filtered');
      }
      layoutBento();
    });
  }
  var triggers = root.querySelectorAll('.apg-komas-trigger');
  if (!triggers.length) return;
  var lb = document.createElement('div');
  lb.className = 'apg-komas-lb';
  lb.hidden = true;
  lb.innerHTML = '<button type="button" class="apg-komas-lb-close" aria-label="Close">&times;</button>' +
    '<button type="button" class="apg-komas-lb-prev" aria-label="Previous">&#8592;</button>' +
    '<img class="apg-komas-lb-img" referrerpolicy="no-referrer" alt="" />' +
    '<div class="apg-komas-lb-caption"></div>' +
    '<button type="button" class="apg-komas-lb-next" aria-label="Next">&#8594;</button>' +
    '<div class="apg-komas-lb-count"></div>';
  document.body.appendChild(lb);
  var lbImg = lb.querySelector('.apg-komas-lb-img');
  var lbCap = lb.querySelector('.apg-komas-lb-caption');
  var lbCount = lb.querySelector('.apg-komas-lb-count');
  var visibleTriggers = [], active = 0;
  function refreshVisible() {
    visibleTriggers = [];
    for (var i = 0; i < triggers.length; i++) {
      var fig = triggers[i].closest('.apg-komas-item');
      if (!fig || !fig.classList.contains('apg-komas-filtered')) visibleTriggers.push(triggers[i]);
    }
  }
  function show(idx) {
    if (!visibleTriggers.length) return;
    active = (idx + visibleTriggers.length) % visibleTriggers.length;
    var btn = visibleTriggers[active];
    var cap = btn.getAttribute('data-caption') || '';
    lbImg.src = btn.getAttribute('data-full');
    lbImg.alt = cap;
    lbCap.textContent = cap;
    lbCap.style.display = cap ? 'block' : 'none';
    lbCount.textContent = (active + 1) + ' / ' + visibleTriggers.length;
    lb.hidden = false;
  }
  for (var i = 0; i < triggers.length; i++) {
    triggers[i].addEventListener('click', function () {
      refreshVisible();
      var pos = visibleTriggers.indexOf(this);
      show(pos >= 0 ? pos : 0);
    });
  }
  lb.querySelector('.apg-komas-lb-close').addEventListener('click', function () { lb.hidden = true; });
  lb.querySelector('.apg-komas-lb-prev').addEventListener('click', function () { show(active - 1); });
  lb.querySelector('.apg-komas-lb-next').addEventListener('click', function () { show(active + 1); });
  lb.addEventListener('click', function (e) { if (e.target === lb) lb.hidden = true; });
  document.addEventListener('keydown', function (e) {
    if (lb.hidden) return;
    if (e.key === 'Escape') lb.hidden = true;
    if (e.key === 'ArrowLeft') show(active - 1);
    if (e.key === 'ArrowRight') show(active + 1);
  });
})();
</script>`;
}

interface BentoPhotoTileProps {
  item: WeddingGalleryPhoto;
  idx: number;
  venue: string;
  onOpen: (idx: number) => void;
}

function BentoPhotoTile({ item, idx, venue, onOpen }: BentoPhotoTileProps) {
  const tileRef = useRef<HTMLElement | null>(null);
  const [inView, setInView] = useState<boolean>(idx < 6);
  const [loaded, setLoaded] = useState<boolean>(false);

  useEffect(() => {
    if (inView) return;
    const node = tileRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') {
      setInView(true);
      return;
    }

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((e) => e.isIntersecting)) {
          setInView(true);
          observer.disconnect();
        }
      },
      { rootMargin: '160px 0px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [inView]);

  const isHero = idx === 0;
  const isWide = !isHero && (idx + 1) % 7 === 0;
  const spanClasses = isHero
    ? 'sm:col-span-2 sm:row-span-2'
    : isWide
      ? 'sm:col-span-2'
      : '';
  const label = item.caption || `${venue} — Foto ${idx + 1}`;
  const staggerMs = Math.min(idx % 6, 5) * 45;

  return (
    <figure
      ref={tileRef}
      style={{ animationDelay: `${staggerMs}ms` }}
      className={`komas-bento-enter relative m-0 overflow-hidden rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-200/80 dark:bg-[#0D1A29] group transition-all duration-500 ease-[cubic-bezier(0.22,1,0.36,1)] hover:-translate-y-0.5 hover:shadow-xl hover:border-emerald-500/45 dark:hover:border-amber-400/45 ${spanClasses}`}
    >
      {/* Shimmer placeholder while lazy image loads */}
      {!loaded && (
        <div
          aria-hidden="true"
          className="absolute inset-0 animate-pulse bg-gradient-to-br from-slate-200 via-slate-100 to-slate-200 dark:from-[#0D1A29] dark:via-[#14253A] dark:to-[#0D1A29]"
        />
      )}

      <button
        type="button"
        onClick={() => onOpen(idx)}
        aria-label={`Open ${label}`}
        className="block w-full h-full p-0 m-0 border-0 bg-transparent cursor-zoom-in focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#00A651]"
      >
        {inView && (
          <img
            src={`${item.url}=w1200-no`}
            alt={label}
            loading={idx < 2 ? 'eager' : 'lazy'}
            decoding="async"
            fetchPriority={idx < 2 ? 'high' : 'low'}
            referrerPolicy="no-referrer"
            onLoad={() => setLoaded(true)}
            className={`block w-full h-full object-cover will-change-transform transition-all duration-700 ease-[cubic-bezier(0.22,1,0.36,1)] group-hover:scale-[1.07] ${
              loaded ? 'opacity-100 scale-100 blur-0' : 'opacity-0 scale-[1.03] blur-xs'
            }`}
          />
        )}
      </button>

      {/* Subtle hover zoom cue */}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute top-3 right-3 inline-flex items-center justify-center w-8 h-8 rounded-lg bg-slate-950/60 text-white backdrop-blur-xs opacity-0 translate-y-1 group-hover:opacity-100 group-hover:translate-y-0 transition-all duration-300 ease-out"
      >
        <ZoomIn className="w-4 h-4" />
      </span>

      {item.caption && (
        <figcaption className="pointer-events-none absolute inset-x-0 bottom-0 pt-9 pb-3 px-3.5 bg-gradient-to-t from-black/85 via-black/40 to-transparent text-white text-[13px] leading-snug font-medium transition-transform duration-300 ease-out group-hover:translate-y-0">
          {item.caption}
        </figcaption>
      )}
    </figure>
  );
}

export function HallGalleryPage({
  config,
  onGoToCalculator,
}: HallGalleryPageProps) {
  const [albumUrl, setAlbumUrl] = useState<string>(DEFAULT_WEDDING_ALBUM_URL);
  const [galleryItems, setGalleryItems] = useState<WeddingGalleryPhoto[]>(
    DEFAULT_WEDDING_GALLERY_ITEMS
  );
  const [activeCategory, setActiveCategory] = useState<
    'all' | WeddingGalleryCategory
  >('all');
  const [albumTitle, setAlbumTitle] = useState<string>('Dewan Masjid Putra Nilai');
  const [loadingAlbum, setLoadingAlbum] = useState<boolean>(false);
  const [albumNote, setAlbumNote] = useState<string | null>(null);
  const [lightboxIdx, setLightboxIdx] = useState<number | null>(null);
  const [showWpCode, setShowWpCode] = useState<boolean>(false);
  const [copiedWp, setCopiedWp] = useState<boolean>(false);

  const filteredItems = useMemo(() => {
    if (activeCategory === 'all') return galleryItems;
    return galleryItems.filter((item) => item.folder === activeCategory);
  }, [galleryItems, activeCategory]);

  const categoryCounts = useMemo(() => {
    const map = new Map<string, number>();
    for (const item of galleryItems) {
      map.set(item.folder, (map.get(item.folder) || 0) + 1);
    }
    return map;
  }, [galleryItems]);

  const fetchLiveAlbum = async (targetUrl: string) => {
    setLoadingAlbum(true);
    setAlbumNote(null);
    try {
      const res = await fetch(
        `/api/google-photos-album?url=${encodeURIComponent(targetUrl)}`
      );
      const data = (await res.json().catch(() => null)) as {
        title?: string;
        photos?: string[];
        message?: string;
      } | null;
      if (!res.ok || !data?.photos || data.photos.length === 0) {
        setAlbumNote(
          data?.message || 'Showing curated venue album photos.'
        );
        return;
      }

      // Preserve curated sort order & captions for known photos, append any newly added photos
      const curatedByUrl = new Map(
        DEFAULT_WEDDING_GALLERY_ITEMS.map((item) => [item.url, item])
      );
      const liveSet = new Set(data.photos);
      const orderedKnown = DEFAULT_WEDDING_GALLERY_ITEMS.filter((item) =>
        liveSet.has(item.url)
      );
      const newExtras: WeddingGalleryPhoto[] = data.photos
        .filter((u) => !curatedByUrl.has(u))
        .map((url, i) => ({
          url,
          folder: '5-Majlis',
          caption: `${config.venue} — Foto Baru #${i + 1}`,
          width: 1600,
          height: 1200,
        }));

      const merged =
        orderedKnown.length > 0 ? [...orderedKnown, ...newExtras] : newExtras;
      if (merged.length > 0) {
        setGalleryItems(merged);
      }
      if (data.title) setAlbumTitle(data.title);
      setAlbumNote(
        `Synced ${merged.length} photos live (important views prioritized first).`
      );
    } catch {
      setAlbumNote('Showing curated venue album photos.');
    } finally {
      setLoadingAlbum(false);
    }
  };

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (lightboxIdx === null || filteredItems.length === 0) return;
      if (e.key === 'Escape') setLightboxIdx(null);
      if (e.key === 'ArrowRight') {
        setLightboxIdx((i) => (i === null ? 0 : (i + 1) % filteredItems.length));
      }
      if (e.key === 'ArrowLeft') {
        setLightboxIdx((i) =>
          i === null
            ? 0
            : (i - 1 + filteredItems.length) % filteredItems.length
        );
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [lightboxIdx, filteredItems.length]);

  const lowestRate = Math.min(...config.packages.map((p) => p.rate));
  const waHref = `https://wa.me/${FIXED_WA_DIGITS}?text=${encodeURIComponent(
    `Assalamualaikum, saya telah melihat galeri gambar ${config.venue} dan ingin bertanya tarikh kosong serta pakej perkahwinan.`
  )}`;

  const wpHtmlSnippet = useMemo(
    () => buildWordPressBentoHtml(config.venue, galleryItems),
    [config.venue, galleryItems]
  );

  const handleCopyWp = async () => {
    try {
      await navigator.clipboard.writeText(wpHtmlSnippet);
    } catch {
      const ta = document.createElement('textarea');
      ta.value = wpHtmlSnippet;
      document.body.appendChild(ta);
      ta.select();
      document.execCommand('copy');
      ta.remove();
    }
    setCopiedWp(true);
    setTimeout(() => setCopiedWp(false), 1800);
  };

  const heroPhoto = galleryItems[0] ?? DEFAULT_WEDDING_GALLERY_ITEMS[0];

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-8 sm:py-10 space-y-10">
      {/* Context Banner for Potential Hall Renters & Wedding Buyers */}
      <section className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-stretch">
        <div className="lg:col-span-7 rounded-2xl border border-emerald-900/10 dark:border-emerald-500/20 bg-white dark:bg-[#0B1520] p-6 sm:p-8 flex flex-col justify-between space-y-6 shadow-sm">
          <div className="space-y-4">
            <p className="text-xs font-semibold uppercase tracking-[0.14em] text-[#008744] dark:text-emerald-400">
              Wedding Hall Showcase · For Renters &amp; Couples
            </p>
            <h1
              className="font-display font-bold text-slate-950 dark:text-white leading-[1.1]"
              style={{
                fontSize: 'clamp(1.85rem, 3.2vw, 2.75rem)',
                textWrap: 'balance',
              }}
            >
              {config.venue}
            </h1>
            <p className="text-sm sm:text-base text-slate-600 dark:text-slate-300 leading-relaxed max-w-2xl">
              Explore curated views of our pelamin, banquet hall, pintu gerbang, catering buffet, and live ceremony setups—prioritized with the most important venue highlights first before you calculate your package.
            </p>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-4 border-t border-slate-200 dark:border-slate-800 text-sm">
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#0054A6] dark:text-sky-400">
                <Users className="w-3.5 h-3.5" />
                <span>Guest Capacity</span>
              </div>
              <p className="font-bold text-slate-900 dark:text-white tabular-nums">
                200 – 1,000 Pax
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Up to 4 VIP Dome tables
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#008744] dark:text-emerald-400">
                <Calculator className="w-3.5 h-3.5" />
                <span>Catering Packages</span>
              </div>
              <p className="font-bold text-slate-900 dark:text-white tabular-nums">
                From RM{lowestRate}/pax
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Pelamin &amp; PA included
              </p>
            </div>

            <div className="space-y-1">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-[#B45309] dark:text-amber-300">
                <MapPin className="w-3.5 h-3.5" />
                <span>Venue Access</span>
              </div>
              <p className="font-bold text-slate-900 dark:text-white">
                Putra Nilai, N9
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Parking &amp; Masjid access
              </p>
            </div>
          </div>

          <div className="pt-2 flex flex-wrap items-center gap-3">
            <button
              type="button"
              onClick={onGoToCalculator}
              className="inline-flex items-center gap-2 px-5 py-3 rounded-xl komas-brand-gradient text-white font-semibold text-sm shadow-sm ring-1 ring-amber-400/35 hover:brightness-110 transition-all cursor-pointer whitespace-nowrap"
            >
              <span>Proceed to Wedding Package Calculator</span>
              <ArrowRight className="w-4 h-4" />
            </button>

            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-2 px-4 py-3 rounded-xl border border-[#00A651] bg-white dark:bg-[#060E17] text-[#008744] dark:text-emerald-300 font-semibold text-sm hover:bg-emerald-50 dark:hover:bg-emerald-950/30 transition-colors whitespace-nowrap"
            >
              <MessageCircle className="w-4 h-4" />
              <span>WhatsApp {FIXED_WA_DISPLAY}</span>
            </a>
          </div>
        </div>

        {/* Right Highlight Hero Preview Photo (#1 important view) */}
        <div className="lg:col-span-5 rounded-2xl border border-emerald-900/10 dark:border-emerald-500/20 bg-white dark:bg-[#0B1520] p-4 flex flex-col justify-between space-y-3 shadow-sm">
          <button
            type="button"
            onClick={() => {
              setActiveCategory('all');
              setLightboxIdx(0);
            }}
            className="relative w-full aspect-[16/10] rounded-xl overflow-hidden bg-slate-100 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 cursor-pointer group"
          >
            <img
              src={`${heroPhoto.url}=w1200-no`}
              alt={heroPhoto.caption || `${config.venue} highlight`}
              referrerPolicy="no-referrer"
              className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-300"
            />
            {heroPhoto.caption && (
              <span className="absolute inset-x-0 bottom-0 px-3.5 py-2.5 bg-gradient-to-t from-black/80 via-black/35 to-transparent text-left text-xs font-medium text-white">
                {heroPhoto.caption}
              </span>
            )}
          </button>

          <div className="flex items-center justify-between gap-3 px-1">
            <div>
              <p className="text-xs font-semibold text-slate-900 dark:text-white">
                {albumTitle}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                {galleryItems.length} curated hall &amp; event photos
              </p>
            </div>
            <a
              href={albumUrl}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#0054A6] dark:text-sky-400 hover:underline whitespace-nowrap"
            >
              <span>Open Google Photos</span>
              <ExternalLink className="w-3.5 h-3.5" />
            </a>
          </div>
        </div>
      </section>

      {/* Bento Photo Gallery with Category Filter Tabs & Captions */}
      <section className="space-y-5">
        <div className="flex flex-col lg:flex-row lg:items-end justify-between gap-4 pb-4 border-b border-slate-200 dark:border-slate-800">
          <div>
            <h2 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
              Galeri Bento Dewan ({filteredItems.length} Foto)
            </h2>
            <p className="text-sm text-slate-600 dark:text-slate-400">
              Susunan mengikut pandangan penting dahulu — pelamin utama, susunan dewan, pintu gerbang, katering, dan suasana majlis.
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2.5">
            <button
              type="button"
              onClick={() => fetchLiveAlbum(albumUrl)}
              disabled={loadingAlbum}
              className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] text-xs font-semibold text-slate-700 dark:text-slate-200 hover:border-[#00A651] cursor-pointer disabled:opacity-50"
            >
              <RefreshCw
                className={`w-3.5 h-3.5 ${loadingAlbum ? 'animate-spin' : ''}`}
              />
              <span>{loadingAlbum ? 'Syncing...' : 'Refresh Album'}</span>
            </button>

            <button
              type="button"
              onClick={() => setShowWpCode((v) => !v)}
              className={`inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border text-xs font-semibold cursor-pointer transition-colors ${
                showWpCode
                  ? 'komas-brand-gradient text-white border-transparent'
                  : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] text-slate-700 dark:text-slate-200 hover:border-[#0054A6]'
              }`}
            >
              <Code2 className="w-3.5 h-3.5" />
              <span>{showWpCode ? 'Hide WordPress HTML' : 'WordPress Embed HTML'}</span>
            </button>
          </div>
        </div>

        {/* Category Filter Tabs */}
        <div
          role="tablist"
          aria-label="Gallery categories"
          className="inline-flex flex-wrap items-center gap-1.5 p-1.5 rounded-xl bg-slate-100 dark:bg-[#0B1520] border border-slate-200 dark:border-slate-800"
        >
          {GALLERY_CATEGORIES.map((cat) => {
            const count =
              cat.id === 'all'
                ? galleryItems.length
                : categoryCounts.get(cat.id) || 0;
            const isActive = activeCategory === cat.id;
            return (
              <button
                key={cat.id}
                type="button"
                role="tab"
                aria-selected={isActive}
                onClick={() => {
                  setActiveCategory(cat.id);
                  setLightboxIdx(null);
                }}
                className={`px-3.5 py-1.5 rounded-lg text-xs font-semibold transition-all cursor-pointer whitespace-nowrap tabular-nums ${
                  isActive
                    ? 'bg-white dark:bg-[#132336] text-slate-950 dark:text-[#FDE047] shadow-sm ring-1 ring-emerald-600/20'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                }`}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>

        {albumNote && (
          <p className="text-xs text-[#008744] dark:text-emerald-300 font-medium">
            {albumNote}
          </p>
        )}

        {/* WordPress Custom HTML Generator Panel */}
        {showWpCode && (
          <div className="rounded-2xl border border-[#0054A6]/30 dark:border-sky-500/30 bg-white dark:bg-[#0B1520] p-5 sm:p-6 space-y-4">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900 dark:text-white">
                  WordPress Bento Gallery HTML
                </h3>
                <p className="text-xs text-slate-600 dark:text-slate-400">
                  Ready-to-paste Custom HTML block featuring the same Bento grid layout, category tabs, Malay captions, important-first ordering, and lightbox zoom for all {galleryItems.length} photos.
                </p>
              </div>
              <button
                type="button"
                onClick={handleCopyWp}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg komas-brand-gradient text-white text-xs font-semibold cursor-pointer whitespace-nowrap shrink-0"
              >
                {copiedWp ? (
                  <Check className="w-3.5 h-3.5" />
                ) : (
                  <Copy className="w-3.5 h-3.5" />
                )}
                <span>{copiedWp ? 'WordPress HTML Copied' : 'Copy WordPress HTML'}</span>
              </button>
            </div>

            <div className="flex flex-col sm:flex-row gap-2">
              <input
                type="url"
                value={albumUrl}
                onChange={(e) => setAlbumUrl(e.target.value)}
                placeholder="https://photos.app.goo.gl/..."
                className="flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-xs text-slate-900 dark:text-white"
              />
              <button
                type="button"
                onClick={() => fetchLiveAlbum(albumUrl)}
                disabled={loadingAlbum}
                className="px-4 py-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-100 dark:bg-[#060E17] text-xs font-semibold text-slate-800 dark:text-slate-200 hover:border-[#00A651] cursor-pointer whitespace-nowrap"
              >
                Load Album URL
              </button>
            </div>

            <pre className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] p-3 text-[11px] font-mono text-slate-700 dark:text-slate-300 max-h-56 overflow-auto">
              {wpHtmlSnippet}
            </pre>
          </div>
        )}

        {/* Asymmetric 3-Column Bento Grid with Progressive Lazy Loading & Smooth Hover Zoom */}
        <div
          key={activeCategory}
          className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 auto-rows-[210px] sm:auto-rows-[200px] lg:auto-rows-[225px] gap-4"
        >
          {filteredItems.map((item, idx) => (
            <BentoPhotoTile
              key={`${item.url}-${idx}`}
              item={item}
              idx={idx}
              venue={config.venue}
              onOpen={setLightboxIdx}
            />
          ))}
        </div>

        <div className="pt-4 flex justify-end">
          <button
            type="button"
            onClick={onGoToCalculator}
            className="inline-flex items-center gap-2 px-5 py-3 rounded-xl komas-brand-gradient text-white font-semibold text-sm shadow-sm hover:brightness-110 transition-all cursor-pointer"
          >
            <span>Calculate Wedding Package Price</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </div>
      </section>

      {/* Lightbox Modal with Caption & Counter */}
      {lightboxIdx !== null && filteredItems[lightboxIdx] && (
        <div
          role="dialog"
          aria-modal="true"
          className="fixed inset-0 z-50 bg-slate-950/94 backdrop-blur-sm flex flex-col items-center justify-center p-5 pb-14"
          onClick={() => setLightboxIdx(null)}
        >
          <button
            type="button"
            aria-label="Close lightbox"
            onClick={() => setLightboxIdx(null)}
            className="fixed top-4 right-4 w-11 h-11 rounded-full border border-white/20 bg-slate-900/80 text-white hover:bg-white hover:text-slate-900 flex items-center justify-center cursor-pointer transition-colors"
          >
            <X className="w-5 h-5" />
          </button>

          <button
            type="button"
            aria-label="Previous photo"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIdx(
                (lightboxIdx - 1 + filteredItems.length) % filteredItems.length
              );
            }}
            className="fixed left-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full border border-white/20 bg-slate-900/80 text-white hover:bg-white hover:text-slate-900 flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>

          <div
            className="komas-lightbox-enter max-w-5xl max-h-[84vh] flex flex-col items-center gap-3"
            onClick={(e) => e.stopPropagation()}
          >
            <img
              src={`${filteredItems[lightboxIdx].url}=w2048-no`}
              alt={
                filteredItems[lightboxIdx].caption ||
                `${config.venue} photo ${lightboxIdx + 1}`
              }
              referrerPolicy="no-referrer"
              className="max-h-[76vh] max-w-[90vw] w-auto rounded-lg object-contain shadow-2xl transition-opacity duration-300"
            />
            {filteredItems[lightboxIdx].caption && (
              <p className="text-sm text-white/95 text-center max-w-2xl">
                {filteredItems[lightboxIdx].caption}
              </p>
            )}
          </div>

          <button
            type="button"
            aria-label="Next photo"
            onClick={(e) => {
              e.stopPropagation();
              setLightboxIdx((lightboxIdx + 1) % filteredItems.length);
            }}
            className="fixed right-4 top-1/2 -translate-y-1/2 w-11 h-11 rounded-full border border-white/20 bg-slate-900/80 text-white hover:bg-white hover:text-slate-900 flex items-center justify-center cursor-pointer transition-colors"
          >
            <ChevronRight className="w-5 h-5" />
          </button>

          <p className="fixed bottom-4 left-1/2 -translate-x-1/2 text-xs font-medium text-white/75 tabular-nums">
            {lightboxIdx + 1} / {filteredItems.length}
          </p>
        </div>
      )}
    </div>
  );
}
