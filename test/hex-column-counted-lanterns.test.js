import test from 'node:test';
import assert from 'node:assert/strict';
import { isCountedInScopeCell, lanternHexScopeFor } from '../src/features/map/lanternHexScope.js';

test('a picked column cell draws only the lanterns the column counted (10 Nov: 4 drawn, 3 counted)', () => {
  const scope = lanternHexScopeFor({
    focusedBin: { key: 'cell-109F', radius: 45, states: ['CRITICAL'] },
    affectedRoadKeys: new Set(['street-cell']),
    cityRadius: 45,
  });
  assert.ok(scope.keys.has('cell-109F'));
  // Three power cuts are drawn; the lantern fault standing in the same cell is not.
  assert.equal(isCountedInScopeCell(scope, 'cell-109F', 'CRITICAL'), true);
  assert.equal(isCountedInScopeCell(scope, 'cell-109F', 'LANTERN_FAULT'), false);
  assert.equal(isCountedInScopeCell(scope, 'cell-109F', 'OFF'), false);
  // A street picked from Live Incidents keeps every fault in its own cells.
  assert.equal(isCountedInScopeCell(scope, 'street-cell', 'LANTERN_FAULT'), true);
});

test('scopes without a picked column are unchanged', () => {
  const scope = lanternHexScopeFor({ columnKeys: ['a', 'b'], cityRadius: 45 });
  assert.equal(isCountedInScopeCell(scope, 'a', 'LANTERN_FAULT'), true);
  assert.equal(isCountedInScopeCell(null, 'a', 'OFF'), true);
});
