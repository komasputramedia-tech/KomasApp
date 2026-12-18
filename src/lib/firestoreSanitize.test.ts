import test from 'node:test';
import assert from 'node:assert/strict';
import { FieldValue, Timestamp, deleteField, serverTimestamp } from 'firebase/firestore';
import { stripUndefined } from './firestoreSanitize';

test('stripUndefined preserves serverTimestamp and deleteField FieldValue instances', () => {
  const st = serverTimestamp();
  const df = deleteField();
  const ts = Timestamp.fromMillis(1700000000000);
  const dt = new Date('2026-01-01T00:00:00.000Z');

  const input = {
    id: 279,
    name: '100 Plus Can',
    optionalUndef: undefined,
    nested: {
      a: 1,
      b: undefined,
      ts,
      dt,
    },
    tags: ['a', undefined, 'b'],
    createdAt: st,
    updatedAt: serverTimestamp(),
    removedField: df,
  };

  const out = stripUndefined(input);

  assert.equal('optionalUndef' in out, false);
  assert.equal('b' in out.nested, false);
  assert.deepEqual(out.tags, ['a', null, 'b']);
  assert.equal(out.createdAt instanceof FieldValue, true);
  assert.equal(out.createdAt, st);
  assert.equal(out.updatedAt instanceof FieldValue, true);
  assert.equal(out.removedField instanceof FieldValue, true);
  assert.equal(out.removedField, df);
  assert.equal(out.nested.ts instanceof Timestamp, true);
  assert.equal(out.nested.ts, ts);
  assert.equal(out.nested.dt instanceof Date, true);
  assert.equal(out.nested.dt, dt);
});
