import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  Ban,
  CheckCircle2,
  Crown,
  LogIn,
  RefreshCw,
  ShieldCheck,
  Trash2,
  UserCheck,
  Users,
} from 'lucide-react';
import { ROLE_LABELS } from '../services/rbacDefaults';
import { formatAuthErrorMessage } from '../services/authError';
import {
  canActorManageTargetUser,
  classifyGoogleUserStatus,
  deleteGoogleUserRecord,
  isBootstrapSuperAdminEmail,
  listGoogleUsers,
  sortGoogleUsersForDirectory,
  updateGoogleUserAccess,
} from '../services/googleUsersService';
import type { RoleId, UserAccount } from '../types/app';

interface UserManagementSectionProps {
  authUser: {
    uid: string;
    email: string | null;
    emailVerified: boolean;
    firestoreRole: string | null;
    firestoreActive: boolean | null;
  } | null;
  isSuperAdmin: boolean;
  authBusy?: boolean;
  onGoogleSignIn: () => void;
}

const ROLE_OPTIONS: RoleId[] = ['superadmin', 'admin', 'manager', 'staff', 'viewer', 'guest'];

export function UserManagementSection({
  authUser,
  isSuperAdmin,
  authBusy = false,
  onGoogleSignIn,
}: UserManagementSectionProps) {
  const [users, setUsers] = useState<UserAccount[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busyUid, setBusyUid] = useState<string | null>(null);
  const [confirmDeleteUid, setConfirmDeleteUid] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'pending' | 'admins' | 'staff' | 'rejected'>('all');

  const canQueryFirestoreUsers = Boolean(
    authUser?.emailVerified &&
      (isSuperAdmin ||
        (authUser.firestoreActive !== false &&
          (authUser.firestoreRole === 'admin' || authUser.firestoreRole === 'superadmin'))),
  );

  const fetchUsers = useCallback(async () => {
    if (!canQueryFirestoreUsers) return;
    setLoading(true);
    setError(null);
    try {
      const list = await listGoogleUsers();
      setUsers(list);
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setLoading(false);
    }
  }, [canQueryFirestoreUsers]);

  useEffect(() => {
    void fetchUsers();
  }, [fetchUsers]);

  const counts = useMemo(() => {
    let pending = 0;
    let admins = 0;
    let rejected = 0;
    for (const u of users) {
      const st = classifyGoogleUserStatus(u);
      if (st === 'pending') pending++;
      else if (st === 'rejected') rejected++;
      if (u.active && (st === 'superadmin' || u.role === 'admin')) admins++;
    }
    return { total: users.length, pending, admins, rejected };
  }, [users]);

  const filteredUsers = useMemo(() => {
    return users.filter((u) => {
      const st = classifyGoogleUserStatus(u);
      if (filter === 'pending') return st === 'pending';
      if (filter === 'admins') return u.active && (st === 'superadmin' || u.role === 'admin');
      if (filter === 'staff') return st === 'approved' && u.role !== 'admin';
      if (filter === 'rejected') return st === 'rejected';
      return true;
    });
  }, [users, filter]);

  const applyUpdate = async (
    target: UserAccount,
    patch: { role?: RoleId; active?: boolean },
    successMessage: string,
  ) => {
    setBusyUid(target.id);
    setError(null);
    setNotice(null);
    setConfirmDeleteUid(null);
    try {
      const updated = await updateGoogleUserAccess(target.id, patch);
      setUsers((prev) => sortGoogleUsersForDirectory(prev.map((u) => (u.id === target.id ? updated : u))));
      setNotice(successMessage);
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  const handleDelete = async (target: UserAccount) => {
    setBusyUid(target.id);
    setError(null);
    setNotice(null);
    try {
      await deleteGoogleUserRecord(target.id);
      setUsers((prev) => prev.filter((u) => u.id !== target.id));
      setConfirmDeleteUid(null);
      setNotice(`Deleted ${target.username} from workspace users.`);
    } catch (err) {
      setError(formatAuthErrorMessage(err));
    } finally {
      setBusyUid(null);
    }
  };

  return (
    <section className="p-6 rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-[#0B1520] space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="space-y-1 max-w-3xl">
          <div className="flex items-center gap-2">
            <Users className="w-4 h-4 text-emerald-500" />
            <h2 className="font-display text-base font-semibold text-slate-900 dark:text-white">
              Google Accounts, Admin Roles &amp; Approvals
            </h2>
            {isSuperAdmin && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300 border border-amber-500/30">
                <Crown className="w-3 h-3" />
                Super Admin Control
              </span>
            )}
          </div>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            Everyone who signs in with Google appears in this list. The <strong>Super Admin</strong> can approve users as <strong>Admin</strong> or <strong>Staff</strong>, reject/disable access, or delete user records.
          </p>
        </div>

        {canQueryFirestoreUsers && (
          <button
            type="button"
            onClick={() => void fetchUsers()}
            disabled={loading}
            className="px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 inline-flex items-center gap-1.5 cursor-pointer"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            Refresh Users
          </button>
        )}
      </div>

      {!canQueryFirestoreUsers ? (
        <div className="p-5 rounded-xl border border-amber-500/30 bg-amber-50/70 dark:bg-amber-950/20 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
          <div className="space-y-1 text-xs">
            <p className="font-semibold text-amber-900 dark:text-amber-200">
              Sign in with Google Admin to load &amp; approve Google accounts
            </p>
            <p className="text-amber-800/90 dark:text-amber-300/90">
              You are viewing Settings in Local PC mode without a Google session. Sign in as the Super Admin (<span className="font-mono">komasputramedia@gmail.com</span>) to view, approve, reject, or delete Google users.
            </p>
          </div>
          <button
            type="button"
            onClick={onGoogleSignIn}
            disabled={authBusy}
            className="px-4 py-2 text-xs font-semibold rounded-lg komas-brand-gradient hover:brightness-110 disabled:opacity-50 text-white inline-flex items-center gap-1.5 shrink-0 cursor-pointer shadow-sm"
          >
            <LogIn className="w-3.5 h-3.5" />
            <span>{authBusy ? 'Signing in...' : 'Sign in with Google'}</span>
          </button>
        </div>
      ) : (
        <>
          {/* Summary KPI Strip + Filter */}
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2 text-xs">
              {(
                [
                  { id: 'all', label: `All (${counts.total})` },
                  { id: 'pending', label: `Pending (${counts.pending})` },
                  { id: 'admins', label: `Admins (${counts.admins})` },
                  { id: 'staff', label: `Staff & Team (${Math.max(0, counts.total - counts.pending - counts.admins - counts.rejected)})` },
                  { id: 'rejected', label: `Rejected (${counts.rejected})` },
                ] as const
              ).map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setFilter(item.id)}
                  className={`px-3 py-1.5 rounded-lg font-medium transition-colors cursor-pointer ${
                    filter === item.id
                      ? 'komas-brand-gradient text-white shadow-xs'
                      : 'border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-[#060E17] text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>

          {counts.pending > 0 && (
            <div className="p-3.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-xs text-amber-800 dark:text-amber-200 flex items-center gap-2">
              <ShieldCheck className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-400" />
              <span>
                <strong>
                  {counts.pending} Google account{counts.pending === 1 ? '' : 's'} waiting for approval.
                </strong>{' '}
                Approve as Admin/Staff, reject to block access, or delete the request below.
              </span>
            </div>
          )}

          {error && (
            <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/10 text-xs text-rose-700 dark:text-rose-300">
              {error}
            </div>
          )}

          {notice && (
            <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/10 text-xs text-emerald-700 dark:text-emerald-300">
              {notice}
            </div>
          )}

          {loading && users.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
              Loading Google accounts from Firestore...
            </div>
          ) : filteredUsers.length === 0 ? (
            <div className="p-6 rounded-lg border border-dashed border-slate-300 dark:border-slate-800 text-center text-xs text-slate-500 dark:text-slate-400">
              No Google accounts match this filter.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-lg border border-slate-200 dark:border-slate-800">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr className="bg-slate-50 dark:bg-[#060E17] border-b border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400">
                    <th className="py-2.5 px-3 font-semibold">Google Account</th>
                    <th className="py-2.5 px-3 font-semibold">Role</th>
                    <th className="py-2.5 px-3 font-semibold">Status</th>
                    <th className="py-2.5 px-3 font-semibold">Last Sign-In</th>
                    <th className="py-2.5 px-3 font-semibold text-right">Actions</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                  {filteredUsers.map((u) => {
                    const status = classifyGoogleUserStatus(u);
                    const isSelf = authUser?.uid === u.id;
                    const isOriginalSuper = isBootstrapSuperAdminEmail(u.username);
                    const perm = canActorManageTargetUser({
                      actorUid: authUser?.uid,
                      actorEmail: authUser?.email,
                      actorRole: isSuperAdmin ? 'superadmin' : authUser?.firestoreRole,
                      target: u,
                    });
                    const isRowBusy = busyUid === u.id;

                    return (
                      <tr
                        key={u.id}
                        className={
                          status === 'pending'
                            ? 'bg-amber-500/5'
                            : status === 'rejected'
                              ? 'bg-rose-500/5 opacity-85'
                              : ''
                        }
                      >
                        <td className="py-3 px-3">
                          <div className="font-medium text-slate-900 dark:text-slate-100 flex flex-wrap items-center gap-1.5">
                            <span>{u.name || u.username}</span>
                            {isSelf && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-blue-500/15 text-blue-600 dark:text-blue-300">
                                You
                              </span>
                            )}
                            {isOriginalSuper && (
                              <span className="px-1.5 py-0.5 rounded text-[10px] font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                                Original Super Admin
                              </span>
                            )}
                          </div>
                          <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400">
                            {u.username}
                          </div>
                        </td>

                        <td className="py-3 px-3">
                          <select
                            aria-label={`Role for ${u.username}`}
                            value={u.role}
                            disabled={!perm.allowed || isRowBusy}
                            onChange={(e) => {
                              const nextRole = e.target.value as RoleId;
                              void applyUpdate(
                                u,
                                { role: nextRole, active: true },
                                `${u.username} set to ${ROLE_LABELS[nextRole]}.`,
                              );
                            }}
                            className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-[#060E17] text-slate-900 dark:text-slate-100 text-xs disabled:opacity-60"
                          >
                            {ROLE_OPTIONS.map((roleId) => {
                              const restricted =
                                !perm.canAssignAdmin &&
                                (roleId === 'superadmin' || roleId === 'admin');
                              return (
                                <option key={roleId} value={roleId} disabled={restricted}>
                                  {ROLE_LABELS[roleId]}
                                </option>
                              );
                            })}
                          </select>
                        </td>

                        <td className="py-3 px-3">
                          {status === 'superadmin' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              <Crown className="w-3 h-3" />
                              Super Admin
                            </span>
                          ) : status === 'approved' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-emerald-500/15 text-emerald-700 dark:text-emerald-300">
                              <CheckCircle2 className="w-3 h-3" />
                              Approved ({ROLE_LABELS[u.role] || u.role})
                            </span>
                          ) : status === 'pending' ? (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-amber-500/15 text-amber-700 dark:text-amber-300">
                              Pending Approval
                            </span>
                          ) : (
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300">
                              <Ban className="w-3 h-3" />
                              Rejected / Disabled
                            </span>
                          )}
                        </td>

                        <td className="py-3 px-3 font-mono tabular-nums text-slate-500 dark:text-slate-400 whitespace-nowrap">
                          {u.lastLogin ? new Date(u.lastLogin).toLocaleString() : 'Never'}
                        </td>

                        <td className="py-3 px-3 text-right">
                          {!perm.allowed ? (
                            <span className="text-[11px] text-slate-400 dark:text-slate-500">
                              {perm.reason || 'Protected'}
                            </span>
                          ) : confirmDeleteUid === u.id ? (
                            <div className="inline-flex items-center justify-end gap-1.5">
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => void handleDelete(u)}
                                className="px-2.5 py-1 rounded-md bg-rose-600 hover:bg-rose-700 text-white font-semibold cursor-pointer disabled:opacity-50"
                              >
                                Confirm Delete
                              </button>
                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => setConfirmDeleteUid(null)}
                                className="px-2 py-1 rounded-md border border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300 cursor-pointer"
                              >
                                Cancel
                              </button>
                            </div>
                          ) : (
                            <div className="inline-flex flex-wrap items-center justify-end gap-1.5">
                              {status === 'pending' && (
                                <>
                                  {perm.canAssignAdmin && (
                                    <button
                                      type="button"
                                      disabled={isRowBusy}
                                      onClick={() =>
                                        void applyUpdate(
                                          u,
                                          { role: 'admin', active: true },
                                          `Approved ${u.username} as Admin.`,
                                        )
                                      }
                                      className="px-2.5 py-1 rounded-md komas-brand-gradient hover:brightness-110 text-white font-semibold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                    >
                                      <ShieldCheck className="w-3 h-3" />
                                      Approve Admin
                                    </button>
                                  )}
                                  <button
                                    type="button"
                                    disabled={isRowBusy}
                                    onClick={() =>
                                      void applyUpdate(
                                        u,
                                        { role: 'staff', active: true },
                                        `Approved ${u.username} as Staff.`,
                                      )
                                    }
                                    className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 font-medium inline-flex items-center gap-1 cursor-pointer disabled:opacity-50"
                                  >
                                    <UserCheck className="w-3 h-3" />
                                    Approve Staff
                                  </button>
                                </>
                              )}

                              {status === 'rejected' ? (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() =>
                                    void applyUpdate(
                                      u,
                                      {
                                        role: u.role === 'guest' ? 'staff' : u.role,
                                        active: true,
                                      },
                                      `Re-approved ${u.username}.`,
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-md border border-emerald-500/40 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/20 font-medium cursor-pointer disabled:opacity-50"
                                >
                                  Approve / Enable
                                </button>
                              ) : (
                                <button
                                  type="button"
                                  disabled={isRowBusy}
                                  onClick={() =>
                                    void applyUpdate(
                                      u,
                                      {
                                        role: status === 'pending' ? 'guest' : u.role,
                                        active: false,
                                      },
                                      `Rejected & disabled ${u.username}.`,
                                    )
                                  }
                                  className="px-2.5 py-1 rounded-md border border-amber-500/40 bg-amber-500/10 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20 font-medium cursor-pointer disabled:opacity-50"
                                >
                                  Reject
                                </button>
                              )}

                              <button
                                type="button"
                                disabled={isRowBusy}
                                onClick={() => setConfirmDeleteUid(u.id)}
                                aria-label={`Delete ${u.username}`}
                                className="p-1.5 rounded-md border border-slate-200 dark:border-slate-700 text-rose-500 hover:bg-rose-500/10 cursor-pointer disabled:opacity-50"
                                title="Delete user record"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}

          <p className="text-[11px] text-slate-500 dark:text-slate-400">
            <strong>Reject</strong> keeps the Google email blocked (<span className="font-mono">active: false</span>) even if they sign in again. <strong>Delete</strong> removes their user profile completely from Firestore.
          </p>
        </>
      )}
    </section>
  );
}
