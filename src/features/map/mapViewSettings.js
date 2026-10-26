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
  zoom: 11.35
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
export const MAP_DEFER_LANTERNS_UNTIL_CAMERA_SETTLES = false;

// Upper bound on how long the camera waits for its lantern commit to paint.
export const PARLIAMENT_CAMERA_COMMIT_FALLBACK_MS = 200;

export const CAMERA_IDLE_FALLBACK_MS = 120;

// How long the map may sit on the issue-only fallback while its own scoped
// snapshot is already available before the reconciliation effect forces it on
// screen. Long enough that it never races a normal commit that is simply a few
// frames behind, short enough that an operator does not read the fallback as
// the finished view.
export const OVERVIEW_RECONCILE_DELAY_MS = 900;

export const PARLIAMENT_CAMERA_DURATION_MS = 750;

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

export const GROUP_CAMERA_DURATION_MS = 600;

export const LANTERN_CAMERA_DURATION_MS = 500;

export const RESET_CAMERA_DURATION_MS = 700;

export const smoothCameraEasing = (progress) => (
  progress * progress * (3 - (2 * progress))
);

export const getIssueAreaFeatureKey = (feature) => {
  if (!feature) return '';
  const properties = feature.properties || {};
  const firstCoordinate = feature.geometry?.coordinates?.[0]?.[0] || [];
  const centerLng = properties.centerLng ?? properties.lon ?? properties.lng ?? firstCoordinate[0] ?? '';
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

export const FULL_MAP_CAMERA_OPTIONS = {
  center: [KL_CENTER.longitude, KL_CENTER.latitude],
  zoom: KL_CENTER.zoom,
  pitch: KL_CENTER.pitch,
  bearing: KL_CENTER.bearing,
};
