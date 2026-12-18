/** Safe storage wrapper that handles SSR, disabled storage, malformed JSON, and quota errors. */
export function getSafeLocalStorage(): Storage | null {
  try {
    if (typeof window === "undefined" || !window.localStorage) return null;
    return window.localStorage;
  } catch {
    return null;
  }
}

export function readJsonStorage<T>(
  key: string,
  fallback: T,
  storage: Storage | null = getSafeLocalStorage()
): T {
  if (!storage) return fallback;
  try {
    const raw = storage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function writeJsonStorage(
  key: string,
  value: unknown,
  storage: Storage | null = getSafeLocalStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, JSON.stringify(value));
    return true;
  } catch {
    return false;
  }
}

export function removeStorageKey(
  key: string,
  storage: Storage | null = getSafeLocalStorage()
): boolean {
  if (!storage) return false;
  try {
    storage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function estimateStorageUsageBytes(
  storage: Storage | null = getSafeLocalStorage()
): number {
  if (!storage) return 0;
  let bytes = 0;
  try {
    for (let i = 0; i < storage.length; i++) {
      const k = storage.key(i);
      if (!k) continue;
      const v = storage.getItem(k) ?? "";
      bytes += (k.length + v.length) * 2;
    }
  } catch {
    return bytes;
  }
  return bytes;
}
