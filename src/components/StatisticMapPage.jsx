/* eslint-disable react/prop-types */
/*
 * Test module (user, 17 Nov 2026): the Statistic page on a map. Last night's
 * lanterns in the middle, the Statistic page's Operation Visuals charts in a
 * panel either side. A chart row picks what the map shows; a bar, or an area
 * on the map, picks the area.
 *
 * The map draws the same figure three ways: Hexagons, 3D columns, Lanterns
 * (user, 30 Nov 2026: Areas, Heatmap and Bubbles removed). The hexagons are
 * the live map's own cells -- CITY_ISSUE_HEX_RADIUS_M on getHexBin's grid --
 * so a cell here is the same ground as a cell there.
 *
 * Data (statMapData.js): the whole of last night as the Statistic page judges
 * it -- the night report's per-lantern rows, the request Statistic's Lantern
 * Details make -- placed by the positions of the Historical night store.
 *
 * Layout (user, 4 Dec 2026: "something like the image ... where the data
 * visualization clearly arrange and place properly"; the command-centre
 * mockup approved the same day): a command bar, then three columns --
 *   left    Operating state, the picked figure by area, Blackout groups
 *   centre  one tile per figure (picks what the map shows), the map in its
 *           own framed panel, the night's blackouts on a timeline and the
 *           site issues as a ring
 *   right   Key findings, Most Fault Lanterns, Asset conditions
 * Every panel is a CommandPanel; nothing floats over the map but its own
 * legend, views and readout.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import MapGL, { Layer, Marker, NavigationControl, Popup, Source } from 'react-map-gl/mapbox';
import 'mapbox-gl/dist/mapbox-gl.css';
import {
  Activity,
  BarChart3,
  Boxes,
  Clock3,
  Diamond,
  Hexagon,
  Layers3,
  Map as MapIcon,
  PieChart,
  Sparkles,
  X,
} from 'lucide-react';
import {
  getHistoricalAreaState,
  getNightOperationDates,
  getNightOperationSummary,
} from '../api/analytics';
import { readNightCache, savedNightFor, writeNightCache } from '../features/statmap/nightCache';
import { queryKeys } from '../query/queryKeys';
import { useUiStore } from '../store';
import useBasemapTheme from '../features/map/hooks/useBasemapTheme';
import { fetchOptionalJsonAsset } from '../features/map/mapData';
import { MAPBOX_TOKEN, MAP_STYLES } from '../features/map/mapConstants';
import { decodeHistoricalPoints } from '../features/map/historicalStateDimensions';
import AreaBreakdown from '../features/statmap/AreaBreakdown';
import AreaTag from '../features/statmap/AreaTag';
import useTagDeclutter from '../features/statmap/useTagDeclutter';
import CommandPanel, { PanelCorners } from '../features/statmap/CommandPanel';
import KeyFindings from '../features/statmap/KeyFindings';
import MetricMeters from '../features/statmap/MetricMeters';
import MetricTiles from '../features/statmap/MetricTiles';
import NightTimeline from '../features/statmap/NightTimeline';
import SiteIssuesMix from '../features/statmap/SiteIssuesMix';
import BlackoutLeaderboard from '../features/statmap/BlackoutLeaderboard';
import CrewLeaderboard from '../features/statmap/CrewLeaderboard';
import GroupZoneLayers from '../features/map/components/GroupZoneLayers';
import { buildMapCellZones } from '../features/map/blackoutZones';
import {
  AREA_FOCUS_ZOOM,
  CITY_ISSUE_HEX_RADIUS_M,
  FULL_MAP_LANTERN_ZOOM,
  PARLIAMENT_STEP_SETTLE_MS,
  isAtLanternPoleZoom,
  smoothCameraEasing,
} from '../features/map/mapViewSettings';
import { MAP_LEVEL, getLevelOrientation } from '../features/map/mapCameraFraming';
import { analyticLeftClick, analyticStepBack } from '../features/statmap/statMapSteps';
import useQuickRightClick from '../features/statmap/useQuickRightClick';
import { clock, darkMinutes, howItEnded } from '../features/statistics/blackoutGroupText';
import {
  DEFAULT_METRIC,
  METRICS,
  METRIC_BY_KEY,
  NIGHT_SECTIONS,
  allPointsGeoJson,
  areaBounds,
  areaChartRows,
  areaLabelPoints,
  areaShapesGeoJson,
  buildAreaIndex,
  compactNightReport,
  faultBreakdown,
  groupBounds,
  groupLanterns,
  groupLanternsGeoJson,
  hexCellsGeoJson,
  matchingPointsGeoJson,
  metricTotal,
  metricFigure,
  nightFindings,
  nightRangeText,
  operatingPointsGeoJson,
  placeNightLanterns,
  placedKeyIndex,
  positionIndex,
  positionRequestParams,
  rankBlackoutGroups,
  roadLanterns,
  roadLanternsGeoJson,
  shareText,
  shortLabel,
} from '../features/statmap/statMapData';

const MAP_MODES = [
  {
    id: 'hex',
    label: 'Hexagons',
    icon: Hexagon,
    hint: 'Each cell coloured by its share of lanterns',
  },
  { id: 'columns', label: '3D columns', icon: Boxes, hint: 'Column height = number of lanterns' },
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
// A picked road group (CrewLeaderboard): its faulty lanterns in red, the
// rest of the road in white, on the same ground.
const ROAD_FAULTY = '#ef4444';
// What the map's own lines and words are drawn in, per theme (user, 4 Dec
// 2026: light mode). The basemap itself follows the Live Map's palettes
// (useBasemapTheme); these are this page's layers over it.
const MAP_INK = {
  dark: {
    label: '#e2e8f0',
    halo: '#020617',
    outline: '#020617',
    // A hexagon's edge: half see-through, so a cell only a few pixels wide
    // at city zoom still shows its colour instead of its outline.
    cellEdge: 'rgba(2, 6, 23, 0.45)',
    roadOther: '#f1f5f9',
    roadOtherStroke: '#0f172a',
    lanternLabel: '#f8fafc',
    edge: '#67e8f9',
    edgeOpacity: 0.55,
    edgeGlow: '#22d3ee',
    glowOpacity: 0.28,
    clear: '#14b8a6',
  },
  light: {
    label: '#1e293b',
    halo: '#ffffff',
    outline: '#ffffff',
    cellEdge: 'rgba(255, 255, 255, 0.45)',
    roadOther: '#475569',
    roadOtherStroke: '#ffffff',
    lanternLabel: '#0f172a',
    edge: '#0e7490',
    edgeOpacity: 0.5,
    edgeGlow: '#06b6d4',
    glowOpacity: 0.16,
    clear: '#0d9488',
  },
};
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

/*
 * The map's modern design (user, 4 Dec 2026, from the Live Map proposal: "this
 * modern design ... put in to analytic page ... i mean the map"): a dimmed
 * satellite ground in the dark theme, each area tinted by its share of the
 * picked figure, a glowing edge round every area -- the busiest one's in the
 * figure's colour -- and its name with the count in a bubble.
 * With an area picked there is no tint and no edge at all, the street map's own
 * boundary lines included (user, 4 Dec 2026: "when user click a parliament,
 * dont show any border line and color inside"): only the figure on the streets.
 */
const SATELLITE_PAINT = {
  'raster-brightness-max': 0.36,
  'raster-saturation': -0.55,
  'raster-contrast': 0.12,
};
// A blue-black veil over the satellite, so the lights and tints read on it.
const SATELLITE_VEIL = {
  type: 'Feature',
  properties: {},
  geometry: {
    type: 'Polygon',
    coordinates: [
      [
        [100.5, 2.2],
        [102.9, 2.2],
        [102.9, 4.2],
        [100.5, 4.2],
        [100.5, 2.2],
      ],
    ],
  },
};
const AREA_TINT_OPACITY = [0.1, 0.14, 0.18, 0.23, 0.28];
const AREA_CLEAR_OPACITY = 0.06;
const AREA_TINT = [
  'case',
  ['==', ['get', 'count'], 0],
  AREA_CLEAR_OPACITY,
  [
    'step',
    ['get', 'share'],
    AREA_TINT_OPACITY[0],
    ...SHARE_STOPS.slice(1).flatMap((stop, index) => [stop, AREA_TINT_OPACITY[index + 1]]),
  ],
];
// The street map's own boundary lines (state and country), hidden with an
// area picked.
const isBasemapBoundary = (layer) => layer?.type === 'line' && /^admin-/.test(layer.id || '');
// The busiest area's edge glows in the figure's colour, the rest in the ink's.
const areaEdgeColor = (topArea, color, fallback) =>
  topArea ? ['case', ['==', ['get', 'name'], topArea], color, fallback] : fallback;

const pitchFor = (mode) => (mode === 'columns' ? 55 : 0);
const formatCount = (value) => Number(value || 0).toLocaleString('en-US');
const formatShare = (share) =>
  `${(Number(share || 0) * 100).toFixed(share && share < 0.1 ? 1 : 0)}%`;

// Share -> opacity for the hexagons; 0 is the faint neutral that still shows
// where lanterns stand.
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
// cut down to the map's fields as soon as it lands. `saved` is the same night
// kept in this browser (nightCache), shown while the fresh one is on its way.
function useLastNightVerdicts(saved = null) {
  return useQuery({
    queryKey: ['analytics', 'statmap', 'night-verdicts', 'latest'],
    // lanterns=map: the rows cut to the 11 fields the map reads, 7 MB instead of
    // 48 MB, kept built by the API (user, 7 Dec 2026: slow for a new visitor).
    // An API without it answers with the full rows, which read the same.
    queryFn: async ({ signal }) =>
      compactNightReport(await getNightOperationSummary({ lanterns: 'map', signal })),
    placeholderData: saved?.report,
    staleTime: 30 * 60 * 1000,
    gcTime: 10 * 60 * 1000,
    refetchOnWindowFocus: false,
    structuralSharing: false,
    retry: 2,
  });
}

// Where that night's lanterns stood: the Historical night store's points
// for one hour of the same night, kept as identity -> position only.
function useNightPositions(operationDate, saved = null) {
  const params = operationDate ? positionRequestParams(operationDate) : null;
  return useQuery({
    queryKey: ['analytics', 'statmap', 'night-positions', params],
    queryFn: async ({ signal }) => {
      const data = await getHistoricalAreaState({ ...params, signal });
      return positionIndex(decodeHistoricalPoints(data?.point_fields, data?.points));
    },
    placeholderData:
      saved && operationDate && saved.positionsDate === operationDate ? saved.positions : undefined,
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
  if (mode === 'hex' || mode === 'columns') {
    return (
      <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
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
  const text = mode === 'dots' ? 'Grey = every lantern · colour = picked' : '';
  return (
    <div className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
      <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: metric.color }} />
      {text}
    </div>
  );
}

function GroupLegend({ road = false, roadOther = MAP_INK.dark.roadOther }) {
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
    <div className="flex flex-wrap items-center gap-2.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
      {road ? (
        <>
          {swatch(ROAD_FAULTY, 'Faulty')}
          {swatch(roadOther, 'On this road, no fault')}
          <span className="text-slate-500">· other lanterns:</span>
        </>
      ) : (
        <>
          {swatch('#a78bfa', 'Group outline', true)}
          {swatch(GROUP_LOST, 'Lost power')}
          {swatch(GROUP_OTHER, 'In the group, not counted as lost power')}
        </>
      )}
      {swatch(OPERATING_COLORS.ON, 'ON')}
      {swatch(OPERATING_COLORS.OFF, 'OFF')}
      {swatch(OPERATING_COLORS.UNKNOWN, 'No reading')}
    </div>
  );
}

// The faint hexagon ground behind the panels, as in the approved mockup.
const HEX_GROUND_LIGHT =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='48'%3E%3Cpath d='M14 0h28l14 24-14 24H14L0 24z' fill='none' stroke='%23cbd5e1' stroke-width='1'/%3E%3C/svg%3E\")";
const HEX_GROUND =
  "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='56' height='48'%3E%3Cpath d='M14 0h28l14 24-14 24H14L0 24z' fill='none' stroke='%230e2a40' stroke-width='1'/%3E%3C/svg%3E\")";

export default function StatisticMapPage() {
  const [metricKey, setMetricKey] = useState(DEFAULT_METRIC);
  const [mode, setMode] = useState('hex');
  const [selectedArea, setSelectedArea] = useState(null);
  // Bumped to frame the current view again: a right click back to the area
  // it is already in.
  const [viewRequest, setViewRequest] = useState(0);
  const [hover, setHover] = useState(null);
  const [groupSort, setGroupSort] = useState('earliest');
  const [selectedGroupId, setSelectedGroupId] = useState(null);
  const [selectedRoadKey, setSelectedRoadKey] = useState(null);
  const mapRef = useRef(null);
  // The camera can only be moved once the map has loaded; the boundaries
  // usually arrive first, from the cache.
  const [mapReady, setMapReady] = useState(false);
  // The map stays out of sight until it wears the theme's colours (user,
  // 4 Dec 2026: "when i refresh ... in light mode, it will have second showing
  // dark in the map"). The basemap is one dark Mapbox style, repainted for the
  // light theme once it has loaded; before that it drew dark.
  const [basemapPainted, setBasemapPainted] = useState(false);
  const isDark = useUiStore((state) => state.theme) === 'dark';
  const ink = MAP_INK[isDark ? 'dark' : 'light'];
  // The basemap in the theme's colours, exactly as the Live Map paints it.
  const { applyBasemapStyleOverrides } = useBasemapTheme({
    isBasemapDark: isDark,
    isMapReady: mapReady,
    mapRef,
  });

  /*
   * Loading faster (user, 7 Dec 2026): the list of stored nights answers in
   * ~20 ms and names last night at once, so where its lanterns stood is asked
   * beside the night report instead of after it (the report takes 6-14 s);
   * and the night kept in this browser draws the page straight away on a
   * refresh or a return, while the fresh answer loads behind it.
   */
  const nightDatesQuery = useQuery({
    queryKey: ['analytics', 'statmap', 'night-dates'],
    queryFn: ({ signal }) => getNightOperationDates({ signal }),
    staleTime: 5 * 60 * 1000,
    refetchOnWindowFocus: false,
    retry: 1,
  });
  const latestNight = nightDatesQuery.data?.latest || null;
  const [savedNight, setSavedNight] = useState(null);
  useEffect(() => {
    let live = true;
    readNightCache().then((saved) => {
      if (live) setSavedNight(saved);
    });
    return () => {
      live = false;
    };
  }, []);
  // Only ever the latest stored night: never an older one standing in.
  const usableSaved = savedNightFor(savedNight, latestNight);
  const verdictsQuery = useLastNightVerdicts(usableSaved);
  const operationDate = verdictsQuery.data?.operationDate || null;
  // The report's own night once it is in; until then the latest stored one,
  // which is the night the report is for (the same key: no second request).
  const positionsQuery = useNightPositions(
    operationDate || latestNight || usableSaved?.report.operationDate,
    usableSaved,
  );
  // A fresh night and its positions, kept for next time once the page is idle.
  const freshReport = verdictsQuery.isPlaceholderData ? null : verdictsQuery.data;
  const freshPositions = positionsQuery.isPlaceholderData ? null : positionsQuery.data;
  useEffect(() => {
    if (!freshReport?.operationDate || !freshPositions) return undefined;
    const save = () =>
      writeNightCache({
        report: freshReport,
        positionsDate: freshReport.operationDate,
        positions: freshPositions,
      });
    if (typeof window.requestIdleCallback === 'function') {
      const id = window.requestIdleCallback(save, { timeout: 5000 });
      return () => window.cancelIdleCallback?.(id);
    }
    const id = window.setTimeout(save, 1500);
    return () => window.clearTimeout(id);
  }, [freshReport, freshPositions]);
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
  // Where to send a crew first: the board, and the road picked on it.
  const nightRoads = verdictsQuery.data?.roads || null;
  const selectedRoad = useMemo(
    () => nightRoads?.top.find((road) => road.key === selectedRoadKey) || null,
    [nightRoads, selectedRoadKey],
  );
  const pickedRoadLanterns = useMemo(
    () => (selectedRoad ? roadLanterns(placed, selectedRoad.key) : EMPTY_LIST),
    [selectedRoad, placed],
  );
  const roadBounds = useMemo(
    () => (selectedRoad ? groupBounds(pickedRoadLanterns, null) : null),
    [selectedRoad, pickedRoadLanterns],
  );
  const roadPoints = useMemo(
    () => (selectedRoad ? roadLanternsGeoJson(pickedRoadLanterns) : null),
    [selectedRoad, pickedRoadLanterns],
  );
  const roadUnplaced = useMemo(
    () =>
      positionsQuery.data ? pickedRoadLanterns.filter((lantern) => !lantern.position).length : 0,
    [pickedRoadLanterns, positionsQuery.data],
  );
  const roadDetail = useMemo(
    () =>
      faultBreakdown(pickedRoadLanterns)
        .map((item) => `${item.label} ${formatCount(item.count)}`)
        .join(' · '),
    [pickedRoadLanterns],
  );

  // Key findings (right column): a few sentences about the night.
  const findings = useMemo(
    () => nightFindings({ roads: nightRoads, groups: nightGroups, rows: chartRows }),
    [nightRoads, nightGroups, chartRows],
  );
  // A finding shows what it is about. Unlike a row, pressing it again keeps
  // it shown: it is a link, not a switch.
  const showFinding = useCallback((action) => {
    if (!action) return;
    setHover(null);
    if (action.type === 'road') {
      setSelectedGroupId(null);
      setSelectedRoadKey(action.key);
    } else if (action.type === 'group') {
      setSelectedRoadKey(null);
      setSelectedGroupId(action.id);
    } else if (action.type === 'area') {
      setSelectedGroupId(null);
      setSelectedRoadKey(null);
      setSelectedArea(action.name);
    }
  }, []);

  // A group or a road on the map instead of the figures.
  const picking = Boolean(selectedGroup || selectedRoad);
  const focusBounds = pickedBounds || roadBounds;
  const groundPoints = useMemo(
    () => (picking ? operatingPointsGeoJson(placed) : null),
    [picking, placed],
  );
  // Showing a group or a road hides the figure views; its own drawing is the map.
  const figureMode = picking ? null : mode;

  // The live map's cell size (user, 30 Nov 2026: "the hexatile radius shall
  // follow the live map's size"), city-wide and inside an area alike.
  const hexCells = useMemo(
    () =>
      figureMode === 'hex' || figureMode === 'columns'
        ? hexCellsGeoJson(shown, metric, CITY_ISSUE_HEX_RADIUS_M)
        : null,
    [figureMode, shown, metric],
  );
  const areaShapes = useMemo(
    () => (boundaries ? areaShapesGeoJson(boundaries, chartRows, metric.key) : null),
    [boundaries, chartRows, metric.key],
  );
  // Each area's name tag, with the figure's count there.
  const labelPoints = useMemo(() => areaLabelPoints(areaIndex), [areaIndex]);
  const areaCounts = useMemo(
    () => new globalThis.Map(chartRows.map((row) => [row.name, Number(row[metric.key] || 0)])),
    [chartRows, metric.key],
  );
  const topArea = useMemo(() => {
    let best = null;
    for (const [name, value] of areaCounts)
      if (value > 0 && (!best || value > best[1])) best = [name, value];
    return best ? best[0] : null;
  }, [areaCounts]);
  // With an area picked, the street map's own boundary lines go too.
  useEffect(() => {
    const map = mapRef.current?.getMap?.() || mapRef.current;
    if (!map?.getStyle || !mapReady) return;
    const visibility = selectedArea ? 'none' : 'visible';
    try {
      for (const layer of map.getStyle()?.layers || [])
        if (isBasemapBoundary(layer)) map.setLayoutProperty(layer.id, 'visibility', visibility);
    } catch {
      /* the style is being swapped; the next pick sets it again */
    }
  }, [selectedArea, mapReady, isDark]);

  // Tags that would cover one another give way to the bigger count.
  useTagDeclutter(
    mapRef,
    mapReady,
    `${metric.key}|${selectedArea || ''}|${picking}|${labelPoints.length}|${chartRows.length}`,
  );
  const matchingPoints = useMemo(
    () => (figureMode === 'dots' ? matchingPointsGeoJson(shown, metric) : null),
    [figureMode, shown, metric],
  );
  const contextPoints = useMemo(
    () => (figureMode === 'dots' ? allPointsGeoJson(shown) : null),
    [figureMode, shown],
  );

  // The camera: an area picked fills the map's box; none fits the whole
  // city in it. Switching the view only tilts (3D columns) or flattens it,
  // where it is, so views compare at the same place. Since 4 Dec 2026 the map
  // has a framed box of its own, so the margins only keep clear of its
  // readout (top) and its legend and views (bottom), not of side panels.
  const modeRef = useRef(mode);
  modeRef.current = mode;
  const cityBounds = useMemo(() => {
    if (!areaIndex.length) return null;
    const [west, south, east, north] = areaIndex.reduce(
      (box, area) => [
        Math.min(box[0], area.bbox[0]),
        Math.min(box[1], area.bbox[1]),
        Math.max(box[2], area.bbox[2]),
        Math.max(box[3], area.bbox[3]),
      ],
      [Infinity, Infinity, -Infinity, -Infinity],
    );
    return [
      [west, south],
      [east, north],
    ];
  }, [areaIndex]);
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
    // Margins in step with the box, so a small screen's map can still fit
    // the whole city: clear of the readout above and the legend below.
    const box = map.getContainer?.();
    const boxHeight = box?.clientHeight || 600;
    const boxWidth = box?.clientWidth || 900;
    const margin = (px, share, size) => Math.round(Math.min(px, size * share));
    if (focusBounds) {
      map.fitBounds(focusBounds, {
        padding: {
          top: margin(110, 0.22, boxHeight),
          bottom: margin(96, 0.2, boxHeight),
          left: margin(40, 0.06, boxWidth),
          right: margin(40, 0.06, boxWidth),
        },
        pitch: 0,
        bearing: 0,
        maxZoom: 17.2,
        duration: 1000,
      });
      return;
    }
    const pitch = pitchFor(modeRef.current);
    const bounds = selectedArea ? areaBounds(areaIndex, selectedArea) : cityBounds;
    if (bounds) {
      map.fitBounds(bounds, {
        padding: {
          top: margin(76, 0.16, boxHeight),
          bottom: margin(92, 0.18, boxHeight),
          left: margin(24, 0.04, boxWidth),
          right: margin(24, 0.04, boxWidth),
        },
        pitch,
        // Square again after the tilted near view (8 Dec 2026).
        bearing: 0,
        duration: 900,
      });
    } else {
      map.easeTo({ ...CITY_VIEW, pitch, duration: 900 });
    }
  }, [selectedArea, areaIndex, cityBounds, focusBounds, mapReady, viewRequest]);

  // The map's box changes size with the panels around it, not only with the
  // window, and the map only listens to the window.
  const mapBoxRef = useRef(null);
  useEffect(() => {
    const box = mapBoxRef.current;
    if (!box || typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(() => mapRef.current?.resize());
    observer.observe(box);
    return () => observer.disconnect();
  }, []);
  useEffect(() => {
    mapRef.current?.easeTo({ pitch: pitchFor(mode), duration: 700 });
  }, [mode]);

  // Any other pick leaves the group: the map goes back to the figures.
  const selectArea = useCallback((name) => {
    setSelectedGroupId(null);
    setSelectedRoadKey(null);
    setSelectedArea((current) => (!name || current === name ? null : name));
  }, []);
  const selectMetric = useCallback((key) => {
    setSelectedGroupId(null);
    setSelectedRoadKey(null);
    setMetricKey(key);
  }, []);
  const selectMode = useCallback((id) => {
    setSelectedGroupId(null);
    setSelectedRoadKey(null);
    setMode(id);
  }, []);
  // One group or one road at a time: picking one leaves the other.
  const selectGroup = useCallback((id) => {
    setHover(null);
    setSelectedRoadKey(null);
    setSelectedGroupId((current) => (!id || current === id ? null : id));
  }, []);
  const selectRoad = useCallback((key) => {
    setHover(null);
    setSelectedGroupId(null);
    setSelectedRoadKey((current) => (!key || current === key ? null : key));
  }, []);
  const frameGroup = useCallback(() => {
    if (pickedBounds)
      mapRef.current?.fitBounds(pickedBounds, { maxZoom: 17.2, duration: 700, padding: 60 });
  }, [pickedBounds]);

  const interactiveLayerIds = useMemo(() => {
    if (selectedGroup) return ['statmap-group-lanterns', 'statmap-ground'];
    if (selectedRoad) return ['statmap-road-lanterns', 'statmap-ground'];
    const ids = ['statmap-area-hit'];
    if (mode === 'hex') ids.push('statmap-hex');
    if (mode === 'columns') ids.push('statmap-columns');
    return ids;
  }, [mode, selectedGroup, selectedRoad]);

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
      if (selectedRoad) {
        // A lantern of the road: why it is faulty; any other: its night.
        const member = event.features?.find((item) => item.layer?.id === 'statmap-road-lanterns');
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
        const operating = OPERATING_TEXT[props.state] || OPERATING_TEXT.UNKNOWN;
        setHover({
          lng,
          lat,
          title: props.id || 'Lantern',
          text: member
            ? props.fault
              ? `${selectedRoad.name} · Faulty: ${props.fault}`
              : `${selectedRoad.name} · no fault · ${operating}`
            : operating,
        });
        return;
      }
      const target = event.features?.find((item) => item.layer?.id !== 'statmap-area-hit');
      const areaFeature = event.features?.find((item) => item.layer?.id === 'statmap-area-hit');
      const canvas = event.target?.getCanvas?.();
      if (canvas) canvas.style.cursor = areaFeature ? 'pointer' : '';
      if (!target) {
        setHover(null);
        return;
      }
      setHover({
        lng: event.lngLat.lng,
        lat: event.lngLat.lat,
        title: target.properties?.name || `${CITY_ISSUE_HEX_RADIUS_M} m cell`,
        count: Number(target.properties?.count || 0),
        total: Number(target.properties?.total || 0),
      });
    },
    [selectedGroup, selectedRoad],
  );

  /*
   * The Live map's click steps (8 Dec 2026, user: "for the analytic map, i
   * want the flow left and right click same with the live map module";
   * statMapSteps.js). Left: an area, then the lanterns at the spot clicked.
   * Right: one step back, near view -> the area -> the city.
   */
  const flyNear = useCallback((lngLat) => {
    const map = mapRef.current;
    if (!map?.flyTo || !lngLat) return;
    setHover(null);
    map.flyTo({
      center: [lngLat.lng, lngLat.lat],
      zoom: AREA_FOCUS_ZOOM,
      ...getLevelOrientation(MAP_LEVEL.AREA),
      duration: 900,
      easing: smoothCameraEasing,
      essential: true,
    });
  }, []);
  const onClick = useCallback(
    (event) => {
      const areaFeature = event.features?.find((item) => item.layer?.id === 'statmap-area-hit');
      const step = analyticLeftClick({
        area: selectedArea,
        clickedArea: areaFeature?.properties?.name || null,
        atNearZoom: isAtLanternPoleZoom(event.target),
        picking,
      });
      if (step === 'area') selectArea(areaFeature.properties.name);
      else if (step === 'near') flyNear(event.lngLat);
    },
    [flyNear, picking, selectArea, selectedArea],
  );
  // A right click: back to the area's view, or from there to the city. A
  // second right click while the camera is still flying back goes on to the
  // city, as on the Live map.
  const areaStepAtRef = useRef(0);
  const stepBack = useCallback(() => {
    const zoom = mapRef.current?.getZoom?.();
    const step = analyticStepBack({
      area: selectedArea,
      deeper: picking || (Number.isFinite(zoom) && zoom >= FULL_MAP_LANTERN_ZOOM),
      stillFlying: performance.now() - areaStepAtRef.current < PARLIAMENT_STEP_SETTLE_MS,
    });
    areaStepAtRef.current = step === 'area' ? performance.now() : 0;
    setHover(null);
    setSelectedGroupId(null);
    setSelectedRoadKey(null);
    if (step === 'city') setSelectedArea(null);
    setViewRequest((count) => count + 1);
  }, [picking, selectedArea]);
  const rightClick = useQuickRightClick(stepBack);

  const isLoading = verdictsQuery.isPending || boundariesQuery.isPending;
  const positionsLoading = Boolean(operationDate) && positionsQuery.isPending;
  const isSlow = positionsQuery.isFetching && positionsQuery.failureCount > 0;
  const hasError = verdictsQuery.isError || positionsQuery.isError;
  const blackoutGroupCount = verdictsQuery.data?.blackoutGroups || 0;
  const [operatingSection, , , assetSection] = NIGHT_SECTIONS;
  const activeMetric = picking ? null : metric.key;
  const totalLanterns = chartRows.reduce((sum, row) => sum + row.total, 0);
  const metricLanterns = metricFigure(metric, chartRows, blackoutGroupCount).lanterns;
  const nightText = nightRangeText(operationDate);
  const statusText = hasError
    ? 'Last night could not be loaded. Reload the page to try again.'
    : isLoading
      ? 'Loading last night…'
      : positionsLoading
        ? isSlow
          ? 'Placing the lanterns on the map. The first visit after a restart can take a few minutes.'
          : 'Placing the lanterns on the map…'
        : null;

  return (
    <div className="relative flex h-full w-full flex-col overflow-hidden bg-slate-100 text-slate-700 [--cc-surface:255_255_255] dark:bg-[#03070f] dark:text-slate-300 dark:[--cc-surface:6_16_29]">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 opacity-40"
        style={{ backgroundImage: isDark ? HEX_GROUND : HEX_GROUND_LIGHT }}
      />
      <div
        aria-hidden="true"
        className="pointer-events-none absolute inset-x-0 top-0 hidden h-64 bg-[radial-gradient(ellipse_at_50%_0%,rgba(14,116,144,0.18),transparent_70%)] dark:block"
      />

      {/* Command bar: which night, and whether it has loaded. */}
      <div className="relative flex min-h-10 shrink-0 flex-wrap items-center gap-x-4 gap-y-1 border-b border-slate-200 bg-gradient-to-r from-sky-100/80 to-transparent dark:border-sky-900/50 dark:from-sky-950/40 px-4 py-1.5">
        <h1 className="text-[13px] font-extrabold uppercase tracking-[0.12em] text-slate-800 dark:text-slate-100">
          Night operations centre
          <span className="ml-2 font-semibold text-sky-600 dark:text-sky-400">| Analytic</span>
        </h1>
        <span className="rounded-full border border-sky-500/30 bg-white px-3 py-0.5 text-[11px] text-slate-700 dark:border-sky-400/25 dark:bg-sky-950/50 dark:text-sky-100">
          <b className="font-bold text-amber-600 dark:text-amber-400">Last night</b>{' '}
          {nightText || '…'} · whole night, counted as on the Statistic page
        </span>
        <span
          role="status"
          className={`ml-auto flex items-center gap-2 text-[11px] ${hasError ? 'text-red-600 dark:text-red-300' : 'text-slate-500 dark:text-slate-400'}`}
        >
          <span
            aria-hidden="true"
            className={`h-2 w-2 rounded-full ${
              hasError
                ? 'bg-red-500'
                : statusText
                  ? 'animate-pulse bg-amber-400'
                  : 'bg-emerald-500 shadow-[0_0_8px_#22c55e]'
            }`}
          />
          {statusText ||
            `${formatCount(totalLanterns)} lanterns · ${areaNames.length} areas${
              unplaced > 0 && !selectedArea ? ` · ${formatCount(unplaced)} without a position` : ''
            }`}
        </span>
      </div>

      <div className="relative grid min-h-0 flex-1 grid-cols-1 gap-2.5 overflow-y-auto p-2.5 lg:grid-cols-[296px_minmax(0,1fr)_320px] lg:overflow-hidden xl:grid-cols-[318px_minmax(0,1fr)_344px] 2xl:grid-cols-[350px_minmax(0,1fr)_384px]">
        {/* LEFT: the lanterns of the night, and the picked figure by area. */}
        <div className="flex min-h-0 flex-col gap-2.5 lg:overflow-y-auto">
          <CommandPanel
            title="Operating state"
            icon={Activity}
            meta={isLoading ? '…' : `${formatCount(totalLanterns)} lanterns`}
            className="shrink-0"
          >
            <MetricMeters
              metrics={operatingSection.rows}
              rows={chartRows}
              activeKey={activeMetric}
              onSelect={selectMetric}
              loading={isLoading}
            />
          </CommandPanel>
          <CommandPanel
            title={`${shortLabel(metric)} by area`}
            icon={BarChart3}
            meta={
              isLoading
                ? '…'
                : metric.countsGroups
                  ? `${formatCount(metricLanterns)} lanterns`
                  : `${formatCount(metricLanterns)} · ${shareText(totalLanterns ? metricLanterns / totalLanterns : 0)}`
            }
            className="shrink-0"
          >
            <AreaBreakdown
              rows={chartRows}
              metric={metric}
              selectedArea={selectedArea}
              onSelectArea={selectArea}
              loading={isLoading}
            />
          </CommandPanel>
          <BlackoutLeaderboard
            className="min-h-[230px] flex-1"
            groups={rankedGroups}
            total={nightGroups.length}
            sortKey={groupSort}
            onSort={setGroupSort}
            selectedId={selectedGroupId}
            onSelect={selectGroup}
            reportDate={operationDate}
            loading={isLoading}
          />
        </div>

        {/* CENTRE: what the map shows, the map, and the night in time. */}
        <div className="flex min-h-0 flex-col gap-2.5 lg:overflow-y-auto">
          <MetricTiles
            metrics={METRICS}
            rows={chartRows}
            blackoutGroups={blackoutGroupCount}
            activeKey={activeMetric}
            onSelect={selectMetric}
            loading={isLoading}
          />

          <CommandPanel
            title="Last night map"
            icon={MapIcon}
            meta={nightText ? `${nightText} · whole night` : null}
            className="min-h-[340px] flex-1"
            bodyClassName="flex p-2"
          >
            <div
              ref={mapBoxRef}
              className="relative min-h-0 flex-1 overflow-hidden rounded border border-slate-200 bg-slate-200 dark:border-sky-400/10 dark:bg-[#060d19]"
              onPointerDown={rightClick.onPointerDown}
              onContextMenu={rightClick.onContextMenu}
            >
              <MapGL
                ref={mapRef}
                mapStyle={MAP_STYLES.base}
                mapboxAccessToken={MAPBOX_TOKEN}
                initialViewState={CITY_VIEW}
                style={{
                  position: 'absolute',
                  inset: 0,
                  opacity: basemapPainted ? 1 : 0,
                  transition: 'opacity 250ms ease-out',
                }}
                minZoom={9}
                maxZoom={20}
                maxPitch={70}
                antialias={false}
                performanceMetricsCollection={false}
                renderWorldCopies={false}
                interactiveLayerIds={interactiveLayerIds}
                onMouseMove={onMouseMove}
                onMouseLeave={() => setHover(null)}
                onClick={onClick}
                onLoad={(event) => {
                  applyBasemapStyleOverrides(event.target);
                  setMapReady(true);
                  // Shown from the first frame drawn in the theme's colours.
                  window.requestAnimationFrame(() =>
                    window.requestAnimationFrame(() => setBasemapPainted(true)),
                  );
                }}
                attributionControl
              >
                <NavigationControl position="top-right" showCompass visualizePitch />

                {areaShapes && (
                  <Source id="statmap-areas" type="geojson" data={areaShapes}>
                    {/* Invisible: what a click or hover on an area hits, in every view. */}
                    <Layer
                      id="statmap-area-hit"
                      type="fill"
                      paint={{ 'fill-color': '#000000', 'fill-opacity': 0 }}
                    />
                    <Layer
                      id="statmap-area-tint"
                      type="fill"
                      layout={{ visibility: selectedArea ? 'none' : 'visible' }}
                      paint={{
                        'fill-color': [
                          'case',
                          ['>', ['get', 'count'], 0],
                          metric.color,
                          metric.section === 'operating' ? NEUTRAL : ink.clear,
                        ],
                        'fill-opacity': AREA_TINT,
                      }}
                    />
                    <Layer
                      id="statmap-area-glow"
                      type="line"
                      layout={{ visibility: selectedArea ? 'none' : 'visible' }}
                      paint={{
                        'line-color': areaEdgeColor(topArea, metric.color, ink.edgeGlow),
                        'line-width': 7,
                        'line-blur': 6,
                        'line-opacity': ink.glowOpacity,
                      }}
                    />
                    <Layer
                      id="statmap-area-edge"
                      type="line"
                      layout={{ visibility: selectedArea ? 'none' : 'visible' }}
                      paint={{
                        'line-color': areaEdgeColor(topArea, metric.color, ink.edge),
                        'line-width': 1.1,
                        'line-opacity': ink.edgeOpacity,
                      }}
                    />
                  </Source>
                )}
                {/* Dark theme: a dimmed satellite ground under the areas, as in
                    the design; mounted after them so it can sit just below. */}
                {isDark && areaShapes && (
                  <Source
                    id="statmap-satellite-src"
                    type="raster"
                    url="mapbox://mapbox.satellite"
                    tileSize={256}
                  >
                    <Layer
                      id="statmap-satellite"
                      type="raster"
                      beforeId="statmap-area-hit"
                      paint={SATELLITE_PAINT}
                    />
                  </Source>
                )}
                {isDark && areaShapes && (
                  <Source id="statmap-satellite-veil-src" type="geojson" data={SATELLITE_VEIL}>
                    <Layer
                      id="statmap-satellite-veil"
                      type="fill"
                      beforeId="statmap-area-hit"
                      paint={{ 'fill-color': '#04121d', 'fill-opacity': 0.42 }}
                    />
                  </Source>
                )}

                {areaShapes && figureMode === 'hex' && hexCells && (
                  <Source id="statmap-hex-src" type="geojson" data={hexCells}>
                    <Layer
                      id="statmap-hex"
                      beforeId="statmap-area-glow"
                      type="fill"
                      paint={{
                        'fill-color': shareFill(metric.color),
                        'fill-opacity': shareOpacity,
                        'fill-outline-color': ink.cellEdge,
                      }}
                    />
                  </Source>
                )}

                {areaShapes && figureMode === 'columns' && hexCells && (
                  <Source id="statmap-columns-src" type="geojson" data={hexCells}>
                    <Layer
                      id="statmap-columns-base"
                      type="fill"
                      paint={{ 'fill-color': NEUTRAL, 'fill-opacity': 0.18 }}
                    />
                    <Layer
                      id="statmap-columns"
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

                {areaShapes && figureMode === 'dots' && contextPoints && (
                  <Source id="statmap-context-src" type="geojson" data={contextPoints}>
                    <Layer
                      id="statmap-context"
                      type="circle"
                      paint={{
                        'circle-color': '#64748b',
                        'circle-opacity': 0.35,
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          0.6,
                          14,
                          1.8,
                          17,
                          3.5,
                        ],
                      }}
                    />
                  </Source>
                )}
                {areaShapes && figureMode === 'dots' && matchingPoints && (
                  <Source id="statmap-dots-src" type="geojson" data={matchingPoints}>
                    <Layer
                      id="statmap-dots-glow"
                      type="circle"
                      paint={{
                        'circle-color': metric.color,
                        'circle-opacity': 0.3,
                        'circle-blur': 0.85,
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          4.5,
                          14,
                          9,
                          17,
                          15,
                        ],
                      }}
                    />
                    <Layer
                      id="statmap-dots"
                      type="circle"
                      paint={{
                        'circle-color': metric.color,
                        'circle-opacity': 0.95,
                        'circle-stroke-color': ink.outline,
                        'circle-stroke-width': 0.6,
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          1.8,
                          14,
                          3.5,
                          17,
                          6,
                        ],
                      }}
                    />
                  </Source>
                )}

                {/* Each area's name with the figure's count; hidden while a group or
                    a road is shown, whose own drawing is the map then, and until
                    the night has loaded -- every area read "none" (a tick) before. */}
                {!picking &&
                  !isLoading &&
                  labelPoints.map((point) => (
                    <Marker
                      key={point.name}
                      longitude={point.longitude}
                      latitude={point.latitude}
                      anchor="center"
                    >
                      <AreaTag
                        name={point.name}
                        value={areaCounts.get(point.name) || 0}
                        color={metric.color}
                        clearWhenZero={metric.section !== 'operating'}
                        dimmed={Boolean(selectedArea) && selectedArea !== point.name}
                        active={selectedArea === point.name}
                        onSelect={(event) => {
                          event.stopPropagation();
                          selectArea(point.name);
                        }}
                      />
                    </Marker>
                  ))}

                {/* Always mounted, so its layers keep their place under the lanterns
            (as on the Live Map); empty while no group is picked. */}
                <GroupZoneLayers
                  kind="blackout"
                  zones={groupZones}
                  isDarkMode
                  onSelect={frameGroup}
                />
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
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          12,
                          1.4,
                          15,
                          3.2,
                          18,
                          6,
                        ],
                        'circle-stroke-color': ink.outline,
                        'circle-stroke-width': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          12,
                          0,
                          15,
                          0.8,
                        ],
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
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          3,
                          15,
                          5,
                          18,
                          8.5,
                        ],
                        'circle-stroke-color': '#ffffff',
                        'circle-stroke-width': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          1,
                          16,
                          1.6,
                        ],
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
                        'text-color': ink.lanternLabel,
                        'text-halo-color': ink.halo,
                        'text-halo-width': 1.4,
                      }}
                    />
                  </Source>
                )}

                {roadPoints && (
                  <Source id="statmap-road-src" type="geojson" data={roadPoints}>
                    <Layer
                      id="statmap-road-lanterns"
                      type="circle"
                      paint={{
                        'circle-color': ['case', ['get', 'faulty'], ROAD_FAULTY, ink.roadOther],
                        'circle-radius': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          ['case', ['get', 'faulty'], 3, 2],
                          15,
                          ['case', ['get', 'faulty'], 5, 3.5],
                          18,
                          ['case', ['get', 'faulty'], 8.5, 6],
                        ],
                        'circle-stroke-color': [
                          'case',
                          ['get', 'faulty'],
                          '#ffffff',
                          ink.roadOtherStroke,
                        ],
                        'circle-stroke-width': [
                          'interpolate',
                          ['linear'],
                          ['zoom'],
                          10,
                          1,
                          16,
                          1.6,
                        ],
                      }}
                      // Faulty lanterns drawn over their neighbours.
                      layout={{ 'circle-sort-key': ['case', ['get', 'faulty'], 1, 0] }}
                    />
                    <Layer
                      id="statmap-road-labels"
                      type="symbol"
                      minzoom={15.5}
                      filter={['get', 'faulty']}
                      layout={{
                        'text-field': ['get', 'id'],
                        'text-font': LABEL_FONT,
                        'text-size': 11,
                        'text-offset': [0, 1.3],
                        'text-anchor': 'top',
                        'text-allow-overlap': false,
                      }}
                      paint={{
                        'text-color': ink.lanternLabel,
                        'text-halo-color': ink.halo,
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
                          {metric.label}: <b>{formatCount(hover.count)}</b> of{' '}
                          {formatCount(hover.total)} lanterns (
                          {formatShare(hover.total ? hover.count / hover.total : 0)})
                        </div>
                      )}
                    </div>
                  </Popup>
                )}
              </MapGL>

              {/* Top left: what the map shows, or the group / road picked. */}
              <div className="pointer-events-none absolute left-2.5 top-2.5 z-10 flex max-w-[calc(100%-70px)] flex-col items-start gap-1.5">
                {selectedGroup ? (
                  <div className="pointer-events-auto flex max-w-full items-start gap-2 rounded-md border border-violet-400/50 bg-white/95 dark:bg-[#02060e]/90 px-2.5 py-1.5 text-[11.5px] text-slate-700 shadow-xl backdrop-blur dark:text-slate-200">
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-violet-400" />
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-violet-700 dark:text-violet-300">
                        Blackout group
                      </span>
                      <span className="block font-black text-slate-900 dark:text-white">
                        {selectedGroup.name}
                      </span>
                      <span className="block text-slate-500 dark:text-slate-400">
                        {formatCount(selectedGroup.critical.length)} lost power · from{' '}
                        {clock(selectedGroup.started_at) || '—'}
                        {darkMinutes(selectedGroup) !== null
                          ? ` · ${darkMinutes(selectedGroup)} min dark`
                          : ''}
                        {' · '}
                        {howItEnded(selectedGroup)}
                      </span>
                      {pickedUnplaced > 0 && (
                        <span className="block text-[10.5px] text-slate-500">
                          {formatCount(pickedUnplaced)} of its lanterns{' '}
                          {pickedUnplaced === 1 ? 'has' : 'have'} no position, so{' '}
                          {pickedUnplaced === 1 ? 'it is' : 'they are'} not drawn
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectGroup(null)}
                      title="Back to the figures"
                      className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : selectedRoad ? (
                  <div className="pointer-events-auto flex max-w-full items-start gap-2 rounded-md border border-rose-400/50 bg-white/95 dark:bg-[#02060e]/90 px-2.5 py-1.5 text-[11.5px] text-slate-700 shadow-xl backdrop-blur dark:text-slate-200">
                    <span className="mt-1 h-2.5 w-2.5 shrink-0 rounded-full bg-rose-500" />
                    <span className="min-w-0">
                      <span className="block text-[10px] font-bold uppercase tracking-[0.1em] text-rose-700 dark:text-rose-300">
                        Road group
                      </span>
                      <span className="block font-black text-slate-900 dark:text-white">
                        {selectedRoad.name}
                      </span>
                      <span className="block text-slate-500 dark:text-slate-400">
                        {formatCount(selectedRoad.faulted)} faulty of{' '}
                        {formatCount(selectedRoad.total)} lanterns
                        {selectedRoad.parliament
                          ? ` · ${String(selectedRoad.parliament).replace(/^parlimen\s+/i, '')}`
                          : ''}
                      </span>
                      {roadDetail && (
                        <span className="block text-rose-700 dark:text-rose-200">{roadDetail}</span>
                      )}
                      {roadUnplaced > 0 && (
                        <span className="block text-[10.5px] text-slate-500">
                          {formatCount(roadUnplaced)} of its lanterns{' '}
                          {roadUnplaced === 1 ? 'has' : 'have'} no position, so{' '}
                          {roadUnplaced === 1 ? 'it is' : 'they are'} not drawn
                        </span>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => selectRoad(null)}
                      title="Back to the figures"
                      className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  </div>
                ) : (
                  <div
                    className="pointer-events-auto flex items-start gap-2 rounded-md border bg-white/90 px-2.5 py-1.5 shadow-xl backdrop-blur dark:bg-[#02060e]/85"
                    style={{ borderColor: `${metric.color}88` }}
                  >
                    <span className="min-w-0">
                      <span className="flex items-baseline gap-2">
                        <span
                          className="text-[10px] font-bold uppercase tracking-[0.1em]"
                          style={{
                            color: isDark && metric.color === '#7f1d1d' ? '#fca5a5' : metric.color,
                          }}
                        >
                          {metric.label}
                        </span>
                        <span className="text-[18px] font-black leading-none tabular-nums text-slate-900 dark:text-white">
                          {isLoading ? '—' : formatCount(shownCount)}
                        </span>
                      </span>
                      <span className="block text-[11px] text-slate-500 dark:text-slate-400">
                        {isLoading
                          ? 'Loading…'
                          : `${formatShare(shown.length ? shownCount / shown.length : 0)} of ${formatCount(shown.length)} lanterns`}
                        {/* Statistic counts this row in groups; the map shows their lanterns. */}
                        {!isLoading && metric.countsGroups && !selectedArea
                          ? ` · in ${formatCount(blackoutGroupCount)} ${blackoutGroupCount === 1 ? 'group' : 'groups'}`
                          : ''}
                        {selectedArea ? ` · ${selectedArea}` : ' · all Kuala Lumpur'}
                      </span>
                    </span>
                    {selectedArea && (
                      <button
                        type="button"
                        onClick={() => setSelectedArea(null)}
                        title="Back to all Kuala Lumpur"
                        className="grid h-5 w-5 shrink-0 place-items-center rounded-full text-slate-500 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/10"
                      >
                        <X className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    )}
                  </div>
                )}
                {statusText && (
                  <div
                    role="status"
                    className={`rounded-md border px-2.5 py-1 text-[11px] font-semibold ${
                      hasError
                        ? 'border-red-400/40 bg-red-50 text-red-700 dark:bg-red-950/60 dark:text-red-200'
                        : 'border-amber-400/40 bg-amber-50 text-amber-800 dark:border-amber-400/30 dark:bg-amber-950/60 dark:text-amber-200'
                    }`}
                  >
                    {statusText}
                  </div>
                )}
              </div>

              {/* Bottom: the legend at the left, the ways of drawing at the right. */}
              <div className="pointer-events-none absolute inset-x-2.5 bottom-6 z-10 flex flex-wrap items-end justify-between gap-2">
                <div className="pointer-events-auto rounded-md border border-slate-200 bg-white/90 px-2.5 py-1.5 backdrop-blur dark:border-sky-400/15 dark:bg-[#02060e]/85">
                  {picking ? (
                    <GroupLegend road={Boolean(selectedRoad)} roadOther={ink.roadOther} />
                  ) : (
                    <MapLegend mode={mode} metric={metric} />
                  )}
                </div>
                <div
                  role="group"
                  aria-label="How the map draws"
                  className="pointer-events-auto flex overflow-hidden rounded-md border border-slate-300 bg-white/95 backdrop-blur dark:border-sky-400/25 dark:bg-[#02060e]/90"
                >
                  {MAP_MODES.map((entry) => {
                    const Icon = entry.icon;
                    const isActive = entry.id === mode;
                    return (
                      <button
                        key={entry.id}
                        type="button"
                        onClick={() => selectMode(entry.id)}
                        aria-pressed={isActive && !picking}
                        title={picking ? `${entry.hint} · goes back to the figures` : entry.hint}
                        className={`flex items-center gap-1.5 px-3 py-1.5 text-[11.5px] font-bold transition-colors ${
                          isActive && !picking
                            ? 'bg-amber-400 text-slate-950'
                            : 'text-slate-600 hover:bg-slate-100 dark:text-slate-300 dark:hover:bg-white/5'
                        }`}
                      >
                        <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                        {entry.label}
                      </button>
                    );
                  })}
                </div>
              </div>
              <PanelCorners />
            </div>
          </CommandPanel>

          <div className="grid shrink-0 gap-2.5 md:grid-cols-2 xl:grid-cols-[minmax(0,1.55fr)_minmax(0,1fr)] lg:h-[188px]">
            <CommandPanel title="Night timeline · blackouts" icon={Clock3} meta="19:00 → 07:00">
              <NightTimeline
                groups={nightGroups}
                reportDate={operationDate}
                selectedId={selectedGroupId}
                onSelect={selectGroup}
                loading={isLoading}
              />
            </CommandPanel>
            <CommandPanel title="Site issues mix" icon={PieChart} meta="by kind">
              <SiteIssuesMix
                rows={chartRows}
                activeKey={activeMetric}
                onSelect={selectMetric}
                loading={isLoading}
              />
            </CommandPanel>
          </div>
        </div>

        {/* RIGHT: what stood out, where to send a crew, and the assets. */}
        <div className="flex min-h-0 flex-col gap-2.5 lg:overflow-y-auto">
          <CommandPanel title="Key findings" icon={Sparkles} meta="last night" className="shrink-0">
            <KeyFindings findings={findings} onAction={showFinding} loading={isLoading} />
          </CommandPanel>
          <CrewLeaderboard
            className="min-h-[260px] flex-1"
            roads={nightRoads}
            selectedKey={selectedRoadKey}
            onSelect={selectRoad}
            detail={roadDetail}
            loading={isLoading}
          />
          <CommandPanel
            title="Asset conditions"
            icon={Diamond}
            meta={
              isLoading
                ? '…'
                : `${formatCount(assetSection.rows.reduce((sum, row) => sum + metricFigure(row, chartRows).value, 0))} lanterns`
            }
            className="shrink-0"
          >
            <MetricMeters
              metrics={assetSection.rows}
              rows={chartRows}
              activeKey={activeMetric}
              onSelect={selectMetric}
              variant="bar"
              loading={isLoading}
            />
          </CommandPanel>
        </div>
      </div>
    </div>
  );
}
