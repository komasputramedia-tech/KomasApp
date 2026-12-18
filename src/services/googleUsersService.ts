import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
} from 'firebase/firestore';
import { auth, db, handleFirestoreError, OperationType } from '../lib/firebase';
import type { RoleId, UserAccount } from '../types/app';
import {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  canActorManageTargetUser,
  classifyGoogleUserStatus,
  isBootstrapSuperAdminEmail,
  sortGoogleUsersForDirectory,
  type GoogleUserApprovalStatus,
} from './googleUsersLogic';

export {
  BOOTSTRAP_SUPER_ADMIN_EMAIL,
  canActorManageTargetUser,
  classifyGoogleUserStatus,
  isBootstrapSuperAdminEmail,
  sortGoogleUsersForDirectory,
  type GoogleUserApprovalStatus,
};

function toIsoString(val: unknown): string {
  if (!val) return new Date().toISOString();
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return new Date().toISOString();
}

function toOptionalIsoString(val: unknown): string | null {
  if (!val) return null;
  if (val instanceof Timestamp) return val.toDate().toISOString();
  if (val instanceof Date) return val.toISOString();
  if (typeof val === 'string') return val;
  if (typeof (val as { toDate?: () => Date }).toDate === 'function') {
    return (val as { toDate: () => Date }).toDate().toISOString();
  }
  return null;
}

function mapDocToUserAccount(data: Record<string, unknown>, docId: string): UserAccount {
  return {
    id: String(data.uid || docId || ''),
    username: String(data.email || ''),
    name: String(data.name || ''),
    role: (data.role || 'guest') as RoleId,
    active: data.active !== false,
    lastLogin: toOptionalIsoString(data.lastLogin),
    createdAt: toIsoString(data.createdAt),
  };
}

export interface SyncedGoogleUserResult {
  uid: string;
  email: string;
  emailVerified: boolean;
  firestoreRole: RoleId | null;
  firestoreActive: boolean | null;
  account: UserAccount | null;
}

const inFlightUserSync = new Map<string, Promise<SyncedGoogleUserResult>>();

export function syncSignedInGoogleUser(fbUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<SyncedGoogleUserResult> {
  const existing = inFlightUserSync.get(fbUser.uid);
  if (existing) return existing;

  const task = syncSignedInGoogleUserImpl(fbUser).finally(() => {
    inFlightUserSync.delete(fbUser.uid);
  });
  inFlightUserSync.set(fbUser.uid, task);
  return task;
}

async function syncSignedInGoogleUserImpl(fbUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<SyncedGoogleUserResult> {
  if (!fbUser.emailVerified) {
    return {
      uid: fbUser.uid,
      email: fbUser.email || '',
      emailVerified: false,
      firestoreRole: null,
      firestoreActive: null,
      account: null,
    };
  }

  const userPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);
  const email = (fbUser.email || `${fbUser.uid}@user.local`).slice(0, 200);
  const cleanName = (fbUser.displayName || email.split('@')[0] || 'Google User').slice(0, 160);
  const isBootstrap = isBootstrapSuperAdminEmail(fbUser.email);

  let snap;
  try {
    snap = await getDoc(userRef);
  } catch (err) {
    handleFirestoreError(err, OperationType.GET, userPath);
  }

  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    const firestoreRole: RoleId = isBootstrap
      ? 'superadmin'
      : typeof data.role === 'string'
        ? (data.role as RoleId)
        : 'guest';
    const firestoreActive = isBootstrap
      ? true
      : typeof data.active === 'boolean'
        ? data.active
        : true;
    const resolvedName = String(data.name || cleanName).slice(0, 160);
    const createdAtIso = toIsoString(data.createdAt);
    const nowIso = new Date().toISOString();

    try {
      const updatePayload: Record<string, unknown> = {
        email,
        name: resolvedName,
        lastLogin: serverTimestamp(),
      };
      if (isBootstrap && (data.role !== 'superadmin' || data.active !== true)) {
        updatePayload.role = 'superadmin';
        updatePayload.active = true;
      }
      await updateDoc(userRef, updatePayload);
    } catch {
      // Non-fatal login timestamp update
    }

    return {
      uid: fbUser.uid,
      email,
      emailVerified: true,
      firestoreRole,
      firestoreActive,
      account: {
        id: fbUser.uid,
        username: email,
        name: resolvedName,
        role: firestoreRole,
        active: firestoreActive,
        lastLogin: nowIso,
        createdAt: createdAtIso,
      },
    };
  }

  const assignedRole: RoleId = isBootstrap ? 'superadmin' : 'guest';
  try {
    await setDoc(userRef, {
      uid: fbUser.uid,
      email,
      name: cleanName,
      role: assignedRole,
      active: true,
      lastLogin: serverTimestamp(),
      createdAt: serverTimestamp(),
    });
  } catch (err) {
    // Handle edge race where another client/tab created the doc right before setDoc
    try {
      const retrySnap = await getDoc(userRef);
      if (retrySnap.exists()) {
        const retryData = retrySnap.data() as Record<string, unknown>;
        const retryRole: RoleId = isBootstrap
          ? 'superadmin'
          : typeof retryData.role === 'string'
            ? (retryData.role as RoleId)
            : 'guest';
        const retryActive = isBootstrap ? true : retryData.active !== false;
        const retryAccount = mapDocToUserAccount(retryData, retrySnap.id);
        return {
          uid: fbUser.uid,
          email,
          emailVerified: true,
          firestoreRole: retryRole,
          firestoreActive: retryActive,
          account: {
            ...retryAccount,
            role: retryRole,
            active: retryActive,
          },
        };
      }
    } catch {
      // Fall through to original Firestore error
    }
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  const nowIso = new Date().toISOString();
  return {
    uid: fbUser.uid,
    email,
    emailVerified: true,
    firestoreRole: assignedRole,
    firestoreActive: true,
    account: {
      id: fbUser.uid,
      username: email,
      name: cleanName,
      role: assignedRole,
      active: true,
      lastLogin: nowIso,
      createdAt: nowIso,
    },
  };
}

export async function listGoogleUsers(): Promise<UserAccount[]> {
  if (!auth.currentUser) {
    throw new Error('Sign in with your Super Admin Google account first.');
  }
  const path = 'users';
  try {
    const snap = await getDocs(query(collection(db, path), limit(500)));
    const list = snap.docs.map((d) => mapDocToUserAccount(d.data() as Record<string, unknown>, d.id));
    return sortGoogleUsersForDirectory(list);
  } catch (err) {
    handleFirestoreError(err, OperationType.LIST, path);
  }
}

export async function updateGoogleUserAccess(
  uid: string,
  patch: { role?: RoleId; active?: boolean },
): Promise<UserAccount> {
  const me = auth.currentUser;
  if (!me) throw new Error('Not signed in.');
  if (uid === me.uid) {
    throw new Error('You cannot change your own role or disable yourself.');
  }

  const userPath = `users/${uid}`;
  const userRef = doc(db, 'users', uid);
  const updateFields: Record<string, unknown> = {};
  if (patch.role) updateFields.role = patch.role;
  if (typeof patch.active === 'boolean') updateFields.active = patch.active;

  try {
    await updateDoc(userRef, updateFields);
    const snap = await getDoc(userRef);
    if (!snap.exists()) {
      throw new Error('User record not found.');
    }
    return mapDocToUserAccount(snap.data() as Record<string, unknown>, snap.id);
  } catch (err) {
    handleFirestoreError(err, OperationType.UPDATE, userPath);
  }
}

export async function deleteGoogleUserRecord(uid: string): Promise<void> {
  const me = auth.currentUser;
  if (!me) throw new Error('Not signed in.');
  if (uid === me.uid) {
    throw new Error('You cannot delete your own account.');
  }

  const userPath = `users/${uid}`;
  try {
    await deleteDoc(doc(db, 'users', uid));
  } catch (err) {
    handleFirestoreError(err, OperationType.DELETE, userPath);
  }
}
