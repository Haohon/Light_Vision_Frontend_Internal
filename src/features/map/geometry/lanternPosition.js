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

import { metersToLngLatByBearing } from './coordinates.js';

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
  let lat =
    lantern.display_lat ??
    lantern.location_lat ??
    lantern.latitude ??
    lantern.lat ??
    lantern.gps_latitude ??
    lantern.gps_lat;
  let lon =
    lantern.display_lon ??
    lantern.location_lon ??
    lantern.location_lng ??
    lantern.longitude ??
    lantern.lng ??
    lantern.lon ??
    lantern.gps_longitude ??
    lantern.gps_lng;
  if (lat == null || lon == null) {
    if (lantern.location) {
      lat = lantern.location.lat;
      lon = lantern.location.lng || lantern.location.lon;
    } else if (lantern.gps) {
      lat = lantern.gps.lat || lantern.gps.latitude;
      lon = lantern.gps.lng || lantern.gps.longitude;
    } else if (lantern.details) {
      lat = lantern.details.lat;
      lon = lantern.details.lon || lantern.details.lng;
    }
  }
  lat = Number(lat);
  lon = Number(lon);
  const position =
    Number.isFinite(lat) && Number.isFinite(lon) && lat !== 0 && lon !== 0 ? [lon, lat] : null;
  if (canCache) lanternPositionCache.set(lantern, position);
  return position;
};

/** Centroid of every device that has a usable position, or null. */
export const getAveragePosition = (devices = []) => {
  const positions = devices.map(getLanternPosition).filter(Boolean);
  if (!positions.length) return null;
  const [lngTotal, latTotal] = positions.reduce(
    ([lngAcc, latAcc], [lng, lat]) => [lngAcc + lng, latAcc + lat],
    [0, 0],
  );
  return [lngTotal / positions.length, latTotal / positions.length];
};

/**
 * How far a lamp head sits from the middle of its pole when nothing else
 * places it: a single-arm pole's head, and the fan records stacked on one
 * spot are spread to (so a stack pole's arms are exactly this long).
 */
export const LANTERN_ARM_HEAD_REACH_M = 1.75;

/**
 * Where each lantern's mark -- its disc, shadow and click target -- is drawn.
 *
 * Its own recorded coordinate, at EVERY zoom (user report 2026-10-12: "the
 * shadow spot moves when the 3D lantern level shows, and stays moved when I
 * zoom out -- the location is not reliable"). Marks used to be moved out
 * under the 3D lamp heads, which exist only at close zoom: two lanterns
 * within 8 m of each other became one pole at their midpoint and each mark
 * was pushed 1.75 m from it -- 2,021 of Seputeh's 4,770 lanterns, a median
 * 2.9 m and up to 8.7 m from where they are recorded, and only after the 3D
 * threshold had been crossed. The 3D model is built around the marks now
 * (lanternStructures.js), never the other way round.
 *
 * The one exception is records standing on (nearly) the same spot -- within
 * LANTERN_STACK_RADIUS_M of another, ~31 in Seputeh, most of them the same
 * place filed twice. One mark between them would leave all but one record
 * unreachable, and an arm cannot reach a head that close to its pole. They
 * are fanned evenly at LANTERN_ARM_HEAD_REACH_M around their centre, starting
 * due east, in the order of their identity: computed from the coordinates
 * alone, so the fan is the same at every zoom, in every view and whatever
 * order the records arrive in.
 *
 * @returns {WeakMap} device -> `[lng, lat]`, for fanned records only.
 */
export const LANTERN_STACK_FAN_BASE_BEARING = 90;
export const LANTERN_STACK_RADIUS_M = 1.2;

// The order a stack is fanned in: by the lantern's own id, never by the
// order the records arrive in.
export const lanternStackOrderKey = (device) =>
  String(device.lantern_id || device.node_id || device.eui64 || device.id || '').toUpperCase();

// Flat metres around Kuala Lumpur's latitude: cheap enough for every lantern
// in the city on every refresh, and exact to well under a centimetre at the
// few-metre distances these functions compare.
const METERS_PER_DEGREE_LAT = 111320;
const METERS_PER_DEGREE_LNG = METERS_PER_DEGREE_LAT * Math.cos((3.1 * Math.PI) / 180);
export const nearMeters = ([lngA, latA], [lngB, latB]) =>
  Math.hypot((lngB - lngA) * METERS_PER_DEGREE_LNG, (latB - latA) * METERS_PER_DEGREE_LAT);
// A numeric grid cell key; columns and rows stay well below 2^26 for KL.
export const gridCellOf = ([lng, lat], cellMeters) => [
  Math.floor((lng * METERS_PER_DEGREE_LNG) / cellMeters),
  Math.floor((lat * METERS_PER_DEGREE_LAT) / cellMeters),
];
export const gridKey = (cx, cy) => cx * 67108864 + cy;

export const buildLanternMarkPositions = (
  devices = [],
  {
    positionOf = getLanternPosition,
    reachMeters = LANTERN_ARM_HEAD_REACH_M,
    stackRadiusMeters = LANTERN_STACK_RADIUS_M,
    // Optional WeakSet, given every fanned record: they share a spot, so they
    // are drawn at the shared-pole mark size (lanternMarkRadius).
    stacked = null,
  } = {},
) => {
  const items = [];
  const cells = new Map();
  (devices || []).forEach((device) => {
    if (!device || typeof device !== 'object') return;
    const position = positionOf(device);
    if (!position) return;
    const [cx, cy] = gridCellOf(position, stackRadiusMeters);
    const index = items.length;
    items.push({ device, position, cx, cy, parent: index });
    const key = gridKey(cx, cy);
    const cell = cells.get(key);
    if (cell) cell.push(index);
    else cells.set(key, [index]);
  });

  const find = (index) => {
    let root = index;
    while (items[root].parent !== root) root = items[root].parent;
    while (items[index].parent !== root) {
      const next = items[index].parent;
      items[index].parent = root;
      index = next;
    }
    return root;
  };
  let anyStack = false;
  items.forEach((item, index) => {
    for (let dx = -1; dx <= 1; dx += 1) {
      for (let dy = -1; dy <= 1; dy += 1) {
        const cell = cells.get(gridKey(item.cx + dx, item.cy + dy));
        if (!cell) continue;
        for (const other of cell) {
          if (other <= index) continue;
          if (nearMeters(item.position, items[other].position) <= stackRadiusMeters) {
            const a = find(index);
            const b = find(other);
            if (a !== b) items[b].parent = a;
            anyStack = true;
          }
        }
      }
    }
  });

  const marks = new WeakMap();
  if (!anyStack) return marks;
  const stacks = new Map();
  items.forEach((item, index) => {
    const root = find(index);
    if (root === index && !stacks.has(root)) return;
    if (!stacks.has(root)) stacks.set(root, [items[root]]);
    if (root !== index) stacks.get(root).push(item);
  });
  stacks.forEach((members) => {
    if (members.length < 2) return;
    const centre = [
      members.reduce((sum, member) => sum + member.position[0], 0) / members.length,
      members.reduce((sum, member) => sum + member.position[1], 0) / members.length,
    ];
    const ordered = [...members].sort((a, b) =>
      lanternStackOrderKey(a.device).localeCompare(lanternStackOrderKey(b.device)),
    );
    const step = 360 / ordered.length;
    ordered.forEach((member, index) => {
      marks.set(
        member.device,
        metersToLngLatByBearing(centre, reachMeters, LANTERN_STACK_FAN_BASE_BEARING + index * step),
      );
      stacked?.add(member.device);
    });
  });
  return marks;
};
