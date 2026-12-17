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
import { buildPluginRecordDocId, slugifyPluginId } from './directoryCmsLogic';
import type {
  PluginDataRecord,
  PluginRecordVisibility,
  PluginStorageClient,
} from './types';

const LS_PREFIX = 'kroma_plugin_records_v1_';

function toIso(val: unknown): string {
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (typeof val === 'string' && val.trim()) return val;
  return new Date().toISOString();
}

function readLocalStorageRecords<T extends Record<string, unknown>>(
  pluginId: string,
): PluginDataRecord<T>[] {
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${pluginId}`);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as PluginDataRecord<T>[]) : [];
  } catch {
    return [];
  }
}

function writeLocalStorageRecords<T extends Record<string, unknown>>(
  pluginId: string,
  records: PluginDataRecord<T>[],
): void {
  try {
    localStorage.setItem(`${LS_PREFIX}${pluginId}`, JSON.stringify(records.slice(0, 200)));
  } catch {
    // Ignore storage quota issues
  }
}

export async function listPluginRecords<T extends Record<string, unknown> = Record<string, unknown>>(
  pluginId: string,
  limitCount = 100,
): Promise<PluginDataRecord<T>[]> {
  const safePluginId = slugifyPluginId(pluginId);
  const boundedLimit = Math.max(1, Math.min(200, Math.round(limitCount)));
  const fbUser = auth.currentUser;

  // 1. If authenticated with Firebase, query Central Firestore DB first
  if (fbUser && fbUser.emailVerified) {
    try {
      const q = query(
        collection(db, 'plugin_records'),
        where('pluginId', '==', safePluginId),
        limit(boundedLimit),
      );
      const snap = await getDocs(q);
      const cloudRecords: PluginDataRecord<T>[] = snap.docs
        .map((d) => {
          const data = d.data() as Record<string, unknown>;
          return {
            id: d.id,
            pluginId: String(data.pluginId || safePluginId),
            recordKey: String(data.recordKey || d.id),
            title: String(data.title || ''),
            payload:
              data.payload && typeof data.payload === 'object' && !Array.isArray(data.payload)
                ? (data.payload as T)
                : ({} as T),
            visibility:
              data.visibility === 'public' || data.visibility === 'private'
                ? data.visibility
                : 'team',
            ownerEmail: String(data.ownerEmail || ''),
            createdAt: toIso(data.createdAt),
            updatedAt: toIso(data.updatedAt),
          } satisfies PluginDataRecord<T>;
        })
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt));
      writeLocalStorageRecords(safePluginId, cloudRecords);
      return cloudRecords;
    } catch (error) {
      handleFirestoreError(error, OperationType.LIST, 'plugin_records');
    }
  }

  // 2. Otherwise read from Local PC SQLite / Express store
  try {
    const res = await fetch(`/api/plugin-records/${encodeURIComponent(safePluginId)}`);
    if (res.ok) {
      const data = (await res.json()) as { records?: PluginDataRecord<T>[] };
      if (Array.isArray(data.records)) {
        writeLocalStorageRecords(safePluginId, data.records);
        return data.records.slice(0, boundedLimit);
      }
    }
  } catch {
    // Fall through to localStorage cache
  }

  // 3. Fallback to browser localStorage cache
  return readLocalStorageRecords<T>(safePluginId).slice(0, boundedLimit);
}

export async function savePluginRecord<T extends Record<string, unknown> = Record<string, unknown>>(
  pluginId: string,
  input: {
    recordKey: string;
    title: string;
    payload: T;
    visibility?: PluginRecordVisibility;
  },
): Promise<PluginDataRecord<T>> {
  const safePluginId = slugifyPluginId(pluginId);
  const recordId = buildPluginRecordDocId(safePluginId, input.recordKey);
  const visibility: PluginRecordVisibility = input.visibility || 'team';
  const now = new Date().toISOString();
  const fbUser = auth.currentUser;

  const localRecord: PluginDataRecord<T> = {
    id: recordId,
    pluginId: safePluginId,
    recordKey: input.recordKey.trim() || 'item',
    title: (input.title || input.recordKey).trim().slice(0, 200),
    payload: input.payload,
    visibility,
    ownerEmail: fbUser?.email || 'local-pc',
    createdAt: now,
    updatedAt: now,
  };

  // Always update local SQLite if available (non-blocking in cloud production)
  try {
    await fetch(`/api/plugin-records/${encodeURIComponent(safePluginId)}`, {
      method: 'PUT',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(localRecord),
    });
  } catch {
    // Ignore local endpoint failure if offline/static
  }

  const cached = readLocalStorageRecords<T>(safePluginId).filter((r) => r.id !== recordId);
  writeLocalStorageRecords(safePluginId, [localRecord, ...cached]);

  if (fbUser && fbUser.emailVerified) {
    try {
      const ref = doc(db, 'plugin_records', recordId);
      await setDoc(
        ref,
        {
          pluginId: safePluginId,
          recordKey: localRecord.recordKey,
          title: localRecord.title,
          payload: input.payload,
          visibility,
          ownerUid: fbUser.uid,
          ownerEmail: fbUser.email || '',
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        },
        { merge: false },
      );
    } catch (error) {
      handleFirestoreError(error, OperationType.WRITE, `plugin_records/${recordId}`);
    }
  }

  return localRecord;
}

export async function removePluginRecord(pluginId: string, recordId: string): Promise<void> {
  const safePluginId = slugifyPluginId(pluginId);
  const fbUser = auth.currentUser;

  try {
    await fetch(
      `/api/plugin-records/${encodeURIComponent(safePluginId)}/${encodeURIComponent(recordId)}`,
      { method: 'DELETE' },
    );
  } catch {
    // Ignore
  }

  const cached = readLocalStorageRecords(safePluginId).filter((r) => r.id !== recordId);
  writeLocalStorageRecords(safePluginId, cached);

  if (fbUser && fbUser.emailVerified) {
    try {
      await deleteDoc(doc(db, 'plugin_records', recordId));
    } catch (error) {
      handleFirestoreError(error, OperationType.DELETE, `plugin_records/${recordId}`);
    }
  }
}

export function createPluginStorageClient(pluginId: string): PluginStorageClient {
  const safePluginId = slugifyPluginId(pluginId);
  return {
    pluginId: safePluginId,
    listRecords: <T extends Record<string, unknown> = Record<string, unknown>>(limitCount = 100) =>
      listPluginRecords<T>(safePluginId, limitCount),
    saveRecord: <T extends Record<string, unknown> = Record<string, unknown>>(input: {
      recordKey: string;
      title: string;
      payload: T;
      visibility?: PluginRecordVisibility;
    }) => savePluginRecord<T>(safePluginId, input),
    deleteRecord: (recordId: string) => removePluginRecord(safePluginId, recordId),
  };
}
