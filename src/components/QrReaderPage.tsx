import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import jsQR, { type QRCode as JsQrCode } from 'jsqr';
import {
  Camera,
  CameraOff,
  Check,
  ClipboardPaste,
  Copy,
  Download,
  ExternalLink,
  Flashlight,
  FlipHorizontal2,
  Link2,
  Loader2,
  Pause,
  Play,
  QrCode,
  RotateCw,
  SlidersHorizontal,
  Upload,
  Volume2,
  VolumeX,
  Wand2,
  AlertCircle,
} from 'lucide-react';
import type { DecodedQrRecord } from '../types/studio';
import { parseDecodedPayload } from '../utils/qrRenderer';
import { findSavedPublicOriginalUrl, isLikelyShortUrl } from '../utils/shortUrlLogic';
import { loadPublicShortLinks } from '../utils/storage';

interface QrReaderPageProps {
  recentScans: DecodedQrRecord[];
  onScanDecoded: (record: DecodedQrRecord) => void;
  onEditInGenerator: (payload: string) => void;
}

type ReaderTab = 'camera' | 'image';
type InversionMode = 'attemptBoth' | 'dontInvert' | 'onlyInvert';

interface ImageAdjustments {
  rotation: 0 | 90 | 180 | 270;
  invert: boolean;
  contrast: number;
  brightness: number;
  thresholdEnabled: boolean;
  thresholdValue: number;
}

const DEFAULT_ADJUSTMENTS: ImageAdjustments = {
  rotation: 0,
  invert: false,
  contrast: 100,
  brightness: 100,
  thresholdEnabled: false,
  thresholdValue: 128,
};

function playSuccessBeep() {
  try {
    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.08);
    gain.gain.setValueAtTime(0.08, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.14);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.15);
  } catch {
    // Ignore audio context restrictions
  }
}

function drawBoundingPolygon(
  ctx: CanvasRenderingContext2D,
  loc: JsQrCode['location'],
  offsetX = 0,
  offsetY = 0
) {
  ctx.save();
  ctx.strokeStyle = '#22C55E';
  ctx.lineWidth = 4;
  ctx.lineJoin = 'round';
  ctx.beginPath();
  ctx.moveTo(loc.topLeftCorner.x + offsetX, loc.topLeftCorner.y + offsetY);
  ctx.lineTo(loc.topRightCorner.x + offsetX, loc.topRightCorner.y + offsetY);
  ctx.lineTo(loc.bottomRightCorner.x + offsetX, loc.bottomRightCorner.y + offsetY);
  ctx.lineTo(loc.bottomLeftCorner.x + offsetX, loc.bottomLeftCorner.y + offsetY);
  ctx.closePath();
  ctx.stroke();
  ctx.restore();
}

function scaleJsQrResult(res: JsQrCode, padPx: number, scale: number): JsQrCode {
  const mapPt = (pt: { x: number; y: number }) => ({
    x: (pt.x - padPx) / scale,
    y: (pt.y - padPx) / scale,
  });
  const loc = res.location;
  return {
    ...res,
    location: {
      topRightCorner: mapPt(loc.topRightCorner),
      topLeftCorner: mapPt(loc.topLeftCorner),
      bottomRightCorner: mapPt(loc.bottomRightCorner),
      bottomLeftCorner: mapPt(loc.bottomLeftCorner),
      topRightFinderPattern: mapPt(loc.topRightFinderPattern),
      topLeftFinderPattern: mapPt(loc.topLeftFinderPattern),
      bottomLeftFinderPattern: mapPt(loc.bottomLeftFinderPattern),
      bottomRightAlignmentPattern: loc.bottomRightAlignmentPattern
        ? mapPt(loc.bottomRightAlignmentPattern)
        : undefined,
    },
  };
}

function tryDilateAndPadDecode(
  rgba: Uint8ClampedArray,
  w: number,
  h: number,
  targetW: number,
  radiusPx: number,
  padPx: number,
  darkBg: boolean
): JsQrCode | null {
  const scale = Math.min(1, targetW / Math.max(1, w, h));
  const sw = Math.max(1, Math.round(w * scale));
  const sh = Math.max(1, Math.round(h * scale));
  const ow = sw + padPx * 2;
  const oh = sh + padPx * 2;
  const out = new Uint8ClampedArray(ow * oh * 4);
  const bgVal = darkBg ? 0 : 255;
  const fgVal = darkBg ? 255 : 0;
  out.fill(255);
  if (darkBg) {
    for (let i = 0; i < out.length; i += 4) {
      out[i] = 0;
      out[i + 1] = 0;
      out[i + 2] = 0;
    }
  }

  const step = radiusPx > 3 ? 2 : 1;
  for (let y = 0; y < sh; y++) {
    const cy = Math.floor((y + 0.5) / scale);
    for (let x = 0; x < sw; x++) {
      const cx = Math.floor((x + 0.5) / scale);
      let hitFg = false;
      for (let dy = -radiusPx; dy <= radiusPx && !hitFg; dy += step) {
        const sy = Math.max(0, Math.min(h - 1, cy + dy));
        const rowOff = sy * w;
        for (let dx = -radiusPx; dx <= radiusPx; dx += step) {
          const sx = Math.max(0, Math.min(w - 1, cx + dx));
          const idx = (rowOff + sx) * 4;
          const lum = 0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2];
          if (darkBg ? lum > 135 : lum < 175) {
            hitFg = true;
            break;
          }
        }
      }
      const v = hitFg ? fgVal : bgVal;
      const di = ((y + padPx) * ow + (x + padPx)) * 4;
      out[di] = v;
      out[di + 1] = v;
      out[di + 2] = v;
      out[di + 3] = 255;
    }
  }

  const found = jsQR(out, ow, oh, { inversionAttempts: 'attemptBoth' });
  return found ? scaleJsQrResult(found, padPx, scale) : null;
}

function decodeWithColorFallbacks(
  source: Uint8ClampedArray,
  width: number,
  height: number,
  allowColorBoost = true
): { result: JsQrCode; mode: string } | null {
  const direct = jsQR(source, width, height, { inversionAttempts: 'attemptBoth' });
  if (direct) return { result: direct, mode: 'Standard' };

  // Estimate background color from outer 4 corners
  const samplePixel = (x: number, y: number) => {
    const idx = (y * width + x) * 4;
    return [source[idx], source[idx + 1], source[idx + 2]];
  };
  const corners = [
    samplePixel(2, 2),
    samplePixel(Math.max(0, width - 3), 2),
    samplePixel(2, Math.max(0, height - 3)),
    samplePixel(Math.max(0, width - 3), Math.max(0, height - 3)),
  ];
  const bgR = Math.round(corners.reduce((s, c) => s + c[0], 0) / 4);
  const bgG = Math.round(corners.reduce((s, c) => s + c[1], 0) / 4);
  const bgB = Math.round(corners.reduce((s, c) => s + c[2], 0) / 4);
  const darkBg = 0.299 * bgR + 0.587 * bgG + 0.114 * bgB < 100;

  // Quiet-zone padding + dot/diamond gap closing (handles black dots, diamonds, & tight crops)
  for (const radius of [1, 4, 6]) {
    const gapFixed = tryDilateAndPadDecode(source, width, height, 420, radius, 28, darkBg);
    if (gapFixed) {
      return {
        result: gapFixed,
        mode: radius === 1 ? 'Quiet-Zone Pad' : 'Dot-Gap Boost',
      };
    }
  }

  if (!allowColorBoost) return null;

  const out = new Uint8ClampedArray(source.length);

  // 1. Background RGB Color-Distance isolation (+ dot-gap fallback for bright colored dots/diamonds)
  for (const distCutoff of [55, 85, 115]) {
    for (let i = 0; i < source.length; i += 4) {
      const dr = source[i] - bgR;
      const dg = source[i + 1] - bgG;
      const db = source[i + 2] - bgB;
      const dist = Math.sqrt(dr * dr + dg * dg + db * db);
      const v = dist > distCutoff ? 0 : 255;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
    const found = jsQR(out, width, height, { inversionAttempts: 'attemptBoth' });
    if (found) return { result: found, mode: 'Color-Ink Distance' };

    const foundDilated = tryDilateAndPadDecode(out, width, height, 420, 4, 28, false);
    if (foundDilated) return { result: foundDilated, mode: 'Color-Ink + Dot-Gap Boost' };
  }

  // 2. Darkest RGB channel isolation (handles bright green/cyan/yellow on white)
  for (const cutoff of [140, 185]) {
    for (let i = 0; i < source.length; i += 4) {
      const minCh = Math.min(source[i], source[i + 1], source[i + 2]);
      const v = minCh >= cutoff ? 255 : 0;
      out[i] = v;
      out[i + 1] = v;
      out[i + 2] = v;
      out[i + 3] = 255;
    }
    const found = jsQR(out, width, height, { inversionAttempts: 'attemptBoth' });
    if (found) return { result: found, mode: 'Darkest-Channel Boost' };
  }

  // 3. Individual R / G / B channel grayscale passes
  for (const chIdx of [0, 1, 2]) {
    for (let i = 0; i < source.length; i += 4) {
      const val = source[i + chIdx];
      out[i] = val;
      out[i + 1] = val;
      out[i + 2] = val;
      out[i + 3] = 255;
    }
    const found = jsQR(out, width, height, { inversionAttempts: 'attemptBoth' });
    if (found) return { result: found, mode: 'Channel Separation' };
  }

  return null;
}

export function QrReaderPage({
  recentScans,
  onScanDecoded,
  onEditInGenerator,
}: QrReaderPageProps) {
  const [tab, setTab] = useState<ReaderTab>('image');

  // Camera state
  const [devices, setDevices] = useState<MediaDeviceInfo[]>([]);
  const [selectedDeviceId, setSelectedDeviceId] = useState<string>('');
  const [cameraActive, setCameraActive] = useState(false);
  const [cameraPaused, setCameraPaused] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [mirrorFeed, setMirrorFeed] = useState(false);
  const [torchSupported, setTorchSupported] = useState(false);
  const [torchOn, setTorchOn] = useState(false);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pauseOnDecode, setPauseOnDecode] = useState(true);
  const [centerCropOnly, setCenterCropOnly] = useState(false);
  const [inversionMode, setInversionMode] = useState<InversionMode>('attemptBoth');

  // Image file decoder state
  const [loadedImageEl, setLoadedImageEl] = useState<HTMLImageElement | null>(null);
  const [loadedFileName, setLoadedFileName] = useState<string>('');
  const [adjustments, setAdjustments] = useState<ImageAdjustments>(DEFAULT_ADJUSTMENTS);
  const [imageScanStatus, setImageScanStatus] = useState<string | null>(null);
  const [isDragging, setIsDragging] = useState(false);

  // Decoded output state
  const [decodedText, setDecodedText] = useState<string>('');
  const [decodedSource, setDecodedSource] = useState<DecodedQrRecord['source']>('file');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [resolvingUrl, setResolvingUrl] = useState(false);
  const [resolvedUrlInfo, setResolvedUrlInfo] = useState<{
    shortUrl: string;
    destinationUrl: string;
    source: 'dynamic' | 'redirect' | 'direct' | 'local-history';
    slug?: string;
    active?: boolean;
    totalClicks?: number;
    hops?: number;
    error?: string;
  } | null>(null);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const overlayCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const workCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const imageCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const lastDecodedRef = useRef<{ text: string; time: number }>({ text: '', time: 0 });
  const resolveAbortRef = useRef<AbortController | null>(null);

  const parsedPayload = useMemo(
    () => (decodedText ? parseDecodedPayload(decodedText) : null),
    [decodedText]
  );

  const resolveDestinationUrl = useCallback(async (targetUrl: string) => {
    const clean = targetUrl.trim();
    if (!clean) return;
    resolveAbortRef.current?.abort();
    const ctrl = new AbortController();
    resolveAbortRef.current = ctrl;

    const localOrig = findSavedPublicOriginalUrl(clean, loadPublicShortLinks());
    if (localOrig) {
      setResolvedUrlInfo({
        shortUrl: clean,
        destinationUrl: localOrig,
        source: 'local-history',
      });
    } else {
      setResolvedUrlInfo(null);
    }

    setResolvingUrl(true);
    try {
      const res = await fetch(`/api/resolve-url?url=${encodeURIComponent(clean)}`, {
        signal: ctrl.signal,
      });
      const data = (await res.json().catch(() => null)) as {
        ok?: boolean;
        destinationUrl?: string;
        source?: 'dynamic' | 'redirect' | 'direct';
        slug?: string;
        active?: boolean;
        totalClicks?: number;
        hops?: number;
        message?: string;
      } | null;
      if (ctrl.signal.aborted) return;

      if (res.ok && data?.ok && data.destinationUrl) {
        setResolvedUrlInfo({
          shortUrl: clean,
          destinationUrl: data.destinationUrl,
          source: data.source || 'redirect',
          slug: data.slug,
          active: data.active,
          totalClicks: data.totalClicks,
          hops: data.hops,
        });
      } else if (!localOrig) {
        setResolvedUrlInfo({
          shortUrl: clean,
          destinationUrl: clean,
          source: 'direct',
          error: data?.message || 'Could not resolve destination URL.',
        });
      }
    } catch (err) {
      if ((err as Error)?.name === 'AbortError') return;
      if (!localOrig) {
        setResolvedUrlInfo({
          shortUrl: clean,
          destinationUrl: clean,
          source: 'direct',
          error: 'Could not reach server to resolve destination URL.',
        });
      }
    } finally {
      if (!ctrl.signal.aborted) {
        setResolvingUrl(false);
      }
    }
  }, []);

  useEffect(() => {
    resolveAbortRef.current?.abort();
    setResolvedUrlInfo(null);
    setResolvingUrl(false);
    if (parsedPayload?.kind === 'url' && isLikelyShortUrl(decodedText)) {
      void resolveDestinationUrl(decodedText);
    }
    return () => {
      resolveAbortRef.current?.abort();
    };
  }, [decodedText, parsedPayload?.kind, resolveDestinationUrl]);

  const recordDecoded = useCallback(
    (text: string, source: DecodedQrRecord['source']) => {
      const now = Date.now();
      if (text === lastDecodedRef.current.text && now - lastDecodedRef.current.time < 1200) {
        return;
      }
      lastDecodedRef.current = { text, time: now };
      setDecodedText(text);
      setDecodedSource(source);
      if (soundEnabled) playSuccessBeep();
      const parsed = parseDecodedPayload(text);
      onScanDecoded({
        id: `scan-${now}`,
        payload: text,
        kind: parsed.kind,
        source,
        createdAt: new Date(now).toISOString(),
      });
    },
    [onScanDecoded, soundEnabled]
  );

  // Stop camera helper
  const stopCamera = useCallback(() => {
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track) => track.stop());
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setCameraActive(false);
    setCameraPaused(false);
    setTorchOn(false);
    setTorchSupported(false);
  }, []);

  // Refresh camera device list
  const refreshDevices = useCallback(async () => {
    if (!navigator.mediaDevices?.enumerateDevices) return;
    try {
      const list = await navigator.mediaDevices.enumerateDevices();
      const cams = list.filter((d) => d.kind === 'videoinput');
      setDevices(cams);
      if (cams.length > 0 && !selectedDeviceId) {
        const backCam = cams.find((c) => /back|rear|environment/i.test(c.label));
        setSelectedDeviceId(backCam?.deviceId ?? cams[0].deviceId);
      }
    } catch {
      // Ignore permission errors before camera start
    }
  }, [selectedDeviceId]);

  useEffect(() => {
    refreshDevices();
    return () => stopCamera();
  }, [refreshDevices, stopCamera]);

  const startCamera = async (overrideDeviceId?: string) => {
    stopCamera();
    setCameraError(null);

    if (!navigator.mediaDevices?.getUserMedia) {
      setCameraError(
        'Camera access is unavailable in this browser context. Use Image File or Clipboard Paste instead.'
      );
      return;
    }

    try {
      const targetId = overrideDeviceId ?? selectedDeviceId;
      const constraints: MediaStreamConstraints = {
        video: targetId
          ? { deviceId: { exact: targetId }, width: { ideal: 1280 }, height: { ideal: 720 } }
          : { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } },
        audio: false,
      };

      const stream = await navigator.mediaDevices.getUserMedia(constraints);
      streamRef.current = stream;

      const track = stream.getVideoTracks()[0];
      const caps = track?.getCapabilities?.() as { torch?: boolean } | undefined;
      setTorchSupported(Boolean(caps?.torch));

      if (videoRef.current) {
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
      }

      setCameraActive(true);
      setCameraPaused(false);
      await refreshDevices();
    } catch (err) {
      setCameraError(
        err instanceof Error
          ? `Could not access camera (${err.message}). Verify camera permission or try uploading an image.`
          : 'Could not start camera.'
      );
    }
  };

  const toggleTorch = async () => {
    const track = streamRef.current?.getVideoTracks()[0];
    if (!track || !torchSupported) return;
    try {
      const next = !torchOn;
      await track.applyConstraints({
        advanced: [{ torch: next } as unknown as MediaTrackConstraintSet],
      });
      setTorchOn(next);
    } catch {
      setTorchSupported(false);
    }
  };

  // Live camera scan loop
  useEffect(() => {
    if (!cameraActive || cameraPaused || tab !== 'camera') return;

    let rafId = 0;
    let lastScan = 0;

    const tick = (ts: number) => {
      rafId = requestAnimationFrame(tick);
      if (ts - lastScan < 110) return;
      lastScan = ts;

      const video = videoRef.current;
      const overlay = overlayCanvasRef.current;
      if (!video || !overlay || video.readyState < 2 || video.videoWidth === 0) return;

      const vw = video.videoWidth;
      const vh = video.videoHeight;
      if (overlay.width !== vw || overlay.height !== vh) {
        overlay.width = vw;
        overlay.height = vh;
      }

      const oCtx = overlay.getContext('2d');
      if (!oCtx) return;
      oCtx.clearRect(0, 0, vw, vh);

      if (!workCanvasRef.current) {
        workCanvasRef.current = document.createElement('canvas');
      }
      const work = workCanvasRef.current;

      const roiSize = centerCropOnly ? Math.floor(Math.min(vw, vh) * 0.65) : 0;
      const sx = centerCropOnly ? Math.floor((vw - roiSize) / 2) : 0;
      const sy = centerCropOnly ? Math.floor((vh - roiSize) / 2) : 0;
      const sw = centerCropOnly ? roiSize : vw;
      const sh = centerCropOnly ? roiSize : vh;

      work.width = sw;
      work.height = sh;
      const wCtx = work.getContext('2d', { willReadFrequently: true });
      if (!wCtx) return;

      wCtx.drawImage(video, sx, sy, sw, sh, 0, 0, sw, sh);
      const imageData = wCtx.getImageData(0, 0, sw, sh);
      const result = jsQR(imageData.data, sw, sh, {
        inversionAttempts: inversionMode,
      });

      if (result) {
        drawBoundingPolygon(oCtx, result.location, sx, sy);
        recordDecoded(result.data, 'camera');
        if (pauseOnDecode) {
          setCameraPaused(true);
        }
      }
    };

    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [
    cameraActive,
    cameraPaused,
    tab,
    centerCropOnly,
    inversionMode,
    pauseOnDecode,
    recordDecoded,
  ]);

  // Render & decode uploaded/pasted image whenever adjustments change
  const renderAndDecodeImage = useCallback(
    (img: HTMLImageElement, adj: ImageAdjustments, source: 'file' | 'clipboard') => {
      const canvas = imageCanvasRef.current;
      if (!canvas) return;
      const ctx = canvas.getContext('2d', { willReadFrequently: true });
      if (!ctx) return;

      const rotated90 = adj.rotation === 90 || adj.rotation === 270;
      const naturalW = img.naturalWidth || 600;
      const naturalH = img.naturalHeight || 600;

      // Scale down huge 4K images moderately for responsive in-browser decoding while keeping crisp edges
      const maxDim = 1400;
      const scale = Math.min(1, maxDim / Math.max(naturalW, naturalH));
      const dw = Math.max(1, Math.round(naturalW * scale));
      const dh = Math.max(1, Math.round(naturalH * scale));

      canvas.width = rotated90 ? dh : dw;
      canvas.height = rotated90 ? dw : dh;

      ctx.save();
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      const filters: string[] = [];
      if (adj.contrast !== 100) filters.push(`contrast(${adj.contrast}%)`);
      if (adj.brightness !== 100) filters.push(`brightness(${adj.brightness}%)`);
      if (adj.invert) filters.push('invert(100%)');
      if (filters.length > 0) ctx.filter = filters.join(' ');

      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate((adj.rotation * Math.PI) / 180);
      ctx.drawImage(img, -dw / 2, -dh / 2, dw, dh);
      ctx.restore();

      const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);

      if (adj.thresholdEnabled) {
        const d = imgData.data;
        const t = adj.thresholdValue;
        for (let i = 0; i < d.length; i += 4) {
          const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
          const v = lum >= t ? 255 : 0;
          d[i] = v;
          d[i + 1] = v;
          d[i + 2] = v;
          d[i + 3] = 255;
        }
        ctx.putImageData(imgData, 0, 0);
      }

      const decodedMatch = decodeWithColorFallbacks(
        imgData.data,
        canvas.width,
        canvas.height,
        !adj.thresholdEnabled
      );

      if (decodedMatch) {
        drawBoundingPolygon(ctx, decodedMatch.result.location);
        setImageScanStatus(
          decodedMatch.mode === 'Standard'
            ? `Decoded ${decodedMatch.result.data.length} characters`
            : `Decoded ${decodedMatch.result.data.length} characters (${decodedMatch.mode})`
        );
        recordDecoded(decodedMatch.result.data, source);
      } else {
        setImageScanStatus(
          'No QR code detected with current filters. Try Invert, Threshold, or Auto-Deep Scan.'
        );
      }
    },
    [recordDecoded]
  );

  useEffect(() => {
    if (loadedImageEl) {
      renderAndDecodeImage(loadedImageEl, adjustments, 'file');
    }
  }, [loadedImageEl, adjustments, renderAndDecodeImage]);

  const loadFileIntoDecoder = useCallback((file: File, source: 'file' | 'clipboard') => {
    if (!file.type.startsWith('image/')) {
      setImageScanStatus('Please drop or paste an image file (PNG, JPG, WebP, SVG).');
      return;
    }
    setTab('image');
    setLoadedFileName(file.name || 'Clipboard Image');
    setAdjustments(DEFAULT_ADJUSTMENTS);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        setLoadedImageEl(img);
        // Immediately decode with fresh adjustments
        setTimeout(() => renderAndDecodeImage(img, DEFAULT_ADJUSTMENTS, source), 20);
      };
      img.src = String(reader.result ?? '');
    };
    reader.readAsDataURL(file);
  }, [renderAndDecodeImage]);

  // Global clipboard paste listener while on QR Reader
  useEffect(() => {
    const handlePaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      for (const item of items) {
        if (item.type.startsWith('image/')) {
          const blob = item.getAsFile();
          if (blob) {
            loadFileIntoDecoder(blob, 'clipboard');
            break;
          }
        }
      }
    };
    window.addEventListener('paste', handlePaste);
    return () => window.removeEventListener('paste', handlePaste);
  }, [loadFileIntoDecoder]);

  const handleClipboardButton = async () => {
    try {
      const items = await navigator.clipboard.read();
      for (const item of items) {
        const imgType = item.types.find((t) => t.startsWith('image/'));
        if (imgType) {
          const blob = await item.getType(imgType);
          const file = new File([blob], 'clipboard-qr.png', { type: imgType });
          loadFileIntoDecoder(file, 'clipboard');
          return;
        }
      }
      setImageScanStatus('No image found on clipboard. Copy an image or screenshot first.');
    } catch {
      setImageScanStatus('Press Ctrl+V (or Cmd+V) anywhere on this page to paste a QR image.');
    }
  };

  // Multi-pass auto-deep scan across color separation, rotations, contrast, and threshold
  const handleAutoDeepScan = () => {
    if (!loadedImageEl) return;
    const candidates: ImageAdjustments[] = [
      { ...DEFAULT_ADJUSTMENTS },
      { ...adjustments, invert: !adjustments.invert },
      { ...DEFAULT_ADJUSTMENTS, thresholdEnabled: true, thresholdValue: 110, contrast: 140 },
      { ...DEFAULT_ADJUSTMENTS, thresholdEnabled: true, thresholdValue: 150, invert: true },
      { ...DEFAULT_ADJUSTMENTS, thresholdEnabled: true, thresholdValue: 195, contrast: 120 },
      { ...DEFAULT_ADJUSTMENTS, rotation: 90, contrast: 130 },
      { ...DEFAULT_ADJUSTMENTS, rotation: 180, contrast: 130 },
      { ...DEFAULT_ADJUSTMENTS, rotation: 270, contrast: 130 },
    ];

    const tempCanvas = document.createElement('canvas');
    const tCtx = tempCanvas.getContext('2d', { willReadFrequently: true });
    if (!tCtx) return;

    for (const candidate of candidates) {
      const rot90 = candidate.rotation === 90 || candidate.rotation === 270;
      const nw = loadedImageEl.naturalWidth || 600;
      const nh = loadedImageEl.naturalHeight || 600;
      const scale = Math.min(1, 1400 / Math.max(nw, nh));
      const dw = Math.round(nw * scale);
      const dh = Math.round(nh * scale);
      tempCanvas.width = rot90 ? dh : dw;
      tempCanvas.height = rot90 ? dw : dh;

      tCtx.save();
      tCtx.fillStyle = '#FFFFFF';
      tCtx.fillRect(0, 0, tempCanvas.width, tempCanvas.height);
      const filters: string[] = [];
      if (candidate.contrast !== 100) filters.push(`contrast(${candidate.contrast}%)`);
      if (candidate.invert) filters.push('invert(100%)');
      if (filters.length) tCtx.filter = filters.join(' ');
      tCtx.translate(tempCanvas.width / 2, tempCanvas.height / 2);
      tCtx.rotate((candidate.rotation * Math.PI) / 180);
      tCtx.drawImage(loadedImageEl, -dw / 2, -dh / 2, dw, dh);
      tCtx.restore();

      const data = tCtx.getImageData(0, 0, tempCanvas.width, tempCanvas.height);
      if (candidate.thresholdEnabled) {
        const px = data.data;
        for (let i = 0; i < px.length; i += 4) {
          const lum = 0.299 * px[i] + 0.587 * px[i + 1] + 0.114 * px[i + 2];
          const v = lum >= candidate.thresholdValue ? 255 : 0;
          px[i] = v;
          px[i + 1] = v;
          px[i + 2] = v;
          px[i + 3] = 255;
        }
      }

      const found = decodeWithColorFallbacks(
        data.data,
        tempCanvas.width,
        tempCanvas.height,
        !candidate.thresholdEnabled
      );
      if (found) {
        setAdjustments(candidate);
        renderAndDecodeImage(loadedImageEl, candidate, 'file');
        return;
      }
    }
    setImageScanStatus('Auto-Deep Scan tested color-ink & filter passes without finding a readable QR code.');
  };

  const copyValue = async (key: string, val: string) => {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 1600);
    } catch {
      // Ignore
    }
  };

  const downloadVCard = () => {
    if (!decodedText) return;
    const blob = new Blob([decodedText], { type: 'text/vcard;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `contact-${Date.now()}.vcf`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            QR Code Reader &amp; Inspector
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Decode from live local webcams, dropped image files, or clipboard screenshots with real-time preprocessing filters and structured payload parsing.
          </p>
        </div>

        {/* Mode Segmented Switch */}
        <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-100 dark:bg-[#0B1520] border border-slate-200 dark:border-slate-800 shrink-0">
          <button
            type="button"
            onClick={() => setTab('image')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'image'
                ? 'komas-brand-gradient text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            Image &amp; Clipboard
          </button>
          <button
            type="button"
            onClick={() => setTab('camera')}
            className={`px-3.5 py-2 text-xs font-medium rounded-md inline-flex items-center gap-2 transition-colors whitespace-nowrap cursor-pointer ${
              tab === 'camera'
                ? 'komas-brand-gradient text-white shadow-sm'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
            }`}
          >
            <Camera className="w-3.5 h-3.5" />
            Live Camera
          </button>
        </div>
      </div>

      {/* Main Split */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-start">
        {/* Left: Scanner / Decoder Viewport + Controls */}
        <div className="lg:col-span-7 space-y-6">
          {tab === 'camera' ? (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden">
              {/* Camera Top Controls */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <div className="flex items-center gap-2 min-w-0">
                  <select
                    aria-label="Select camera"
                    value={selectedDeviceId}
                    onChange={(e) => {
                      const id = e.target.value;
                      setSelectedDeviceId(id);
                      if (cameraActive) startCamera(id);
                    }}
                    className="max-w-[220px] rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-2.5 py-1.5 text-xs text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
                  >
                    {devices.length === 0 ? (
                      <option value="">Default Camera</option>
                    ) : (
                      devices.map((d, idx) => (
                        <option key={d.deviceId} value={d.deviceId}>
                          {d.label || `Camera ${idx + 1}`}
                        </option>
                      ))
                    )}
                  </select>
                </div>

                <div className="flex items-center gap-2 shrink-0">
                  {cameraActive && (
                    <button
                      type="button"
                      onClick={() => setCameraPaused((p) => !p)}
                      className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      {cameraPaused ? <Play className="w-3.5 h-3.5" /> : <Pause className="w-3.5 h-3.5" />}
                      {cameraPaused ? 'Resume' : 'Pause'}
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => (cameraActive ? stopCamera() : startCamera())}
                    className={`px-3.5 py-1.5 text-xs font-semibold rounded-lg inline-flex items-center gap-1.5 transition-colors cursor-pointer ${
                      cameraActive
                        ? 'bg-red-600 hover:bg-red-700 text-white'
                        : 'bg-blue-600 hover:bg-blue-700 text-white'
                    }`}
                  >
                    {cameraActive ? (
                      <>
                        <CameraOff className="w-3.5 h-3.5" />
                        Stop Camera
                      </>
                    ) : (
                      <>
                        <Camera className="w-3.5 h-3.5" />
                        Start Camera
                      </>
                    )}
                  </button>
                </div>
              </div>

              {/* Video Stage */}
              <div className="relative aspect-video bg-slate-950 flex items-center justify-center overflow-hidden">
                <video
                  ref={videoRef}
                  playsInline
                  muted
                  className={`w-full h-full object-cover ${mirrorFeed ? '-scale-x-100' : ''} ${
                    cameraActive ? 'block' : 'hidden'
                  }`}
                />
                <canvas
                  ref={overlayCanvasRef}
                  className={`absolute inset-0 w-full h-full object-cover pointer-events-none ${
                    mirrorFeed ? '-scale-x-100' : ''
                  }`}
                />

                {cameraActive && centerCropOnly && (
                  <div
                    aria-hidden="true"
                    className="absolute inset-0 pointer-events-none flex items-center justify-center"
                  >
                    <div className="w-[52%] aspect-square border-2 border-blue-400/80 rounded-xl shadow-[0_0_0_9999px_rgba(0,0,0,0.45)]" />
                  </div>
                )}

                {!cameraActive && (
                  <div className="p-8 text-center space-y-3 max-w-sm">
                    <Camera className="w-10 h-10 mx-auto text-slate-500" />
                    <p className="text-sm font-medium text-slate-200">
                      Local Camera Standby
                    </p>
                    <p className="text-xs text-slate-400">
                      Video frames are processed locally inside your browser—nothing leaves your computer.
                    </p>
                    <button
                      type="button"
                      onClick={() => startCamera()}
                      className="px-4 py-2 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-2 cursor-pointer"
                    >
                      <Camera className="w-3.5 h-3.5" />
                      Enable Camera
                    </button>
                  </div>
                )}
              </div>

              {cameraError && (
                <div className="p-4 bg-red-50 dark:bg-red-950/30 border-t border-red-200 dark:border-red-900/60 text-xs text-red-700 dark:text-red-300 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                  <span>{cameraError}</span>
                </div>
              )}

              {/* Camera User Controls */}
              <div className="p-5 border-t border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="space-y-1.5">
                  <span className="text-xs font-medium text-slate-700 dark:text-slate-300 block">
                    Color Polarity Detection
                  </span>
                  <select
                    value={inversionMode}
                    onChange={(e) => setInversionMode(e.target.value as InversionMode)}
                    className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-xs text-slate-900 dark:text-slate-100"
                  >
                    <option value="attemptBoth">Auto (Standard + Inverted)</option>
                    <option value="dontInvert">Standard Only (Dark on Light)</option>
                    <option value="onlyInvert">Inverted Only (Light on Dark)</option>
                  </select>
                </div>

                <div className="flex flex-wrap items-center gap-3 pt-4 sm:pt-5">
                  <button
                    type="button"
                    onClick={() => setMirrorFeed((m) => !m)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                      mirrorFeed
                        ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    <FlipHorizontal2 className="w-3.5 h-3.5" />
                    Mirror
                  </button>

                  <button
                    type="button"
                    onClick={() => setCenterCropOnly((c) => !c)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                      centerCropOnly
                        ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    Center Box
                  </button>

                  <button
                    type="button"
                    onClick={() => setSoundEnabled((s) => !s)}
                    className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                      soundEnabled
                        ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                        : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                    }`}
                  >
                    {soundEnabled ? <Volume2 className="w-3.5 h-3.5" /> : <VolumeX className="w-3.5 h-3.5" />}
                    Beep
                  </button>

                  {torchSupported && (
                    <button
                      type="button"
                      onClick={toggleTorch}
                      className={`px-2.5 py-1.5 text-xs font-medium rounded-lg border inline-flex items-center gap-1.5 cursor-pointer ${
                        torchOn
                          ? 'border-amber-500 bg-amber-500/10 text-amber-500'
                          : 'border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-400'
                      }`}
                    >
                      <Flashlight className="w-3.5 h-3.5" />
                      Torch
                    </button>
                  )}

                  <label className="inline-flex items-center gap-1.5 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={pauseOnDecode}
                      onChange={(e) => setPauseOnDecode(e.target.checked)}
                      className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                    />
                    Pause on hit
                  </label>
                </div>
              </div>
            </div>
          ) : (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden">
              {/* Dropzone / Upload Bar */}
              <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
                <span className="text-xs font-medium text-slate-700 dark:text-slate-300 truncate max-w-[260px]">
                  {loadedFileName || 'Drop image, browse file, or press Ctrl+V'}
                </span>

                <div className="flex items-center gap-2 shrink-0">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) loadFileIntoDecoder(f, 'file');
                      e.target.value = '';
                    }}
                  />
                  <button
                    type="button"
                    onClick={handleClipboardButton}
                    className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <ClipboardPaste className="w-3.5 h-3.5" />
                    Paste
                  </button>
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="px-3 py-1.5 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    <Upload className="w-3.5 h-3.5" />
                    Choose File
                  </button>
                </div>
              </div>

              {/* Interactive Drop & Processed Canvas */}
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setIsDragging(true);
                }}
                onDragLeave={() => setIsDragging(false)}
                onDrop={(e) => {
                  e.preventDefault();
                  setIsDragging(false);
                  const f = e.dataTransfer.files?.[0];
                  if (f) loadFileIntoDecoder(f, 'file');
                }}
                className={`min-h-[340px] p-6 flex flex-col items-center justify-center bg-slate-100 dark:bg-[#060E17] transition-colors ${
                  isDragging ? 'ring-2 ring-inset ring-blue-500 bg-blue-500/5' : ''
                }`}
              >
                {loadedImageEl ? (
                  <canvas
                    ref={imageCanvasRef}
                    className="max-w-full max-h-[400px] rounded-lg shadow-sm object-contain"
                  />
                ) : (
                  <div className="text-center space-y-3 max-w-sm">
                    <QrCode className="w-10 h-10 mx-auto text-slate-400" />
                    <p className="text-sm font-medium text-slate-800 dark:text-slate-200">
                      Drop a QR image here or paste with Ctrl+V
                    </p>
                    <p className="text-xs text-slate-500 dark:text-slate-400">
                      Supports PNG, JPEG, WebP, and SVG. Adjust contrast, rotation, inversion, and binarization locally if a photo is faded.
                    </p>
                  </div>
                )}
              </div>

              {imageScanStatus && (
                <div className="px-5 py-2.5 border-t border-slate-200 dark:border-slate-800 text-xs text-slate-600 dark:text-slate-400 bg-slate-50 dark:bg-[#0D1017]">
                  {imageScanStatus}
                </div>
              )}

              {/* Image Preprocessing Controls */}
              <div className="p-5 border-t border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="inline-flex items-center gap-2 text-xs font-semibold text-slate-900 dark:text-white">
                    <SlidersHorizontal className="w-3.5 h-3.5 text-blue-500" />
                    Decoder Preprocessing Controls
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={!loadedImageEl}
                      onClick={() =>
                        setAdjustments((prev) => ({
                          ...prev,
                          rotation: (((prev.rotation + 90) % 360) as 0 | 90 | 180 | 270),
                        }))
                      }
                      className="px-2.5 py-1 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <RotateCw className="w-3 h-3" />
                      Rotate {adjustments.rotation}°
                    </button>

                    <button
                      type="button"
                      disabled={!loadedImageEl}
                      onClick={() =>
                        setAdjustments((prev) => ({ ...prev, invert: !prev.invert }))
                      }
                      className={`px-2.5 py-1 text-xs font-medium rounded-md border disabled:opacity-40 cursor-pointer ${
                        adjustments.invert
                          ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400'
                          : 'border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300'
                      }`}
                    >
                      Invert
                    </button>

                    <button
                      type="button"
                      disabled={!loadedImageEl}
                      onClick={handleAutoDeepScan}
                      className="px-2.5 py-1 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Wand2 className="w-3 h-3" />
                      Auto-Deep Scan
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Contrast</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {adjustments.contrast}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={250}
                      step={5}
                      disabled={!loadedImageEl}
                      value={adjustments.contrast}
                      onChange={(e) =>
                        setAdjustments((prev) => ({
                          ...prev,
                          contrast: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <span className="text-slate-600 dark:text-slate-400">Brightness</span>
                      <span className="font-mono tabular-nums text-slate-500">
                        {adjustments.brightness}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={50}
                      max={200}
                      step={5}
                      disabled={!loadedImageEl}
                      value={adjustments.brightness}
                      onChange={(e) =>
                        setAdjustments((prev) => ({
                          ...prev,
                          brightness: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                    />
                  </div>

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-xs">
                      <label className="inline-flex items-center gap-1.5 text-slate-600 dark:text-slate-400 cursor-pointer">
                        <input
                          type="checkbox"
                          disabled={!loadedImageEl}
                          checked={adjustments.thresholdEnabled}
                          onChange={(e) =>
                            setAdjustments((prev) => ({
                              ...prev,
                              thresholdEnabled: e.target.checked,
                            }))
                          }
                          className="rounded border-slate-300 dark:border-slate-700 text-blue-600"
                        />
                        Binarize
                      </label>
                      <span className="font-mono tabular-nums text-slate-500">
                        {adjustments.thresholdValue}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={40}
                      max={220}
                      step={4}
                      disabled={!loadedImageEl || !adjustments.thresholdEnabled}
                      value={adjustments.thresholdValue}
                      onChange={(e) =>
                        setAdjustments((prev) => ({
                          ...prev,
                          thresholdValue: Number(e.target.value),
                        }))
                      }
                      className="w-full accent-blue-600 cursor-pointer disabled:opacity-40"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}
        </div>

        {/* Right: Decoded Output Inspector & Recent Scans */}
        <div className="lg:col-span-5 space-y-6">
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-6 space-y-5">
            <div className="flex items-center justify-between gap-2">
              <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
                Decoded Payload
              </h2>
              {parsedPayload && (
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {parsedPayload.label} · {decodedSource}
                </span>
              )}
            </div>

            {parsedPayload ? (
              <div className="space-y-4">
                {/* Structured Fields */}
                <div className="divide-y divide-slate-200 dark:divide-slate-800 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]">
                  {parsedPayload.details.map((row) => (
                    <div
                      key={row.key}
                      className="px-3.5 py-2.5 flex items-start justify-between gap-3"
                    >
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                          {row.key}
                        </div>
                        <div className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all whitespace-pre-wrap">
                          {row.value}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => copyValue(row.key, row.value)}
                        aria-label={`Copy ${row.key}`}
                        className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                      >
                        {copiedKey === row.key ? (
                          <Check className="w-3.5 h-3.5 text-emerald-500" />
                        ) : (
                          <Copy className="w-3.5 h-3.5" />
                        )}
                      </button>
                    </div>
                  ))}
                </div>

                {/* Resolved Actual Destination URL (for shortened /r/slug & external shorteners) */}
                {parsedPayload.kind === 'url' && (resolvingUrl || resolvedUrlInfo) && (
                  <div className="rounded-lg border border-blue-500/30 bg-blue-500/5 dark:bg-blue-950/20 p-3.5 space-y-2">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <span className="text-[11px] font-semibold uppercase tracking-wide text-blue-700 dark:text-blue-300 inline-flex items-center gap-1.5">
                        {resolvingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        Actual Destination URL
                      </span>
                      {resolvedUrlInfo && !resolvedUrlInfo.error && (
                        <span className="text-[10px] font-mono px-2 py-0.5 rounded bg-blue-500/10 text-blue-700 dark:text-blue-300">
                          {resolvedUrlInfo.source === 'dynamic'
                            ? `Dynamic /r/${resolvedUrlInfo.slug}${
                                resolvedUrlInfo.active === false ? ' · PAUSED' : ''
                              }${
                                typeof resolvedUrlInfo.totalClicks === 'number'
                                  ? ` · ${resolvedUrlInfo.totalClicks} clicks`
                                  : ''
                              }`
                            : resolvedUrlInfo.source === 'local-history'
                              ? 'Saved Short Link History'
                              : resolvedUrlInfo.source === 'redirect'
                                ? `Redirected (${resolvedUrlInfo.hops || 1} hop${
                                    (resolvedUrlInfo.hops || 1) > 1 ? 's' : ''
                                  })`
                                : 'Direct URL (no redirect)'}
                        </span>
                      )}
                    </div>

                    {resolvingUrl && !resolvedUrlInfo && (
                      <p className="text-xs text-slate-500 dark:text-slate-400">
                        Checking where this link points without counting a visit…
                      </p>
                    )}

                    {resolvedUrlInfo?.error && (
                      <p className="text-xs text-amber-600 dark:text-amber-400">
                        {resolvedUrlInfo.error}
                      </p>
                    )}

                    {resolvedUrlInfo && !resolvedUrlInfo.error && (
                      <div className="space-y-2">
                        <div className="flex items-start justify-between gap-2">
                          <p className="text-xs font-mono text-slate-900 dark:text-slate-100 break-all">
                            {resolvedUrlInfo.destinationUrl}
                          </p>
                          <button
                            type="button"
                            onClick={() => copyValue('dest', resolvedUrlInfo.destinationUrl)}
                            aria-label="Copy Actual Destination URL"
                            className="p-1.5 rounded-md text-slate-500 hover:text-slate-900 dark:hover:text-white hover:bg-slate-200/70 dark:hover:bg-slate-800 shrink-0 cursor-pointer"
                          >
                            {copiedKey === 'dest' ? (
                              <Check className="w-3.5 h-3.5 text-emerald-500" />
                            ) : (
                              <Copy className="w-3.5 h-3.5" />
                            )}
                          </button>
                        </div>

                        {resolvedUrlInfo.destinationUrl !== decodedText && (
                          <div className="flex flex-wrap items-center gap-2 pt-0.5">
                            <a
                              href={resolvedUrlInfo.destinationUrl}
                              target="_blank"
                              rel="noopener noreferrer"
                              className="px-2.5 py-1 text-[11px] font-medium rounded-md bg-blue-600 hover:bg-blue-700 text-white inline-flex items-center gap-1"
                            >
                              <ExternalLink className="w-3 h-3" />
                              Open Destination
                            </a>
                            <button
                              type="button"
                              onClick={() => onEditInGenerator(resolvedUrlInfo.destinationUrl)}
                              className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                            >
                              Edit Destination in Generator
                            </button>
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                {/* Raw Payload Box */}
                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
                    <span>Raw UTF-8 String</span>
                    <span className="font-mono tabular-nums">
                      {new TextEncoder().encode(decodedText).length} bytes
                    </span>
                  </div>
                  <pre className="p-3 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] text-xs font-mono text-slate-800 dark:text-slate-200 overflow-x-auto whitespace-pre-wrap break-all max-h-36">
                    {decodedText}
                  </pre>
                </div>

                {/* Contextual Action Buttons */}
                <div className="flex flex-wrap gap-2.5 pt-1">
                  <button
                    type="button"
                    onClick={() => copyValue('raw', decodedText)}
                    className="px-3.5 py-2 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 text-white inline-flex items-center gap-1.5 cursor-pointer shadow-sm"
                  >
                    {copiedKey === 'raw' ? (
                      <Check className="w-3.5 h-3.5" />
                    ) : (
                      <Copy className="w-3.5 h-3.5" />
                    )}
                    {copiedKey === 'raw' ? 'Copied' : 'Copy Raw'}
                  </button>

                  {parsedPayload.kind === 'url' && (
                    <>
                      <a
                        href={decodedText}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 inline-flex items-center gap-1.5"
                      >
                        <ExternalLink className="w-3.5 h-3.5" />
                        Open Link
                      </a>
                      <button
                        type="button"
                        disabled={resolvingUrl}
                        onClick={() => void resolveDestinationUrl(decodedText)}
                        className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 disabled:opacity-50 cursor-pointer"
                      >
                        {resolvingUrl ? (
                          <Loader2 className="w-3.5 h-3.5 animate-spin" />
                        ) : (
                          <Link2 className="w-3.5 h-3.5" />
                        )}
                        Check Destination
                      </button>
                    </>
                  )}

                  {parsedPayload.kind === 'vcard' && (
                    <button
                      type="button"
                      onClick={downloadVCard}
                      className="px-3.5 py-2 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 inline-flex items-center gap-1.5 cursor-pointer"
                    >
                      <Download className="w-3.5 h-3.5" />
                      Save .vcf
                    </button>
                  )}

                  <button
                    type="button"
                    onClick={() => onEditInGenerator(decodedText)}
                    className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
                  >
                    <QrCode className="w-3.5 h-3.5" />
                    Edit in Generator
                  </button>
                </div>
              </div>
            ) : (
              <div className="py-10 text-center space-y-2 border border-dashed border-slate-200 dark:border-slate-800 rounded-lg">
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  Awaiting QR code
                </p>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-xs mx-auto">
                  Point your webcam at a QR code, drop an image file, or paste a screenshot to inspect its contents here.
                </p>
              </div>
            )}
          </div>

          {/* Recent Decoded Scans */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] p-6 space-y-4">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-sm font-semibold text-slate-900 dark:text-white">
                Recent Local Scans
              </h3>
              <span className="text-xs font-mono tabular-nums text-slate-500">
                {recentScans.length} saved
              </span>
            </div>

            {recentScans.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Decoded scans are stored locally in your browser for quick recall.
              </p>
            ) : (
              <div className="divide-y divide-slate-200 dark:divide-slate-800">
                {recentScans.slice(0, 6).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setDecodedText(item.payload);
                      setDecodedSource(item.source);
                    }}
                    className="w-full py-2.5 text-left flex items-center justify-between gap-3 hover:bg-slate-50 dark:hover:bg-slate-800/40 px-2 -mx-2 rounded-md transition-colors cursor-pointer"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {item.payload}
                      </p>
                      <p className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                        {item.kind} · {item.source} ·{' '}
                        {new Date(item.createdAt).toLocaleTimeString([], {
                          hour: '2-digit',
                          minute: '2-digit',
                        })}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
