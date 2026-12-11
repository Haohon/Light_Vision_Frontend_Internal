/*
 * The Analytic page's last night, kept in this browser (user, 7 Dec 2026: "can
 * u make this page load faster while when user first click it ? or refresh").
 *
 * The page needs the night report with a row per lantern -- 48.7 MB of JSON
 * for 38k lanterns, 6-14 s to build, send and parse -- and where each lantern
 * stood. Cut to what the map uses (compactNightReport, positionIndex) it is a
 * few MB, kept here in IndexedDB (localStorage holds 5 MB at most, and writing
 * it there blocks the page). A refresh or a return to the page draws from it
 * at once, and the fresh answer replaces it when it lands.
 *
 * Only the latest stored night is ever shown from here: the page compares the
 * saved night with the API's list of stored nights first, so an older night
 * never stands in for a newer one.
 */
const DB_NAME = 's5-analytic';
const STORE = 'night';
// v2: kept as columns. 38k little row objects and a 40k-entry Map took the
// browser ~1.5 s to read back; a few long arrays take a few milliseconds.
const KEY = 'latest-v2';
const ROW_FIELDS = ['id', 'area', 'operating', 'device', 'site', 'lifecycle', 'road', 'fault'];

/** The page's night ({ report, positionsDate, positions }) as columns. */
export function packNight({ report, positionsDate, positions }) {
  const rows = report?.rows || [];
  const columns = Object.fromEntries(
    ROW_FIELDS.map((field) => [field, rows.map((row) => row[field] ?? null)]),
  );
  columns.keys = rows.map((row) => (row.keys || []).join('\u0001'));
  const keys = [];
  const coords = new Float64Array((positions?.size || 0) * 2);
  let index = 0;
  for (const [key, [lng, lat]] of positions || []) {
    keys.push(key);
    coords[index] = lng;
    coords[index + 1] = lat;
    index += 2;
  }
  return {
    report: { ...report, rows: undefined, rowCount: rows.length },
    columns,
    positionsDate,
    positions: { keys, coords },
  };
}

/** The columns back as the page's night. */
export function unpackNight(packed) {
  const { report, columns, positionsDate } = packed;
  const rows = new Array(report.rowCount);
  for (let index = 0; index < report.rowCount; index += 1) {
    const row = { keys: columns.keys[index] ? columns.keys[index].split('\u0001') : [] };
    for (const field of ROW_FIELDS) row[field] = columns[field][index];
    rows[index] = row;
  }
  const positions = new Map();
  const { keys, coords } = packed.positions;
  for (let index = 0; index < keys.length; index += 1)
    positions.set(keys[index], [coords[index * 2], coords[index * 2 + 1]]);
  const back = { ...report, rows };
  delete back.rowCount;
  return { report: back, positionsDate, positions, savedAt: packed.savedAt };
}
// A report rebuilt since (the morning passes) is fetched behind it anyway.
export const NIGHT_CACHE_MAX_AGE_MS = 24 * 60 * 60_000;

const openDb = () =>
  new Promise((resolve, reject) => {
    if (!globalThis.indexedDB) {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = globalThis.indexedDB.open(DB_NAME, 1);
    request.onupgradeneeded = () => request.result.createObjectStore(STORE);
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });

/** The saved night, or null (none, too old, or no IndexedDB here). */
export async function readNightCache(now = Date.now()) {
  try {
    const db = await openDb();
    const saved = await new Promise((resolve) => {
      const request = db.transaction(STORE, 'readonly').objectStore(STORE).get(KEY);
      request.onsuccess = () => resolve(request.result || null);
      request.onerror = () => resolve(null);
    });
    db.close();
    const night = saved?.columns ? unpackNight(saved) : null;
    return isUsableNightCache(night, now) ? night : null;
  } catch {
    return null;
  }
}

/** Saves { report, positionsDate, positions }; failures are ignored. */
export async function writeNightCache(entry, now = Date.now()) {
  try {
    const db = await openDb();
    await new Promise((resolve) => {
      const tx = db.transaction(STORE, 'readwrite');
      const store = tx.objectStore(STORE);
      store.put({ ...packNight(entry), savedAt: now }, KEY);
      // The first format's copy (4 Dec build), not read any more.
      store.delete('latest');
      tx.oncomplete = resolve;
      tx.onerror = resolve;
      tx.onabort = resolve;
    });
    db.close();
  } catch {
    /* a private window or a full disk: the page just fetches next time */
  }
}

export const isUsableNightCache = (saved, now = Date.now()) =>
  Boolean(
    saved?.report?.operationDate &&
      Array.isArray(saved.report.rows) &&
      Number.isFinite(saved.savedAt) &&
      now - saved.savedAt < NIGHT_CACHE_MAX_AGE_MS,
  );

/*
 * The night the latest report is for, by the clock: a night is stored after
 * the 07:05 pass (Malaysia time), and named by its morning -- the night of
 * 6 -> 7 Dec is 2026-12-07 from 07:05 on 7 Dec. Used only until the API's list
 * of stored nights answers, which can wait seconds behind the report itself.
 */
const STORED_AFTER_MINUTES = 7 * 60 + 5;
export function expectedLatestNight(now = Date.now()) {
  const myt = new Date(now + 8 * 60 * 60_000);
  const minutes = myt.getUTCHours() * 60 + myt.getUTCMinutes();
  if (minutes < STORED_AFTER_MINUTES) myt.setUTCDate(myt.getUTCDate() - 1);
  return myt.toISOString().slice(0, 10);
}

/*
 * The saved night when it is the latest stored one, else null: the API's
 * list decides once it has answered, the clock until then. Never an older
 * night standing in for a newer one.
 */
export const savedNightFor = (saved, latestNight, now = Date.now()) => {
  const night = saved?.report?.operationDate;
  if (!night) return null;
  return night === (latestNight || expectedLatestNight(now)) ? saved : null;
};
