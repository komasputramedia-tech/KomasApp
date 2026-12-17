import type { NativePluginEntry } from './types';

/**
 * 1) Built-in Core Suites
 * These 4 modules are rendered natively by App.tsx and can be renamed, reordered,
 * hidden, or visibility-gated from the Main Directory CMS in Settings & Config.
 */
export const BUILTIN_PLUGINS: NativePluginEntry[] = [
  {
    id: 'hall-gallery',
    title: 'Wedding Hall Gallery',
    badge: '01 · Venue Showcase',
    description:
      'Browse 38 real photos of Dewan Besar Masjid Putra Nilai, hall capacity details, facilities for renters, and WordPress album HTML code.',
    footerLabel: '38 Hall Photos',
    ctaLabel: 'Open Gallery',
    accent: 'emerald',
    icon: 'images',
    visibility: 'public',
    defaultOrder: 10,
    builtin: true,
    customHeader: true,
  },
  {
    id: 'hall-calculator',
    title: 'Wedding Package Calculator',
    badge: '02 · Majlis Kahwin Pricing',
    description:
      'Select guest count (200–1,000 pax), hall duration, and add-ons for an instant quote sent via WhatsApp 019-3033 770.',
    footerLabel: '7 Pax Packages',
    ctaLabel: 'Calculate Price',
    accent: 'amber',
    icon: 'calculator',
    visibility: 'public',
    defaultOrder: 20,
    builtin: true,
    customHeader: true,
  },
  {
    id: 'image-studio',
    title: 'Image Studio',
    badge: '03 · Media & QR Workspace',
    description:
      'Create 1K–4K promotional visuals, blend uploaded reference photos, generate branded QR codes, and manage your local library.',
    footerLabel: 'Studio · QR · Library',
    ctaLabel: 'Open Studio',
    accent: 'sky',
    icon: 'sparkles',
    visibility: 'public',
    defaultOrder: 30,
    builtin: true,
    customHeader: true,
  },
  {
    id: 'operations',
    title: 'Operations & Finance',
    badge: '04 · Back-Office Suite',
    description:
      'Process supplier receipts with AI OCR, reconcile bank statements, track vending machine stock & sales, and export monthly KPI reports.',
    footerLabel: 'Cloud & Local SQLite',
    ctaLabel: 'Open Workspace',
    accent: 'emerald',
    icon: 'package',
    visibility: 'staff',
    defaultOrder: 40,
    builtin: true,
    customHeader: true,
  },
];

/**
 * 2) Drop-in Native Plugins (Future Apps)
 * To plug in a new React app built in AI Studio:
 *   1. Put its files inside src/plugins/<your-plugin-id>/
 *   2. Import its root component below
 *   3. Add a manifest entry to CUSTOM_NATIVE_PLUGINS
 * See PLUGIN_COOKBOOK.md for the full step-by-step guide and AI prompt template.
 */
export const CUSTOM_NATIVE_PLUGINS: NativePluginEntry[] = [
  // Example:
  // {
  //   id: 'sample-notes',
  //   title: 'Team Notes',
  //   badge: '05 · Add-on Plugin',
  //   description: 'Shared team notes synced across Local SQLite and Central Firestore.',
  //   footerLabel: 'Native Plugin',
  //   ctaLabel: 'Open Notes',
  //   accent: 'indigo',
  //   icon: 'blocks',
  //   visibility: 'staff',
  //   defaultOrder: 50,
  //   builtin: false,
  //   component: SamplePlugin,
  // },
];

export const ALL_NATIVE_PLUGINS: NativePluginEntry[] = [
  ...BUILTIN_PLUGINS,
  ...CUSTOM_NATIVE_PLUGINS,
];

export function findNativePlugin(pluginId: string): NativePluginEntry | undefined {
  return ALL_NATIVE_PLUGINS.find((p) => p.id === pluginId);
}
