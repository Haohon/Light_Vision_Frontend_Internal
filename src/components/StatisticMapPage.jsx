/* eslint-disable react/prop-types */
/*
 * Test module (user, 17 Nov 2026): the Statistic page on a map. Last night's
 * lanterns in the middle, the Statistic page's Operation Visuals charts in a
 * panel either side. A chart row picks what the map shows; a bar, or an area
 * on the map, picks the area.
 *
 * The map can draw the same figure six ways, so the way to keep can be
 * chosen by looking at real data (Hexagons, 3D columns, Areas, Heatmap,
 * Bubbles, Lanterns).
 *
 * Data (statMapData.js): the whole of last night as the Statistic page judges
 * it -- the night report's per-lantern rows, the request Statistic's Lantern
 * Details make -- placed by the positions of the Historical night store.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MapGL, { Layer, NavigationControl, Popup, Source } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import { Boxes, CircleDot, Flame, Hexagon, Layers3, Map as AreaIcon, X } from 'lucide-react';
import { getHistoricalAreaState, getNightOperationSummary } from '../api/analytics';
import { queryKeys } from '../query/queryKeys';
import { fetchOptionalJsonAsset } from '../features/map/mapData';
import { MAPBOX_TOKEN, MAP_STYLES } from '../features/map/mapConstants';
import { decodeHistoricalPoints } from '../features/map/historicalStateDimensions';
import StatMapSectionChart from '../features/statmap/StatMapSectionChart';
import BlackoutLeaderboard from '../features/statmap/BlackoutLeaderboard';
import GroupZoneLayers from '../features/map/components/GroupZoneLayers';
import { buildMapCellZones } from '../features/map/blackoutZones';
import { CITY_ISSUE_HEX_RADIUS_M } from '../features/map/mapViewSettings';
import { clock, darkMinutes, howItEnded } from '../features/statistics/blackoutGroupText';
import {
  DEFAULT_METRIC,
  METRIC_BY_KEY,
  NIGHT_SECTIONS,
  allPointsGeoJson,
  areaBounds,
  areaChartRows,
  areaShapesGeoJson,
  buildAreaIndex,
  compactNightReport,
  groupBounds,
  groupLanterns,
  groupLanternsGeoJson,
  hexCellsGeoJson,
  matchingPointsGeoJson,
  metricTotal,
  nightRangeText,
  operatingPointsGeoJson,
  placeNightLanterns,
  placedKeyIndex,
  positionIndex,
  positionRequestParams,
  rankBlackoutGroups,
} from '../features/statmap/statMapData';

const MAP_MODES = [
  {
    id: 'hex',
    label: 'Hexagons',
    icon: Hexagon,
    hint: 'Each cell coloured by its share of lanterns',
  },
  { id: 'columns', label: '3D columns', icon: Boxes, hint: 'Column height = number of lanterns' },
  { id: 'areas', label: 'Areas', icon: AreaIcon, hint: 'Each parliament coloured by its share' },
  { id: 'heat', label: 'Heatmap', icon: Flame, hint: 'Where the lanterns gather' },
  {
    id: 'bubbles',
    label: 'Bubbles',
    icon: CircleDot,
    hint: 'Groups with a count; split as you zoom in',
  },
  { id: 'dots', label: 'Lanterns', icon: Layers3, hint: 'Every lantern; the picked ones lit up' },
];

const CITY_VIEW = { longitude: 101.6869, latitude: 3.139, zoom: 11.3, pitch: 0, bearing: 0 };
// A cell with lanterns but none picked is a visible grey, so "no lanterns"
// and "nothing wrong" never look alike; any share, however small, is in the
// figure's colour.
const SHARE_STOPS = [0, 0.02, 0.05, 0.1, 0.25];
const SHARE_OPACITY = [0.32, 0.48, 0.62, 0.78, 0.92];
const SHARE_LABELS = ['<2%', '2%', '5%', '10%', '25%+'];
const NEUTRAL = '#64748b';
const NEUTRAL_OPACITY = 0.22;
const LABEL_FONT = ['DIN Pro Bold', 'Arial Unicode MS Bold'];

// A picked blackout group (BlackoutLeaderboard): drawn as the Live Map draws
// one -- the violet outline and member rings (GroupZoneLayers), its lanterns
// that lost power in red -- on every lantern of the night by its operating
// state, the left panel's colours.
const GROUP_LOST = '#ef4444';
const GROUP_OTHER = '#c4b5fd';
const OPERATING_COLORS = {
  ON: METRIC_BY_KEY.operating_ON?.color || '#eab308',
  OFF: METRIC_BY_KEY.operating_OFF?.color || '#3b82f6',
  UNKNOWN: METRIC_BY_KEY.operating_UNKNOWN?.color || '#92400e',
};
const OPERATING_TEXT = {
  ON: 'ON last night',
  OFF: 'OFF all night',
  UNKNOWN: 'No reading all night',
};
const EMPTY_LIST = [];

const pitchFor = (mode) => (mode === 'columns' ? 55 : 0);
const formatCount = (value) => Number(value || 0).toLocaleString('en-US');
const formatShare = (share) =>
  `${(Number(share || 0) * 100).toFixed(share && share < 0.1 ? 1 : 0)}%`;

const hexToRgba = (hex, alpha) => {
  const value = String(hex || '#ffffff').replace('#', '');
  const int = parseInt(value.length === 3 ? value.replace(/./g, '$&$&') : value, 16);
  return `rgba(${(int >> 16) & 255}, ${(int >> 8) & 255}, ${int & 255}, ${alpha})`;
};

// Share -> opacity, the same steps for hexagons and areas; 0 is the faint
// neutral that still shows where lanterns stand.
const shareOpacity = [
  'case',
  ['==', ['get', 'count'], 0],
  NEUTRAL_OPACITY,
  [
    'step',
    ['get', 'share'],
    SHARE_OPACITY[0],
    ...SHARE_STOPS.slice(1).flatMap((stop, index) => [stop, SHARE_OPACITY[index + 1]]),
  ],
];
const shareFill = (color) => ['case', ['>', ['get', 'count'], 0], color, NEUTRAL];

// Last night's per-lantern verdicts: the Statistic page's own request for
// the latest stored night (no date: the API picks it, as Statistic's does),
// cut down to the map's fields as soon as it lands.
function useLastNightVerdicts() {
  return useQuery({
    queryKey: ['analytics', 'statmap', 'night-verdicts', 'latest'],
    queryFn: async ({ signal }) => compactNightReport(await getNightOperationSummary({ signal })),
    staleTime: 30 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    retry: 2,
  });
}

// Where that night's lanterns stood: the Historical night store's points
// for one hour of the same night, kept as identity -> position only.
function useNightPositions(operationDate) {
  const params = operationDate ? positionRequestParams(operationDate) : null;
  return useQuery({
    queryKey: ['analytics', 'statmap', 'night-positions', params],
    queryFn: async ({ signal }) => {
      const data = await getHistoricalAreaState({ ...params, signal });
      return positionIndex(decodeHistoricalPoints(data?.point_fields, data?.points));
    },
    enabled: Boolean(params),
    staleTime: 30 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    // A night not built yet takes minutes the first time; a timed-out
    // request asks again and joins the same build (as Historical does).
    retry: (failureCount) => failureCount < 10,
    retryDelay: 3000,
  });
}

function MapLegend({ mode, metric }) {
  if (!metric) return null;
  if (mode === 'hex' || mode === 'areas' || mode === 'columns') {
    return (
      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-300">
        <span>Share of lanterns</span>
        <span className="flex items-center gap-1">
          <span
            className="inline-block h-2.5 w-4 rounded-sm"
            style={{ backgroundColor: NEUTRAL, opacity: 0.5 }}
          />
          <span>none</span>
        </span>
        {SHARE_LABELS.map((label, index) => (
          <span key={label} className="flex items-center gap-1">
            <span
              className="inline-block h-2.5 w-4 rounded-sm"
              style={{ backgroundColor: metric.color, opacity: SHARE_OPACITY[index] }}
            />
            <span>{label}</span>
          </span>
        ))}
        {mode === 'columns' && <span className="ml-1">· height = number</span>}
      </div>
    );
  }
  const text = {
    heat: 'Brighter = more lanterns close together',
    bubbles: 'Bubble number = lanterns in it',
    dots: 'Grey = every lantern · colour = picked',
  }[mode];
  return (
    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-300">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: metric.color }} />
      {text}
    </div>
  );
}

function GroupLegend() {
  const swatch = (color, label, ring = false) => (
    <span className="flex items-center gap-1">
      <span
        className="inline-block h-2.5 w-2.5 rounded-full"
        style={
          ring
            ? { border: `2px dashed ${color}`, backgroundColor: 'transparent' }
            : { backgroundColor: color }
        }
      />
      {label}
    </span>
  );
  return (
    <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-semibold text-slate-300">
      {swatch('#a78bfa', 'Group outline', true)}
      {swatch(GROUP_LOST, 'Lost power')}
      {swatch(GROUP_OTHER, 'In the group, not counted as lost power')}
      {swatch(OPERATING_COLORS.ON, 'ON')}
      {swatch(OPERATING_COLORS.OFF, 'OFF')}
      {swatch(OPERATING_COLORS.UNKNOWN, 'No reading')}
    </div>
  );
}

function SidePanel({ side, title, children }) {
  return (
    <aside
      className={`pointer-events-auto absolute bottom-3 top-3 z-10 flex w-[340px] max-w-[calc(50vw-24px)] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220]/90 shadow-2xl backdrop-blur ${
        side === 'left' ? 'left-3' : 'right-3'
      }`}
    >
      <div className="border-b border-white/10 px-4 py-3">
        <div className="text-[15px] font-black text-white">{title}</div>
        <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
          Whole of last night · by area · press a row or a bar
        </div>
      </div>
      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-3">{children}</div>
    </aside>
  );
}

export default function StatisticMapPage() {
  const [metricKey, setMetricKey] = useState(DEFAULT_METRIC);
  const [mode, setMode] = useState('hex');
  const [selectedArea, setSelectedArea] = useState(null);
  const [hover, setHover] = useState(null);
  const [groupSort, setGroupSort] = useState('earliest');
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [boardCollapsed, setBoardCollapsed] = useState(false);
  const mapRef = useRef(null);

  const verdictsQuery = useLastNightVerdicts();
  const operationDate = verdictsQuery.data?.operationDate || null;
  const positionsQuery = useNightPositions(operationDate);
  const boundariesQuery = useQuery({
    queryKey: queryKeys.staticAssets.parliamentBoundaries,
    queryFn: () =>
      fetchOptionalJsonAsset([
        '/data/kuala-lumpur-parlimen.geojson',
        '/data/Kuala_Lumpur_parlimen.geojson',
      ]),
    staleTime: Infinity,
  });
  const boundaries = boundariesQuery.data || null;

  const areaIndex = useMemo(() => buildAreaIndex(boundaries), [boundaries]);
  const areaNames = useMemo(
    () => areaIndex.map((area) => area.name).sort((a, b) => a.localeCompare(b)),
    [areaIndex],
  );
  const placed = useMemo(
    () =>
      placeNightLanterns(
        verdictsQuery.data?.rows || [],
        positionsQuery.data || new globalThis.Map(),
        areaIndex,
      ),
    [verdictsQuery.data, positionsQuery.data, areaIndex],
  );
  const chartRows = useMemo(() => {
    const rows = areaChartRows(placed, areaNames);
    return rows.sort((a, b) => b.total - a.total);
  }, [placed, areaNames]);

  const metric = METRIC_BY_KEY[metricKey] || METRIC_BY_KEY[DEFAULT_METRIC];
  const shown = useMemo(
    () => (selectedArea ? placed.filter((item) => item.area === selectedArea) : placed),
    [placed, selectedArea],
  );
  const shownCount = useMemo(() => metricTotal(shown, metric), [shown, metric]);
  // Counted on the panels but not drawn: no position for them that night
  // (in the area open, or the city).
  const unplaced = useMemo(
    () => (positionsQuery.data ? shown.filter((item) => !item.position).length : 0),
    [shown, positionsQuery.data],
  );

  // Last night's blackout groups: the board, and the one picked on it.
  const nightGroups = verdictsQuery.data?.groups || EMPTY_LIST;
  const rankedGroups = useMemo(
    () => rankBlackoutGroups(nightGroups, groupSort),
    [nightGroups, groupSort],
  );
  const selectedGroup = useMemo(
    () => nightGroups.find((group) => group.id === selectedGroupId) || null,
    [nightGroups, selectedGroupId],
  );
  const keyIndex = useMemo(() => placedKeyIndex(placed), [placed]);
  const pickedLanterns = useMemo(
    () => (selectedGroup ? groupLanterns(selectedGroup, keyIndex) : EMPTY_LIST),
    [selectedGroup, keyIndex],
  );
  const pickedBounds = useMemo(
    () => (selectedGroup ? groupBounds(pickedLanterns, selectedGroup.center) : null),
    [selectedGroup, pickedLanterns],
  );
  const pickedUnplaced = useMemo(
    () => (positionsQuery.data ? pickedLanterns.filter((lantern) => !lantern.position).length : 0),
    [pickedLanterns, positionsQuery.data],
  );
  // The outline and rings, built exactly as the Live Map builds them.
  const groupZones = useMemo(() => {
    const groups = selectedGroup
      ? [
          {
            ...selectedGroup,
            count: selectedGroup.critical.length || selectedGroup.members.length,
            clock: clock(selectedGroup.started_at),
          },
        ]
      : [];
    const positions = new globalThis.Map(
      selectedGroup
        ? [[selectedGroup.id, pickedLanterns.map((lantern) => lantern.position).filter(Boolean)]]
        : [],
    );
    return buildMapCellZones(groups, positions, {
      radiusM: CITY_ISSUE_HEX_RADIUS_M,
      selectedId: selectedGroup?.id ?? null,
    });
  }, [selectedGroup, pickedLanterns]);
  const groupPoints = useMemo(
    () => (selectedGroup ? groupLanternsGeoJson(pickedLanterns) : null),
    [selectedGroup, pickedLanterns],
  );
  const groundPoints = useMemo(
    () => (selectedGroup ? operatingPointsGeoJson(placed) : null),
    [selectedGroup, placed],
  );
  // The area line lit: the area picked, or the picked group's.
  const litArea = selectedArea || (selectedGroup?.area ?? '');
  // Showing a group hides the figure views; the group's own drawing is the map.
  const figureMode = selectedGroup ? null : mode;

  // Smaller cells once one area is open.
  const hexRadius = selectedArea ? 110 : 250;
  const hexCells = useMemo(
    () =>
      figureMode === 'hex' || figureMode === 'columns'
        ? hexCellsGeoJson(shown, metric, hexRadius)
        : null,
    [figureMode, shown, metric, hexRadius],
  );
  const areaShapes = useMemo(
    () => (boundaries ? areaShapesGeoJson(boundaries, chartRows, metric.key) : null),
    [boundaries, chartRows, metric.key],
  );
  const matchingPoints = useMemo(
    () =>
      figureMode === 'heat' || figureMode === 'bubbles' || figureMode === 'dots'
        ? matchingPointsGeoJson(shown, metric)
        : null,
    [figureMode, shown, metric],
  );
  const contextPoints = useMemo(
    () => (figureMode === 'dots' ? allPointsGeoJson(shown) : null),
    [figureMode, shown],
  );

  // The camera: an area picked fills the view between the panels; none goes
  // back to the whole city. Switching the view only tilts (3D columns) or
  // flattens it, where it is, so views compare at the same place.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  useEffect(() => {
    const map = mapRef.current;
    if (!map) return;
    if (pickedBounds) {
      // Flat and close, clear of the side panels and the board.
      const wide = (map.getContainer?.()?.clientWidth || 0) >= 1400;
      map.fitBounds(pickedBounds, {
        padding: { top: 110, bottom: 130, left: wide ? 720 : 380, right: 380 },
        pitch: 0,
        bearing: 0,
        maxZoom: 17.2,
        duration: 1000,
      });
      return;
    }
    const pitch = pitchFor(modeRef.current);
    const bounds = selectedArea ? areaBounds(areaIndex, selectedArea) : null;
    if (bounds) {
      map.fitBounds(bounds, {
        padding: { top: 90, bottom: 110, left: 360, right: 360 },
        pitch,
        duration: 900,
      });
    } else {
      map.easeTo({ ...CITY_VIEW, pitch, duration: 900 });
    }
  }, [selectedArea, areaIndex, pickedBounds]);
  useEffect(() => {
    mapRef.current?.easeTo({ pitch: pitchFor(mode), duration: 700 });
  }, [mode]);

  // Any other pick leaves the group: the map goes back to the figures.
  const selectArea = useCallback((name) => {
    setSelectedGroupId(null);
    setSelectedArea((current) => (!name || current === name ? null : name));
  }, []);
  const selectMetric = useCallback((key) => {
    setSelectedGroupId(null);
    setMetricKey(key);
  }, []);
  const selectMode = useCallback((id) => {
    setSelectedGroupId(null);
    setMode(id);
  }, []);
  const selectGroup = useCallback((id) => {
    setHover(null);
    setSelectedGroupId((current) => (!id || current === id ? null : id));
  }, []);
  const frameGroup = useCallback(() => {
    if (pickedBounds)
      mapRef.current?.fitBounds(pickedBounds, { maxZoom: 17.2, duration: 700, padding: 120 });
  }, [pickedBounds]);

  const interactiveLayerIds = useMemo(() => {
    if (selectedGroup) return ['statmap-group-lanterns', 'statmap-ground'];
    const ids = ['statmap-area-hit'];
    if (mode === 'hex') ids.push('statmap-hex');
    if (mode === 'columns') ids.push('statmap-columns');
    return ids;
  }, [mode, selectedGroup]);

  const onMouseMove = useCallback(
    (event) => {
      if (selectedGroup) {
        // A lantern: its id and what the night says of it.
        const member = event.features?.find((item) => item.layer?.id === 'statmap-group-lanterns');
        const ground = event.features?.find((item) => item.layer?.id === 'statmap-ground');
        const target = member || ground;
        const canvas = event.target?.getCanvas?.();
        if (canvas) canvas.style.cursor = target ? 'pointer' : '';
        if (!target) {
          setHover(null);
          return;
        }
        const props = target.properties || {};
        const [lng, lat] = target.geometry?.coordinates || [event.lngLat.lng, event.lngLat.lat];
        const lost = props.critical === true || props.critical === 'true';
        setHover({
          lng,
          lat,
          title: props.id || 'Lantern',
          text: member
            ? lost
              ? `${selectedGroup.name} · lost power at ${props.cut || '—'}`
              : `${selectedGroup.name} · in the group, not counted as lost power`
            : OPERATING_TEXT[props.state] || OPERATING_TEXT.UNKNOWN,
        });
        return;
      }
      const feature = event.features?.find((item) => item.layer?.id !== 'statmap-area-hit');
      const areaFeature = event.features?.find((item) => item.layer?.id === 'statmap-area-hit');
      const target = feature || (mode === 'areas' ? areaFeature : null);
      const canvas = event.target?.getCanvas?.();
      if (canvas) canvas.style.cursor = areaFeature ? 'pointer' : '';
      if (!target) {
        setHover(null);
        return;
      }
      setHover({
        lng: event.lngLat.lng,
        lat: event.lngLat.lat,
        title: target.properties?.name || (selectedArea ? `${hexRadius} m cell` : '250 m cell'),
        count: Number(target.properties?.count || 0),
        total: Number(target.properties?.total || 0),
      });
    },
    [mode, selectedArea, hexRadius, selectedGroup],
  );

  const onClick = useCallback(
    (event) => {
      if (selectedGroup) return;
      const areaFeature = event.features?.find((item) => item.layer?.id === 'statmap-area-hit');
      if (areaFeature?.properties?.name) selectArea(areaFeature.properties.name);
    },
    [selectArea, selectedGroup],
  );

  const isLoading = verdictsQuery.isPending || boundariesQuery.isPending;
  const positionsLoading = Boolean(operationDate) && positionsQuery.isPending;
  const isSlow = positionsQuery.isFetching && positionsQuery.failureCount > 0;
  const hasError = verdictsQuery.isError || positionsQuery.isError;
  const sectionProps = {
    rows: chartRows,
    activeMetric: selectedGroup ? null : metric.key,
    onSelectMetric: selectMetric,
    selectedArea,
    onSelectArea: selectArea,
    loading: isLoading,
    blackoutGroups: verdictsQuery.data?.blackoutGroups || 0,
  };
  const [operatingSection, deviceSection, siteSection, assetSection] = NIGHT_SECTIONS;
  const activeMode = MAP_MODES.find((entry) => entry.id === mode);

  return (
    <div className="dark relative h-full w-full overflow-hidden bg-[#070d18]">
      <MapGL
        ref={mapRef}
        mapStyle={MAP_STYLES.base}
        mapboxAccessToken={MAPBOX_TOKEN}
        initialViewState={CITY_VIEW}
        style={{ position: 'absolute', inset: 0 }}
        minZoom={9}
        maxZoom={19}
        maxPitch={70}
        antialias={false}
        performanceMetricsCollection={false}
        renderWorldCopies={false}
        interactiveLayerIds={interactiveLayerIds}
        onMouseMove={onMouseMove}
        onMouseLeave={() => setHover(null)}
        onClick={onClick}
        attributionControl
      >
        <NavigationControl position="bottom-right" showCompass visualizePitch />

        {areaShapes && (
          <Source id="statmap-areas" type="geojson" data={areaShapes}>
            {/* Always mounted, so its place under the outlines never moves;
                seen only in the Areas view. */}
            <Layer
              id="statmap-area-fill"
              type="fill"
              paint={{
                'fill-color': shareFill(metric.color),
                'fill-opacity': figureMode === 'areas' ? shareOpacity : 0,
              }}
            />
            {/* Invisible: what a click or hover on an area hits, in every view. */}
            <Layer
              id="statmap-area-hit"
              type="fill"
              paint={{ 'fill-color': '#000000', 'fill-opacity': 0 }}
            />
            <Layer
              id="statmap-area-line"
              type="line"
              paint={{
                'line-color': ['case', ['==', ['get', 'name'], litArea], '#fbbf24', '#94a3b8'],
                'line-width': ['case', ['==', ['get', 'name'], litArea], 2.5, 1],
                'line-opacity': ['case', ['==', ['get', 'name'], litArea], 1, 0.4],
              }}
            />
            <Layer
              id="statmap-area-label"
              type="symbol"
              layout={{
                'text-field':
                  figureMode === 'areas'
                    ? ['concat', ['get', 'name'], '\n', ['to-string', ['get', 'count']]]
                    : ['get', 'name'],
                'text-font': LABEL_FONT,
                'text-size': figureMode === 'areas' ? 12 : 10,
                'text-allow-overlap': false,
              }}
              paint={{
                'text-color': '#e2e8f0',
                'text-halo-color': '#020617',
                'text-halo-width': 1.4,
                'text-opacity': figureMode === 'areas' ? 1 : 0.7,
              }}
            />
          </Source>
        )}

        {areaShapes && figureMode === 'hex' && hexCells && (
          <Source id="statmap-hex-src" type="geojson" data={hexCells}>
            <Layer
              id="statmap-hex"
              beforeId="statmap-area-line"
              type="fill"
              paint={{
                'fill-color': shareFill(metric.color),
                'fill-opacity': shareOpacity,
                'fill-outline-color': '#020617',
              }}
            />
          </Source>
        )}

        {areaShapes && figureMode === 'columns' && hexCells && (
          <Source id="statmap-columns-src" type="geojson" data={hexCells}>
            <Layer
              id="statmap-columns-base"
              beforeId="statmap-area-line"
              type="fill"
              paint={{ 'fill-color': NEUTRAL, 'fill-opacity': 0.18 }}
            />
            <Layer
              id="statmap-columns"
              beforeId="statmap-area-line"
              type="fill-extrusion"
              filter={['>', ['get', 'count'], 0]}
              paint={{
                'fill-extrusion-color': metric.color,
                'fill-extrusion-height': [
                  '*',
                  ['max', ['get', 'weight'], 0.04],
                  selectedArea ? 900 : 2200,
                ],
                'fill-extrusion-base': 0,
                'fill-extrusion-opacity': 0.88,
              }}
            />
          </Source>
        )}

        {areaShapes && figureMode === 'heat' && matchingPoints && (
          <Source id="statmap-heat-src" type="geojson" data={matchingPoints}>
            <Layer
              id="statmap-heat"
              beforeId="statmap-area-line"
              type="heatmap"
              paint={{
                'heatmap-radius': ['interpolate', ['linear'], ['zoom'], 10, 8, 13, 18, 16, 34],
                'heatmap-intensity': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 15, 1.6],
                'heatmap-opacity': 0.85,
                'heatmap-color': [
                  'interpolate',
                  ['linear'],
                  ['heatmap-density'],
                  0,
                  'rgba(0,0,0,0)',
                  0.15,
                  hexToRgba(metric.color, 0.35),
                  0.5,
                  hexToRgba(metric.color, 0.75),
                  0.85,
                  hexToRgba(metric.color, 1),
                  1,
                  '#fff7d6',
                ],
              }}
            />
          </Source>
        )}

        {areaShapes && figureMode === 'bubbles' && matchingPoints && (
          <Source
            id="statmap-bubble-src"
            type="geojson"
            data={matchingPoints}
            cluster
            clusterRadius={46}
            clusterMaxZoom={16}
          >
            <Layer
              id="statmap-bubbles"
              type="circle"
              filter={['has', 'point_count']}
              paint={{
                'circle-color': metric.color,
                'circle-opacity': 0.8,
                'circle-stroke-color': '#020617',
                'circle-stroke-width': 1.5,
                'circle-radius': ['step', ['get', 'point_count'], 12, 10, 16, 50, 22, 200, 30],
              }}
            />
            <Layer
              id="statmap-bubble-count"
              type="symbol"
              filter={['has', 'point_count']}
              layout={{
                'text-field': ['get', 'point_count_abbreviated'],
                'text-font': LABEL_FONT,
                'text-size': 11,
              }}
              paint={{ 'text-color': '#020617' }}
            />
            <Layer
              id="statmap-bubble-single"
              type="circle"
              filter={['!', ['has', 'point_count']]}
              paint={{
                'circle-color': metric.color,
                'circle-radius': 4,
                'circle-stroke-color': '#020617',
                'circle-stroke-width': 1,
              }}
            />
          </Source>
        )}

        {areaShapes && figureMode === 'dots' && contextPoints && (
          <Source id="statmap-context-src" type="geojson" data={contextPoints}>
            <Layer
              id="statmap-context"
              type="circle"
              paint={{
                'circle-color': '#64748b',
                'circle-opacity': 0.35,
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 0.6, 14, 1.8, 17, 3.5],
              }}
            />
          </Source>
        )}
        {areaShapes && figureMode === 'dots' && matchingPoints && (
          <Source id="statmap-dots-src" type="geojson" data={matchingPoints}>
            <Layer
              id="statmap-dots"
              type="circle"
              paint={{
                'circle-color': metric.color,
                'circle-opacity': 0.95,
                'circle-stroke-color': '#020617',
                'circle-stroke-width': 0.6,
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 1.8, 14, 3.5, 17, 6],
              }}
            />
          </Source>
        )}

        {/* Always mounted, so its layers keep their place under the lanterns
            (as on the Live Map); empty while no group is picked. */}
        <GroupZoneLayers kind="blackout" zones={groupZones} isDarkMode onSelect={frameGroup} />
        {groundPoints && (
          <Source id="statmap-ground-src" type="geojson" data={groundPoints}>
            <Layer
              id="statmap-ground"
              type="circle"
              minzoom={12}
              paint={{
                'circle-color': [
                  'match',
                  ['get', 'state'],
                  'ON',
                  OPERATING_COLORS.ON,
                  'OFF',
                  OPERATING_COLORS.OFF,
                  OPERATING_COLORS.UNKNOWN,
                ],
                'circle-opacity': 0.85,
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 1.4, 15, 3.2, 18, 6],
                'circle-stroke-color': '#020617',
                'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 12, 0, 15, 0.8],
              }}
            />
          </Source>
        )}
        {groupPoints && (
          <Source id="statmap-group-src" type="geojson" data={groupPoints}>
            <Layer
              id="statmap-group-lanterns"
              type="circle"
              paint={{
                'circle-color': ['case', ['get', 'critical'], GROUP_LOST, GROUP_OTHER],
                'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 15, 5, 18, 8.5],
                'circle-stroke-color': '#ffffff',
                'circle-stroke-width': ['interpolate', ['linear'], ['zoom'], 10, 1, 16, 1.6],
              }}
            />
            <Layer
              id="statmap-group-labels"
              type="symbol"
              minzoom={15.5}
              layout={{
                'text-field': ['get', 'id'],
                'text-font': LABEL_FONT,
                'text-size': 11,
                'text-offset': [0, 1.3],
                'text-anchor': 'top',
                'text-allow-overlap': false,
              }}
              paint={{
                'text-color': '#f8fafc',
                'text-halo-color': '#020617',
                'text-halo-width': 1.4,
              }}
            />
          </Source>
        )}

        {hover && (
          <Popup
            longitude={hover.lng}
            latitude={hover.lat}
            closeButton={false}
            closeOnClick={false}
            anchor="bottom"
            offset={10}
            className="statmap-popup"
          >
            <div className="text-[11px] font-semibold text-slate-800">
              <div className="font-black">{hover.title}</div>
              {hover.text ? (
                <div>{hover.text}</div>
              ) : (
                <div>
                  {metric.label}: <b>{formatCount(hover.count)}</b> of {formatCount(hover.total)}{' '}
                  lanterns ({formatShare(hover.total ? hover.count / hover.total : 0)})
                </div>
              )}
            </div>
          </Popup>
        )}
      </MapGL>

      <SidePanel side="left" title="Operating state & Device faults">
        <StatMapSectionChart section={operatingSection} {...sectionProps} />
        <StatMapSectionChart section={deviceSection} {...sectionProps} />
      </SidePanel>
      <SidePanel side="right" title="Site issues & Asset conditions">
        <StatMapSectionChart section={siteSection} {...sectionProps} />
        <StatMapSectionChart section={assetSection} {...sectionProps} />
      </SidePanel>

      <BlackoutLeaderboard
        groups={rankedGroups}
        total={nightGroups.length}
        sortKey={groupSort}
        onSort={setGroupSort}
        selectedId={selectedGroupId}
        onSelect={selectGroup}
        reportDate={operationDate}
        loading={isLoading}
        collapsed={boardCollapsed}
        onToggleCollapsed={() => setBoardCollapsed((value) => !value)}
      />

      {/* Top middle: which night and what the map shows. */}
      <div className="pointer-events-none absolute left-1/2 top-3 z-20 flex w-[min(560px,calc(100%-740px))] min-w-[300px] -translate-x-1/2 flex-col items-center gap-1.5">
        <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-2 rounded-full border border-white/10 bg-[#0b1220]/90 px-4 py-1.5 text-[12px] font-semibold text-slate-200 shadow-xl backdrop-blur">
          <span className="font-black text-amber-400">Last night</span>
          <span>{nightRangeText(operationDate) || '…'}</span>
          <span className="text-slate-400">· whole night, counted as on the Statistic page</span>
        </div>
        {selectedGroup && (
          <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-x-2 gap-y-0.5 rounded-2xl border border-violet-400/40 bg-[#0b1220]/95 px-3 py-1 text-[12px] text-slate-200 shadow-xl backdrop-blur">
            <span className="h-2.5 w-2.5 rounded-full bg-violet-400" />
            <span className="font-bold">Blackout group</span>
            <span className="font-black text-white">{selectedGroup.name}</span>
            <span className="text-slate-400">
              {formatCount(selectedGroup.critical.length)} lost power · from{' '}
              {clock(selectedGroup.started_at) || '—'}
              {darkMinutes(selectedGroup) !== null
                ? ` · ${darkMinutes(selectedGroup)} min dark`
                : ''}
              {' · '}
              {howItEnded(selectedGroup)}
            </span>
            <button
              type="button"
              onClick={() => selectGroup(null)}
              title="Back to the figures"
              className="grid h-5 w-5 place-items-center rounded-full text-slate-300 hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          </div>
        )}
        {selectedGroup && pickedUnplaced > 0 && (
          <div className="pointer-events-auto rounded-lg border border-white/10 bg-[#0b1220]/90 px-3 py-1 text-[11px] font-semibold text-slate-400">
            {formatCount(pickedUnplaced)} of its lanterns {pickedUnplaced === 1 ? 'has' : 'have'} no
            position, so {pickedUnplaced === 1 ? 'it is' : 'they are'} not drawn
          </div>
        )}
        <div
          className={`pointer-events-auto flex items-center gap-2 rounded-full border border-white/10 bg-[#0b1220]/90 px-3 py-1 text-[12px] text-slate-200 shadow-xl backdrop-blur ${
            selectedGroup ? 'hidden' : ''
          }`}
        >
          <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: metric.color }} />
          <span className="font-bold">{metric.label}</span>
          <span className="font-black text-white">{isLoading ? '—' : formatCount(shownCount)}</span>
          <span className="text-slate-400">
            {isLoading
              ? ''
              : `${formatShare(shown.length ? shownCount / shown.length : 0)} of ${formatCount(shown.length)} lanterns`}
            {/* Statistic counts this row in groups; the map shows their lanterns. */}
            {!isLoading && metric.countsGroups && !selectedArea
              ? ` · in ${formatCount(verdictsQuery.data?.blackoutGroups || 0)} ${verdictsQuery.data?.blackoutGroups === 1 ? 'group' : 'groups'}`
              : ''}
            {selectedArea ? ` · ${selectedArea}` : ' · all Kuala Lumpur'}
          </span>
          {selectedArea && (
            <button
              type="button"
              onClick={() => setSelectedArea(null)}
              title="Back to all Kuala Lumpur"
              className="grid h-5 w-5 place-items-center rounded-full text-slate-300 hover:bg-white/10"
            >
              <X className="h-3.5 w-3.5" aria-hidden="true" />
            </button>
          )}
        </div>
        {(isLoading || positionsLoading || hasError) && (
          <div
            role="status"
            className="pointer-events-auto rounded-lg border border-amber-400/30 bg-amber-400/10 px-3 py-1.5 text-[11px] font-semibold text-amber-200"
          >
            {hasError
              ? 'Last night could not be loaded. Reload the page to try again.'
              : isLoading
                ? 'Loading last night…'
                : isSlow
                  ? 'Placing the lanterns on the map. The first visit after a restart can take a few minutes.'
                  : 'Placing the lanterns on the map…'}
          </div>
        )}
        {!selectedGroup && !isLoading && !positionsLoading && unplaced > 0 && (
          <div className="pointer-events-auto rounded-lg border border-white/10 bg-[#0b1220]/90 px-3 py-1 text-[11px] font-semibold text-slate-400">
            {formatCount(unplaced)} {unplaced === 1 ? 'lantern has' : 'lanterns have'} no position,
            so {unplaced === 1 ? 'it is' : 'they are'} counted in the panels but not drawn
          </div>
        )}
      </div>

      {/* Bottom middle: the ways of drawing the map, to choose from. */}
      <div className="pointer-events-none absolute bottom-3 left-1/2 z-20 flex -translate-x-1/2 flex-col items-center gap-1.5">
        <div className="pointer-events-auto rounded-lg border border-white/10 bg-[#0b1220]/90 px-3 py-1.5 shadow-xl backdrop-blur">
          {selectedGroup ? <GroupLegend /> : <MapLegend mode={mode} metric={metric} />}
        </div>
        <div
          role="group"
          aria-label="How the map draws"
          className="pointer-events-auto flex overflow-hidden rounded-xl border border-white/10 bg-[#0b1220]/95 shadow-xl backdrop-blur"
        >
          {MAP_MODES.map((entry) => {
            const Icon = entry.icon;
            const isActive = entry.id === mode;
            return (
              <button
                key={entry.id}
                type="button"
                onClick={() => selectMode(entry.id)}
                aria-pressed={isActive && !selectedGroup}
                title={entry.hint}
                className={`flex items-center gap-1.5 px-3 py-2 text-[12px] font-bold transition-colors ${
                  isActive && !selectedGroup
                    ? 'bg-amber-400 text-slate-950'
                    : 'text-slate-300 hover:bg-white/5'
                }`}
              >
                <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                {entry.label}
              </button>
            );
          })}
        </div>
        <div className="text-[10px] font-semibold text-slate-400 [text-shadow:0_1px_2px_#000]">
          {selectedGroup
            ? 'Showing one blackout group · press a view to go back to the figures'
            : activeMode?.hint}
        </div>
      </div>
    </div>
  );
}
