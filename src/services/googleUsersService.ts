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

export async function syncSignedInGoogleUser(fbUser: {
  uid: string;
  email: string | null;
  displayName: string | null;
  emailVerified: boolean;
}): Promise<{
  uid: string;
  email: string;
  emailVerified: boolean;
  firestoreRole: string | null;
  firestoreActive: boolean | null;
}> {
  if (!fbUser.emailVerified) {
    return {
      uid: fbUser.uid,
      email: fbUser.email || '',
      emailVerified: false,
      firestoreRole: null,
      firestoreActive: null,
    };
  }

  const userPath = `users/${fbUser.uid}`;
  const userRef = doc(db, 'users', fbUser.uid);
  const email = (fbUser.email || `${fbUser.uid}@user.local`).slice(0, 200);
  const cleanName = (fbUser.displayName || email.split('@')[0] || 'Google User').slice(0, 160);
  const isBootstrap = isBootstrapSuperAdminEmail(fbUser.email);

  const snap = await getDoc(userRef);
  if (snap.exists()) {
    const data = snap.data() as Record<string, unknown>;
    const firestoreRole = isBootstrap
      ? 'superadmin'
      : typeof data.role === 'string'
        ? data.role
        : 'guest';
    const firestoreActive = isBootstrap
      ? true
      : typeof data.active === 'boolean'
        ? data.active
        : true;

    try {
      await updateDoc(userRef, {
        email,
        name: String(data.name || cleanName).slice(0, 160),
        lastLogin: serverTimestamp(),
      });
    } catch {
      // Non-fatal login timestamp update
    }

    return {
      uid: fbUser.uid,
      email,
      emailVerified: true,
      firestoreRole,
      firestoreActive,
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
    handleFirestoreError(err, OperationType.CREATE, userPath);
  }

  return {
    uid: fbUser.uid,
    email,
    emailVerified: true,
    firestoreRole: assignedRole,
    firestoreActive: true,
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
