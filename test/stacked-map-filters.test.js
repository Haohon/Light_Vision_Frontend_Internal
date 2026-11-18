import test from 'node:test';
import assert from 'node:assert/strict';
import {
  STATE_FILTER,
  isStackedFilter,
  issueAxisTokens,
  matchesEveryFilterAxis,
  toggleStackedFilter,
} from '../src/features/map/stateDimensions.js';
import { historicalPresentationFor } from '../src/features/map/historicalStateDimensions.js';

// User, 17 Nov 2026: OFF then Lantern fault shows only the lanterns that are
// both; a row replaces the one picked in its own group.
const { OFF, ON, UNKNOWN, DEVICE_LANTERN, SITE_VOLTAGE, NEWLY_INSTALLED, CONTROL_MANUAL } =
  STATE_FILTER;

test('stacked filters: an operating row and an issue row stack', () => {
  assert.deepEqual(toggleStackedFilter([], OFF), [OFF]);
  assert.deepEqual(toggleStackedFilter([OFF], DEVICE_LANTERN), [OFF, DEVICE_LANTERN]);
  // Issue first, operating second: still listed operating first.
  assert.deepEqual(toggleStackedFilter([DEVICE_LANTERN], OFF), [OFF, DEVICE_LANTERN]);
  assert.deepEqual(toggleStackedFilter([OFF], NEWLY_INSTALLED), [OFF, NEWLY_INSTALLED]);
});

test('stacked filters: a row replaces the one in its own group', () => {
  assert.deepEqual(toggleStackedFilter([OFF, DEVICE_LANTERN], ON), [ON, DEVICE_LANTERN]);
  assert.deepEqual(toggleStackedFilter([OFF, DEVICE_LANTERN], SITE_VOLTAGE), [OFF, SITE_VOLTAGE]);
});

test('stacked filters: pressing a picked row takes only it off', () => {
  assert.deepEqual(toggleStackedFilter([OFF, DEVICE_LANTERN], DEVICE_LANTERN), [OFF]);
  assert.deepEqual(toggleStackedFilter([OFF, DEVICE_LANTERN], OFF), [DEVICE_LANTERN]);
  assert.deepEqual(toggleStackedFilter([OFF], OFF), []);
});

test('stacked filters: Control Profile stays on its own', () => {
  assert.deepEqual(toggleStackedFilter([OFF, DEVICE_LANTERN], CONTROL_MANUAL), [CONTROL_MANUAL]);
  assert.deepEqual(toggleStackedFilter([CONTROL_MANUAL], OFF), [OFF]);
});

test('stacked filters: a lantern must match every group picked', () => {
  const lantern = { operating: OFF, faults: [DEVICE_LANTERN] };
  const matchOne = (token) => lantern.operating === token || lantern.faults.includes(token);
  assert.equal(matchesEveryFilterAxis([OFF, DEVICE_LANTERN], matchOne), true);
  assert.equal(matchesEveryFilterAxis([ON, DEVICE_LANTERN], matchOne), false);
  assert.equal(matchesEveryFilterAxis([OFF, SITE_VOLTAGE], matchOne), false);
  // Within one group any row is enough (legacy multi-row selections).
  assert.equal(matchesEveryFilterAxis([ON, OFF], matchOne), true);
  assert.equal(matchesEveryFilterAxis([UNKNOWN], matchOne), false);
  assert.equal(matchesEveryFilterAxis([], matchOne), true);
});

test('stacked filters: helpers for the panel and the trend', () => {
  assert.equal(isStackedFilter([OFF, DEVICE_LANTERN]), true);
  assert.equal(isStackedFilter([OFF]), false);
  assert.equal(isStackedFilter([DEVICE_LANTERN]), false);
  assert.deepEqual(issueAxisTokens([OFF, DEVICE_LANTERN]), [DEVICE_LANTERN]);
});

test('stacked filters: the Operating row filters, the other row marks (user, 18 Nov)', () => {
  // OFF + Lantern fault: every OFF lantern shown, the faulty ones marked.
  assert.deepEqual(historicalPresentationFor([OFF, DEVICE_LANTERN]), {
    presentation: 'highlight',
    filters: 'operating',
    fallbackIssueState: null,
  });
  assert.deepEqual(historicalPresentationFor([OFF, NEWLY_INSTALLED]), {
    presentation: 'highlight',
    filters: 'operating',
    fallbackIssueState: null,
  });
  // A site row's marked lanterns carry the site-issue icon.
  assert.equal(historicalPresentationFor([OFF, SITE_VOLTAGE]).fallbackIssueState, 'SITE_ISSUE');
  // A single row is drawn as before.
  assert.equal(historicalPresentationFor([DEVICE_LANTERN]).presentation, 'highlight');
  assert.equal(historicalPresentationFor([OFF]).presentation, 'operating');
});
