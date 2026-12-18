import type { UserAccount } from '../types/app';

export const BOOTSTRAP_SUPER_ADMIN_EMAIL = 'komasputramedia@gmail.com';

export type GoogleUserApprovalStatus = 'superadmin' | 'approved' | 'pending' | 'rejected';

export function isBootstrapSuperAdminEmail(email?: string | null): boolean {
  return (email || '').trim().toLowerCase() === BOOTSTRAP_SUPER_ADMIN_EMAIL;
}

export function classifyGoogleUserStatus(
  user: Pick<UserAccount, 'username' | 'role' | 'active'>,
): GoogleUserApprovalStatus {
  if (isBootstrapSuperAdminEmail(user.username) || (user.active && user.role === 'superadmin')) {
    return 'superadmin';
  }
  if (!user.active) return 'rejected';
  if (user.role === 'guest') return 'pending';
  return 'approved';
}

export function sortGoogleUsersForDirectory(users: ReadonlyArray<UserAccount>): UserAccount[] {
  const rank: Record<GoogleUserApprovalStatus, number> = {
    pending: 0,
    superadmin: 1,
    approved: 2,
    rejected: 3,
  };
  return [...users].sort((a, b) => {
    const sa = rank[classifyGoogleUserStatus(a)];
    const sb = rank[classifyGoogleUserStatus(b)];
    if (sa !== sb) return sa - sb;
    if (a.role === 'admin' && b.role !== 'admin') return -1;
    if (b.role === 'admin' && a.role !== 'admin') return 1;
    const la = a.lastLogin ? Date.parse(a.lastLogin) : 0;
    const lb = b.lastLogin ? Date.parse(b.lastLogin) : 0;
    if (lb !== la) return lb - la;
    return a.username.localeCompare(b.username);
  });
}

export function canActorManageTargetUser(options: {
  actorUid?: string | null;
  actorEmail?: string | null;
  actorRole?: string | null;
  target: Pick<UserAccount, 'id' | 'username' | 'role'>;
}): { allowed: boolean; canAssignAdmin: boolean; reason?: string } {
  const { actorUid, actorEmail, actorRole, target } = options;
  if (!actorUid) {
    return { allowed: false, canAssignAdmin: false, reason: 'Sign in required' };
  }
  if (target.id === actorUid) {
    return { allowed: false, canAssignAdmin: false, reason: 'Current account' };
  }
  if (isBootstrapSuperAdminEmail(target.username)) {
    return { allowed: false, canAssignAdmin: false, reason: 'Original Super Admin' };
  }

  const actorIsSuperAdmin =
    isBootstrapSuperAdminEmail(actorEmail) ||
    (actorRole || '').trim().toLowerCase() === 'superadmin';

  if (actorIsSuperAdmin) {
    return { allowed: true, canAssignAdmin: true };
  }

  const actorIsAdmin = (actorRole || '').trim().toLowerCase() === 'admin';
  if (actorIsAdmin) {
    if (target.role === 'superadmin' || target.role === 'admin') {
      return { allowed: false, canAssignAdmin: false, reason: 'Super Admin only' };
    }
    return { allowed: true, canAssignAdmin: false };
  }

  return { allowed: false, canAssignAdmin: false, reason: 'Admin permission required' };
}
