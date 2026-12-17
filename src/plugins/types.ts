import type { ComponentType } from 'react';
import type { StudioBranding } from '../types/studio';

export type PluginCardKind =
  | 'builtin'
  | 'native-plugin'
  | 'iframe-url'
  | 'external-url'
  | 'html-widget';

export type PluginAccent = 'emerald' | 'amber' | 'sky' | 'indigo' | 'rose';

export type PluginIconName =
  | 'images'
  | 'calculator'
  | 'sparkles'
  | 'package'
  | 'blocks'
  | 'globe'
  | 'filecode'
  | 'database'
  | 'wrench';

export type PluginVisibility = 'public' | 'staff' | 'admin';

export interface DirectoryCardConfig {
  id: string;
  kind: PluginCardKind;
  title: string;
  badge: string;
  description: string;
  footerLabel: string;
  ctaLabel: string;
  accent: PluginAccent;
  icon: PluginIconName;
  /** Built-in route/plugin id, native plugin id, or https:// URL */
  target: string;
  /** Inline HTML source when kind === 'html-widget' */
  htmlContent: string;
  /** Optional cover image URL or compact data URL */
  coverImage: string;
  visibility: PluginVisibility;
  enabled: boolean;
  order: number;
  builtin: boolean;
  updatedAt: string;
}

export type PluginRecordVisibility = 'private' | 'team' | 'public';

export interface PluginDataRecord<T extends Record<string, unknown> = Record<string, unknown>> {
  id: string;
  pluginId: string;
  recordKey: string;
  title: string;
  payload: T;
  visibility: PluginRecordVisibility;
  ownerEmail: string;
  createdAt: string;
  updatedAt: string;
}

export interface PluginStorageClient {
  pluginId: string;
  listRecords: <T extends Record<string, unknown> = Record<string, unknown>>(
    limitCount?: number,
  ) => Promise<PluginDataRecord<T>[]>;
  saveRecord: <T extends Record<string, unknown> = Record<string, unknown>>(input: {
    recordKey: string;
    title: string;
    payload: T;
    visibility?: PluginRecordVisibility;
  }) => Promise<PluginDataRecord<T>>;
  deleteRecord: (recordId: string) => Promise<void>;
}

export interface PluginComponentProps {
  pluginId: string;
  card: DirectoryCardConfig;
  branding: StudioBranding;
  theme: 'dark' | 'light';
  onToggleTheme: () => void;
  onBackToDirectory: () => void;
  storage: PluginStorageClient;
}

export interface NativePluginEntry {
  id: string;
  title: string;
  badge: string;
  description: string;
  footerLabel: string;
  ctaLabel: string;
  accent: PluginAccent;
  icon: PluginIconName;
  visibility: PluginVisibility;
  defaultOrder: number;
  builtin?: boolean;
  /** True when the plugin renders its own full header/back bar */
  customHeader?: boolean;
  component?: ComponentType<PluginComponentProps>;
}
