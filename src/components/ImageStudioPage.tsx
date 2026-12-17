import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  Download,
  ImagePlus,
  Loader2,
  Maximize2,
  QrCode,
  RefreshCw,
  Trash2,
  Upload,
  AlertCircle,
  Check,
  Copy,
  Layers,
  Plus,
  Sparkles,
} from 'lucide-react';
import type {
  AiEndpointInfo,
  AspectRatio,
  GeneratedImageRecord,
  ImageSize,
  ImageStudioPreset,
} from '../types/studio';

interface ImageStudioPageProps {
  savedImages: GeneratedImageRecord[];
  onImageGenerated: (record: GeneratedImageRecord) => void;
  onUseAsQrLogo: (dataUrl: string) => void;
  initialPreset?: ImageStudioPreset | null;
  onClearInitialPreset?: () => void;
  hasServerApiKey: boolean | null;
}

const IMAGE_SIZES: Array<{ value: ImageSize; label: string; detail: string }> = [
  { value: '1K', label: '1K', detail: '~1024 px' },
  { value: '2K', label: '2K', detail: '~2048 px' },
  { value: '4K', label: '4K', detail: '~4096 px' },
];

const ASPECT_RATIOS: AspectRatio[] = ['1:1', '4:3', '16:9', '3:4', '9:16', '3:2', '2:3', '21:9'];

const SHOWCASE_ITEMS: GeneratedImageRecord[] = [
  {
    id: 'showcase-ceramic',
    title: 'Obsidian Vessel & Dial',
    prompt:
      'Architectural still life of a matte obsidian ceramic vessel and brushed anodized aluminum dial resting on cool limestone plinth, directional studio key light with crisp soft shadows, 8k commercial photography.',
    imageDataUrl: '/src/assets/images/studio_product_ceramic_1797298588154.jpg',
    imageSize: '2K',
    aspectRatio: '4:3',
    createdAt: '2026-12-14T00:00:00Z',
    isShowcase: true,
  },
  {
    id: 'showcase-glass',
    title: 'Fluted Glass Caustics',
    prompt:
      'Macro editorial photograph of translucent fluted glass prisms refracting cool daylight beside a deep green monstera leaf on pale slate surface, high contrast, crisp optical caustics, Leica 50mm lens.',
    imageDataUrl: '/src/assets/images/studio_botanical_glass_1797298589331.jpg',
    imageSize: '2K',
    aspectRatio: '4:3',
    createdAt: '2026-12-14T00:00:00Z',
    isShowcase: true,
  },
  {
    id: 'showcase-kinetic',
    title: 'Kinetic Titanium Rings',
    prompt:
      'Minimalist kinetic geometric sculpture crafted from matte titanium rings and warm brass counterweights suspended in a sunlit concrete gallery, clean architectural lines, shallow depth of field.',
    imageDataUrl: '/src/assets/images/studio_kinetic_sculpture_1797298589720.jpg',
    imageSize: '2K',
    aspectRatio: '4:3',
    createdAt: '2026-12-14T00:00:00Z',
    isShowcase: true,
  },
];

type SampleRole = 'Subject' | 'Style' | 'Background' | 'Object' | 'Reference';

interface SampleImageItem {
  id: string;
  dataUrl: string;
  base64: string;
  mimeType: string;
  name: string;
  role: SampleRole;
}

const SAMPLE_ROLES: SampleRole[] = ['Subject', 'Style', 'Background', 'Object', 'Reference'];
const MAX_SAMPLE_IMAGES = 6;

function fileOrBlobToOptimizedSample(
  blob: Blob,
  fileName: string,
  role: SampleRole = 'Reference'
): Promise<SampleImageItem> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Could not read image file.'));
    reader.onload = () => {
      const rawDataUrl = String(reader.result ?? '');
      const img = new Image();
      img.onerror = () => reject(new Error('Unsupported image format.'));
      img.onload = () => {
        const maxDim = 1280;
        const scale = Math.min(1, maxDim / Math.max(img.naturalWidth || 1, img.naturalHeight || 1));
        const shouldOptimize = scale < 1 || blob.size > 1_600_000;

        if (!shouldOptimize && rawDataUrl.includes(',')) {
          const commaIdx = rawDataUrl.indexOf(',');
          resolve({
            id: `smp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            dataUrl: rawDataUrl,
            base64: rawDataUrl.slice(commaIdx + 1),
            mimeType: blob.type || 'image/png',
            name: fileName,
            role,
          });
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(img.naturalHeight * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          reject(new Error('Canvas unavailable.'));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        const outMime = blob.type === 'image/png' ? 'image/png' : 'image/jpeg';
        const outUrl = canvas.toDataURL(outMime, 0.9);
        const commaIdx = outUrl.indexOf(',');
        resolve({
          id: `smp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          dataUrl: outUrl,
          base64: outUrl.slice(commaIdx + 1),
          mimeType: outMime,
          name: fileName,
          role,
        });
      };
      img.src = rawDataUrl;
    };
    reader.readAsDataURL(blob);
  });
}

export function ImageStudioPage({
  savedImages,
  onImageGenerated,
  onUseAsQrLogo,
  initialPreset,
  onClearInitialPreset,
  hasServerApiKey,
}: ImageStudioPageProps) {
  const [prompt, setPrompt] = useState(SHOWCASE_ITEMS[0].prompt);
  const [imageSize, setImageSize] = useState<ImageSize>('1K');
  const [aspectRatio, setAspectRatio] = useState<AspectRatio>('4:3');
  const [sampleImages, setSampleImages] = useState<SampleImageItem[]>([]);
  const [isDraggingSample, setIsDraggingSample] = useState(false);

  const [activeImage, setActiveImage] = useState<GeneratedImageRecord>(SHOWCASE_ITEMS[0]);
  const [isGenerating, setIsGenerating] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [endpoints, setEndpoints] = useState<AiEndpointInfo[]>([]);
  const [selectedEndpointId, setSelectedEndpointId] = useState<string>('auto');
  const [autoFailover, setAutoFailover] = useState<boolean>(true);
  const [endpointNotice, setEndpointNotice] = useState<string | null>(null);
  const [naturalDims, setNaturalDims] = useState<{ w: number; h: number } | null>(null);
  const [zoomFit, setZoomFit] = useState<'contain' | 'cover'>('contain');
  const [copied, setCopied] = useState(false);
  const [reusedStyle, setReusedStyle] = useState(false);
  const [failedImages, setFailedImages] = useState<Record<string, boolean>>({});

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const localCanvasInputRef = useRef<HTMLInputElement | null>(null);
  const promptInputRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    fetch('/api/ai-endpoints')
      .then((res) => (res.ok ? res.json() : null))
      .then((data) => {
        if (data && Array.isArray(data.endpoints)) {
          setEndpoints(data.endpoints);
        }
      })
      .catch(() => {
        // Ignore if static
      });
  }, []);

  const appendSampleFromUrl = useCallback(
    async (url: string, label: string, role: SampleRole = 'Reference', replaceAll = false) => {
      try {
        let item: SampleImageItem;
        if (url.startsWith('data:')) {
          const commaIdx = url.indexOf(',');
          const header = url.slice(5, commaIdx);
          const mimeType = header.split(';')[0] || 'image/png';
          const base64 = url.slice(commaIdx + 1);
          item = {
            id: `smp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
            dataUrl: url,
            base64,
            mimeType,
            name: label,
            role,
          };
        } else {
          const res = await fetch(url);
          const blob = await res.blob();
          item = await fileOrBlobToOptimizedSample(blob, label, role);
        }
        setSampleImages((prev) =>
          replaceAll ? [item] : [...prev, item].slice(0, MAX_SAMPLE_IMAGES)
        );
      } catch {
        // Ignore if reference could not be loaded
      }
    },
    []
  );

  useEffect(() => {
    if (!initialPreset) return;
    setPrompt(initialPreset.prompt);
    setImageSize(initialPreset.imageSize);
    setAspectRatio(initialPreset.aspectRatio);
    if (initialPreset.referenceImageDataUrl) {
      appendSampleFromUrl(
        initialPreset.referenceImageDataUrl,
        initialPreset.title || 'Reference Style',
        'Style',
        true
      );
      setActiveImage({
        id: `preset-${Date.now()}`,
        title: initialPreset.title || 'Reused Style',
        prompt: initialPreset.prompt,
        imageDataUrl: initialPreset.referenceImageDataUrl,
        imageSize: initialPreset.imageSize,
        aspectRatio: initialPreset.aspectRatio,
        createdAt: new Date().toISOString(),
      });
    }
    setTimeout(() => promptInputRef.current?.focus(), 60);
    onClearInitialPreset?.();
  }, [initialPreset, onClearInitialPreset, appendSampleFromUrl]);

  const handleSampleFiles = useCallback(async (files: FileList | File[]) => {
    const incoming = Array.from(files).filter((f) => f.type.startsWith('image/'));
    if (incoming.length === 0) {
      setErrorMessage('Please select valid PNG, JPEG, or WebP image files.');
      return;
    }

    const processed: SampleImageItem[] = [];
    for (const file of incoming.slice(0, MAX_SAMPLE_IMAGES)) {
      try {
        const item = await fileOrBlobToOptimizedSample(file, file.name, 'Reference');
        processed.push(item);
      } catch {
        // Skip unreadable image
      }
    }

    if (processed.length > 0) {
      setSampleImages((prev) => {
        const combined = [...prev, ...processed].slice(0, MAX_SAMPLE_IMAGES);
        // Auto-assign intuitive starting roles when combining 2+ images
        if (prev.length === 0 && combined.length >= 2) {
          combined[0] = { ...combined[0], role: 'Subject' };
          combined[1] = { ...combined[1], role: 'Background' };
        }
        return combined;
      });
      setErrorMessage(null);
    }
  }, []);

  // Allow Ctrl+V image paste directly into the sample & combine tray
  useEffect(() => {
    const onPaste = (e: ClipboardEvent) => {
      const items = e.clipboardData?.items;
      if (!items) return;
      const imageFiles: File[] = [];
      for (const item of Array.from(items)) {
        if (item.type.startsWith('image/')) {
          const f = item.getAsFile();
          if (f) imageFiles.push(f);
        }
      }
      if (imageFiles.length > 0) {
        handleSampleFiles(imageFiles);
      }
    };
    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [handleSampleFiles]);

  const handleLocalInspectUpload = (file: File) => {
    if (!file.type.startsWith('image/')) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result ?? '');
      const localRecord: GeneratedImageRecord = {
        id: `local-${Date.now()}`,
        title: file.name,
        prompt: `Local image: ${file.name}`,
        imageDataUrl: dataUrl,
        imageSize,
        aspectRatio,
        createdAt: new Date().toISOString(),
      };
      setActiveImage(localRecord);
      setNaturalDims(null);
      setErrorMessage(null);
    };
    reader.readAsDataURL(file);
  };

  const applyCombineStarter = (kind: 'blend' | 'subject-bg' | 'style' | 'product') => {
    if (kind === 'blend') {
      setPrompt(
        'Seamlessly combine the key subjects, textures, and lighting from Image 1 and Image 2 into a cohesive, photorealistic editorial studio composition with natural shadows.'
      );
    } else if (kind === 'subject-bg') {
      setPrompt(
        'Place the main subject from Image 1 naturally into the environment and perspective of Image 2, matching ambient light, reflections, color grading, and depth of field.'
      );
    } else if (kind === 'style') {
      setPrompt(
        'Reimagine the subject and composition from Image 1 using the artistic style, color palette, material texture, and lighting mood of Image 2.'
      );
    } else {
      setPrompt(
        'Create a commercial product hero shot combining the product from Image 1 with the scene and props from Image 2, crisp studio rim lighting, clean shadows.'
      );
    }
    promptInputRef.current?.focus();
  };

  const handleGenerate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!prompt.trim() || isGenerating) return;

    setIsGenerating(true);
    setErrorMessage(null);
    setEndpointNotice(null);

    try {
      const res = await fetch('/api/generate-image', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          prompt: prompt.trim(),
          imageSize,
          aspectRatio,
          referenceImages: sampleImages.map((s) => ({
            base64: s.base64,
            mimeType: s.mimeType,
            role: s.role,
          })),
          referenceImageBase64: sampleImages[0]?.base64,
          referenceImageMimeType: sampleImages[0]?.mimeType,
          endpointId: selectedEndpointId,
          autoFailover,
        }),
      });

      const data = await res.json();
      if (!res.ok) {
        setErrorMessage(data?.message || 'Unable to generate image.');
        return;
      }

      if (Array.isArray(data.failedOverFrom) && data.failedOverFrom.length > 0) {
        setEndpointNotice(
          `Rendered via ${data.endpointLabel} (auto-switched after ${data.failedOverFrom.join(', ')} hit quota/error).`
        );
      } else if (data.endpointLabel) {
        setEndpointNotice(`Rendered via ${data.endpointLabel} (${data.model}).`);
      }

      const record: GeneratedImageRecord = {
        id: `gen-${Date.now()}`,
        title: prompt.trim().slice(0, 42),
        prompt: prompt.trim(),
        imageDataUrl: data.imageDataUrl,
        imageSize: data.imageSize ?? imageSize,
        aspectRatio: data.aspectRatio ?? aspectRatio,
        createdAt: new Date().toISOString(),
      };

      setNaturalDims(null);
      setActiveImage(record);
      onImageGenerated(record);
    } catch {
      setErrorMessage('Network error communicating with the local studio server.');
    } finally {
      setIsGenerating(false);
    }
  };

  const handleDownload = (format: 'png' | 'webp') => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || 1024;
      canvas.height = img.naturalHeight || 1024;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      ctx.drawImage(img, 0, 0);
      const mime = format === 'webp' ? 'image/webp' : 'image/png';
      const url = canvas.toDataURL(mime, 0.95);
      const a = document.createElement('a');
      a.href = url;
      a.download = `kroma-${activeImage.imageSize.toLowerCase()}-${Date.now()}.${format}`;
      a.click();
    };
    img.src = activeImage.imageDataUrl;
  };

  const handleCopyImage = async () => {
    try {
      const res = await fetch(activeImage.imageDataUrl);
      const blob = await res.blob();
      if (navigator.clipboard && typeof ClipboardItem !== 'undefined') {
        await navigator.clipboard.write([new ClipboardItem({ [blob.type]: blob })]);
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      }
    } catch {
      setErrorMessage('Clipboard image copy is not supported in this browser context.');
    }
  };

  const recentGallery = [...savedImages, ...SHOWCASE_ITEMS].slice(0, 6);

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-8">
      {/* Section Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            High-Resolution Image Studio
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            Generate crisp artwork at 1K, 2K, or 4K resolution, refine local photos, or send any frame directly into the QR emblem pipeline.
          </p>
        </div>

        <div className="flex items-center gap-3 shrink-0">
          <input
            ref={localCanvasInputRef}
            type="file"
            accept="image/*"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) handleLocalInspectUpload(file);
              e.target.value = '';
            }}
          />
          <button
            type="button"
            onClick={() => localCanvasInputRef.current?.click()}
            className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/70 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Upload className="w-4 h-4" />
            Load Local Image
          </button>
        </div>
      </div>

      {/* Main Split Workspace */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-8 items-stretch">
        {/* Left Controls Column */}
        <form
          onSubmit={handleGenerate}
          className="lg:col-span-5 flex flex-col justify-between gap-6 p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520]"
        >
          <div className="space-y-6">
            {/* Prompt Input */}
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="studio-prompt"
                  className="text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  Creative Prompt
                </label>
                <span className="text-xs font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {prompt.length} chars
                </span>
              </div>
              <textarea
                id="studio-prompt"
                ref={promptInputRef}
                rows={4}
                value={prompt}
                onChange={(e) => setPrompt(e.target.value)}
                placeholder="Describe subject, lighting, materials, camera lens, and composition..."
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#060E17] px-3.5 py-3 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500 resize-y"
              />
            </div>

            {/* Image Size Selector: 1K / 2K / 4K */}
            <div className="space-y-2">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                  Output Resolution
                </span>
                <span className="text-xs text-slate-500 dark:text-slate-400">
                  Native 1K, 2K, or 4K render
                </span>
              </div>
              <div
                role="radiogroup"
                aria-label="Image resolution"
                className="grid grid-cols-3 gap-2 p-1 rounded-lg bg-slate-100 dark:bg-[#060E17] border border-slate-200 dark:border-slate-800"
              >
                {IMAGE_SIZES.map((sz) => {
                  const selected = imageSize === sz.value;
                  return (
                    <button
                      key={sz.value}
                      type="button"
                      role="radio"
                      aria-checked={selected}
                      onClick={() => setImageSize(sz.value)}
                      className={`py-2 px-3 rounded-md text-left transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'komas-brand-gradient text-white shadow-sm ring-1 ring-amber-400/30'
                          : 'text-slate-700 dark:text-slate-300 hover:bg-white/70 dark:hover:bg-slate-800/70'
                      }`}
                    >
                      <div className="text-sm font-semibold font-display">{sz.label}</div>
                      <div
                        className={`text-[11px] font-mono tabular-nums ${
                          selected ? 'text-amber-100' : 'text-slate-500 dark:text-slate-400'
                        }`}
                      >
                        {sz.detail}
                      </div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Aspect Ratio Selector */}
            <div className="space-y-2">
              <span className="text-sm font-medium text-slate-900 dark:text-slate-100 block">
                Aspect Ratio
              </span>
              <div className="grid grid-cols-4 gap-2">
                {ASPECT_RATIOS.map((ratio) => {
                  const selected = aspectRatio === ratio;
                  return (
                    <button
                      key={ratio}
                      type="button"
                      onClick={() => setAspectRatio(ratio)}
                      className={`py-2 px-2 text-xs font-mono tabular-nums font-medium rounded-lg border transition-colors cursor-pointer whitespace-nowrap ${
                        selected
                          ? 'border-blue-600 bg-blue-600/10 text-blue-600 dark:text-blue-400 dark:border-blue-500'
                          : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400 hover:border-slate-300 dark:hover:border-slate-700'
                      }`}
                    >
                      {ratio}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Multi-Image Sample Upload & Combine Tray */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDraggingSample(true);
              }}
              onDragLeave={() => setIsDraggingSample(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDraggingSample(false);
                if (e.dataTransfer.files?.length) {
                  handleSampleFiles(e.dataTransfer.files);
                }
              }}
              className="space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-sm font-medium text-slate-900 dark:text-slate-100">
                    Sample &amp; Combine Images
                  </span>
                  <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                    {sampleImages.length}/{MAX_SAMPLE_IMAGES}
                  </span>
                </div>
                {sampleImages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setSampleImages([])}
                    className="inline-flex items-center gap-1 text-xs text-red-600 dark:text-red-400 hover:underline cursor-pointer"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    Clear All
                  </button>
                )}
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept="image/*"
                multiple
                className="hidden"
                onChange={(e) => {
                  if (e.target.files?.length) {
                    handleSampleFiles(e.target.files);
                  }
                  e.target.value = '';
                }}
              />

              {sampleImages.length > 0 && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {sampleImages.map((item, idx) => (
                    <div
                      key={item.id}
                      className="flex items-center gap-2.5 p-2 rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17]"
                    >
                      <img
                        src={item.dataUrl}
                        alt={item.name}
                        referrerPolicy="no-referrer"
                        className="w-12 h-12 rounded-md object-cover shrink-0"
                      />
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="text-[11px] font-mono font-semibold text-blue-600 dark:text-blue-400">
                            Image {idx + 1}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setSampleImages((prev) => prev.filter((s) => s.id !== item.id))
                            }
                            aria-label={`Remove ${item.name}`}
                            className="text-slate-400 hover:text-red-500 cursor-pointer"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        <select
                          value={item.role}
                          onChange={(e) => {
                            const role = e.target.value as SampleRole;
                            setSampleImages((prev) =>
                              prev.map((s) => (s.id === item.id ? { ...s, role } : s))
                            );
                          }}
                          aria-label={`Role for Image ${idx + 1}`}
                          className="w-full rounded border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#0B1520] px-1.5 py-0.5 text-[11px] text-slate-800 dark:text-slate-200"
                        >
                          {SAMPLE_ROLES.map((r) => (
                            <option key={r} value={r}>
                              Role: {r}
                            </option>
                          ))}
                        </select>
                      </div>
                    </div>
                  ))}
                </div>
              )}

              {sampleImages.length < MAX_SAMPLE_IMAGES && (
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className={`w-full py-3 px-4 rounded-lg border border-dashed text-xs font-medium flex items-center justify-center gap-2 transition-colors cursor-pointer ${
                    isDraggingSample
                      ? 'border-blue-500 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                      : 'border-slate-300 dark:border-slate-700 hover:border-blue-500 dark:hover:border-blue-500 text-slate-600 dark:text-slate-400'
                  }`}
                >
                  <ImagePlus className="w-4 h-4 shrink-0" />
                  <span>
                    {sampleImages.length === 0
                      ? 'Upload, drop, or Ctrl+V up to 6 sample images to edit or combine'
                      : `Add another sample image (${MAX_SAMPLE_IMAGES - sampleImages.length} left)`}
                  </span>
                </button>
              )}

              {sampleImages.length >= 2 && (
                <div className="pt-1 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                    <Sparkles className="w-3.5 h-3.5 text-blue-500" />
                    <span>Creative Combine Starters:</span>
                  </div>
                  <div className="flex flex-wrap gap-1.5">
                    <button
                      type="button"
                      onClick={() => applyCombineStarter('blend')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Blend All
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCombineStarter('subject-bg')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Subject + Scene
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCombineStarter('style')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Transfer Style
                    </button>
                    <button
                      type="button"
                      onClick={() => applyCombineStarter('product')}
                      className="px-2.5 py-1 text-[11px] font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 cursor-pointer"
                    >
                      Product Composite
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* AI Endpoint & Failover Selector */}
            <div className="space-y-2 pt-1 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <label
                  htmlFor="ai-endpoint-select"
                  className="text-sm font-medium text-slate-900 dark:text-slate-100"
                >
                  AI Image Endpoint
                </label>
                <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                  {endpoints.filter((ep) => ep.configured).length} active
                </span>
              </div>
              <select
                id="ai-endpoint-select"
                value={selectedEndpointId}
                onChange={(e) => setSelectedEndpointId(e.target.value)}
                className="w-full rounded-lg border border-slate-300 dark:border-slate-700/80 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-xs font-medium text-slate-900 dark:text-slate-100 focus:outline-none focus:ring-2 focus:ring-blue-500"
              >
                <option value="auto">Auto (Try Configured Endpoints in Order)</option>
                {endpoints.map((ep) => (
                  <option key={ep.id} value={ep.id} disabled={!ep.configured}>
                    {ep.label} · {ep.model} {ep.configured ? '(Ready)' : '(Add in .env)'}
                  </option>
                ))}
              </select>
              <label className="inline-flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 cursor-pointer">
                <input
                  type="checkbox"
                  checked={autoFailover}
                  onChange={(e) => setAutoFailover(e.target.checked)}
                  className="rounded border-slate-300 dark:border-slate-700 text-blue-600 focus:ring-blue-500"
                />
                Auto-failover to next configured AI endpoint if quota is full
              </label>
            </div>

            {endpointNotice && (
              <div className="p-3 rounded-lg border border-blue-500/30 bg-blue-500/10 text-xs text-blue-700 dark:text-blue-300">
                {endpointNotice}
              </div>
            )}

            {hasServerApiKey === false && (
              <div className="p-3.5 rounded-lg border border-amber-300/70 dark:border-amber-700/60 bg-amber-50/70 dark:bg-amber-950/30 text-xs text-amber-900 dark:text-amber-200 flex items-start gap-2.5">
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-amber-600 dark:text-amber-400" />
                <div className="space-y-1">
                  <p className="font-medium">No AI endpoint configured yet</p>
                  <p className="text-amber-800/90 dark:text-amber-300/90">
                    Add <span className="font-mono">GEMINI_API_KEY</span>, <span className="font-mono">OPENAI_API_KEY</span>, <span className="font-mono">HF_API_TOKEN</span>, or <span className="font-mono">CUSTOM_AI_IMAGE_URL</span> in Settings &gt; Secrets or your local <span className="font-mono">.env</span> file. Local image inspection and the full QR suite work offline right now.
                  </p>
                </div>
              </div>
            )}

            {errorMessage && (
              <div
                role="alert"
                className="p-3.5 rounded-lg border border-red-300 dark:border-red-800/70 bg-red-50 dark:bg-red-950/30 text-xs text-red-800 dark:text-red-200 flex items-start gap-2.5"
              >
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600 dark:text-red-400" />
                <span>{errorMessage}</span>
              </div>
            )}
          </div>

          <button
            type="submit"
            disabled={isGenerating || !prompt.trim()}
            className="w-full py-3 px-4 rounded-lg komas-brand-gradient hover:brightness-110 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-semibold transition-all flex items-center justify-center gap-2 cursor-pointer shadow-sm ring-1 ring-amber-400/35"
          >
            {isGenerating ? (
              <>
                <Loader2 className="w-4 h-4 animate-spin" />
                Rendering {imageSize} Frame...
              </>
            ) : (
              <>
                <RefreshCw className="w-4 h-4" />
                Generate {imageSize} Image
              </>
            )}
          </button>
        </form>

        {/* Right Preview Stage */}
        <div className="lg:col-span-7 flex flex-col rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden">
          {/* Stage Top Toolbar */}
          <div className="px-5 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-400 min-w-0">
              <span className="font-medium text-slate-900 dark:text-slate-100 truncate max-w-[200px]">
                {activeImage.title || 'Generated Output'}
              </span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeImage.imageSize}</span>
              <span aria-hidden="true">·</span>
              <span className="font-mono tabular-nums">{activeImage.aspectRatio}</span>
              {naturalDims && (
                <>
                  <span aria-hidden="true">·</span>
                  <span className="font-mono tabular-nums">
                    {naturalDims.w}×{naturalDims.h}
                  </span>
                </>
              )}
            </div>

            <div className="flex flex-wrap items-center gap-2 shrink-0">
              <button
                type="button"
                onClick={() => {
                  appendSampleFromUrl(
                    activeImage.imageDataUrl,
                    activeImage.title || 'Sample Frame',
                    sampleImages.length === 0 ? 'Subject' : 'Reference',
                    false
                  );
                }}
                disabled={sampleImages.length >= MAX_SAMPLE_IMAGES}
                title="Add current preview into Sample & Combine Images tray"
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 disabled:opacity-40 transition-colors inline-flex items-center gap-1 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                Add Sample
              </button>

              <button
                type="button"
                onClick={() => {
                  setPrompt(activeImage.prompt);
                  setImageSize(activeImage.imageSize);
                  setAspectRatio(activeImage.aspectRatio);
                  appendSampleFromUrl(
                    activeImage.imageDataUrl,
                    activeImage.title || 'Style Reference',
                    'Style',
                    true
                  );
                  setReusedStyle(true);
                  setTimeout(() => setReusedStyle(false), 1800);
                  promptInputRef.current?.focus();
                }}
                title="Copy prompt, size, aspect ratio, and attach as reference image"
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-blue-500/40 bg-blue-600/10 text-blue-600 dark:text-blue-400 hover:bg-blue-600/20 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {reusedStyle ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Layers className="w-3.5 h-3.5" />}
                {reusedStyle ? 'Style Copied' : 'Reuse Style'}
              </button>

              <button
                type="button"
                onClick={() => setZoomFit((z) => (z === 'contain' ? 'cover' : 'contain'))}
                title="Toggle fit or fill"
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Maximize2 className="w-3.5 h-3.5" />
                {zoomFit === 'contain' ? 'Fit' : 'Fill'}
              </button>

              <button
                type="button"
                onClick={handleCopyImage}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                {copied ? <Check className="w-3.5 h-3.5 text-emerald-500" /> : <Copy className="w-3.5 h-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>

              <button
                type="button"
                onClick={() => onUseAsQrLogo(activeImage.imageDataUrl)}
                className="px-2.5 py-1.5 text-xs font-medium rounded-md border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <QrCode className="w-3.5 h-3.5" />
                Use as QR Logo
              </button>

              <button
                type="button"
                onClick={() => handleDownload('png')}
                className="px-3 py-1.5 text-xs font-medium rounded-md bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-950 hover:bg-slate-800 dark:hover:bg-white transition-colors inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Download className="w-3.5 h-3.5" />
                PNG
              </button>
            </div>
          </div>

          {/* Image Viewport */}
          <div className="relative flex-1 min-h-[380px] lg:min-h-[480px] bg-slate-100 dark:bg-[#060E17] flex items-center justify-center overflow-hidden">
            {isGenerating && (
              <div className="absolute inset-0 z-10 bg-slate-950/60 backdrop-blur-sm flex flex-col items-center justify-center gap-3 text-white">
                <Loader2 className="w-8 h-8 animate-spin text-blue-400" />
                <p className="text-sm font-medium">
                  Generating {imageSize} asset ({aspectRatio})...
                </p>
              </div>
            )}

            {failedImages[activeImage.id] ? (
              <div className="p-8 text-center space-y-2 max-w-sm">
                <ImagePlus className="w-8 h-8 mx-auto text-slate-400" />
                <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
                  {activeImage.title || 'Studio Preview'}
                </p>
                <p className="text-xs text-slate-500">
                  Image preview unavailable. Load a local file or generate a new frame.
                </p>
              </div>
            ) : (
              <img
                src={activeImage.imageDataUrl}
                alt={activeImage.prompt}
                referrerPolicy="no-referrer"
                onLoad={(e) => {
                  const img = e.currentTarget;
                  setNaturalDims({ w: img.naturalWidth, h: img.naturalHeight });
                }}
                onError={() =>
                  setFailedImages((prev) => ({ ...prev, [activeImage.id]: true }))
                }
                className={`w-full h-full max-h-[560px] transition-transform duration-200 ${
                  zoomFit === 'cover' ? 'object-cover' : 'object-contain p-4'
                }`}
              />
            )}
          </div>

          {/* Prompt Caption Bar */}
          <div className="px-5 py-3.5 border-t border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-[#0D1017] flex items-center justify-between gap-4">
            <p className="text-xs text-slate-600 dark:text-slate-400 line-clamp-2">
              {activeImage.prompt}
            </p>
            <button
              type="button"
              onClick={() => handleDownload('webp')}
              className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline whitespace-nowrap shrink-0 cursor-pointer"
            >
              Export WebP
            </button>
          </div>
        </div>
      </div>

      {/* Studio Presets & Recent Frames */}
      <section aria-labelledby="recent-frames-heading" className="space-y-4 pt-2">
        <div className="flex items-center justify-between">
          <h2
            id="recent-frames-heading"
            className="font-display text-lg font-semibold text-slate-900 dark:text-white"
          >
            Studio Frames &amp; Prompt Starters
          </h2>
          <span className="text-xs text-slate-500 dark:text-slate-400">
            Click any frame to inspect or load its prompt
          </span>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {recentGallery.map((item) => {
            const isSelected = activeImage.id === item.id;
            return (
              <div
                key={item.id}
                className={`group rounded-xl overflow-hidden border transition-colors bg-white dark:bg-[#0B1520] flex flex-col ${
                  isSelected
                    ? 'border-blue-600 dark:border-blue-500'
                    : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                }`}
              >
                <button
                  type="button"
                  onClick={() => {
                    setActiveImage(item);
                    setPrompt(item.prompt);
                    setImageSize(item.imageSize);
                    setAspectRatio(item.aspectRatio);
                    setNaturalDims(null);
                  }}
                  className="text-left cursor-pointer w-full"
                >
                  <div className="aspect-[4/3] bg-slate-100 dark:bg-[#060E17] overflow-hidden">
                    {failedImages[item.id] ? (
                      <div className="w-full h-full flex items-center justify-center text-xs text-slate-500">
                        Preview unavailable
                      </div>
                    ) : (
                      <img
                        src={item.imageDataUrl}
                        alt={item.title || item.prompt}
                        referrerPolicy="no-referrer"
                        onError={() =>
                          setFailedImages((prev) => ({ ...prev, [item.id]: true }))
                        }
                        className="w-full h-full object-cover group-hover:scale-[1.02] transition-transform duration-200"
                      />
                    )}
                  </div>
                </button>
                <div className="p-4 space-y-2 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="text-xs text-slate-500 dark:text-slate-400 flex items-center gap-2 font-mono tabular-nums">
                      <span>{item.isShowcase ? 'Studio Preset' : 'Generated'}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.imageSize}</span>
                      <span aria-hidden="true">·</span>
                      <span>{item.aspectRatio}</span>
                    </div>
                    <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                      {item.title || item.prompt}
                    </p>
                  </div>
                  <div className="pt-2 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setActiveImage(item);
                        setPrompt(item.prompt);
                        setImageSize(item.imageSize);
                        setAspectRatio(item.aspectRatio);
                        setNaturalDims(null);
                      }}
                      className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                    >
                      Inspect
                    </button>
                    <button
                      type="button"
                      disabled={sampleImages.length >= MAX_SAMPLE_IMAGES}
                      onClick={() =>
                        appendSampleFromUrl(
                          item.imageDataUrl,
                          item.title || 'Sample Frame',
                          sampleImages.length === 0 ? 'Subject' : 'Reference',
                          false
                        )
                      }
                      className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline disabled:opacity-40 inline-flex items-center gap-1 cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      Add as Sample
                    </button>
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </section>
    </div>
  );
}
