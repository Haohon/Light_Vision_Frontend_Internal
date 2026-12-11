/*
 * The Historical tab's opening night, its camera levels and how its viewport
 * and snapshots are requested.
 *
 * Moved out of MapView.jsx unchanged.
 */
import { historicalStatusToLanternState } from './historicalHierarchy.js';
import {
  formatMalaysiaDateInput,
  HISTORICAL_OPERATION_START_HOUR,
  isWithinOperationalWindow,
  shiftIsoDate,
} from './historicalNight.js';

const getMalaysiaHour = (date = new Date()) =>
  Number(
    new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      hour12: false,
    }).format(date),
  );

// Where the view opens.
//
// Inside the operational window (18:00-07:00) it opens on the hour under way:
// at 21:15 the 21:00-22:00 window (user, 27 Nov 2026), at 02:40 the 02:00 one
// of the night that began the evening before. Outside it, during the day, it
// opens on 18:00, the start of the night that just ended.
//
// Before 18:00 has struck locally, today's rail has not begun, so the most
// recent operational day is yesterday's -- opening on a rail whose whole span
// is in the future would show an empty map and no way to tell why.
export const getInitialHistoricalNightSelection = (date = new Date()) => {
  const clockHour = getMalaysiaHour(date);
  const hasTonightBegun = clockHour >= HISTORICAL_OPERATION_START_HOUR;
  const today = formatMalaysiaDateInput(date);
  return {
    operationDate: hasTonightBegun ? today : shiftIsoDate(today, -1),
    hour: isWithinOperationalWindow(clockHour) ? clockHour : HISTORICAL_OPERATION_START_HOUR,
    minute: 0,
  };
};

const HISTORICAL_DETAIL_ZOOM = 14;

export const HISTORICAL_LANTERN_MIN_ZOOM = 15.5;

// Where a group drill-down lands.
//
// Two thresholds have to be cleared before a lantern is actually visible, and
// clearing only the first is what made the drill-down land on a red slab:
//   - the issue-area hex columns draw up to HISTORICAL_LANTERN_MIN_ZOOM + 0.5
//     (16.0), so below that the density bar covers the very lantern you opened
//     the group to inspect;
//   - the pole model is 10.1 m tall, which at zoom 16 is about 4 screen pixels.
// At KL's latitude the pole is ~20px at 18.25 (the existing
// AREA_FOCUS_HISTORICAL_ZOOM), ~34px at 19, and its arm only becomes readable
// past ~18.5. A single lantern is framed at 19. A group is framed whole, at
// whatever zoom shows all of it (10 Nov: a floor of 18.4 left a long group's
// lanterns off screen); its rings and bars say where they are when wider.
export const HISTORICAL_GROUP_FOCUS_ZOOM = 19;

export const HISTORICAL_GROUP_MAX_FOCUS_ZOOM = 20;

// Matches the live map's single-lantern camera in `flyToPoint`, so inspecting a
// lantern is framed the same way in all three tabs.
export const HISTORICAL_GROUP_FOCUS_PITCH = 54;

export const HISTORICAL_GROUP_FOCUS_BEARING = -18;

const HISTORICAL_VIEWPORT_GRID_DEGREES = 0.0025;

const HISTORICAL_VIEWPORT_PADDING_RATIO = 0.18;

export const normalizeHistoricalSnapshot = (snapshot) => {
  if (!snapshot?.data || !Array.isArray(snapshot.data.features)) return snapshot;

  const features = snapshot.data.features
    .filter((feature) => feature?.properties?.kind !== 'aggregate')
    .map((feature) => {
      const rawStatus = String(feature?.properties?.status || '')
        .trim()
        .toUpperCase();
      const state = historicalStatusToLanternState(rawStatus);
      return {
        ...feature,
        properties: {
          ...feature.properties,
          state,
        },
      };
    });

  return {
    ...snapshot,
    total_features: features.length,
    data: {
      ...snapshot.data,
      features,
    },
  };
};

const HISTORICAL_WINDOW_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});

export const formatHistoricalWindowLabel = (window, date, hour) => {
  const from = window?.from ? new Date(window.from) : null;
  const to = window?.to ? new Date(window.to) : null;
  if (from && to && !Number.isNaN(from.getTime()) && !Number.isNaN(to.getTime())) {
    return `${date} · ${HISTORICAL_WINDOW_TIME.format(from)}-${HISTORICAL_WINDOW_TIME.format(to)} MYT`;
  }
  const padded = String(Number(hour) || 0).padStart(2, '0');
  return `${date} · ${padded}:00-${padded}:59 MYT`;
};

export const quantizeHistoricalViewport = (viewport) => {
  if (!viewport) return null;
  const queryZoom = HISTORICAL_DETAIL_ZOOM;
  const spanLat = Math.max(0.001, Number(viewport.north) - Number(viewport.south));
  const spanLng = Math.max(0.001, Number(viewport.east) - Number(viewport.west));
  const latPad = spanLat * HISTORICAL_VIEWPORT_PADDING_RATIO;
  const lngPad = spanLng * HISTORICAL_VIEWPORT_PADDING_RATIO;
  const grid = HISTORICAL_VIEWPORT_GRID_DEGREES;
  const roundOut = (value, direction) =>
    Number(
      (direction === 'up' ? Math.ceil(value / grid) : Math.floor(value / grid)) * grid,
    ).toFixed(6);
  return {
    north: Math.min(90, Number(roundOut(Number(viewport.north) + latPad, 'up'))),
    south: Math.max(-90, Number(roundOut(Number(viewport.south) - latPad, 'down'))),
    east: Math.min(180, Number(roundOut(Number(viewport.east) + lngPad, 'up'))),
    west: Math.max(-180, Number(roundOut(Number(viewport.west) - lngPad, 'down'))),
    zoom: queryZoom,
  };
};

/*
 * How many hours either side of the cursor are warmed.
 *
 * This was 1, so stepping two hours in quick succession outran the prefetch and
 * paid the full request again. A snapshot hour is ~1.2MB and cached for 30
 * minutes, so warming three each way costs one burst of requests and then
 * covers a normal scrub entirely from cache.
 */
//
// 12 since 21 Oct (performance pass): the server keeps the whole night warm
// (analyticsController.warmHistoricalNights), so an hour costs ~20 ms and
// ~12 KB on the wire. Warming the rest of the night, one hour at a time and
// nearest first, makes every step after it come straight from the cache.
export const HISTORICAL_PREFETCH_RADIUS_HOURS = 12;

export const HISTORICAL_CACHE_STALE_MS = 30 * 60_000;

export const HISTORICAL_CACHE_GC_MS = 2 * 60 * 60_000;
