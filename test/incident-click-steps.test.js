import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { readMapViewSource } from './helpers/mapViewSource.js';

/*
 * The Incidents map's clicks follow the Live and Historical maps' (user,
 * 7 Dec 2026: "make it the same left and right click flow as live and
 * historical"): left click an area for its view, left click again for the
 * lanterns at that spot, right click one step back.
 */
const { incidentStepBack, unionBounds } = await import('../src/features/map/incidentMapSteps.js');
const read = (path) => readFileSync(path, 'utf8');

test('right click: from the lanterns to the area, from the area to the city', () => {
  assert.equal(incidentStepBack({ area: 'Seputeh', deeper: true, stillFlying: false }), 'area');
  assert.equal(incidentStepBack({ area: 'Seputeh', deeper: false, stillFlying: false }), 'city');
  // A second press while the camera still flies back goes on to the city, as on Live.
  assert.equal(incidentStepBack({ area: 'Seputeh', deeper: true, stillFlying: true }), 'city');
  assert.equal(incidentStepBack({ area: null, deeper: true, stillFlying: false }), 'city');
});

test("an area's view takes in its boundary and every fault light past it", () => {
  const boundary = [
    [101.66, 3.06],
    [101.71, 3.12],
  ];
  const lights = [
    [101.64, 3.07],
    [101.7, 3.1],
  ];
  assert.deepEqual(unionBounds(boundary, lights), [
    [101.64, 3.06],
    [101.71, 3.12],
  ]);
  assert.deepEqual(unionBounds(boundary, null), boundary);
  assert.deepEqual(unionBounds(null, lights), lights);
  assert.equal(unionBounds(null, null), null);
});

test('the areas take clicks in Incidents, and a click with no light is a step', () => {
  const pointer = read('src/features/map/hooks/useMapPointer.js');
  assert.match(pointer, /'incident-night-core', 'parliament-fill'\]/);
  const mapView = readMapViewSource();
  assert.match(mapView, /if \(isIncidentMode\) clickIncidentGround\(e, null\);/);
  assert.match(
    mapView,
    /clickIncidentGround\(e, areaFeature \? getParliamentName\(areaFeature\) : null\);/,
  );
  // A light still opens its lantern first.
  assert.ok(
    mapView.indexOf('if (incidentNightFeature) {') <
      mapView.indexOf('clickIncidentGround(e, areaFeature'),
  );
});

test("left click: an area's view, then the Live map's own fly to the lanterns", () => {
  const steps = read('src/features/map/hooks/useIncidentMapSteps.js');
  const ground = steps.slice(
    steps.indexOf('const clickIncidentGround'),
    steps.indexOf('const stepBackIncidentMap'),
  );
  assert.match(
    ground,
    /if \(selection\.parliament\) \{[\s\S]*isAtLanternPoleZoom\(event\.target\)[\s\S]*flyToLanternLevel\(/,
  );
  assert.match(ground, /if \(name\) selectIncidentArea\(name\);/);
  // The area's view is the Live map's parliament view: flat.
  assert.match(steps, /getLevelOrientation\(MAP_LEVEL\.PARLIAMENT\)/);
});

test('right click in Incidents takes the incident ladder, not the Live one', () => {
  const pointer = read('src/features/map/hooks/useMapPointer.js');
  const menu = pointer.slice(
    pointer.indexOf('const handleMapContextMenu'),
    pointer.indexOf('const changeMapType'),
  );
  const incident = menu.indexOf('if (isIncidentMode && stepBackIncidentMap)');
  assert.ok(incident > 0);
  assert.ok(incident < menu.indexOf('resetSelection();'));
  assert.match(
    menu,
    /stillFlying: performance\.now\(\) - parliamentStepAtRef\.current < PARLIAMENT_STEP_SETTLE_MS/,
  );
});

test("a picked area's borders go, as on the Live map", () => {
  const mapView = readMapViewSource();
  assert.match(
    mapView,
    /visualSelectedParliament=\{\s*isIncidentMode \? incidentNight\.selection\.parliament : visualSelectedParliament\s*\}/,
  );
});

test('the Incident Filters rows carry no grey line under them (user, 7 Dec 2026)', () => {
  const panel = readFileSync('src/components/map/IncidentNightSummaryPanel.jsx', 'utf8');
  // The words are kept for the hover title only.
  assert.doesNotMatch(panel, /\shint=\{/);
  assert.match(panel, /title=\{`\$\{meta\.label\} · \$\{meta\.hint\}`\}/);
  assert.match(panel, /title=\{row\.hint \? `\$\{row\.label\} · \$\{row\.hint\}` : undefined\}/);
});
