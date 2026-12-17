import React, { useState } from 'react';
import { Database, KeyRound, ShieldCheck, X } from 'lucide-react';
import type { AccentTheme, SessionState, ThemeMode } from '../types/app';
import { ROLE_LABELS } from '../services/auth';
import type { BackendMode } from '../services/runtimeMode';

interface ProfileModalProps {
  session: SessionState;
  backendMode: BackendMode;
  theme: ThemeMode;
  accentTheme: AccentTheme;
  themeEnabled: boolean;
  onChangeTheme: (mode: ThemeMode) => void;
  onChangeAccentTheme: (accent: AccentTheme) => void;
  onChangeLocalPassword?: (currentPassword: string, newPassword: string) => Promise<void>;
  onClose: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  session,
  backendMode,
  theme,
  accentTheme,
  themeEnabled,
  onChangeTheme,
  onChangeAccentTheme,
  onChangeLocalPassword,
  onClose,
}) => {
  const [curPw, setCurPw] = useState('');
  const [newPw, setNewPw] = useState('');
  const [pwMsg, setPwMsg] = useState<{ text: string; tone: 'ok' | 'bad' } | null>(null);
  const [savingPw, setSavingPw] = useState(false);

  const handlePwSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!onChangeLocalPassword) return;
    setPwMsg(null);
    setSavingPw(true);
    try {
      await onChangeLocalPassword(curPw, newPw);
      setCurPw('');
      setNewPw('');
      setPwMsg({ text: 'Password updated.', tone: 'ok' });
    } catch (err: unknown) {
      setPwMsg({
        text: err instanceof Error ? err.message : 'Could not update password.',
        tone: 'bad',
      });
    } finally {
      setSavingPw(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="pm-title"
    >
      <div className="oh-panel rounded-2xl max-w-md w-full p-6 shadow-xl">
        <div className="flex items-center justify-between gap-4 mb-1">
          <h3 id="pm-title" className="font-display text-lg font-bold">
            Account &amp; Preferences
          </h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="p-1.5 rounded-lg text-[var(--muted)] hover:text-[var(--ink)] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        <p className="text-xs text-[var(--muted)] mb-4">
          Signed in as <strong className="text-[var(--ink)]">{session.name}</strong> ({session.username} · {ROLE_LABELS[session.role]})
        </p>

        {themeEnabled && (
          <div className="space-y-3 mb-4">
            <div>
              <div className="text-xs font-semibold text-[var(--muted)] mb-1.5">
                Appearance
              </div>
              <div className="inline-flex border border-[var(--line)] rounded-lg overflow-hidden bg-[var(--field)]">
                {(['light', 'dark', 'system'] as ThemeMode[]).map((m) => (
                  <button
                    key={m}
                    type="button"
                    onClick={() => onChangeTheme(m)}
                    className={`px-3.5 py-1.5 text-xs font-medium capitalize cursor-pointer transition-colors ${
                      theme === m
                        ? 'bg-[var(--accent)] text-[var(--accent-ink)]'
                        : 'text-[var(--muted)] hover:text-[var(--ink)]'
                    }`}
                  >
                    {m}
                  </button>
                ))}
              </div>
            </div>

            <div>
              <div className="text-xs font-semibold text-[var(--muted)] mb-1.5">
                Color Theme
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeAccentTheme('teal')}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium text-left cursor-pointer transition-colors ${
                    accentTheme === 'teal'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--ink)] font-semibold'
                      : 'border-[var(--line)] bg-[var(--field)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-4 h-4 rounded-sm oh-swatch-emerald shrink-0 border border-black/15"
                  />
                  <span className="truncate">Emerald Green</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeAccentTheme('komas')}
                  className={`flex items-center gap-2 px-3 py-2 rounded-lg border text-xs font-medium text-left cursor-pointer transition-colors ${
                    accentTheme === 'komas'
                      ? 'border-[var(--accent)] bg-[var(--accent)]/10 text-[var(--ink)] font-semibold'
                      : 'border-[var(--line)] bg-[var(--field)] text-[var(--muted)] hover:text-[var(--ink)]'
                  }`}
                >
                  <span
                    aria-hidden="true"
                    className="w-4 h-4 rounded-sm oh-swatch-komas shrink-0 border border-black/15"
                  />
                  <span className="truncate">Komas · Gold</span>
                </button>
              </div>
            </div>
          </div>
        )}

        {backendMode === 'local' && onChangeLocalPassword && (
          <form
            onSubmit={handlePwSubmit}
            className="mb-4 rounded-xl border border-[var(--line)] bg-[var(--field)] p-3.5 space-y-2.5"
          >
            <div className="text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5">
              <KeyRound className="w-3.5 h-3.5 text-[var(--accent)]" />
              <span>Change Local Password</span>
            </div>
            <input
              type="password"
              required
              value={curPw}
              onChange={(e) => setCurPw(e.target.value)}
              placeholder="Current password"
              autoComplete="current-password"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--line)] text-xs"
            />
            <input
              type="password"
              required
              minLength={6}
              value={newPw}
              onChange={(e) => setNewPw(e.target.value)}
              placeholder="New password (min 6 chars)"
              autoComplete="new-password"
              className="w-full px-2.5 py-1.5 rounded-lg bg-[var(--panel)] border border-[var(--line)] text-xs"
            />
            <div className="flex items-center justify-between gap-2">
              {pwMsg ? (
                <span
                  className={`text-[11px] ${
                    pwMsg.tone === 'ok' ? 'text-[var(--ok)]' : 'text-[var(--bad)]'
                  }`}
                >
                  {pwMsg.text}
                </span>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={savingPw}
                className="px-3 py-1 rounded-md oh-btn-alt text-xs cursor-pointer disabled:opacity-60"
              >
                {savingPw ? 'Updating…' : 'Update password'}
              </button>
            </div>
          </form>
        )}

        <div className="rounded-xl border border-[var(--line)] bg-[var(--field)] p-3.5 text-xs text-[var(--muted)] flex items-start gap-2.5">
          {backendMode === 'local' ? (
            <Database className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          ) : (
            <ShieldCheck className="w-4 h-4 text-[var(--accent)] shrink-0 mt-0.5" />
          )}
          <div>
            {backendMode === 'local' ? (
              <>
                Running in <strong>Local SQLite Standalone Mode</strong> on this PC. Workspace roles and user accounts are managed in <strong>Admin &amp; Settings → Users</strong>.
              </>
            ) : (
              <>
                Authentication is managed through your Google Account. Workspace role changes and access controls are updated in <strong>Admin &amp; Settings → Users</strong>.
              </>
            )}
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 pt-4">
          <button
            type="button"
            onClick={onClose}
            className="px-4 py-1.5 rounded-lg oh-btn-primary text-xs cursor-pointer"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};


