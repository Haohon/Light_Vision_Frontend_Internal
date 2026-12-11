/*
 * The Live Map's zoom levels, camera timings, refresh cadences and fixed map
 * options.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { KL_CENTER, LIVE_3D_LANTERN_MIN_ZOOM } from './mapConstants.js';

export const emptyFeatureCollection = { type: 'FeatureCollection', features: [] };

export const EMPTY_ARRAY = [];

export const KL_DEFAULT_BOUNDS = {
  north: 3.35,
  south: 2.93,
  east: 101.95,
  west: 101.43,
  zoom: 11.35,
};

export const FULL_MAP_LANTERN_ZOOM = 15.35;

/*
 * Whether lanterns can be picked (clicked, hovered) at the camera's zoom right
 * now. Read from the map at the moment of the click, never from
 * isFullMapLanternZoom: that state only follows the camera at settle, and a
 * selection committed at settle with the camera already at pole zoom used to
 * leave it off -- every lantern on screen then ignored clicks until the
 * operator zoomed out and back in (reported 2026-10-12, "sometimes cannot
 * click the lantern"). Same threshold as that flag's hysteresis floor.
 */
export const isLanternPickZoom = (map) => Number(map?.getZoom?.()) >= FULL_MAP_LANTERN_ZOOM - 0.35;

// Radius of one issue-column hex cell, in metres. The same 45 the columns are
// binned with (see issueAreaGeoJson) and that a clicked column focuses with --
// zooming into a bar has to resolve to the SAME cell the bar was drawn from,
// or the poles that come up are not the ones it was counting.
export const CITY_ISSUE_HEX_RADIUS_M = 45;

// Static camera an area lands on when it is opened from inside a parliament
// view. It sits a little past the live 3D threshold so the lantern poles are
// already resolved when the flight ends, and it is a fixed level rather than a
// fitBounds result so every area opens at exactly the same depth.
export const AREA_FOCUS_ZOOM = LIVE_3D_LANTERN_MIN_ZOOM + 0.75;

export const AREA_FOCUS_HISTORICAL_ZOOM = 18.25;

// True once the camera is deep enough that individual lanterns are drawn as 3D
// poles. At that point a map click is a selection within the view the operator
// has already framed, so the camera must be left alone.
export const isAtLanternPoleZoom = (map) => {
  const zoom = Number(map?.getZoom?.());
  return Number.isFinite(zoom) && zoom >= LIVE_3D_LANTERN_MIN_ZOOM - 0.35;
};

// Keep a modest buffer around the viewport for short pans. The former 40%
// padding retained over three times the visible area of 3D extrusions, which
// made drag and zoom frames expensive on dense parliament views.
export const DETAILED_VIEWPORT_CACHE_PADDING_RATIO = 0.2;

export const DETAILED_VIEWPORT_CACHE_EDGE_RATIO = 0.12;

export const LANTERN_SPATIAL_INDEX_CELL_DEGREES = 0.01;

// Longest the idle Historical/Incidents warm-up waits for the live map's own
// data before starting anyway.
export const LIVE_WARMUP_MAX_WAIT_MS = 30_000;

// The open drawer's live SELMOS poll. Each poll makes the API call the vendor
// gateway and broadcast the result to every client; SELMOS nodes report every
// ~15 minutes, so 30s bought nothing but load.
export const SELMOS_DRAWER_POLL_MS = 60_000;

export const MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS = 1_500;

export const MAP_HEARTBEAT_OVERVIEW_COMMIT_DELAY_MS = 10_000;

// The position index's write cadence, deliberately decoupled from
// MAP_HEARTBEAT_DETAIL_COMMIT_DELAY_MS above. That 1.5s rate is right for
// what's on screen; this index only needs to be current enough for a FUTURE
// visit, and re-running its full-area write every 1.5s while the operator
// is already looking at live data buys nothing. See the effect that reads
// this for the measured cost this was adding on large parliaments.
export const POSITION_INDEX_REWRITE_MS = 60_000;

// Let Mapbox finish the visible basemap tile/layout pass before React swaps
// large GeoJSON sources back in. The fallback keeps slow networks responsive.
// Lantern points used to be withheld for the whole parliament camera flight
// so a multi-thousand-point commit could not land mid-animation. On the
// common path the snapshot is already cached when the press happens, so that
// only ever bought dead time: the map sat on the previous scope for
// ~870ms before the effect appeared. Flip this to true to restore the old
// defer-until-settle behaviour.
export const MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES = true;

// Upper bound on how long the camera waits for its lantern commit to paint.
export const PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS = 200;

export const CAMERA_IDLE_FALLBACK_MS = 120;

// How long the map may sit on the issue-only fallback while its own scoped
// snapshot is already available before the reconciliation effect forces it on
// screen. Long enough that it never races a normal commit that is simply a few
// frames behind, short enough that an operator does not read the fallback as
// the finished view.
export const OVERVIEW_RECONCILE_DELAY_MS = 900;

// Click-to-zoom lengths match the Test map's (user, 19 Nov 2026: "why this
// test module can so smooth, but the live map cannot"): 1000 ms in, 900 ms
// back out. They were 750 / 700 / 600 ms, short enough that one slow frame
// read as a jump.
export const PARLIAMENT_CAMERA_DURATION_MS = 1000;
// After a parliament click the area's lanterns appear once, complete; a load
// slower than this shows what has arrived instead of a bare area (MapView).
export const AREA_COMPLETE_WAIT_MS = 10_000;

// The right-click ladder's parliament step flies with fitToSelectedParliament's
// 950ms default, so a second press inside this window is the operator asking
// for the *next* rung (the full map) rather than repeating the one in flight.
export const PARLIAMENT_STEP_SETTLE_MS = 1100;

// How long before the camera finishes the lantern layers are revealed. Tying
// the reveal to camera-settle always showed them a beat late: that path runs
// at duration + CAMERA_IDLE_FALLBACK_MS and then re-polls isMoving() every
// CAMERA_IDLE_FALLBACK_MS, so the points landed 120-300ms after the map had
// visibly stopped. Revealing slightly early instead means they are already on
// screen as the motion settles -- and by this point the easing has the camera
// nearly at its final zoom, so the glow overdraw is at its resting density
// rather than the city-wide one that made the whole flight stutter.
export const PARLIAMENT_LANTERN_REVEAL_LEAD_MS = 160;

export const GROUP_CAMERA_DURATION_MS = 900;

export const LANTERN_CAMERA_DURATION_MS = 500;

export const RESET_CAMERA_DURATION_MS = 900;

/*
 * The camera's speed curve: Mapbox's own default, cubic-bezier(0.25, 0.1,
 * 0.25, 1), the one the Test map's flights use. It moves off at once and
 * slows into the stop. The smoothstep used before (3p^2 - 2p^3) starts flat:
 * 100 ms into a 750 ms flight the camera had covered 5% of the way, so a
 * click read as a pause before anything moved.
 */
const cubicBezier = (x1, y1, x2, y2) => {
  const cx = 3 * x1;
  const bx = 3 * (x2 - x1) - cx;
  const ax = 1 - cx - bx;
  const cy = 3 * y1;
  const by = 3 * (y2 - y1) - cy;
  const ay = 1 - cy - by;
  const curveX = (t) => ((ax * t + bx) * t + cx) * t;
  const curveY = (t) => ((ay * t + by) * t + cy) * t;
  const slopeX = (t) => (3 * ax * t + 2 * bx) * t + cx;
  return (progress) => {
    if (progress <= 0) return 0;
    if (progress >= 1) return 1;
    // Newton's method for the t whose x is `progress`, then bisection if it
    // has not converged (a flat slope).
    let t = progress;
    for (let i = 0; i < 8; i += 1) {
      const error = curveX(t) - progress;
      if (Math.abs(error) < 1e-6) return curveY(t);
      const slope = slopeX(t);
      if (Math.abs(slope) < 1e-6) break;
      t -= error / slope;
    }
    let low = 0;
    let high = 1;
    t = progress;
    for (let i = 0; i < 30; i += 1) {
      const x = curveX(t);
      if (Math.abs(x - progress) < 1e-6) break;
      if (x < progress) low = t;
      else high = t;
      t = (low + high) / 2;
    }
    return curveY(t);
  };
};
export const smoothCameraEasing = cubicBezier(0.25, 0.1, 0.25, 1);

export const getIssueAreaFeatureKey = (feature) => {
  if (!feature) return '';
  const properties = feature.properties || {};
  const firstCoordinate = feature.geometry?.coordinates?.[0]?.[0] || [];
  const centerLng =
    properties.centerLng ?? properties.lon ?? properties.lng ?? firstCoordinate[0] ?? '';
  const centerLat = properties.centerLat ?? properties.lat ?? firstCoordinate[1] ?? '';
  return [
    feature.layer?.id || '',
    centerLng,
    centerLat,
    properties.count ?? '',
    properties.dominantState ?? properties.status ?? '',
  ].join(':');
};

export const MAP_DRAG_PAN = true;

export const MAP_SCROLL_ZOOM = true;

export const MAP_STYLE = { width: '100%', height: '100%' };

// Lantern shadows and 3D geometry remain visible throughout camera gestures.
// Performance is controlled by limiting the geometry viewport, rather than
// hiding the layers that communicate the lantern's live state.
export const isCameraHeavyLayer = () => false;

// The fixed city camera. Only a fallback now -- for a map that has not been
// laid out yet -- since a fixed zoom framed KL differently on every screen.
export const FULL_MAP_CAMERA_OPTIONS = {
  center: [KL_CENTER.longitude, KL_CENTER.latitude],
  zoom: KL_CENTER.zoom,
  pitch: KL_CENTER.pitch,
  bearing: KL_CENTER.bearing,
};

// The outline of Kuala Lumpur's eleven parliament seats: the convex hull of
// public/data/kuala-lumpur-parlimen.geojson, to 4 decimals (~11 m).
export const KL_CITY_OUTLINE = Object.freeze([
  [101.6154, 3.1526],
  [101.6158, 3.1513],
  [101.6487, 3.0573],
  [101.6695, 3.041],
  [101.7221, 3.0333],
  [101.7239, 3.0333],
  [101.7307, 3.0344],
  [101.7488, 3.0546],
  [101.755, 3.1034],
  [101.7583, 3.1891],
  [101.7565, 3.1969],
  [101.743, 3.2297],
  [101.7399, 3.2336],
  [101.6619, 3.2444],
  [101.6609, 3.2439],
  [101.6402, 3.2323],
  [101.6364, 3.2292],
  [101.6196, 3.1972],
  [101.6192, 3.1962],
  [101.6188, 3.1941],
  [101.6157, 3.1593],
  [101.6156, 3.1581],
]);

const CITY_FIT_PASSES = 8;

// Where the outline's middle sits, as a share of the visible frame: a touch
// left of and above its exact middle (user reference, 1 Dec 2026 -- at
// 2553x1212 that is 16 px left and 25 px up; before, at -18 deg, it was 5 %
// left and 4.3 % down).
const CITY_FRAME_OFFSET = Object.freeze({ x: -0.009, y: -0.026 });

// The outline's bounding box on screen through `tr`, or null if any point
// cannot be projected.
const projectOutline = (tr, outline) => {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  for (const point of outline) {
    const { x, y } = tr.locationPoint(point);
    minX = Math.min(minX, x);
    maxX = Math.max(maxX, x);
    minY = Math.min(minY, y);
    maxY = Math.max(maxY, y);
  }
  if (![minX, minY, maxX, maxY].every(Number.isFinite)) return null;
  return {
    width: maxX - minX,
    height: maxY - minY,
    middle: { x: (minX + maxX) / 2, y: (minY + maxY) / 2 },
  };
};

/*
 * The city camera, fitted: the tightest zoom at which the whole KL outline
 * sits in the visible map rectangle (`padding`, the open panels), then slid
 * to CITY_FRAME_OFFSET in it, at the city's own pitch and bearing.
 *
 * fitBounds cannot do this. It fits an axis-aligned box, which at the city's
 * bearing is far wider than the city, and a pitched camera draws the near
 * edge larger than the far one -- so the outline is projected through a copy
 * of the map's transform and the centre and zoom corrected until it fills the
 * frame. Nothing on the live map moves while this runs.
 */
export const getFullMapCameraOptions = (mapOrRef, padding) => {
  const map = mapOrRef?.getMap?.() || mapOrRef;
  const tr = map?.transform?.clone?.();
  if (!tr || !padding || !tr.width || !tr.height) return FULL_MAP_CAMERA_OPTIONS;

  const frameWidth = tr.width - padding.left - padding.right;
  const frameHeight = tr.height - padding.top - padding.bottom;
  if (frameWidth < 80 || frameHeight < 80) return FULL_MAP_CAMERA_OPTIONS;

  try {
    const LngLat = tr.center.constructor;
    const outline = KL_CITY_OUTLINE.map(([lng, lat]) => new LngLat(lng, lat));
    tr.padding = padding;
    tr.pitch = KL_CENTER.pitch;
    tr.bearing = KL_CENTER.bearing;
    tr.center = new LngLat(KL_CENTER.longitude, KL_CENTER.latitude);
    tr.zoom = KL_CENTER.zoom;

    const frameMiddle = {
      x: padding.left + frameWidth / 2,
      y: padding.top + frameHeight / 2,
    };
    // The ground under `from` moves to `to`: the centre is the point the
    // padding puts in the middle of the frame.
    const slide = (from, to) => {
      tr.center = tr.pointLocation({
        x: frameMiddle.x + (from.x - to.x),
        y: frameMiddle.y + (from.y - to.y),
      });
    };

    for (let pass = 0; pass < CITY_FIT_PASSES; pass += 1) {
      const bounds = projectOutline(tr, outline);
      if (!bounds) return FULL_MAP_CAMERA_OPTIONS;

      const zoomStep = Math.log2(Math.min(frameWidth / bounds.width, frameHeight / bounds.height));
      if (
        Math.abs(zoomStep) < 0.002 &&
        Math.abs(bounds.middle.x - frameMiddle.x) < 0.5 &&
        Math.abs(bounds.middle.y - frameMiddle.y) < 0.5
      ) {
        break;
      }
      // Centre the outline's middle in the frame; then scale to fill it.
      slide(bounds.middle, frameMiddle);
      tr.zoom += zoomStep;
    }

    // Then slide it, at the fitted zoom, to CITY_FRAME_OFFSET. Re-fitting
    // there would zoom out: the tilted camera draws a lower city larger.
    const offsetMiddle = {
      x: frameMiddle.x + frameWidth * CITY_FRAME_OFFSET.x,
      y: frameMiddle.y + frameHeight * CITY_FRAME_OFFSET.y,
    };
    for (let pass = 0; pass < CITY_FIT_PASSES; pass += 1) {
      const bounds = projectOutline(tr, outline);
      if (!bounds) return FULL_MAP_CAMERA_OPTIONS;
      if (
        Math.abs(bounds.middle.x - offsetMiddle.x) < 0.5 &&
        Math.abs(bounds.middle.y - offsetMiddle.y) < 0.5
      ) {
        break;
      }
      slide(bounds.middle, offsetMiddle);
    }

    const { lng, lat } = tr.center;
    if (!Number.isFinite(lng) || !Number.isFinite(lat) || !Number.isFinite(tr.zoom)) {
      return FULL_MAP_CAMERA_OPTIONS;
    }
    return {
      center: [lng, lat],
      zoom: tr.zoom,
      pitch: KL_CENTER.pitch,
      bearing: KL_CENTER.bearing,
      padding,
    };
  } catch (err) {
    console.warn('Could not fit the city camera', err);
    return FULL_MAP_CAMERA_OPTIONS;
  }
};
