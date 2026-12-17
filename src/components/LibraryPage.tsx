import {
  BarChart3,
  Copy,
  Download,
  Layers,
  Pencil,
  Settings,
  Trash2,
} from 'lucide-react';
import type {
  DecodedQrRecord,
  GeneratedImageRecord,
  SavedQrRecord,
} from '../types/studio';

interface LibraryPageProps {
  savedImages: GeneratedImageRecord[];
  savedQrCodes: SavedQrRecord[];
  scanHistory: DecodedQrRecord[];
  onDeleteImage: (id: string) => void;
  onDeleteQr: (id: string) => void;
  onDeleteScan: (id: string) => void;
  onClearAll: () => void;
  onSendQrToGenerator: (payload: string) => void;
  onOpenSavedQr: (record: SavedQrRecord) => void;
  onReuseQrStyleForNewUrl: (record: SavedQrRecord) => void;
  onDuplicateQr: (record: SavedQrRecord) => void;
  onReuseImageStyle: (record: GeneratedImageRecord) => void;
  onDuplicateImage: (record: GeneratedImageRecord) => void;
  onUseImageAsLogo: (dataUrl: string) => void;
  onOpenSettings?: () => void;
}

export function LibraryPage({
  savedImages,
  savedQrCodes,
  scanHistory,
  onDeleteImage,
  onDeleteQr,
  onDeleteScan,
  onClearAll,
  onSendQrToGenerator,
  onOpenSavedQr,
  onReuseQrStyleForNewUrl,
  onDuplicateQr,
  onReuseImageStyle,
  onDuplicateImage,
  onUseImageAsLogo,
  onOpenSettings,
}: LibraryPageProps) {

  const handleExportJsonBackup = () => {
    const bundle = {
      exportedAt: new Date().toISOString(),
      savedImages,
      savedQrCodes,
      scanHistory,
    };
    const blob = new Blob([JSON.stringify(bundle, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `komas-kroma-studio-local-backup-${Date.now()}.json`;
    a.click();
    URL.revokeObjectURL(url);
  };

  const totalCount = savedImages.length + savedQrCodes.length + scanHistory.length;

  return (
    <div className="max-w-[1440px] mx-auto px-4 sm:px-8 py-6 sm:py-8 space-y-10">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-end justify-between gap-4 pb-6 border-b border-slate-200 dark:border-slate-800/80">
        <div className="space-y-1.5 max-w-2xl">
          <h1 className="font-display text-2xl sm:text-3xl font-bold tracking-tight text-slate-900 dark:text-white [text-wrap:balance]">
            Local Library
          </h1>
          <p className="text-sm sm:text-base text-slate-600 dark:text-slate-400">
            All generated images, custom QR codes, and scan records persist directly in your browser storage. Duplicate or reuse any saved style in one click.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {onOpenSettings && (
            <button
              type="button"
              onClick={onOpenSettings}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Settings className="w-3.5 h-3.5" />
              Settings &amp; Links
            </button>
          )}

          <button
            type="button"
            onClick={handleExportJsonBackup}
            className="px-3.5 py-2 text-xs font-medium rounded-lg border border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
          >
            <Download className="w-3.5 h-3.5" />
            Export JSON Backup
          </button>

          {totalCount > 0 && (
            <button
              type="button"
              onClick={onClearAll}
              className="px-3.5 py-2 text-xs font-medium rounded-lg border border-red-300 dark:border-red-900/60 text-red-600 dark:text-red-400 hover:bg-red-50 dark:hover:bg-red-950/30 inline-flex items-center gap-1.5 whitespace-nowrap cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
              Clear Local History
            </button>
          )}
        </div>
      </div>

      {/* Saved QR Codes */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Saved QR Codes
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {savedQrCodes.length} items
          </span>
        </div>

        {savedQrCodes.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No saved QR codes yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Design a QR code in the QR Generator and click Save to keep it here locally.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-5">
            {savedQrCodes.map((qr) => (
              <div
                key={qr.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col"
              >
                <div className="p-5 bg-slate-100 dark:bg-[#060E17] flex items-center justify-center">
                  <img
                    src={qr.previewDataUrl}
                    alt={qr.label}
                    referrerPolicy="no-referrer"
                    className="w-36 h-36 rounded-md object-contain"
                  />
                </div>
                <div className="p-4 flex-1 flex flex-col justify-between gap-3">
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      {qr.payloadType.toUpperCase()} · {qr.design.sizePx}px
                    </div>
                    <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                      {qr.label}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onOpenSavedQr(qr)}
                        title="Edit this QR code in QR Generator and update it in place"
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                        Edit
                      </button>
                      <button
                        type="button"
                        onClick={() => onReuseQrStyleForNewUrl(qr)}
                        title="Keep this QR style & format and enter a new URL"
                        className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Reuse for URL
                      </button>
                      {onOpenSettings && qr.payload.includes('/r/') && (
                        <button
                          type="button"
                          onClick={onOpenSettings}
                          title="Edit target URL, pause/delete, or view click analytics in Settings"
                          className="text-xs font-medium text-emerald-600 dark:text-emerald-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                        >
                          <BarChart3 className="w-3.5 h-3.5" />
                          Clicks
                        </button>
                      )}
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicateQr(qr)}
                        aria-label="Duplicate saved QR"
                        title="Duplicate in Library"
                        className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteQr(qr.id)}
                        aria-label="Delete saved QR"
                        title="Delete from Library"
                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Saved Generated Images */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            Generated Image History
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {savedImages.length} items
          </span>
        </div>

        {savedImages.length === 0 ? (
          <div className="p-8 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center space-y-2">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-300">
              No generated images saved yet
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Images rendered in the Image Studio automatically appear here for quick export or QR emblem use.
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {savedImages.map((img) => (
              <div
                key={img.id}
                className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-hidden flex flex-col"
              >
                <div className="aspect-[4/3] bg-slate-100 dark:bg-[#060E17] overflow-hidden">
                  <img
                    src={img.imageDataUrl}
                    alt={img.prompt}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover"
                  />
                </div>
                <div className="p-4 space-y-3 flex-1 flex flex-col justify-between">
                  <div className="space-y-1">
                    <div className="text-[11px] font-mono tabular-nums text-slate-500">
                      {img.imageSize} · {img.aspectRatio}
                    </div>
                    <p className="text-xs text-slate-800 dark:text-slate-200 line-clamp-2">
                      {img.prompt}
                    </p>
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-200 dark:border-slate-800">
                    <div className="flex flex-wrap items-center gap-3">
                      <button
                        type="button"
                        onClick={() => onReuseImageStyle(img)}
                        title="Open in Image Studio with same prompt, size, aspect ratio, and reference"
                        className="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline inline-flex items-center gap-1 cursor-pointer"
                      >
                        <Layers className="w-3.5 h-3.5" />
                        Reuse Style
                      </button>
                      <button
                        type="button"
                        onClick={() => onUseImageAsLogo(img.imageDataUrl)}
                        className="text-xs font-medium text-slate-700 dark:text-slate-300 hover:text-blue-600 dark:hover:text-blue-400 cursor-pointer"
                      >
                        Use as QR Logo
                      </button>
                    </div>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => onDuplicateImage(img)}
                        aria-label="Duplicate image"
                        title="Duplicate in Library"
                        className="p-1 text-slate-400 hover:text-slate-900 dark:hover:text-white cursor-pointer"
                      >
                        <Copy className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteImage(img.id)}
                        aria-label="Delete image"
                        className="p-1 text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* Recent QR Scans Table */}
      <section className="space-y-4">
        <div className="flex items-center justify-between">
          <h2 className="font-display text-lg font-semibold text-slate-900 dark:text-white">
            QR Scan Log
          </h2>
          <span className="text-xs font-mono tabular-nums text-slate-500">
            {scanHistory.length} items
          </span>
        </div>

        {scanHistory.length === 0 ? (
          <div className="p-6 rounded-xl border border-dashed border-slate-300 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
            Scanned QR payloads from the QR Reader will be logged here.
          </div>
        ) : (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                  <th className="py-3 px-4 font-medium">Type</th>
                  <th className="py-3 px-4 font-medium">Payload</th>
                  <th className="py-3 px-4 font-medium">Source</th>
                  <th className="py-3 px-4 font-medium text-right">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                {scanHistory.map((scan) => (
                  <tr
                    key={scan.id}
                    className="hover:bg-slate-50 dark:hover:bg-slate-800/30 transition-colors"
                  >
                    <td className="py-3 px-4 font-mono uppercase text-slate-600 dark:text-slate-300 whitespace-nowrap">
                      {scan.kind}
                    </td>
                    <td className="py-3 px-4 font-mono text-slate-900 dark:text-slate-100 max-w-md truncate">
                      {scan.payload}
                    </td>
                    <td className="py-3 px-4 text-slate-500 whitespace-nowrap">
                      {scan.source}
                    </td>
                    <td className="py-3 px-4 text-right whitespace-nowrap space-x-3">
                      <button
                        type="button"
                        onClick={() => onSendQrToGenerator(scan.payload)}
                        className="text-blue-600 dark:text-blue-400 hover:underline font-medium cursor-pointer"
                      >
                        Recreate
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteScan(scan.id)}
                        className="text-slate-400 hover:text-red-500 cursor-pointer"
                      >
                        Delete
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  );
}
