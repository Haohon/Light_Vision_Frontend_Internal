/*
 * The browser tests' view of the world: the app as built from this
 * repository, signed in as a made-up administrator, answered from recorded
 * API responses (fixtures/api.json.gz). Nothing leaves the browser -- no
 * staging API, no socket, no map tiles, no web fonts -- so a test gives the
 * same answer on any machine and can never write to a real system.
 *
 * Every test also fails on any crash the page shows: an uncaught exception,
 * the app's error boundary, or a script/style of the build that did not load.
 */
import { readFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { test as base, expect } from '@playwright/test';

import { FAKE_ADMIN_SESSION, FAKE_USERS, THEME_STORAGE_KEY, isMapboxAsset } from './pages.js';

const fixture = JSON.parse(
  gunzipSync(readFileSync(new URL('../fixtures/api.json.gz', import.meta.url))).toString('utf8'),
);
// When the fixtures were recorded: tests that read time-dependent states
// (switch-on, stale, night) pin the browser clock here.
export const FIXTURE_RECORDED_AT = new Date(fixture.recorded_at);
const recorded = Object.entries(fixture.entries).map(([key, entry]) => {
  const url = new URL(key, 'http://app.local');
  return {
    key,
    path: `${key.startsWith('http') ? url.origin : ''}${url.pathname}`,
    params: url.searchParams,
    entry,
  };
});

// The recording of this exact request, or else the recording of the same
// path whose query matches it best: a page asking for another night or area
// gets a real-shaped answer rather than a hole.
function findRecording(url, origin) {
  const path = `${url.origin === origin ? '' : url.origin}${url.pathname}`;
  const exactKey = `${path}${url.search}`;
  let best = null;
  let bestScore = -1;
  for (const item of recorded) {
    if (item.path !== path) continue;
    if (item.key === exactKey) return item.entry;
    let score = 0;
    url.searchParams.forEach((value, name) => {
      if (item.params.get(name) === value) score += 1;
    });
    if (score > bestScore) {
      best = item.entry;
      bestScore = score;
    }
  }
  return best;
}

const fulfillRecording = (route, entry) =>
  route.fulfill({
    status: entry.status,
    contentType: entry.contentType,
    body: Buffer.from(entry.body, 'base64'),
  });

export async function routeApp(page, { origin, session = FAKE_ADMIN_SESSION } = {}) {
  // socket.io goes straight to a WebSocket, which page.route never sees.
  await page.routeWebSocket(/\/socket\.io\//, (socket) => socket.close());
  await page.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());

    if (url.origin === origin && url.pathname.startsWith('/api/')) {
      if (url.pathname === '/api/account/session') return route.fulfill({ json: session });
      if (url.pathname === '/api/account/users')
        return route.fulfill({ json: { ...FAKE_USERS, total: FAKE_USERS.users.length } });
      if (request.method() !== 'GET') {
        return route.fulfill({ status: 403, json: { error: 'browser tests do not write' } });
      }
      const entry = findRecording(url, origin);
      return entry
        ? fulfillRecording(route, entry)
        : route.fulfill({ status: 404, json: { error: 'not recorded', path: url.pathname } });
    }
    if (url.origin === origin && url.pathname.startsWith('/socket.io/'))
      return route.abort('blockedbyclient');
    if (url.origin === origin) return route.continue();
    if (isMapboxAsset(url)) {
      const entry = findRecording(url, origin);
      return entry ? fulfillRecording(route, entry) : route.abort('blockedbyclient');
    }
    return route.abort('blockedbyclient');
  });
}

export const test = base.extend({
  // Pinned so a screenshot or a time-of-day rule does not depend on when the
  // test runs: light theme ('auto' would follow the clock).
  theme: ['light', { option: true }],

  page: async ({ page, baseURL, theme }, use) => {
    const origin = new URL(baseURL).origin;
    const crashes = [];

    page.on('pageerror', (error) => crashes.push(`uncaught: ${error.message}`));
    page.on('console', (message) => {
      if (message.type() === 'error' && message.text().startsWith('[AppErrorBoundary]')) {
        crashes.push(`error boundary: ${message.text()}`);
      }
    });
    page.on('response', (response) => {
      const url = new URL(response.url());
      if (
        url.origin === origin &&
        url.pathname.startsWith('/v2/assets/') &&
        response.status() >= 400
      ) {
        crashes.push(`build file failed to load: ${url.pathname} (${response.status()})`);
      }
    });

    await page.addInitScript(
      ([key, value]) => {
        try {
          localStorage.setItem(key, value);
        } catch {
          /* storage blocked */
        }
      },
      [THEME_STORAGE_KEY, theme],
    );
    await routeApp(page, { origin });

    await use(page);

    expect(crashes, 'the page crashed').toEqual([]);
  },
});

export { expect };
