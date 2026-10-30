import test from 'node:test';
import assert from 'node:assert/strict';
import { mapViewFiles } from './helpers/mapViewSource.js';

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
  // Checked inside whichever file declares the name now that MapView is being
  // split into hooks: the order that matters is the order in that file.
  const files = mapViewFiles();
  for (const name of PINNED) {
    const home = files.find((file) => file.source.includes(`const ${name} =`));
    assert.ok(home, `expected a declaration for ${name}`);
    const mapView = home.source;
    const declaration = mapView.indexOf(`const ${name} =`);

    // First mention anywhere that is not the declaration itself.
    const pattern = new RegExp(`\\b${name}\\b`, 'g');
    let firstUse = -1;
    let match = pattern.exec(mapView);
    while (match) {
      // Skip the declaration site and comment mentions on the same line.
      const lineStart = mapView.lastIndexOf('\n', match.index) + 1;
      const line = mapView.slice(lineStart, mapView.indexOf('\n', match.index));
      if (
        match.index !== declaration + 6 &&
        !line.trimStart().startsWith('//') &&
        !line.trimStart().startsWith('*')
      ) {
        firstUse = match.index;
        break;
      }
      match = pattern.exec(mapView);
    }

    if (firstUse === -1) continue;
    assert.ok(
      firstUse >= declaration,
      `${name} is referenced at offset ${firstUse} but declared at ${declaration}: ` +
        'this throws Cannot access before initialization on first render',
    );
  }
});
