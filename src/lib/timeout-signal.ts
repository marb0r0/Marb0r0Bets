/**
 * Cross-browser AbortSignal timeout & quota-safe localStorage helpers
 * (prevents TypeError on iOS Safari < 16.4 and QuotaExceededError crashes on 5MB mobile storage).
 */

export function timeoutSignal(ms: number): AbortSignal | undefined {
  if (typeof AbortSignal !== "undefined" && typeof AbortSignal.timeout === "function") {
    try {
      return AbortSignal.timeout(ms);
    } catch {
      // Fall back to AbortController below
    }
  }
  if (typeof AbortController !== "undefined") {
    const controller = new AbortController();
    const timer = setTimeout(() => {
      try {
        controller.abort();
      } catch {
        // Ignore abort errors
      }
    }, ms);
    if (typeof timer === "object" && timer !== null && "unref" in timer && typeof (timer as { unref?: () => void }).unref === "function") {
      (timer as { unref: () => void }).unref();
    }
    return controller.signal;
  }
  return undefined;
}

export function safeStorageSetItem(
  storage: { setItem(key: string, value: string): void } | null | undefined,
  key: string,
  value: string
): boolean {
  if (!storage) return false;
  try {
    storage.setItem(key, value);
    return true;
  } catch {
    return false;
  }
}
