import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 8 Dec 2026, user: "for the header, can u remove the border line and border?
// ... adjust the logo to fit properly at left corner, also the account, fit it
// to right corner with correct placing".
const header = readFileSync(new URL('../src/components/Header.jsx', import.meta.url), 'utf8');
const bar = header.slice(header.indexOf('<header'), header.indexOf('<nav'));

test('header: a full-width bar with no outline, flush with the window', () => {
  // No inset around the bar, no width cap, no rounded card, no border or shadow.
  assert.doesNotMatch(bar, /px-2 pt-2 sm:px-4 sm:pt-3/);
  assert.doesNotMatch(bar, /max-w-\[2480px\]/);
  assert.doesNotMatch(bar, /rounded-xl border/);
  assert.doesNotMatch(bar, /border-slate-200\/80|dark:border-white\/\[0\.08\]/);
  assert.doesNotMatch(bar, /shadow-sm/);
  // The logo and the account are the same distance from their edges.
  assert.match(bar, /w-full min-w-0 min-h-\[72px\] items-center bg-white\/80 px-4 .* sm:px-6/);
});

test('header: the theme button and the account sit on the bar, no box or border', () => {
  const right = header.slice(header.indexOf('<div className="ml-auto flex shrink-0'));
  assert.match(right, /<div className="flex items-center gap-2">/);
  assert.doesNotMatch(right.slice(0, right.indexOf('absolute right-0')), /border/);
});
