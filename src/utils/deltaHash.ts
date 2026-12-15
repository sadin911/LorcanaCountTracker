/**
 * Shared canonical hashing & Firestore undefined-stripping helpers.
 * Pure TypeScript with zero browser-only globals so both `src/` and `worker/` can import it.
 */

export function stripUndefinedDeep<T>(value: T): T {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item !== undefined) {
        out.push(stripUndefinedDeep(item));
      }
    }
    return out as unknown as T;
  }
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      if (v !== undefined) {
        out[k] = stripUndefinedDeep(v);
      }
    }
    return out as T;
  }
  return value;
}

export function canonicalizeValue(value: unknown): unknown {
  if (Array.isArray(value)) {
    const out: unknown[] = [];
    for (const item of value) {
      if (item !== undefined) {
        out.push(canonicalizeValue(item));
      }
    }
    return out;
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, v]) => v !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
    const out: Record<string, unknown> = {};
    for (const [k, v] of entries) {
      out[k] = canonicalizeValue(v);
    }
    return out;
  }
  return value;
}

export function computeCanonicalHash(value: unknown): string {
  return JSON.stringify(canonicalizeValue(value));
}
