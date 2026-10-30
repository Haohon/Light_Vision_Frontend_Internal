import test from 'node:test';
import assert from 'node:assert/strict';

import { sameJsonValue, shareUnchangedRows } from '../src/utils/shareUnchangedRows.js';

/*
| The latest-heartbeats poll returns every row as a new object, and the map
| re-merges every lantern whose heartbeat object changed. Unchanged rows must
| come back as the objects already held.
*/

const row = (id, extra = {}) => ({
  node_id: id,
  pwr: 169.4,
  ts_ms: 1791757081901,
  aliases: [id, `0x${id}`],
  status_counts_24h: { H1: 3, E2: 0 },
  ...extra,
});

test('rows keyed by node: unchanged rows keep their objects, changed rows are the new ones', () => {
  const previous = { 6208: row('6208'), 6209: row('6209'), 6210: row('6210') };
  const next = {
    6208: row('6208'),
    6209: row('6209', { pwr: 0, ts_ms: 1791757999000 }),
    6210: row('6210', { status_counts_24h: { H1: 4, E2: 0 } }),
  };
  const result = shareUnchangedRows(previous, next);
  assert.notEqual(result, previous);
  assert.equal(result['6208'], previous['6208'], 'unchanged, nested values included');
  assert.notEqual(result['6209'], previous['6209']);
  assert.equal(result['6209'].pwr, 0);
  assert.notEqual(result['6210'], previous['6210'], 'a nested change is a change');
});

test('a poll that changed nothing returns the data already held', () => {
  const previous = { 6208: row('6208'), 6209: row('6209') };
  const next = { 6208: row('6208'), 6209: row('6209') };
  assert.equal(shareUnchangedRows(previous, next), previous);
});

test('a row added or removed is a change, and the rest are still kept', () => {
  const previous = { 6208: row('6208'), 6209: row('6209') };
  const added = shareUnchangedRows(previous, {
    6208: row('6208'),
    6209: row('6209'),
    6300: row('6300'),
  });
  assert.notEqual(added, previous);
  assert.equal(added['6208'], previous['6208']);
  const removed = shareUnchangedRows(previous, { 6208: row('6208') });
  assert.notEqual(removed, previous);
  assert.equal(removed['6208'], previous['6208']);
});

test('arrays of rows share by position', () => {
  const previous = [row('A'), row('B')];
  const next = [row('A'), row('B', { pwr: 1 })];
  const result = shareUnchangedRows(previous, next);
  assert.equal(result[0], previous[0]);
  assert.notEqual(result[1], previous[1]);
  assert.equal(shareUnchangedRows(previous, [row('A'), row('B')]), previous);
});

test('nothing held yet, or a different shape, takes the new data as it is', () => {
  const next = { 6208: row('6208') };
  assert.equal(shareUnchangedRows(undefined, next), next);
  assert.equal(shareUnchangedRows([row('6208')], next), next);
});

test('JSON equality: missing keys and null are not equal to present values', () => {
  assert.equal(sameJsonValue({ a: 1, b: null }, { a: 1, b: null }), true);
  assert.equal(sameJsonValue({ a: 1, b: null }, { a: 1, c: null }), false);
  assert.equal(sameJsonValue({ a: [1, 2] }, { a: [1, 2, 3] }), false);
  assert.equal(sameJsonValue({ a: [1] }, { a: { 0: 1 } }), false);
  assert.equal(sameJsonValue(0, null), false);
});

test('2,414 heartbeat-sized rows compare in a few milliseconds', () => {
  const build = () =>
    Object.fromEntries(
      Array.from({ length: 2414 }, (_, index) => {
        const id = String(6000 + index);
        return [
          id,
          row(id, Object.fromEntries(Array.from({ length: 50 }, (__, f) => [`f${f}`, f]))),
        ];
      }),
    );
  const previous = build();
  const next = build();
  const started = performance.now();
  const result = shareUnchangedRows(previous, next);
  const elapsed = performance.now() - started;
  assert.equal(result, previous);
  assert.ok(elapsed < 50, `took ${elapsed.toFixed(1)} ms`);
});
