import assert from 'node:assert/strict';
import test from 'node:test';

import {
  emptyFields,
  matchingPreset,
  panelRowFor,
  PRESET_GROUPS,
  PRESETS,
} from '../src/features/simulation/simulationMessage.js';

const preset = (id) => PRESETS.find((entry) => entry.id === id).fields;
const toldOn = (f) => [1, 2].includes(f.lamp_ctrl);
const normalVolts = (f) => f.voltage_v >= 206 && f.voltage_v <= 260;

// The engine's device fault layers (s5-api deviceFaultLayerOf, user rule 29 Oct).
const layerOf = (f) => {
  if (f.zcd === 0) return null;
  if (
    toldOn(f) &&
    normalVolts(f) &&
    f.current_a >= 0.1 &&
    f.current_a <= 0.2 &&
    f.power_w >= 5 &&
    f.power_w <= 15
  )
    return 'LANTERN';
  if (toldOn(f) && normalVolts(f) && f.current_a < 0.1 && f.power_w < 5) return 'NODE';
  if (f.voltage_v === 0 && f.power_w === 0 && f.vsensor !== 1) return 'VSEN';
  return null;
};

test('the device fault presets sit inside their layer', () => {
  assert.equal(layerOf(preset('lantern_fault')), 'LANTERN');
  assert.equal(layerOf(preset('lantern_fault_dim')), 'LANTERN');
  assert.equal(preset('lantern_fault_dim').lamp_ctrl, 2);
  assert.equal(layerOf(preset('failed_to_turn_on')), 'NODE');
  assert.equal(layerOf(preset('voltage_sensor')), 'VSEN');
  assert.equal(layerOf(preset('between_layers')), null, 'the accepted gap matches no layer');
  assert.equal(layerOf(preset('lit')), null);
});

test('every preset belongs to a group and names its panel row', () => {
  const groups = new Set(PRESET_GROUPS.map((group) => group.id));
  PRESETS.forEach((entry) => {
    assert.ok(groups.has(entry.group), entry.id);
    assert.ok(entry.panel, entry.id);
  });
  assert.equal(new Set(PRESETS.map((entry) => entry.id)).size, PRESETS.length);
});

test('the form matches a preset until a value is changed', () => {
  assert.equal(matchingPreset(emptyFields()).id, 'lit');
  assert.equal(matchingPreset({ ...preset('failed_to_turn_on') }).id, 'failed_to_turn_on');
  assert.equal(matchingPreset({ ...preset('failed_to_turn_on'), power_w: 3 }), null);
});

const result = (verdict, ack = 'H1') => ({
  verdict: { quality: { status: 'VALID' }, lifecycle_after: {}, ...verdict },
  event: { ack_code: ack },
});

test('the result names the right panel row the engine put the lantern in', () => {
  assert.equal(
    panelRowFor(
      result({ rule_id: 'R17', lifecycle_after: { status: 'ACTIVE', active_rule_id: 'R17' } }),
    ),
    'Device faults › Node fault (warning)',
  );
  assert.equal(
    panelRowFor(
      result({ rule_id: 'R05', lifecycle_after: { status: 'ACTIVE', active_rule_id: 'R05' } }),
    ),
    'Device faults › Node degraded (warning)',
  );
  assert.equal(
    panelRowFor(
      result({ rule_id: 'R09', lifecycle_after: { status: 'ACTIVE', active_rule_id: 'R09' } }),
    ),
    'Device faults › Lantern fault',
  );
  assert.equal(panelRowFor(result({ rule_id: 'R10' })), 'Site issues › Under-voltage (warning)');
  assert.match(panelRowFor(result({ rule_id: 'R01' }, 'E2')), /scheduled switch-off/);
  assert.match(panelRowFor(result({ rule_id: null })), /normal OFF/);
  assert.equal(
    panelRowFor({ verdict: { quality: { status: 'INVALID' } } }),
    'Unchanged (reading ignored)',
  );
});
