/*
 * The blackout and late power ON zones are ground paint: drawn under every
 * lantern layer (MapBaseLayers mounts them first for that reason).
 *
 * Mounting first does not decide it. react-map-gl adds a layer, at the top,
 * in whichever render first finds the style loaded, and GroupZoneLayers is
 * memoised: with no zone data changing, its layers were only added on a later
 * `styledata` render, after the lantern layers had been. The late power ON
 * fill, outline and member rings were then drawn over the lantern dots and
 * the out-of-service X (found 3 Nov by the map fingerprint test, 2 runs in 3).
 */

// Each zone group's layers, bottom to top, as GroupZoneLayers declares them.
export const ZONE_LAYER_SUFFIXES = Object.freeze([
  'zone-fill',
  'zone-glow',
  'zone-outline',
  'zone-hex',
  'member-ring',
]);

export const zoneLayerIds = (groupId) =>
  ZONE_LAYER_SUFFIXES.map((suffix) => `${groupId}-${suffix}`);

// The app layers meant to lie under the zones (MapBaseLayers draws them
// first): the satellite flat buildings, the road glow and the area boundaries.
const UNDER_ZONES = new Set(['flat-buildings-2d', 'road-glow']);
const isUnderZones = (layerId) => UNDER_ZONES.has(layerId) || layerId.startsWith('parliament-');

/*
 * The layer this group must sit under -- the first app layer that is neither a
 * zone nor meant to lie under the zones -- when any of the group's layers is
 * above it; otherwise null. `order` is the style's layer ids, bottom to top;
 * `isAppLayer(id)` tells the app's layers from the basemap's.
 */
export function zoneGroupMoveTarget(order, groupLayerIds, zonePrefixes, isAppLayer) {
  if (!Array.isArray(order)) return null;
  const isZone = (layerId) => zonePrefixes.some((prefix) => layerId.startsWith(prefix));
  const targetIndex = order.findIndex(
    (layerId) => isAppLayer(layerId) && !isZone(layerId) && !isUnderZones(layerId),
  );
  if (targetIndex < 0) return null;
  const misplaced = groupLayerIds.some((layerId) => order.indexOf(layerId) > targetIndex);
  return misplaced ? order[targetIndex] : null;
}
