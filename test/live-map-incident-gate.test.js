import test from 'node:test';
import assert from 'node:assert/strict';

import { isAlertOnLiveMap, liveMapIncidentIndex } from '../src/api/incidents.js';

/*
 * The Incidents page only shows an alert as ACTIVE when the live map also has
 * that lantern faulted, so a stale latched alert cannot be presented as a live
 * problem. That gate was indexing `overview.incidents` -- zone-level aggregates
 * with synthetic ids ("INC-1") and no lantern identity -- while alerts are keyed
 * by node id. Nothing ever matched, so the page read "No active incidents" with
 * 5,849 active alerts stored and four lanterns faulted on the map.
 *
 * The shapes below are from a live /analytics/lantern-overview response for
 * 2026-09-09 and the matching /alerts/active page.
 */

const LIVE_OVERVIEW = {
  incidents: [
    {
      id: 'INC-3',
      zone: 'SG_JBK1',
      jalan: 'SG_JBK1',
      parlimen: 'Parlimen Segambut',
      type: 'supply_fault',
      count: 2,
    },
    {
      id: 'INC-1',
      zone: 'BTR_SP2',
      jalan: 'BTR_SP2',
      parlimen: 'Parlimen Bandar Tun Razak',
      type: 'supply_fault',
      count: 1,
    },
  ],
  lantern_point_fields: [
    'lantern_id',
    'eui64',
    'node_id',
    'node_class',
    'group_id',
    'lat',
    'lon',
    'status',
  ],
  lantern_light_points: [
    ['B71E', '', 'B71E', 'selmos', 'BTR_SP2', 3.102198, 101.71067, 'supply_fault'],
    ['C988', '', 'C988', 'selmos', 'CH_YLTIF', 3.1, 101.7, 'supply_fault'],
    ['7208', '', '7208', 'selmos', 'SG_JBK1', 3.140247, 101.645548, 'supply_fault'],
  ],
};

const alert = (nodeId, key) => ({ alert_key: key, node_id: nodeId, lantern_id: null, eui64: null });

test('the index carries the faulted lanterns, not just the zone aggregates', () => {
  const index = liveMapIncidentIndex(LIVE_OVERVIEW);

  for (const nodeId of ['B71E', 'C988', '7208']) {
    assert.ok(index.has(nodeId), `${nodeId} should be indexed from lantern_light_points`);
  }
  // The zone rows contribute only their synthetic id -- zone/jalan names are
  // not identity fields, which is exactly why indexing them alone matched
  // nothing.
  assert.ok(index.has('INC-1'));
  assert.equal(index.has('SG_JBK1'), false);
});

test('an alert on a faulted lantern passes the gate', () => {
  const index = liveMapIncidentIndex(LIVE_OVERVIEW);

  assert.equal(isAlertOnLiveMap(alert('C988', 'streetlight:v2:C988:R11'), index), true);
  assert.equal(isAlertOnLiveMap(alert('B71E', 'streetlight:v2:B71E:R10'), index), true);
  assert.equal(isAlertOnLiveMap(alert('7208', 'streetlight:v2:7208:R10'), index), true);
});

test('a stale alert whose lantern is not faulted is still filtered out', () => {
  const index = liveMapIncidentIndex(LIVE_OVERVIEW);
  // The whole point of the gate: 5,849 alerts are latched 'active' in the
  // table while only a handful of lanterns are actually faulted.
  assert.equal(isAlertOnLiveMap(alert('9ADC', 'streetlight:v2:9ADC:R10'), index), false);
  assert.equal(isAlertOnLiveMap(alert('F5CE', 'streetlight:v2:F5CE:R10'), index), false);
});

test('the unpacked point shape works too', () => {
  const index = liveMapIncidentIndex({
    lantern_light_points: [{ lantern_id: 'B71E', node_id: 'B71E', eui64: '' }],
  });
  assert.equal(isAlertOnLiveMap(alert('B71E', 'k'), index), true);
});

test('identity matching is case-insensitive and whitespace-tolerant', () => {
  const index = liveMapIncidentIndex(LIVE_OVERVIEW);
  assert.equal(isAlertOnLiveMap(alert('c988', 'k'), index), true);
  assert.equal(isAlertOnLiveMap(alert('  C988  ', 'k'), index), true);
});

test('an empty overview gates everything shut rather than opening up', () => {
  // Fail closed: if the map classification is unavailable, no alert is
  // promoted to a live incident.
  const index = liveMapIncidentIndex({});
  assert.equal(index.size, 0);
  assert.equal(isAlertOnLiveMap(alert('C988', 'k'), index), false);
});
