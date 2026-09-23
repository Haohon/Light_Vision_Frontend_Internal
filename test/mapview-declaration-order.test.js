import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

/*
| MapView is one very long component body, so a `const` is easy to reference
| from a hook or a memo that sits ABOVE its declaration. That is not a lint
| error and it does not fail the build -- bundlers keep the order -- but it
| throws "Cannot access before initialization" the moment the component
| renders, which takes the whole Live Map down.
|
| Two of these were introduced while chasing the "only issue icons" bug. These
| names are the ones that moved, so pin them.
*/
const PINNED = [
  'selectedParliamentExpectedTotal',
  'renderedLanternCount',
  'isShowingIssueOnlyFallback',
  'visibleLanternScope',
  'parliamentKeySignature',
];

test('MapView consts are declared before they are used', () => {
  const mapView = read('src/components/MapView.jsx');

  for (const name of PINNED) {
    const declaration = mapView.indexOf(`const ${name} =`);
    assert.notEqual(declaration, -1, `expected a declaration for ${name}`);

    // First mention anywhere that is not the declaration itself.
    const pattern = new RegExp(`\\b${name}\\b`, 'g');
    let firstUse = -1;
    let match = pattern.exec(mapView);
    while (match) {
      // Skip the declaration site and comment mentions on the same line.
      const lineStart = mapView.lastIndexOf('\n', match.index) + 1;
      const line = mapView.slice(lineStart, mapView.indexOf('\n', match.index));
      if (match.index !== declaration + 6 && !line.trimStart().startsWith('//') && !line.trimStart().startsWith('*')) {
        firstUse = match.index;
        break;
      }
      match = pattern.exec(mapView);
    }

    if (firstUse === -1) continue;
    assert.ok(
      firstUse >= declaration,
      `${name} is referenced at offset ${firstUse} but declared at ${declaration}: `
      + 'this throws Cannot access before initialization on first render'
    );
  }
});
