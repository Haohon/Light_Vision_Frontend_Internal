import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CRITICAL_INCIDENT_TOKENS,
  isBlackoutIncidentText,
  isCriticalIncidentText,
  isSupplyFaultIncidentText,
  normalizeIncidentText,
} from '../src/utils/incidentSeverity.js';

/*
 * MapView.getIncidentTone and MapDataPanel.getIncidentStatus each carried their
 * own copy of these token lists. The copies agreed, but nothing enforced that.
 * The two functions below are the ORIGINAL inline implementations, kept here so
 * the shared module is pinned against the behaviour it replaced.
 */

const originalMapViewTone = (type = '') => {
  const normalized = String(type || '').toLowerCase();
  if (
    ['power_loss', 'power loss', 'power_cut', 'power cut', 'ac_loss', 'ac loss', 'critical'].some(
      (token) => normalized.includes(token),
    )
  ) {
    return 'CRITICAL';
  }
  if (
    normalized.includes('supply') ||
    normalized.includes('undervoltage') ||
    normalized.includes('overvoltage')
  ) {
    return 'SUPPLY_FAULT';
  }
  if (normalized.includes('blackout')) return 'BLACKOUT';
  return null;
};

const originalMapDataPanelStatus = (normalized) => {
  if (
    ['power_loss', 'power loss', 'power_cut', 'power cut', 'ac_loss', 'ac loss'].some((token) =>
      normalized.includes(token),
    )
  ) {
    return 'CRITICAL';
  }
  if (normalized.includes('critical')) return 'CRITICAL';
  if (
    normalized.includes('supply') ||
    normalized.includes('undervoltage') ||
    normalized.includes('overvoltage')
  )
    return 'SUPPLY_FAULT';
  if (
    normalized.includes('node') ||
    normalized.includes('controller') ||
    normalized.includes('circuit')
  )
    return 'NODE_FAULT';
  if (
    normalized.includes('sensor') ||
    normalized.includes('meter') ||
    normalized.includes('measurement')
  )
    return 'SENSOR_FAULT';
  if (normalized.includes('blackout')) return 'BLACKOUT';
  if (normalized.includes('fault')) return 'LANTERN_FAULT';
  return null;
};

const refactoredStatus = (normalized) => {
  if (isCriticalIncidentText(normalized)) return 'CRITICAL';
  if (isSupplyFaultIncidentText(normalized)) return 'SUPPLY_FAULT';
  if (
    normalized.includes('node') ||
    normalized.includes('controller') ||
    normalized.includes('circuit')
  )
    return 'NODE_FAULT';
  if (
    normalized.includes('sensor') ||
    normalized.includes('meter') ||
    normalized.includes('measurement')
  )
    return 'SENSOR_FAULT';
  if (isBlackoutIncidentText(normalized)) return 'BLACKOUT';
  if (normalized.includes('fault')) return 'LANTERN_FAULT';
  return null;
};

const refactoredTone = (type = '') => {
  const normalized = String(type || '').toLowerCase();
  if (isCriticalIncidentText(normalized)) return 'CRITICAL';
  if (isSupplyFaultIncidentText(normalized)) return 'SUPPLY_FAULT';
  if (isBlackoutIncidentText(normalized)) return 'BLACKOUT';
  return null;
};

const CORPUS = [
  'POWER_LOSS',
  'power loss',
  'Power Cut',
  'power_cut',
  'AC_LOSS',
  'ac loss',
  'CRITICAL',
  'critical power cut',
  'E2',
  'supply',
  'SUPPLY_FAULT',
  'undervoltage',
  'OVERVOLTAGE',
  'blackout',
  'BLACKOUT group',
  'node fault',
  'controller offline',
  'circuit issue',
  'sensor drift',
  'meter unavailable',
  'measurement error',
  'lantern fault',
  'FAULT',
  'day burner',
  'unknown',
  '',
  null,
  undefined,
  'Zone 4 outage',
  'critical supply fault',
  'blackout power_loss',
  'sensor fault critical',
];

test('the shared predicates reproduce the original MapDataPanel classification', () => {
  for (const raw of CORPUS) {
    const normalized = normalizeIncidentText(raw);
    assert.equal(
      refactoredStatus(normalized),
      originalMapDataPanelStatus(normalized),
      `classification drifted for ${JSON.stringify(raw)}`,
    );
  }
});

test('the shared predicates reproduce the original MapView tone selection', () => {
  for (const raw of CORPUS) {
    assert.equal(
      refactoredTone(raw),
      originalMapViewTone(raw),
      `tone drifted for ${JSON.stringify(raw)}`,
    );
  }
});

test('both panels now agree on every corpus input', () => {
  for (const raw of CORPUS) {
    const normalized = normalizeIncidentText(raw);
    const tone = refactoredTone(raw);
    const status = refactoredStatus(normalized);
    // Where the tone classifier commits to a severity, the panel classifier
    // must not disagree; this is what the duplicated lists could not guarantee.
    if (tone) assert.equal(status, tone, `panels disagree for ${JSON.stringify(raw)}`);
  }
});

test('normalizeIncidentText joins mixed API fields and drops empties', () => {
  assert.equal(
    normalizeIncidentText('POWER_LOSS', null, 'Zone 4', undefined, ''),
    'power_loss zone 4',
  );
  assert.equal(normalizeIncidentText(), '');
});

test('critical tokens include the supply-cut vocabulary and "critical" itself', () => {
  for (const token of ['power_loss', 'power_cut', 'ac_loss', 'critical']) {
    assert.ok(CRITICAL_INCIDENT_TOKENS.includes(token), `${token} missing`);
    assert.equal(isCriticalIncidentText(`incident ${token} on P123`), true);
  }
});
