export function formatAuthErrorMessage(err: unknown): string {
  const code =
    err && typeof err === 'object' && 'code' in err && typeof (err as { code?: unknown }).code === 'string'
      ? (err as { code: string }).code.trim()
      : '';
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const trimmed = raw.trim();

  if (code === 'auth/popup-blocked') {
    return 'Google sign-in pop-up was blocked by your browser. Please allow pop-ups for this site and try again.';
  }
  if (code === 'auth/popup-closed-by-user') {
    return 'Sign-in pop-up closed before completing Google login. Please try again and select your Google account.';
  }
  if (code === 'auth/cancelled-popup-request') {
    return 'Previous sign-in pop-up was cancelled. Please click Sign in once and complete the Google pop-up.';
  }
  if (code === 'auth/unauthorized-domain') {
    return 'This preview domain is not yet authorized in Firebase Authentication. Add this hostname in Firebase Console → Authentication → Settings → Authorized domains.';
  }
  if (code === 'auth/operation-not-supported-in-this-environment') {
    return 'Google pop-up sign-in is blocked in this embedded window. Open the app in a new browser tab and sign in there.';
  }
  if (code === 'auth/network-request-failed') {
    return 'Network error while contacting Google Sign-In. Check your internet connection and try again.';
  }

  if (!trimmed) {
    return 'Unable to sign in to workspace.';
  }

  if (trimmed.startsWith('{') && trimmed.endsWith('}')) {
    try {
      const parsed = JSON.parse(trimmed) as {
        error?: unknown;
        operationType?: unknown;
        path?: unknown;
      };
      if (parsed && typeof parsed.error === 'string' && parsed.error.trim()) {
        const base = parsed.error.trim();
        const op =
          typeof parsed.operationType === 'string' ? parsed.operationType.trim() : '';
        const path = typeof parsed.path === 'string' ? parsed.path.trim() : '';
        const detail = path ? ` (${op || 'operation'} on ${path})` : '';
        if (/missing or insufficient permissions/i.test(base)) {
          return `${base}${detail} Please refresh and try signing in again, or ask an Admin to check workspace access.`;
        }
        return `${base}${detail}`;
      }
    } catch {
      // Not valid JSON; fall through to raw message
    }
  }

  return trimmed;
}
