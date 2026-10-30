import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  getLanternDisplayState,
  getLanternFreshness,
  getLastKnownLanternDisplayState,
  isLanternDataStale,
  isRecordFreshForDisplay,
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
} from '../src/utils/lanternStatus.js';
import { toOperationalStatus } from '../src/features/map/mapConstants.js';
import { buildLanternPointsGeoJson } from '../src/features/map/mapGeoJson.js';

/*
| Lantern state and data freshness are two independent facts.
|
| The map used to collapse them: a lantern silent for more than an hour was
| rewritten to OFFLINE, which the three-status projection then painted as a
| blue OFF lantern. A lit lantern that missed an hour of heartbeats therefore
| read as switched off, and a standing fault disappeared from the map -- node
| 8EA4 showed OFF at 01:00 with its last reading (235.66 V, 0.751 A, 170.6 W)
| plainly describing a lit lantern.
|
| The rule now: state changes only when a new valid heartbeat is classified.
| Silence is reported as staleness beside the retained state.
*/

const iso = (msAgo) => new Date(Date.now() - msAgo).toISOString();
const MINUTES = 60 * 1000;
const HOURS = 60 * MINUTES;

/*
| Every case here is about retention INSIDE the operating window, so the clock
| is pinned to one rather than left on the wall clock. Past 09:00 Malaysia a
| retained lit state is deliberately reset to OFF -- that is the morning reset,
| and it has its own file (post-window-lit-reset.test.js). Without the pin the
| assertions below would pass at night and fail during the day, which is how a
| deliberate narrowing of the retention rule would have shown up as a flake.
*/
const NIGHT_MYT = Date.UTC(2026, 8, 10, 15, 5, 0); // 23:05 Malaysia time
test.beforeEach(() => mock.timers.enable({ apis: ['Date'], now: NIGHT_MYT }));
test.afterEach(() => mock.timers.reset());

// The 8EA4 record from the report: lit at its last reading, silent for 1h27m.
const silentButLit = () => ({
  lantern_id: '8EA4',
  node_id: '8EA4',
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'NORMAL',
  rule_id: 'R02',
  lamp_state: 'on',
  last_seen: iso(87 * MINUTES),
  vrms: 235.66,
  irms: 0.751,
  pwr: 170.6,
  pf: 0.981,
});

test('a lit lantern that goes silent keeps ON and is reported stale', () => {
  const device = silentButLit();

  assert.equal(isRecordFreshForDisplay(device), false);
  assert.equal(getLanternFreshness(device), 'STALE');
  assert.equal(isLanternDataStale(device), true);

  const display = getLanternDisplayState(device);
  assert.equal(display.state, 'ON');
  assert.equal(display.isStale, true);
  assert.equal(display.isFresh, false);
});

test('the three-status map projection keeps a stale lit lantern in ON, not OFF', () => {
  assert.equal(toOperationalStatus(getLanternDisplayState(silentButLit()).state), 'ON');
});

test('a fresh reading is classified live and is not tagged stale', () => {
  const device = { ...silentButLit(), last_seen: iso(2 * MINUTES) };
  assert.equal(getLanternFreshness(device), 'FRESH');
  const display = getLanternDisplayState(device);
  assert.equal(display.isStale, false);
  assert.equal(display.isFresh, true);
});

test('a latched fault survives the node going quiet', () => {
  const faulted = {
    lantern_id: 'C988',
    classification_authority: 'streetlight_rule_engine_v2',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R08',
    health_status: 'FAULTY',
    last_seen: iso(5 * HOURS),
    pwr: 0,
    vrms: 231.4,
  };

  const display = getLanternDisplayState(faulted);
  assert.equal(display.state, 'LANTERN_FAULT');
  assert.equal(display.isStale, true);
  assert.equal(toOperationalStatus(display.state), 'FAULT');
});

test('a lantern that has never reported has no state to keep', () => {
  const neverSeen = { lantern_id: 'NEW-01' };
  assert.equal(getLanternFreshness(neverSeen), 'MISSING');
  assert.equal(getLanternDisplayState(neverSeen).state, 'OFFLINE');
});

test('the retention cap still bounds how old a last-known state may be', () => {
  const ancient = { ...silentButLit(), last_seen: iso(9 * 24 * HOURS) };
  assert.equal(getLastKnownLanternDisplayState(ancient).state, 'OFFLINE');
  // Just inside the cap a state is still worth showing. Asserted on a latched
  // fault rather than a lit state, because a lit state cannot reach 30 hours
  // any more: a 09:00 has passed in between and the morning reset has taken
  // it (post-window-lit-reset.test.js). The cap is the bound being tested
  // here, so the fixture has to be one the reset does not answer first.
  const old = {
    ...silentButLit(),
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R08',
    health_status: 'FAULTY',
    last_seen: iso(30 * HOURS),
  };
  assert.equal(getLastKnownLanternDisplayState(old).state, 'LANTERN_FAULT');
  // And the lit state retained inside the night it was observed in.
  const tonight = { ...silentButLit(), last_seen: iso(3 * HOURS) };
  assert.equal(getLastKnownLanternDisplayState(tonight).state, 'ON');
});

test('freshness follows the backend when the snapshot declares it', () => {
  const declaredFresh = { ...silentButLit(), data_freshness: 'FRESH' };
  assert.equal(getLanternFreshness(declaredFresh), 'FRESH');
  const declaredStale = { ...silentButLit(), last_seen: iso(1 * MINUTES), data_freshness: 'STALE' };
  assert.equal(getLanternFreshness(declaredStale), 'STALE');
});

test('the offline threshold is the boundary, not a state', () => {
  const justInside = {
    ...silentButLit(),
    last_seen: iso(LIGHT_VISION_OFFLINE_THRESHOLD_MS - 60_000),
  };
  const justOutside = {
    ...silentButLit(),
    last_seen: iso(LIGHT_VISION_OFFLINE_THRESHOLD_MS + 60_000),
  };
  assert.equal(getLanternFreshness(justInside), 'FRESH');
  assert.equal(getLanternFreshness(justOutside), 'STALE');
  // Both sides of the boundary report the same lantern state.
  assert.equal(getLanternDisplayState(justInside).state, 'ON');
  assert.equal(getLanternDisplayState(justOutside).state, 'ON');
});

/*
| The city rollup, the parliament card and the group drill-down each get their
| numbers from a different place -- the backend's status_counts, its
| parliament_breakdown, and a client-side pass over the loaded device rows --
| so the browser's classifier has to reach the same verdict the API did for
| the same record. When it did not, CHERAS reported 1,211 ON at city level and
| 0 ON in every one of its group rows.
|
| The two ways that broke, both fixed here:
*/

test('a meaningless provider token cannot shadow the resolved state', () => {
  // The packed map profile carries lamp_state 'unknown' (the provider saying
  // it does not know) right next to current_state 'on'. Taking the first
  // TRUTHY value in the fallback chain picked the junk token and resolved the
  // whole record to OFFLINE.
  const point = {
    lantern_id: '026B',
    classification_authority: 'streetlight_rule_engine_v2',
    lifecycle_status: 'NORMAL',
    rule_id: 'R02',
    lamp_state: 'unknown',
    current_state: 'on',
    status: 'on',
    last_seen: iso(3 * HOURS),
    vrms: 236.13,
    irms: 0.796,
    pwr: 186.1,
  };

  const display = getLastKnownLanternDisplayState(point);
  assert.equal(display.state, 'ON');
  assert.equal(display.isStale, true);
});

test('a reading past the retention window is aged out, matching the API', () => {
  // The browser has always capped retained state at 48h. The API gained the
  // same bound (LAST_KNOWN_STATE_RETENTION_MS): without it, readings up to 18
  // months old were reported as ON in the city counters while the group
  // drill-down had already dropped them.
  const ancient = { ...silentButLit(), last_seen: iso(400 * 24 * HOURS) };
  assert.equal(getLastKnownLanternDisplayState(ancient).state, 'OFFLINE');
  assert.equal(getLanternFreshness(ancient), 'STALE', 'freshness still describes the clock');
});

test('a future-dated reading is a broken clock, not a newer observation', () => {
  const future = { ...silentButLit(), last_seen: new Date(Date.now() + 325 * HOURS).toISOString() };
  assert.equal(getLastKnownLanternDisplayState(future).state, 'OFFLINE');

  const faultedFuture = {
    lantern_id: '9A29',
    classification_authority: 'streetlight_rule_engine_v2',
    lifecycle_status: 'ACTIVE',
    active_rule_id: 'R08',
    health_status: 'FAULTY',
    last_seen: new Date(Date.now() + 325 * HOURS).toISOString(),
    pwr: 7.8,
    vrms: 242.55,
  };
  assert.equal(getLastKnownLanternDisplayState(faultedFuture).state, 'OFFLINE');
});

test('the resolved backend label short-circuits the whole derivation chain', () => {
  // Every record the overview normalizer emits is stamped `status_source`,
  // and its `status` is the state it already resolved under the same
  // retention bound this function applies. Re-deriving it from raw provider
  // fields is both slower and a second opinion that can disagree -- which is
  // exactly how the city counters and the group drill-down ended up
  // reporting different ON figures for the same lanterns.
  const authoritative = {
    ...silentButLit(),
    status_source: 'analytics_overview_v2',
    status: 'faulty',
    active_rule_id: 'R08',
    // Raw fields that would otherwise resolve to ON. The stamped label wins.
    lamp_state: 'on',
    current_state: 'on',
  };
  const display = getLastKnownLanternDisplayState(authoritative);
  assert.equal(display.state, 'LANTERN_FAULT');
  assert.equal(display.ruleId, 'R08');
  assert.equal(display.isStale, true);

  // An unstamped record is not authoritative and still gets classified.
  const raw = { ...silentButLit(), status: 'faulty' };
  assert.equal(getLastKnownLanternDisplayState(raw).state, 'ON');
});

test('reading the resolved label is never materially slower than re-deriving it', () => {
  // A parliament press re-classifies the scoped set while the camera is
  // flying, so this pass sits directly inside an interaction. An absolute
  // millisecond budget is machine-dependent, so this compares the two paths.
  // That the stamped label is returned at all is the test above; this one
  // only keeps the stamped path from becoming the slow one.
  const build = (stamped) =>
    Array.from({ length: 20000 }, (_, index) => ({
      ...silentButLit(),
      lantern_id: `L${index}`,
      ...(stamped ? { status_source: 'analytics_overview_v2', status: 'on' } : {}),
    }));
  const stamped = build(true);
  const derived = build(false);

  const time = (fleet) => {
    const startedAt = performance.now();
    for (const device of fleet) getLastKnownLanternDisplayState(device);
    return performance.now() - startedAt;
  };
  time(stamped.slice(0, 2000));
  time(derived.slice(0, 2000));

  // Best of three each: since 23 Oct the derived path no longer re-judges the
  // reading against copied rule rows, so the two cost about the same and a
  // shared CI machine flips which one wins (67 ms vs 55 ms on GitHub, 26 Oct).
  // Allow that noise; a stamped path that really got slow is still caught.
  const best = (fleet) => Math.min(time(fleet), time(fleet), time(fleet));
  const stampedMs = best(stamped);
  const derivedMs = best(derived);
  assert.ok(
    stampedMs <= derivedMs * 1.5 + 10,
    `reading the resolved label (${stampedMs.toFixed(0)}ms) should not be slower than re-deriving it (${derivedMs.toFixed(0)}ms)`,
  );
});

test('a record resolves its heartbeat time once, however often it is asked', () => {
  let reads = 0;
  const device = {
    lantern_id: 'PROBE',
    status_source: 'analytics_overview_v2',
    status: 'on',
    get last_seen() {
      reads += 1;
      return iso(3 * HOURS);
    },
  };

  getLastKnownLanternDisplayState(device);
  getLastKnownLanternDisplayState(device);
  getLanternDisplayState(device);
  assert.equal(reads, 1, `heartbeat timestamp resolved ${reads} times, expected 1`);
});

test('the map carries staleness to the paint layer as its own property', () => {
  const collection = buildLanternPointsGeoJson({
    devices: [
      { ...silentButLit(), lat: 3.1, lng: 101.7, __mapStale: true },
      { ...silentButLit(), lantern_id: 'FRESH1', lat: 3.2, lng: 101.8, __mapStale: false },
    ],
    getLanternPosition: (device) => [device.lng, device.lat],
    getLanternState: (device) => getLanternDisplayState(device).state,
  });

  const [stale, fresh] = collection.features;
  assert.equal(stale.properties.stale, true);
  assert.equal(stale.properties.status, 'ON', 'a stale lantern keeps its status');
  assert.equal(fresh.properties.stale, false);
  assert.equal(fresh.properties.status, 'ON');
});

test('the paint expressions fade and mute stale lanterns rather than recolouring them', () => {
  const layers = readFileSync(
    new URL('../src/features/map/components/LanternLayers.jsx', import.meta.url),
    'utf8',
  );
  const paint = readFileSync(
    new URL('../src/features/map/lanternPaint.js', import.meta.url),
    'utf8',
  );

  // The shadow under a lantern is what expresses its STATE, so that is what
  // fades: the pool and both shadow layers all route through staleOpacity.
  const opacityLines = layers.match(/'circle-opacity': .*/g) || [];
  const shadowOpacity = opacityLines.filter((line) => line.includes('shadowOpacity'));
  assert.ok(shadowOpacity.length >= 3, 'expected the pool and both shadows');
  for (const line of shadowOpacity) {
    assert.match(line, /staleOpacity\(/, `not stale-aware: ${line.trim()}`);
  }

  // The core is the exception, and deliberately so. It says "there is a pole
  // here", which silence does not make less true. Fading it too meant that
  // once staleness became the normal condition rather than the exception --
  // SEGAMBUT is 4411 of 4411 stale -- a parliament in daylight showed its
  // fault sprites on bare ground with every OFF lantern painted out.
  const coreOpacity = opacityLines.filter((line) => line.includes('CORE_OPACITY'));
  assert.equal(coreOpacity.length, 1);
  assert.doesNotMatch(coreOpacity[0], /staleOpacity\(/);

  // fill-extrusion-opacity is not data-driven, so the 3D model desaturates.
  assert.match(paint, /const staleAware = /);
  assert.match(paint, /LANTERN_3D_HEAD_COLOR = staleAware\(/);
  assert.match(paint, /LANTERN_3D_GLASS_COLOR = staleAware\(/);
});
