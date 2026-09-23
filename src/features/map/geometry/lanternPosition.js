/*
|--------------------------------------------------------------------------
| Resolving a lantern's coordinates
|--------------------------------------------------------------------------
| Position arrives under a dozen different field names depending on which
| backend path produced the record (live overview, scoped snapshot, SELMOS
| passthrough, inventory join). This is the single place that reconciles them.
|
| Results are memoised per object in a WeakMap: resolution runs on every render
| pass over ~40k devices, and the entries are collected with the records.
|--------------------------------------------------------------------------
*/

import { distanceMeters, metersToLngLatByBearing } from './coordinates.js';

const lanternPositionCache = new WeakMap();

/**
 * @returns {[number, number]|null} `[lng, lat]`, or null when unusable.
 *
 * Number(null) is 0 rather than NaN, so a missing coordinate would otherwise be
 * drawn off the coast of Africa. Zero is not a valid position for a Kuala
 * Lumpur lantern, so it is rejected alongside non-finite values.
 */
export const getLanternPosition = (lantern) => {
  if (!lantern) return null;
  const canCache = typeof lantern === 'object';
  if (canCache && lanternPositionCache.has(lantern)) {
    return lanternPositionCache.get(lantern);
  }
  let lat = lantern.display_lat ?? lantern.location_lat ?? lantern.latitude ?? lantern.lat ?? lantern.gps_latitude ?? lantern.gps_lat;
  let lon = lantern.display_lon ?? lantern.location_lon ?? lantern.location_lng ?? lantern.longitude ?? lantern.lng ?? lantern.lon ?? lantern.gps_longitude ?? lantern.gps_lng;
  if (lat == null || lon == null) {
    if (lantern.location) { lat = lantern.location.lat; lon = lantern.location.lng || lantern.location.lon; }
    else if (lantern.gps) { lat = lantern.gps.lat || lantern.gps.latitude; lon = lantern.gps.lng || lantern.gps.longitude; }
    else if (lantern.details) { lat = lantern.details.lat; lon = lantern.details.lon || lantern.details.lng; }
  }
  lat = Number(lat); lon = Number(lon);
  const position = (
    Number.isFinite(lat)
    && Number.isFinite(lon)
    && lat !== 0
    && lon !== 0
  ) ? [lon, lat] : null;
  if (canCache) lanternPositionCache.set(lantern, position);
  return position;
};

/**
 * Whether two lanterns sit on the same pole.
 *
 * Returns true when either position is unknown: co-location is the safe
 * assumption for arm-slot layout, which is what this feeds.
 */
export const areLanternsOnSamePoleLocation = (a, b, toleranceMeters = 3) => {
  const posA = getLanternPosition(a);
  const posB = getLanternPosition(b);
  if (!posA || !posB) return true;
  // Fast float rejection: 8 meters is ~0.0001 degrees
  const degTol = (toleranceMeters * 0.000015);
  if (Math.abs(posA[0] - posB[0]) > degTol || Math.abs(posA[1] - posB[1]) > degTol) {
    return false;
  }
  return distanceMeters(posA, posB) <= toleranceMeters;
};

/** Centroid of every device that has a usable position, or null. */
export const getAveragePosition = (devices = []) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;
  const [lngTotal, latTotal] = positions.reduce(([lngAcc, latAcc], [lng, lat]) => [lngAcc + lng, latAcc + lat], [0, 0]);
  return [lngTotal / positions.length, latTotal / positions.length];
};

// Two records count as standing in the same place at about 11cm, which is the
// precision the fleet's stacked coordinates match to -- they are identical,
// not merely close.
export const POSITION_KEY_PRECISION = 6;
const positionKey = (position) => (
  Array.isArray(position) && Number.isFinite(position[0]) && Number.isFinite(position[1])
    ? `${position[0].toFixed(POSITION_KEY_PRECISION)},${position[1].toFixed(POSITION_KEY_PRECISION)}`
    : null
);

/**
 * Every device that stands on the exact same spot as another one in `devices`.
 *
 * The same question `buildLanternGroundPositions` answers, asked WITHOUT the
 * 3D structures -- which exist only at close zoom. The paint needs the answer
 * at every zoom the points are drawn at, because a radius that changes branch
 * partway through a zoom gesture cannot be made continuous by any curve: the
 * ground-locked size is ramped in across the zoom levels just below the one
 * the marks separate at, and the ramp only works if the flag is already there.
 *
 * Coincidence is the rule both of that function's branches come down to: a
 * multi-arm pole gives every lantern on it the pole's own coordinate, and its
 * `solitary` branch groups whatever is left by this very key. So this is the
 * same set, minus any pole the structure grouper clusters from coordinates
 * that are merely near each other -- which is why MapView unions the two
 * rather than replacing one with the other.
 *
 * @param {Array}    devices     Displayed lanterns.
 * @param {Function} getPosition Position accessor, `[lng, lat]` or null.
 * @returns {WeakSet} Devices sharing a spot.
 */
export const findCoincidentLanterns = (devices = [], getPosition = getLanternPosition) => {
  const byKey = new Map();
  (devices || []).forEach((device) => {
    if (!device || typeof device !== 'object') return;
    const key = positionKey(getPosition(device));
    if (!key) return;
    const existing = byKey.get(key);
    if (existing) existing.push(device);
    else byKey.set(key, [device]);
  });

  const shared = new WeakSet();
  byKey.forEach((group) => {
    if (group.length < 2) return;
    group.forEach((device) => shared.add(device));
  });
  return shared;
};

/**
 * How far a lamp head sits from the middle of its pole. The 3D head is drawn
 * at this reach and so is the ground mark of a lantern sharing its pole, so
 * the mark cannot drift out from under the head it belongs to.
 */
export const LANTERN_ARM_HEAD_REACH_M = 1.75;

/**
 * Where each lantern on a shared pole puts its mark on the ground.
 *
 * A pole carrying two or more arms gives every lantern on it the same
 * coordinate -- the pole's -- so their marks land exactly on top of one
 * another: one shadow for two lanterns, and one click target, leaving the
 * lantern underneath unreachable. The 3D model has always drawn those arms
 * apart; this puts the ground in step with it by moving each lantern's mark
 * out under its own head, at the reach and bearing the arm is already drawn
 * with.
 *
 * Nothing is invented. The marks end up exactly as far apart as the heads
 * above them, so they separate as the camera comes down to pole height and
 * merge again on the way out -- which is honest: at parliament zoom a whole
 * pole is a couple of pixels, and two marks there would claim a distinction
 * nobody can see or click.
 *
 * Single-arm poles are absent from the result and keep their own coordinate.
 *
 * @returns {WeakMap} device object -> `[lng, lat]`
 */
export const buildLanternGroundPositions = (
  structures = [],
  reachMeters = LANTERN_ARM_HEAD_REACH_M,
  /*
   * Optional WeakSet, filled with every device whose mark was moved off the
   * pole centre because it shares that spot with another record. The paint
   * expressions need it: a mark on a shared pole is drawn at a ground-locked
   * size so the marks stay separable, where a lone mark keeps the full disc
   * (SHARED_MARK_* in LanternLayers). Without it, four marks 2.4m apart sat
   * under discs four times wider than the gap and read as one blob.
   */
  sharedMarks = null,
) => {
  const positions = new WeakMap();
  const solitary = new Map();
  const markShared = (device) => { if (sharedMarks) sharedMarks.add(device); };

  (structures || []).forEach((structure) => {
    if (!structure?.position) return;
    const arms = structure.devices?.length || 0;
    if (!arms) return;

    // A pole the grouper already recognised as multi-arm: each lantern goes
    // under the head that is drawn for it.
    if (arms > 1) {
      structure.devices.forEach((entry) => {
        if (!entry?.device || typeof entry.device !== 'object') return;
        if (!Number.isFinite(entry.bearing)) return;
        positions.set(
          entry.device,
          metersToLngLatByBearing(structure.position, reachMeters, entry.bearing),
        );
        markShared(entry.device);
      });
      return;
    }

    // Everything else is collected by where it stands, because the grouper
    // does not catch every stack. It clusters by pole id, or by proximity
    // WITHIN one group name -- so two records of the same spot filed under
    // different group names (the fleet's SELMOS "SP_SJRB" beside the
    // canonical "Jalan Radin Bagus 3", 15 such places) stay separate
    // structures and land on the exact same coordinate, one mark and one
    // click target between them.
    const key = positionKey(structure.position);
    if (!key) return;
    if (!solitary.has(key)) solitary.set(key, []);
    solitary.get(key).push(structure);
  });

  // Whatever is left sharing a spot gets fanned evenly around it, so each
  // record keeps a mark of its own to be clicked. The fan says nothing about
  // how the poles are built -- the 3D model is untouched -- only that these
  // are separate records standing in the same place and an operator must be
  // able to reach either one.
  solitary.forEach((group) => {
    if (group.length < 2) return;
    const base = Number.isFinite(group[0].devices[0]?.bearing)
      ? group[0].devices[0].bearing
      : 0;
    const step = 360 / group.length;
    group.forEach((structure, index) => {
      const entry = structure.devices[0];
      if (!entry?.device || typeof entry.device !== 'object') return;
      positions.set(
        entry.device,
        metersToLngLatByBearing(structure.position, reachMeters, base + (index * step)),
      );
      markShared(entry.device);
    });
  });

  return positions;
};
