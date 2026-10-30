/*
 * Keeps the recorded fixtures small enough to live in git (~1 MB packed
 * rather than ~5 MB). The tests prove pages render, not that every lantern
 * is there, so long lists are cut to a sample and repeated fetches of the
 * same endpoint are reduced to a few. A dropped request is still answered in
 * the tests: replay falls back to another recording of the same path
 * (support/app.js).
 */

import { E2E_PARLIAMENT } from './mapScenario.js';

// E2E_PARLIAMENT is the one area kept in full. The map warms every area in
// the background; the rest are answered with this one.

const INVENTORY_ROWS = 200;
const HEARTBEAT_ROWS = 300;
const HISTORICAL_HOURS = 2;

const decode = (entry) => JSON.parse(Buffer.from(entry.body, 'base64').toString('utf8'));
const encode = (entry, json) => ({
  ...entry,
  body: Buffer.from(JSON.stringify(json)).toString('base64'),
});

export function slimFixtureEntries(entries = {}) {
  const slim = {};
  let historicalKept = 0;
  for (const [key, entry] of Object.entries(entries).sort(([a], [b]) => a.localeCompare(b))) {
    const url = new URL(key, 'http://fixture.local');
    const area = url.searchParams.get('parlimen');
    if (url.pathname === '/api/analytics/lantern-overview' && area && area !== E2E_PARLIAMENT)
      continue;
    if (url.pathname === '/api/analytics/historical-issue-map') {
      if (historicalKept >= HISTORICAL_HOURS) continue;
      historicalKept += 1;
    }
    if (entry.status === 200 && url.pathname === '/api/inventory/dashboard') {
      const json = decode(entry);
      if (Array.isArray(json.rows)) json.rows = json.rows.slice(0, INVENTORY_ROWS);
      slim[key] = encode(entry, json);
      continue;
    }
    if (entry.status === 200 && url.pathname === '/api/devices/latest-heartbeats') {
      const json = decode(entry);
      slim[key] = encode(entry, Object.fromEntries(Object.entries(json).slice(0, HEARTBEAT_ROWS)));
      continue;
    }
    slim[key] = entry;
  }
  return slim;
}
