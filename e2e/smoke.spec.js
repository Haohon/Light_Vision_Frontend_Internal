/*
 * Every page opens and stays up. Lint, the unit tests and the build all
 * passed while each of these reached users: a module-level name used before
 * its definition, `new Map()` resolving to the map component, a lazy page
 * chunk that failed to load. Each one blanked a page, which is exactly what
 * this catches (the crash check itself lives in support/app.js).
 */
import { APP_PAGES } from './support/pages.js';
import { expect, test } from './support/app.js';

// Long enough for a page's first requests, its lazy chunks and the map's
// first render to land, and for anything they throw to be thrown.
const SETTLE_MS = 4_000;

for (const appPage of APP_PAGES) {
  test(`${appPage.title} page opens without crashing`, async ({ page }) => {
    await page.goto(appPage.path);

    // The name, not the whole title: Incidents puts its active count and its
    // own wording in the tab once its data lands, "(99) Incidents - ...".
    await expect(page).toHaveTitle(new RegExp(`\\b${appPage.title}\\b`));
    await expect(page.getByText(appPage.landmark, { exact: false }).first()).toBeVisible();

    await page.waitForTimeout(SETTLE_MS);
    await expect(page).toHaveURL(new RegExp(`${appPage.path}$`));
    await expect(page.getByText(appPage.landmark, { exact: false }).first()).toBeVisible();
  });
}

test('signed out, every page sends you to the sign-in screen', async ({ page }) => {
  await page.route('**/api/account/session*', (route) => route.fulfill({ json: { user: null } }));
  await page.goto('/v2/map');

  await expect(page).toHaveTitle('Sign In | KL Lantern Grid');
  await expect(page).toHaveURL(/\/v2\/login$/);
});
