import test from 'node:test';
import assert from 'node:assert/strict';

import {
  getPrimaryAction,
  getSeverityTone,
  ordinal,
  summariseBoard,
} from '../src/features/incidents/incidentPresentation.js';
import { INCIDENT_STATUS } from '../src/features/incidents/incidentConstants.js';

test('recurrence ordinals read correctly instead of always saying "rd"', () => {
  // The Active Incidents table rendered `${index}rd in 30d`, producing "2rd"
  // and "4rd" for every repeat that was not the third.
  assert.equal(ordinal(1), '1st');
  assert.equal(ordinal(2), '2nd');
  assert.equal(ordinal(3), '3rd');
  assert.equal(ordinal(4), '4th');
  assert.equal(ordinal(11), '11th');
  assert.equal(ordinal(12), '12th');
  assert.equal(ordinal(13), '13th');
  assert.equal(ordinal(21), '21st');
  assert.equal(ordinal(22), '22nd');
  assert.equal(ordinal(23), '23rd');
  assert.equal(ordinal(101), '101st');
});

test('severity actually varies the badge instead of rendering every row red', () => {
  const critical = getSeverityTone('CRITICAL');
  const medium = getSeverityTone('MEDIUM');
  const low = getSeverityTone('LOW');
  assert.notEqual(critical.badge, medium.badge);
  assert.notEqual(medium.badge, low.badge);
  assert.match(critical.rail, /rose/);
  // An unknown or missing severity degrades to the quietest tone, never to red.
  assert.equal(getSeverityTone(undefined).rail, low.rail);
  assert.equal(getSeverityTone('NONSENSE').rail, low.rail);
});

test('each incident offers exactly one next action, matching its lifecycle state', () => {
  const open = { incident_status: INCIDENT_STATUS.OPEN, maintenance: { ticket_ids: [] } };
  assert.equal(getPrimaryAction(open).key, 'acknowledge');

  const acknowledgedNoTicket = {
    incident_status: INCIDENT_STATUS.ACKNOWLEDGED,
    maintenance: { ticket_ids: [] },
  };
  assert.equal(getPrimaryAction(acknowledgedNoTicket).key, 'request-maintenance');

  const acknowledgedWithTicket = {
    incident_status: INCIDENT_STATUS.ACKNOWLEDGED,
    maintenance: { ticket_ids: ['MT-0088'] },
  };
  assert.equal(getPrimaryAction(acknowledgedWithTicket), null);

  // MONITORING resolves itself once verification passes — spec v1.1 §7 — so the
  // operator is offered nothing to do.
  assert.equal(getPrimaryAction({ incident_status: INCIDENT_STATUS.MONITORING }), null);
  assert.equal(getPrimaryAction({ incident_status: INCIDENT_STATUS.RESOLVED }), null);
});

test('the board summary states the situation in one sentence', () => {
  assert.match(summariseBoard({ activeCount: 0 }), /No active incidents/);
  assert.equal(
    summariseBoard({ activeCount: 1, needsDecisionCount: 1, affectedLanterns: 1 }),
    '1 active incident affecting 1 lantern · 1 waiting on you.',
  );
  assert.equal(
    summariseBoard({ activeCount: 12, needsDecisionCount: 0, affectedLanterns: 47 }),
    '12 active incidents affecting 47 lanterns · nothing waiting on you.',
  );
});
