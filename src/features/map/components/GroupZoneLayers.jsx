/* eslint-disable react/prop-types */
import { memo, useEffect, useState } from 'react';
import { Layer, Marker, useMap } from 'react-map-gl/mapbox';
import { Clock, ZapOff } from 'lucide-react';
import CommittedGeoJsonSource from './CommittedGeoJsonSource';
import { zoneGroupMoveTarget, zoneLayerIds } from '../zoneLayerOrder';

/*
 * The ground round groups of lanterns on the Live and Historical maps
 * (user, 4 Nov): every group of a kind in one layer, a rounded dashed line
 * round each patch of touching 45 m cells (blackoutZones.js; the cells
 * themselves are no longer drawn for either kind -- user, 11 and 12 Nov),
 * a small ring round every member lantern, and a card
 * naming each group. Two kinds of group are drawn this way:
 *
 *   blackout      lanterns that lost power together, in violet -- Blackout's
 *                 colour in the fault-type list and the hour columns, which
 *                 keeps the outline apart from the red of the critical
 *                 lanterns inside it;
 *   latePowerOn   lanterns whose supply came on late together, in amber, the
 *                 Late power ON row's colour; drawn only while that row is
 *                 the filter (useMapPanelStats).
 *
 * MapView mounts both unconditionally, straight after the boundaries, so
 * their layers are added before every lantern layer and stay underneath them:
 * the outline is ground paint, and a flat layer added after the 3D poles
 * would be drawn across them. An empty group list leaves the sources empty.
 *
 * Below CARD_MIN_ZOOM, where an outline is only a few pixels wide, a small
 * pin finds each group from the city view. Above it there is no card any
 * more (user, 5 Nov): the cards covered the lanterns.
 */

const ZONE_MIN_ZOOM = 12;
const CARD_MIN_ZOOM = 14.6;
const CARD_ZOOM_MARGIN = 0.2;
// Pins of groups that stand on the same spot (blackoutZones pinStack) are
// moved this far apart: a pin's width.
const PIN_STACK_PX = 40;

// A member lantern's ring (user, 4 Nov: "a small ring for it"): just outside
// the lantern dot's red filter ring, 1.75 times the dot (LanternLayers
// CORE_RADIUS), and on its own where the area shown does not hold the lantern.
const MEMBER_RING_RADIUS = [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  14,
  5.4,
  16,
  10.5,
  18,
  19,
  20,
  26,
  22,
  33,
];

// Everything that differs between the two kinds. Tailwind classes are
// written out whole so the build finds them.
const VARIANTS = {
  blackout: {
    id: 'blackout',
    // Only the outline and its fill, like late power ON (user, 12 Nov: "for
    // blackout in live and historical map, please disable the hexa showing").
    showCells: false,
    palette: {
      dark: {
        line: '#a78bfa',
        fill: '#8b5cf6',
        fillOpacity: 0.14,
        glowOpacity: 0.5,
      },
      light: {
        line: '#7c3aed',
        fill: '#8b5cf6',
        fillOpacity: 0.1,
        glowOpacity: 0.28,
      },
    },
    Icon: ZapOff,
    describe: (label) =>
      `Blackout group ${label.name}: ${label.count} lanterns lost power${label.clock ? ` at ${label.clock}` : ''}`,
    ping: 'bg-violet-500/35',
    pin: 'bg-violet-600 text-white shadow-[0_0_16px_rgba(139,92,246,0.65)]',
  },
  latePowerOn: {
    id: 'late-power-on',
    // Only the outline and its fill, no 45 m cell tiles inside (user, 11 Nov:
    // "for this late power on, I don't want to see the inside hexa tile shape").
    showCells: false,
    palette: {
      dark: {
        line: '#fbbf24',
        fill: '#f59e0b',
        fillOpacity: 0.12,
        glowOpacity: 0.45,
      },
      light: {
        line: '#d97706',
        fill: '#f59e0b',
        fillOpacity: 0.1,
        glowOpacity: 0.28,
      },
    },
    Icon: Clock,
    describe: (label) => {
      const came = label.clock
        ? label.lastClock
          ? ` from ${label.clock} to ${label.lastClock}`
          : ` at ${label.clock}`
        : '';
      const late =
        label.lateMinutes === null || label.lateMinutes === undefined
          ? ''
          : label.lateMinutesMax && label.lateMinutesMax !== label.lateMinutes
            ? `, ${label.lateMinutes}-${label.lateMinutesMax} minutes after the timetable switch-on`
            : `, ${label.lateMinutes} minutes after the timetable switch-on`;
      const gateways = label.gateways?.length ? ` · gateway ${label.gateways.join(', ')}` : '';
      return `Late power ON ${label.name}: ${label.count} lanterns, power came${came}${late}${gateways}`;
    },
    ping: 'bg-amber-400/35',
    pin: 'bg-amber-500 text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.65)]',
  },
};

const isSelected = ['boolean', ['get', 'selected'], false];
// The cells' lines: 90 m across, readable from further out than the dashed line.
const HEX_MIN_ZOOM = 14.5;
const CELL_LINE_OPACITY = 0.9;
// Zoom stays the outermost expression (react-map-gl-undefined-maxzoom note);
// the selected/unselected choice lives in each stop.
const fadeIn = (from, to, value, selectedValue = value) => [
  'interpolate',
  ['linear'],
  ['zoom'],
  from,
  0,
  to,
  ['case', isSelected, selectedValue, value],
];

// The card's zoom band, with a margin so a camera resting on the threshold
// does not flicker between card and pin.
function useCardZoom() {
  const { current: mapRef } = useMap();
  const [showCard, setShowCard] = useState(() => Number(mapRef?.getZoom?.() ?? 0) >= CARD_MIN_ZOOM);
  useEffect(() => {
    const map = mapRef?.getMap?.();
    if (!map?.on) return undefined;
    let current = map.getZoom() >= CARD_MIN_ZOOM;
    setShowCard(current);
    const onZoom = () => {
      const zoom = map.getZoom();
      const next = current
        ? zoom >= CARD_MIN_ZOOM - CARD_ZOOM_MARGIN
        : zoom >= CARD_MIN_ZOOM + CARD_ZOOM_MARGIN;
      if (next === current) return;
      current = next;
      setShowCard(next);
    };
    map.on('zoom', onZoom);
    return () => map.off('zoom', onZoom);
  }, [mapRef]);
  return showCard;
}

function ZonePin({ label, onSelect, variant }) {
  const { Icon } = variant;
  return (
    <Marker
      longitude={label.centre[0]}
      latitude={label.centre[1]}
      anchor="center"
      offset={[(label.pinStack || 0) * PIN_STACK_PX, 0]}
      style={{ zIndex: label.selected ? 3 : 2 }}
      onClick={(event) => {
        event.originalEvent?.stopPropagation();
        onSelect?.(label);
      }}
    >
      <button
        type="button"
        aria-label={variant.describe(label)}
        title={variant.describe(label)}
        className="relative grid cursor-pointer place-items-center outline-none"
      >
        <span
          aria-hidden="true"
          className={`absolute inset-0 animate-ping rounded-full ${variant.ping}`}
        />
        <span
          className={`relative flex h-7 min-w-7 items-center justify-center gap-1 rounded-full border-2 px-2 text-[11px] font-black tabular-nums ${variant.pin} ${label.selected ? 'border-white' : 'border-white/80'}`}
        >
          <Icon className="h-3.5 w-3.5" aria-hidden="true" />
          {label.count}
        </span>
      </button>
    </Marker>
  );
}

const ZONE_PREFIXES = Object.values(VARIANTS).map((variant) => `${variant.id}-`);

// Keeps this group's layers under the lantern layers whatever order they were
// added in (zoneLayerOrder.js).
function useZonesUnderLanterns(groupId) {
  const { current: mapRef } = useMap();
  useEffect(() => {
    const map = mapRef?.getMap?.();
    if (!map?.on) return undefined;
    const ownIds = zoneLayerIds(groupId);
    const isAppLayer = (layerId) => {
      const source = map.getLayer(layerId)?.source;
      return typeof source === 'string' && source !== 'composite' && !source.startsWith('mapbox');
    };
    const keepUnder = () => {
      try {
        const target = zoneGroupMoveTarget(map.style?.order, ownIds, ZONE_PREFIXES, isAppLayer);
        if (!target) return;
        ownIds.forEach((layerId) => {
          if (map.getLayer(layerId)) map.moveLayer(layerId, target);
        });
      } catch {
        // The style is between loads; the next styledata tries again.
      }
    };
    map.on('styledata', keepUnder);
    keepUnder();
    return () => map.off('styledata', keepUnder);
  }, [groupId, mapRef]);
}

function GroupZoneLayers({ kind = 'blackout', zones, isDarkMode, onSelect }) {
  const variant = VARIANTS[kind] || VARIANTS.blackout;
  const palette = isDarkMode ? variant.palette.dark : variant.palette.light;
  const showCard = useCardZoom();
  const id = variant.id;
  useZonesUnderLanterns(id);

  return (
    <>
      <CommittedGeoJsonSource id={`${id}-zone-source`} data={zones.zones} buffer={8}>
        <Layer
          id={`${id}-zone-fill`}
          type="fill"
          minzoom={ZONE_MIN_ZOOM}
          paint={{
            'fill-color': palette.fill,
            'fill-opacity': fadeIn(
              ZONE_MIN_ZOOM,
              ZONE_MIN_ZOOM + 1,
              palette.fillOpacity,
              palette.fillOpacity * 1.6,
            ),
          }}
        />
        <Layer
          id={`${id}-zone-glow`}
          type="line"
          minzoom={ZONE_MIN_ZOOM}
          layout={{ 'line-join': 'round' }}
          paint={{
            'line-color': palette.fill,
            'line-width': ['interpolate', ['linear'], ['zoom'], ZONE_MIN_ZOOM, 3, 16, 9, 19, 14],
            'line-blur': ['interpolate', ['linear'], ['zoom'], ZONE_MIN_ZOOM, 2, 16, 6, 19, 9],
            'line-opacity': fadeIn(
              ZONE_MIN_ZOOM,
              ZONE_MIN_ZOOM + 1,
              palette.glowOpacity,
              Math.min(1, palette.glowOpacity * 1.5),
            ),
          }}
        />
        <Layer
          id={`${id}-zone-outline`}
          type="line"
          minzoom={ZONE_MIN_ZOOM}
          layout={{ 'line-join': 'round', 'line-cap': 'round' }}
          paint={{
            'line-color': palette.line,
            'line-width': [
              'interpolate',
              ['linear'],
              ['zoom'],
              ZONE_MIN_ZOOM,
              ['case', isSelected, 1.8, 1.3],
              16,
              ['case', isSelected, 3.2, 2.4],
              19,
              ['case', isSelected, 4, 3.2],
            ],
            'line-dasharray': [2, 1.5],
            'line-opacity': fadeIn(ZONE_MIN_ZOOM, ZONE_MIN_ZOOM + 1, 0.95, 1),
          }}
        />
      </CommittedGeoJsonSource>

      {variant.showCells !== false && (
        <CommittedGeoJsonSource id={`${id}-zone-hex-source`} data={zones.hexes} buffer={0}>
          <Layer
            id={`${id}-zone-hex`}
            type="line"
            minzoom={HEX_MIN_ZOOM}
            paint={{
              'line-color': palette.line,
              'line-width': [
                'interpolate',
                ['linear'],
                ['zoom'],
                HEX_MIN_ZOOM,
                1.2,
                18,
                2,
                20,
                2.6,
              ],
              'line-opacity': fadeIn(HEX_MIN_ZOOM, HEX_MIN_ZOOM + 1, CELL_LINE_OPACITY, 1),
            }}
          />
        </CommittedGeoJsonSource>
      )}

      <CommittedGeoJsonSource id={`${id}-member-source`} data={zones.members} buffer={0}>
        <Layer
          id={`${id}-member-ring`}
          type="circle"
          minzoom={14}
          paint={{
            'circle-radius': MEMBER_RING_RADIUS,
            'circle-color': palette.fill,
            'circle-opacity': fadeIn(14, 14.8, 0.12, 0.2),
            'circle-stroke-color': palette.line,
            'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 14, 1, 18, 2, 22, 2.5],
            'circle-stroke-opacity': fadeIn(14, 14.8, 0.9, 1),
            'circle-pitch-alignment': 'map',
          }}
        />
      </CommittedGeoJsonSource>

      {/* Zoomed in, the outline alone marks a group: the cards naming each
          one covered the lanterns (user, 5 Nov). */}
      {!showCard &&
        zones.labels.map((label) => (
          <ZonePin key={label.id} label={label} onSelect={onSelect} variant={variant} />
        ))}
    </>
  );
}

export default memo(GroupZoneLayers);
