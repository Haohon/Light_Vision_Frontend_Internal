/* eslint-disable react/prop-types */
import { memo, useEffect, useState } from 'react';
import { Layer, Marker, useMap } from 'react-map-gl/mapbox';
import { Clock, ZapOff } from 'lucide-react';
import CommittedGeoJsonSource from './CommittedGeoJsonSource';
import { zoneGroupMoveTarget, zoneLayerIds } from '../zoneLayerOrder';

/*
 * The outline round a group of lanterns on the Live and Historical maps: a
 * dashed line round each group's lanterns (blackoutZones.js), a faint hex
 * texture inside it, a ring round every member lantern, and a card naming the
 * group. Two kinds of group are drawn this way:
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
 * The card turns into a small pin below CARD_MIN_ZOOM, where an outline is
 * only a few pixels wide; the pin is what finds a group from the city view.
 */

const ZONE_MIN_ZOOM = 12;
const CARD_MIN_ZOOM = 14.6;
const CARD_ZOOM_MARGIN = 0.2;

const lanterns = (count) => (count === 1 ? ' lantern' : ' lanterns');

// Everything that differs between the two kinds. Tailwind classes are
// written out whole so the build finds them.
const VARIANTS = {
  blackout: {
    id: 'blackout',
    palette: {
      dark: {
        line: '#a78bfa',
        fill: '#8b5cf6',
        fillOpacity: 0.14,
        glowOpacity: 0.5,
        hexOpacity: 0.3,
      },
      light: {
        line: '#7c3aed',
        fill: '#8b5cf6',
        fillOpacity: 0.1,
        glowOpacity: 0.28,
        hexOpacity: 0.22,
      },
    },
    Icon: ZapOff,
    kicker: 'Blackout group',
    describe: (label) =>
      `Blackout group ${label.name}: ${label.count} lanterns lost power${label.clock ? ` at ${label.clock}` : ''}`,
    detail: (label) => (
      <>
        <span className="font-black tabular-nums text-white">{label.count}</span>
        {lanterns(label.count)} lost power
        {label.clock ? <span className="text-slate-400">{` · ${label.clock}`}</span> : null}
      </>
    ),
    card: 'shadow-[0_0_22px_rgba(139,92,246,0.42)] group-hover:border-violet-300 group-focus-visible:ring-violet-300',
    cardBorder: 'border-violet-400/55',
    cardSelected: 'border-violet-300 ring-1 ring-violet-300/60',
    iconBox: 'border-violet-400/40 bg-violet-500/20 text-violet-200',
    kickerText: 'text-violet-300',
    tailBorder: 'border-violet-400/55',
    tailSelected: 'border-violet-300',
    ping: 'bg-violet-500/35',
    pin: 'bg-violet-600 text-white shadow-[0_0_16px_rgba(139,92,246,0.65)]',
  },
  latePowerOn: {
    id: 'late-power-on',
    palette: {
      dark: {
        line: '#fbbf24',
        fill: '#f59e0b',
        fillOpacity: 0.12,
        glowOpacity: 0.45,
        hexOpacity: 0.28,
      },
      light: {
        line: '#d97706',
        fill: '#f59e0b',
        fillOpacity: 0.1,
        glowOpacity: 0.28,
        hexOpacity: 0.22,
      },
    },
    Icon: Clock,
    kicker: 'Late power ON',
    describe: (label) =>
      `Late power ON ${label.name}: ${label.count} lanterns, power came${label.clock ? ` at ${label.clock}` : ''}${label.lateMinutes !== null && label.lateMinutes !== undefined ? `, ${label.lateMinutes} minutes after the timetable switch-on` : ''}`,
    detail: (label) => (
      <>
        <span className="font-black tabular-nums text-white">{label.count}</span>
        {lanterns(label.count)}
        {label.clock ? ` · power ${label.clock}` : null}
        {label.lateMinutes !== null && label.lateMinutes !== undefined ? (
          <span className="text-amber-300">{` · ${label.lateMinutes} min late`}</span>
        ) : null}
      </>
    ),
    card: 'shadow-[0_0_22px_rgba(245,158,11,0.4)] group-hover:border-amber-300 group-focus-visible:ring-amber-300',
    cardBorder: 'border-amber-400/55',
    cardSelected: 'border-amber-300 ring-1 ring-amber-300/60',
    iconBox: 'border-amber-400/40 bg-amber-500/20 text-amber-200',
    kickerText: 'text-amber-300',
    tailBorder: 'border-amber-400/55',
    tailSelected: 'border-amber-300',
    ping: 'bg-amber-400/35',
    pin: 'bg-amber-500 text-slate-950 shadow-[0_0_16px_rgba(245,158,11,0.65)]',
  },
};

const isSelected = ['boolean', ['get', 'selected'], false];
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

const MEMBER_RING_RADIUS = [
  'interpolate',
  ['exponential', 1.5],
  ['zoom'],
  14,
  9,
  16,
  16,
  18,
  28,
  20,
  42,
  22,
  56,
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

function ZoneCard({ label, onSelect, variant }) {
  const selected = label.selected;
  const { Icon } = variant;
  return (
    <Marker
      longitude={label.top[0]}
      latitude={label.top[1]}
      anchor="bottom"
      offset={[0, -4]}
      style={{ zIndex: selected ? 3 : 2 }}
      onClick={(event) => {
        event.originalEvent?.stopPropagation();
        onSelect?.(label);
      }}
    >
      <button
        type="button"
        aria-label={variant.describe(label)}
        title={variant.describe(label)}
        className="group flex cursor-pointer flex-col items-center outline-none"
      >
        <span
          className={`flex max-w-[264px] items-center gap-2.5 rounded-xl border bg-slate-950/90 py-2 pl-2 pr-3 text-left backdrop-blur-md transition-colors group-focus-visible:ring-2 ${variant.card} ${
            selected ? variant.cardSelected : variant.cardBorder
          }`}
        >
          <span
            className={`grid h-8 w-8 shrink-0 place-items-center rounded-lg border ${variant.iconBox}`}
          >
            <Icon className="h-4 w-4" aria-hidden="true" />
          </span>
          <span className="min-w-0">
            <span
              className={`block text-[9px] font-black uppercase leading-3 tracking-[0.14em] ${variant.kickerText}`}
            >
              {variant.kicker}
            </span>
            <span className="block truncate text-[12px] font-black leading-4 text-white">
              {label.name}
            </span>
            <span className="block whitespace-nowrap text-[10px] font-semibold leading-4 text-slate-300">
              {variant.detail(label)}
            </span>
          </span>
        </span>
        <span
          aria-hidden="true"
          className={`-mt-[6px] h-3 w-3 rotate-45 border-b border-r bg-slate-950/90 ${selected ? variant.tailSelected : variant.tailBorder}`}
        />
      </button>
    </Marker>
  );
}

function ZonePin({ label, onSelect, variant }) {
  const { Icon } = variant;
  return (
    <Marker
      longitude={label.centre[0]}
      latitude={label.centre[1]}
      anchor="center"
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

      <CommittedGeoJsonSource id={`${id}-zone-hex-source`} data={zones.hexes} buffer={0}>
        <Layer
          id={`${id}-zone-hex`}
          type="line"
          minzoom={15.5}
          paint={{
            'line-color': palette.line,
            'line-width': ['interpolate', ['linear'], ['zoom'], 15.5, 0.5, 18, 1, 20, 1.4],
            'line-opacity': fadeIn(15.5, 16.5, palette.hexOpacity, palette.hexOpacity * 1.4),
          }}
        />
      </CommittedGeoJsonSource>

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

      {zones.labels.map((label) =>
        showCard ? (
          <ZoneCard key={label.id} label={label} onSelect={onSelect} variant={variant} />
        ) : (
          <ZonePin key={label.id} label={label} onSelect={onSelect} variant={variant} />
        ),
      )}
    </>
  );
}

export default memo(GroupZoneLayers);
