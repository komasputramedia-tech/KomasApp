import assert from 'node:assert/strict';
import test from 'node:test';
import {
  buildBuiltinDefaultCards,
  buildPluginRecordDocId,
  canAccessDirectoryCard,
  filterVisibleDirectoryCards,
  isSuperAdminIdentity,
  mergeDirectoryCards,
  reorderDirectoryCards,
  resolveDirectoryAccess,
  slugifyPluginId,
  validateDirectoryCardDraft,
} from './directoryCmsLogic.ts';
import type { DirectoryCardConfig, NativePluginEntry } from './types.ts';

const SAMPLE_PLUGINS: NativePluginEntry[] = [
  {
    id: 'hall-gallery',
    title: 'Wedding Hall Gallery',
    badge: '01 · Venue Showcase',
    description: 'Browse hall photos.',
    footerLabel: '38 Hall Photos',
    ctaLabel: 'Open Gallery',
    accent: 'emerald',
    icon: 'images',
    visibility: 'public',
    defaultOrder: 10,
    builtin: true,
  },
  {
    id: 'operations',
    title: 'Operations & Finance',
    badge: '04 · Back-Office Suite',
    description: 'Manage receipts & vending.',
    footerLabel: 'Cloud & Local SQLite',
    ctaLabel: 'Open Workspace',
    accent: 'emerald',
    icon: 'package',
    visibility: 'public',
    defaultOrder: 40,
    builtin: true,
  },
];

test('mergeDirectoryCards preserves defaults, applies overrides, and sorts by order', () => {
  const defaults = buildBuiltinDefaultCards(SAMPLE_PLUGINS);
  const customCard: DirectoryCardConfig = {
    id: 'loyalty-crm',
    kind: 'iframe-url',
    title: 'Loyalty CRM',
    badge: '05 · Add-on',
    description: 'Customer rewards portal.',
    footerLabel: 'Embedded App',
    ctaLabel: 'Launch CRM',
    accent: 'indigo',
    icon: 'database',
    target: 'https://crm.example.com',
    htmlContent: '',
    coverImage: '',
    visibility: 'staff',
    enabled: true,
    order: 5,
    builtin: false,
    updatedAt: '2026-12-16T00:00:00.000Z',
  };

  const merged = mergeDirectoryCards(defaults, [
    { ...defaults[0], title: 'Dewan Gallery Pro', order: 50 },
    customCard,
  ]);

  assert.equal(merged.length, 3);
  assert.equal(merged[0].id, 'loyalty-crm');
  assert.equal(merged[1].id, 'operations');
  assert.equal(merged[2].title, 'Dewan Gallery Pro');
  assert.equal(merged[2].builtin, true);
});

test('filterVisibleDirectoryCards respects enabled flag and visibility audience', () => {
  const base = buildBuiltinDefaultCards(SAMPLE_PLUGINS);
  const cards: DirectoryCardConfig[] = [
    base[0],
    { ...base[1], id: 'staff-tool', visibility: 'staff', order: 20 },
    { ...base[1], id: 'admin-tool', visibility: 'admin', order: 30 },
    { ...base[1], id: 'hidden-tool', visibility: 'public', enabled: false, order: 40 },
  ];

  const anon = filterVisibleDirectoryCards(cards, { isAuthenticated: false, isAdmin: false });
  assert.deepEqual(
    anon.map((c) => c.id),
    ['hall-gallery'],
  );

  const staff = filterVisibleDirectoryCards(cards, { isAuthenticated: true, isAdmin: false });
  assert.deepEqual(
    staff.map((c) => c.id),
    ['hall-gallery', 'staff-tool'],
  );

  const admin = filterVisibleDirectoryCards(cards, { isAuthenticated: true, isAdmin: true });
  assert.deepEqual(
    admin.map((c) => c.id),
    ['hall-gallery', 'staff-tool', 'admin-tool'],
  );
});

test('reorderDirectoryCards swaps adjacent cards and normalizes step-10 order numbers', () => {
  const defaults = buildBuiltinDefaultCards(SAMPLE_PLUGINS);
  const movedUp = reorderDirectoryCards(defaults, 'operations', 'up');
  assert.deepEqual(
    movedUp.map((c) => [c.id, c.order]),
    [
      ['operations', 10],
      ['hall-gallery', 20],
    ],
  );
});

test('validateDirectoryCardDraft validates URLs, HTML widgets, and plugin IDs', () => {
  const badUrl = validateDirectoryCardDraft({
    id: 'bad-url',
    kind: 'iframe-url',
    title: 'Bad URL',
    target: 'javascript:alert(1)',
    htmlContent: '',
  });
  assert.equal(badUrl.ok, false);

  const goodUrl = validateDirectoryCardDraft({
    id: 'good-url',
    kind: 'external-url',
    title: 'AI Studio App',
    target: 'https://example.run.app',
    htmlContent: '',
  });
  assert.equal(goodUrl.ok, true);

  const missingHtml = validateDirectoryCardDraft({
    id: 'widget',
    kind: 'html-widget',
    title: 'Widget',
    target: 'widget',
    htmlContent: '   ',
  });
  assert.equal(missingHtml.ok, false);

  assert.equal(slugifyPluginId(' My New App! '), 'my-new-app');
  assert.equal(buildPluginRecordDocId('Loyalty CRM', 'cfg.v1'), 'loyalty-crm__cfg_v1');
});

test('resolveDirectoryAccess gates settings/admin vs staff vs public visitors', () => {
  const pub = resolveDirectoryAccess({
    isLocalHost: false,
    emailVerified: false,
    email: null,
  });
  assert.deepEqual(pub, { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Public' });

  const guest = resolveDirectoryAccess({
    isLocalHost: false,
    emailVerified: true,
    email: 'guest@example.com',
    firestoreRole: 'guest',
    firestoreActive: true,
  });
  assert.deepEqual(guest, { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Pending' });

  const staff = resolveDirectoryAccess({
    isLocalHost: false,
    emailVerified: true,
    email: 'staff@example.com',
    firestoreRole: 'staff',
    firestoreActive: true,
  });
  assert.deepEqual(staff, { isStaffAccess: true, isAdminAccess: false, roleLabel: 'Staff' });

  const disabledAdmin = resolveDirectoryAccess({
    isLocalHost: false,
    emailVerified: true,
    email: 'otheradmin@example.com',
    firestoreRole: 'admin',
    firestoreActive: false,
  });
  assert.deepEqual(disabledAdmin, { isStaffAccess: false, isAdminAccess: false, roleLabel: 'Rejected' });

  const bootstrapAdmin = resolveDirectoryAccess({
    isLocalHost: false,
    emailVerified: true,
    email: 'komasputramedia@gmail.com',
    firestoreRole: null,
  });
  assert.deepEqual(bootstrapAdmin, { isStaffAccess: true, isAdminAccess: true, roleLabel: 'Admin' });
  assert.equal(isSuperAdminIdentity({ emailVerified: true, email: 'komasputramedia@gmail.com' }), true);
  assert.equal(isSuperAdminIdentity({ emailVerified: true, email: 'other@example.com', firestoreRole: 'admin', firestoreActive: true }), false);
  assert.equal(isSuperAdminIdentity({ emailVerified: true, email: 'promoted@example.com', firestoreRole: 'superadmin', firestoreActive: true }), true);

  const localPc = resolveDirectoryAccess({
    isLocalHost: true,
    emailVerified: false,
  });
  assert.deepEqual(localPc, { isStaffAccess: true, isAdminAccess: true, roleLabel: 'Local PC' });

  assert.equal(canAccessDirectoryCard({ visibility: 'staff', enabled: true }, { isAuthenticated: false, isAdmin: false }), false);
  assert.equal(canAccessDirectoryCard({ visibility: 'staff', enabled: true }, { isAuthenticated: true, isAdmin: false }), true);
  assert.equal(canAccessDirectoryCard({ visibility: 'admin', enabled: true }, { isAuthenticated: true, isAdmin: false }), false);
  assert.equal(canAccessDirectoryCard({ visibility: 'admin', enabled: true }, { isAuthenticated: true, isAdmin: true }), true);
});

