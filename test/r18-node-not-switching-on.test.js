import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getStreetlightRuleLabel,
  getStreetlightV2LiveStatus,
} from '../src/utils/streetlightRulePresentation.js';

/*
| R17: commanded ON and dark, the node reporting its OFF output held and
| neither ON nor DIM driven. The engine calls it a node fault; every surface
| that names a rule has to agree, or node 984B reads NODE FAULT on the map and
| LANTERN FAULT in its own drawer.
*/

// Node 984B's overview point, 28 Sept 19:43 MYT.
const node984B = {
  classification_authority: 'streetlight_rule_engine_v2',
  lifecycle_status: 'ACTIVE',
  active_rule_id: 'R17',
  rule_id: 'R17',
  status: 'node_fault',
  effective_command: 'ON',
  vrms: 232.81,
  irms: 0.072,
  pwr: 5.9,
  lamp_ctrl: 1,
  on_ctrl: 0,
  dim_ctrl: 0,
  off_ctrl: 1,
};

test('an active R17 is presented as a node fault', () => {
  const live = getStreetlightV2LiveStatus(node984B);
  assert.equal(live.state, 'NODE_FAULT');
  assert.equal(live.ruleId, 'R17');
});

test('R17 is named in plain words', () => {
  // The device fault layers' words (user, 29 Oct).
  assert.equal(getStreetlightRuleLabel('R17'), 'Lamp failed to turn on');
});
