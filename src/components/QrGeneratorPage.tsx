import React, { useEffect, useMemo, useRef, useState } from 'react';
import jsQR from 'jsqr';
import {
  ArrowLeftRight,
  BookmarkPlus,
  Check,
  Copy,
  Download,
  FileCode2,
  Image as ImageIcon,
  Link2,
  Loader2,
  RotateCcw,
  ScanSearch,
  ShieldCheck,
  Trash2,
  Wand2,
  AlertTriangle,
} from 'lucide-react';
import type {
  PublicShortLinkRecord,
  QrDesignConfig,
  QrErrorCorrection,
  QrEyeShape,
  QrGeneratorPreset,
  QrModuleShape,
  QrPayloadFields,
  QrPayloadType,
  SavedQrRecord,
} from '../types/studio';
import {
  buildQrPayload,
  ensureContrastHex,
  getContrastRatio,
  renderQrToCanvasAndSvg,
  resolveQrCaptionText,
} from '../utils/qrRenderer';
import {
  extractDynamicSlug,
  findSavedPublicOriginalUrl,
  isLikelyShortUrl,
} from '../utils/shortUrlLogic';
import { loadPublicShortLinks } from '../utils/storage';

interface QrGeneratorPageProps {
  initialLogoDataUrl?: string | null;
  onClearInitialLogo?: () => void;
  initialPayloadText?: string | null;
  onClearInitialPayload?: () => void;
  initialPreset?: QrGeneratorPreset | null;
  onClearInitialPreset?: () => void;
  onSaveQr: (record: SavedQrRecord) => void;
  onPublicLinkCreated?: (record: PublicShortLinkRecord) => void;
  onOpenShortLinkSettings?: () => void;
}

const PAYLOAD_TYPES: Array<{ id: QrPayloadType; label: string }> = [
  { id: 'url', label: 'URL' },
  { id: 'text', label: 'Text' },
  { id: 'wifi', label: 'Wi-Fi' },
  { id: 'vcard', label: 'vCard' },
  { id: 'email', label: 'Email' },
  { id: 'phone', label: 'Phone' },
  { id: 'geo', label: 'Geo' },
];

const MODULE_SHAPES: Array<{ id: QrModuleShape; label: string }> = [
  { id: 'square', label: 'Square' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'dots', label: 'Dots' },
  { id: 'diamond', label: 'Diamond' },
];

const EYE_SHAPES: Array<{ id: QrEyeShape; label: string }> = [
  { id: 'square', label: 'Square' },
  { id: 'rounded', label: 'Rounded' },
  { id: 'circle', label: 'Circle' },
];

const ECC_OPTIONS: Array<{ id: QrErrorCorrection; label: string; pct: string }> = [
  { id: 'L', label: 'L', pct: '7%' },
  { id: 'M', label: 'M', pct: '15%' },
  { id: 'Q', label: 'Q', pct: '25%' },
  { id: 'H', label: 'H', pct: '30%' },
];

const COLOR_PRESETS = [
  { name: 'Komas Brand', fg: '#0054A6', grad: '#008744', eye: '#008744', bg: '#FFFFFF' },
  { name: 'Komas Gold', fg: '#B45309', grad: '#0054A6', eye: '#008744', bg: '#FFFFFF' },
  { name: 'Obsidian', fg: '#0F172A', grad: '#1E293B', eye: '#0F172A', bg: '#FFFFFF' },
  { name: 'Forest', fg: '#14532D', grad: '#0F766E', eye: '#14532D', bg: '#F8FAFC' },
  { name: 'Night Gold', fg: '#FDE047', grad: '#34D399', eye: '#60A5FA', bg: '#060E17' },
];

const DEFAULT_FIELDS: QrPayloadFields = {
  url: 'http://localhost:5001',
  text: 'Komas Kroma Studio local QR payload',
  wifiSsid: 'StudioNetwork',
  wifiPassword: '',
  wifiEncryption: 'WPA',
  wifiHidden: false,
  vcardFirstName: 'Alex',
  vcardLastName: 'Mercer',
  vcardOrg: 'Komas Kroma Studio',
  vcardPhone: '+1-555-0148',
  vcardEmail: 'alex@example.com',
  vcardUrl: 'https://example.com',
  emailTo: 'hello@example.com',
  emailSubject: 'Quick note',
  emailBody: '',
  phoneNumber: '+1-555-0148',
  geoLat: '37.7749',
  geoLng: '-122.4194',
};

const DEFAULT_DESIGN: QrDesignConfig = {
  errorCorrection: 'M',
  sizePx: 1024,
  marginModules: 3,
  moduleShape: 'rounded',
  eyeShape: 'rounded',
  fgColor: '#0F172A',
  useGradient: false,
  fgGradientColor: '#2563EB',
  gradientAngle: 135,
  eyeColor: '#0F172A',
  bgColor: '#FFFFFF',
  transparentBg: false,
  logoDataUrl: null,
  logoSizePct: 20,
  logoPaddingPx: 8,
  showCaption: true,
  captionFormat: 'clean-url',
  captionText: '',
  captionSize: 'md',
};

function makeBuiltInEmblem(symbol: 'K' | 'diamond' | 'crosshair', color: string): string {
  const inner =
    symbol === 'K'
      ? `<text x="50" y="64" text-anchor="middle" font-family="sans-serif" font-weight="700" font-size="48" fill="white">K</text>`
      : symbol === 'diamond'
        ? `<polygon points="50,22 78,50 50,78 22,50" fill="none" stroke="white" stroke-width="8" />`
        : `<circle cx="50" cy="50" r="22" fill="none" stroke="white" stroke-width="7" /><circle cx="50" cy="50" r="7" fill="white" />`;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" rx="22" fill="${color}"/>${inner}</svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

export function QrGeneratorPage({
  initialLogoDataUrl,
  onClearInitialLogo,
  initialPayloadText,
  onClearInitialPayload,
  initialPreset,
  onClearInitialPreset,
  onSaveQr,
  onPublicLinkCreated,
  onOpenShortLinkSettings,
}: QrGeneratorPageProps) {
  const [payloadType, setPayloadType] = useState<QrPayloadType>('url');
  const [fields, setFields] = useState<QrPayloadFields>(DEFAULT_FIELDS);
  const [design, setDesign] = useState<QrDesignConfig>(DEFAULT_DESIGN);

  const [moduleCount, setModuleCount] = useState(0);
  const [qrVersion, setQrVersion] = useState(0);
  const [svgMarkup, setSvgMarkup] = useState('');
  const [renderError, setRenderError] = useState<string | null>(null);
  const [styleNotice, setStyleNotice] = useState<string | null>(null);
  const [isShortening, setIsShortening] = useState(false);
  const [shortenerMode, setShortenerMode] = useState<'dynamic' | 'public'>('dynamic');
  const [customSlug, setCustomSlug] = useState('');
  const [shortenInfo, setShortenInfo] = useState<{
    originalUrl: string;
    shortUrl: string;
    mode: 'dynamic' | 'public';
  } | null>(null);
  const [shortenError, setShortenError] = useState<string | null>(null);
  const [verifyResult, setVerifyResult] = useState<{
    ok: boolean;
    message: string;
  } | null>(null);
  const [copiedState, setCopiedState] = useState<'png' | 'payload' | 'saved' | null>(null);
  const [editingSavedQrId, setEditingSavedQrId] = useState<string | null>(null);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const logoInputRef = useRef<HTMLInputElement | null>(null);
  const urlInputRef = useRef<HTMLInputElement | null>(null);

  // Accept logo sent from Image Studio
  useEffect(() => {
    if (initialLogoDataUrl) {
      setDesign((prev) => ({
        ...prev,
        logoDataUrl: initialLogoDataUrl,
        errorCorrection: 'H',
      }));
      onClearInitialLogo?.();
    }
  }, [initialLogoDataUrl, onClearInitialLogo]);

  // Accept payload sent from QR Reader
  useEffect(() => {
    if (initialPayloadText) {
      if (/^https?:\/\//i.test(initialPayloadText.trim())) {
        setPayloadType('url');
        setFields((prev) => ({ ...prev, url: initialPayloadText.trim() }));
      } else {
        setPayloadType('text');
        setFields((prev) => ({ ...prev, text: initialPayloadText }));
      }
      onClearInitialPayload?.();
    }
  }, [initialPayloadText, onClearInitialPayload]);

  // Accept full style & format preset from Local Library
  useEffect(() => {
    if (!initialPreset) return;
    if (initialPreset.design) {
      setDesign(initialPreset.design);
    }
    if (initialPreset.clearUrlForReuse) {
      setEditingSavedQrId(null);
      setPayloadType('url');
      setFields((prev) => ({ ...prev, url: '' }));
      setStyleNotice('Style & format copied — enter your new URL below.');
      setTimeout(() => urlInputRef.current?.focus(), 60);
    } else if (initialPreset.payload !== undefined) {
      setEditingSavedQrId(initialPreset.id ?? null);
      const targetType = initialPreset.payloadType ?? 'url';
      if (targetType === 'url') {
        setPayloadType('url');
        setFields((prev) => ({ ...prev, url: initialPreset.payload || '' }));
      } else {
        setPayloadType('text');
        setFields((prev) => ({ ...prev, text: initialPreset.payload || '' }));
      }
      setStyleNotice(
        initialPreset.id
          ? 'Editing saved QR code — click Update to overwrite it in Library, or Save Copy to keep both.'
          : null
      );
    }
    onClearInitialPreset?.();
  }, [initialPreset, onClearInitialPreset]);

  // Automatically resolve short URLs (dynamic /r/slug or public short links) when pasted or loaded
  useEffect(() => {
    if (payloadType !== 'url') return;
    const trimmedUrl = fields.url.trim();
    if (!trimmedUrl || !isLikelyShortUrl(trimmedUrl)) {
      if (shortenInfo && shortenInfo.shortUrl !== trimmedUrl) {
        setShortenInfo(null);
      }
      return;
    }
    if (shortenInfo?.shortUrl === trimmedUrl) return;

    const savedOriginal = findSavedPublicOriginalUrl(trimmedUrl, loadPublicShortLinks());
    if (savedOriginal) {
      setShortenInfo({
        originalUrl: savedOriginal,
        shortUrl: trimmedUrl,
        mode: extractDynamicSlug(trimmedUrl) ? 'dynamic' : 'public',
      });
    }

    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const res = await fetch(`/api/resolve-url?url=${encodeURIComponent(trimmedUrl)}`, {
          signal: controller.signal,
        });
        if (!res.ok) return;
        const data = await res.json();
        if (controller.signal.aborted || !data?.ok || !data.destinationUrl) return;
        const isDynamic = Boolean(extractDynamicSlug(trimmedUrl)) || data.source === 'dynamic';
        if (data.destinationUrl !== trimmedUrl || isDynamic) {
          setShortenInfo({
            originalUrl: data.destinationUrl,
            shortUrl: trimmedUrl,
            mode: isDynamic ? 'dynamic' : 'public',
          });
        }
      } catch {
        // Ignore abort / offline lookup errors
      }
    }, 250);

    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [payloadType, fields.url, shortenInfo]);

  const payload = useMemo(() => buildQrPayload(payloadType, fields), [payloadType, fields]);

  const payloadBytes = useMemo(() => new TextEncoder().encode(payload).length, [payload]);

  const contrastRatio = useMemo(() => {
    if (design.transparentBg) return null;
    return getContrastRatio(design.fgColor, design.bgColor);
  }, [design.fgColor, design.bgColor, design.transparentBg]);

  useEffect(() => {
    let cancelled = false;
    const canvas = canvasRef.current;
    if (!canvas) return;

    renderQrToCanvasAndSvg(canvas, payload || ' ', design)
      .then((res) => {
        if (cancelled) return;
        setModuleCount(res.moduleCount);
        setQrVersion(res.version);
        setSvgMarkup(res.svgMarkup);
        setRenderError(null);

        // Automatically run fast local jsQR scannability check so users see issues before downloading
        const aspect = canvas.height / Math.max(1, canvas.width);
        const testW = Math.min(canvas.width, 512);
        const testH = Math.max(1, Math.round(testW * aspect));
        const testCanvas = document.createElement('canvas');
        testCanvas.width = testW;
        testCanvas.height = testH;
        const tCtx = testCanvas.getContext('2d', { willReadFrequently: true });
        if (tCtx) {
          if (design.transparentBg) {
            tCtx.fillStyle = '#FFFFFF';
            tCtx.fillRect(0, 0, testW, testH);
          }
          tCtx.imageSmoothingEnabled = false;
          tCtx.drawImage(canvas, 0, 0, testW, testH);
          const imgData = tCtx.getImageData(0, 0, testW, testH);
          const decoded = jsQR(imgData.data, testW, testH, { inversionAttempts: 'attemptBoth' });
          if (!decoded) {
            const cRatio = design.transparentBg ? null : getContrastRatio(design.fgColor, design.bgColor);
            const reason =
              cRatio !== null && cRatio < 4.5
                ? `Ink color contrast is too low (${cRatio.toFixed(1)}:1) for standard QR scanners.`
                : 'Standard QR scanners could not decode this combination.';
            setVerifyResult({
              ok: false,
              message: `${reason} Click Auto-Fix before downloading.`,
            });
          } else {
            setVerifyResult(null);
          }
        } else {
          setVerifyResult(null);
        }
      })
      .catch((err) => {
        if (cancelled) return;
        setRenderError(err instanceof Error ? err.message : 'Unable to encode QR payload.');
      });

    return () => {
      cancelled = true;
    };
  }, [payload, design]);

  const handleLogoUpload = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      setDesign((prev) => ({
        ...prev,
        logoDataUrl: String(reader.result ?? ''),
        errorCorrection: 'H',
      }));
    };
    reader.readAsDataURL(file);
  };

  const getDownloadBaseName = (): string => {
    const candidate =
      payloadType === 'url'
        ? fields.url.trim()
        : resolveQrCaptionText(payload, design).trim();

    if (candidate) {
      const cleaned = candidate
        .replace(/^https?:\/\//i, '')
        .replace(/[/.]/g, '')
        .replace(/[\\:*?"<>|\s]+/g, '-')
        .replace(/-+/g, '-')
        .replace(/^-|-$/g, '')
        .slice(0, 80);

      if (cleaned) {
        return cleaned;
      }
    }

    return `kroma-qr-${design.sizePx}px-${Date.now()}`;
  };

  const handleDownloadPng = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = `${getDownloadBaseName()}.png`;
    a.click();
  };

  const handleDownloadSvg = () => {
    if (!svgMarkup) return;
    const blob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${getDownloadBaseName()}.svg`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const handleCopyPng = async () => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    try {
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (blob && navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
        setCopiedState('png');
        setTimeout(() => setCopiedState(null), 1800);
      }
    } catch {
      setRenderError('Browser clipboard image copy is restricted in this context.');
    }
  };

  const handleCopyPayload = async () => {
    try {
      await navigator.clipboard.writeText(payload);
      setCopiedState('payload');
      setTimeout(() => setCopiedState(null), 1800);
    } catch {
      // Ignore
    }
  };

  const handleAutoFixScannability = () => {
    setDesign((prev) => {
      const whiteOnDark = getContrastRatio('#F8FAFC', prev.bgColor);
      const keepBgIsDark = !prev.transparentBg && whiteOnDark >= 7;
      const targetBg = keepBgIsDark ? prev.bgColor : '#FFFFFF';

      return {
        ...prev,
        fgColor: ensureContrastHex(prev.fgColor, targetBg, 6.5),
        fgGradientColor: ensureContrastHex(prev.fgGradientColor, targetBg, 6.5),
        eyeColor: ensureContrastHex(prev.eyeColor || prev.fgColor, targetBg, 6.5),
        bgColor: targetBg,
        transparentBg: false,
        marginModules: Math.max(prev.marginModules, 3),
        logoSizePct: prev.logoDataUrl ? Math.min(prev.logoSizePct, 20) : prev.logoSizePct,
        errorCorrection: prev.logoDataUrl ? 'H' : prev.errorCorrection === 'L' ? 'M' : prev.errorCorrection,
      };
    });
    setVerifyResult(null);
  };

  const handleVerifyScanLocally = () => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const tryDecodeAtSize = (targetWidth: number) => {
      const aspect = canvas.height / Math.max(1, canvas.width);
      const targetHeight = Math.round(targetWidth * aspect);
      const testCanvas = document.createElement('canvas');
      testCanvas.width = targetWidth;
      testCanvas.height = targetHeight;
      const tCtx = testCanvas.getContext('2d', { willReadFrequently: true });
      if (!tCtx) return null;

      if (design.transparentBg) {
        tCtx.fillStyle = '#FFFFFF';
        tCtx.fillRect(0, 0, targetWidth, targetHeight);
      }
      tCtx.imageSmoothingEnabled = false;
      tCtx.drawImage(canvas, 0, 0, targetWidth, targetHeight);

      const imgData = tCtx.getImageData(0, 0, targetWidth, targetHeight);
      return jsQR(imgData.data, targetWidth, targetHeight, {
        inversionAttempts: 'attemptBoth',
      });
    };

    const decoded =
      tryDecodeAtSize(canvas.width) ??
      (canvas.width > 720 ? tryDecodeAtSize(512) : null);

    if (decoded && decoded.data === (payload || ' ')) {
      setVerifyResult({
        ok: true,
        message: `Verified scannable (${decoded.data.length} chars matched).`,
      });
    } else if (decoded) {
      setVerifyResult({
        ok: true,
        message: `Decoded: ${decoded.data.slice(0, 48)}`,
      });
    } else {
      const reasons: string[] = [];
      if (contrastRatio !== null && contrastRatio < 4.5) {
        reasons.push(`contrast is only ${contrastRatio.toFixed(1)}:1`);
      }
      if (design.marginModules < 2) {
        reasons.push(`quiet margin is ${design.marginModules} modules`);
      }
      if (design.logoDataUrl && design.logoSizePct > 22) {
        reasons.push(`logo covers ${design.logoSizePct}%`);
      }
      const detail =
        reasons.length > 0
          ? `Detected issues: ${reasons.join(', ')}.`
          : 'Try increasing contrast, margin, or reducing logo size.';
      setVerifyResult({
        ok: false,
        message: `Scanner could not decode. ${detail}`,
      });
    }
  };

  const handleShortenUrl = async () => {
    const raw = fields.url.trim();
    if (!raw || isShortening) return;
    setIsShortening(true);
    setShortenError(null);

    try {
      if (shortenerMode === 'dynamic') {
        const res = await fetch('/api/short-links', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            targetUrl: raw,
            slug: customSlug.trim() || undefined,
          }),
        });
        const data = await res.json();
        if (!res.ok) {
          setShortenError(data?.message || 'Could not create dynamic short link.');
          return;
        }
        setShortenInfo({ originalUrl: raw, shortUrl: data.shortUrl, mode: 'dynamic' });
        updateField('url', data.shortUrl);
        return;
      }

      const res = await fetch('/api/shorten-url', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          url: raw,
          customSlug: customSlug.trim() || undefined,
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setShortenError(data?.message || 'Could not shorten URL.');
        return;
      }
      setShortenInfo({
        originalUrl: data.originalUrl,
        shortUrl: data.shortUrl,
        mode: 'public',
      });
      onPublicLinkCreated?.({
        id: `pub-${Date.now()}`,
        shortUrl: data.shortUrl,
        originalUrl: data.originalUrl,
        createdAt: new Date().toISOString(),
      });
      updateField('url', data.shortUrl);
    } catch {
      setShortenError(
        'Could not reach URL shortener service. Use the Destination Label under the QR locally instead.'
      );
    } finally {
      setIsShortening(false);
    }
  };

  const handleSaveToLibrary = (saveAsNew = false) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const aspect = canvas.height / Math.max(1, canvas.width);
    const previewCanvas = document.createElement('canvas');
    previewCanvas.width = 320;
    previewCanvas.height = Math.round(320 * aspect);
    const pCtx = previewCanvas.getContext('2d');
    if (pCtx) {
      pCtx.drawImage(canvas, 0, 0, previewCanvas.width, previewCanvas.height);
    }

    const nextId = !saveAsNew && editingSavedQrId ? editingSavedQrId : `qr-${Date.now()}`;
    onSaveQr({
      id: nextId,
      label: payload.slice(0, 48) || 'QR Code',
      payloadType,
      payload,
      previewDataUrl: previewCanvas.toDataURL('image/png'),
      design,
      createdAt: new Date().toISOString(),
    });
    setEditingSavedQrId(nextId);
    setCopiedState('saved');
    setTimeout(() => setCopiedState(null), 1800);
  };

  const updateField = <K extends keyof QrPayloadFields>(key: K, val: QrPayloadFields[K]) => {
    setFields((prev) => ({ ...prev, [key]: val }));
  };

  const updateDesign = <K extends keyof QrDesignConfig>(key: K, val: QrDesignConfig[K]) => {
    setDesign((prev) => ({ ...prev, [key]: val }));
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            QR Code Generator
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Full local control over payload structure, module geometry, finder eyes, error correction, contrast, and center emblems with PNG and SVG export.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              setEditingSavedQrId(null);
              setPayloadType('url');
              setFields((prev) => ({ ...prev, url: '' }));
              setCustomSlug('');
              setShortenInfo(null);
              setShortenError(null);
              setStyleNotice('Current style & format kept — enter a new URL below.');
              setTimeout(() => urlInputRef.current?.focus(), 40);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Copy className="w-3.5 h-3.5" />
            New URL (Keep Style)
          </button>

          <button
            type="button"
            onClick={() => {
              setEditingSavedQrId(null);
              setDesign(DEFAULT_DESIGN);
              setFields(DEFAULT_FIELDS);
              setPayloadType('url');
              setCustomSlug('');
              setShortenInfo(null);
              setShortenError(null);
              setStyleNotice(null);
            }}
            className="inline-flex items-center gap-2 px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            Reset Controls
          </button>
        </div>
      </div>

      {/* Main Split: Controls (7 cols) + Live Stage (5 cols) */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left Controls */}
        <div className="lg:col-span-7 space-y-6">
          {/* 1. Payload Type & Fields */}
          <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                01. Payload Data
              </h2>
              <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                {payloadBytes} bytes
              </span>
            </div>

            {styleNotice && (
              <div className="px-3.5 py-2 rounded-lg border border-blue-500/30 bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300 flex items-center justify-between gap-2">
                <span>{styleNotice}</span>
                <button
                  type="button"
                  onClick={() => setStyleNotice(null)}
                  className="text-[11px] font-medium hover:underline cursor-pointer"
                >
                  Dismiss
                </button>
              </div>
            )}

            <div className="flex flex-wrap gap-1.5 p-1 rounded-lg bg-slate-100 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800">
              {PAYLOAD_TYPES.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setPayloadType(t.id)}
                  className={`px-3 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                    payloadType === t.id
                      ? 'komas-brand-gradient text-white'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                  }`}
                >
                  {t.label}
                </button>
              ))}
            </div>

            {/* Dynamic Payload Form */}
            {payloadType === 'url' && (
              <div className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Target URL
                  </label>
                  <button
                    type="button"
                    disabled={isShortening || !fields.url.trim()}
                    onClick={handleShortenUrl}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 cursor-pointer"
                  >
                    {isShortening ? (
                      <Loader2 className="w-3 h-3 animate-spin" />
                    ) : (
                      <Link2 className="w-3 h-3" />
                    )}
                    {isShortening ? 'Shortening...' : 'Shorten URL'}
                  </button>
                </div>
                <input
                  ref={urlInputRef}
                  type="url"
                  value={fields.url}
                  onChange={(e) => {
                    updateField('url', e.target.value);
                    setShortenError(null);
                    if (shortenInfo && e.target.value !== shortenInfo.shortUrl) {
                      setShortenInfo(null);
                    }
                  }}
                  placeholder="https://example.com"
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
                <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                  <div className="flex flex-wrap items-center gap-2">
                    <div className="inline-flex rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden text-[11px]">
                      <button
                        type="button"
                        onClick={() => {
                          setShortenerMode('dynamic');
                          setShortenError(null);
                        }}
                        className={`px-2 py-1 font-medium cursor-pointer ${
                          shortenerMode === 'dynamic'
                            ? 'komas-brand-gradient text-white'
                            : 'bg-slate-50 dark:bg-[#060E17] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Dynamic (/r/slug · Editable &amp; Tracked)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setShortenerMode('public');
                          setShortenError(null);
                        }}
                        className={`px-2 py-1 font-medium cursor-pointer ${
                          shortenerMode === 'public'
                            ? 'komas-brand-gradient text-white'
                            : 'bg-slate-50 dark:bg-[#060E17] text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        Public (is.gd)
                      </button>
                    </div>

                    <div className="inline-flex items-center rounded-md border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-2.5 py-1 text-xs font-mono">
                      <span className="text-slate-400 select-none">
                        {shortenerMode === 'dynamic' ? '/r/' : 'is.gd/'}
                      </span>
                      <input
                        type="text"
                        value={customSlug}
                        onChange={(e) => {
                          setCustomSlug(e.target.value);
                          setShortenError(null);
                        }}
                        placeholder="custom_name"
                        aria-label="Custom short URL slug"
                        className="w-32 bg-transparent text-slate-900 dark:text-slate-100 placeholder:text-slate-400/70 focus:outline-none"
                      />
                    </div>
                  </div>

                  {onOpenShortLinkSettings && (
                    <button
                      type="button"
                      onClick={onOpenShortLinkSettings}
                      className="text-[11px] font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer"
                    >
                      Manage &amp; Track Clicks in Settings →
                    </button>
                  )}
                </div>
                {shortenError && (
                  <p className="text-xs text-amber-600 dark:text-amber-400">{shortenError}</p>
                )}
                {shortenInfo && (
                  <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 px-3 py-2 space-y-1 text-[11px]">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="font-medium text-slate-700 dark:text-slate-200 truncate max-w-md" title={shortenInfo.originalUrl}>
                        Actual destination: <span className="font-mono text-blue-600 dark:text-blue-400">{shortenInfo.originalUrl}</span>
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          updateField('url', shortenInfo.originalUrl);
                          setShortenInfo(null);
                        }}
                        className="text-blue-600 dark:text-blue-400 hover:underline shrink-0 font-medium cursor-pointer"
                      >
                        Restore original
                      </button>
                    </div>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">
                      The QR code encodes the short link above so scans can redirect to this destination.
                    </p>
                  </div>
                )}
              </div>
            )}

            {payloadType === 'text' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Text or JSON Content
                </label>
                <textarea
                  rows={4}
                  value={fields.text}
                  onChange={(e) => updateField('text', e.target.value)}
                  placeholder="Enter any plain text, code, or structured string..."
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3.5 py-2.5 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            {payloadType === 'wifi' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Network Name (SSID)
                  </label>
                  <input
                    type="text"
                    value={fields.wifiSsid}
                    onChange={(e) => updateField('wifiSsid', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Security Type
                  </label>
                  <select
                    value={fields.wifiEncryption}
                    onChange={(e) =>
                      updateField(
                        'wifiEncryption',
                        e.target.value as QrPayloadFields['wifiEncryption']
                      )
                    }
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    <option value="WPA">WPA / WPA2 / WPA3</option>
                    <option value="WEP">WEP</option>
                    <option value="nopass">Open (No Password)</option>
                  </select>
                </div>
                {fields.wifiEncryption !== 'nopass' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Password
                    </label>
                    <input
                      type="text"
                      value={fields.wifiPassword}
                      onChange={(e) => updateField('wifiPassword', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                )}
                <div className="flex items-end pb-2">
                  <label className="inline-flex items-center gap-2 text-sm text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={fields.wifiHidden}
                      onChange={(e) => updateField('wifiHidden', e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                    />
                    Hidden SSID
                  </label>
                </div>
              </div>
            )}

            {payloadType === 'vcard' && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    First Name
                  </label>
                  <input
                    type="text"
                    value={fields.vcardFirstName}
                    onChange={(e) => updateField('vcardFirstName', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Last Name
                  </label>
                  <input
                    type="text"
                    value={fields.vcardLastName}
                    onChange={(e) => updateField('vcardLastName', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Organization
                  </label>
                  <input
                    type="text"
                    value={fields.vcardOrg}
                    onChange={(e) => updateField('vcardOrg', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Phone
                  </label>
                  <input
                    type="tel"
                    value={fields.vcardPhone}
                    onChange={(e) => updateField('vcardPhone', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Email
                  </label>
                  <input
                    type="email"
                    value={fields.vcardEmail}
                    onChange={(e) => updateField('vcardEmail', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Website
                  </label>
                  <input
                    type="url"
                    value={fields.vcardUrl}
                    onChange={(e) => updateField('vcardUrl', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            {payloadType === 'email' && (
              <div className="space-y-3">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Recipient Email
                    </label>
                    <input
                      type="email"
                      value={fields.emailTo}
                      onChange={(e) => updateField('emailTo', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Subject
                    </label>
                    <input
                      type="text"
                      value={fields.emailSubject}
                      onChange={(e) => updateField('emailSubject', e.target.value)}
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Body
                  </label>
                  <textarea
                    rows={2}
                    value={fields.emailBody}
                    onChange={(e) => updateField('emailBody', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}

            {payloadType === 'phone' && (
              <div className="space-y-1.5">
                <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Phone Number
                </label>
                <input
                  type="tel"
                  value={fields.phoneNumber}
                  onChange={(e) => updateField('phoneNumber', e.target.value)}
                  className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3.5 py-2.5 text-sm font-mono text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                />
              </div>
            )}

            {payloadType === 'geo' && (
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Latitude
                  </label>
                  <input
                    type="text"
                    value={fields.geoLat}
                    onChange={(e) => updateField('geoLat', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
                <div className="space-y-1.5">
                  <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Longitude
                  </label>
                  <input
                    type="text"
                    value={fields.geoLng}
                    onChange={(e) => updateField('geoLng', e.target.value)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm font-mono tabular-nums text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  />
                </div>
              </div>
            )}
          </section>

          {/* 2. Geometry & Error Correction */}
          <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-5">
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              02. Matrix Geometry &amp; Precision
            </h2>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                  Data Module Shape
                </span>
                <div className="grid grid-cols-2 gap-2">
                  {MODULE_SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => updateDesign('moduleShape', s.id)}
                      className={`py-2 px-3 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        design.moduleShape === s.id
                          ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                  Finder Eye Style
                </span>
                <div className="grid grid-cols-3 gap-2">
                  {EYE_SHAPES.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => updateDesign('eyeShape', s.id)}
                      className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        design.eyeShape === s.id
                          ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
              </div>
            </div>

            {/* ECC & Resolution */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5 pt-2">
              <div className="space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Error Correction
                  </span>
                  {design.logoDataUrl && (
                    <span className="text-[11px] text-blue-600 dark:text-blue-400">
                      Locked H for logo
                    </span>
                  )}
                </div>
                <div className="grid grid-cols-4 gap-1.5">
                  {ECC_OPTIONS.map((opt) => {
                    const effective = design.logoDataUrl ? 'H' : design.errorCorrection;
                    const active = effective === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        disabled={Boolean(design.logoDataUrl) && opt.id !== 'H'}
                        onClick={() => updateDesign('errorCorrection', opt.id)}
                        className={`py-2 px-1.5 rounded-lg border text-center transition-colors cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed ${
                          active
                            ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                            : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <div className="text-xs font-semibold font-mono">{opt.label}</div>
                        <div className="text-[10px] font-mono tabular-nums opacity-80">
                          {opt.pct}
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Export Size
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {design.sizePx} × {design.sizePx} px
                    </span>
                  </div>
                  <input
                    type="range"
                    min={256}
                    max={2048}
                    step={256}
                    value={design.sizePx}
                    onChange={(e) => updateDesign('sizePx', Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>

                <div className="space-y-1">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Quiet Zone Margin
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {design.marginModules} modules
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={10}
                    step={1}
                    value={design.marginModules}
                    onChange={(e) => updateDesign('marginModules', Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer"
                  />
                </div>
              </div>
            </div>
          </section>

          {/* 3. Colors & Center Logo */}
          <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                03. Color &amp; Center Emblem
              </h2>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setDesign((prev) => ({
                      ...prev,
                      fgColor: prev.bgColor,
                      bgColor: prev.fgColor,
                      eyeColor: prev.bgColor,
                      transparentBg: false,
                    }))
                  }
                  title="Swap foreground and background colors"
                  className="px-2 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1 cursor-pointer"
                >
                  <ArrowLeftRight className="w-3 h-3" />
                  Swap
                </button>
                {COLOR_PRESETS.map((preset) => (
                  <button
                    key={preset.name}
                    type="button"
                    title={preset.name}
                    onClick={() =>
                      setDesign((prev) => ({
                        ...prev,
                        fgColor: preset.fg,
                        fgGradientColor: preset.grad,
                        eyeColor: preset.eye,
                        bgColor: preset.bg,
                        transparentBg: false,
                      }))
                    }
                    className="w-6 h-6 rounded-md border border-slate-300 dark:border-slate-700 overflow-hidden flex cursor-pointer"
                  >
                    <span className="w-1/2 h-full" style={{ backgroundColor: preset.fg }} />
                    <span className="w-1/2 h-full" style={{ backgroundColor: preset.bg }} />
                  </button>
                ))}
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Foreground
                </span>
                <div className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]">
                  <input
                    type="color"
                    value={design.fgColor}
                    onChange={(e) => {
                      const val = e.target.value;
                      setDesign((prev) => ({
                        ...prev,
                        fgColor: val,
                        eyeColor: prev.eyeColor === prev.fgColor ? val : prev.eyeColor,
                      }));
                    }}
                    className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <input
                    type="text"
                    value={design.fgColor}
                    onChange={(e) => updateDesign('fgColor', e.target.value)}
                    className="w-full bg-transparent text-xs font-mono uppercase text-slate-800 dark:text-slate-200 focus:outline-none"
                  />
                </div>
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Finder Eye Color
                </span>
                <div className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]">
                  <input
                    type="color"
                    value={design.eyeColor}
                    onChange={(e) => updateDesign('eyeColor', e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                  />
                  <input
                    type="text"
                    value={design.eyeColor}
                    onChange={(e) => updateDesign('eyeColor', e.target.value)}
                    className="w-full bg-transparent text-xs font-mono uppercase text-slate-800 dark:text-slate-200 focus:outline-none"
                  />
                </div>
              </label>

              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Background
                </span>
                <div className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]">
                  <input
                    type="color"
                    disabled={design.transparentBg}
                    value={design.bgColor}
                    onChange={(e) => updateDesign('bgColor', e.target.value)}
                    className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent disabled:opacity-40"
                  />
                  <input
                    type="text"
                    disabled={design.transparentBg}
                    value={design.transparentBg ? 'TRANSPARENT' : design.bgColor}
                    onChange={(e) => updateDesign('bgColor', e.target.value)}
                    className="w-full bg-transparent text-xs font-mono uppercase text-slate-800 dark:text-slate-200 focus:outline-none disabled:opacity-50"
                  />
                </div>
              </label>
            </div>

            <div className="flex flex-wrap items-center gap-6 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.useGradient}
                  onChange={(e) => updateDesign('useGradient', e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                Linear Gradient Foreground
              </label>

              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-300 cursor-pointer">
                <input
                  type="checkbox"
                  checked={design.transparentBg}
                  onChange={(e) => updateDesign('transparentBg', e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                Transparent Background
              </label>
            </div>

            {design.useGradient && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <label className="space-y-1.5 block">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                    Gradient End Color
                  </span>
                  <div className="flex items-center gap-2 p-1.5 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]">
                    <input
                      type="color"
                      value={design.fgGradientColor}
                      onChange={(e) => updateDesign('fgGradientColor', e.target.value)}
                      className="w-8 h-8 rounded cursor-pointer border-0 bg-transparent"
                    />
                    <input
                      type="text"
                      value={design.fgGradientColor}
                      onChange={(e) => updateDesign('fgGradientColor', e.target.value)}
                      className="w-full bg-transparent text-xs font-mono uppercase text-slate-800 dark:text-slate-200 focus:outline-none"
                    />
                  </div>
                </label>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-slate-700 dark:text-slate-300">
                      Gradient Angle
                    </span>
                    <span className="font-mono tabular-nums text-slate-500">
                      {design.gradientAngle}°
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={360}
                    step={15}
                    value={design.gradientAngle}
                    onChange={(e) => updateDesign('gradientAngle', Number(e.target.value))}
                    className="w-full accent-blue-600 cursor-pointer mt-2"
                  />
                </div>
              </div>
            )}

            {/* Center Logo Overlay */}
            <div className="pt-4 border-t border-slate-200 dark:border-slate-800 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300">
                  Center Logo / Emblem
                </span>
                <div className="flex items-center gap-2">
                  <input
                    ref={logoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleLogoUpload(f);
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={() =>
                      setDesign((prev) => ({
                        ...prev,
                        logoDataUrl: '/assets/aistudio/KomasPutra-300_db39d4ae.png',
                        errorCorrection: 'H',
                      }))
                    }
                    className="px-2.5 py-1 text-xs font-medium rounded-md border border-emerald-500/40 bg-emerald-500/10 text-[#008744] dark:text-emerald-300 hover:bg-emerald-500/20 cursor-pointer"
                  >
                    Komas Logo
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDesign((prev) => ({
                        ...prev,
                        logoDataUrl: makeBuiltInEmblem('K', prev.fgColor),
                        errorCorrection: 'H',
                      }))
                    }
                    className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Monogram K
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setDesign((prev) => ({
                        ...prev,
                        logoDataUrl: makeBuiltInEmblem('diamond', prev.fgColor),
                        errorCorrection: 'H',
                      }))
                    }
                    className="px-2.5 py-1 text-xs rounded-md border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                  >
                    Diamond
                  </button>
                  <button
                    type="button"
                    onClick={() => logoInputRef.current?.click()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 cursor-pointer"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    Upload Logo
                  </button>
                  {design.logoDataUrl && (
                    <button
                      type="button"
                      onClick={() => updateDesign('logoDataUrl', null)}
                      aria-label="Remove logo"
                      className="p-1 text-red-600 dark:text-red-400 hover:bg-red-500/10 rounded cursor-pointer"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>
              </div>

              {design.logoDataUrl && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Logo Scale</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {design.logoSizePct}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={12}
                      max={30}
                      step={1}
                      value={design.logoSizePct}
                      onChange={(e) => updateDesign('logoSizePct', Number(e.target.value))}
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Halo Padding</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {design.logoPaddingPx} px
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={20}
                      step={2}
                      value={design.logoPaddingPx}
                      onChange={(e) => updateDesign('logoPaddingPx', Number(e.target.value))}
                      className="w-full accent-blue-600 cursor-pointer"
                    />
                  </div>
                </div>
              )}
            </div>
          </section>

          {/* 4. Destination Label Under QR */}
          <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="space-y-0.5">
                <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                  04. Destination Label Under QR
                </h2>
                <p className="text-xs text-slate-500 dark:text-slate-400">
                  Print the URL or readable destination directly below the QR code in PNG &amp; SVG exports.
                </p>
              </div>
              <label className="inline-flex items-center gap-2 text-xs font-medium text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={Boolean(design.showCaption)}
                  onChange={(e) => updateDesign('showCaption', e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                Show Label
              </label>
            </div>

            {design.showCaption && (
              <div className="space-y-4 pt-2 border-t border-slate-200 dark:border-slate-800">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                      Label Format
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'clean-url', label: 'Short URL' },
                          { id: 'full-payload', label: 'Full Text' },
                          { id: 'custom', label: 'Custom' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateDesign('captionFormat', opt.id)}
                          className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            (design.captionFormat ?? 'clean-url') === opt.id
                              ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                      Text Size
                    </span>
                    <div className="grid grid-cols-3 gap-1.5">
                      {(
                        [
                          { id: 'sm', label: 'Small' },
                          { id: 'md', label: 'Medium' },
                          { id: 'lg', label: 'Large' },
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => updateDesign('captionSize', opt.id)}
                          className={`py-2 px-2 text-xs font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                            (design.captionSize ?? 'md') === opt.id
                              ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                              : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {(design.captionFormat ?? 'clean-url') === 'custom' ? (
                  <div className="space-y-1.5">
                    <label className="text-xs font-medium text-slate-700 dark:text-slate-300">
                      Custom Bottom Text
                    </label>
                    <input
                      type="text"
                      value={design.captionText ?? ''}
                      onChange={(e) => updateDesign('captionText', e.target.value)}
                      placeholder="e.g. mybrand.com/menu · Scan to view"
                      className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3.5 py-2 text-sm text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                    />
                  </div>
                ) : (
                  <div className="px-3 py-2 rounded-lg bg-slate-50 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 flex items-center justify-between gap-2">
                    <span>Displayed below QR:</span>
                    <span className="font-mono text-slate-900 dark:text-slate-100 truncate">
                      {resolveQrCaptionText(payload, design) || '(Empty)'}
                    </span>
                  </div>
                )}
              </div>
            )}
          </section>
        </div>

        {/* Right Sticky Preview & Diagnostics */}
        <div className="lg:col-span-5 lg:sticky lg:top-24 space-y-5">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden">
            {/* Top Diagnostic Strip */}
            <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs font-mono tabular-nums text-slate-600 dark:text-slate-400">
                <span>v{qrVersion || '-'}</span>
                <span aria-hidden="true">·</span>
                <span>
                  {moduleCount}×{moduleCount} modules
                </span>
                <span aria-hidden="true">·</span>
                <span>{design.sizePx}px</span>
              </div>

              <button
                type="button"
                onClick={handleVerifyScanLocally}
                className="inline-flex items-center gap-1.5 px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <ScanSearch className="w-3.5 h-3.5" />
                Test Scan
              </button>
            </div>

            {/* Canvas Stage */}
            <div
              className="p-8 flex items-center justify-center bg-slate-100 dark:bg-[#060E17]"
              style={
                design.transparentBg
                  ? {
                      backgroundImage:
                        'linear-gradient(45deg, rgba(148,163,184,0.16) 25%, transparent 25%), linear-gradient(-45deg, rgba(148,163,184,0.16) 25%, transparent 25%), linear-gradient(45deg, transparent 75%, rgba(148,163,184,0.16) 75%), linear-gradient(-45deg, transparent 75%, rgba(148,163,184,0.16) 75%)',
                      backgroundSize: '20px 20px',
                      backgroundPosition: '0 0, 0 10px, 10px -10px, -10px 0px',
                    }
                  : undefined
              }
            >
              <canvas
                ref={canvasRef}
                className="w-full max-w-[320px] h-auto rounded-lg shadow-sm"
              />
            </div>

            {/* Contrast & Verification Readout */}
            <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 space-y-2.5">
              {contrastRatio !== null && (
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">
                    Foreground Contrast
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`inline-flex items-center gap-1.5 font-mono tabular-nums font-medium ${
                        contrastRatio >= 4.5
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      {contrastRatio >= 4.5 ? (
                        <ShieldCheck className="w-3.5 h-3.5" />
                      ) : (
                        <AlertTriangle className="w-3.5 h-3.5" />
                      )}
                      {contrastRatio.toFixed(1)}:1 {contrastRatio >= 4.5 ? 'Optimal' : 'Low Contrast'}
                    </span>
                    {contrastRatio < 4.5 && (
                      <button
                        type="button"
                        onClick={handleAutoFixScannability}
                        className="px-2 py-0.5 text-[11px] font-semibold rounded bg-amber-500/15 hover:bg-amber-500/25 text-amber-700 dark:text-amber-300 transition-colors cursor-pointer"
                      >
                        Fix
                      </button>
                    )}
                  </div>
                </div>
              )}

              {verifyResult && (
                <div
                  className={`p-2.5 rounded-lg text-xs flex items-start justify-between gap-2 ${
                    verifyResult.ok
                      ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20'
                      : 'bg-amber-500/10 text-amber-700 dark:text-amber-300 border border-amber-500/20'
                  }`}
                >
                  <div className="flex items-start gap-2">
                    {verifyResult.ok ? (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{verifyResult.message}</span>
                  </div>
                  {!verifyResult.ok && (
                    <button
                      type="button"
                      onClick={handleAutoFixScannability}
                      className="px-2.5 py-1 text-[11px] font-semibold rounded-md bg-amber-600 hover:bg-amber-700 text-white inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" />
                      Auto-Fix
                    </button>
                  )}
                </div>
              )}

              {renderError && (
                <p className="text-xs text-red-600 dark:text-red-400">{renderError}</p>
              )}

              {/* Export Actions */}
              <div className="grid grid-cols-2 gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={handleDownloadPng}
                  className="py-2.5 px-3 rounded-lg komas-brand-gradient hover:brightness-110 text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-all cursor-pointer shadow-sm ring-1 ring-amber-400/30"
                >
                  <Download className="w-3.5 h-3.5" />
                  Download PNG
                </button>
                <button
                  type="button"
                  onClick={handleDownloadSvg}
                  className="py-2.5 px-3 rounded-lg bg-slate-900 dark:bg-slate-100 hover:bg-slate-800 dark:hover:bg-white text-white dark:text-slate-950 text-xs font-semibold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  <FileCode2 className="w-3.5 h-3.5" />
                  Download SVG
                </button>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={handleCopyPng}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedState === 'png' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedState === 'png' ? 'Copied' : 'Copy PNG'}
                </button>
                <button
                  type="button"
                  onClick={handleCopyPayload}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedState === 'payload' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <Copy className="w-3.5 h-3.5" />
                  )}
                  {copiedState === 'payload' ? 'Copied' : 'Copy Data'}
                </button>
                <button
                  type="button"
                  onClick={() => handleSaveToLibrary(false)}
                  className="py-2 px-2 rounded-lg border border-slate-200 dark:border-slate-700 text-xs font-medium text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer"
                >
                  {copiedState === 'saved' ? (
                    <Check className="w-3.5 h-3.5 text-emerald-500" />
                  ) : (
                    <BookmarkPlus className="w-3.5 h-3.5" />
                  )}
                  {copiedState === 'saved'
                    ? 'Saved'
                    : editingSavedQrId
                      ? 'Update'
                      : 'Save'}
                </button>
              </div>
              {editingSavedQrId && (
                <button
                  type="button"
                  onClick={() => handleSaveToLibrary(true)}
                  className="w-full py-1.5 px-2 rounded-lg border border-dashed border-slate-300 dark:border-slate-700 text-[11px] font-medium text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors cursor-pointer"
                >
                  Save as New Copy in Library
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
