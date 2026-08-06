/* eslint-disable react/prop-types */
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Zap,
} from 'lucide-react';
import { getLatestHeartbeats } from '../../api/devices';
import { asArray } from '../../api/client';
import GlowingBadge from '../common/GlowingBadge';

const clamp = (value, min, max) => Math.min(Math.max(value, min), max);

class DrawerErrorBoundary extends Component {
  constructor(props) {
    super(props);
    this.state = { error: null };
  }

  static getDerivedStateFromError(error) {
    return { error };
  }

  componentDidUpdate(previousProps) {
    if (previousProps.resetKey !== this.props.resetKey && this.state.error) {
      this.setState({ error: null });
    }
  }

  render() {
    if (this.state.error) {
      return (
        <div className="rounded-lg border border-rose-400/40 bg-rose-50/90 px-3 py-2 text-[11px] font-bold text-rose-700 dark:border-rose-500/40 dark:bg-rose-950/40 dark:text-rose-200">
          Unable to render lantern details for this record.
        </div>
      );
    }

    return this.props.children;
  }
}

const parseTimeMinutes = (value = '') => {
  const match = String(value).match(/(\d{1,2}):(\d{2})/);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return null;
  return hour * 60 + minute;
};

const parsePercentValue = (value = '') => {
  const number = Number(String(value).replace('%', ''));
  return Number.isFinite(number) ? clamp(number, 0, 100) : null;
};

const getNodeKey = (node = {}) => node?.node_id || node?.eui64 || node?.lantern_id || node?.id;

const getTelemetryValue = (...values) => {
  const value = values.find((candidate) => candidate !== null && candidate !== undefined && candidate !== '');
  if (value === null || value === undefined || value === '') return null;
  const number = Number(value);
  return Number.isFinite(number) ? number : value;
};

const getActualBrightnessValue = (node = {}) => {
  if (!node || typeof node !== 'object') return null;
  const explicitValue = [
    node.actual_brightness,
    node.actual_pwm,
    node.lantern_actual_brightness,
    node.lantern_actual_pwm,
    node.brightness,
    node.dim_level,
    node.pwm,
    node.dim_ctrl,
    node.raw?.dim_ctrl,
    node.raw && node.dim,
  ].find((value) => value !== null && value !== undefined && value !== '');

  const parsedValue = parsePercentValue(explicitValue);
  if (parsedValue !== null) return parsedValue;

  const state = String(node.actual_state || node.lantern_actual_state || node.current_state || node.status || '').toUpperCase();
  if (state.includes('OFF') || state.includes('BLACKOUT')) return 0;
  if (state.includes('ON')) return 100;
  return null;
};

const formatAxisTime = (minutes) => {
  const normalized = ((Math.round(minutes) % 1440) + 1440) % 1440;
  return `${String(Math.floor(normalized / 60)).padStart(2, '0')}:${String(normalized % 60).padStart(2, '0')}`;
};

const getTimeOfDayMinutes = (value) => {
  const date = value ? new Date(value) : new Date();
  if (Number.isNaN(date.getTime())) return null;
  return (date.getHours() * 60) + date.getMinutes();
};

const getRowTimestamp = (row = {}) => (
  row && typeof row === 'object' ? (
  row.last_seen_at
  || row.last_seen
  || row.last_heartbeat
  || row.last_heartbeat_at
  || row.latest_heartbeat_at
  || row.heartbeat_at
  || row.created_at
  || row.ts
  || row.timestamp
  || row.time_stamp
  || row.refresh_time
  || row.generate_time
  || row.reported_at
  || row.updated_at
  ) : null
);

const getLatestTelemetryRow = (history = []) => {
  const rows = Array.isArray(history)
    ? history.filter((row) => row && !Array.isArray(row) && typeof row === 'object')
    : [];
  if (!rows.length) return null;

  return rows.reduce((latest, row) => {
    const latestTime = Date.parse(getRowTimestamp(latest) || '');
    const rowTime = Date.parse(getRowTimestamp(row) || '');
    if (!Number.isFinite(latestTime)) return row;
    if (!Number.isFinite(rowTime)) return latest;
    return rowTime >= latestTime ? row : latest;
  }, rows[0]);
};

const flattenRawTelemetry = (value, prefix = '', entries = [], seen = new WeakSet()) => {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return entries;
  if (seen.has(value)) {
    entries.push([prefix || 'value', '[Circular]']);
    return entries;
  }
  seen.add(value);

  const fields = Object.entries(value);
  if (!fields.length && prefix) entries.push([prefix, '{}']);

  fields.forEach(([key, fieldValue]) => {
    const fieldName = prefix ? `${prefix}.${key}` : key;
    if (fieldValue && typeof fieldValue === 'object' && !Array.isArray(fieldValue)) {
      flattenRawTelemetry(fieldValue, fieldName, entries, seen);
      return;
    }
    if (Array.isArray(fieldValue)) {
      entries.push([fieldName, JSON.stringify(fieldValue)]);
      return;
    }
    if (fieldValue === null) {
      entries.push([fieldName, 'null']);
      return;
    }
    if (fieldValue === undefined) {
      entries.push([fieldName, 'undefined']);
      return;
    }
    entries.push([fieldName, String(fieldValue)]);
  });

  return entries;
};

const SELMOS_DOCUMENTED_TELEMETRY_FIELDS = [
  'time_stamp',
  'dc_status',
  'vrms',
  'irms',
  'pwr',
  'pf',
  'node_id',
  'ack_code',
  'msg_id',
  'siv',
  'hdop',
  'gps_timefix',
  'ac_status',
  'zcd',
  'vsensor',
  'off_ctrl',
  'on_ctrl',
  'dim_ctrl',
  'auto_profile',
  'ctrl_mode',
  'lamp_ctrl',
  'queue_msg',
];

const selectDocumentedSelmosTelemetry = (telemetry) => {
  if (!telemetry || typeof telemetry !== 'object' || Array.isArray(telemetry)) return null;
  return Object.fromEntries(SELMOS_DOCUMENTED_TELEMETRY_FIELDS.map((field) => [
    field,
    telemetry[field] ?? null,
  ]));
};

const getRawActualHistoryPoints = (history = [], fallbackNode = {}, fallbackAt = null) => {
  const rows = Array.isArray(history) ? history : [];
  const points = rows
    .map((row, index) => {
      const timestamp = getRowTimestamp(row);
      const minutes = getTimeOfDayMinutes(timestamp);
      const value = getActualBrightnessValue(row);
      if (minutes === null || value === null) return null;
      return {
        key: `${timestamp || 'actual'}-${index}`,
        minutes,
        value,
        time: formatAxisTime(minutes),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.minutes - b.minutes);

  const fallbackValue = getActualBrightnessValue(fallbackNode);
  const fallbackMinutes = getTimeOfDayMinutes(fallbackAt);
  if (fallbackValue !== null && fallbackMinutes !== null) {
    const duplicateFallback = points.some((point) => (
      Math.abs(point.minutes - fallbackMinutes) < 1 && point.value === fallbackValue
    ));
    if (!duplicateFallback) {
      points.push({
        key: 'latest-actual',
        minutes: fallbackMinutes,
        value: fallbackValue,
        time: formatAxisTime(fallbackMinutes),
      });
      points.sort((a, b) => a.minutes - b.minutes);
    }
  }

  return points;
};

const getActualHistoryPoints = (history = [], fallbackNode = {}, fallbackAt = null) => {
  const rawPoints = getRawActualHistoryPoints(history, fallbackNode, fallbackAt);
  if (!rawPoints.length) return [];

  const latestPointByHour = new Map();
  rawPoints.forEach((point) => {
    latestPointByHour.set(Math.floor(point.minutes / 60), point);
  });

  return Array.from(latestPointByHour.entries())
    .sort(([hourA], [hourB]) => hourA - hourB)
    .map(([hour, point]) => ({
      ...point,
      key: `actual-hour-${hour}-${point.key}`,
    }));
};

const buildExpectedDayPoints = (stages = []) => {
  if (!Array.isArray(stages)) return [];
  const enabledStages = stages
    .filter((stage) => stage && stage.enabled && stage.minutes !== null && stage.value !== null)
    .map((stage) => ({
      ...stage,
      minutes: ((stage.minutes % 1440) + 1440) % 1440,
    }))
    .sort((a, b) => a.minutes - b.minutes);

  if (enabledStages.length < 2) return [];

  const firstValue = enabledStages[enabledStages.length - 1].value;
  const endValue = enabledStages[enabledStages.length - 1].value;
  const points = [
    { key: 'day-start', label: '00:00', time: '00:00', dim: `${firstValue}%`, minutes: 0, value: firstValue },
    ...enabledStages,
  ];

  if (!enabledStages.some((stage) => stage.minutes === 1440)) {
    points.push({ key: 'day-end', label: '24:00', time: '24:00', dim: `${endValue}%`, minutes: 1440, value: endValue });
  }

  return points.filter((point, index, list) => index === 0 || point.minutes !== list[index - 1].minutes);
};

function TimetableChart({
  stages,
  actualHistory,
  actualNode,
  actualAt,
  actualSeriesLabel = 'Reported dim',
  isNarrow,
}) {
  const [hoveredPoint, setHoveredPoint] = useState(null);

  const expectedPoints = buildExpectedDayPoints(stages);
  const actualPoints = getActualHistoryPoints(actualHistory, actualNode, actualAt);
  const viewWidth = 560;
  const viewHeight = 150;
  const padding = { top: 8, right: 12, bottom: 18, left: 34 };
  const plotWidth = viewWidth - padding.left - padding.right;
  const plotHeight = viewHeight - padding.top - padding.bottom;

  if (expectedPoints.length < 2) {
    return (
      <div className="rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-5 text-center text-[11px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Not enough timetable points to draw chart.
      </div>
    );
  }

  const start = 0;
  const end = 1440;
  const span = Math.max(1, end - start);
  const xFor = (minutes) => padding.left + ((minutes - start) / span) * plotWidth;
  const yFor = (value) => padding.top + ((100 - value) / 100) * plotHeight;
  const stepped = expectedPoints.reduce((path, point, index) => {
    const x = xFor(point.minutes);
    const y = yFor(point.value);
    if (index === 0) return `M ${x} ${y}`;
    return `${path} H ${xFor(point.minutes)} V ${y}`;
  }, '');
  const baselineY = yFor(0);
  const areaPath = `${stepped} V ${baselineY} H ${xFor(expectedPoints[0].minutes)} Z`;
  const actualPath = actualPoints.reduce((path, point, index) => {
    const command = `${index === 0 ? 'M' : 'L'} ${xFor(point.minutes)} ${yFor(point.value)}`;
    return path ? `${path} ${command}` : command;
  }, '');
  const yTicks = [100, 75, 50, 25, 0];
  const xTicks = Array.from({ length: 9 }, (_, index) => index * 180)
    .filter((_, index, array) => !isNarrow || index === 0 || index === array.length - 1 || index % 2 === 0);
  const latestActual = actualPoints[actualPoints.length - 1] || null;

  return (
    <div className="flex h-full min-h-0 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 dark:bg-slate-950/45">
      <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} className="block min-h-0 flex-1 w-full" role="img" aria-label="24 hour expected profile and SELMOS-reported dim chart">
        <defs>
          <linearGradient id="timetable-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={viewWidth} height={viewHeight} rx="14" fill="transparent" />
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line x1={padding.left} x2={viewWidth - padding.right} y1={yFor(tick)} y2={yFor(tick)} stroke="currentColor" className="text-slate-300/70 dark:text-slate-800" strokeWidth="1" />
            <text x={padding.left - 7} y={yFor(tick) + 3} textAnchor="end" className="fill-slate-500 text-[8px] font-bold dark:fill-slate-400">{tick}%</text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line x1={xFor(tick)} x2={xFor(tick)} y1={padding.top} y2={baselineY} stroke="currentColor" className="text-slate-300/50 dark:text-slate-800/80" strokeWidth="1" />
            <text x={xFor(tick)} y={viewHeight - 8} textAnchor="middle" className="fill-white text-[8px] font-bold">{formatAxisTime(tick)}</text>
          </g>
        ))}
        
        <path d={areaPath} fill="url(#timetable-area)" />
        <path d={stepped} fill="none" stroke="#22d3ee" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />

        {actualPath && <path d={actualPath} fill="none" stroke="#f59e0b" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />}
        {actualPoints.map((point) => {
          const isHovered = hoveredPoint?.key === point.key;
          return (
            <circle
              key={point.key}
              cx={xFor(point.minutes)}
              cy={yFor(point.value)}
              r={isHovered ? '4.8' : '3.2'}
              fill="#020617"
              stroke="#f59e0b"
              strokeWidth={isHovered ? '2.4' : '1.8'}
              className="transition-all duration-200 ease-out"
            />
          );
        })}

        {latestActual && (
          <g>
            <line
              x1={xFor(latestActual.minutes)}
              x2={xFor(latestActual.minutes)}
              y1={padding.top}
              y2={baselineY}
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
            <circle cx={xFor(latestActual.minutes)} cy={yFor(latestActual.value)} r="5.5" fill="#020617" stroke="#f59e0b" strokeWidth="2.5" />
            <text x={xFor(latestActual.minutes)} y={Math.max(padding.top + 9, yFor(latestActual.value) - 8)} textAnchor="middle" className="fill-amber-500 text-[8px] font-black">
              Latest
            </text>
          </g>
        )}
        
        {/* Render Points & Interaction Layers */}
        {expectedPoints.map((point) => {
          const isHovered = hoveredPoint?.key === point.key;
          return (
            <g key={`point-${point.label}-${point.minutes}`}>
              {/* Visible Chart Dot */}
              <circle 
                cx={xFor(point.minutes)} 
                cy={yFor(point.value)} 
                r={isHovered ? "5.5" : "4"} 
                fill="#020617" 
                stroke="#f59e0b" 
                strokeWidth={isHovered ? "2.5" : "2"} 
                className="transition-all duration-200 ease-out"
              />
              
              {/* Invisible Hover Target (Larger radius for easier targeting) */}
              <circle 
                cx={xFor(point.minutes)} 
                cy={yFor(point.value)} 
                r="14" 
                fill="transparent" 
                className="cursor-pointer"
                onMouseEnter={() => setHoveredPoint({ ...point, x: xFor(point.minutes), y: yFor(point.value) })}
                onMouseLeave={() => setHoveredPoint(null)}
              />
            </g>
          );
        })}

        {actualPoints.map((point) => (
          <circle
            key={`actual-hit-${point.key}`}
            cx={xFor(point.minutes)}
            cy={yFor(point.value)}
            r="13"
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() => setHoveredPoint({
              ...point,
              x: xFor(point.minutes),
              y: yFor(point.value),
              label: 'Actual',
              dim: `${point.value}%`,
              series: 'actual',
            })}
            onMouseLeave={() => setHoveredPoint(null)}
          />
        ))}

        {/* Dynamic Tooltip inside SVG */}
        {hoveredPoint && (
          (() => {
            const tooltipWidth = 170;
            const isHigh = hoveredPoint.value > 80; // Detect if point is too close to the top
            const isActual = hoveredPoint.series === 'actual';
            
            // Edge detection to prevent clipping off the sides
            let tooltipX = hoveredPoint.x - (tooltipWidth / 2);
            if (tooltipX < 10) tooltipX = 10;
            if (tooltipX + tooltipWidth > viewWidth - 10) tooltipX = viewWidth - tooltipWidth - 10;
            
            // Flip the tooltip below the point if it's near 100% brightness
            const tooltipY = isHigh ? hoveredPoint.y + 10 : hoveredPoint.y - 56;

            return (
              <foreignObject
                x={tooltipX}
                y={tooltipY}
                width={tooltipWidth}
                height="52"
                className="pointer-events-none transition-all duration-100 ease-out"
              >
                <div className={`flex h-full w-full px-2 ${isHigh ? 'items-start' : 'items-end'} ${tooltipX === 10 ? 'justify-start' : tooltipX === viewWidth - tooltipWidth - 10 ? 'justify-end' : 'justify-center'}`}>
                  <div className="flex flex-col gap-1 rounded-md border border-slate-700/80 bg-[#1e2330]/95 px-2 py-1.5 shadow-xl backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
                    <div className="text-[11px] font-black leading-none text-white">{hoveredPoint.time}</div>
                    <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-300">
                      <span className={`h-2 w-2 shrink-0 rounded-[2px] ${isActual ? 'bg-amber-500' : 'bg-[#38bdf8]'}`}></span>
                      <span>
                        {isActual ? actualSeriesLabel : 'Expected'}: {hoveredPoint.dim} <span className="font-normal text-slate-400">({hoveredPoint.label})</span>
                      </span>
                    </div>
                  </div>
                </div>
              </foreignObject>
            );
          })()
        )}
      </svg>
      <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 border-t border-slate-200/70 px-2 py-0.5 text-[7px] font-black uppercase tracking-wide text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-5 rounded-full bg-cyan-400" />
          Expected 24h
        </span>
        <span className="inline-flex items-center gap-1.5">
          <span className="h-0.5 w-5 rounded-full bg-amber-500" />
          {actualSeriesLabel} {actualPoints.length ? `${actualPoints.length} point${actualPoints.length === 1 ? '' : 's'}` : '--'}{latestActual ? ` · latest ${latestActual.value}% @ ${latestActual.time}` : ''}
        </span>
      </div>
    </div>
  );
}

export default function LanternDetailsDrawer({
  selectedNode,
  selectedNodeProfile,
  selectedNodeProfileError,
  selectedNodeHistory = [],
  selectedNodeHistoryLoading = false,
  selectedNodeHistoryError = null,
  isSelmosNode = false,
  isExpanded,
  showZonesPanel,
  showIncidentsPanel,
  onClose,
  helpers,
}) {
  const drawerRef = useRef(null);
  const [measuredDrawerWidth, setMeasuredDrawerWidth] = useState(0);
  const [latestHeartbeat, setLatestHeartbeat] = useState(null);
  const [latestHeartbeatLoading, setLatestHeartbeatLoading] = useState(false);
  const [latestHeartbeatError, setLatestHeartbeatError] = useState(null);
  const [showRawTelemetry, setShowRawTelemetry] = useState(false);

  const {
    formatDetailValue,
    formatLanternLastSeen,
    formatMaybeNumber,
    formatProfileStageBrightness,
    formatProfileStageTime,
    formatRelativeTime,
    getExpectedNow,
    getGroupName,
    getLanternDossierTitle,
    getLanternLastSeenRaw,
    getLanternStateInfo,
    getNodeZone,
    getNumber,
    getProfileId,
    getProfilePayload,
    getProfileStage,
    getStateBadgeClass,
    getStateDotClass,
    isProfileStageEnabled,
    TIMETABLE_KEYS,
  } = helpers;

  const isOpen = Boolean(selectedNode && isExpanded);
  const selectedNodeKey = getNodeKey(selectedNode);
  const selmosRawTelemetry = useMemo(
    () => getLatestTelemetryRow(selectedNodeHistory),
    [selectedNodeHistory]
  );
  const rawTelemetry = isSelmosNode
    ? selmosRawTelemetry
    : latestHeartbeat;
  const rawTelemetryFields = isSelmosNode
    ? selectDocumentedSelmosTelemetry(rawTelemetry)
    : rawTelemetry;
  const rawTelemetryEntries = useMemo(
    () => flattenRawTelemetry(rawTelemetryFields),
    [rawTelemetryFields]
  );
  const rawTelemetryLoading = isSelmosNode
    ? selectedNodeHistoryLoading
    : latestHeartbeatLoading;
  const rawTelemetryError = isSelmosNode
    ? selectedNodeHistoryError
    : latestHeartbeatError;

  useEffect(() => {
    let cancelled = false;

    const loadLatestHeartbeat = async () => {
      if (!selectedNode) {
        setLatestHeartbeat(null);
        setLatestHeartbeatLoading(false);
        setLatestHeartbeatError(null);
        return;
      }

      if (isSelmosNode) {
        setLatestHeartbeat(null);
        setLatestHeartbeatLoading(false);
        setLatestHeartbeatError(null);
        return;
      }

      setLatestHeartbeatLoading(true);
      setLatestHeartbeatError(null);
      try {
        const heartbeatPayload = await getLatestHeartbeats();
        if (cancelled) return;

        const selectedKey = String(getNodeKey(selectedNode) || '').toLowerCase();
        const selectedEui64 = String(selectedNode.eui64 || '').toLowerCase();
        const heartbeatRows = asArray(heartbeatPayload);
        const matchedHeartbeat = heartbeatRows.find((row) => {
          const rowKey = String(getNodeKey(row) || '').toLowerCase();
          const rowEui64 = String(row.eui64 || '').toLowerCase();
          return (selectedKey && rowKey === selectedKey) || (selectedEui64 && rowEui64 === selectedEui64);
        });

        setLatestHeartbeat(matchedHeartbeat || null);
      } catch (error) {
        if (!cancelled) {
          setLatestHeartbeat(null);
          setLatestHeartbeatError(error?.message || 'Latest heartbeat is unavailable.');
        }
      } finally {
        if (!cancelled) setLatestHeartbeatLoading(false);
      }
    };

    loadLatestHeartbeat();

    return () => {
      cancelled = true;
    };
  }, [isSelmosNode, selectedNode]);

  useEffect(() => {
    setShowRawTelemetry(false);
  }, [selectedNodeKey]);
  useEffect(() => {
    if (!drawerRef.current) return undefined;
    const observer = new ResizeObserver(([entry]) => {
      setMeasuredDrawerWidth(entry.contentRect.width);
    });
    observer.observe(drawerRef.current);
    return () => observer.disconnect();
  }, [isOpen]);

  const activeDrawerWidth = measuredDrawerWidth;
  const isNarrowDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 560;
  const isCompactDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 760;
  const primaryGridClass = isCompactDrawer ? 'grid-cols-1' : 'lg:grid-cols-[minmax(260px,0.84fr)_minmax(420px,1.16fr)]';

  if (!selectedNode) {
    return (
      <section
        className={`pointer-events-none absolute bottom-4 left-3 right-3 z-30 translate-y-[120%] opacity-0 sm:left-4 sm:right-4 ${showZonesPanel ? 'lg:left-[308px] xl:left-[320px]' : 'lg:left-[68px] xl:left-[72px]'} ${showIncidentsPanel ? 'lg:right-[308px] xl:right-[320px]' : 'lg:right-[68px] xl:right-[72px]'}`}
        role="dialog"
        aria-label="Selected lantern details"
      />
    );
  }

  const stateInfo = getLanternStateInfo(selectedNode);
  const profile = getProfilePayload(selectedNodeProfile) || null;
  const profileId = getProfileId(selectedNodeProfile, profile, selectedNode);
  const expectedNow = getExpectedNow(selectedNodeProfile, selectedNode);
  const dossierTitle = getLanternDossierTitle(selectedNodeProfile, selectedNode);
  // SELMOS operational cards must match the map's authoritative parliament
  // bulk-status snapshot. Raw status-history (including provider FAKE
  // placeholders) is intentionally confined to the telemetry inspector.
  const telemetrySource = isSelmosNode
    ? selectedNode
    : (
        latestHeartbeat
        || selectedNode?.heartbeat
        || selectedNode?.latestHeartbeat
        || selectedNode?.live
        || selectedNode
      );
  const telemetryTimestamp = getRowTimestamp(telemetrySource);
  const lastSeenRaw = telemetryTimestamp || getLanternLastSeenRaw(selectedNodeProfile, selectedNode);
  // The operational card and map share the parliament bulk-status `dim`.
  // Raw `dim_ctrl` remains visible in the 22-field telemetry inspector but
  // must not replace or reclassify the live map when the drawer is opened.
  const reportedDimValue = getActualBrightnessValue(selectedNode);
  const dimLabel = 'Dim / Brightness';
  const lampOutputState = String(selectedNode?.lamp_state || selectedNode?.current_state || '').toLowerCase();
  const hasDimConflict = reportedDimValue === 0 && (lampOutputState === 'on' || lampOutputState === 'dim');
  const powerFactorSource = isSelmosNode && (
    selmosRawTelemetry?.power_factor != null
    || selmosRawTelemetry?.pf != null
  )
    ? selmosRawTelemetry?.power_factor_source
    : telemetrySource?.power_factor_source || selectedNode?.power_factor_source;
  const electricalDetails = [
    ['Voltage', formatMaybeNumber(getTelemetryValue(telemetrySource?.vrms, telemetrySource?.voltage, telemetrySource?.line_voltage, telemetrySource?.mains_voltage), 2, 'V')],
    ['Current', formatMaybeNumber(getTelemetryValue(telemetrySource?.irms, telemetrySource?.current, telemetrySource?.current_a, telemetrySource?.load_current), 3, 'A')],
    ['Power', formatMaybeNumber(getTelemetryValue(telemetrySource?.pwr, telemetrySource?.powerW, telemetrySource?.power, telemetrySource?.power_consumption, telemetrySource?.active_power), 2, 'W')],
    [powerFactorSource?.startsWith('derived_') ? 'Power Factor (Derived)' : 'Power Factor', formatMaybeNumber(getTelemetryValue(telemetrySource?.pf, telemetrySource?.power_factor, telemetrySource?.powerFactor), 3)],
  ];
  const groupName = getGroupName(selectedNode);
  const nodeIdentifier = formatDetailValue(selectedNode.node_id || selectedNode.eui64);
  const lastSeenDisplay = formatLanternLastSeen(lastSeenRaw);
  const selmosTelemetryMeta = selmosRawTelemetry?.__telemetryMeta || {};
  const selmosTelemetrySource = String(selmosTelemetryMeta.source || 'unknown');
  const rawTelemetrySourceLabel = isSelmosNode
    ? ({
        raw_status_history: 'Live SELMOS status-history · documented 22 fields',
        live_status_fallback: 'Live SELMOS node-status fallback · documented schema',
        stored_raw_fallback: 'Stored SELMOS fallback · documented schema',
        stored_selmos_snapshot: 'Stored SELMOS snapshot · documented schema',
      }[selmosTelemetrySource] || 'SELMOS telemetry · documented 22 fields')
    : 'Native latest heartbeat';
  const isSelmosFallback = isSelmosNode && [
    'live_status_fallback',
    'stored_raw_fallback',
    'stored_selmos_snapshot',
  ].includes(selmosTelemetrySource);
  const timetableStages = profile
    ? TIMETABLE_KEYS.map(({ key, label, aliases }) => {
      const stage = getProfileStage(profile, key, aliases);
      const enabled = isProfileStageEnabled(key, stage);
      const time = stage ? formatProfileStageTime(stage) : '--';
      const dim = stage ? formatProfileStageBrightness(stage, profile, key, label) : '--';
      const minutes = parseTimeMinutes(time);
      const value = parsePercentValue(dim);
      return { key, label, enabled, time, dim, minutes, value };
    })
    : [];

  return (
    <section
      ref={drawerRef}
      className={`pointer-events-auto absolute bottom-3 left-3 right-3 z-30 mx-auto w-full max-w-[1080px] h-[192px] max-h-[192px] min-h-[172px] overflow-hidden rounded-xl border border-cyan-400/20 bg-white/[0.97] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-all duration-300 ease-out dark:border-cyan-400/20 dark:bg-slate-950/[0.97] dark:text-white sm:left-4 sm:right-4 sm:h-[190px] sm:max-h-[190px] lg:h-[190px] lg:max-h-[190px] ${showZonesPanel ? 'lg:left-[308px] xl:left-[320px]' : 'lg:left-[68px] xl:left-[72px]'} ${showIncidentsPanel ? 'lg:right-[308px] xl:right-[320px]' : 'lg:right-[68px] xl:right-[72px]'}
        ${isOpen ? 'translate-y-0 opacity-100' : 'translate-y-[120%] opacity-0 pointer-events-none'}`}
      role="dialog"
      aria-label="Selected lantern details"
    >
      {isOpen && (
        <>
          <div className="absolute left-8 right-8 top-0 z-20 flex h-3 items-start justify-center pt-1" aria-hidden="true">
            <span className="h-1 w-16 rounded-full bg-cyan-400/45 shadow-sm shadow-cyan-950/20 dark:bg-cyan-300/45" />
          </div>
          <button
            onClick={onClose}
            className="absolute right-2.5 top-2.5 z-10 grid h-7 w-7 shrink-0 place-items-center rounded-full border border-slate-200/60 bg-white/85 text-slate-600 shadow-lg shadow-slate-950/10 transition-all hover:bg-slate-100 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 dark:border-slate-700/70 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Close lantern details"
          >
            <X className="h-3.5 w-3.5" />
          </button>

          <div className="h-full max-h-full overflow-hidden p-1.5 pr-10 lg:p-1.5 lg:pr-11">
            <DrawerErrorBoundary resetKey={selectedNode?.eui64 || selectedNode?.node_id || selectedNode?.id}>
              <div className="h-full min-w-0">
                <div className={`grid min-w-0 gap-1.5 ${primaryGridClass}`}>
                  <div className="relative min-w-0 overflow-hidden rounded-lg border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-1.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
                    <div className="grid h-full min-h-[154px] grid-rows-[auto_1fr] gap-1.5">
                      <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-1.5">
                          <span className={`h-2 w-2 shrink-0 rounded-full ${getStateDotClass(stateInfo.state)}`} />
                          <div className="text-[8px] font-black uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">Lantern Details</div>
                          <GlowingBadge status={stateInfo.state} className={getStateBadgeClass(stateInfo.state)}>
                            {stateInfo.displayLabel}
                          </GlowingBadge>
                          <button
                            type="button"
                            onClick={() => setShowRawTelemetry(true)}
                            aria-expanded={showRawTelemetry}
                            className="ml-auto rounded-md border border-violet-400/25 bg-violet-500/10 px-1.5 py-0.5 text-[7px] font-black uppercase tracking-[0.08em] text-violet-700 transition hover:bg-violet-500/20 dark:text-violet-200"
                            title={`View all fields from ${rawTelemetrySourceLabel}`}
                          >
                            {rawTelemetryLoading
                              ? 'Telemetry…'
                              : `Telemetry${rawTelemetryEntries.length ? ` ${rawTelemetryEntries.length}` : ''}`}
                          </button>
                        </div>
                        <div className="mt-1 text-[clamp(0.9rem,1.05vw,1.05rem)] font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">{dossierTitle}</div>
                        <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[8px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <span className="max-w-full [overflow-wrap:anywhere]">{getNodeZone(selectedNode)}</span>
                        </div>
                        <div className="mt-1 flex min-w-0 items-center justify-between gap-2 rounded-md border border-cyan-400/20 bg-cyan-400/10 px-1.5 py-1 shadow-sm shadow-cyan-950/10">
                          <div className="shrink-0 text-[6.5px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">Last Seen</div>
                          <div className="min-w-0 text-right text-[9px] font-black leading-[11px] text-slate-950 [overflow-wrap:anywhere] dark:text-white">{lastSeenDisplay}</div>
                        </div>
                      </div>
                      <div className="grid min-w-0 content-start gap-1.5">
                        <div className="grid min-w-0 grid-cols-[0.95fr_1.05fr] gap-2">
                          <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-0.5">
                            <div className="min-w-0">
                              <div className="text-[6.5px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">Group</div>
                              <div className="mt-0.5 text-[9px] font-black leading-[11px] text-slate-950 [overflow-wrap:anywhere] dark:text-white">{groupName}</div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[6.5px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">Node</div>
                              <div className="mt-0.5 text-[9px] font-black leading-[11px] text-slate-950 [overflow-wrap:anywhere] dark:text-white">{nodeIdentifier}</div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[6.5px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">{dimLabel}</div>
                              <div className={`mt-0.5 text-[9px] font-black leading-[11px] ${hasDimConflict ? 'text-amber-600 dark:text-amber-300' : 'text-slate-950 dark:text-white'}`} title={hasDimConflict ? 'Reported dim conflicts with measured electrical lamp load' : undefined}>{reportedDimValue == null ? '—' : `${getNumber(reportedDimValue, 0)}%${hasDimConflict ? ' ⚠' : ''}`}</div>
                            </div>
                            <div className="min-w-0">
                              <div className="text-[6.5px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">Seen</div>
                              <div className="mt-0.5 text-[9px] font-black leading-[11px] text-slate-950 dark:text-white">{formatRelativeTime(lastSeenRaw)}</div>
                            </div>
                          </div>
                          <div className="min-w-0 rounded-md border border-amber-400/20 bg-amber-50/45 px-1.5 py-1 dark:border-amber-400/20 dark:bg-slate-950/30">
                            <div className="mb-0.5 flex items-center gap-1">
                              <span className="grid h-4 w-4 shrink-0 place-items-center rounded-md bg-amber-400/10 text-amber-600 dark:text-amber-300">
                                <Zap className="h-2.5 w-2.5" />
                              </span>
                              <h3 className="text-[7px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">Electrical</h3>
                            </div>
                            <div className="grid min-w-0 grid-cols-2 gap-x-2 gap-y-0.5">
                              {electricalDetails.map(([label, value]) => (
                                <div key={label} className="min-w-0 border-b border-amber-400/15 pb-0.5 dark:border-slate-800/80">
                                  <div className="text-[6.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-500">{label}</div>
                                  <div className="mt-0.5 text-[9px] font-extrabold leading-[11px] text-slate-950 [overflow-wrap:anywhere] dark:text-white">{value}</div>
                                </div>
                              ))}
                            </div>
                          </div>
                        </div>
                      </div>
                      {selectedNodeProfileError && <div className="rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-[10px] font-bold text-amber-600 dark:text-amber-300">{selectedNodeProfileError}</div>}
                    </div>
                    {showRawTelemetry && (
                      <div className="absolute inset-1 z-30 flex min-h-0 flex-col overflow-hidden rounded-lg border border-violet-400/30 bg-white/95 shadow-xl backdrop-blur-md dark:bg-slate-950/95">
                        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-violet-400/20 px-2 py-1">
                          <div className="min-w-0">
                            <div className="truncate text-[8px] font-black uppercase tracking-[0.1em] text-violet-700 dark:text-violet-300">All telemetry fields</div>
                            <div className="truncate text-[7px] font-semibold text-slate-500 dark:text-slate-400">{rawTelemetrySourceLabel}</div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowRawTelemetry(false)}
                            className="grid h-5 w-5 shrink-0 place-items-center rounded-md border border-slate-200 text-[12px] font-black leading-none text-slate-500 hover:bg-slate-100 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-slate-800"
                            aria-label="Close all telemetry fields"
                          >
                            ×
                          </button>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto px-2 py-1">
                          {rawTelemetryLoading && !rawTelemetryEntries.length && (
                            <div className="grid h-full place-items-center text-[9px] font-bold text-violet-600 dark:text-violet-300">
                              Loading telemetry…
                            </div>
                          )}
                          {rawTelemetryLoading && rawTelemetryEntries.length > 0 && (
                            <div className="mb-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1.5 text-[8px] font-bold leading-3 text-cyan-700 dark:text-cyan-200">
                              Refreshing live SELMOS telemetry. Keeping the last telemetry record on screen until the refresh finishes.
                            </div>
                          )}
                          {!rawTelemetryLoading && rawTelemetryError && !rawTelemetryEntries.length && (
                            <div className="rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1.5 text-[8px] font-bold leading-3 text-rose-700 dark:text-rose-200">
                              {rawTelemetryError}
                            </div>
                          )}
                          {!rawTelemetryLoading && rawTelemetryError && rawTelemetryEntries.length > 0 && (
                            <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1.5 text-[8px] font-bold leading-3 text-amber-700 dark:text-amber-200">
                              Live SELMOS raw telemetry is temporarily unavailable. Showing the latest stored lantern telemetry.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryError && isSelmosFallback && rawTelemetryEntries.length > 0 && (
                            <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1.5 text-[8px] font-bold leading-3 text-amber-700 dark:text-amber-200">
                              SELMOS status-history was unavailable for this refresh. Values supplied by the live or stored bulk fallback are shown; fields that endpoint does not provide remain null.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryError && selmosTelemetryMeta.providerPlaceholder && rawTelemetryEntries.length > 0 && (
                            <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1.5 text-[8px] font-bold leading-3 text-rose-700 dark:text-rose-200">
                              SELMOS status-history returned ack_code FAKE for this node. The null fields below are present in the provider response and were not generated by this application.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryEntries.length && (
                            <div className="grid h-full place-items-center text-center text-[9px] font-bold text-slate-500 dark:text-slate-400">
                              No raw telemetry is available for this lantern.
                            </div>
                          )}
                          {rawTelemetryEntries.length > 0 && (
                            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                              {rawTelemetryEntries.map(([field, value], index) => (
                                <div key={`${field}-${index}`} className="grid grid-cols-[minmax(90px,0.8fr)_minmax(0,1.2fr)] gap-2 py-1 text-[8px] leading-3">
                                  <div className="break-all font-black text-violet-700 dark:text-violet-300">{field}</div>
                                  <div className="break-all text-right font-mono font-semibold text-slate-700 dark:text-slate-200" title={value}>{value}</div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="grid min-h-0 min-w-0 grid-rows-[auto_minmax(0,1fr)] rounded-lg border border-amber-400/25 bg-amber-50/35 p-1.5 shadow-sm shadow-amber-950/5 dark:border-amber-400/20 dark:bg-slate-900/45">
                    <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <h3 className="text-[11px] font-black text-slate-900 dark:text-white">Active Timetable</h3>
                      <div className="flex flex-wrap items-center justify-end gap-1.5 text-[8px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <span>Profile <span className="text-slate-950 dark:text-white">P{profileId}</span></span>
                        <GlowingBadge status={profile ? 'ACTIVE' : 'INACTIVE'} pulse={false}>
                          {profile ? 'Active' : 'Inactive'}
                        </GlowingBadge>
                        <span>Expected <span className="text-slate-950 dark:text-white">{expectedNow}</span></span>
                        <GlowingBadge status="ACTIVE" pulse={false}>Group active</GlowingBadge>
                      </div>
                    </div>

                    {profile ? (
                      <TimetableChart
                        stages={timetableStages}
                        actualHistory={selectedNodeHistory}
                        actualNode={isSelmosNode && selmosRawTelemetry ? selmosRawTelemetry : selectedNode}
                        actualAt={lastSeenRaw}
                        actualSeriesLabel={isSelmosNode ? 'Commanded dim' : 'Reported dim'}
                        isNarrow={isNarrowDrawer}
                      />
                    ) : (
                      <div className="rounded-md border border-slate-200/70 bg-slate-50/50 px-2.5 py-5 text-center text-[11px] font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
                        No timetable profile available.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </DrawerErrorBoundary>
          </div>
        </>
      )}
    </section>
  );
}
