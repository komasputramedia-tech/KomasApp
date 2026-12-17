import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  where,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  buildBuiltinDefaultCards,
  mergeDirectoryCards,
} from './directoryCmsLogic';
import type { DirectoryCardConfig, NativePluginEntry } from './types';

const DIRECTORY_LS_KEY = 'kroma_studio_directory_cms_v2';
const LEGACY_DIRECTORY_LS_KEY = 'kroma_studio_directory_cms_v1';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

export function readDirectoryCardsCache(): DirectoryCardConfig[] {
  try {
    const raw = localStorage.getItem(DIRECTORY_LS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      return Array.isArray(parsed) ? (parsed as DirectoryCardConfig[]) : [];
    }
    const legacyRaw = localStorage.getItem(LEGACY_DIRECTORY_LS_KEY);
    if (!legacyRaw) return [];
    const legacyParsed = JSON.parse(legacyRaw);
    if (!Array.isArray(legacyParsed)) return [];
    // Migrate custom non-builtin cards while letting updated builtin visibility defaults take effect
    return (legacyParsed as DirectoryCardConfig[]).filter((c) => c && c.builtin === false);
  } catch {
    return [];
  }
}

export function writeDirectoryCardsCache(cards: DirectoryCardConfig[]): void {
  try {
    localStorage.setItem(DIRECTORY_LS_KEY, JSON.stringify(cards));
  } catch {
    // Ignore storage quota
  }
}

export async function fetchLocalDirectoryCardsFromServer(): Promise<{
  engine: 'sqlite' | 'json' | 'browser';
  dbPath: string;
  cards: DirectoryCardConfig[];
}> {
  try {
    const res = await fetch('/api/directory-cards');
    if (res.ok) {
      const data = (await res.json()) as {
        engine?: 'sqlite' | 'json';
        dbPath?: string;
        cards?: DirectoryCardConfig[];
      };
      const cards = Array.isArray(data.cards) ? data.cards : [];
      if (cards.length > 0) {
        writeDirectoryCardsCache(cards);
      }
      return {
        engine: data.engine || 'sqlite',
        dbPath: data.dbPath || 'data/plugins.db',
        cards,
      };
    }
  } catch {
    // Static or offline browser fallback
  }
  return {
    engine: 'browser',
    dbPath: 'browser localStorage',
    cards: readDirectoryCardsCache(),
  };
}

export async function saveDirectoryCardsToLocalServer(
  cards: DirectoryCardConfig[],
): Promise<void> {
  writeDirectoryCardsCache(cards);
  try {
    await fetch('/api/directory-cards', {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ cards }),
    });
  } catch {
    // Keep browser cache if server unreachable
  }
}

export async function fetchDirectoryCardsFromFirestore(options: {
  includeStaffAndAdmin: boolean;
}): Promise<DirectoryCardConfig[]> {
  const fbUser = auth.currentUser;
  try {
    const q =
      options.includeStaffAndAdmin && fbUser && fbUser.emailVerified
        ? query(collection(db, 'directory_cards'), limit(100))
        : query(
            collection(db, 'directory_cards'),
            where('visibility', '==', 'public'),
            limit(100),
          );
    const snap = await getDocs(q);
    return snap.docs.map((d) => {
      const data = d.data() as Record<string, unknown>;
      return {
        id: d.id,
        kind: (data.kind as DirectoryCardConfig['kind']) || 'native-plugin',
        title: String(data.title || d.id),
        badge: String(data.badge || ''),
        description: String(data.description || ''),
        footerLabel: String(data.footerLabel || ''),
        ctaLabel: String(data.ctaLabel || 'Open App'),
        accent: (data.accent as DirectoryCardConfig['accent']) || 'emerald',
        icon: (data.icon as DirectoryCardConfig['icon']) || 'blocks',
        target: String(data.target || d.id),
        htmlContent: String(data.htmlContent || ''),
        coverImage: String(data.coverImage || ''),
        visibility: (data.visibility as DirectoryCardConfig['visibility']) || 'public',
        enabled: data.enabled !== false,
        order: typeof data.order === 'number' ? data.order : 100,
        builtin: data.builtin === true,
        updatedAt: toIso(data.updatedAt),
      };
    });
  } catch (error) {
    // Only surface FirestoreErrorInfo for authenticated calls; public preview falls back cleanly if offline/unseeded
    if (fbUser && fbUser.emailVerified) {
      handleFirestoreError(error, OperationType.LIST, 'directory_cards');
    }
    return [];
  }
}

export async function saveDirectoryCardToFirestore(card: DirectoryCardConfig): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Sign in with Google as an Admin to save Directory CMS cards to Central Firestore.');
  }
  try {
    await setDoc(
      doc(db, 'directory_cards', card.id),
      {
        id: card.id,
        kind: card.kind,
        title: card.title.slice(0, 100),
        badge: card.badge.slice(0, 60),
        description: card.description.slice(0, 320),
        footerLabel: card.footerLabel.slice(0, 60),
        ctaLabel: card.ctaLabel.slice(0, 40),
        accent: card.accent,
        icon: card.icon,
        target: card.target.slice(0, 1000),
        htmlContent: card.htmlContent.slice(0, 450_000),
        coverImage: card.coverImage.slice(0, 250_000),
        visibility: card.visibility,
        enabled: card.enabled,
        order: Math.max(0, Math.min(9999, Math.round(card.order))),
        builtin: card.builtin,
        updatedByUid: fbUser.uid,
        updatedByEmail: fbUser.email || '',
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      },
      { merge: false },
    );
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `directory_cards/${card.id}`);
  }
}

export async function deleteDirectoryCardFromFirestore(cardId: string): Promise<void> {
  const fbUser = auth.currentUser;
  if (!fbUser || !fbUser.emailVerified) {
    throw new Error('Sign in with Google as an Admin to delete cards from Central Firestore.');
  }
  try {
    await deleteDoc(doc(db, 'directory_cards', cardId));
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, `directory_cards/${cardId}`);
  }
}

export async function pushDirectoryCardsToFirestore(
  cards: DirectoryCardConfig[],
): Promise<number> {
  let count = 0;
  for (const card of cards) {
    await saveDirectoryCardToFirestore(card);
    count += 1;
  }
  return count;
}

export async function loadInitialDirectoryCards(
  registeredPlugins: ReadonlyArray<NativePluginEntry>,
  options: { includeStaffAndAdmin?: boolean } = {},
): Promise<{
  cards: DirectoryCardConfig[];
  localEngine: 'sqlite' | 'json' | 'browser';
  localDbPath: string;
  cloudSynced: boolean;
}> {
  const defaults = buildBuiltinDefaultCards(registeredPlugins);
  const localRes = await fetchLocalDirectoryCardsFromServer();
  const localCached =
    localRes.cards.length > 0 ? localRes.cards : readDirectoryCardsCache();

  let cloudCards: DirectoryCardConfig[] = [];
  let cloudSynced = false;
  try {
    cloudCards = await fetchDirectoryCardsFromFirestore({
      includeStaffAndAdmin: Boolean(options.includeStaffAndAdmin),
    });
    cloudSynced = cloudCards.length > 0;
  } catch {
    cloudCards = [];
  }

  const merged = mergeDirectoryCards(
    defaults,
    cloudCards.length > 0 ? cloudCards : localCached,
    registeredPlugins,
  );
  writeDirectoryCardsCache(merged);

  return {
    cards: merged,
    localEngine: localRes.engine,
    localDbPath: localRes.dbPath,
    cloudSynced,
  };
}
