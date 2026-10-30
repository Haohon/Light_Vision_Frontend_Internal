import assert from 'node:assert/strict';
import test, { afterEach } from 'node:test';

// A tab's sessionStorage, as the browser gives it.
const store = new Map();
globalThis.window = globalThis.window || {};
globalThis.window.setTimeout = globalThis.window.setTimeout || setTimeout;
globalThis.window.sessionStorage = {
  getItem: (key) => (store.has(key) ? store.get(key) : null),
  setItem: (key, value) => {
    store.set(key, String(value));
  },
  removeItem: (key) => {
    store.delete(key);
  },
};

const { readCachedLiveMapOverview, readCachedMapDetailOverview, persistMapDetailOverview } =
  await import('../src/features/map/liveMapOverviewQuery.js');
const { normalizeLanternOverview } = await import('../src/features/map/mapData.js');
const { clearCachedLiveMapOverviews, LIVE_MAP_OVERVIEW_SESSION_KEY, MAP_DETAIL_SESSION_KEY } =
  await import('../src/features/map/firstPaintCache.js');
const { setMapDiagnosticsVisible } = await import('../src/utils/mapAudience.js');

afterEach(() => {
  store.clear();
  setMapDiagnosticsVisible(true);
});

const saveSlot = (audience) =>
  store.set(
    LIVE_MAP_OVERVIEW_SESSION_KEY,
    JSON.stringify({
      cached_at: Date.now(),
      ...(audience ? { audience } : {}),
      payload: { summary: { parliament_breakdown: [{ parlimen: 'SEPUTEH', issues: 61 }] } },
    }),
  );

test("an administrator's saved map is not first-painted for a DBKL account", () => {
  saveSlot('full');
  setMapDiagnosticsVisible(false);
  assert.equal(readCachedLiveMapOverview(), null);
  assert.equal(store.has(LIVE_MAP_OVERVIEW_SESSION_KEY), false, 'and it is discarded');
});

test('the same audience still gets its instant first paint', () => {
  saveSlot('full');
  assert.equal(
    readCachedLiveMapOverview()?.payload?.summary?.parliament_breakdown?.[0]?.issues,
    61,
  );
});

test('a copy saved before audiences were recorded is discarded', () => {
  saveSlot(null);
  assert.equal(readCachedLiveMapOverview(), null);
});

test('sign-out clears both saved copies', () => {
  saveSlot('full');
  store.set(MAP_DETAIL_SESSION_KEY, '{}');
  clearCachedLiveMapOverviews();
  assert.equal(store.size, 0);
});

// User report, 21 Oct: the saved area copy kept positions and the legacy
// status only, so it painted every lantern OFF with every count Unknown.
test('a saved area keeps what the map classifies on, packed, and drops the heavy fields', async () => {
  const live = normalizeLanternOverview({
    summary: { evaluated_at: '2026-10-21T08:00:00Z' },
    lantern_point_fields: [
      'lantern_id',
      'node_id',
      'lat',
      'lng',
      'status',
      'operating_state',
      'health_state',
      'field_report_id',
      'field_report_type',
      'active_rule_id',
      'classification_evidence',
      'rule_version',
    ],
    lantern_light_points: [
      [
        '7304',
        '7304',
        3.1,
        101.7,
        'off',
        'LIFECYCLE',
        'UNKNOWN',
        31,
        'decommissioned',
        null,
        { big: 'x'.repeat(500) },
        'SL_ENGINE_WORKBOOK',
      ],
      [
        '7305',
        '7305',
        3.1,
        101.7,
        'faulty',
        'OFF',
        'FAULTY',
        null,
        null,
        'R08',
        { big: 'y' },
        'SL_ENGINE_WORKBOOK',
      ],
    ],
  });
  persistMapDetailOverview('SEPUTEH', live);
  await new Promise((resolve) => setTimeout(resolve, 10));
  const slot = readCachedMapDetailOverview('SEPUTEH');
  assert.ok(Array.isArray(slot.payload.lantern_light_points), 'packed rows');
  assert.ok(!slot.payload.lantern_point_fields.includes('classification_evidence'));
  assert.ok(!slot.payload.lantern_point_fields.includes('rule_version'));
  const [decommissioned, dark] = normalizeLanternOverview(slot.payload).points;
  assert.equal(decommissioned.operating_state, 'LIFECYCLE');
  assert.equal(decommissioned.field_report_id, 31);
  assert.equal(decommissioned.field_report_type, 'decommissioned');
  assert.equal(dark.active_rule_id, 'R08');
  assert.equal(dark.health_state, 'FAULTY');
});

test('copies saved before the state fields were kept are not read', () => {
  assert.notEqual(MAP_DETAIL_SESSION_KEY, 's5.live-map-detail.v1');
  assert.notEqual(LIVE_MAP_OVERVIEW_SESSION_KEY, 's5.live-map-overview.v2');
});
