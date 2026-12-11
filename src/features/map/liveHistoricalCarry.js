/*
 * What the Live map hands to Historical when the operator switches tab
 * (user, 27 Nov 2026).
 *
 * "If user click a lantern or zoom in to a layer that shows the lantern, then
 * when switch from live to historical, the historical shall also showing the
 * area with the lantern showing."
 *
 * So a switch from Live that is looking at lanterns keeps:
 *   - the place: the camera does not move;
 *   - the area: the clicked lantern's own area, else the area Live has open,
 *     else the area under the middle of the screen;
 *   - the lanterns: Historical's lantern view of that area is switched on;
 *   - the lantern: once Historical has the hour's record for it, its card
 *     opens on that hour.
 *
 * A switch from the city overview (nothing picked, zoomed out to the hex
 * bars) carries nothing and lands on the default city camera, as before.
 *
 * And back (user, 30 Nov 2026): "when user switch again to live, the lantern
 * shall not disappear, and still showing the zoom level with lantern
 * showing". Historical -> Live keeps the same three, by the same rule
 * (resolveLiveHistoricalCarry with Historical's open lantern and area): the
 * camera stays, the area stays open, and the lantern Historical had open is
 * opened in Live, ring and card, once Live has it on hand
 * (findCarriedLiveLantern). Historical rings its open lantern in the same
 * green as Live (historicalSelectionRingGeoJson).
 */
import { FULL_MAP_LANTERN_ZOOM } from './mapViewSettings.js';
import { isPointInsideFeature, normalizeName } from './lanternAreas.js';
import { getLanternIdentityKeys } from './lanternIdentity.js';
import { getLanternPosition } from './geometry/index.js';

/** The zoom at which the Live city view hands its hex bars over to lanterns. */
export const LIVE_LANTERN_ZOOM = FULL_MAP_LANTERN_ZOOM;

const areaKeyNamed = (name, parliaments) => {
  if (!name) return null;
  const key = normalizeName(String(name));
  if (!key || key === 'UNKNOWN') return null;
  return parliaments.some((parliament) => parliament.key === key) ? key : null;
};

const areaKeyAt = (point, parliaments) => {
  if (!Array.isArray(point) || !point.every(Number.isFinite)) return null;
  return (
    parliaments.find((parliament) => isPointInsideFeature(point, parliament.feature))?.key || null
  );
};

/**
 * What a switch from Live to Historical carries, or null to land on the
 * default city camera.
 *
 * @param {object}   live
 * @param {object}   [live.selectedNode]  the lantern open in Live
 * @param {string}   [live.selectedArea]  the area Live has open (or is flying to)
 * @param {number[]} [live.center]        the camera's [lng, lat]
 * @param {number}   [live.zoom]          the camera's zoom
 * @param {object[]} live.parliaments     { key, feature } per area
 * @returns {{ parliamentKey: string|null, lantern: object|null } | null}
 */
export const resolveLiveHistoricalCarry = ({
  selectedNode = null,
  selectedArea = null,
  center = null,
  zoom = null,
  parliaments = [],
}) => {
  const areas = Array.isArray(parliaments) ? parliaments : [];
  const areaUnderCamera = () => areaKeyAt(center, areas);

  if (selectedNode) {
    const parliamentKey =
      areaKeyNamed(selectedNode.parlimen || selectedNode.parliament, areas) ||
      selectedArea ||
      areaKeyAt(getLanternPosition(selectedNode), areas) ||
      areaUnderCamera();
    return { parliamentKey: parliamentKey || null, lantern: selectedNode };
  }
  if (selectedArea) return { parliamentKey: selectedArea, lantern: null };
  if (Number(zoom) >= LIVE_LANTERN_ZOOM) {
    return { parliamentKey: areaUnderCamera(), lantern: null };
  }
  return null;
};

// Live and Historical spell the same id from different feeds; SELMOS node ids
// in particular are upper-cased in some and not in others.
const identityKeysOf = (device) => getLanternIdentityKeys(device).map((key) => key.toUpperCase());

/** The Historical area record of the lantern Live had open, if the hour has one. */
export const findCarriedLanternRecord = (records, lantern) => {
  if (!lantern || !Array.isArray(records) || !records.length) return null;
  const wanted = new Set(identityKeysOf(lantern));
  if (!wanted.size) return null;
  return (
    records.find((record) =>
      identityKeysOf({ ...record, id: record?.identity_key }).some((key) => wanted.has(key)),
    ) || null
  );
};

/** The Live lantern of the lantern Historical had open, if Live has it on hand. */
export const findCarriedLiveLantern = (lanterns, lantern) => {
  if (!lantern || !Array.isArray(lanterns) || !lanterns.length) return null;
  const wanted = new Set(identityKeysOf(lantern));
  if (!wanted.size) return null;
  return lanterns.find((device) => identityKeysOf(device).some((key) => wanted.has(key))) || null;
};

/**
 * The green ring under the lantern open in Historical, where Historical draws
 * it: on its mark in the fault-bar view (`marks`, where stacked poles are
 * fanned apart), else where the lantern stands -- the lantern view draws each
 * record at its own position. Null when there is nothing to ring.
 *
 * @param {object}  lantern  the lantern open in Historical
 * @param {object} [marks]   the fault-bar view's lantern marks (FeatureCollection)
 */
export const historicalSelectionRingGeoJson = (lantern, marks = null) => {
  if (!lantern) return null;
  let position = null;
  if (marks?.features?.length) {
    const wanted = new Set(identityKeysOf(lantern));
    const mark = marks.features.find((feature) =>
      identityKeysOf(feature?.properties || {}).some((key) => wanted.has(key)),
    );
    position = mark?.geometry?.coordinates || null;
  }
  position = (position || getLanternPosition(lantern))?.map(Number);
  if (!Array.isArray(position) || position.length < 2 || !position.every(Number.isFinite)) {
    return null;
  }
  return {
    type: 'FeatureCollection',
    features: [
      { type: 'Feature', geometry: { type: 'Point', coordinates: position }, properties: {} },
    ],
  };
};
