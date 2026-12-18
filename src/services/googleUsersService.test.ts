import assert from 'node:assert/strict';
import test from 'node:test';
import {
  canActorManageTargetUser,
  classifyGoogleUserStatus,
  sortGoogleUsersForDirectory,
} from './googleUsersLogic.ts';
import type { UserAccount } from '../types/app.ts';

function makeUser(overrides: Partial<UserAccount>): UserAccount {
  return {
    id: 'uid-1',
    username: 'user@example.com',
    name: 'Test User',
    role: 'guest',
    active: true,
    lastLogin: '2026-12-17T00:00:00.000Z',
    createdAt: '2026-12-17T00:00:00.000Z',
    ...overrides,
  };
}

test('classifyGoogleUserStatus distinguishes superadmin, approved, pending, and rejected accounts', () => {
  assert.equal(
    classifyGoogleUserStatus(makeUser({ username: 'komasputramedia@gmail.com', role: 'superadmin' })),
    'superadmin',
  );
  assert.equal(
    classifyGoogleUserStatus(makeUser({ role: 'admin', active: true })),
    'approved',
  );
  assert.equal(
    classifyGoogleUserStatus(makeUser({ role: 'guest', active: true })),
    'pending',
  );
  assert.equal(
    classifyGoogleUserStatus(makeUser({ role: 'admin', active: false })),
    'rejected',
  );
});

test('canActorManageTargetUser grants Super Admin full control while protecting self and bootstrap superadmin', () => {
  const superEmail = 'komasputramedia@gmail.com';
  const targetAdmin = makeUser({ id: 'u-admin', username: 'otheradmin@gmail.com', role: 'admin' });
  const targetStaff = makeUser({ id: 'u-staff', username: 'staff@gmail.com', role: 'staff' });
  const targetBootstrap = makeUser({ id: 'u-boot', username: superEmail, role: 'superadmin' });

  // Original Super Admin can manage admins and staff
  assert.deepEqual(
    canActorManageTargetUser({
      actorUid: 'u-boot',
      actorEmail: superEmail,
      actorRole: 'superadmin',
      target: targetAdmin,
    }),
    { allowed: true, canAssignAdmin: true },
  );

  // Nobody can manage self or original bootstrap Super Admin
  assert.equal(
    canActorManageTargetUser({
      actorUid: 'u-boot',
      actorEmail: superEmail,
      actorRole: 'superadmin',
      target: targetBootstrap,
    }).allowed,
    false,
  );
  assert.equal(
    canActorManageTargetUser({
      actorUid: 'u-other-super',
      actorEmail: 'secondsuper@gmail.com',
      actorRole: 'superadmin',
      target: targetBootstrap,
    }).allowed,
    false,
  );

  // Regular Admin can manage staff/guests, cannot manage other Admins, and cannot mint Admins
  assert.deepEqual(
    canActorManageTargetUser({
      actorUid: 'u-admin',
      actorEmail: 'otheradmin@gmail.com',
      actorRole: 'admin',
      target: targetStaff,
    }),
    { allowed: true, canAssignAdmin: false },
  );
  assert.equal(
    canActorManageTargetUser({
      actorUid: 'u-admin2',
      actorEmail: 'admin2@gmail.com',
      actorRole: 'admin',
      target: targetAdmin,
    }).allowed,
    false,
  );
});

test('sortGoogleUsersForDirectory places pending requests first, then superadmin, approved, and rejected', () => {
  const list = [
    makeUser({ id: '1', username: 'rejected@x.com', role: 'guest', active: false }),
    makeUser({ id: '2', username: 'staff@x.com', role: 'staff', active: true }),
    makeUser({ id: '3', username: 'komasputramedia@gmail.com', role: 'superadmin', active: true }),
    makeUser({ id: '4', username: 'pending@x.com', role: 'guest', active: true }),
  ];

  const sorted = sortGoogleUsersForDirectory(list);
  assert.deepEqual(
    sorted.map((u) => u.id),
    ['4', '3', '2', '1'],
  );
});
