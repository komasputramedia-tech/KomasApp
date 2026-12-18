import type {
  DirectoryCardConfig,
  NativePluginEntry,
  PluginAccent,
  PluginCardKind,
  PluginIconName,
  PluginVisibility,
} from './types';

const VALID_ID_RE = /^[a-zA-Z0-9_-]{1,128}$/;

export function slugifyPluginId(raw: string): string {
  const clean = raw
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9_-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || `plugin-${Date.now()}`;
}

export function isValidPluginId(id: string): boolean {
  return VALID_ID_RE.test(id);
}

export function buildBuiltinDefaultCards(
  plugins: ReadonlyArray<NativePluginEntry>,
): DirectoryCardConfig[] {
  const now = new Date().toISOString();
  return plugins
    .filter((p) => p.builtin !== false)
    .map((plugin) => ({
      id: plugin.id,
      kind: plugin.builtin ? 'builtin' : 'native-plugin',
      title: plugin.title,
      badge: plugin.badge,
      description: plugin.description,
      footerLabel: plugin.footerLabel,
      ctaLabel: plugin.ctaLabel,
      accent: plugin.accent,
      icon: plugin.icon,
      target: plugin.id,
      htmlContent: '',
      coverImage: '',
      visibility: plugin.visibility,
      enabled: true,
      order: plugin.defaultOrder,
      builtin: Boolean(plugin.builtin),
      updatedAt: now,
    }));
}

export function mergeDirectoryCards(
  defaults: ReadonlyArray<DirectoryCardConfig>,
  overrides: ReadonlyArray<DirectoryCardConfig>,
  registeredPlugins: ReadonlyArray<NativePluginEntry> = [],
): DirectoryCardConfig[] {
  const map = new Map<string, DirectoryCardConfig>();

  for (const card of defaults) {
    map.set(card.id, { ...card });
  }

  for (const plugin of registeredPlugins) {
    if (!map.has(plugin.id)) {
      map.set(plugin.id, {
        id: plugin.id,
        kind: plugin.builtin ? 'builtin' : 'native-plugin',
        title: plugin.title,
        badge: plugin.badge,
        description: plugin.description,
        footerLabel: plugin.footerLabel,
        ctaLabel: plugin.ctaLabel,
        accent: plugin.accent,
        icon: plugin.icon,
        target: plugin.id,
        htmlContent: '',
        coverImage: '',
        visibility: plugin.visibility,
        enabled: true,
        order: plugin.defaultOrder,
        builtin: Boolean(plugin.builtin),
        updatedAt: new Date().toISOString(),
      });
    }
  }

  for (const item of overrides) {
    if (!item || !isValidPluginId(item.id)) continue;
    const prev = map.get(item.id);
    if (prev) {
      map.set(item.id, {
        ...prev,
        ...item,
        builtin: prev.builtin,
      });
    } else {
      map.set(item.id, { ...item });
    }
  }

  return Array.from(map.values()).sort((a, b) => {
    if (a.order !== b.order) return a.order - b.order;
    return a.title.localeCompare(b.title);
  });
}

export interface DirectoryAccessInput {
  isLocalHost: boolean;
  emailVerified: boolean;
  email?: string | null;
  bootstrapAdminEmail?: string;
  firestoreRole?: string | null;
  firestoreActive?: boolean | null;
}

export interface DirectoryAccessState {
  isStaffAccess: boolean;
  isAdminAccess: boolean;
  roleLabel: 'Public' | 'Pending' | 'Rejected' | 'Staff' | 'Admin' | 'Local PC';
}

const DEFAULT_BOOTSTRAP_ADMIN = 'komasputramedia@gmail.com';
const ADMIN_ROLES = new Set(['superadmin', 'admin']);
const STAFF_ROLES = new Set(['superadmin', 'admin', 'manager', 'staff', 'viewer']);

export function isSuperAdminIdentity(input: {
  emailVerified?: boolean;
  email?: string | null;
  bootstrapAdminEmail?: string;
  firestoreRole?: string | null;
  firestoreActive?: boolean | null;
}): boolean {
  if (!input.emailVerified) return false;
  const bootstrapEmail = (input.bootstrapAdminEmail || DEFAULT_BOOTSTRAP_ADMIN).toLowerCase();
  const normalizedEmail = (input.email || '').trim().toLowerCase();
  if (normalizedEmail && normalizedEmail === bootstrapEmail) return true;
  return input.firestoreActive !== false && (input.firestoreRole || '').trim().toLowerCase() === 'superadmin';
}

export function resolveDirectoryAccess(
  input: DirectoryAccessInput,
): DirectoryAccessState {
  const bootstrapEmail = (input.bootstrapAdminEmail || DEFAULT_BOOTSTRAP_ADMIN).toLowerCase();
  const normalizedEmail = (input.email || '').trim().toLowerCase();

  if (input.emailVerified) {
    const isBootstrap = Boolean(normalizedEmail && normalizedEmail === bootstrapEmail);
    const active = input.firestoreActive !== false;
    const role = (input.firestoreRole || '').trim().toLowerCase();

    if (isBootstrap || (active && ADMIN_ROLES.has(role))) {
      return { isStaffAccess: true, isAdminAccess: true, roleLabel: 'Admin' };
    }
    if (input.firestoreActive === false) {
      return { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Rejected' };
    }
    if (input.firestoreActive === true && STAFF_ROLES.has(role)) {
      return { isStaffAccess: true, isAdminAccess: false, roleLabel: 'Staff' };
    }
    if (input.isLocalHost) {
      return { isStaffAccess: true, isAdminAccess: true, roleLabel: 'Local PC' };
    }
    return { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Pending' };
  }

  if (input.isLocalHost) {
    return { isStaffAccess: true, isAdminAccess: true, roleLabel: 'Local PC' };
  }

  return { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Public' };
}

export function canAccessDirectoryCard(
  card: Pick<DirectoryCardConfig, 'visibility' | 'enabled'>,
  options: { isAuthenticated: boolean; isAdmin: boolean },
): boolean {
  if (!card.enabled) return false;
  if (card.visibility === 'public') return true;
  if (card.visibility === 'staff') return options.isAuthenticated || options.isAdmin;
  if (card.visibility === 'admin') return options.isAdmin;
  return false;
}

export function filterVisibleDirectoryCards(
  cards: ReadonlyArray<DirectoryCardConfig>,
  options: {
    isAuthenticated: boolean;
    isAdmin: boolean;
    includeDisabled?: boolean;
  },
): DirectoryCardConfig[] {
  return cards
    .filter((card) => {
      if (!options.includeDisabled && !card.enabled) return false;
      if (card.visibility === 'public') return true;
      if (card.visibility === 'staff') return options.isAuthenticated || options.isAdmin;
      if (card.visibility === 'admin') return options.isAdmin;
      return false;
    })
    .sort((a, b) => a.order - b.order);
}

export function reorderDirectoryCards(
  cards: ReadonlyArray<DirectoryCardConfig>,
  cardId: string,
  direction: 'up' | 'down',
): DirectoryCardConfig[] {
  const sorted = [...cards].sort((a, b) => a.order - b.order);
  const idx = sorted.findIndex((c) => c.id === cardId);
  if (idx < 0) return sorted;
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 0 || swapIdx >= sorted.length) return sorted;

  const copy = [...sorted];
  const temp = copy[idx];
  copy[idx] = copy[swapIdx];
  copy[swapIdx] = temp;

  return copy.map((card, index) => ({
    ...card,
    order: (index + 1) * 10,
    updatedAt: new Date().toISOString(),
  }));
}

export function validateDirectoryCardDraft(draft: {
  id: string;
  kind: PluginCardKind;
  title: string;
  target: string;
  htmlContent: string;
  ctaLabel?: string;
  badge?: string;
  description?: string;
  footerLabel?: string;
  coverImage?: string;
  accent?: PluginAccent;
  icon?: PluginIconName;
  visibility?: PluginVisibility;
}): { ok: true } | { ok: false; error: string } {
  if (!isValidPluginId(draft.id)) {
    return {
      ok: false,
      error: 'Card ID must be 1–128 characters using letters, numbers, hyphens (-), or underscores (_).',
    };
  }
  if (!draft.title.trim()) {
    return { ok: false, error: 'Card title is required.' };
  }
  if (draft.kind === 'iframe-url' || draft.kind === 'external-url') {
    let parsed: URL;
    try {
      parsed = new URL(draft.target.trim());
    } catch {
      return {
        ok: false,
        error: 'Enter a valid app URL starting with https:// or http://.',
      };
    }
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
      return {
        ok: false,
        error: 'Only http:// and https:// app URLs are allowed.',
      };
    }
  }
  if (draft.kind === 'native-plugin' && !isValidPluginId(draft.target.trim())) {
    return {
      ok: false,
      error: 'Target plugin ID must be a valid plugin identifier.',
    };
  }
  if (draft.kind === 'html-widget' && !draft.htmlContent.trim()) {
    return {
      ok: false,
      error: 'Paste HTML code or upload an .html file for a Single-File HTML Widget.',
    };
  }
  if (draft.coverImage && draft.coverImage.length > 250_000) {
    return {
      ok: false,
      error: 'Cover image is too large (keep uploaded images under ~180 KB or use an https:// image URL).',
    };
  }
  if (draft.htmlContent && draft.htmlContent.length > 450_000) {
    return {
      ok: false,
      error: 'HTML widget content exceeds 450 KB. Host larger bundles via External/Embedded URL instead.',
    };
  }
  return { ok: true };
}

export function buildPluginRecordDocId(pluginId: string, recordKey: string): string {
  const safePlugin = slugifyPluginId(pluginId).slice(0, 48);
  const safeKey = recordKey
    .trim()
    .replace(/[^a-zA-Z0-9_-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 72);
  return `${safePlugin}__${safeKey || 'item'}`;
}
