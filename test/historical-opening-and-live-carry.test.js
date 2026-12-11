import test from 'node:test';
import assert from 'node:assert/strict';

import { getInitialHistoricalNightSelection } from '../src/features/map/historicalMapView.js';
import { readFileSync } from 'node:fs';

import {
  LIVE_LANTERN_ZOOM,
  findCarriedLanternRecord,
  findCarriedLiveLantern,
  historicalSelectionRingGeoJson,
  resolveLiveHistoricalCarry,
} from '../src/features/map/liveHistoricalCarry.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/*
 * User, 27 Nov 2026:
 *  1. "when operational window, 7pm - 7am ... let say i open the map at
 *     9.15 pm, then it shall show the 9pm-10pm window at the historical".
 *  2. "in the live map, if user click a lantern or zoom in to a layer that
 *     shows the lantern, then when switch from live to historical, the
 *     historical shall also showing the area with the lantern showing".
 */

const opensAt = (iso) => getInitialHistoricalNightSelection(new Date(iso));

test('inside the night Historical opens on the hour under way', () => {
  assert.deepEqual(opensAt('2026-11-27T21:15:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 21,
    minute: 0,
  });
  // After midnight it is still the night that began the evening before.
  assert.deepEqual(opensAt('2026-11-28T00:10:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 0,
    minute: 0,
  });
  assert.deepEqual(opensAt('2026-11-28T02:40:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 2,
    minute: 0,
  });
  assert.deepEqual(opensAt('2026-11-28T06:59:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 6,
    minute: 0,
  });
  assert.deepEqual(opensAt('2026-11-27T18:30:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 18,
    minute: 0,
  });
});

test('during the day Historical opens on 18:00 of the night that just ended', () => {
  assert.deepEqual(opensAt('2026-11-28T07:00:00+08:00'), {
    operationDate: '2026-11-27',
    hour: 18,
    minute: 0,
  });
  assert.deepEqual(opensAt('2026-11-27T10:00:00+08:00'), {
    operationDate: '2026-11-26',
    hour: 18,
    minute: 0,
  });
  assert.deepEqual(opensAt('2026-11-27T17:59:00+08:00'), {
    operationDate: '2026-11-26',
    hour: 18,
    minute: 0,
  });
});

const square = (west, south, east, north) => ({
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [west, south],
        [east, south],
        [east, north],
        [west, north],
        [west, south],
      ],
    ],
  },
});

const parliaments = [
  { key: 'SEPUTEH', feature: square(101.68, 3.1, 101.7, 3.12) },
  { key: 'BUKIT BINTANG', feature: square(101.7, 3.14, 101.72, 3.16) },
];

test('the city overview carries nothing and keeps the default camera', () => {
  assert.equal(
    resolveLiveHistoricalCarry({ zoom: 12.2, center: [101.69, 3.11], parliaments }),
    null,
  );
});

test('a lantern open in Live carries its own area and itself', () => {
  const node = { lantern_id: 'L-1', parlimen: 'Seputeh', lat: 3.11, lng: 101.69 };
  assert.deepEqual(
    resolveLiveHistoricalCarry({
      selectedNode: node,
      zoom: 18.4,
      center: [101.71, 3.15],
      parliaments,
    }),
    { parliamentKey: 'SEPUTEH', lantern: node },
  );
});

test('a lantern without an area name falls back to the open area, then its position', () => {
  const node = { lantern_id: 'L-2', lat: 3.15, lng: 101.71 };
  assert.equal(
    resolveLiveHistoricalCarry({ selectedNode: node, selectedArea: 'SEPUTEH', parliaments })
      .parliamentKey,
    'SEPUTEH',
  );
  assert.equal(
    resolveLiveHistoricalCarry({ selectedNode: node, parliaments }).parliamentKey,
    'BUKIT BINTANG',
  );
});

test('an area open in Live is carried whatever the zoom', () => {
  assert.deepEqual(resolveLiveHistoricalCarry({ selectedArea: 'SEPUTEH', zoom: 13, parliaments }), {
    parliamentKey: 'SEPUTEH',
    lantern: null,
  });
});

test('zoomed in to the poles in the city view carries the area under the camera', () => {
  assert.deepEqual(
    resolveLiveHistoricalCarry({ zoom: LIVE_LANTERN_ZOOM, center: [101.71, 3.15], parliaments }),
    { parliamentKey: 'BUKIT BINTANG', lantern: null },
  );
  // Zoomed in somewhere no area covers: the place is kept, with no area.
  assert.deepEqual(resolveLiveHistoricalCarry({ zoom: 17, center: [101.5, 3.0], parliaments }), {
    parliamentKey: null,
    lantern: null,
  });
});

test("the carried lantern is found in Historical's area records by any of its ids", () => {
  const records = [
    { identity_key: 'aaa', lantern_id: 'L-9', node_id: 'N-9', eui64: 'E-9' },
    { identity_key: 'bbb', lantern_id: 'L-1', node_id: 'N-1', eui64: 'E-1' },
  ];
  assert.equal(findCarriedLanternRecord(records, { lantern_id: 'L-1' }), records[1]);
  assert.equal(findCarriedLanternRecord(records, { node_id: 'n-9' }), records[0]);
  assert.equal(findCarriedLanternRecord(records, { eui64: 'E-1' }), records[1]);
  assert.equal(findCarriedLanternRecord(records, { lantern_id: 'L-404' }), null);
  assert.equal(findCarriedLanternRecord([], { lantern_id: 'L-1' }), null);
});

test('the mode button carries Live into Historical and back, and then keeps the camera', () => {
  const source = readMapViewSource();
  const start = source.indexOf('if (mapTimelineMode !== key) {');
  const handler = source.slice(start, source.indexOf('className=', start));
  assert.match(
    handler,
    /const keepsPlace =\s+\(key === 'history' &&\s+mapTimelineMode === 'live' &&\s+Boolean\(carryLiveIntoHistorical\?\.\(\)\)\) \|\|\s+\(key === 'live' &&\s+mapTimelineMode === 'history' &&\s+Boolean\(carryHistoricalIntoLive\?\.\(\)\)\) \|\|\s+\(key !== 'incidents' &&\s+mapTimelineMode === 'incidents' &&\s+Boolean\(restoreFromIncidents\?\.\(key\)\)\);/,
  );
  // Through Incidents (user, 3 Dec 2026): parked on the way in, before the
  // selection is cleared.
  assert.ok(
    handler.indexOf("if (key === 'incidents') parkForIncidents?.();") <
      handler.indexOf('setSelectedNode(null);'),
  );
  assert.match(handler, /if \(!keepsPlace\) setSelectedParliament\(null\);/);
  assert.match(handler, /if \(!keepsPlace\) resetToDefaultCamera\(750\);/);
  assert.match(handler, /alignHistoricalTimeToNow\?\.\(\);/);
});

/*
 * User, 30 Nov 2026: "when user at live map, click a lantern then switch to
 * historical ... also have the green ring for selection purpose at
 * historical map view, and then when user switch again to live, the lantern
 * shall not disappear, and still showing the zoom level with lantern showing".
 */

test("Historical's open lantern carries back into Live with its area", () => {
  // As Historical's card holds it: the record, its identity key as id, the area's name.
  const historical = {
    id: 'SEPUTEH:7CC6',
    node_id: '7CC6',
    parlimen: 'SEPUTEH',
    lng: 101.69,
    lat: 3.11,
  };
  assert.deepEqual(
    resolveLiveHistoricalCarry({ selectedNode: historical, zoom: 17.8, parliaments }),
    { parliamentKey: 'SEPUTEH', lantern: historical },
  );
});

test("the carried lantern is found in Live's lanterns by any of its ids", () => {
  const live = [
    { id: 'N-9', node_id: 'N-9' },
    { id: '7cc6', node_id: '7cc6', lantern_id: 'L-7' },
  ];
  assert.equal(findCarriedLiveLantern(live, { id: 'SEPUTEH:7CC6', node_id: '7CC6' }), live[1]);
  assert.equal(findCarriedLiveLantern(live, { lantern_id: 'L-7' }), live[1]);
  assert.equal(findCarriedLiveLantern(live, { node_id: 'N-404' }), null);
  assert.equal(findCarriedLiveLantern([], { node_id: '7CC6' }), null);
  assert.equal(findCarriedLiveLantern(live, null), null);
});

test('Historical rings its open lantern where it draws it', () => {
  const lantern = { id: 'K-1', node_id: '7CC6', lng: 101.69, lat: 3.11 };
  const pointOf = (ring) => ring.features[0].geometry.coordinates;
  // Lantern view: where the lantern stands.
  assert.deepEqual(pointOf(historicalSelectionRingGeoJson(lantern)), [101.69, 3.11]);
  // Fault-bar view: on its mark, fanned apart from a stacked neighbour.
  const marks = {
    type: 'FeatureCollection',
    features: [
      { geometry: { coordinates: [101.6901, 3.1101] }, properties: { id: 'X', node_id: 'X' } },
      {
        geometry: { coordinates: [101.6902, 3.1102] },
        properties: { id: '7CC6', node_id: '7CC6' },
      },
    ],
  };
  assert.deepEqual(pointOf(historicalSelectionRingGeoJson(lantern, marks)), [101.6902, 3.1102]);
  // No mark of its own (not one of the hour's faults): where it stands.
  assert.deepEqual(
    pointOf(historicalSelectionRingGeoJson({ ...lantern, node_id: 'OTHER', id: 'OTHER' }, marks)),
    [101.69, 3.11],
  );
  assert.equal(historicalSelectionRingGeoJson(null), null);
  assert.equal(historicalSelectionRingGeoJson({ id: 'no-position' }), null);
});

test('the Historical ring is drawn in the live green, above the lanterns', () => {
  const source = readSource('src/features/map/components/HistoricalMapLayers.jsx');
  assert.match(source, /'circle-stroke-color': '#22c55e'/);
  const groupRing = source.indexOf('id="historical-group-ring"');
  const lanternRing = source.indexOf('id="historical-lantern-selection"');
  const lanternLayers = source.indexOf('<LanternLayers');
  assert.ok(lanternRing > lanternLayers && lanternRing > groupRing, 'the ring is drawn last');
  assert.match(readMapViewSource(), /selectedHistoricalLantern=\{selectedHistoricalLantern\}/);
});

test('Live reads its lantern gates off the camera when it comes back without moving', () => {
  const source = readSource('src/features/map/hooks/useMapCamera.js');
  assert.match(
    source,
    /if \(usesHistoricalSnapshot\) return;\s+const map = mapRef\.current;\s+if \(!map\?\.getZoom\) return;\s+syncFullMapZoomMode\(map\);\s+syncLive3dZoomMode\(map\);/,
  );
});

test('the lantern carried back opens in Live without moving the camera', () => {
  const source = readSource('src/features/map/hooks/useLiveHistoricalCarry.js');
  assert.match(source, /openLanternDetails\(node, \{ keepCamera: true \}\)/);
});

test('the lantern view is switched on after the mode switch has reset it', () => {
  const source = readMapViewSource();
  const reset = source.indexOf('} = useParliamentData({');
  const carry = source.indexOf('useLiveHistoricalCarry({');
  assert.ok(reset > -1 && carry > -1, 'both hooks are called from MapView');
  assert.ok(carry > reset, "the carry's effects must run after useParliamentData's reset");
});

test('a trip through Incidents parks the place and brings it back (user, 3 Dec 2026)', () => {
  const hook = readFileSync(
    new URL('../src/features/map/hooks/useLiveHistoricalCarry.js', import.meta.url),
    'utf8',
  );
  const park = hook.slice(
    hook.indexOf('const parkForIncidents'),
    hook.indexOf('const restoreFromIncidents'),
  );
  // Live's open lantern, or Historical's, with the camera.
  assert.match(park, /isHistoricalMode \? selectedHistoricalLantern : selectedNode/);
  assert.match(park, /parkedRef\.current = carry \? \{ carry, camera \} : null;/);
  const restore = hook.slice(hook.indexOf('const restoreFromIncidents'));
  // Into Historical by the Live -> Historical path, into Live by the other.
  assert.match(
    restore,
    /pendingRef\.current = \{ \.\.\.carry, at: Date\.now\(\), lanternViewOn: false \}/,
  );
  assert.match(restore, /livePendingRef\.current = carry\.lantern/);
  assert.match(restore, /map\?\.jumpTo\?\.\(\{ center: camera\.center, zoom: camera\.zoom \}\)/);
});
