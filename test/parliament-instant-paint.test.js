import test, { mock } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

/*
| Clicking a parliament showed its faults floating on bare ground: a few
| hundred red issue markers and not one of the ~1,800 OFF lanterns around
| them, for as long as the ~2.6 MB scoped snapshot took to arrive.
|
| The position index exists to cover exactly that gap -- poles do not move, so
| a parliament opened once can paint its whole network instantly from
| localStorage while the live snapshot revalidates. Two bugs stopped it:
|
|   1. It was only consulted when NOTHING had been drawn. A parliament click
|      paints the issue-only bootstrap first, so the collection was never
|      empty and the index never ran in the case it was built for.
|   2. It was written from whatever was on screen, including that issue-only
|      bootstrap -- so each visit overwrote the parliament's whole network
|      with just its faults, and the index shrank to the red markers.
*/

// The module reads window.localStorage lazily, so a stub installed before the
// import is enough.
const memoryStore = new Map();
globalThis.window = {
  localStorage: {
    get length() { return memoryStore.size; },
    key: (index) => [...memoryStore.keys()][index] ?? null,
    getItem: (key) => (memoryStore.has(key) ? memoryStore.get(key) : null),
    setItem: (key, value) => { memoryStore.set(key, String(value)); },
    removeItem: (key) => { memoryStore.delete(key); },
  },
};

const {
  buildProvisionalLanternGeoJson,
  DEFINED_STATE_CODES,
  lanternPositionKey,
  readLanternPositions,
  rememberLanternPositions,
} = await import('../src/features/map/lanternPositionCache.js');
const { FAULT_ISSUE_STATES, toOperationalStatus } = await import('../src/features/map/mapConstants.js');

const MYT = (hour, minute = 0) => Date.UTC(2026, 8, 11, hour - 8, minute, 0);
const NIGHT = MYT(23, 5);
const MORNING = MYT(11, 14);

test.beforeEach(() => memoryStore.clear());
test.afterEach(() => mock.timers.reset());

test('a parliament round-trips through the index, both state axes intact', () => {
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  rememberLanternPositions('SEPUTEH', [
    { lat: 3.069628, lon: 101.692604, state: 'OFF', issueState: 'OFF' },
    // The ordinary daylight shape: OFF to look at, still faulted underneath.
    { lat: 3.070111, lon: 101.693222, state: 'OFF', issueState: 'LANTERN_FAULT' },
    { lat: 3.071500, lon: 101.694000, state: 'ON', issueState: 'DAY_BURNER' },
  ]);
  const entries = readLanternPositions('SEPUTEH');
  assert.equal(entries.length, 3);
  assert.deepEqual(entries[0], {
    lat: 3.069628, lon: 101.692604, state: 'OFF', issueState: 'OFF',
  });
  assert.deepEqual(entries[1], {
    lat: 3.070111, lon: 101.693222, state: 'OFF', issueState: 'LANTERN_FAULT',
  });
  // The fault survives on its own axis while the display axis stays lit.
  assert.deepEqual(entries[2], {
    lat: 3.0715, lon: 101.694, state: 'ON', issueState: 'DAY_BURNER',
  });
});

test('every fault category the map can draw has a code of its own', () => {
  // Without this, a new FAULT_ISSUE_STATES entry would fall through the code
  // table's default and be remembered as OFF -- a fault quietly forgotten by
  // the paint that is meant to show it.
  FAULT_ISSUE_STATES.forEach((state) => {
    assert.ok(DEFINED_STATE_CODES[state], `no index code for ${state}`);
  });
  const codes = Object.values(DEFINED_STATE_CODES);
  assert.equal(new Set(codes).size, codes.length, 'index state codes must be unique');
  ['ON', 'DIM', 'OFF'].forEach((state) => {
    assert.ok(DEFINED_STATE_CODES[state], `no index code for ${state}`);
  });
});

test('the index fills in only the poles the real snapshot has not supplied', () => {
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  const entries = [
    { lat: 3.069628, lon: 101.692604, state: 'OFF' },   // a plain OFF pole
    { lat: 3.070111, lon: 101.693222, state: 'OFF', issueState: 'LANTERN_FAULT' }, // in the bootstrap
    { lat: 3.071500, lon: 101.694000, state: 'OFF' },
  ];
  // The bootstrap covers the fault pole, so the placeholder for it must go:
  // the real record has the live status and is the selectable hit target.
  const drawn = new Set([lanternPositionKey(101.693222, 3.070111)]);

  const collection = buildProvisionalLanternGeoJson(entries, { skipPositions: drawn });
  assert.equal(collection.features.length, 2);
  const coords = collection.features.map((f) => f.geometry.coordinates[1]);
  assert.deepEqual(coords, [3.069628, 3.0715]);
});

test('with no skip set every stored pole is drawn', () => {
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  const entries = [{ lat: 3.07, lon: 101.69, state: 'OFF' }];
  assert.equal(buildProvisionalLanternGeoJson(entries).features.length, 1);
  assert.equal(buildProvisionalLanternGeoJson(entries, {}).features.length, 1);
  assert.equal(
    buildProvisionalLanternGeoJson(entries, { skipPositions: new Set() }).features.length,
    1,
  );
});

test('a stored coordinate and the live feature for the same pole share a key', () => {
  // The index stores 6dp; the live feature carries the raw coordinate. Both
  // must resolve to the same key or every pole would be drawn twice.
  assert.equal(
    lanternPositionKey(101.6926040000001, 3.0696280000002),
    lanternPositionKey(101.692604, 3.069628),
  );
  assert.equal(lanternPositionKey(0, 3.07), null);
  assert.equal(lanternPositionKey(101.69, null), null);
});

test('placeholders stay unselectable however much state they carry', () => {
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  const [feature] = buildProvisionalLanternGeoJson([
    { lat: 3.07, lon: 101.69, state: 'OFF', issueState: 'LANTERN_FAULT' },
  ]).features;
  // No array_index and a prefixed identity: the click handler resolves a
  // lantern by identity or by index into the real device array, and this
  // matches neither. This is what keeps a remembered reading from being
  // mistaken for a record now that it looks like one.
  assert.equal(feature.properties.array_index, undefined);
  assert.match(String(feature.properties.identity), /^provisional-/);
  assert.equal(feature.properties.provisional, true);
  assert.equal(feature.properties.stale, true);
});

test('a placeholder paints the remembered fault, not an anonymous disc', () => {
  mock.timers.enable({ apis: ['Date'], now: MORNING });
  const features = buildProvisionalLanternGeoJson([
    { lat: 3.07, lon: 101.69, state: 'OFF', issueState: 'LANTERN_FAULT' },
    { lat: 3.08, lon: 101.70, state: 'OFF', issueState: 'DAY_BURNER' },
    { lat: 3.09, lon: 101.71, state: 'OFF', issueState: 'OFF' },
  ]).features;

  /*
   * The three properties the point layers read, built as
   * buildLanternPointsGeoJson builds them for a real device row: the sprite
   * layer filters on issueState, the disc colour comes from status. A stale
   * fault is OFF to look at with its category underneath -- so these must NOT
   * come out as status FAULT, or every pole would flip colour a second later
   * when the scoped snapshot lands.
   */
  assert.deepEqual(features.map((f) => f.properties.issueState),
    ['LANTERN_FAULT', 'DAY_BURNER', 'OFF']);
  assert.deepEqual(features.map((f) => f.properties.status), ['OFF', 'OFF', 'OFF']);
  assert.deepEqual(features.map((f) => f.properties.state), ['OFF', 'OFF', 'OFF']);
  // And the status really is what the real builder would derive.
  features.forEach((f) => {
    assert.equal(f.properties.status, toOperationalStatus(f.properties.state));
  });
});

test("a stored ON hint does not outlive the night", () => {
  // Positions are static; lit state is not. Replaying last night's ON at
  // 11:14 would paint back exactly the daylight ON the morning reset removes.
  mock.timers.enable({ apis: ['Date'], now: MORNING });
  const entries = [{ lat: 3.07, lon: 101.69, state: 'ON', issueState: 'ON' }];
  assert.equal(buildProvisionalLanternGeoJson(entries).features[0].properties.status, 'OFF');
  assert.equal(buildProvisionalLanternGeoJson(entries).features[0].properties.issueState, 'OFF');

  // A remembered FAULT is not a lit state and stands through the reset, the
  // same rule the lantern reset itself applies.
  const faulted = [{ lat: 3.07, lon: 101.69, state: 'OFF', issueState: 'SUPPLY_FAULT' }];
  assert.equal(
    buildProvisionalLanternGeoJson(faulted).features[0].properties.issueState,
    'SUPPLY_FAULT',
  );

  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: NIGHT });
  assert.equal(buildProvisionalLanternGeoJson(entries).features[0].properties.status, 'ON');

  // A lantern lit in daylight is not a leftover to retire -- it is a day
  // burner, and the issue axis is where that is said.
  mock.timers.reset();
  mock.timers.enable({ apis: ['Date'], now: MORNING });
  const [dayBurner] = buildProvisionalLanternGeoJson([
    { lat: 3.07, lon: 101.69, state: 'ON', issueState: 'DAY_BURNER' },
  ]).features;
  assert.equal(dayBurner.properties.issueState, 'DAY_BURNER');
  // Its own display axis still expires, exactly as the reset requires.
  assert.equal(dayBurner.properties.status, 'OFF');
});

/*
| The two MapView gates the fix turns on. Asserted against the source, as the
| other map-wiring tests in this suite are: both are one-line conditions whose
| regression is silent on screen -- the map simply goes back to drawing faults
| on bare ground.
*/
const mapView = readFileSync(new URL('../src/components/MapView.jsx', import.meta.url), 'utf8');

test('the index is consulted until this area is actually drawn, not merely until its data arrives', () => {
  const gate = mapView.slice(
    mapView.indexOf('const isScopedNetworkDrawn ='),
    mapView.indexOf('const provisionalLanternsGeoJson'),
  );
  // Two conditions, and the second is the correction.
  //
  // `hasDetailOverview` alone was the rule, and it is not enough: it flips true
  // the moment the response is parsed, while `visibleLanternScope` can still be
  // falling back to the city bootstrap's issue points for this area -- the
  // state the badge names "scoped data held (5,152 pts) but not drawn". The
  // index paint was therefore switched off at the START of the window it
  // exists to cover, and the operator watched a few hundred faults hang on
  // bare ground with every position already in localStorage.
  assert.match(gate, /hasDetailOverview/);
  assert.match(gate, /isShowingIssueOnlyFallback/);
  // Still not keyed on an empty collection -- that is what made it dead code
  // originally, since the issue-only bootstrap is never empty.
  assert.doesNotMatch(gate, /!lanternsGeoJson\.features\.length/);
  // Without this, a tab that never loads detail points (Incidents) holds
  // hasDetailOverview at false and the placeholders would stand permanently.
  assert.match(gate, /shouldLoadDetailPoints/);
  // Third condition, and the second correction. `isShowingIssueOnlyFallback`
  // is only true when the scope memo found NO rows for this area and had to
  // fall back. It finds some on the ordinary path: `lanterns` holds the
  // city-wide issue-only bootstrap before an area is opened, and every area
  // has issue points in it -- 660 of BUKIT BINTANG's 6,690, measured against
  // the live API. The filter branch therefore returned 660 real rows, the
  // fallback flag stayed false, and this gate declared the network drawn with
  // 90% of it missing: the "showing 660 of 6,690 lanterns" screenshot.
  //
  // So the gate also has to ask how much is actually on screen.
  assert.match(gate, /hasScopedNetworkCoverage/);
  const coverage = mapView.slice(
    mapView.indexOf('const drawnScopedLanternCount ='),
    mapView.indexOf('const isScopedNetworkDrawn ='),
  );
  assert.match(coverage, /selectedParliamentExpectedTotal/);
  // Measured from the real collections only. Counting liveLanternsGeoJson
  // here would be circular -- it already contains the placeholders, so the
  // index paint would satisfy its own gate and immediately switch itself off.
  assert.doesNotMatch(coverage, /liveLanternsGeoJson/);
  assert.doesNotMatch(coverage, /provisional/);
});

test('an incomplete set is never written back over the index', () => {
  const writer = mapView.slice(
    // The destination wins, as it does for detailParliament and
    // visualSelectedParliament: written the other way round this stored the
    // area being flown TO under the key of the area being left.
    mapView.indexOf('const parliamentKey = parliamentVisualTarget || selectedParliament;'),
    mapView.indexOf('rememberLanternPositions(parliamentKey, entries);'),
  );
  assert.match(writer, /!hasDetailOverview/);
});

test('the live collection is assembled by the selector, with the filter state passed in', () => {
  // The merge itself -- placeholders first, so the real features paint on top
  // and win the hit test -- moved into selectLiveLanternCollection and is
  // asserted on behaviour there (live-lantern-collection.test.js), rather than
  // by matching source text. What this file still has to hold is the wiring:
  // each collection reaching the right parameter, and `hasFilters` reaching it
  // at all. Without that last one the selector cannot tell "the snapshot has
  // not arrived" from "the filter matched nothing", which is the bug that put
  // 399 lantern faults on a map filtered to Site issue.
  const memo = mapView.slice(
    mapView.indexOf('const liveLanternsGeoJson ='),
    mapView.indexOf('const hasLanternSelection'),
  );
  assert.match(memo, /selectLiveLanternCollection\(\{/);
  assert.match(memo, /scoped:\s*lanternsGeoJson/);
  assert.match(memo, /provisional:\s*provisionalLanternsGeoJson/);
  assert.match(memo, /issueFallback:\s*issueAreaLanternsGeoJson/);
  assert.match(memo, /hasFilters:\s*hasMapFilters/);
  // And the memo has to recompute when the filter changes, or the map keeps
  // whatever it painted before the filter was pressed.
  //
  // Asserted on the dependency LIST rather than on `}), [hasMapFilters,` as it
  // once was: the memo gained a body when the city-view hex scope was applied
  // here, so the selector call is no longer the whole of it and that exact
  // brace shape is gone. The requirement is unchanged.
  // The FIRST dependency list after the memo opens is this memo's own. The
  // slice above runs to `const hasLanternSelection`, which is several memos
  // later, so searching backwards from its end finds the wrong one.
  const depsStart = memo.indexOf('}, [');
  const deps = memo.slice(depsStart, memo.indexOf(']);', depsStart));
  assert.notEqual(depsStart, -1, 'expected a dependency list for liveLanternsGeoJson');
  assert.match(deps, /hasMapFilters/);

  // The hex scope is applied to the ASSEMBLED collection, not only to
  // displayedMapLanterns. Two of the three sources above never pass through
  // that list -- in the city view `scoped` is empty until the handover
  // finishes, so the selector falls through to `issueFallback`, and those
  // features were being drawn while the scope was correctly narrowed to 2.
  // Measured: 353 faults on screen at z15.2 against a scope of 2.
  assert.match(memo, /lanternHexScope/);
  assert.match(deps, /lanternHexScope/);
});
