import React, { useState } from 'react';
import { ArrowLeft, Database, Laptop, Lock, LogOut, Moon, RefreshCw, ShieldCheck, Sun, UserPlus } from 'lucide-react';
import type { AccentTheme, ThemeMode } from '../types/app';
import type { BackendMode } from '../services/runtimeMode';

interface LoginGateProps {
  appName?: string;
  theme: ThemeMode;
  accentTheme: AccentTheme;
  themeEnabled: boolean;
  logoSrc: string;
  envLabel: string;
  authError: string | null;
  signedInCloudEmail?: string | null;
  backendMode: BackendMode;
  standaloneForced: boolean;
  localInitialized: boolean;
  localDbPath: string;
  onCycleTheme: () => void;
  onToggleAccentTheme: () => void;
  onSwitchBackendMode: (mode: BackendMode) => void;
  onGoogleLogin: () => Promise<string | null>;
  onRetryCloudLogin?: () => Promise<void> | void;
  onCloudSignOut?: () => Promise<void> | void;
  onLocalSetupAdmin: (input: {
    username: string;
    name: string;
    password: string;
  }) => Promise<string | null>;
  onLocalLogin: (input: { username: string; password: string }) => Promise<string | null>;
  onLocalRegister: (input: {
    username: string;
    name: string;
    password: string;
  }) => Promise<string | null>;
  onBackToDirectory?: () => void;
}

export const LoginGate: React.FC<LoginGateProps> = ({
  appName,
  theme,
  accentTheme,
  themeEnabled,
  logoSrc,
  envLabel,
  authError,
  signedInCloudEmail,
  backendMode,
  standaloneForced,
  localInitialized,
  localDbPath,
  onCycleTheme,
  onToggleAccentTheme,
  onSwitchBackendMode,
  onGoogleLogin,
  onRetryCloudLogin,
  onCloudSignOut,
  onLocalSetupAdmin,
  onLocalLogin,
  onLocalRegister,
  onBackToDirectory,
}) => {
  const [localError, setLocalError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  // Local auth form state
  const [localAuthTab, setLocalAuthTab] = useState<'login' | 'register'>('login');
  const [username, setUsername] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');

  const displayAppName = (appName || '').trim() || 'Office Paperwork Helper';
  const brandInitials =
    displayAppName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((w) => w[0])
      .join('')
      .toUpperCase() || 'OP';

  const ThemeIcon = theme === 'dark' ? Moon : theme === 'light' ? Sun : Laptop;
  const themeLabel =
    theme === 'dark' ? 'Dark' : theme === 'light' ? 'Light' : 'System';
  const isKomas = accentTheme === 'komas';

  const error = localError || authError;

  const handleGoogleSignIn = async () => {
    setLocalError(null);
    setSubmitting(true);
    try {
      const err = await onGoogleLogin();
      if (err) setLocalError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const handleLocalSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setLocalError(null);

    if (!localInitialized) {
      if (password !== confirmPw) {
        setLocalError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const err = await onLocalSetupAdmin({
          username,
          name: displayName || username,
          password,
        });
        if (err) setLocalError(err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (localAuthTab === 'register') {
      if (password !== confirmPw) {
        setLocalError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const err = await onLocalRegister({
          username,
          name: displayName || username,
          password,
        });
        if (err) setLocalError(err);
      } finally {
        setSubmitting(false);
      }
      return;
    }

    setSubmitting(true);
    try {
      const err = await onLocalLogin({ username, password });
      if (err) setLocalError(err);
    } finally {
      setSubmitting(false);
    }
  };

  const isLocal = backendMode === 'local';

  return (
    <div
      className="min-h-screen flex flex-col justify-between p-4 sm:p-5 overflow-x-hidden"
      style={{
        background:
          'radial-gradient(900px 500px at 10% -10%, color-mix(in srgb, var(--accent) 16%, transparent), transparent 60%), radial-gradient(700px 460px at 95% 110%, color-mix(in srgb, var(--accent2) 16%, transparent), transparent 60%), var(--bg)',
      }}
    >
      <header className="max-w-5xl w-full mx-auto flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-3 min-w-0">
          {logoSrc ? (
            <div className="w-8 h-8 rounded-lg bg-white border border-[var(--line)] flex items-center justify-center overflow-hidden p-0.5 shadow-sm shrink-0">
              <img
                src={logoSrc}
                alt="Workspace logo"
                referrerPolicy="no-referrer"
                className="max-w-full max-h-full object-contain"
              />
            </div>
          ) : (
            <div className="w-8 h-8 rounded-lg oh-header-grad flex items-center justify-center font-bold text-sm shadow-sm shrink-0">
              {brandInitials}
            </div>
          )}
          <span className="font-display font-semibold text-base tracking-tight truncate">
            {displayAppName}
          </span>
          {envLabel.trim() && (
            <span className="text-xs text-[var(--muted)] border-l border-[var(--line)] pl-3 shrink-0">
              {envLabel.trim()}
            </span>
          )}
        </div>
        <div className="flex flex-wrap items-center justify-end gap-2 shrink-0 max-w-full">
          {onBackToDirectory && (
            <button
              type="button"
              onClick={onBackToDirectory}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] text-xs font-medium hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
            >
              <ArrowLeft className="w-3.5 h-3.5" />
              <span>Main Directory</span>
            </button>
          )}
          {themeEnabled && (
            <>
              <button
                type="button"
                onClick={onToggleAccentTheme}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] text-xs font-medium hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Switch color theme between Emerald and Komas Gold"
              >
                <span
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 rounded-sm shrink-0 border border-black/15 ${
                    isKomas ? 'oh-swatch-komas' : 'oh-swatch-emerald'
                  }`}
                />
                <span>{isKomas ? 'Komas Gold' : 'Emerald'}</span>
              </button>
              <button
                type="button"
                onClick={onCycleTheme}
                className="inline-flex items-center gap-2 px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] text-xs font-medium hover:border-[var(--accent)] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
                aria-label="Switch light, dark, or system theme"
              >
                <ThemeIcon className="w-3.5 h-3.5" />
                <span>Theme: {themeLabel}</span>
              </button>
            </>
          )}
        </div>
      </header>

      <main className="max-w-5xl w-full mx-auto my-4 sm:my-6 rounded-2xl overflow-hidden oh-panel grid grid-cols-1 md:grid-cols-[minmax(0,1.08fr)_minmax(0,1fr)]">
        <div className="oh-header-grad oh-header-hero p-6 sm:p-8 md:p-10 min-w-0 flex flex-col justify-between relative overflow-hidden">
          <div>
            <div className="inline-flex items-center gap-2 text-xs font-medium bg-white/15 border border-white/20 px-3 py-1 rounded-md">
              <Lock className="w-3.5 h-3.5" />
              <span>
                {isLocal
                  ? 'Standalone Localhost · SQLite Offline'
                  : 'Protected Workspace · RBAC & Audit'}
              </span>
            </div>
            <h1 className="font-display text-2xl md:text-3xl font-bold tracking-tight mt-5 mb-3 text-balance leading-tight">
              Sign in to your back-office workspace
            </h1>
            <p className="text-sm text-white/90 leading-relaxed max-w-md">
              Process supplier receipts, bank statements, vending machine sales, and payment reconciliations with role-based permissions and a synchronized workspace audit trail.
            </p>
            <ul className="mt-7 space-y-3 text-sm">
              <li className="bg-white/10 border border-white/15 rounded-xl p-3">
                <div className="font-semibold">Role-Based Access Control</div>
                <div className="text-xs text-white/85 mt-0.5">
                  RACI &amp; RBAC menus tailored for Super Admin, Admin, Manager, Staff and Auditor roles.
                </div>
              </li>
              <li className="bg-white/10 border border-white/15 rounded-xl p-3">
                <div className="font-semibold">
                  {isLocal ? 'Built-in Local SQL Database' : 'Shared Cloud Workspace'}
                </div>
                <div className="text-xs text-white/85 mt-0.5">
                  {isLocal
                    ? 'Runs directly on localhost with an embedded SQLite database—no internet connection or external server required.'
                    : 'Sign in from any approved computer and continue working with your shared records, branding, and logs.'}
                </div>
              </li>
              <li className="bg-white/10 border border-white/15 rounded-xl p-3">
                <div className="font-semibold">Light, Dark &amp; System Theme</div>
                <div className="text-xs text-white/85 mt-0.5">
                  Switch effortlessly between crisp daylight and low-glare dark mode.
                </div>
              </li>
            </ul>
          </div>
          <p className="text-xs text-white/75 mt-8">
            {isLocal
              ? `Local SQLite persistence · ${localDbPath || 'data/workspace.db'}`
              : 'Authenticated via Google Sign-In with centralized role governance.'}
          </p>
        </div>

        <div className="p-6 sm:p-8 md:p-10 min-w-0 flex flex-col justify-center">
          {isLocal ? (
            <>
              <div className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-[var(--accent)] mb-1.5">
                <Database className="w-3.5 h-3.5" />
                <span>LOCAL STANDALONE · SQLITE DATABASE</span>
              </div>

              {!localInitialized ? (
                <>
                  <h2 className="font-display text-xl font-bold tracking-tight">
                    First-run local setup
                  </h2>
                  <p className="text-sm text-[var(--muted)] mt-1 mb-5">
                    Create your local <strong>Super Admin</strong> account to initialize the offline SQLite workspace.
                  </p>
                </>
              ) : (
                <>
                  <h2 className="font-display text-xl font-bold tracking-tight">
                    {localAuthTab === 'login' ? 'Sign in locally' : 'Create team account'}
                  </h2>
                  <p className="text-sm text-[var(--muted)] mt-1 mb-4">
                    {localAuthTab === 'login'
                      ? 'Sign in with your local workspace username and password.'
                      : 'New accounts start as Guest (View-Only) until approved by an Admin.'}
                  </p>
                  <div className="flex gap-1 p-1 rounded-lg bg-[var(--field)] border border-[var(--line)] mb-4">
                    <button
                      type="button"
                      onClick={() => {
                        setLocalAuthTab('login');
                        setLocalError(null);
                      }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors ${
                        localAuthTab === 'login'
                          ? 'bg-[var(--panel)] text-[var(--ink)] shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      Sign in
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setLocalAuthTab('register');
                        setLocalError(null);
                      }}
                      className={`flex-1 py-1.5 text-xs font-semibold rounded-md cursor-pointer transition-colors inline-flex items-center justify-center gap-1.5 ${
                        localAuthTab === 'register'
                          ? 'bg-[var(--panel)] text-[var(--ink)] shadow-sm'
                          : 'text-[var(--muted)] hover:text-[var(--ink)]'
                      }`}
                    >
                      <UserPlus className="w-3.5 h-3.5" />
                      <span>Register</span>
                    </button>
                  </div>
                </>
              )}

              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-lg text-sm border border-[var(--bad)] bg-[var(--badbg)] text-[var(--bad)] break-words [overflow-wrap:anywhere]"
                >
                  {error}
                </div>
              )}

              <form onSubmit={handleLocalSubmit} className="space-y-3">
                <div>
                  <label
                    htmlFor="loc-user"
                    className="block text-xs font-semibold text-[var(--muted)] mb-1"
                  >
                    Username
                  </label>
                  <input
                    id="loc-user"
                    type="text"
                    required
                    autoComplete="username"
                    value={username}
                    onChange={(e) => setUsername(e.target.value)}
                    placeholder="e.g. admin or ali"
                    className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                  />
                </div>

                {(!localInitialized || localAuthTab === 'register') && (
                  <div>
                    <label
                      htmlFor="loc-name"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Display name
                    </label>
                    <input
                      id="loc-name"
                      type="text"
                      value={displayName}
                      onChange={(e) => setDisplayName(e.target.value)}
                      placeholder="e.g. Ahmad / Store Manager"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="loc-pw"
                    className="block text-xs font-semibold text-[var(--muted)] mb-1"
                  >
                    Password (min 6 characters)
                  </label>
                  <input
                    id="loc-pw"
                    type="password"
                    required
                    minLength={6}
                    autoComplete={
                      !localInitialized || localAuthTab === 'register'
                        ? 'new-password'
                        : 'current-password'
                    }
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder="Enter password"
                    className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                  />
                </div>

                {(!localInitialized || localAuthTab === 'register') && (
                  <div>
                    <label
                      htmlFor="loc-pw2"
                      className="block text-xs font-semibold text-[var(--muted)] mb-1"
                    >
                      Confirm password
                    </label>
                    <input
                      id="loc-pw2"
                      type="password"
                      required
                      minLength={6}
                      autoComplete="new-password"
                      value={confirmPw}
                      onChange={(e) => setConfirmPw(e.target.value)}
                      placeholder="Re-enter password"
                      className="w-full px-3 py-2 rounded-lg oh-field text-sm"
                    />
                  </div>
                )}

                <button
                  type="submit"
                  disabled={submitting}
                  className="w-full py-2.5 px-4 rounded-xl oh-btn-primary text-sm font-semibold cursor-pointer disabled:opacity-60"
                >
                  {submitting
                    ? 'Please wait…'
                    : !localInitialized
                      ? 'Create Super Admin & Enter'
                      : localAuthTab === 'register'
                        ? 'Create Account'
                        : 'Sign in'}
                </button>
              </form>

              {!standaloneForced && (
                <div className="mt-5 pt-4 border-t border-[var(--line)] text-center">
                  <button
                    type="button"
                    onClick={() => {
                      setLocalError(null);
                      onSwitchBackendMode('firebase');
                    }}
                    className="text-xs text-[var(--accent)] hover:underline cursor-pointer"
                  >
                    Switch to Google Cloud Sign-In
                  </button>
                </div>
              )}
            </>
          ) : (
            <>
              <h2 className="font-display text-xl font-bold tracking-tight">Welcome back</h2>
              <p className="text-sm text-[var(--muted)] mt-1 mb-6">
                Sign in with your Google account to access your team workspace.
              </p>

              {signedInCloudEmail && (
                <div className="mb-4 p-3.5 rounded-xl border border-[var(--line)] bg-[var(--field)] space-y-2.5">
                  <div className="text-xs text-[var(--ink)]">
                    Signed in with Google as{' '}
                    <strong className="font-mono break-all">{signedInCloudEmail}</strong>
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    {onRetryCloudLogin && (
                      <button
                        type="button"
                        onClick={() => void onRetryCloudLogin()}
                        disabled={submitting}
                        className="px-3 py-1.5 rounded-lg oh-btn-primary text-xs font-semibold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <RefreshCw className="w-3.5 h-3.5" />
                        <span>Retry Workspace Load</span>
                      </button>
                    )}
                    {onCloudSignOut && (
                      <button
                        type="button"
                        onClick={() => {
                          setLocalError(null);
                          void onCloudSignOut();
                        }}
                        disabled={submitting}
                        className="px-3 py-1.5 rounded-lg border border-[var(--line)] bg-[var(--panel)] text-[var(--ink)] hover:border-[var(--bad)] hover:text-[var(--bad)] text-xs font-medium inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                      >
                        <LogOut className="w-3.5 h-3.5" />
                        <span>Sign Out</span>
                      </button>
                    )}
                  </div>
                </div>
              )}

              {error && (
                <div
                  role="alert"
                  className="mb-4 p-3 rounded-lg text-sm border border-[var(--bad)] bg-[var(--badbg)] text-[var(--bad)] break-words [overflow-wrap:anywhere]"
                >
                  {error}
                </div>
              )}

              <button
                type="button"
                onClick={handleGoogleSignIn}
                disabled={submitting}
                className="w-full py-3 px-4 rounded-xl border border-[var(--line)] bg-[var(--panel)] hover:border-[var(--accent)] hover:bg-[var(--field)] text-[var(--ink)] text-sm font-semibold flex items-center justify-center gap-3 shadow-sm transition-colors cursor-pointer disabled:opacity-60"
              >
                <svg className="w-5 h-5 shrink-0" viewBox="0 0 24 24" aria-hidden="true">
                  <path
                    fill="#4285F4"
                    d="M23.745 12.27c0-.7-.06-1.4-.19-2.07H12v4.51h6.6c-.29 1.52-1.14 2.82-2.4 3.68v3.05h3.88c2.27-2.09 3.665-5.17 3.665-9.17Z"
                  />
                  <path
                    fill="#34A853"
                    d="M12 24c3.24 0 5.95-1.08 7.93-2.91l-3.88-3.05c-1.08.72-2.45 1.16-4.05 1.16-3.12 0-5.77-2.11-6.72-4.96H1.29v3.14C3.26 21.3 7.31 24 12 24Z"
                  />
                  <path
                    fill="#FBBC05"
                    d="M5.28 14.24c-.24-.72-.38-1.49-.38-2.24s.14-1.52.38-2.24V6.62H1.29C.47 8.24 0 10.06 0 12s.47 3.76 1.29 5.38l3.99-3.14Z"
                  />
                  <path
                    fill="#EA4335"
                    d="M12 4.75c1.77 0 3.35.61 4.6 1.8l3.42-3.42C17.95 1.19 15.24 0 12 0 7.31 0 3.26 2.7 1.29 6.62l3.99 3.14c.95-2.85 3.6-4.96 6.72-4.96Z"
                  />
                </svg>
                <span>
                  {submitting
                    ? 'Signing in with Google…'
                    : signedInCloudEmail
                      ? 'Switch Google Account'
                      : 'Continue with Google'}
                </span>
              </button>

              <div className="mt-6 rounded-xl border border-dashed border-[var(--line)] bg-[var(--field)] p-4 space-y-2">
                <div className="text-xs font-semibold text-[var(--ink)] flex items-center gap-1.5">
                  <ShieldCheck className="w-4 h-4 text-[var(--accent)]" />
                  <span>Team Onboarding &amp; Admin Approval</span>
                </div>
                <p className="text-xs text-[var(--muted)] leading-relaxed">
                  The first person to sign in automatically becomes the <strong>Super Admin</strong>. Additional users start in <strong>Guest (View-Only)</strong> mode until an Admin approves them and assigns a role in <strong>Users &amp; Access</strong>.
                </p>
              </div>

              <div className="mt-4 pt-3 border-t border-[var(--line)] text-center">
                <button
                  type="button"
                  onClick={() => {
                    setLocalError(null);
                    onSwitchBackendMode('local');
                  }}
                  className="inline-flex items-center gap-1.5 text-xs text-[var(--muted)] hover:text-[var(--accent)] cursor-pointer"
                >
                  <Database className="w-3.5 h-3.5" />
                  <span>Work offline on this PC? Switch to Local SQLite Mode</span>
                </button>
              </div>
            </>
          )}
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto text-center text-xs text-[var(--muted)]">
        {displayAppName} · {isLocal ? 'Local SQLite Standalone Mode' : 'Google Auth, RBAC & Cloud Sync'}
      </footer>
    </div>
  );
};

