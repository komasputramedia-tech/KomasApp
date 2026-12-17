export function formatAuthErrorMessage(err: unknown): string {
  const raw =
    err instanceof Error
      ? err.message
      : typeof err === 'string'
        ? err
        : '';
  const trimmed = raw.trim();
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
