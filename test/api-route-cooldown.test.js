import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ROUTE_COOLDOWN_MS,
  clearRouteCooldowns,
  isRouteKnownUnavailable,
  markRouteUnavailable,
} from '../src/api/client.js';

/*
 * A transient 404 used to blacklist a route for the whole browser session:
 * apiFetch threw locally without ever touching the network again, so a rolling
 * API restart left the client permanently blind until the operator reloaded.
 */

const withClockAt = (timestamp, run) => {
  const realNow = Date.now;
  Date.now = () => timestamp;
  try {
    return run();
  } finally {
    Date.now = realNow;
  }
};

test('a runtime 404 suppresses the route only for the cooldown window', () => {
  clearRouteCooldowns();
  const start = 1_000_000;

  withClockAt(start, () => markRouteUnavailable('/devices/latest-heartbeats'));

  withClockAt(start, () => {
    assert.equal(isRouteKnownUnavailable('/devices/latest-heartbeats'), true);
  });

  // Still inside the window: keep shielding the API from a request storm.
  withClockAt(start + ROUTE_COOLDOWN_MS - 1, () => {
    assert.equal(isRouteKnownUnavailable('/devices/latest-heartbeats'), true);
  });

  // Window elapsed: the next call must probe the network again.
  withClockAt(start + ROUTE_COOLDOWN_MS, () => {
    assert.equal(isRouteKnownUnavailable('/devices/latest-heartbeats'), false);
  });
});

test('an elapsed cooldown is dropped rather than re-evaluated forever', () => {
  clearRouteCooldowns();
  const start = 2_000_000;

  withClockAt(start, () => markRouteUnavailable('/alerts'));
  withClockAt(start + ROUTE_COOLDOWN_MS, () => isRouteKnownUnavailable('/alerts'));

  // Reading it back at the original instant must not resurrect the entry.
  withClockAt(start, () => {
    assert.equal(isRouteKnownUnavailable('/alerts'), false);
  });
});

test('the cooldown covers nested paths under the failing prefix', () => {
  clearRouteCooldowns();
  const start = 3_000_000;

  withClockAt(start, () => markRouteUnavailable('/analytics/dashboard-summary?period=7d'));

  withClockAt(start, () => {
    assert.equal(isRouteKnownUnavailable('/analytics/dashboard-summary'), true);
    assert.equal(isRouteKnownUnavailable('/analytics/dashboard-summary/detail'), true);
    // A sibling route stays reachable.
    assert.equal(isRouteKnownUnavailable('/analytics/lantern-overview'), false);
  });
});

test('routes this backend never implements stay permanently suppressed', () => {
  clearRouteCooldowns();

  // Incidents and parliament summaries are synthesised from /alerts
  // client-side, so these must not expire on a timer.
  for (const route of ['/incidents', '/parlimens']) {
    assert.equal(isRouteKnownUnavailable(route), true, `${route} should be suppressed`);
    assert.equal(isRouteKnownUnavailable(`${route}/42`), true, `${route}/42 should be suppressed`);
  }

  withClockAt(Date.now() + ROUTE_COOLDOWN_MS * 100, () => {
    assert.equal(isRouteKnownUnavailable('/incidents'), true);
  });

  // Maintenance has real endpoints now: tickets and crews must reach the API.
  assert.equal(isRouteKnownUnavailable('/maintenance/tickets'), false);
  assert.equal(isRouteKnownUnavailable('/maintenance/crews'), false);
});

test('marking an unimplemented route does not create an expiring entry', () => {
  clearRouteCooldowns();
  markRouteUnavailable('/incidents');
  clearRouteCooldowns();
  // Still suppressed: it comes from the static list, not the cooldown map.
  assert.equal(isRouteKnownUnavailable('/incidents'), true);
});
