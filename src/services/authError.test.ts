import test from 'node:test';
import assert from 'node:assert/strict';
import { formatAuthErrorMessage } from './authError';

test('formats JSON FirestoreErrorInfo permission error cleanly', () => {
  const payload = JSON.stringify({
    error: 'Missing or insufficient permissions.',
    authInfo: { userId: '7FJWrcrokWdLbGeo3I1mzCwVLx63' },
    operationType: 'get',
    path: 'users/7FJWrcrokWdLbGeo3I1mzCwVLx63',
  });
  const msg = formatAuthErrorMessage(new Error(payload));
  assert.ok(msg.includes('Missing or insufficient permissions.'));
  assert.ok(msg.includes('(get on users/7FJWrcrokWdLbGeo3I1mzCwVLx63)'));
  assert.ok(!msg.startsWith('{'));
});

test('formats generic JSON FirestoreErrorInfo without permission suffix', () => {
  const payload = JSON.stringify({
    error: 'Network request timed out.',
    operationType: 'list',
    path: 'receipts',
  });
  const msg = formatAuthErrorMessage(payload);
  assert.equal(msg, 'Network request timed out. (list on receipts)');
});

test('passes through plain error messages and falls back when empty', () => {
  assert.equal(formatAuthErrorMessage(new Error('Account disabled.')), 'Account disabled.');
  assert.equal(formatAuthErrorMessage(null), 'Unable to sign in to workspace.');
  assert.equal(formatAuthErrorMessage('   '), 'Unable to sign in to workspace.');
});

test('translates Firebase Auth popup and domain error codes into actionable guidance', () => {
  assert.ok(formatAuthErrorMessage({ code: 'auth/popup-blocked' }).includes('pop-up was blocked'));
  assert.ok(formatAuthErrorMessage({ code: 'auth/popup-closed-by-user' }).includes('pop-up closed'));
  assert.ok(formatAuthErrorMessage({ code: 'auth/unauthorized-domain' }).includes('Authorized domains'));
  assert.ok(formatAuthErrorMessage({ code: 'auth/network-request-failed' }).includes('internet connection'));
});
