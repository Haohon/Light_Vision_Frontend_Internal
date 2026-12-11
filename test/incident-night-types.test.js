import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  INCIDENT_NIGHT_SECTIONS,
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
  normalizeIncidentNightResponse,
} from '../src/features/incidents/incidentNightMap.js';
import { STATE_FILTER, STATE_FILTER_LABELS } from '../src/features/map/stateDimensions.js';

/*
 * User, 30 Nov 2026: the Incidents tab's Incident type rows are the Historical
 * panel's Device faults and Site issues rows -- Lantern fault, Node fault,
 * Node degraded, Group power loss / Blackout, Individual supply loss, Late
 * power ON, Under-voltage / Over-voltage.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

const PANEL_ROW_OF_TYPE = {
  lantern_fault: STATE_FILTER.DEVICE_LANTERN,
  node_fault: STATE_FILTER.DEVICE_NODE,
  node_degraded: STATE_FILTER.DEVICE_NODE_DEGRADED,
  group_power_loss: STATE_FILTER.SITE_GROUP_POWER_LOSS,
  supply_loss: STATE_FILTER.SITE_POWER_LOSS,
  late_power_on: STATE_FILTER.SITE_LATE_POWER_ON,
  voltage: STATE_FILTER.SITE_VOLTAGE,
};

test('each incident type is a panel row, in its words and section', () => {
  assert.deepEqual(INCIDENT_NIGHT_TYPE_ORDER, [...Object.keys(PANEL_ROW_OF_TYPE), 'other']);
  for (const [type, token] of Object.entries(PANEL_ROW_OF_TYPE)) {
    assert.equal(INCIDENT_NIGHT_TYPES[type].label, STATE_FILTER_LABELS[token], type);
    assert.equal(
      INCIDENT_NIGHT_TYPES[type].section,
      token.startsWith('DEVICE:') ? 'device' : 'site',
      type,
    );
  }
  assert.deepEqual(
    INCIDENT_NIGHT_SECTIONS.map((section) => section.label),
    ['Device faults', 'Site issues'],
  );
});

test("a type from before the change is shown as Other, today's are kept", () => {
  const feature = (id, type) => ({
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [101.7, 3.15] },
    properties: { id, incident_type: type, status: 'recovered' },
  });
  const { records } = normalizeIncidentNightResponse({
    data: { features: [feature('A', 'late_power_on'), feature('B', 'supply_fault')] },
  });
  assert.deepEqual(
    records.map((record) => record.incident_type),
    ['late_power_on', 'other'],
  );
});

test('every type has its glyph in the sidebar and on the map marker', () => {
  const svg = readSource('src/components/map/IncidentNightGlyph.jsx');
  const canvas = readSource('src/features/map/incidentNightIcons.js');
  for (const { glyph } of Object.values(INCIDENT_NIGHT_TYPES)) {
    if (glyph === 'other') continue;
    assert.match(svg, new RegExp(`\\n  ${glyph}: `), glyph);
    assert.match(canvas, new RegExp(`case '${glyph}':`), glyph);
  }
});

test('the sidebar lists the types under Device faults and Site issues', () => {
  const panel = readSource('src/components/map/IncidentNightSummaryPanel.jsx');
  assert.match(panel, /INCIDENT_NIGHT_SECTIONS\.map\(/);
  assert.match(panel, /INCIDENT_NIGHT_TYPES\[key\]\.section === section\.key/);
  // Other only when something was filed under it.
  assert.match(panel, /Number\(typeTotals\?\.other \|\| 0\) > 0 && renderTypeRow\('other'\)/);
});

test('an incident with no rule id (late power ON, a report) reads cleanly', () => {
  const drawer = readSource('src/components/map/IncidentNightDetailsPanel.jsx');
  assert.match(drawer, /\[incident\.rule_id, incident\.rule_label\]\.filter\(Boolean\)\.join/);
  assert.doesNotMatch(drawer, /\(\$\{incident\.rule_id\}\)\.`/);
});
