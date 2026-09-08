import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  FAULT_ISSUE_STATES,
  OPERATIONAL_STATUSES,
  countOperationalOff,
  isConnectivityOnlyState,
  toOperationalStatus,
} from '../src/features/map/mapConstants.js';
import { buildLanternPointsGeoJson } from '../src/features/map/mapGeoJson.js';

/*
 * The Operational Map presents three statuses -- ON yellow, OFF blue, FAULT
 * red -- and OFFLINE is not one of them. A lantern that has stopped reporting
 * is presented as OFF; its real connectivity moved to the lantern's own detail
 * card, next to last_seen.
 *
 * These tests hold the two properties the whole change rests on: the three
 * statuses partition every lantern with nothing left over, and no grey/offline
 * marker survives anywhere in the map's paint.
 */

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('every lantern state resolves to one of exactly three statuses', () => {
  const states = [
    'ON', 'DIM', 'OFF', 'OFFLINE', 'UNKNOWN', 'PENDING_CONFIRMATION',
    'INCOMPLETE_TELEMETRY', ...FAULT_ISSUE_STATES,
    // A token from a snapshot older than the current taxonomy.
    'SOMETHING_UNRECOGNISED', '', null, undefined,
  ];
  states.forEach((state) => {
    assert.ok(
      OPERATIONAL_STATUSES.includes(toOperationalStatus(state)),
      `${String(state)} resolved outside ON/OFF/FAULT`
    );
  });
});

test('a lantern that stopped reporting is presented as OFF, never as OFFLINE', () => {
  assert.equal(toOperationalStatus('OFFLINE'), 'OFF');
  assert.equal(toOperationalStatus('UNKNOWN'), 'OFF');
  // Still recognisable as connectivity where that distinction is wanted --
  // the detail card -- even though the map no longer draws it.
  assert.ok(isConnectivityOnlyState('OFFLINE'));
  assert.ok(isConnectivityOnlyState('UNKNOWN'));
  assert.ok(!isConnectivityOnlyState('OFF'));
});

test('lit means ON and every counted issue means FAULT', () => {
  assert.equal(toOperationalStatus('ON'), 'ON');
  // DIM is lit, so it is ON -- not a fourth status.
  assert.equal(toOperationalStatus('DIM'), 'ON');
  FAULT_ISSUE_STATES.forEach((state) => {
    assert.equal(toOperationalStatus(state), 'FAULT', `${state} should be FAULT`);
  });
  // A fault awaiting confirmation is not yet a fault, so it is not red.
  assert.equal(toOperationalStatus('PENDING_CONFIRMATION'), 'OFF');
  assert.equal(toOperationalStatus('INCOMPLETE_TELEMETRY'), 'OFF');
});

test('ON + OFF + FAULT add up to the registered total', () => {
  // Counts as a parliament rollup produces them: `off` was never incremented
  // for a silent lantern, which is exactly why it is derived rather than read.
  const stats = { total: 5152, on: 1800, issues: 276, off: 0, offline: 3076 };
  const off = countOperationalOff(stats);
  assert.equal(off, 5152 - 1800 - 276);
  assert.equal(stats.on + off + stats.issues, stats.total);
});

test('a group is complete from the zone bootstrap, before device rows land', () => {
  // What the zone bootstrap actually supplies for a group of 473 unlit
  // lanterns: a total, and an `off` that carries only the lanterns it saw
  // explicitly reported OFF. Reading `off` directly rendered `0 0 0` under a
  // subtitle saying the group has 473 lanterns; derived, it is right on the
  // first paint with no wait for the scoped snapshot.
  const zoneBootstrapGroup = { total: 473, on: 0, issues: 0, off: 0 };
  assert.equal(countOperationalOff(zoneBootstrapGroup), 473);
});

test('a source disagreeing with itself cannot produce a negative OFF', () => {
  // Two snapshots 60s apart can report on + issues above the total they were
  // measured against; the row must still render a number.
  assert.equal(countOperationalOff({ total: 10, on: 8, issues: 5 }), 0);
  assert.equal(countOperationalOff({}), 0);
});

test('lantern point features carry the three-status projection', () => {
  const devices = [
    { eui64: 'aa', state: 'OFFLINE' },
    { eui64: 'bb', state: 'DAY_BURNER' },
    { eui64: 'cc', state: 'DIM' },
  ];
  const collection = buildLanternPointsGeoJson({
    devices,
    getLanternPosition: () => [101.6869, 3.139],
    getLanternState: (device) => device.state,
  });
  assert.deepEqual(
    collection.features.map((feature) => feature.properties.status),
    ['OFF', 'FAULT', 'ON']
  );
  // The raw state stays on the feature: the fault sprite and hex-column
  // filters still need the category the single FAULT colour collapses.
  assert.equal(collection.features[1].properties.state, 'DAY_BURNER');
});

test('a status change re-emits the feature rather than serving the cached one', () => {
  const device = { eui64: 'aa', state: 'ON' };
  const options = {
    getLanternPosition: () => [101.6869, 3.139],
    getLanternState: (row) => row.state,
  };
  const lit = buildLanternPointsGeoJson({ devices: [device], ...options });
  assert.equal(lit.features[0].properties.status, 'ON');
  device.state = 'LANTERN_FAULT';
  const faulted = buildLanternPointsGeoJson({ devices: [device], ...options });
  assert.equal(faulted.features[0].properties.status, 'FAULT');
});

test('no lantern paint expression carries an OFFLINE branch', () => {
  const paint = read('src/features/map/lanternPaint.js');
  const layers = read('src/features/map/components/LanternLayers.jsx');
  [['lanternPaint.js', paint], ['LanternLayers.jsx', layers]].forEach(([name, source]) => {
    // Comments explain why OFFLINE is gone; no expression may still branch on it.
    const code = source.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
    assert.ok(!code.includes('OFFLINE'), `${name} still branches on OFFLINE`);
  });
});

test('the dedicated grey offline marker layers are gone', () => {
  const layers = read('src/features/map/components/LanternLayers.jsx');
  assert.ok(!layers.includes('lantern-offline-overview-dot'));
  assert.ok(!layers.includes('offline-selection-highlight'));
  assert.ok(!layers.includes('showOfflineLanterns'));

  // Their ids were hit-test targets, so a leftover reference would make the
  // map query a layer that no longer exists.
  const constants = read('src/features/map/mapConstants.js');
  assert.ok(!constants.includes('lantern-offline-overview-dot'));
  assert.ok(!constants.includes('offline-selection-highlight'));

  const mapView = read('src/components/MapView.jsx');
  assert.ok(!mapView.includes('showOfflineLanterns'));
});

test('lantern colour is driven by status, and status has three branches', () => {
  const paint = read('src/features/map/lanternPaint.js');
  // One helper builds every expression, so there is a single place where a
  // fourth colour could be introduced.
  assert.ok(paint.includes("'match', ['get', 'status']"));
  assert.ok(!paint.includes("'match', ['get', 'state']"));
});

test('the status panel offers no Offline filter row', () => {
  const panel = read('src/components/map/MapDataPanel.jsx');
  const rows = panel.slice(
    panel.indexOf('const operatingStateRows'),
    panel.indexOf('const num =')
  );
  assert.ok(rows.includes("label: 'ON'"));
  assert.ok(rows.includes("label: 'OFF'"));
  assert.ok(!rows.includes("'OFFLINE'"));
});

test('the detail surfaces still state real connectivity next to last_seen', () => {
  const drawer = read('src/components/map/LanternDetailsDrawer.jsx');
  assert.ok(drawer.includes('LIGHT_VISION_OFFLINE_THRESHOLD_MS'));
  assert.ok(drawer.includes("'ONLINE'"));
  assert.ok(drawer.includes('lastSeenDisplay'));

  const popup = read('src/components/map/LanternInsightPopup.jsx');
  assert.ok(popup.includes('isRecordFreshForDisplay'));
  assert.ok(popup.includes('Offline'));
});

test('a lantern is a bounded shadow plus a core, with no glow layers left', () => {
  const layers = read('src/features/map/components/LanternLayers.jsx');
  assert.ok(layers.includes('id="lantern-shadow"'));
  assert.ok(layers.includes('id="lantern-core"'));

  // Every glow mechanism this went through must be gone, not merely dialled
  // down: the heatmap density fields, the circle bloom, the warm light pool
  // and the stacked halo tiers. Comments stripped -- they explain the history
  // on purpose; it is the code that must carry none of it.
  const code = layers.replace(/\/\/.*$/gm, '').replace(/\/\*[\s\S]*?\*\//g, '');
  ['heatmap', 'lantern-bloom', 'lantern-light-field', 'lantern-light-pool',
    'lantern-glow-outer', 'lantern-glow-inner', 'lantern-dense-overview-glow',
  ].forEach((token) => {
    assert.ok(!code.includes(token), `${token} still present`);
  });

  // A shadow keeps its edge. Blur at 1 spreads the gradient across the whole
  // radius, which turns the disc back into a bloom.
  const blurs = [...layers.matchAll(/'circle-blur':\s*([\d.]+)/g)].map((m) => Number(m[1]));
  blurs.forEach((blur) => assert.ok(blur < 0.8, `circle-blur ${blur} is bloom territory`));
});

test('hit testing targets the core, never the shadow', () => {
  const constants = read('src/features/map/mapConstants.js');
  const list = constants.slice(
    constants.indexOf('LANTERN_INTERACTION_LAYER_IDS'),
    constants.indexOf('];', constants.indexOf('LANTERN_INTERACTION_LAYER_IDS'))
  );
  assert.ok(list.includes('lantern-core'));
  // At shadow radius a click would land on whichever disc overlapped the
  // pointer rather than the lantern aimed at.
  assert.ok(!list.includes('lantern-shadow'));
  assert.ok(!list.includes('lantern-glow-inner'));
});
