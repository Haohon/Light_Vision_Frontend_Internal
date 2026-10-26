#!/usr/bin/env node
/*
 * Records the API responses the browser tests replay (e2e/fixtures/api.json.gz).
 *
 * Builds the app into .e2e-record-dist, serves it with the API proxied to a
 * running s5-api (default the staging one on this host), opens every page as
 * a stand-in administrator and keeps each response the page asked for.
 *
 * Safe against staging: only GET requests reach the API -- anything else is
 * aborted before it leaves the browser -- and the sign-in, the session and
 * the user list are never recorded (the tests fake them, support/app.js), so
 * no real account ends up in the repository.
 *
 *   npm run e2e:record
 *   E2E_API_TARGET=http://127.0.0.1:8181 E2E_CHROMIUM=/path/to/chrome npm run e2e:record
 *
 * Re-record when a page starts calling an endpoint the fixtures do not hold:
 * the tests answer an unrecorded API path with a 404, which shows up as a
 * page's "unavailable" state rather than as a failure.
 */
import { spawn } from 'node:child_process';
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync } from 'node:zlib';
import { chromium } from '@playwright/test';

import { APP_PAGES, FAKE_ADMIN_SESSION, THEME_STORAGE_KEY, isMapboxAsset, isRecordedApi } from './support/pages.js';
import { walkLiveMap } from './support/mapScenario.js';
import { slimFixtureEntries } from './support/slimFixtures.js';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outFile = resolve(root, 'e2e/fixtures/api.json.gz');
const port = Number(process.env.E2E_RECORD_PORT || 4311);
const apiTarget = process.env.E2E_API_TARGET || 'http://127.0.0.1:8181';
const baseUrl = `http://127.0.0.1:${port}`;
const settleMs = Number(process.env.E2E_RECORD_SETTLE_MS || 15_000);

const run = (command, args, options = {}) => new Promise((resolveRun, reject) => {
  const child = spawn(command, args, { cwd: root, stdio: 'inherit', ...options });
  child.on('exit', (code) => (code === 0 ? resolveRun() : reject(new Error(`${command} ${args.join(' ')} exited ${code}`))));
});

async function waitForServer(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const response = await fetch(url);
      if (response.ok) return;
    } catch {
      // not listening yet
    }
    await new Promise((r) => setTimeout(r, 500));
  }
  throw new Error(`preview server did not answer at ${url}`);
}

await run('npx', ['vite', 'build', '--outDir', '.e2e-record-dist', '--emptyOutDir', '--logLevel', 'warn']);
const preview = spawn('npx', ['vite', 'preview', '--outDir', '.e2e-record-dist', '--port', String(port), '--strictPort', '--host', '127.0.0.1'], {
  cwd: root,
  stdio: 'ignore',
  env: { ...process.env, VITE_API_PROXY_TARGET: apiTarget },
  detached: true,
});

const entries = new Map();
let browser;
let recordedAt = new Date();
try {
  await waitForServer(`${baseUrl}/v2/`);
  browser = await chromium.launch({
    executablePath: process.env.E2E_CHROMIUM || undefined,
    args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--no-sandbox'],
  });
  const context = await browser.newContext({
    baseURL: baseUrl,
    viewport: { width: 1600, height: 900 },
    timezoneId: 'Asia/Kuala_Lumpur',
    locale: 'en-MY',
  });
  await context.addInitScript(([key]) => {
    try { localStorage.setItem(key, 'light'); } catch { /* storage blocked */ }
  }, [THEME_STORAGE_KEY]);

  await context.route('**/*', async (route) => {
    const request = route.request();
    const url = new URL(request.url());
    const isApi = url.pathname.startsWith('/api/');
    if (url.pathname === '/api/account/session') {
      return route.fulfill({ json: FAKE_ADMIN_SESSION });
    }
    if (isApi && request.method() !== 'GET') return route.abort('blockedbyclient');
    if (isApi && !isRecordedApi(url.pathname)) return route.fulfill({ status: 404, json: { error: 'not recorded' } });
    if (url.pathname.startsWith('/socket.io/')) return route.abort('blockedbyclient');
    if (url.origin === baseUrl) return route.continue();
    if (isMapboxAsset(url)) return route.continue();
    return route.abort('blockedbyclient');
  });

  context.on('response', async (response) => {
    const request = response.request();
    const url = new URL(response.url());
    const recordable = (url.origin === baseUrl && isRecordedApi(url.pathname)) || isMapboxAsset(url);
    if (!recordable || request.method() !== 'GET') return;
    try {
      const body = await response.body();
      entries.set(`${url.origin === baseUrl ? '' : url.origin}${url.pathname}${url.search}`, {
        status: response.status(),
        contentType: response.headers()['content-type'] || 'application/octet-stream',
        body: body.toString('base64'),
      });
    } catch {
      // redirects and aborted requests carry no body
    }
  });

  const page = await context.newPage();
  // The map walk first: the map tests pin the browser clock to recorded_at,
  // so the dates and hours they ask for are the ones asked for here.
  recordedAt = new Date();
  process.stdout.write('recording the Live Map walk ... ');
  await walkLiveMap(page);
  console.log(`${entries.size} responses so far`);
  for (const appPage of APP_PAGES) {
    process.stdout.write(`recording ${appPage.path} ... `);
    await page.goto(`${baseUrl}${appPage.path}`, { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(settleMs);
    console.log(`${entries.size} responses so far`);
  }
} finally {
  await browser?.close();
  try { process.kill(-preview.pid); } catch { /* already gone */ }
}

const fixture = {
  recorded_at: recordedAt.toISOString(),
  api_target: apiTarget,
  entries: slimFixtureEntries(Object.fromEntries(entries)),
};
mkdirSync(dirname(outFile), { recursive: true });
const packed = gzipSync(JSON.stringify(fixture), { level: 9 });
writeFileSync(outFile, packed);
console.log(`wrote ${Object.keys(fixture.entries).length} of ${entries.size} responses to ${outFile} (${Math.round(packed.length / 1024)} KB)`);
