import { ArrowLeft, LogIn, LogOut, ShieldAlert, ShieldCheck } from 'lucide-react';

interface AdminAccessGateProps {
  title?: string;
  description?: string;
  signedInEmail?: string | null;
  roleLabel?: string;
  authError?: string | null;
  busy?: boolean;
  onGoogleSignIn: () => void;
  onSignOut: () => void;
  onBackToDirectory: () => void;
}

export function AdminAccessGate({
  title = 'Administrator Access Required',
  description = 'Settings, Directory CMS, short-link controls, and local configuration are hidden for public visitors and restricted to authorized administrators.',
  signedInEmail,
  roleLabel,
  authError,
  busy = false,
  onGoogleSignIn,
  onSignOut,
  onBackToDirectory,
}: AdminAccessGateProps) {
  return (
    <div className="max-w-xl mx-auto px-4 sm:px-8 py-14 sm:py-20">
      <div className="rounded-2xl border border-emerald-600/25 dark:border-emerald-500/30 bg-white dark:bg-[#0B1520] p-6 sm:p-8 shadow-sm space-y-6">
        <div className="flex items-start gap-4">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/10 border border-emerald-500/25 flex items-center justify-center shrink-0 text-[#008744] dark:text-emerald-400">
            {signedInEmail ? (
              <ShieldAlert className="w-6 h-6 text-amber-500" />
            ) : (
              <ShieldCheck className="w-6 h-6" />
            )}
          </div>
          <div className="space-y-1.5">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-[#008744] dark:text-emerald-400">
              Restricted Area · Admin Only
            </p>
            <h1 className="font-display text-2xl font-bold text-slate-950 dark:text-white">
              {title}
            </h1>
            <p className="text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
              {description}
            </p>
          </div>
        </div>

        {signedInEmail && (
          <div
            className={`p-4 rounded-xl border text-xs space-y-1 ${
              roleLabel === 'Rejected'
                ? 'border-rose-500/35 bg-rose-50/80 dark:bg-rose-950/25 text-rose-900 dark:text-rose-200'
                : 'border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/25 text-amber-900 dark:text-amber-200'
            }`}
          >
            <p>
              Signed in as <strong className="font-mono">{signedInEmail}</strong>
              {roleLabel ? ` (${roleLabel})` : ''}.
            </p>
            <p>
              {roleLabel === 'Rejected'
                ? 'This Google account has been rejected or disabled by an administrator. Contact the Super Admin or sign in with another Google account.'
                : roleLabel === 'Pending'
                  ? 'Your Google account is registered and awaiting Super Admin approval in Settings. Once approved, refresh or sign in again to access assigned tools.'
                  : 'This account does not have Administrator permission. Sign in with an authorized Admin Google account to access Settings & Config.'}
            </p>
          </div>
        )}

        {authError && (
          <div className="p-3.5 rounded-xl border border-rose-500/30 bg-rose-50 dark:bg-rose-950/30 text-xs text-rose-700 dark:text-rose-300">
            {authError}
          </div>
        )}

        <div className="flex flex-wrap items-center gap-3 pt-2">
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={busy}
            className="px-4 py-2.5 text-sm font-semibold rounded-xl komas-brand-gradient hover:brightness-110 disabled:opacity-50 text-white inline-flex items-center gap-2 cursor-pointer shadow-sm"
          >
            <LogIn className="w-4 h-4" />
            <span>{busy ? 'Signing in...' : signedInEmail ? 'Switch Google Account' : 'Sign in with Google (Admin)'}</span>
          </button>

          {signedInEmail && (
            <button
              type="button"
              onClick={onSignOut}
              className="px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
              <span>Sign Out</span>
            </button>
          )}

          <button
            type="button"
            onClick={onBackToDirectory}
            className="px-4 py-2.5 text-sm font-medium rounded-xl border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-2 cursor-pointer"
          >
            <ArrowLeft className="w-4 h-4" />
            <span>Back to Main Directory</span>
          </button>
        </div>
      </div>
    </div>
  );
}
