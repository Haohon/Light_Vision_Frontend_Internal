/*
 * Which hex cells the city-view lantern layer may draw in.
 *
 * `keys` is always a Set: the map filters every lantern through `keys.has`, and
 * a plain array there throws ("keys.has is not a function") and takes the
 * whole dashboard down -- which is what pressing an issue column did once the
 * Live Incidents street started joining the scope.
 *
 * The picked street's cells (affectedRoadKeys) are computed on the city grid,
 * so they only join a scope drawn on that same grid; a key from a grid of
 * another radius names a different cell.
 */
export function lanternHexScopeFor({
  focusedBin = null,
  affectedRoadKeys = null,
  columnKeys = [],
  parliamentSelected = false,
  displayMode = 'issues',
  cityRadius,
}) {
  const scopeOf = (keys, radius) => {
    const scoped = new Set(keys);
    if (affectedRoadKeys && radius === cityRadius)
      affectedRoadKeys.forEach((key) => scoped.add(key));
    return { keys: scoped, radius };
  };
  if (focusedBin) {
    const scope = scopeOf([focusedBin.key], focusedBin.radius);
    // Inside the picked column's own cell, only the states it counts.
    if (Array.isArray(focusedBin.states) && focusedBin.states.length) {
      scope.countedCell = focusedBin.key;
      scope.states = new Set(focusedBin.states);
    }
    return scope;
  }
  if (parliamentSelected) return null;
  if (displayMode !== 'issues') return null;
  return scopeOf(columnKeys, cityRadius);
}

/*
 * Whether a lantern in `cellKey` (already inside the scope) is drawn: in the
 * picked column's own cell only a lantern the column counted, so the hexagon
 * holds exactly its number (user, 10 Nov 2026). Cells joined by a picked
 * street keep every fault.
 */
export function isCountedInScopeCell(scope, cellKey, state) {
  if (!scope?.states || cellKey !== scope.countedCell) return true;
  return scope.states.has(state);
}
