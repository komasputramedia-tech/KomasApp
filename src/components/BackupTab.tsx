import React, { useRef, useState } from 'react';
import { lsGet, lsSet, triggerDownload } from '../services/storage';

interface BackupTabProps {
  embedded?: boolean;
  onSettingsRestored: () => void;
  onLog: (cat: 'EXPORT' | 'DATA', action: string, detail: string) => void;
}

const BACKUP_KEYS = [
  'oh_logo_v1',
  'rc_brands',
  'rc_brands_dismissed',
  'rc_memory',
  'rc_company',
  'rc_title',
  'rc_logo',
  'bs_rules',
  'bs_branches',
  'bs_company',
  'bs_title',
  'bs_logo',
  'bs_bank',
  'vm_map_v1',
];

export const BackupTab: React.FC<BackupTabProps> = ({
  embedded = false,
  onSettingsRestored,
  onLog,
}) => {
  const fileRef = useRef<HTMLInputElement>(null);
  const [msg, setMsg] = useState('');

  const handleExport = () => {
    const data: Record<string, string> = {};
    BACKUP_KEYS.forEach((k) => {
      const v = lsGet(k);
      if (v != null) data[k] = v;
    });
    const payload = {
      app: 'Office Paperwork Helper',
      version: 1,
      exportedAt: new Date().toISOString(),
      settings: data,
    };
    const fn = `Office-Paperwork-Settings_${new Date().toISOString().slice(0, 10)}.json`;
    triggerDownload(fn, JSON.stringify(payload, null, 2));
    setMsg(`Saved ${Object.keys(data).length} setting entries to ${fn}.`);
    onLog('EXPORT', 'Saved settings backup', fn);
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const f = e.target.files?.[0];
    e.target.value = '';
    if (!f) return;
    try {
      const parsed = JSON.parse(await f.text());
      const settings = parsed?.settings;
      if (!settings || typeof settings !== 'object') {
        setMsg('This file does not look like a valid settings backup.');
        return;
      }
      let count = 0;
      BACKUP_KEYS.forEach((k) => {
        if (typeof settings[k] === 'string') {
          lsSet(k, settings[k]);
          count++;
        }
      });
      onSettingsRestored();
      setMsg(`Loaded ${count} setting entries from ${f.name}.`);
      onLog('DATA', 'Restored settings backup', `${f.name} (${count} keys)`);
    } catch {
      setMsg('Could not read that JSON file.');
    }
  };

  const body = (
    <div className={embedded ? 'oh-panel rounded-xl p-5 space-y-4' : 'max-w-[1100px] mx-auto px-4 py-6 pb-16'}>
      {embedded && (
        <div>
          <h2 className="font-display text-base font-semibold">
            Backup of your settings
          </h2>
          <p className="text-xs text-[var(--muted)] mt-0.5">
            Keep your brand list, product memory and rules safe, or move them to another computer.
          </p>
        </div>
      )}
      <p className="text-sm text-[var(--muted)] max-w-2xl mb-5">
        Your brand list, product memory, category rules, branch names, company names and logos are kept locally for fast browser lookup. Save them to a file now and then. Receipts, statements, user accounts and API keys are not included in this file.
      </p>

      <div className="flex flex-wrap gap-3">
        <button
          type="button"
          onClick={handleExport}
          className="px-4 py-2 rounded-lg oh-btn-primary text-sm cursor-pointer"
        >
          Save settings file
        </button>
        <button
          type="button"
          onClick={() => fileRef.current?.click()}
          className="px-4 py-2 rounded-lg oh-btn-alt text-sm cursor-pointer"
        >
          Load settings file
        </button>
        <input
          ref={fileRef}
          type="file"
          accept="application/json,.json"
          onChange={handleImport}
          hidden
        />
      </div>

      {msg && <p className="text-sm text-[var(--muted)] mt-4">{msg}</p>}
    </div>
  );

  if (embedded) return body;

  return (
    <section>
      <header className="oh-header-grad px-4 py-7">
        <div className="max-w-[1100px] mx-auto">
          <h1 className="font-display text-2xl font-bold tracking-tight">
            Backup of your settings
          </h1>
          <p className="text-sm text-white/90 mt-1 max-w-2xl">
            Keep your brand list, product memory and rules safe, or move them to another computer.
          </p>
        </div>
      </header>
      {body}
    </section>
  );
};

