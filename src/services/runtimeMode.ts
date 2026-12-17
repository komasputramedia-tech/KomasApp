import { lsGet, lsSet } from './storage';

export type BackendMode = 'firebase' | 'local';

export interface RuntimeInfo {
  defaultMode: BackendMode;
  standaloneForced: boolean;
  localAvailable: boolean;
  localInitialized: boolean;
  localDbPath: string;
  aiConfigured: boolean;
}

const MODE_PREF_KEY = 'oh_backend_mode_v1';

let currentMode: BackendMode = 'firebase';
// Session token is kept strictly in JS memory (never localStorage or sessionStorage).
let localAuthToken: string | null = null;
let onUnauthorizedCb: (() => void) | null = null;

export function getBackendMode(): BackendMode {
  return currentMode;
}

export function isLocalMode(): boolean {
  return currentMode === 'local';
}

export function setBackendMode(mode: BackendMode, persistPref = true): void {
  currentMode = mode;
  if (mode !== 'local') {
    localAuthToken = null;
  }
  if (persistPref) {
    lsSet(MODE_PREF_KEY, mode);
  }
}

export function getSavedModePreference(): BackendMode | null {
  const raw = lsGet(MODE_PREF_KEY);
  return raw === 'local' || raw === 'firebase' ? raw : null;
}

export function getLocalAuthToken(): string | null {
  return localAuthToken;
}

export function setLocalAuthToken(token: string | null): void {
  localAuthToken = token && token.trim() ? token.trim() : null;
}

export function setOnLocalUnauthorized(cb: (() => void) | null): void {
  onUnauthorizedCb = cb;
}

export async function localFetch<T>(url: string, init: RequestInit = {}): Promise<T> {
  const headers = new Headers(init.headers || {});
  if (localAuthToken) {
    headers.set('Authorization', `Bearer ${localAuthToken}`);
  }
  if (init.body && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
  });

  const text = await res.text();
  let parsed: Record<string, unknown> = {};
  if (text) {
    try {
      parsed = JSON.parse(text) as Record<string, unknown>;
    } catch {
      parsed = {};
    }
  }

  if (!res.ok) {
    if (res.status === 401 && localAuthToken) {
      localAuthToken = null;
      onUnauthorizedCb?.();
    }
    const msg =
      typeof parsed.error === 'string' && parsed.error.trim()
        ? parsed.error
        : `Request failed (${res.status})`;
    throw new Error(msg);
  }

  return parsed as T;
}

