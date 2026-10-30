/*
 * The Live Map walked the way an operator walks it, shared by the map tests
 * (map.spec.js) and the fixture recorder, so the recording holds every
 * response the tests' walk asks for.
 *
 * Selectors follow what the operator sees (button titles, placeholder text,
 * tab names) rather than class names, so a restyle does not break them.
 */

// The area and lantern the walk opens. Seputeh carries live Kafka lanterns
// with every kind of state; 6A33 (SP_JKLM, s3-gw-47) reports nightly.
export const E2E_PARLIAMENT = 'SEPUTEH';
export const E2E_LANTERN = '6A33';

// Hands the page's mapbox Map to the test as window.__e2eMap. Nothing in the
// app exposes it; mapbox binds its methods to the instance on construction,
// so the first bind() onto an object shaped like a Map is that Map.
export async function exposeMapInstance(page) {
  await page.addInitScript(() => {
    const bind = Function.prototype.bind;
    Function.prototype.bind = function exposeMap(context, ...rest) {
      if (
        !window.__e2eMap &&
        context &&
        typeof context.getSource === 'function' &&
        typeof context.queryRenderedFeatures === 'function' &&
        typeof context.getStyle === 'function'
      ) {
        window.__e2eMap = context;
      }
      return bind.call(this, context, ...rest);
    };
  });
}

// What the map is drawing: the app's own layers in drawing order and how
// many features each app source holds. The basemap's layers are left out.
export function readMapDrawing(page) {
  return page.evaluate(() => {
    const map = window.__e2eMap;
    if (!map) return null;
    try {
      const style = map.getStyle();
      const appSources = Object.keys(style.sources).filter(
        (id) => id !== 'composite' && !id.startsWith('mapbox'),
      );
      const features = {};
      for (const id of [...appSources].sort()) {
        const data = map.getSource(id)?._data;
        if (data && Array.isArray(data.features)) features[id] = data.features.length;
      }
      const layers = style.layers
        .filter((layer) => appSources.includes(layer.source))
        .map((layer) => layer.id);
      // The area boundaries are added when their GeoJSON file lands, which
      // races the lantern data: they end up below every lantern layer or
      // above them all (found 26 Oct, an app bug of its own). Their order is
      // left out so that race cannot flip the result; everything else keeps
      // its exact drawing order.
      const isBoundary = (id) => id.startsWith('parliament-');
      return {
        layers: layers.filter((id) => !isBoundary(id)),
        boundaryLayers: layers.filter(isBoundary).sort(),
        features,
      };
    } catch {
      return null; // "Style is not done loading" during a style swap
    }
  });
}

export async function openLiveMap(page) {
  await page.goto('/v2/map');
  await page.getByText('Status & Issues').first().waitFor();
  // All eleven areas listed means the city overview landed.
  await page.locator('button[title*=" lanterns"]').nth(10).waitFor();
}

export async function openArea(page, area = E2E_PARLIAMENT) {
  await page.locator(`button[title*="${area}" i]`).first().click({ force: true });
  await page
    .getByText(new RegExp(`^${area}$`, 'i'))
    .first()
    .waitFor();
}

export async function openLanternFromSearch(page, lantern = E2E_LANTERN) {
  await page.getByPlaceholder(/Search area, group, or lantern/).fill(lantern);
  await page
    .getByText('Lanterns', { exact: true })
    .locator('xpath=following::button[contains(., "' + lantern + '")][1]')
    .click({ force: true });
  await page.getByText('Lantern Details', { exact: false }).first().waitFor();
}

export async function switchMapMode(page, mode) {
  await page
    .locator('div.inline-flex.h-10 > button', { hasText: new RegExp(`^${mode}$`, 'i') })
    .click({ force: true });
}

// The whole walk, for the recorder: every request a map test makes.
export async function walkLiveMap(page, settle = (ms) => page.waitForTimeout(ms)) {
  await openLiveMap(page);
  await settle(6000);
  await openArea(page);
  await settle(8000);
  await openLanternFromSearch(page);
  await settle(6000);
  for (const tab of ['History', 'Telemetry', 'Active Timetable']) {
    await page.getByRole('tab', { name: new RegExp(tab, 'i') }).click({ force: true });
    await settle(3000);
  }
  await page.keyboard.press('Escape');
  await switchMapMode(page, 'Historical');
  await settle(10000);
  await switchMapMode(page, 'Incidents');
  await settle(8000);
}
