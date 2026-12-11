import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

// The browser's storage, as the page gets it.
const makeStorage = (store) => ({
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
});
const local = new Map();
const session = new Map();
globalThis.window = globalThis.window || {};
globalThis.window.setTimeout = globalThis.window.setTimeout || setTimeout;
globalThis.window.localStorage = makeStorage(local);
globalThis.window.sessionStorage = makeStorage(session);

const { readCachedAreaRows, writeCachedAreaRows } = await import(
  '../src/features/statistics/liveAreaRowsCache.js'
);
const { clearCachedLiveMapOverviews, STATISTIC_LIVE_ROWS_KEY } = await import(
  '../src/features/map/firstPaintCache.js'
);
const { MAP_DETAIL_OVERVIEW_GC_MS } = await import('../src/features/map/liveMapOverviewQuery.js');
const { setMapDiagnosticsVisible } = await import('../src/utils/mapAudience.js');

afterEach(() => {
  local.clear();
  session.clear();
  setMapDiagnosticsVisible(true);
});

const row = (name, total) => ({ name, total, operating_ON: total - 1, operating_OFF: 1 });

test('an area row written on one visit is read back on the next', () => {
  const at = Date.now();
  writeCachedAreaRows({ SEPUTEH: { at, row: row('SEPUTEH', 4722) } });
  writeCachedAreaRows({ BATU: { at, row: row('BATU', 3074) } });
  const rows = readCachedAreaRows();
  assert.deepEqual(Object.keys(rows).sort(), ['BATU', 'SEPUTEH']);
  assert.equal(rows.SEPUTEH.row.total, 4722);
  assert.equal(rows.SEPUTEH.at, at);
});

test('a row older than an area payload is kept in memory is not read back', () => {
  const now = Date.now();
  writeCachedAreaRows({
    OLD: { at: now - MAP_DETAIL_OVERVIEW_GC_MS - 1, row: row('OLD', 10) },
    NEW: { at: now - 60_000, row: row('NEW', 20) },
  });
  assert.deepEqual(Object.keys(readCachedAreaRows(now)), ['NEW']);
});

test('only the audience that counted the rows reads them back', () => {
  writeCachedAreaRows({ SEPUTEH: { at: Date.now(), row: row('SEPUTEH', 4722) } });
  setMapDiagnosticsVisible(false);
  assert.deepEqual(readCachedAreaRows(), {});
  setMapDiagnosticsVisible(true);
  assert.equal(readCachedAreaRows().SEPUTEH.row.total, 4722);
});

test('sign-out drops the rows with the map first-paint slots', () => {
  writeCachedAreaRows({ SEPUTEH: { at: Date.now(), row: row('SEPUTEH', 4722) } });
  assert.ok(local.has(STATISTIC_LIVE_ROWS_KEY));
  clearCachedLiveMapOverviews();
  assert.equal(local.has(STATISTIC_LIVE_ROWS_KEY), false);
  assert.deepEqual(readCachedAreaRows(), {});
});

test('a damaged slot reads as empty and is replaced on the next write', () => {
  local.set(STATISTIC_LIVE_ROWS_KEY, '{not json');
  assert.deepEqual(readCachedAreaRows(), {});
  writeCachedAreaRows({ BATU: { at: Date.now(), row: row('BATU', 3074) } });
  assert.deepEqual(Object.keys(readCachedAreaRows()), ['BATU']);
});
