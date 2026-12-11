// Recovery from a code chunk that failed to download: a tab opened before a
// deployment asking for a chunk the new build does not have, or a download that
// failed while the server was overloaded. The browser keeps a failed module
// import, so the only retry is a reload -- done at most once per 30 s, so a
// chunk that keeps failing ends on the error screen instead of a reload loop.
const RECOVERY_KEY = 's5_vite_chunk_recovery';
const RECOVERY_WINDOW_MS = 30_000;

let reloading = false;

export const isReloadingForChunk = () => reloading;

// Reloads the page unless it already did so in the last 30 s. Returns whether
// it reloaded. Without session storage there is no loop guard, so no reload.
export function reloadForFailedChunk({
  storage = globalThis.sessionStorage,
  location = globalThis.location,
  now = Date.now(),
} = {}) {
  if (reloading) return true;
  try {
    const lastRecoveryAt = Number(storage.getItem(RECOVERY_KEY) || 0);
    if (now - lastRecoveryAt < RECOVERY_WINDOW_MS) return false;
    storage.setItem(RECOVERY_KEY, String(now));
  } catch {
    return false;
  }
  reloading = true;
  location.reload();
  return true;
}
