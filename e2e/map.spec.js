/*
 * The Live Map as an operator uses it: open an area, find a lantern, read its
 * drawer, look back at last night, look at incidents.
 *
 * The fingerprint test records what the map draws at each step -- every app
 * layer in drawing order, how many features each source holds, and the
 * numbers in both side panels -- and compares it with the committed snapshot
 * (map.spec.js-snapshots/). It exists so MapView can be split into smaller
 * files with proof that nothing it shows changed. When a change to the map is
 * MEANT to show something different, refresh the snapshot on purpose:
 *   npx playwright test e2e/map.spec.js --update-snapshots
 * and say why in the commit.
 *
 * The clock is pinned to the moment the fixtures were recorded, so every
 * time-dependent state (switch-on, stale, last night) reads the same on any
 * day the test runs.
 */
import {
  E2E_LANTERN,
  E2E_PARLIAMENT,
  exposeMapInstance,
  openArea,
  openLanternFromSearch,
  openLiveMap,
  readMapDrawing,
  switchMapMode,
} from './support/mapScenario.js';
import { FIXTURE_RECORDED_AT, expect, test } from './support/app.js';

test.beforeEach(async ({ page }) => {
  await page.clock.install({ time: FIXTURE_RECORDED_AT });
  await exposeMapInstance(page);
});

const panel = (page, title) =>
  page
    .locator('section')
    .filter({ has: page.getByText(title, { exact: true }) })
    .first();

// A panel's text with the parts that move by the second masked out.
async function panelText(page, title) {
  const text = await panel(page, title).innerText();
  return text
    .replace(/\d{1,2}:\d{2}(:\d{2})?/g, 'HH:MM')
    .replace(/\b\d+\s*(s|m|h|d|sec|min|mins|hours?|days?)\s+ago\b/gi, 'N ago')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
}

// Waits until the map's drawing has stopped changing, then returns it.
async function settledDrawing(page) {
  let last = null;
  for (let attempt = 0; attempt < 30; attempt += 1) {
    await page.waitForTimeout(1000);
    const drawing = await readMapDrawing(page);
    if (drawing && last && JSON.stringify(drawing) === JSON.stringify(last)) return drawing;
    last = drawing;
  }
  return last;
}

test('opening an area draws its lanterns and fills both panels', async ({ page }) => {
  await openLiveMap(page);
  await openArea(page);

  await expect(panel(page, 'Status & Issues')).toContainText(E2E_PARLIAMENT, { ignoreCase: true });
  const drawing = await settledDrawing(page);
  expect(drawing.features['lantern-dots-source']).toBeGreaterThan(1000);
});

test('searching a lantern opens its drawer, and every tab opens', async ({ page }) => {
  await openLiveMap(page);
  await openLanternFromSearch(page);

  const drawer = page.getByText('Lantern Details', { exact: false }).first();
  await expect(drawer).toBeVisible();
  await expect(page.getByText(E2E_LANTERN, { exact: true }).first()).toBeVisible();
  for (const tab of ['History', 'Telemetry', 'Active Timetable']) {
    const tabButton = page.getByRole('tab', { name: new RegExp(tab, 'i') });
    await tabButton.click();
    await expect(tabButton).toHaveAttribute('aria-selected', 'true');
  }
});

test('Historical shows last night with its timeline', async ({ page }) => {
  await openLiveMap(page);
  await switchMapMode(page, 'Historical');

  await expect(page.getByText('Lit 18:00', { exact: false }).first()).toBeVisible();
  await expect(panel(page, 'Status & Issues')).toContainText('Faults per hour', {
    ignoreCase: true,
  });
});

test("Incidents draws last night's incident markers", async ({ page }) => {
  await openLiveMap(page);
  await switchMapMode(page, 'Incidents');

  await expect
    .poll(async () => (await readMapDrawing(page))?.features['incident-night-source'] ?? 0, {
      timeout: 30_000,
    })
    .toBeGreaterThan(0);
});

test('fingerprint: the map draws exactly what it drew before', async ({ page }) => {
  test.setTimeout(240_000);
  const fingerprint = {};

  await openLiveMap(page);
  fingerprint.city = {
    drawing: await settledDrawing(page),
    statusPanel: await panelText(page, 'Status & Issues'),
    areaRows: await page
      .locator('button[title*=" lanterns"]')
      .evaluateAll((rows) => rows.map((row) => row.title)),
  };

  await openArea(page);
  fingerprint.area = {
    drawing: await settledDrawing(page),
    statusPanel: await panelText(page, 'Status & Issues'),
  };

  await switchMapMode(page, 'Historical');
  await expect(page.getByText('Lit 18:00', { exact: false }).first()).toBeVisible();
  fingerprint.historical = {
    drawing: await settledDrawing(page),
    statusPanel: await panelText(page, 'Status & Issues'),
  };

  await switchMapMode(page, 'Incidents');
  fingerprint.incidents = { drawing: await settledDrawing(page) };

  expect(JSON.stringify(fingerprint, null, 2)).toMatchSnapshot('live-map-fingerprint.json');
});
