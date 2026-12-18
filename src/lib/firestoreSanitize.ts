import { FieldValue, Timestamp } from 'firebase/firestore';

function isPlainObject(val: unknown): val is Record<string, unknown> {
  if (typeof val !== 'object' || val === null) return false;
  const proto = Object.getPrototypeOf(val);
  return proto === Object.prototype || proto === null;
}

/**
 * Recursively strips `undefined` properties from plain objects and converts
 * `undefined` array elements to `null` while preserving Firestore sentinel
 * instances (`FieldValue` such as `serverTimestamp()`), `Timestamp`, and `Date`.
 */
export function stripUndefined<T>(val: T): T {
  if (val === null || val === undefined) return val;
  if (val instanceof Date || val instanceof Timestamp || val instanceof FieldValue) {
    return val;
  }
  if (Array.isArray(val)) {
    return val.map((item) => (item === undefined ? null : stripUndefined(item))) as unknown as T;
  }
  if (isPlainObject(val)) {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(val)) {
      if (v !== undefined) {
        out[k] = stripUndefined(v);
      }
    }
    return out as T;
  }
  return val;
}
