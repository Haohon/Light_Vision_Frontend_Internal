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
  if (focusedBin) return scopeOf([focusedBin.key], focusedBin.radius);
  if (parliamentSelected) return null;
  if (displayMode !== 'issues') return null;
  return scopeOf(columnKeys, cityRadius);
}
