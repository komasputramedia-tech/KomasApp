import { useEffect, useState } from 'react';
import { Database, Plus, Trash2 } from 'lucide-react';
import type { PluginComponentProps, PluginDataRecord } from '../types';

interface SampleItemPayload extends Record<string, unknown> {
  note: string;
  category: string;
}

/**
 * Starter Template for New Komas Kroma Studio Plugins.
 * Copy this folder to src/plugins/<your-plugin-id>/ and register it in src/plugins/registry.ts.
 */
export function SamplePlugin({ pluginId, card, storage }: PluginComponentProps) {
  const [records, setRecords] = useState<PluginDataRecord<SampleItemPayload>[]>([]);
  const [title, setTitle] = useState('');
  const [note, setNote] = useState('');
  const [loading, setLoading] = useState(true);

  const reload = async () => {
    setLoading(true);
    try {
      const list = await storage.listRecords<SampleItemPayload>(50);
      setRecords(list);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void reload();
  }, [pluginId]);

  const handleAdd = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    await storage.saveRecord<SampleItemPayload>({
      recordKey: `item-${Date.now()}`,
      title: title.trim(),
      payload: {
        note: note.trim(),
        category: 'General',
      },
      visibility: 'team',
    });
    setTitle('');
    setNote('');
    await reload();
  };

  return (
    <div className="max-w-4xl mx-auto px-4 sm:px-8 py-8 space-y-6">
      <div className="p-6 rounded-2xl border border-emerald-600/20 dark:border-emerald-500/30 bg-white dark:bg-[#0B1520] space-y-2">
        <div className="inline-flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-[#008744] dark:text-emerald-400">
          <Database className="w-4 h-4" />
          <span>{card.badge || 'Plugin Template'}</span>
        </div>
        <h1 className="font-display text-2xl font-bold text-slate-900 dark:text-white">
          {card.title}
        </h1>
        <p className="text-sm text-slate-600 dark:text-slate-300">
          Connected to the Central Plugin Store (<code className="font-mono">{pluginId}</code>) across Local PC SQLite &amp; Central Firestore.
        </p>
      </div>

      <form
        onSubmit={handleAdd}
        className="p-5 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] grid grid-cols-1 sm:grid-cols-12 gap-3 items-end"
      >
        <div className="sm:col-span-5 space-y-1">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Title</label>
          <input
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Record title"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-5 space-y-1">
          <label className="text-xs font-medium text-slate-700 dark:text-slate-300">Note</label>
          <input
            type="text"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Optional details"
            className="w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-[#060E17] px-3 py-2 text-sm"
          />
        </div>
        <div className="sm:col-span-2">
          <button
            type="submit"
            className="w-full py-2 px-3 rounded-lg komas-brand-gradient text-white text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            Save
          </button>
        </div>
      </form>

      <div className="space-y-2">
        {loading ? (
          <p className="text-sm text-slate-500">Loading records…</p>
        ) : records.length === 0 ? (
          <p className="text-sm text-slate-500">No records saved yet.</p>
        ) : (
          records.map((rec) => (
            <div
              key={rec.id}
              className="p-4 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] flex items-center justify-between gap-3"
            >
              <div>
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  {rec.title}
                </h2>
                {rec.payload.note && (
                  <p className="text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                    {rec.payload.note}
                  </p>
                )}
              </div>
              <button
                type="button"
                onClick={async () => {
                  await storage.deleteRecord(rec.id);
                  await reload();
                }}
                aria-label="Delete record"
                className="p-2 rounded-lg border border-slate-200 dark:border-slate-700 text-red-500 hover:bg-red-500/10 cursor-pointer"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          ))
        )}
      </div>
    </div>
  );
}
