/* eslint-disable react/prop-types */
import { Component, useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Zap,
} from 'lucide-react';
import { getLatestHeartbeats } from '../../api/devices';
import { LIGHT_VISION_OFFLINE_THRESHOLD_MS } from '../../utils/lanternStatus';
import { asArray } from '../../api/client';
import GlowingBadge from '../common/GlowingBadge';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';
import {
  getRuleStatePresentation,
  getStreetlightRuleLabel,
  getStreetlightRulePresentation,
  hasExplicitStreetlightV2Authority,
} from '../../utils/streetlightRulePresentation';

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

const getActualBrightnessValue = (node = {}, stateInfo = null) => {
  if (!node || typeof node !== 'object') return null;
  const state = String(
    stateInfo?.state
    || node.actual_state
    || node.lantern_actual_state
    || node.current_state
    || node.status
    || ''
  ).toUpperCase();
  if (state === 'OFF' || state === 'BLACKOUT' || state === 'CRITICAL' || state === 'POWER_LOSS') {
    return 0;
  }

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
      let minutes = getTimeOfDayMinutes(timestamp);
      if (minutes !== null && minutes < 720) minutes += 1440;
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
  let fallbackMinutes = getTimeOfDayMinutes(fallbackAt);
  if (fallbackMinutes !== null && fallbackMinutes < 720) fallbackMinutes += 1440;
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
    .map((stage) => {
      let m = ((stage.minutes % 1440) + 1440) % 1440;
      if (m < 720) m += 1440;
      return {
        ...stage,
        minutes: m,
      };
    })
    .sort((a, b) => a.minutes - b.minutes);

  if (enabledStages.length < 2) return [];

  const firstValue = enabledStages[enabledStages.length - 1].value;
  const endValue = enabledStages[enabledStages.length - 1].value;
  const points = [
    { key: 'day-start', label: '12:00', time: '12:00', dim: `${firstValue}%`, minutes: 720, value: firstValue },
    ...enabledStages,
  ];

  if (!enabledStages.some((stage) => stage.minutes === 2160)) {
    points.push({ key: 'day-end', label: '12:00', time: '12:00', dim: `${endValue}%`, minutes: 2160, value: endValue });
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
  const viewWidth = 620;
  const viewHeight = 165;
  const padding = { top: 10, right: 14, bottom: 22, left: 38 };
  const plotWidth = viewWidth - padding.left - padding.right;
  const plotHeight = viewHeight - padding.top - padding.bottom;

  if (expectedPoints.length < 2) {
    return (
      <div className="rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Not enough timetable points to draw chart.
      </div>
    );
  }

  const start = 720;
  const end = 2160;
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
  const xTicks = Array.from({ length: 9 }, (_, index) => start + index * 180)
    .filter((_, index, array) => !isNarrow || index === 0 || index === array.length - 1 || index % 2 === 0);
  const latestActual = actualPoints[actualPoints.length - 1] || null;

  return (
    <div className="flex h-full min-h-[140px] sm:min-h-0 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 dark:bg-slate-950/45">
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
            <text x={padding.left - 8} y={yFor(tick) + 3.5} textAnchor="end" className="fill-slate-500 text-[10px] font-extrabold dark:fill-slate-400">{tick}%</text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line x1={xFor(tick)} x2={xFor(tick)} y1={padding.top} y2={baselineY} stroke="currentColor" className="text-slate-300/50 dark:text-slate-800/80" strokeWidth="1" />
            <text x={xFor(tick)} y={viewHeight - 6} textAnchor="middle" className="fill-slate-400 dark:fill-slate-200 text-[10px] font-bold">{formatAxisTime(tick)}</text>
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
              r={isHovered ? '5' : '3.5'}
              fill="#020617"
              stroke="#f59e0b"
              strokeWidth={isHovered ? '2.5' : '2'}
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
            <circle cx={xFor(latestActual.minutes)} cy={yFor(latestActual.value)} r="6" fill="#020617" stroke="#f59e0b" strokeWidth="2.5" />
            <text x={xFor(latestActual.minutes)} y={Math.max(padding.top + 10, yFor(latestActual.value) - 8)} textAnchor="middle" className="fill-amber-400 text-[10px] font-black">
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
  // Set when the drawer is showing a past hour instead of live state. It
  // carries everything the live path would otherwise derive from "now":
  // the classification for that hour, the reviewed window, and the telemetry
  // label. Its presence also suppresses the live latest-heartbeat fetch.
  historyContext = null,
  isExpanded,
  leftPanelOpen,
  rightPanelOpen,
  bottomOffset = MAP_BOTTOM_GUTTER,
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
    getExpectedNow,
    getGroupName,
    getLanternDossierTitle,
    getLanternLastSeenRaw,
    getLanternStateInfo,
    getNodeZone,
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
  const selmosRawTelemetry = useMemo(() => {
    const fromHistory = getLatestTelemetryRow(selectedNodeHistory);
    if (fromHistory) return fromHistory;
    return isSelmosNode && selectedNode ? selectedNode : null;
  }, [isSelmosNode, selectedNode, selectedNodeHistory]);
  const rawTelemetry = isSelmosNode
    ? selmosRawTelemetry
    : ((historyContext ? null : latestHeartbeat) || selectedNode);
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

      // A SELMOS node carries its telemetry inline, and a historical review is
      // pinned to a past hour — neither should pull the live heartbeat feed.
      if (isSelmosNode || historyContext) {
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
  }, [historyContext, isSelmosNode, selectedNode]);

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
  const isNarrowDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 620;
  const isCompactDrawer = activeDrawerWidth > 0 && activeDrawerWidth < 780;
  const primaryGridClass = isCompactDrawer
    ? 'grid-cols-1 auto-rows-auto'
    : 'grid-cols-[minmax(320px,0.92fr)_minmax(380px,1.18fr)]';
  const drawerHeightClass = isCompactDrawer
    ? 'h-auto max-h-[min(85vh,520px)] min-h-[220px]'
    : 'h-auto max-h-[min(85vh,340px)] min-h-[220px]';

  if (!selectedNode) {
    return (
      <section
        className={`pointer-events-none absolute z-30 mx-auto w-auto max-w-[1480px] translate-y-[120%] opacity-0 ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}`}
        style={{ bottom: bottomOffset }}
        role="dialog"
        aria-label="Selected lantern details"
      />
    );
  }

  // The overview can be a few minutes behind the direct SELMOS status-history
  // request. When that request supplies a newer reading, use its electrical
  // fields for this drawer's status as well as the telemetry inspector. This
  // prevents an old R02/ON snapshot from contradicting the values on screen.
  const rawTelemetryTimestamp = getRowTimestamp(selmosRawTelemetry);
  const selectedNodeTimestamp = getRowTimestamp(selectedNode);
  const rawTelemetryTime = Date.parse(rawTelemetryTimestamp || '');
  const selectedNodeTime = Date.parse(selectedNodeTimestamp || '');
  const hasNewerSelmosTelemetry = isSelmosNode
    && selmosRawTelemetry
    && Number.isFinite(rawTelemetryTime)
    && (!Number.isFinite(selectedNodeTime) || rawTelemetryTime >= selectedNodeTime);
  const effectiveNode = hasNewerSelmosTelemetry
    ? { ...selectedNode, ...selmosRawTelemetry }
    : (selectedNode || {});

  // The live classifier resolves against "now", which would report a past hour
  // as simply offline. A historical review supplies the state it held then.
  const stateInfo = historyContext?.stateInfo || getLanternStateInfo(effectiveNode);
  const rule = getStreetlightRulePresentation(effectiveNode);
  // When the backend has explicitly classified this lantern under V2, its
  // verdict is final. A cleared/NORMAL decision must not be re-presented as an
  // ACTIVE fault merely because the browser-side display state is something
  // other than ON/OFF/DIM (OFFLINE, UNKNOWN, or a legacy raw fault token).
  // Without this the card showed "RULE STATE: ACTIVE" with a rule id while the
  // API projection and streetlight_rule_states both recorded NORMAL.
  // A live reading that contradicts the persisted decision — R17 relay stuck
  // closed, or a supply voltage outside the workbook's 206-260 V band — is
  // named by the telemetry, not by the backend rule row, so it must survive
  // the backendClearedFault test below. Without this the card kept printing
  // "RULE STATE: NORMAL" next to an out-of-band voltage (node 87B2, 22.07 V).
  const telemetryDetectedFault = stateInfo?.ruleId === 'R17'
    || stateInfo?.isTelemetryContradiction === true;
  const backendClearedFault = hasExplicitStreetlightV2Authority(effectiveNode)
    && !rule.isActive
    && !rule.isCandidate
    && !telemetryDetectedFault;
  const derivedFaultState = Boolean(
    stateInfo.state && !['OFF', 'ON', 'DIM'].includes(stateInfo.state)
  );
  const hasActiveOrPendingFault = Boolean(
    (rule.isCandidate && rule.candidateRuleId)
    || (rule.isActive && !rule.isNormal && rule.activeRuleId)
    || (derivedFaultState && !backendClearedFault)
  );

  const actualDimValue = getActualBrightnessValue(effectiveNode, stateInfo);
  const formattedDim = actualDimValue !== null ? `${Math.round(actualDimValue)}%` : (stateInfo.state === 'OFF' ? '0%' : '—');

  // The same contract the hover popup reads. A lantern the engine can no
  // longer evaluate keeps the rule it last held, and that has to be named
  // here too: printing "Dim / Brightness 100%" and "RULE STATE: NORMAL" next
  // to a retained R17 is what made the popup and this card contradict each
  // other on node 7D13.
  const ruleStatePresentation = getRuleStatePresentation(effectiveNode, stateInfo);
  const showsRetainedRule = !hasActiveOrPendingFault && ruleStatePresentation.isRetained;

  const slot3Label = hasActiveOrPendingFault
    ? (telemetryDetectedFault ? 'Telemetry Rule' : 'Backend Rule')
    : (showsRetainedRule ? 'Last Known Rule' : 'Dim / Brightness');
  const resolvedRuleId = telemetryDetectedFault
    ? stateInfo.ruleId
    : (historyContext?.ruleId || rule.ruleId || null);
  const slot3Value = hasActiveOrPendingFault
    ? (resolvedRuleId
      ? `${resolvedRuleId} · ${getStreetlightRuleLabel(resolvedRuleId)}`
      // A reviewed hour may predate rule ids; its own fault label still names
      // what the backend concluded at the time, and a telemetry contradiction
      // the workbook has no row for names the reading that caused it.
      : (historyContext?.faultLabel || `— · ${stateInfo?.label || rule.label}`))
    : (showsRetainedRule
      ? `${ruleStatePresentation.ruleId} · ${getStreetlightRuleLabel(ruleStatePresentation.ruleId)}`
      : formattedDim);
  const slot3Class = hasActiveOrPendingFault && rule.isCandidate
    ? 'text-amber-600 dark:text-amber-300'
    : hasActiveOrPendingFault && rule.isActive
      ? 'text-rose-600 dark:text-rose-300'
      // Muted on purpose: a retained rule is what the engine last held, not a
      // fault it is asserting now.
      : showsRetainedRule
        ? 'text-slate-500 dark:text-slate-400'
        : 'text-slate-950 dark:text-white';

  const slot4Label = 'Rule State';
  const slot4Value = hasActiveOrPendingFault
    ? (rule.isCandidate
      ? 'PENDING CONFIRMATION'
      // Telemetry the engine deliberately leaves unclassified (out-of-band
      // Vrms matching no workbook row) is not an ACTIVE rule decision.
      : (stateInfo?.lifecycle === 'HELD' && !resolvedRuleId ? 'UNCLASSIFIED' : 'ACTIVE'))
    // Never claim NORMAL for a lantern the engine could not evaluate: report
    // the lifecycle it actually holds (UNKNOWN for a stale record) so this
    // card and the hover popup say the same thing.
    : ruleStatePresentation.ruleState;
  const slot4Class = hasActiveOrPendingFault && rule.isCandidate
    ? 'text-amber-600 dark:text-amber-300'
    : hasActiveOrPendingFault && rule.isActive
      ? 'text-rose-600 dark:text-rose-300'
      : showsRetainedRule
        ? 'text-slate-500 dark:text-slate-400'
        : 'text-slate-950 dark:text-white';
  // An "ACTIVE" badge alone looks identical whether the fault started 2
  // minutes ago or 3 days ago. The backend already tracks and returns when
  // the fault first latched (fault_active_since); surface it so operators
  // aren't misled into treating a long-open fault as a brand-new event.
  const activeSinceRaw = hasActiveOrPendingFault ? selectedNode?.fault_active_since : null;
  const activeSinceDisplay = activeSinceRaw ? formatLanternLastSeen(activeSinceRaw) : null;
  const profile = getProfilePayload(selectedNodeProfile) || null;
  const profileId = getProfileId(selectedNodeProfile, profile, selectedNode);
  const expectedNow = getExpectedNow(selectedNodeProfile, selectedNode);
  const dossierTitle = getLanternDossierTitle(selectedNodeProfile, selectedNode);
  // SELMOS operational cards must match the map's authoritative parliament
  // bulk-status snapshot. Raw status-history (including provider FAKE
  // placeholders) is intentionally confined to the telemetry inspector.
  const telemetrySource = (isSelmosNode || historyContext)
    ? effectiveNode
    : (
        latestHeartbeat
        || selectedNode?.heartbeat
        || selectedNode?.latestHeartbeat
        || selectedNode?.live
        || selectedNode
      );
  const telemetryTimestamp = getRowTimestamp(telemetrySource);
  const lastSeenRaw = telemetryTimestamp || getLanternLastSeenRaw(selectedNodeProfile, selectedNode);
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
  // The Operational Map presents a silent lantern as OFF -- connectivity is not
  // one of its three statuses. This card is where that information was moved
  // to, so it states the radio's actual condition explicitly, next to the
  // timestamp it is derived from. Measured against the same one-hour window
  // the classifier uses, and against the reading actually shown above, so the
  // chip can never contradict the "Last Seen" line beside it.
  const lastSeenTimeMs = lastSeenRaw ? Date.parse(lastSeenRaw) : NaN;
  const isNodeOnline = Number.isFinite(lastSeenTimeMs)
    && (Date.now() - lastSeenTimeMs) < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
  // A reviewed historical hour is not a statement about the radio now.
  const connectivityLabel = historyContext
    ? null
    : (Number.isFinite(lastSeenTimeMs) ? (isNodeOnline ? 'ONLINE' : 'OFFLINE') : 'NO DATA');
  const connectivityClass = isNodeOnline
    ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
    : 'border-slate-400/40 bg-slate-500/15 text-slate-600 dark:text-slate-300';
  const selmosTelemetryMeta = selmosRawTelemetry?.__telemetryMeta || {};
  const selmosTelemetrySource = String(selmosTelemetryMeta.source || 'unknown');
  // The raw panel's own record can be older than the electrical summary above
  // it (see hasNewerSelmosTelemetry) — surface that gap explicitly so an
  // operator doesn't assume both blocks describe the same moment.
  const rawTelemetryStaleNote = (!hasNewerSelmosTelemetry && rawTelemetryTimestamp && Number.isFinite(rawTelemetryTime))
    ? `Recorded ${formatLanternLastSeen(rawTelemetryTimestamp)}${Number.isFinite(selectedNodeTime) && selectedNodeTime > rawTelemetryTime ? ' — older than the reading shown above' : ''}`
    : null;
  const rawTelemetrySourceLabel = isSelmosNode
    ? ({
        raw_status_history: 'Live SELMOS status-history · documented 22 fields',
        live_status_fallback: 'Live SELMOS node-status fallback · documented schema',
        stored_raw_fallback: 'Stored SELMOS fallback · documented schema',
        stored_selmos_snapshot: 'Stored SELMOS snapshot · documented schema',
        stored_bulk_snapshot: 'Background-synced SELMOS telemetry · documented 22 fields',
      }[selmosTelemetrySource] || 'SELMOS telemetry · documented 22 fields')
    : (historyContext?.telemetryLabel || 'Native latest heartbeat');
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
      className={`pointer-events-auto absolute z-30 mx-auto w-auto max-w-[1480px] ${drawerHeightClass} overflow-hidden rounded-2xl border border-cyan-400/25 bg-white/[0.98] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-[transform,opacity,left,right,bottom,height,max-height] duration-300 ease-out dark:border-cyan-400/25 dark:bg-slate-950/[0.98] dark:text-white ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}
        ${isOpen ? 'translate-y-0 opacity-100' : 'translate-y-[120%] opacity-0 pointer-events-none'}`}
      style={{ bottom: bottomOffset }}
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
            className="absolute right-3 top-3 z-10 grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200/60 bg-white/85 text-slate-600 shadow-lg shadow-slate-950/10 transition-all hover:bg-slate-100 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 dark:border-slate-700/70 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800"
            aria-label="Close lantern details"
          >
            <X className="h-4 w-4" />
          </button>

          <div className="h-full max-h-full overflow-y-auto custom-scrollbar p-2.5 pr-11 sm:p-3 sm:pr-12">
            <DrawerErrorBoundary resetKey={selectedNode?.eui64 || selectedNode?.node_id || selectedNode?.id}>
              <div className="h-full min-w-0">
                <div className={`grid ${isCompactDrawer ? '' : 'h-full'} min-w-0 gap-2.5 ${primaryGridClass}`}>
                  <div className="relative flex flex-col justify-between min-w-0 overflow-hidden rounded-xl border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-2.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${getStateDotClass(stateInfo.state)}`} />
                        <div className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">
                          {historyContext?.label || 'Lantern Details'}
                        </div>
                        <GlowingBadge status={stateInfo.state} className={`${getStateBadgeClass(stateInfo.state)} text-xs px-2.5 py-0.5`}>
                          {stateInfo.displayLabel}
                        </GlowingBadge>
                        <button
                          type="button"
                          onClick={() => setShowRawTelemetry(true)}
                          aria-expanded={showRawTelemetry}
                          className="ml-auto relative z-10 cursor-pointer rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 py-1 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] text-violet-700 transition hover:bg-violet-500/25 active:scale-95 dark:text-violet-200"
                          title={`View all fields from ${rawTelemetrySourceLabel}`}
                        >
                          {rawTelemetryLoading
                            ? 'Telemetry…'
                            : `Telemetry${rawTelemetryEntries.length ? ` ${rawTelemetryEntries.length}` : ''}`}
                        </button>
                      </div>
                      <div className="mt-1 text-xl sm:text-2xl font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">{dossierTitle}</div>
                      <div className="mt-0.5 flex flex-wrap gap-x-2 gap-y-0.5 text-[10px] sm:text-[11px] font-extrabold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                        <span className="max-w-full [overflow-wrap:anywhere]">{getNodeZone(selectedNode)}</span>
                      </div>
                      <div className="mt-1.5 flex min-w-0 flex-wrap items-center justify-between gap-x-2 gap-y-1 rounded-lg border border-cyan-400/20 bg-cyan-400/10 px-2 py-1 shadow-sm shadow-cyan-950/10">
                        <div className="flex shrink-0 items-center gap-1.5">
                          <div className="text-[9px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
                            {historyContext ? 'Last Heartbeat' : 'Last Seen'}
                          </div>
                          {connectivityLabel && (
                            <span
                              title={isNodeOnline
                                ? 'Reporting within the last hour'
                                : 'No heartbeat in the last hour — the map presents this lantern as OFF'}
                              className={`rounded border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] ${connectivityClass}`}
                            >
                              {connectivityLabel}
                            </span>
                          )}
                        </div>
                        <div className="min-w-0 text-right text-xs font-black text-slate-950 [overflow-wrap:anywhere] dark:text-white">{lastSeenDisplay}</div>
                      </div>
                      {historyContext?.windowLabel && (
                        <div className="mt-1 flex min-w-0 items-center justify-between gap-2 rounded-lg border border-violet-400/25 bg-violet-400/10 px-2 py-1">
                          <div className="shrink-0 text-[9px] font-black uppercase tracking-[0.1em] text-violet-700 dark:text-violet-300">Reviewed Hour</div>
                          <div className="min-w-0 text-right text-xs font-black text-slate-950 [overflow-wrap:anywhere] dark:text-white">{historyContext.windowLabel}</div>
                        </div>
                      )}
                    </div>

                    <div className="mt-2 grid min-w-0 grid-cols-[1fr_1.1fr] gap-2.5">
                      <div className="grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-1.5">
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">Group</div>
                          <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">{groupName}</div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">Node</div>
                          <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-slate-950 [overflow-wrap:anywhere] dark:text-white">{nodeIdentifier}</div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">{slot3Label}</div>
                          <div className={`mt-0.5 text-xs sm:text-[13px] font-black leading-tight ${slot3Class}`}>
                            {slot3Value}
                          </div>
                        </div>
                        <div className="min-w-0">
                          <div className="text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">{slot4Label}</div>
                          <div className={`mt-0.5 text-xs sm:text-[13px] font-black leading-tight ${slot4Class}`}>
                            {slot4Value}
                          </div>
                          {activeSinceDisplay && (
                            // Deliberately not phrased "last confirmed" or
                            // "since" alone -- both read as if this were the
                            // most recent contact, when it's actually when
                            // the fault FIRST started. Confirmed this was
                            // misread that way; the wording has to make the
                            // direction unambiguous on first read.
                            <div className="mt-0.5 text-[10px] font-semibold leading-tight text-slate-500 dark:text-slate-400">
                              Ongoing since {activeSinceDisplay}
                            </div>
                          )}
                        </div>
                      </div>
                      <div className="min-w-0 rounded-lg border border-amber-400/20 bg-amber-50/45 p-2 dark:border-amber-400/20 dark:bg-slate-950/40">
                        <div className="mb-1 flex items-center gap-1.5">
                          <span className="grid h-4 w-4 shrink-0 place-items-center rounded-md bg-amber-400/10 text-amber-600 dark:text-amber-300">
                            <Zap className="h-3 w-3" />
                          </span>
                          <h3 className="text-[10px] font-black uppercase tracking-[0.1em] text-amber-700 dark:text-amber-300">Electrical</h3>
                        </div>
                        <div className="grid min-w-0 grid-cols-2 gap-x-2.5 gap-y-1">
                          {electricalDetails.map(([label, value]) => (
                            <div key={label} className="min-w-0 border-b border-amber-400/15 pb-0.5 dark:border-slate-800/80">
                              <div className="text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400">{label}</div>
                              <div className="mt-0.5 text-xs sm:text-[13px] font-black leading-tight text-amber-600 dark:text-amber-300 [overflow-wrap:anywhere]">{value}</div>
                            </div>
                          ))}
                        </div>
                      </div>
                    </div>
                    {selectedNodeProfileError && <div className="mt-1 rounded-md border border-amber-400/40 bg-amber-400/10 px-2 py-1 text-xs font-bold text-amber-600 dark:text-amber-300">{selectedNodeProfileError}</div>}

                    {showRawTelemetry && (
                      <div className="absolute inset-1 z-40 flex min-h-0 flex-col overflow-hidden rounded-xl border border-violet-400/40 bg-white/95 shadow-2xl backdrop-blur-xl dark:bg-slate-950/95">
                        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-violet-400/25 px-3 py-1.5 bg-violet-500/10">
                          <div className="min-w-0">
                            <div className="truncate text-xs font-black uppercase tracking-[0.1em] text-violet-700 dark:text-violet-300">
                              All Telemetry Fields ({rawTelemetryEntries.length})
                            </div>
                            <div className="truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                              {rawTelemetrySourceLabel}
                            </div>
                            {rawTelemetryStaleNote && (
                              <div className="truncate text-[10px] font-bold text-amber-600 dark:text-amber-300">
                                {rawTelemetryStaleNote}
                              </div>
                            )}
                          </div>
                          <button
                            type="button"
                            onClick={() => setShowRawTelemetry(false)}
                            className="grid h-6 w-6 shrink-0 place-items-center rounded-md border border-slate-300 text-sm font-black text-slate-600 hover:bg-slate-200 active:scale-95 dark:border-slate-700 dark:text-slate-200 dark:hover:bg-slate-800 cursor-pointer"
                            aria-label="Close all telemetry fields"
                          >
                            ×
                          </button>
                        </div>
                        <div className="min-h-0 flex-1 overflow-y-auto p-2.5">
                          {rawTelemetryLoading && !rawTelemetryEntries.length && (
                            <div className="grid h-full place-items-center text-xs font-bold text-violet-600 dark:text-violet-300">
                              Loading telemetry…
                            </div>
                          )}
                          {rawTelemetryLoading && rawTelemetryEntries.length > 0 && (
                            <div className="mb-2 rounded-lg border border-cyan-400/30 bg-cyan-500/10 p-2 text-xs font-bold text-cyan-700 dark:text-cyan-200">
                              Refreshing live SELMOS telemetry. Keeping the last telemetry record on screen until the refresh finishes.
                            </div>
                          )}
                          {!rawTelemetryLoading && rawTelemetryError && !rawTelemetryEntries.length && (
                            <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
                              {rawTelemetryError}
                            </div>
                          )}
                          {!rawTelemetryLoading && rawTelemetryError && rawTelemetryEntries.length > 0 && (
                            <div className="mb-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-xs font-bold text-amber-700 dark:text-amber-200">
                              Live SELMOS raw telemetry is temporarily unavailable. Showing the latest stored lantern telemetry.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryError && isSelmosFallback && rawTelemetryEntries.length > 0 && (
                            <div className="mb-2 rounded-lg border border-amber-400/30 bg-amber-500/10 p-2 text-xs font-bold text-amber-700 dark:text-amber-200">
                              SELMOS status-history was unavailable for this refresh. Values supplied by the live or stored bulk fallback are shown; fields that endpoint does not provide remain null.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryError && selmosTelemetryMeta.providerPlaceholder && rawTelemetryEntries.length > 0 && (
                            <div className="mb-2 rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
                              SELMOS status-history returned ack_code FAKE for this node. The null fields below are present in the provider response and were not generated by this application.
                            </div>
                          )}
                          {!rawTelemetryLoading && !rawTelemetryEntries.length && (
                            <div className="grid h-full place-items-center text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                              No raw telemetry is available for this lantern.
                            </div>
                          )}
                          {rawTelemetryEntries.length > 0 && (
                            <div className="divide-y divide-slate-200/80 dark:divide-slate-800">
                              {rawTelemetryEntries.map(([field, value], index) => (
                                <div key={`${field}-${index}`} className="grid grid-cols-[minmax(120px,0.85fr)_minmax(0,1.15fr)] gap-2 py-1 text-xs">
                                  <div className="break-all font-black text-violet-700 dark:text-violet-300">{field}</div>
                                  <div className="break-all text-right font-mono font-bold text-slate-800 dark:text-slate-200" title={value}>{value}</div>
                                </div>
                              ))}
                            </div>
                          )}
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="flex flex-col justify-between min-h-0 min-w-0 rounded-xl border border-amber-400/25 bg-amber-50/35 p-2.5 shadow-sm shadow-amber-950/5 dark:border-amber-400/20 dark:bg-slate-900/45">
                    <div className="mb-1.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
                      <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white">Active Timetable</h3>
                      {profile && (
                        <div className="flex flex-wrap items-center justify-end gap-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                          <span>Profile <span className="text-slate-950 dark:text-white font-black">P{profileId}</span></span>
                          <GlowingBadge status="ACTIVE" pulse={false} className="text-[10px] px-2 py-0.5">
                            Active
                          </GlowingBadge>
                          <span>Expected <span className="text-slate-950 dark:text-white font-black">{expectedNow}</span></span>
                          <GlowingBadge status="ACTIVE" pulse={false} className="text-[10px] px-2 py-0.5">Group active</GlowingBadge>
                        </div>
                      )}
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
                      <div className="rounded-md border border-slate-200/70 bg-slate-50/50 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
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
