import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';

/*
 * The map panels' grey explanations are shown in full (user, 27 Oct: "many of
 * them do not write their full sentence, all end in ..."). "Switched off ·
 * 1,470 not yet confirmed by a heartbeat", "5,132 lanterns · 69 issues" and the
 * like wrap onto a second line instead of being cut short.
 */
const primitives = readFileSync(
  new URL('../src/components/map/MapPanelPrimitives.jsx', import.meta.url),
  'utf8',
);

test('filter rows, sub-rows and area rows wrap their label and hint', () => {
  assert.match(
    primitives,
    /\{hint &&\s*\(?\s*<span className=\{`block break-words text-\[10px\] leading-snug \$\{TEXT_MUTED\}`\}>\{hint\}<\/span>\s*\)?\s*\}/,
  );
  // An area row's sub-line takes the full width under its title and counts.
  assert.match(
    primitives,
    /\{subtitle &&\s*\(?\s*<span\s+className=\{`col-start-2 col-end-4 row-start-2 min-w-0 break-words text-\[11px\] leading-snug \$\{TEXT_MUTED\}`\}\s*>\s*\{subtitle\}\s*<\/span>\s*\)?\s*\}/,
  );
  assert.match(
    primitives,
    /min-w-0 break-words font-black leading-snug \$\{fill \? 'text-\[15px\]' : 'text-\[13px\]'\} \$\{TEXT_STRONG\}`\}\s*>\s*\{title\}/,
  );
  // No text in these rows is cut short with an ellipsis.
  assert.doesNotMatch(primitives, /\btruncate\b/);
});
