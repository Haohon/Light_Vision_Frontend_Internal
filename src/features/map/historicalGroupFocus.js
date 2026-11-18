/*
 * A group picked in Historical's group list (user, 10 Nov 2026: "the camera
 * ... brings me somewhere else far from those lanterns ... bring me where I
 * can view all the group ... and a green ring like live").
 *
 * The camera used to centre on the middle of the group's FAULTS at zoom 18.4
 * or closer. A group along a long or curved road (S_JKL) has its middle on
 * empty ground, and at that zoom none of its lanterns were on screen.
 *
 * Now the camera frames every lantern of the group, and each is ringed in
 * green. A lantern recorded far from the rest of its group (a wrong
 * coordinate) is left out of the framing, so one bad position cannot drag
 * the camera across the city.
 */

// Farther than this from the group's median position, a lantern is taken to
// be a wrong coordinate for the framing (it is still ringed if drawn).
export const GROUP_OUTLIER_M = 1500;

const METERS_PER_DEGREE_LAT = 111320;
const METERS_PER_DEGREE_LNG = METERS_PER_DEGREE_LAT * Math.cos((3.1 * Math.PI) / 180);

const groupKey = (value) =>
  String(value ?? '')
    .trim()
    .toUpperCase();

const median = (values) => {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

// [lng, lat] of every record in the group.
export function groupMemberPositions(records = [], groupId, positionOf) {
  const wanted = groupKey(groupId);
  if (!wanted) return [];
  const positions = [];
  for (const record of Array.isArray(records) ? records : []) {
    if (!record || groupKey(record.group_id) !== wanted) continue;
    const position = positionOf(record);
    if (
      Array.isArray(position) &&
      Number.isFinite(position[0]) &&
      Number.isFinite(position[1]) &&
      !(position[0] === 0 && position[1] === 0)
    ) {
      positions.push(position);
    }
  }
  return positions;
}

// [[west, south], [east, north]] round the positions, leaving out any more
// than GROUP_OUTLIER_M from their median; null with no position.
export function robustGroupBounds(positions = []) {
  if (!positions.length) return null;
  const centre = [median(positions.map((p) => p[0])), median(positions.map((p) => p[1]))];
  const near = positions.filter(
    ([lng, lat]) =>
      Math.hypot(
        (lng - centre[0]) * METERS_PER_DEGREE_LNG,
        (lat - centre[1]) * METERS_PER_DEGREE_LAT,
      ) <= GROUP_OUTLIER_M,
  );
  const kept = near.length ? near : positions;
  let west = Infinity;
  let south = Infinity;
  let east = -Infinity;
  let north = -Infinity;
  for (const [lng, lat] of kept) {
    west = Math.min(west, lng);
    east = Math.max(east, lng);
    south = Math.min(south, lat);
    north = Math.max(north, lat);
  }
  return [
    [west, south],
    [east, north],
  ];
}

// The green rings: one point per lantern of the picked group.
export function groupRingGeoJson(positions = []) {
  return {
    type: 'FeatureCollection',
    features: positions.map((coordinates, index) => ({
      type: 'Feature',
      id: index,
      geometry: { type: 'Point', coordinates },
      properties: {},
    })),
  };
}
