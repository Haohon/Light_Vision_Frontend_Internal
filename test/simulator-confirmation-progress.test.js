import assert from 'node:assert/strict';
import test from 'node:test';

import {
  confirmationProgress,
  mapDisplayFor,
} from '../src/features/simulation/simulationMessage.js';

const verdict = (after, extra = {}) => ({
  quality: { status: 'VALID' },
  confirm_count: 3,
  rule_id: 'R08',
  lamp_actual_state: 'OFF',
  lifecycle_after: after,
  ...extra,
});

test('a counted fault reading says how far it is from being raised', () => {
  const pending = verdict({ status: 'CANDIDATE', candidate_rule_id: 'R08', candidate_count: 2 });
  assert.deepEqual(confirmationProgress(pending), { ruleId: 'R08', seen: 2, needed: 3 });
  const shown = mapDisplayFor({ verdict: pending, evaluated_at: '2026-10-02T13:00:00.000Z' });
  assert.equal(shown.text, 'OFF', 'the map still draws the lantern by its reading');
  assert.match(shown.note, /Lamp not lighting seen 2 of 3 times in a row/);
});

test('no progress line once the fault is raised or when one reading is enough', () => {
  assert.equal(
    confirmationProgress(verdict({ status: 'ACTIVE', active_rule_id: 'R08', candidate_count: 0 })),
    null,
  );
  assert.equal(
    confirmationProgress(
      verdict(
        { status: 'CANDIDATE', candidate_rule_id: 'R08', candidate_count: 1 },
        { confirm_count: 1 },
      ),
    ),
    null,
  );
});

test('a lamp fault kept through a 21-50 W reading says what clears it', () => {
  const held = verdict(
    {
      status: 'ACTIVE',
      active_rule_id: 'R08',
      action: 'recovery_mismatch_held',
      candidate_count: 0,
    },
    { rule_id: 'R02', confirm_count: 1 },
  );
  const shown = mapDisplayFor({ verdict: held, evaluated_at: '2026-10-02T13:00:00.000Z' });
  assert.equal(shown.text, 'Lamp not lighting');
  assert.match(shown.note, /50 W or more/);
  assert.match(shown.note, /Monitoring/);
});
