import test from 'node:test';
import assert from 'node:assert/strict';

import { normalizeLanternOverview } from '../src/features/map/mapData.js';
import {
  isIssueStatusSelection,
  SITE_ISSUE_STATE,
  toLiveMapStatusBucket,
} from '../src/features/map/mapConstants.js';
import { getLanternDisplayState, getLanternIssueState } from '../src/utils/lanternStatus.js';
import { readMapViewSource } from './helpers/mapViewSource.js';

/*
| Seputeh, 29 Sept 15:30: the panel counted 13 site issues and pressing the
| row drew none. The filter picked its axis by asking whether any selected
| status was a fault state, and SITE_ISSUE -- a bucket of four -- is not one,
| so it filtered on the display axis, where every stale site issue reads OFF.
*/

// Node 8E9C as the overview served it: R12 latched, last heard 05:59 MYT.
const node8E9C = normalizeLanternOverview({
  summary: { evaluated_at: '2026-09-29T07:30:00.000Z' },
  lantern_light_points: [
    {
      lantern_id: '8E9C',
      lat: 3.1,
      lng: 101.68,
      status: 'power_loss',
      active_rule_id: 'R12',
      lifecycle_status: 'ACTIVE',
      classification_authority: 'streetlight_rule_engine_v2',
      controller_status: 'stale',
      last_seen: '2026-09-28T21:59:51.930Z',
      vrms: 0,
      effective_command: 'ON',
    },
  ],
}).points[0];

const at1530 = Date.parse('2026-09-29T07:30:00.000Z');
const atTime = (ms, fn) => {
  const real = Date.now;
  Date.now = () => ms;
  try {
    return fn();
  } finally {
    Date.now = real;
  }
};

test('a Site issue filter reads the issue axis', () => {
  assert.equal(isIssueStatusSelection([SITE_ISSUE_STATE]), true);
  assert.equal(isIssueStatusSelection(['LANTERN_FAULT']), true);
  assert.equal(isIssueStatusSelection(['OFF']), false);
  assert.equal(isIssueStatusSelection(['ON', 'DIM']), false);
  assert.equal(isIssueStatusSelection([]), false);
});

test('a stale site issue matches the Site issue filter in the daytime', () => {
  atTime(at1530, () => {
    // The two axes disagree for this lantern by design.
    assert.equal(getLanternDisplayState(node8E9C).state, 'OFF');
    assert.equal(getLanternIssueState(node8E9C), 'CRITICAL');
    const selected = [SITE_ISSUE_STATE];
    const state = isIssueStatusSelection(selected)
      ? getLanternIssueState(node8E9C)
      : getLanternDisplayState(node8E9C).state;
    assert.ok(selected.includes(toLiveMapStatusBucket(state)));
  });
});

test('the map filter chooses its axis through isIssueStatusSelection', () => {
  const source = readMapViewSource();
  // filterTokens: the selection, less a stacked row that only marks (user, 18 Nov 2026).
  assert.match(
    source,
    /const state = isIssueStatusSelection\((selectedMapStatuses|filterTokens)\)/,
  );
  assert.doesNotMatch(source, /selectedMapStatuses\.some\(isFaultIssueState\)/);
});
