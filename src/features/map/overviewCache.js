const DATABASE_NAME = 's5-live-map-cache';
const DATABASE_VERSION = 1;
const STORE_NAME = 'snapshots';
// v3 invalidates snapshots written before SELMOS operational and raw-detail
// telemetry were separated. Those snapshots could briefly render a provider
// FAKE placeholder as a live DAY BURNER until the first network refresh.
const OVERVIEW_KEY = 'lantern-overview-bootstrap-v3';
// This is a rendering bootstrap, not an operational source. Keep it recent
// enough to remove the blank hard-refresh state while the live request runs.
const MAX_CACHE_AGE_MS = 10 * 60 * 1000;
const MIN_CACHE_WRITE_INTERVAL_MS = 5 * 60 * 1000;
let databasePromise = null;
let lastSavedSnapshot = '';
let lastSavedAt = 0;

const openDatabase = () => {
  if (!('indexedDB' in window)) return Promise.resolve(null);
  if (databasePromise) return databasePromise;

  databasePromise = new Promise((resolve) => {
    const request = window.indexedDB.open(DATABASE_NAME, DATABASE_VERSION);
    request.onupgradeneeded = () => {
      const database = request.result;
      if (!database.objectStoreNames.contains(STORE_NAME)) database.createObjectStore(STORE_NAME);
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => resolve(null);
    request.onblocked = () => resolve(null);
  });

  return databasePromise;
};

export async function readCachedOverview() {
  const database = await openDatabase();
  if (!database) return null;

  return new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readonly');
    const request = transaction.objectStore(STORE_NAME).get(OVERVIEW_KEY);
    request.onsuccess = () => {
      const record = request.result;
      const freshEnough = record?.savedAt && Date.now() - record.savedAt <= MAX_CACHE_AGE_MS;
      if (freshEnough && record.payload) {
        lastSavedAt = Number(record.savedAt);
        lastSavedSnapshot = String(
          record.payload.summary?.evaluated_at
          || record.payload.summary?.last_updated
          || ''
        );
      }
      resolve(freshEnough && record.payload ? record : null);
    };
    request.onerror = () => resolve(null);
  });
}

export async function writeCachedOverview(payload = {}) {
  const snapshot = String(payload.summary?.evaluated_at || payload.summary?.last_updated || '');
  if (snapshot && snapshot === lastSavedSnapshot) return;
  if (lastSavedAt && Date.now() - lastSavedAt < MIN_CACHE_WRITE_INTERVAL_MS) return;

  const database = await openDatabase();
  if (!database) return;
  await new Promise((resolve) => {
    const transaction = database.transaction(STORE_NAME, 'readwrite');
    transaction.objectStore(STORE_NAME).put({
      savedAt: Date.now(),
      payload,
    }, OVERVIEW_KEY);
    transaction.oncomplete = resolve;
    transaction.onerror = resolve;
    transaction.onabort = resolve;
  });
  lastSavedSnapshot = snapshot;
  lastSavedAt = Date.now();
}
