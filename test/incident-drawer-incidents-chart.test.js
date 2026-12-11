import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  incidentLanternIdentities,
  incidentNightWindow,
} from '../src/features/incidents/incidentNightMap.js';
import { drawerDetailTabs } from '../src/components/map/lanternDrawer/drawerTabs.js';

/*
 * User, 30 Nov 2026: the lantern drawer's Incidents tab (24 h / 7 d / 30 d
 * chart) is removed from Historical and takes the place of the incident's
 * own 7-day timeline in the Incident details drawer; the maintenance action
 * stays under it.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test("the chart opens on the incident's operation night, 18:00 to 18:00 MYT", () => {
  assert.deepEqual(incidentNightWindow('2026-11-29'), {
    startMs: Date.parse('2026-11-29T10:00:00.000Z'),
    endMs: Date.parse('2026-11-30T10:00:00.000Z'),
  });
  assert.deepEqual(incidentNightWindow(undefined), { startMs: null, endMs: null });
  assert.deepEqual(incidentNightWindow('not-a-date'), { startMs: null, endMs: null });
});

test("the chart asks for every alias of the incident's lantern, once each", () => {
  assert.equal(
    incidentLanternIdentities({ id: 'seputeh:7cc6', node_id: '7cc6', lantern_id: '7CC6' }),
    'SEPUTEH:7CC6,7CC6',
  );
  assert.equal(incidentLanternIdentities({ id: ' ', lantern_id: null }), '');
  assert.equal(incidentLanternIdentities(null), '');
});

test('Historical no longer offers the Incidents tab', () => {
  for (const historyContext of [true, false]) {
    const tabs = drawerDetailTabs({ historyContext, isNarrowDrawer: false, canSeeTelemetry: true });
    assert.deepEqual(
      tabs.filter((tab) => /incident/i.test(tab.label)),
      [],
    );
  }
  const drawer = readSource('src/components/map/LanternDetailsDrawer.jsx');
  assert.doesNotMatch(drawer, /<IncidentsPanel/);
  assert.doesNotMatch(
    readSource('src/components/map/lanternDrawer/drawerTabs.js'),
    /DETAIL_TAB_INCIDENTS/,
  );
});

test('the Incident details drawer shows the chart in place of its timeline, action kept', () => {
  const panel = readSource('src/components/map/IncidentNightDetailsPanel.jsx');
  assert.match(panel, /<IncidentsPanel\s+identities=\{identities\}/);
  assert.doesNotMatch(panel, /Incident Timeline \(/);
  assert.doesNotMatch(panel, /getIncidentNightTimeline/);
  assert.match(panel, /'Create maintenance work'/);
  assert.match(panel, /placeholder="Add note \(kept for this session\)"/);
});
