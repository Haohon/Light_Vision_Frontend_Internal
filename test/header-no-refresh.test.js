import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

// 8 Dec 2026, user: "i think this refresh button do nothing right, we can
// remove it" (the circular-arrow button beside the theme toggle).
test('header: no refresh button, on a computer or in the phone menu', () => {
  const header = readFileSync(new URL('../src/components/Header.jsx', import.meta.url), 'utf8');
  assert.doesNotMatch(header, /RefreshCw/);
  assert.doesNotMatch(header, /handleRefresh/);
  assert.doesNotMatch(header, /refetchQueries/);
  assert.doesNotMatch(header, /title="Refresh data"/);
  // The phone menu keeps My account and Sign out, two to a row.
  assert.match(header, /grid grid-cols-2 gap-2 border-t/);
  assert.match(header, /My account/);
  assert.match(header, /Sign out/);
});
