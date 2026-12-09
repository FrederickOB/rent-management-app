import { keyFor, ME_KEY } from './cache';

/**
 * How many tenancies each landlord had in the copy last cached in this browser (src/cache.ts),
 * read at once: on the web the cache is the browser's local storage, which AsyncStorage reads
 * and writes under the same keys. Null when there is no copy, or it cannot be read.
 */
export function cachedTenancyCounts(personId: string | null): readonly number[] | null {
  try {
    const person =
      personId ??
      (JSON.parse(window.localStorage.getItem(ME_KEY) ?? 'null') as { personId?: unknown } | null)
        ?.personId;
    if (typeof person !== 'string') return null;
    const kept = JSON.parse(window.localStorage.getItem(keyFor(person, 'tenancies')) ?? 'null') as {
      data?: unknown;
    } | null;
    if (!Array.isArray(kept?.data)) return null;
    return kept.data.map((group: { tenancies?: unknown }) =>
      Array.isArray(group?.tenancies) ? group.tenancies.length : 0,
    );
  } catch {
    return null;
  }
}

/**
 * The name of the person last signed in in this browser (rememberPerson), read at once, while
 * their session has not run out: the same person, by the same rule, the app opens with offline
 * (src/session.tsx). Home greets them from its first frame, so the greeting's band is its full
 * size before the session answers and nothing under it moves (NFR-PERF, the layout budget). Null
 * when nobody is remembered, the session has run out, or the copy cannot be read. Signing out, or
 * a session the API refuses, empties the copy (clearCache).
 */
export function cachedName(): string | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(ME_KEY) ?? 'null') as {
      name?: unknown;
      sessionExpiresAt?: unknown;
    } | null;
    if (typeof kept?.name !== 'string' || typeof kept.sessionExpiresAt !== 'string') return null;
    return Date.parse(kept.sessionExpiresAt) > Date.now() ? kept.name : null;
  } catch {
    return null;
  }
}
