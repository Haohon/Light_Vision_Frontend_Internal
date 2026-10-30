import assert from 'node:assert/strict';
import { register } from 'node:module';
import test from 'node:test';

// incidentNightIcons imports '../incidents/incidentNightMap' without an
// extension, as Vite allows; let Node try '.js' the same way.
register(
  `data:text/javascript,${encodeURIComponent(`
export async function resolve(specifier, context, next) {
  try { return await next(specifier, context); } catch (error) {
    if (error.code === 'ERR_MODULE_NOT_FOUND' && /^\\.\\.?\\//.test(specifier) && !/\\.[cm]?jsx?$/.test(specifier)) return next(specifier + '.js', context);
    throw error;
  }
}`)}`,
);

/*
 * Mapbox fires `styledata` from inside addImage, and MapView registers these
 * sprites from a `styledata` handler, so registration re-enters itself mid-loop.
 * A list of missing sprites taken once is stale by then, and adding from it
 * logged "An image with the name ... already exists" for every sprite the
 * nested call had added (30 Oct console).
 */

// A canvas whose drawing calls do nothing: only the read-back pixels matter.
const fakeContext = new Proxy(
  {},
  {
    get: (target, key) =>
      key === 'getImageData'
        ? (x, y, width, height) => ({
            width,
            height,
            data: new Uint8ClampedArray(width * height * 4),
          })
        : key in target
          ? target[key]
          : () => {},
    set: (target, key, value) => {
      target[key] = value;
      return true;
    },
  },
);
globalThis.document = {
  createElement: () => ({ width: 0, height: 0, getContext: () => fakeContext }),
};

const { registerIncidentNightIcons } = await import('../src/features/map/incidentNightIcons.js');
const { registerFaultOverviewIcons } = await import('../src/features/map/faultOverviewIcons.js');

// A map whose addImage re-enters the registration, as `styledata` does.
function reenteringMap(register) {
  const images = new Set();
  const duplicates = [];
  const map = {
    hasImage: (name) => images.has(name),
    addImage: (name) => {
      if (images.has(name)) {
        duplicates.push(name);
        return;
      }
      images.add(name);
      register(map);
    },
  };
  return { map, images, duplicates };
}

for (const [label, register] of [
  ['incident night', registerIncidentNightIcons],
  ['fault overview', registerFaultOverviewIcons],
]) {
  test(`${label} sprites: re-entered registration adds each sprite once`, () => {
    const { map, images, duplicates } = reenteringMap(register);
    register(map);
    assert.ok(images.size > 1, 'every sprite is registered');
    assert.deepEqual(duplicates, [], 'no sprite is added twice');
    // Called again with everything present: nothing to do.
    register(map);
    assert.deepEqual(duplicates, []);
  });
}
