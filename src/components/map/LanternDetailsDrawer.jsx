/* eslint-disable react/prop-types */
import { Component, useEffect, useId, useMemo, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CalendarDays,
  History,
  X,
  Zap,
} from 'lucide-react';
import {
  CartesianGrid,
  Label,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getLatestHeartbeats } from '../../api/devices';
import { getLanternHeartbeatHistory, getLanternRuleTimeline } from '../../api/analytics';
import { LIGHT_VISION_OFFLINE_THRESHOLD_MS } from '../../utils/lanternStatus';
import {
  bucketTimetablePointsByHour,
  getMalaysiaDateParts,
  getNightKey,
  getTimetableClock,
  MINUTES_PER_DAY,
  NIGHT_WINDOW_MS,
  NIGHT_WINDOW_START_HOUR,
  parseHistoryTimestamp,
  TIMETABLE_WINDOW_START_MIN,
  toTimetableWindowMinutes,
} from '../../features/map/timetableNightClock';
import {
  isLitByMeasuredPower,
  resolveFullLoadWatts,
  resolveTimetableNightKey,
  shouldUseDerivedDutySeries,
  toOutputPercent,
} from '../../features/map/timetableActualSeries';
import { buildTelemetryTableRows } from '../../features/map/lanternTelemetryTable';
import { asArray } from '../../api/client';
import { listLanternFieldReports } from '../../api/fieldReports';
import { queryKeys } from '../../query/queryKeys';
import { useUiStore } from '../../store';
import { hasPermission } from '../../features/account/accountPermissions';
import FieldReportPanel from '../../features/map/components/FieldReportPanel';
import HistoricalStatusTimeline from './HistoricalStatusTimeline';
import { TIMELINE_CARRY_MS } from '../../features/map/historicalStatusTimeline';
import GlowingBadge from '../common/GlowingBadge';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from './mapPanelLayout';
import {
  getRuleStatePresentation,
  getStreetlightRuleLabel,
  getStreetlightRulePresentation,
  getStreetlightRuleWarning,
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
          {this.props.message || 'Unable to render lantern details for this record.'}
        </div>
      );
    }

    return this.props.children;
  }
}

/*
 * The right-hand column's three views. The Lantern Details card on the left
 * never changes with them; only this column does.
 */
const DETAIL_TAB_PRIMARY = 'primary';
const DETAIL_TAB_HISTORY = 'history';
const DETAIL_TAB_TELEMETRY = 'telemetry';
const DETAIL_TAB_FIELD_REPORT = 'field-report';

// Title and subtitle on the left, badges or controls on the right: the same
// header for all three views, so switching tabs never moves the chart.
const DetailPanelHeader = ({ title, subtitle, subtitleTitle, children }) => (
  <div className="mb-1.5 flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
    <div className="min-w-0 flex-1">
      <h3 className="text-xs sm:text-sm font-black leading-tight text-slate-900 dark:text-white">{title}</h3>
      {subtitle && (
        <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400" title={subtitleTitle || subtitle}>
          {subtitle}
        </p>
      )}
    </div>
    {children && (
      <div className="flex shrink-0 flex-wrap items-center justify-end gap-1.5">{children}</div>
    )}
  </div>
);

const TELEMETRY_STATUS_TONE_CLASS = {
  ok: 'text-emerald-600 dark:text-emerald-300',
  warn: 'text-amber-600 dark:text-amber-300',
  bad: 'text-rose-600 dark:text-rose-300',
};

// One line per field where the width allows: the plain name, then the raw
// field name it came from, muted, for whoever needs to match it to the feed.
const TelemetryTableRow = ({ row, known }) => (
  <tr className="text-[11px] leading-tight">
    <td className="px-2 py-[3px] align-top [overflow-wrap:anywhere]">
      <span className={`font-black text-slate-800 dark:text-slate-100 ${known ? '' : 'font-mono text-[10px]'}`}>
        {row.label}
      </span>
      {known && row.field !== row.label && (
        <span className="ml-1.5 font-mono text-[9px] font-bold text-slate-400 dark:text-slate-500">{row.field}</span>
      )}
    </td>
    <td
      className="px-2 py-[3px] text-right align-top font-mono font-bold text-slate-900 [overflow-wrap:anywhere] dark:text-white"
      title={row.empty ? 'No value in this record' : row.value}
    >
      {row.empty ? <span className="text-slate-400 dark:text-slate-500">—</span> : row.value}
    </td>
    <td className="px-2 py-[3px] align-top font-bold text-slate-500 dark:text-slate-400">{row.unit || '—'}</td>
    <td className={`px-2 py-[3px] align-top font-black [overflow-wrap:anywhere] ${row.status ? (TELEMETRY_STATUS_TONE_CLASS[row.tone] || 'text-slate-700 dark:text-slate-200') : 'text-slate-400 dark:text-slate-500'}`}>
      {row.status || '—'}
    </td>
  </tr>
);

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
  || row.ts_ms
  || row.timestamp_ms
  || row.timestamp
  || row.time_stamp
  || row.heartbeat_time
  || row.heartbeat_timestamp
  || row.event_time
  || row.observed_at
  || row.occurred_at
  || row.reported_time
  || row.source_timestamp
  || row.latest_update_at
  || row.updatedAt
  || row.refresh_time
  || row.generate_time
  || row.reported_at
  || row.updated_at
  ) : null
);

const getNumericTelemetryValue = (...values) => {
  for (const value of values) {
    if (value === null || value === undefined || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    const match = String(value).replace(/,/g, '').match(/[-+]?\d*\.?\d+(?:e[-+]?\d+)?/i);
    const number = match ? Number(match[0]) : NaN;
    if (Number.isFinite(number)) return number;
  }
  return null;
};

const normalizeTelemetryKey = (key) => String(key || '').toLowerCase().replace(/[^a-z0-9]/g, '');

const getHistoryMetric = (row = {}, keys = []) => {
  // Heartbeat-history responses are not all shaped alike. In particular,
  // device history commonly puts IRMS/PF under raw_telemetry (sometimes under
  // raw), while the compact analytics row keeps voltage/power at the top
  // level. Read all known envelopes and compare keys case-insensitively so the
  // tooltip uses the actual reading instead of treating it as absent.
  const nestedSources = [
    row,
    row.telemetry,
    row.electrical,
    row.reading,
    row.measurements,
    row.electrical_readings,
    row.electricalReadings,
    row.electrical_data,
    row.electricalData,
    row.raw_telemetry,
    row.rawTelemetry,
    row.raw,
    row.raw_data,
    row.rawData,
    row.latest_heartbeat,
    row.latestHeartbeat,
    row.heartbeat,
    row.telemetry_data,
    row.telemetryData,
    row.metrics,
    row.values,
    row.data,
    row.payload,
    row.evidence,
    row.details,
  ].filter((source) => source && typeof source === 'object' && !Array.isArray(source));
  const wantedKeys = new Set(keys.map(normalizeTelemetryKey));
  const values = nestedSources.flatMap((source) => Object.entries(source)
    .filter(([key]) => wantedKeys.has(normalizeTelemetryKey(key)))
    .map(([, value]) => value));
  return getNumericTelemetryValue(...values);
};

/*
 * getRowTimestamp can return `ts_ms` -- epoch milliseconds as a NUMBER, which
 * is what the heartbeat feed actually supplies for most nodes. Date.parse only
 * accepts strings, so every bare Date.parse on one of these values silently
 * returned NaN. Use this everywhere such a value is turned into a time.
 */
const formatHistoryMetric = (value, decimals, unit = '') => (
  Number.isFinite(value) ? `${value.toFixed(decimals)}${unit}` : '--'
);

/*
 * Heartbeat history is read as a NIGHT, not as a calendar day: the window runs
 * 18:00 on its start date to 18:00 the next day, so a single switch-on/
 * switch-off cycle sits unbroken in the middle of the plot instead of being
 * cut in half at midnight. `nightKey` below is the window's START date, which
 * is what the date picker binds to.
 */
const getNightWindowStart = (nightKey) => {
  if (!nightKey) return NaN;
  const midnight = new Date(`${nightKey}T00:00:00+08:00`).getTime();
  return Number.isFinite(midnight)
    ? midnight + NIGHT_WINDOW_START_HOUR * 60 * 60 * 1000
    : NaN;
};

// `compact` drops the year so the caption stays on one line in the drawer; the
// full range (with year) is kept for the element's title.
const formatNightWindowLabel = (nightKey, { compact = false } = {}) => {
  const start = getNightWindowStart(nightKey);
  if (!Number.isFinite(start)) return '';
  const startParts = getMalaysiaDateParts(start);
  const endParts = getMalaysiaDateParts(start + NIGHT_WINDOW_MS);
  if (!startParts || !endParts) return '';
  const label = (parts) => (compact ? parts.dateLabel.replace(/\s\d{4}$/, '') : parts.dateLabel);
  return `${label(startParts)} 18:00 \u2192 ${label(endParts)} 18:00`;
};

/*
 * The Active Timetable reads the SAME 24 hours as the heartbeat history chart:
 * 18:00 to 18:00 the next day. It used to run noon-to-noon, which put the
 * switch-on and switch-off near the middle but started the window six hours
 * before anything happens, and meant the two charts in this drawer could not
 * be read against each other at all -- the same evening sat at different x
 * positions in each.
 *
 * Both are minutes-of-day on a 1440 clock, with anything before 18:00 pushed
 * into the next day so one night is contiguous.
 */
const TIMETABLE_WINDOW_END_MIN = TIMETABLE_WINDOW_START_MIN + MINUTES_PER_DAY;
const TIMETABLE_WINDOW_EDGE_LABEL = '18:00';

// Minute-of-day (as the timetable profile states it) to its position inside the
// 18:00-to-18:00 window, so 07:00 lands on the far side of midnight.
const minuteOfDayToWindowMs = (windowStart, minutes) => {
  if (!Number.isFinite(windowStart) || !Number.isFinite(minutes)) return NaN;
  const offset = (((minutes - NIGHT_WINDOW_START_HOUR * 60) % MINUTES_PER_DAY) + MINUTES_PER_DAY)
    % MINUTES_PER_DAY;
  return windowStart + offset * 60 * 1000;
};

/*
 * The scheduled ON band, plus whichever OFF stretch is wide enough to carry a
 * label. A profile with no usable ON/OFF time simply gets no shading -- the
 * chart never invents a schedule it was not given.
 */
const buildScheduleBands = (windowStart, onMinutes, offMinutes) => {
  const windowEnd = windowStart + NIGHT_WINDOW_MS;
  const onAt = minuteOfDayToWindowMs(windowStart, onMinutes);
  const offAt = minuteOfDayToWindowMs(windowStart, offMinutes);
  if (!Number.isFinite(onAt)) return { on: null, off: null };

  const onEnd = Number.isFinite(offAt) && offAt > onAt ? offAt : windowEnd;
  const leading = { x1: windowStart, x2: onAt };
  const trailing = { x1: onEnd, x2: windowEnd };
  const widestOff = (trailing.x2 - trailing.x1) >= (leading.x2 - leading.x1) ? trailing : leading;

  return {
    on: { x1: onAt, x2: onEnd },
    // Below roughly an hour wide the label would overprint the band edge.
    off: widestOff.x2 - widestOff.x1 >= 60 * 60 * 1000 ? widestOff : null,
  };
};

const getChartDomain = (values, { includeZero = false, floor = null } = {}) => {
  const finiteValues = values.filter((value) => Number.isFinite(value));
  if (!finiteValues.length) return [0, 1];
  const min = Math.min(...finiteValues);
  const max = Math.max(...finiteValues);
  const spread = Math.max(max - min, Math.abs(max) * 0.04, 1);
  const low = includeZero ? Math.min(0, min) : min - spread * 0.08;
  return [floor === null ? low : Math.max(floor, low), max + spread * 0.08];
};

// Enough decimals that neighbouring ticks never print the same label. A lantern
// switched off for the day reads a fraction of a volt and draws ~0 W, and
// whole-number ticks printed "0V 0V 1V 1V" down the axis.
const axisTickDecimals = ([low, high] = []) => {
  const span = Math.abs(Number(high) - Number(low));
  if (!Number.isFinite(span) || span >= 20) return 0;
  return span >= 2 ? 1 : 2;
};

const normalizeElectricalHistoryRows = (rows = []) => rows
  .map((row, index) => {
    const timestamp = getRowTimestamp(row);
    const timestampMs = parseHistoryTimestamp(timestamp);
    const dateParts = getMalaysiaDateParts(timestampMs);
    if (!dateParts) return null;

    return {
      key: `${timestampMs}-${index}`,
      timestampMs,
      timestamp: dateParts.timeLabel,
      // nightKey groups the reading into an 18:00-to-18:00 window; dateKey /
      // dateLabel stay the reading's real calendar date for the tooltip.
      nightKey: getNightKey(dateParts),
      dateKey: dateParts.dateKey,
      dateLabel: dateParts.dateLabel,
      voltage: getHistoryMetric(row, ['vrms', 'voltage_v', 'voltage', 'voltage_rms', 'v_rms', 'line_voltage', 'mains_voltage', 'raw_vrms', 'raw_voltage', 'voltage_value']),
      current: getHistoryMetric(row, ['irms', 'current_a', 'current', 'current_amp', 'current_amps', 'current_rms', 'i_rms', 'load_current', 'raw_irms', 'raw_current', 'current_value', 'amperage']),
      power: getHistoryMetric(row, ['power_w', 'pwr', 'active_power_w', 'powerW', 'power', 'active_power', 'raw_pwr', 'raw_power', 'power_value']),
      powerFactor: getHistoryMetric(row, ['pf', 'power_factor', 'powerFactor', 'power_factor_value', 'powerfactor', 'pf_value', 'raw_pf', 'raw_power_factor', 'pf_raw', 'power_factor_raw', 'power_factor_ratio', 'cos_phi', 'cosphi']),
      // SELMOS's bulk feed carries no power factor, so most readings have one
      // computed from P/(V*I) rather than reported by the controller. Keep the
      // distinction so the tooltip can say which it is showing.
      powerFactorSource: row.pf_source || row.power_factor_source || null,
    };
  })
  .filter(Boolean)
  .sort((a, b) => a.timestampMs - b.timestampMs);

const ElectricalHistoryTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const readings = [
    ['Voltage', formatHistoryMetric(point.voltage, 2, 'V')],
    ['Current', formatHistoryMetric(point.current, 3, 'A')],
    ['Power', formatHistoryMetric(point.power, 2, 'W')],
    [
      point.powerFactorSource === 'derived' ? 'Power Factor *' : 'Power Factor',
      formatHistoryMetric(point.powerFactor, 3),
    ],
  ];

  return (
    <div className="min-w-[148px] rounded-lg border border-cyan-400/40 bg-slate-950/95 px-2.5 py-2 text-white shadow-2xl backdrop-blur-md">
      <div className="mb-1.5 border-b border-slate-700 pb-1 text-[10px] font-black uppercase tracking-[0.08em] text-cyan-300">
        {point.dateLabel} · {point.timestamp}
      </div>
      <div className="space-y-1">
        {readings.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 text-[11px]">
            <span className="font-bold text-slate-300">{label}</span>
            <span className="font-black text-white">{value}</span>
          </div>
        ))}
      </div>
      {point.powerFactorSource === 'derived' && (
        <div className="mt-1.5 border-t border-slate-700 pt-1 text-[9px] font-bold uppercase tracking-[0.05em] text-slate-400">
          * derived from P / (V &times; I)
        </div>
      )}
    </div>
  );
};

/*
 * Recharts centres a ReferenceArea's built-in label whatever `position` it is
 * given, which makes the ON and OFF captions overprint each other as soon as
 * the ON band ends near the middle of a ~360px-wide drawer chart. Rendering
 * the caption ourselves anchors each one to the OUTER edge of its own band and
 * lets it fall back to a shorter wording (or drop out entirely) when the band
 * is too narrow to read.
 */
const BAND_LABEL_CHAR_WIDTH = 5.9;
const BAND_LABEL_PADDING = 5;
const BAND_GLYPH_SIZE = 9;
const BAND_GLYPH_GAP = 3;

/*
 * Drawn as paths rather than as emoji: SVG text in this chart has no
 * guaranteed emoji font, and a tofu box next to the caption reads worse than
 * no glyph at all. Both are on a 24-unit grid so they scale together.
 */
const ScheduleBandGlyph = ({ glyph, x, y, fill }) => (
  <g
    transform={`translate(${x} ${y}) scale(${BAND_GLYPH_SIZE / 24})`}
    fill="none"
    stroke={fill}
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {glyph === 'moon' ? (
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" fill={fill} stroke="none" />
    ) : (
      <>
        <circle cx="12" cy="12" r="5" fill={fill} stroke="none" />
        <path
          strokeWidth="3.2"
          d="M12 1.8v2.6M12 19.6v2.6M4.2 4.2l1.9 1.9M17.9 17.9l1.9 1.9M1.8 12h2.6M19.6 12h2.6M6.1 17.9l-1.9 1.9M19.8 4.2l-1.9 1.9"
        />
      </>
    )}
  </g>
);

const ScheduleBandLabel = ({ viewBox, options = [], fill, align = 'start', glyph = null }) => {
  const { x = 0, y = 0, width = 0 } = viewBox || {};
  const glyphWidth = glyph ? BAND_GLYPH_SIZE + BAND_GLYPH_GAP : 0;
  const usableWidth = width - BAND_LABEL_PADDING * 2 - glyphWidth;
  const text = options.find((option) => option.length * BAND_LABEL_CHAR_WIDTH <= usableWidth);
  if (!text) return null;

  // Glyph and caption are placed as one block so `align` positions both.
  const blockWidth = glyphWidth + text.length * BAND_LABEL_CHAR_WIDTH;
  const blockStart = align === 'end'
    ? x + width - BAND_LABEL_PADDING - blockWidth
    : x + BAND_LABEL_PADDING;
  /*
   * Above the plot, in the chart's top margin -- not inside the band. Power
   * sits pinned at its maximum for the whole scheduled-ON period on a healthy
   * lantern, so a caption drawn inside the band is printed straight through
   * the orange series and its dots.
   */
  const baseline = y - 9;

  return (
    <g>
      {glyph && (
        <ScheduleBandGlyph
          glyph={glyph}
          x={blockStart}
          y={baseline - BAND_GLYPH_SIZE + 1}
          fill={fill}
        />
      )}
      <text
        x={blockStart + glyphWidth}
        y={baseline}
        textAnchor="start"
        fill={fill}
        fontSize={9}
        fontWeight={800}
        letterSpacing="0.06em"
      >
        {text}
      </text>
    </g>
  );
};

function ElectricalHistoryChart({
  rows = [],
  selectedNight = '',
  scheduleOnMinutes = null,
  scheduleOffMinutes = null,
}) {
  const chartRows = rows.filter((row) => !selectedNight || row.nightKey === selectedNight);

  if (!chartRows.length) {
    return (
      <div className="grid min-h-[100px] flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        No electrical readings were recorded in this 18:00 to 18:00 window.
      </div>
    );
  }

  const windowStart = getNightWindowStart(selectedNight || chartRows[0].nightKey);
  const windowEnd = windowStart + NIGHT_WINDOW_MS;
  const voltageDomain = getChartDomain(chartRows.map((row) => row.voltage), { floor: 0 });
  const powerDomain = getChartDomain(chartRows.map((row) => row.power), { includeZero: true, floor: 0 });
  const voltageTickDecimals = axisTickDecimals(voltageDomain);
  const powerTickDecimals = axisTickDecimals(powerDomain);
  // Nine ticks, three hours apart: 18, 21, 00, 03, 06, 09, 12, 15, 18.
  const timeTicks = Number.isFinite(windowStart)
    ? Array.from({ length: 9 }, (_, index) => windowStart + index * 3 * 60 * 60 * 1000)
    : undefined;
  const scheduleBands = Number.isFinite(windowStart)
    ? buildScheduleBands(windowStart, scheduleOnMinutes, scheduleOffMinutes)
    : { on: null, off: null };

  return (
    // Same card as the Active Timetable's chart, so the two read as one family
    // when the tabs are switched: same frame, same 18:00-to-18:00 axis, same
    // legend strip along the bottom.
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 px-1 pt-1 dark:bg-slate-950/45">
      {/* The plot takes whatever height is left after the header, the date row
          and the legend, so the panel never scrolls: a fixed height here is
          what pushed the legend below the fold. min-h keeps it readable if the
          drawer is ever made very short. */}
      <div className="min-h-[100px] w-full flex-1">
        {/* A positive initial size: the default (-1 x -1) makes Recharts log a
            "width(-1) and height(-1)" warning on every mount before it has
            measured the box. */}
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
          <LineChart data={chartRows} margin={{ top: 20, right: 6, bottom: 8, left: 6 }}>
            <CartesianGrid strokeDasharray="3 3" stroke="rgba(148,163,184,0.18)" />
            <XAxis
              dataKey="timestampMs"
              type="number"
              domain={Number.isFinite(windowStart) ? [windowStart, windowEnd] : ['dataMin', 'dataMax']}
              ticks={timeTicks}
              tickFormatter={(value) => getMalaysiaDateParts(Number(value))?.timeLabel || ''}
              tick={{ fill: '#94a3b8', fontSize: 9, fontWeight: 700 }}
              axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
              tickLine={false}
              /*
               * The nine 3-hourly labels are the point of this axis, so they
               * are pinned with interval={0}: Recharts' own overlap avoidance
               * drops them unevenly at drawer width (18:00, 21:00, 03:00,
               * 09:00 ...), which reads as missing data rather than as a
               * thinned axis. A 9px label keeps all nine clear of each other.
               */
              interval={0}
            />
            <YAxis
              yAxisId="voltage"
              orientation="left"
              domain={voltageDomain}
              tickFormatter={(value) => `${Number(value).toFixed(voltageTickDecimals)}V`}
              tick={{ fill: '#38bdf8', fontSize: 10, fontWeight: 800 }}
              axisLine={{ stroke: '#38bdf8', strokeOpacity: 0.5 }}
              tickLine={false}
              width={46}
            >
              <Label
                value="Voltage (V)"
                angle={-90}
                position="insideLeft"
                style={{ fill: '#38bdf8', fontSize: 9, fontWeight: 800, textAnchor: 'middle' }}
              />
            </YAxis>
            <YAxis
              yAxisId="power"
              orientation="right"
              domain={powerDomain}
              tickFormatter={(value) => `${Number(value).toFixed(powerTickDecimals)}W`}
              tick={{ fill: '#f59e0b', fontSize: 10, fontWeight: 800 }}
              axisLine={{ stroke: '#f59e0b', strokeOpacity: 0.5 }}
              tickLine={false}
              width={46}
            >
              <Label
                value="Power (W)"
                angle={90}
                position="insideRight"
                style={{ fill: '#f59e0b', fontSize: 9, fontWeight: 800, textAnchor: 'middle' }}
              />
            </YAxis>
            {/* Shading sits before the lines so it paints behind them. */}
            {scheduleBands.on && (
              <ReferenceArea
                yAxisId="voltage"
                x1={scheduleBands.on.x1}
                x2={scheduleBands.on.x2}
                fill="#22d3ee"
                fillOpacity={0.1}
                stroke="#22d3ee"
                strokeOpacity={0.28}
                strokeDasharray="3 3"
                label={(
                  <ScheduleBandLabel
                    options={['SCHEDULED ON PERIOD', 'SCHEDULED ON', 'ON']}
                    fill="#67e8f9"
                    align="start"
                    glyph="moon"
                  />
                )}
              />
            )}
            {scheduleBands.off && (
              <ReferenceArea
                yAxisId="voltage"
                x1={scheduleBands.off.x1}
                x2={scheduleBands.off.x2}
                fill="none"
                stroke="none"
                label={(
                  <ScheduleBandLabel
                    options={['SCHEDULED OFF PERIOD', 'SCHEDULED OFF', 'OFF']}
                    fill="#94a3b8"
                    align="end"
                    glyph="sun"
                  />
                )}
              />
            )}
            <Tooltip
              content={<ElectricalHistoryTooltip />}
              cursor={{ stroke: '#22d3ee', strokeDasharray: '4 4' }}
              wrapperStyle={{ outline: 'none', zIndex: 50 }}
            />
            <Line yAxisId="voltage" type="monotone" dataKey="voltage" stroke="#38bdf8" strokeWidth={2} dot={{ r: 2.5, fill: '#0f172a', strokeWidth: 1.5 }} activeDot={{ r: 5, strokeWidth: 2 }} connectNulls name="Voltage" />
            <Line yAxisId="power" type="monotone" dataKey="power" stroke="#f59e0b" strokeWidth={2} dot={{ r: 2.5, fill: '#0f172a', strokeWidth: 1.5 }} activeDot={{ r: 5, strokeWidth: 2 }} connectNulls name="Power" />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200/70 px-2 py-1 text-[9px] font-black uppercase tracking-[0.06em] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        {[['Voltage (V)', '#38bdf8'], ['Power (W)', '#f59e0b']].map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
        <span className="normal-case tracking-normal text-slate-400 dark:text-slate-500">Hover a point for current and power factor</span>
        <span className="ml-auto normal-case tracking-normal text-slate-400 dark:text-slate-500">{chartRows.length} heartbeat{chartRows.length === 1 ? '' : 's'}</span>
      </div>
    </div>
  );
}

const getLatestTelemetryRow = (history = []) => {
  const rows = Array.isArray(history)
    ? history.filter((row) => row && !Array.isArray(row) && typeof row === 'object')
    : [];
  if (!rows.length) return null;

  return rows.reduce((latest, row) => {
    const latestTime = parseHistoryTimestamp(getRowTimestamp(latest));
    const rowTime = parseHistoryTimestamp(getRowTimestamp(row));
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
      const clock = getTimetableClock(timestamp);
      const value = getActualBrightnessValue(row);
      if (!clock || value === null) return null;
      return {
        key: `${timestamp || 'actual'}-${index}`,
        minutes: clock.minutes,
        timestampMs: clock.timestampMs,
        nightKey: clock.nightKey,
        dateLabel: clock.dateLabel,
        value,
        time: formatAxisTime(clock.minutes),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.timestampMs - b.timestampMs);

  const fallbackValue = getActualBrightnessValue(fallbackNode);
  const fallbackClock = getTimetableClock(fallbackAt);
  if (fallbackValue !== null && fallbackClock) {
    // Same minute of the same night means the same reading, whatever the two
    // sides call the dim level -- the stored row keeps the slot, so the live
    // value can never turn up as a second point sitting on top of it.
    const duplicateFallback = points.some((point) => (
      point.nightKey === fallbackClock.nightKey
      && Math.abs(point.minutes - fallbackClock.minutes) < 1
    ));
    if (!duplicateFallback) {
      points.push({
        key: 'latest-actual',
        minutes: fallbackClock.minutes,
        timestampMs: fallbackClock.timestampMs,
        nightKey: fallbackClock.nightKey,
        dateLabel: fallbackClock.dateLabel,
        value: fallbackValue,
        time: formatAxisTime(fallbackClock.minutes),
        // The live reading, not a stored one: drawn, but never counted as
        // history when TimetableChart picks which series to plot.
        synthetic: true,
      });
      points.sort((a, b) => a.timestampMs - b.timestampMs);
    }
  }

  return points;
};

/*
 * The historical half of the Active Timetable's actual series.
 *
 * No per-lantern history endpoint carries a dim level. Every row the heartbeat
 * history returns is {timestamp, received_at, source, ack_code, power_w, vrms,
 * irms, pf} -- checked across SELMOS_DB and CANONICAL_HEARTBEAT_V1 rows alike.
 * So what can honestly be tracked across the night is the power the lamp was
 * drawing. These points carry the watts and whether they are lamp output
 * (`lit`); TimetableChart turns them into percent of this lantern's own full
 * output (see resolveFullLoadWatts) -- NOT a reported dim reading. They are
 * labelled as derived everywhere they surface, for the same reason a derived
 * power factor is -- see selmosService and `powerFactorSource`.
 *
 * Why this exists at all: the timetable's actual series used to come from
 * `getHeartbeatHistory`, which calls /devices/heatmap-replay -- a city-wide,
 * frame-bucketed endpoint that IGNORES the eui64/node_id it is passed and
 * answers with whatever lanterns fall in each frame. For a given lantern it
 * yields nothing, so the chart fell back to the single live reading and the
 * legend read "1 point". That is why one dot sat at the current time and
 * nothing before it.
 */
const getRawDerivedDutyPoints = (rows = []) => (Array.isArray(rows) ? rows : [])
  .map((row, index) => {
    const clock = getTimetableClock(getRowTimestamp(row));
    const power = getHistoryMetric(row, ['power_w', 'pwr', 'active_power_w', 'power', 'active_power']);
    if (!clock || !Number.isFinite(power)) return null;
    return {
      key: `duty-${clock.timestampMs}-${index}`,
      minutes: clock.minutes,
      timestampMs: clock.timestampMs,
      nightKey: clock.nightKey,
      dateLabel: clock.dateLabel,
      value: isLitByMeasuredPower(power) ? 100 : 0,
      lit: isLitByMeasuredPower(power),
      watts: power,
      derived: true,
      time: formatAxisTime(clock.minutes),
    };
  })
  .filter(Boolean)
  .sort((a, b) => a.timestampMs - b.timestampMs);

const buildExpectedDayPoints = (stages = []) => {
  if (!Array.isArray(stages)) return [];
  const enabledStages = stages
    .filter((stage) => stage && stage.enabled && stage.minutes !== null && stage.value !== null)
    .map((stage) => {
      return {
        ...stage,
        minutes: toTimetableWindowMinutes(stage.minutes),
      };
    })
    .sort((a, b) => a.minutes - b.minutes);

  if (enabledStages.length < 2) return [];

  const firstValue = enabledStages[enabledStages.length - 1].value;
  const endValue = enabledStages[enabledStages.length - 1].value;
  const points = [
    {
      key: 'day-start',
      label: TIMETABLE_WINDOW_EDGE_LABEL,
      time: TIMETABLE_WINDOW_EDGE_LABEL,
      dim: `${firstValue}%`,
      minutes: TIMETABLE_WINDOW_START_MIN,
      value: firstValue,
    },
    ...enabledStages,
  ];

  if (!enabledStages.some((stage) => stage.minutes === TIMETABLE_WINDOW_END_MIN)) {
    points.push({
      key: 'day-end',
      label: TIMETABLE_WINDOW_EDGE_LABEL,
      time: TIMETABLE_WINDOW_EDGE_LABEL,
      dim: `${endValue}%`,
      minutes: TIMETABLE_WINDOW_END_MIN,
      value: endValue,
    });
  }

  return points.filter((point, index, list) => index === 0 || point.minutes !== list[index - 1].minutes);
};

function TimetableChart({
  stages,
  actualHistory,
  actualNode,
  actualAt,
  actualSeriesLabel = 'Reported dim',
  dutyHistoryRows,
  isNarrow,
}) {
  const [hoveredPoint, setHoveredPoint] = useState(null);

  const expectedPoints = buildExpectedDayPoints(stages);
  const reportedRaw = getRawActualHistoryPoints(actualHistory, actualNode, actualAt);
  const derivedRaw = getRawDerivedDutyPoints(dutyHistoryRows);
  /*
   * ONE night on the chart, chosen before anything is bucketed into hours.
   *
   * The heartbeat history window is two days wide, so these rows routinely
   * span two nights; the x axis is a single 18:00-to-18:00 clock and cannot
   * represent both. The night is taken from the newest STORED reading, so the
   * chart follows the data rather than the wall clock, and the live reading
   * joins it only when it falls in that same night -- it is one dot, and it
   * must not be able to discard a whole night of readings that predates it.
   */
  const nightKey = resolveTimetableNightKey({
    rowNightKeys: [...derivedRaw, ...reportedRaw.filter((point) => !point.synthetic)]
      .map((point) => point.nightKey),
    liveNightKey: reportedRaw.find((point) => point.synthetic)?.nightKey || null,
  });
  const onChartNight = (point) => !nightKey || point.nightKey === nightKey;
  const reportedPoints = bucketTimetablePointsByHour(reportedRaw.filter(onChartNight), 'actual-hour');
  const derivedPoints = bucketTimetablePointsByHour(derivedRaw.filter(onChartNight), 'duty-hour');
  /*
   * Whichever series actually covers the night wins. Both are bucketed to one
   * point per hour, so their lengths ARE the hours each one covers -- except
   * that the reported series also carries one synthetic point for the live
   * reading (see getRawActualHistoryPoints), which is not history and so does
   * not count towards its coverage.
   *
   * A reported dim level is better than LIT/UNLIT inferred from watts, so the
   * reported series still wins the moment it genuinely spans more hours. What
   * it may not do is replace a night of readings with the current one.
   *
   * This used to be `reportedPoints.length <= 1`, which counted the synthetic
   * point: a lantern whose only stored dim level is the live one scored 2 and
   * won. Since that stored row lands a beat after the derived track (SELMOS
   * telemetry resolves to a single canonical row, and the non-SELMOS heartbeat
   * history yields almost nothing per lantern), the chart drew the full night
   * and then dropped to two dots at the live reading a second later.
   */
  const usingDerivedSeries = shouldUseDerivedDutySeries(reportedPoints, derivedPoints);
  /*
   * The derived track goes on the dim-level axis as percent of this lantern's
   * full output, scaled by its own draw during the profile's 100% hours (the
   * raw readings, not the hourly buckets, so every reading is a sample).
   *
   * Without that reference a lit reading has no honest percentage. An all-dark
   * night needs none -- standby is 0% at any scale -- but lit readings with no
   * reference leave the axis entirely and become an ON/OFF strip under the
   * plot, rather than a 0/100 line that reads as a dim level.
   */
  const fullLoadWatts = usingDerivedSeries
    ? resolveFullLoadWatts(derivedRaw.filter(onChartNight), expectedPoints)
    : null;
  const derivedAsStrip = usingDerivedSeries
    && fullLoadWatts === null
    && derivedPoints.some((point) => point.lit);
  const stripPoints = derivedAsStrip ? derivedPoints : [];
  const actualPoints = !usingDerivedSeries
    ? reportedPoints
    : derivedAsStrip
      ? []
      : derivedPoints.map((point) => ({ ...point, value: toOutputPercent(point.watts, fullLoadWatts) ?? 0 }));
  const seriesLabel = !usingDerivedSeries
    ? actualSeriesLabel
    : derivedAsStrip
      ? 'Lit (from power)'
      : fullLoadWatts === null
        ? 'Output (from power)'
        : `Output ≈ power ÷ ${Math.round(fullLoadWatts)}W`;
  const viewWidth = 620;
  const viewHeight = 165;
  const stripHeight = 8;
  const padding = { top: 10, right: 14, bottom: derivedAsStrip ? 22 + stripHeight + 4 : 22, left: 38 };
  const plotWidth = viewWidth - padding.left - padding.right;
  const plotHeight = viewHeight - padding.top - padding.bottom;

  if (expectedPoints.length < 2) {
    return (
      <div className="rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Not enough timetable points to draw chart.
      </div>
    );
  }

  const start = TIMETABLE_WINDOW_START_MIN;
  const end = TIMETABLE_WINDOW_END_MIN;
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
  // Stepped, like the expected line: a reading holds until the next one. A
  // straight segment between an unlit hour and a lit one drew a ramp that
  // looked like a dimming curve and was only interpolation.
  const actualPath = actualPoints.reduce((path, point, index) => {
    const x = xFor(point.minutes);
    const y = yFor(point.value);
    return index === 0 ? `M ${x} ${y}` : `${path} H ${x} V ${y}`;
  }, '');
  const stripY = baselineY + 4;
  const stripSegments = stripPoints.map((point, index) => {
    const next = stripPoints[index + 1];
    const until = next ? next.minutes : Math.min(end, point.minutes + 60);
    return { point, x: xFor(point.minutes), width: Math.max(1, xFor(until) - xFor(point.minutes)) };
  });
  const yTicks = [100, 75, 50, 25, 0];
  const xTicks = Array.from({ length: 9 }, (_, index) => start + index * 180)
    .filter((_, index, array) => !isNarrow || index === 0 || index === array.length - 1 || index % 2 === 0);
  const latestActual = actualPoints[actualPoints.length - 1] || null;
  const latestStrip = stripPoints[stripPoints.length - 1] || null;

  return (
    <div className="flex h-full min-h-[140px] sm:min-h-0 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 dark:bg-slate-950/45">
      <svg viewBox={`0 0 ${viewWidth} ${viewHeight}`} className="block min-h-0 flex-1 w-full" role="img" aria-label="24 hour expected profile and actual output chart">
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
                stroke="#22d3ee" 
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
              // A derived point states the reading it was derived FROM, so it
              // can never be read as a dim level the lantern reported.
              label: point.derived ? `P = ${point.watts.toFixed(1)}W` : 'Actual',
              dim: point.derived && !point.lit ? `${point.value}% (standby)` : `${point.value}%`,
              series: 'actual',
            })}
            onMouseLeave={() => setHoveredPoint(null)}
          />
        ))}

        {stripSegments.map(({ point, x, width }) => (
          <rect
            key={`strip-${point.key}`}
            x={x}
            y={stripY}
            width={width}
            height={stripHeight}
            rx="1.5"
            fill={point.lit ? '#f59e0b' : '#334155'}
            className="cursor-pointer"
            onMouseEnter={() => setHoveredPoint({
              ...point,
              x: x + width / 2,
              y: stripY,
              value: 0,
              label: `P = ${point.watts.toFixed(1)}W`,
              dim: point.lit ? 'Lit' : 'Unlit',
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
                    <div className="text-[11px] font-black leading-none text-white">
                      {hoveredPoint.dateLabel ? `${hoveredPoint.dateLabel} ${hoveredPoint.time}` : hoveredPoint.time}
                    </div>
                    <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-300">
                      <span className={`h-2 w-2 shrink-0 rounded-[2px] ${isActual ? 'bg-amber-500' : 'bg-[#38bdf8]'}`}></span>
                      <span>
                        {isActual ? seriesLabel : 'Expected'}: {hoveredPoint.dim} <span className="font-normal text-slate-400">({hoveredPoint.label})</span>
                      </span>
                    </div>
                  </div>
                </div>
              </foreignObject>
            );
          })()
        )}
      </svg>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-slate-200/70 px-2 py-1 text-[9px] font-black uppercase tracking-[0.06em] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
          Expected dim
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
          <span className="min-w-0">
            {seriesLabel}
            <span className="normal-case tracking-normal text-slate-400 dark:text-slate-500">
              {derivedAsStrip ? (
                <>
                  {' · '}{stripPoints.length} point{stripPoints.length === 1 ? '' : 's'} · no 100% reading to scale by{latestStrip ? ` · latest ${latestStrip.lit ? 'lit' : 'unlit'} @ ${latestStrip.dateLabel ? `${latestStrip.dateLabel} ` : ''}${latestStrip.time}` : ''}
                </>
              ) : (
                <>
                  {' · '}{actualPoints.length ? `${actualPoints.length} point${actualPoints.length === 1 ? '' : 's'}` : '--'}{latestActual ? ` · latest ${latestActual.value}% @ ${latestActual.dateLabel ? `${latestActual.dateLabel} ` : ''}${latestActual.time}` : ''}
                </>
              )}
            </span>
          </span>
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
  // Which view the right-hand column shows. The Lantern Details card on the
  // left is the same whichever one is selected.
  const [activeDetailTab, setActiveDetailTab] = useState(DETAIL_TAB_PRIMARY);
  const detailTabIdPrefix = useId();
  const showHeartbeatHistory = activeDetailTab === DETAIL_TAB_HISTORY;
  const [heartbeatHistoryDate, setHeartbeatHistoryDate] = useState('');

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

  /*
   * The lantern's own aliases, as a stable comma-joined identity key.
   *
   * This is the query key AND the request param: canonical_node_observations
   * keys on identity_key, and a lantern can be known by more than one of
   * node_id / eui64 / lantern_id depending on which stream last reported it.
   * Passing every alias the drawer already has is free on the backend (one
   * indexed `IN (...)` match instead of an equality check) and means this
   * never has to guess which single field is the "right" one for a given
   * node class.
   */
  const heartbeatHistoryIdentities = useMemo(() => {
    if (!selectedNode) return '';
    const candidates = [selectedNode.node_id, selectedNode.eui64, selectedNode.lantern_id]
      .map((value) => String(value ?? '').trim())
      .filter(Boolean);
    return [...new Set(candidates.map((value) => value.toUpperCase()))].join(',');
  }, [selectedNode]);

  /*
   * Fetched ONLY while the history panel is open, via `enabled` -- selecting
   * a lantern never triggers this, and closing the panel does not refetch it
   * on reopen within staleTime. This is the deliberate opposite of the
   * drawer's existing telemetry fetches above, which run unconditionally on
   * every selection; see the note on lanternHeartbeatHistory in
   * analyticsController.js for why that pattern is expensive and this one
   * is not. A one-minute staleTime is generous for a historical record that
   * does not change once written, and there is no refetchInterval -- nothing
   * here should ever poll while the panel sits open.
   */
  /*
   * Two widths, one query. The panel wants a month to page through; the Active
   * Timetable only needs the night on screen, and it is always visible -- so
   * the narrow window runs on selection and the wide one only when the panel
   * is open. Both are the same identity-indexed lookup (~5ms warm), which is
   * what makes running it on selection affordable at all; the thing that was
   * never affordable is the full-city scan the timetable used to depend on.
   */
  /*
   * A THIRD width, for the Historical page: the reviewed 24-hour window, asked
   * for by absolute bounds rather than as a lookback from now.
   *
   * `days` cannot express it. A night three weeks back is inside days=30, but
   * the endpoint answers newest-first under a row cap, so a 500-row reply
   * never reaches it -- the timeline would draw an empty night and call it No
   * Data. The window opens TIMELINE_CARRY_MS early on purpose: the reading
   * that tells the panel what state 18:00 opened in is the last one BEFORE
   * 18:00, and without it every review starts with a gap that did not happen.
   */
  const historicalWindow = useMemo(() => {
    const start = Number(historyContext?.windowStartMs);
    const end = Number(historyContext?.windowEndMs);
    if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return null;
    return {
      startMs: start,
      endMs: end,
      from: new Date(start - TIMELINE_CARRY_MS).toISOString(),
      to: new Date(end).toISOString(),
    };
  }, [historyContext?.windowStartMs, historyContext?.windowEndMs]);

  const heartbeatHistoryWindow = historicalWindow
    ? { from: historicalWindow.from, to: historicalWindow.to, limit: 500 }
    : (showHeartbeatHistory ? { days: 30, limit: 2000 } : { days: 2, limit: 300 });
  const heartbeatHistoryQuery = useQuery({
    queryKey: [
      'lantern-heartbeat-history',
      heartbeatHistoryIdentities,
      heartbeatHistoryWindow.days || null,
      heartbeatHistoryWindow.from || null,
      heartbeatHistoryWindow.to || null,
      heartbeatHistoryWindow.limit,
    ],
    queryFn: ({ signal }) => getLanternHeartbeatHistory({
      identities: heartbeatHistoryIdentities,
      ...(heartbeatHistoryWindow.from
        ? { from: heartbeatHistoryWindow.from, to: heartbeatHistoryWindow.to }
        : { days: heartbeatHistoryWindow.days }),
      // Keep enough rows for a useful day-by-day view when the endpoint allows
      // it; the UI still respects the server's truncated response metadata.
      limit: heartbeatHistoryWindow.limit,
      signal,
    }),
    enabled: Boolean(heartbeatHistoryIdentities),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  /*
   * The rule engine's own fault intervals for the reviewed window.
   *
   * Historical mode only, and the FAULT authority for the band beside the
   * heartbeats: raw telemetry can only re-derive the workbook rows its
   * registers reach, so a lantern the Historical map drew BECAUSE it was
   * faulted was re-derived as a calm OFF. Same identity list and same window
   * as the heartbeat query above, so the two halves of the band can never
   * describe different spans.
   */
  const ruleTimelineQuery = useQuery({
    queryKey: [
      'lantern-rule-timeline',
      heartbeatHistoryIdentities,
      historicalWindow?.from || null,
      historicalWindow?.to || null,
    ],
    queryFn: ({ signal }) => getLanternRuleTimeline({
      identities: heartbeatHistoryIdentities,
      from: historicalWindow.from,
      to: historicalWindow.to,
      signal,
    }),
    enabled: Boolean(heartbeatHistoryIdentities && historicalWindow),
    staleTime: 60_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  // `null` until the engine has actually answered. An empty array is a
  // verdict ("no fault in this window"); null is the absence of one, and the
  // panel says so rather than drawing a clean night it cannot vouch for.
  const ruleTimelineIntervals = ruleTimelineQuery.data
    ? asArray(ruleTimelineQuery.data.intervals)
    : null;

  const heartbeatHistoryRows = useMemo(
    () => asArray(heartbeatHistoryQuery.data?.rows || heartbeatHistoryQuery.data),
    [heartbeatHistoryQuery.data]
  );
  const electricalHistoryRows = useMemo(
    () => {
      // The history endpoint may return a compact row, while the existing
      // device history can carry the richer electrical fields. Join both on
      // heartbeat time so a compact API row never turns available current or
      // power-factor values into `--` in the chart tooltip.
      const byTimestamp = new Map();
      [...normalizeElectricalHistoryRows(heartbeatHistoryRows), ...normalizeElectricalHistoryRows(selectedNodeHistory)]
        .forEach((row) => {
          const previous = byTimestamp.get(row.timestampMs);
          byTimestamp.set(row.timestampMs, {
            ...(previous || {}),
            ...row,
            voltage: row.voltage ?? previous?.voltage ?? null,
            current: row.current ?? previous?.current ?? null,
            power: row.power ?? previous?.power ?? null,
            powerFactor: row.powerFactor ?? previous?.powerFactor ?? null,
          });
        });
      return Array.from(byTimestamp.values()).sort((a, b) => a.timestampMs - b.timestampMs);
    },
    [heartbeatHistoryRows, selectedNodeHistory]
  );
  // These are night-window START dates (18:00 on the day named), newest first.
  const heartbeatHistoryDates = useMemo(() => (
    [...new Set(electricalHistoryRows.map((row) => row.nightKey))].sort().reverse()
  ), [electricalHistoryRows]);

  useEffect(() => {
    if (!heartbeatHistoryDate && heartbeatHistoryDates.length) {
      setHeartbeatHistoryDate(heartbeatHistoryDates[0]);
    }
  }, [heartbeatHistoryDate, heartbeatHistoryDates]);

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

  // A newly selected lantern opens on the default view, as it did when History
  // and Telemetry were overlays that closed on selection.
  useEffect(() => {
    setActiveDetailTab(DETAIL_TAB_PRIMARY);
    setHeartbeatHistoryDate('');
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
  // The Historical column carries a 24-hour band, its transition callouts and
  // a summary row, which do not fit the live drawer's height. Every cap also
  // carries the right column's tab bar on top of what that column held before.
  const drawerHeightClass = isCompactDrawer
    ? 'h-auto max-h-[min(85vh,600px)] min-h-[220px]'
    : historyContext
      ? 'h-auto max-h-[min(85vh,480px)] min-h-[260px]'
      : 'h-auto max-h-[min(85vh,380px)] min-h-[220px]';

  // Field reports: a problem the field team found on site, marking the
  // lantern out of service (the Field report tab). The map learns of a new or
  // closed report on its next overview refresh; this query is how the card
  // shows it at once. Live only -- a past hour is not changed by a report.
  const fieldReportNodeId = String(selectedNode?.node_id || selectedNode?.eui64 || '').trim();
  const fieldReportsQuery = useQuery({
    queryKey: queryKeys.fieldReports.lantern(fieldReportNodeId),
    queryFn: ({ signal }) => listLanternFieldReports(fieldReportNodeId, { signal }),
    enabled: isOpen && Boolean(fieldReportNodeId) && !historyContext,
    staleTime: 30_000,
    gcTime: 5 * 60_000,
    retry: 1,
  });
  const accountUser = useUiStore((state) => state.accountUser);
  const queryClient = useQueryClient();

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
  const rawTelemetryTime = parseHistoryTimestamp(rawTelemetryTimestamp);
  const selectedNodeTime = parseHistoryTimestamp(selectedNodeTimestamp);
  const hasNewerSelmosTelemetry = isSelmosNode
    && selmosRawTelemetry
    && Number.isFinite(rawTelemetryTime)
    && (!Number.isFinite(selectedNodeTime) || rawTelemetryTime >= selectedNodeTime);
  const effectiveNode = hasNewerSelmosTelemetry
    ? { ...selectedNode, ...selmosRawTelemetry }
    : (selectedNode || {});

  const fieldReports = asArray(fieldReportsQuery.data?.rows);
  const openFieldReport = fieldReports.find((report) => report.status === 'open') || null;
  const canManageFieldReports = hasPermission(accountUser, 'incidents.manage');
  const onFieldReportsChanged = () => {
    queryClient.invalidateQueries({ queryKey: queryKeys.fieldReports.all });
    // The API drops its overlay cache on every report write, so the next
    // overview request already carries the change.
    queryClient.invalidateQueries({ queryKey: queryKeys.analytics.overviews });
  };
  // Until the map catches up, the report itself decides whether the card
  // reads OUT OF SERVICE. The cached last-known state was resolved with the
  // old answer, so it is dropped with it.
  const nodeFieldReportId = effectiveNode.field_report_id ?? null;
  const liveFieldReportId = !historyContext && fieldReportsQuery.isSuccess
    ? (openFieldReport?.id ?? null)
    : nodeFieldReportId;
  const stateNode = liveFieldReportId === nodeFieldReportId
    ? effectiveNode
    : { ...effectiveNode, field_report_id: liveFieldReportId, __mapLastKnownState: undefined };

  // The live classifier resolves against "now", which would report a past hour
  // as simply offline. A historical review supplies the state it held then.
  const stateInfo = historyContext?.stateInfo || getLanternStateInfo(stateNode);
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
  // A warning is ACTIVE in the engine but is not a fault, so it must not put
  // this card into its fault presentation -- the lantern is lit and doing its
  // job. It gets its own chip beside the state badge instead.
  const warning = getStreetlightRuleWarning(effectiveNode);
  const hasActiveOrPendingFault = Boolean(
    (rule.isCandidate && rule.candidateRuleId)
    || (rule.isActive && !rule.isNormal && !rule.isWarning && rule.activeRuleId)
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
  const lastSeenTimeMs = parseHistoryTimestamp(lastSeenRaw);
  const isNodeOnline = Number.isFinite(lastSeenTimeMs)
    && (Date.now() - lastSeenTimeMs) < LIGHT_VISION_OFFLINE_THRESHOLD_MS;
  // A reviewed historical hour is not a statement about the radio now.
  const connectivityLabel = historyContext
    ? null
    : (Number.isFinite(lastSeenTimeMs) ? (isNodeOnline ? 'ONLINE' : 'OFFLINE') : 'NO DATA');
  // Only for a live view: a reviewed historical hour is a statement about
  // that hour, not about a state being retained now.
  const showsLastKnownState = !historyContext
    && Number.isFinite(lastSeenTimeMs)
    && !isNodeOnline
    && stateInfo.state !== 'OFFLINE';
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
  /*
   * The heartbeat chart shades the scheduled ON period using the same profile
   * the Active Timetable draws, so the two panels can never disagree about
   * when this lantern was meant to be lit. A stage that is present but
   * disabled is treated as no schedule rather than as midnight.
   */
  const getScheduledStageMinutes = (stageKey) => {
    const stage = timetableStages.find((entry) => entry.key === stageKey);
    return stage && stage.enabled && Number.isFinite(stage.minutes) ? stage.minutes : null;
  };
  const scheduledOnMinutes = getScheduledStageMinutes('t_on');
  const scheduledOffMinutes = getScheduledStageMinutes('t_off');

  /*
   * The right-hand column's tabs. The first one is whatever this column showed
   * before it had tabs -- the Active Timetable live, the 24-hour timeline on
   * the Historical page -- and stays mounted when another tab is on top, so it
   * keeps holding the column's height: switching tabs never resizes the
   * drawer or moves the Lantern Details card.
   */
  const detailTabs = [
    {
      id: DETAIL_TAB_PRIMARY,
      label: historyContext
        ? (isNarrowDrawer ? 'Timeline' : 'Status Timeline')
        : (isNarrowDrawer ? 'Timetable' : 'Active Timetable'),
    },
    { id: DETAIL_TAB_HISTORY, label: 'History' },
    { id: DETAIL_TAB_TELEMETRY, label: 'Telemetry' },
    ...(historyContext ? [] : [{
      id: DETAIL_TAB_FIELD_REPORT,
      label: openFieldReport
        ? 'Out of service'
        : (isNarrowDrawer ? 'Report' : 'Field report'),
    }]),
  ];
  const detailTabDomId = (tabId) => `${detailTabIdPrefix}-tab-${tabId}`;
  const detailPanelDomId = (tabId) => `${detailTabIdPrefix}-panel-${tabId}`;
  const isPrimaryTabActive = activeDetailTab === DETAIL_TAB_PRIMARY;
  const onDetailTabKeyDown = (event) => {
    const index = detailTabs.findIndex((tab) => tab.id === activeDetailTab);
    const nextIndex = {
      ArrowRight: (index + 1) % detailTabs.length,
      ArrowLeft: (index - 1 + detailTabs.length) % detailTabs.length,
      Home: 0,
      End: detailTabs.length - 1,
    }[event.key];
    if (nextIndex === undefined) return;
    event.preventDefault();
    const nextTab = detailTabs[nextIndex];
    setActiveDetailTab(nextTab.id);
    document.getElementById(detailTabDomId(nextTab.id))?.focus();
  };
  // Built only while its tab is open: it is the one view that walks every field.
  const telemetryTable = activeDetailTab === DETAIL_TAB_TELEMETRY
    ? buildTelemetryTableRows(rawTelemetryEntries, {
      powerFactorSource: rawTelemetry?.power_factor_source ?? rawTelemetry?.pf_source ?? null,
      formatTimestamp: (value) => {
        const timestampMs = parseHistoryTimestamp(value);
        return Number.isFinite(timestampMs) ? formatLanternLastSeen(timestampMs) : null;
      },
    })
    : null;
  const heartbeatHistoryNightLabel = formatNightWindowLabel(heartbeatHistoryDate, { compact: true });
  const heartbeatHistorySubtitle = [
    'Voltage and power from each heartbeat',
    heartbeatHistoryNightLabel || '18:00 to 18:00 next day',
    heartbeatHistoryQuery.data?.truncated ? 'older not shown' : null,
  ].filter(Boolean).join(' · ');
  // In the wide layout the close button sits at the end of the tab row. In
  // the single-column layout the tabs are below the fold of the card, so it
  // stays pinned to the drawer's top-right corner.
  const renderCloseButton = (positionClass) => (
    <button
      type="button"
      onClick={onClose}
      className={`${positionClass} grid h-8 w-8 shrink-0 place-items-center rounded-full border border-slate-200/60 bg-white/85 text-slate-600 shadow-lg shadow-slate-950/10 transition-all hover:bg-slate-100 active:scale-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-400 focus-visible:ring-offset-2 focus-visible:ring-offset-slate-950 dark:border-slate-700/70 dark:bg-slate-900/90 dark:text-slate-300 dark:hover:bg-slate-800`}
      aria-label="Close lantern details"
    >
      <X className="h-4 w-4" />
    </button>
  );

  return (
    <section
      ref={drawerRef}
      className={`pointer-events-auto absolute z-30 mx-auto flex w-auto max-w-[1480px] flex-col ${drawerHeightClass} overflow-hidden rounded-2xl border border-cyan-400/25 bg-white/[0.98] text-slate-900 shadow-[0_24px_80px_-24px_rgba(8,145,178,0.45)] backdrop-blur-xl transition-[transform,opacity,left,right,bottom,height,max-height] duration-300 ease-out dark:border-cyan-400/25 dark:bg-slate-950/[0.98] dark:text-white ${mapPanelInsetClass(leftPanelOpen, rightPanelOpen)}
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
          {isCompactDrawer && renderCloseButton('absolute right-3 top-3 z-10')}

          {/* min-h-0 lets this shrink to the drawer's max height and scroll;
              as a plain block it grew past the cap and the bottom was clipped. */}
          <div className={`min-h-0 overflow-y-auto custom-scrollbar p-2.5 sm:p-3 ${isCompactDrawer ? 'pr-11 sm:pr-12' : ''}`}>
            <DrawerErrorBoundary resetKey={selectedNode?.eui64 || selectedNode?.node_id || selectedNode?.id}>
              <div className="h-full min-w-0">
                <div className={`grid ${isCompactDrawer ? '' : 'h-full'} min-w-0 gap-2.5 ${primaryGridClass}`}>
                  <div className="relative flex flex-col justify-between min-w-0 overflow-hidden rounded-xl border border-cyan-400/25 bg-[linear-gradient(135deg,rgba(8,145,178,0.13),rgba(255,255,255,0.82))] p-2.5 shadow-sm shadow-cyan-950/10 dark:border-cyan-400/20 dark:bg-[linear-gradient(135deg,rgba(8,145,178,0.16),rgba(2,6,23,0.72))]">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${stateInfo.isOutOfService ? 'bg-slate-500' : getStateDotClass(stateInfo.state)}`} />
                        <div className="text-[10px] sm:text-[11px] font-black uppercase tracking-[0.14em] text-cyan-700 dark:text-cyan-300">
                          {historyContext?.label || 'Lantern Details'}
                        </div>
                        {/* Out of service is grey on the map (an X, not a
                            fault), so it is grey here too rather than OFF blue. */}
                        <GlowingBadge status={stateInfo.state} className={`${stateInfo.isOutOfService ? 'bg-slate-500 text-white dark:bg-slate-600' : getStateBadgeClass(stateInfo.state)} text-xs px-2.5 py-0.5`}>
                          {stateInfo.displayLabel}
                        </GlowingBadge>
                        {/* The state above is what the last heartbeat
                            reported, and it is kept when the node goes quiet
                            rather than being rewritten to OFF. Say so, so the
                            badge is never read as a current observation. */}
                        {warning && (
                          <span
                            title={`${warning.label}: the supply is outside the normal band, but this lantern is still lit. A warning, not a fault -- it is not counted as an active issue.`}
                            className="rounded border border-amber-400/40 bg-amber-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-amber-700 dark:text-amber-300"
                          >
                            {warning.label}
                          </span>
                        )}
                        {showsLastKnownState && (
                          <span
                            title="No heartbeat within the last hour. This is the state the last valid heartbeat reported; it will only change when a new one arrives."
                            className="rounded border border-slate-400/40 bg-slate-500/15 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-slate-600 dark:text-slate-300"
                          >
                            Last known
                          </span>
                        )}
                        {/* Shortcuts to the right-hand tabs of the same name.
                            They used to open an overlay on top of this card;
                            now only the right-hand column changes. */}
                        <button
                          type="button"
                          onClick={() => setActiveDetailTab(DETAIL_TAB_TELEMETRY)}
                          aria-controls={detailPanelDomId(DETAIL_TAB_TELEMETRY)}
                          className={`ml-auto relative z-10 cursor-pointer rounded-lg border border-violet-400/35 bg-violet-500/15 px-2.5 py-1 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] text-violet-700 transition hover:bg-violet-500/25 active:scale-95 dark:text-violet-200 ${activeDetailTab === DETAIL_TAB_TELEMETRY ? 'ring-2 ring-violet-400/60' : ''}`}
                          title={`Show all fields from ${rawTelemetrySourceLabel}`}
                        >
                          {rawTelemetryLoading
                            ? 'Telemetry…'
                            : `Telemetry${rawTelemetryEntries.length ? ` ${rawTelemetryEntries.length}` : ''}`}
                        </button>
                        <button
                          type="button"
                          onClick={() => setActiveDetailTab(DETAIL_TAB_HISTORY)}
                          aria-controls={detailPanelDomId(DETAIL_TAB_HISTORY)}
                          className={`relative z-10 flex shrink-0 cursor-pointer items-center gap-1 rounded-lg border border-cyan-400/35 bg-cyan-500/15 px-2.5 py-1 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] text-cyan-700 transition hover:bg-cyan-500/25 active:scale-95 dark:text-cyan-200 ${activeDetailTab === DETAIL_TAB_HISTORY ? 'ring-2 ring-cyan-400/60' : ''}`}
                          title="Show this lantern's heartbeat history"
                        >
                          <History className="h-3 w-3" />
                          History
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
                                : 'No heartbeat in the last hour. The lantern keeps its last known state; only this node/data status is offline.'}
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

                  </div>

                  {/* The right-hand column: three views behind tabs. Picking a
                      tab changes only this column; the Lantern Details card
                      beside it stays exactly as it is.

                      On the Historical page the first view answers a different
                      question. The Active Timetable is about what this lantern
                      is SCHEDULED to do, which is a statement about now; a
                      review of a past night is about what it actually did,
                      hour by hour, and that is the timeline. */}
                  <div
                    className={`flex min-h-0 min-w-0 flex-col rounded-xl border p-2.5 shadow-sm ${historyContext
                      ? 'border-cyan-400/25 bg-cyan-50/25 shadow-cyan-950/5 dark:border-cyan-400/20 dark:bg-slate-900/45'
                      : 'border-amber-400/25 bg-amber-50/35 shadow-amber-950/5 dark:border-amber-400/20 dark:bg-slate-900/45'}`}
                  >
                    <div className="mb-2 flex min-w-0 items-center gap-2">
                      <div
                        role="tablist"
                        aria-label="Lantern detail views"
                        className={`grid min-w-0 flex-1 gap-1 ${detailTabs.length > 3
                          ? 'grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.1fr)]'
                          : 'grid-cols-[minmax(0,1.35fr)_minmax(0,1fr)_minmax(0,1fr)]'}`}
                      >
                        {detailTabs.map((tab) => {
                          const selected = activeDetailTab === tab.id;
                          return (
                            <button
                              key={tab.id}
                              type="button"
                              role="tab"
                              id={detailTabDomId(tab.id)}
                              aria-selected={selected}
                              aria-controls={detailPanelDomId(tab.id)}
                              tabIndex={selected ? 0 : -1}
                              onClick={() => setActiveDetailTab(tab.id)}
                              onKeyDown={onDetailTabKeyDown}
                              className={`min-w-0 truncate rounded-lg border px-2 py-1.5 text-[10px] sm:text-[11px] font-black uppercase tracking-[0.08em] transition focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/70 active:scale-[0.98] ${selected
                                ? 'border-sky-500 bg-sky-600 text-white shadow-[0_0_16px_-4px_rgba(56,189,248,0.85)] dark:border-sky-300/70 dark:bg-sky-500 dark:text-slate-950'
                                : 'cursor-pointer border-slate-200/80 bg-white/70 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700/70 dark:bg-slate-900/70 dark:text-slate-300 dark:hover:bg-slate-800 dark:hover:text-white'}`}
                            >
                              {tab.label}
                            </button>
                          );
                        })}
                      </div>
                      {!isCompactDrawer && renderCloseButton('relative')}
                    </div>

                    {/* The first view stays mounted underneath the other two
                        so the column keeps its height; they are laid over it.
                        min-h keeps History and Telemetry usable when the first
                        view is only a one-line "no profile" note. */}
                    <div className="relative flex min-h-[200px] min-w-0 flex-1 flex-col">
                      <div
                        id={detailPanelDomId(DETAIL_TAB_PRIMARY)}
                        role="tabpanel"
                        aria-labelledby={detailTabDomId(DETAIL_TAB_PRIMARY)}
                        aria-hidden={!isPrimaryTabActive}
                        className={`flex min-h-0 min-w-0 flex-1 flex-col ${isPrimaryTabActive ? '' : 'invisible'}`}
                      >
                        <DrawerErrorBoundary
                          resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                          message="Unable to show this view for this lantern."
                        >
                          {historyContext ? (
                            <HistoricalStatusTimeline
                              rows={heartbeatHistoryRows}
                              ruleIntervals={ruleTimelineIntervals}
                              ruleIntervalsLoading={ruleTimelineQuery.isLoading || ruleTimelineQuery.isFetching}
                              windowStartMs={historicalWindow?.startMs}
                              windowEndMs={historicalWindow?.endMs}
                              cursorMs={historyContext.cursorMs}
                              isLoading={heartbeatHistoryQuery.isLoading}
                              error={heartbeatHistoryQuery.isError
                                ? (heartbeatHistoryQuery.error?.message || 'Heartbeat history is unavailable.')
                                : null}
                              truncated={Boolean(heartbeatHistoryQuery.data?.truncated)}
                              /* Its pinned heartbeat card is portalled outside
                                 this column, so hiding the column alone would
                                 leave it floating over the other tabs. */
                              interactive={isPrimaryTabActive}
                            />
                          ) : (
                            <div className="flex min-h-0 min-w-0 flex-1 flex-col">
                              <DetailPanelHeader
                                title="Active Timetable"
                                subtitle="Scheduled profile versus actual execution"
                              >
                                {profile && (
                                  <>
                                    <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
                                      Profile P{profileId}
                                    </span>
                                    <span className="rounded-md border border-slate-300/70 bg-white/60 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-slate-500 dark:border-slate-700/70 dark:bg-slate-900/60 dark:text-slate-400">
                                      Expected <span className="text-slate-950 dark:text-white">{expectedNow}</span>
                                    </span>
                                    <GlowingBadge status="ACTIVE" pulse={false} className="text-[10px] px-2 py-0.5">
                                      Group active
                                    </GlowingBadge>
                                  </>
                                )}
                              </DetailPanelHeader>
                              {profile ? (
                                <TimetableChart
                                  stages={timetableStages}
                                  actualHistory={selectedNodeHistory}
                                  actualNode={isSelmosNode && selmosRawTelemetry ? selmosRawTelemetry : selectedNode}
                                  actualAt={lastSeenRaw}
                                  actualSeriesLabel={isSelmosNode ? 'Commanded dim' : 'Reported dim'}
                                  dutyHistoryRows={heartbeatHistoryRows}
                                  isNarrow={isNarrowDrawer}
                                />
                              ) : (
                                <div className="grid flex-1 place-items-center rounded-md border border-slate-200/70 bg-slate-50/50 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
                                  No timetable profile available.
                                </div>
                              )}
                            </div>
                          )}
                        </DrawerErrorBoundary>
                      </div>

                      {activeDetailTab === DETAIL_TAB_HISTORY && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_HISTORY)}
                          role="tabpanel"
                          aria-labelledby={detailTabDomId(DETAIL_TAB_HISTORY)}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the heartbeat history for this lantern."
                          >
                            <DetailPanelHeader
                              title="Heartbeat History"
                              subtitle={heartbeatHistorySubtitle}
                              subtitleTitle={formatNightWindowLabel(heartbeatHistoryDate) || heartbeatHistorySubtitle}
                            >
                              <label className="flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.08em] text-cyan-700 dark:text-cyan-300">
                                <CalendarDays className="h-3.5 w-3.5" />
                                <span className="sr-only">Select the night window start date</span>
                                <input
                                  type="date"
                                  value={heartbeatHistoryDate}
                                  min={heartbeatHistoryDates[heartbeatHistoryDates.length - 1] || undefined}
                                  max={heartbeatHistoryDates[0] || undefined}
                                  onChange={(event) => setHeartbeatHistoryDate(event.target.value)}
                                  className="rounded-md border border-cyan-400/35 bg-white/80 px-1.5 py-1 text-[10px] font-black normal-case tracking-normal text-slate-800 outline-none focus:ring-2 focus:ring-cyan-400/50 dark:bg-slate-950/70 dark:text-slate-100"
                                  aria-label="Select the night window start date"
                                  title="The chart runs 18:00 on this date to 18:00 the next day"
                                />
                              </label>
                            </DetailPanelHeader>
                            <div className="flex min-h-0 flex-1 flex-col">
                              {heartbeatHistoryQuery.isLoading && (
                                <div className="grid flex-1 place-items-center rounded-lg border border-cyan-400/20 bg-cyan-500/5 text-xs font-bold text-cyan-600 dark:text-cyan-300">
                                  Loading heartbeat history…
                                </div>
                              )}
                              {heartbeatHistoryQuery.isError && (
                                <div className="rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
                                  {heartbeatHistoryQuery.error?.message || 'Heartbeat history is unavailable.'}
                                </div>
                              )}
                              {!heartbeatHistoryQuery.isLoading && !heartbeatHistoryQuery.isError && !heartbeatHistoryRows.length && (
                                <div className="grid flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
                                  {historyContext
                                    ? 'No stored heartbeats for this lantern in the reviewed window.'
                                    : 'No stored heartbeats for this lantern in the last 30 days.'}
                                </div>
                              )}
                              {heartbeatHistoryRows.length > 0 && (
                                <ElectricalHistoryChart
                                  rows={electricalHistoryRows}
                                  selectedNight={heartbeatHistoryDate}
                                  scheduleOnMinutes={scheduledOnMinutes}
                                  scheduleOffMinutes={scheduledOffMinutes}
                                />
                              )}
                            </div>
                          </DrawerErrorBoundary>
                        </div>
                      )}

                      {activeDetailTab === DETAIL_TAB_FIELD_REPORT && !historyContext && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_FIELD_REPORT)}
                          role="tabpanel"
                          aria-labelledby={detailTabDomId(DETAIL_TAB_FIELD_REPORT)}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the field reports for this lantern."
                          >
                            <DetailPanelHeader
                              title="Field Report"
                              subtitle="Problems the field team found on site"
                            />
                            <FieldReportPanel
                              node={selectedNode}
                              reports={fieldReports}
                              isLoading={fieldReportsQuery.isLoading}
                              loadError={fieldReportsQuery.isError ? fieldReportsQuery.error : null}
                              canManage={canManageFieldReports}
                              onChanged={onFieldReportsChanged}
                            />
                          </DrawerErrorBoundary>
                        </div>
                      )}

                      {activeDetailTab === DETAIL_TAB_TELEMETRY && (
                        <div
                          id={detailPanelDomId(DETAIL_TAB_TELEMETRY)}
                          role="tabpanel"
                          aria-labelledby={detailTabDomId(DETAIL_TAB_TELEMETRY)}
                          className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
                        >
                          <DrawerErrorBoundary
                            resetKey={`${selectedNodeKey}:${activeDetailTab}`}
                            message="Unable to show the telemetry for this lantern."
                          >
                            <DetailPanelHeader
                              title="Latest Telemetry"
                              subtitle={`Most recent values from this lantern · ${rawTelemetrySourceLabel}`}
                            >
                              {rawTelemetryEntries.length > 0 && (
                                <span className="rounded-md border border-violet-400/40 bg-violet-500/15 px-2 py-0.5 text-[10px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-200">
                                  {rawTelemetryEntries.length} field{rawTelemetryEntries.length === 1 ? '' : 's'}
                                </span>
                              )}
                            </DetailPanelHeader>
                            {rawTelemetryStaleNote && (
                              <div className="mb-1 truncate text-[10px] font-bold text-amber-600 dark:text-amber-300" title={rawTelemetryStaleNote}>
                                {rawTelemetryStaleNote}
                              </div>
                            )}
                            {rawTelemetryLoading && rawTelemetryEntries.length > 0 && (
                              <div className="mb-1 rounded-md border border-cyan-400/30 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-200">
                                Refreshing telemetry. The last record stays on screen until the refresh finishes.
                              </div>
                            )}
                            {!rawTelemetryLoading && rawTelemetryError && !rawTelemetryEntries.length && (
                              <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                                {rawTelemetryError}
                              </div>
                            )}
                            {!rawTelemetryLoading && rawTelemetryError && rawTelemetryEntries.length > 0 && (
                              <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                                {isSelmosNode
                                  ? 'Live SELMOS raw telemetry is temporarily unavailable. Showing the latest stored lantern telemetry.'
                                  : 'The latest heartbeat could not be fetched. Showing the telemetry stored with this lantern.'}
                              </div>
                            )}
                            {!rawTelemetryLoading && !rawTelemetryError && isSelmosFallback && rawTelemetryEntries.length > 0 && (
                              <div className="mb-1 rounded-md border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                                SELMOS status-history was unavailable for this refresh. Values supplied by the live or stored bulk fallback are shown; fields that endpoint does not provide are shown as —.
                              </div>
                            )}
                            {!rawTelemetryLoading && !rawTelemetryError && selmosTelemetryMeta.providerPlaceholder && rawTelemetryEntries.length > 0 && (
                              <div className="mb-1 rounded-md border border-rose-400/30 bg-rose-500/10 px-2 py-1 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                                SELMOS status-history returned ack_code FAKE for this node. Fields shown as — are empty in the provider response; they were not generated by this application.
                              </div>
                            )}
                            <div className="min-h-0 flex-1 overflow-auto custom-scrollbar rounded-lg border border-violet-400/25 bg-white/70 dark:bg-slate-950/45">
                              {rawTelemetryLoading && !rawTelemetryEntries.length && (
                                <div className="grid h-full min-h-[80px] place-items-center text-xs font-bold text-violet-600 dark:text-violet-300">
                                  Loading telemetry…
                                </div>
                              )}
                              {!rawTelemetryLoading && !rawTelemetryEntries.length && (
                                <div className="grid h-full min-h-[80px] place-items-center px-3 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                                  No raw telemetry is available for this lantern.
                                </div>
                              )}
                              {telemetryTable && rawTelemetryEntries.length > 0 && (
                                <table className="w-full table-fixed border-collapse text-left">
                                  <colgroup>
                                    <col className="w-[36%]" />
                                    <col className="w-[28%]" />
                                    <col className="w-[12%]" />
                                    <col className="w-[24%]" />
                                  </colgroup>
                                  <thead>
                                    <tr className="text-[9px] font-black uppercase tracking-[0.08em] text-violet-700 dark:text-violet-300">
                                      {['Parameter', 'Value', 'Unit', 'Status'].map((heading) => (
                                        <th
                                          key={heading}
                                          scope="col"
                                          className={`sticky top-0 z-10 border-b border-violet-400/25 bg-violet-50 px-2 py-1.5 dark:bg-slate-900 ${heading === 'Value' ? 'text-right' : ''}`}
                                        >
                                          {heading}
                                        </th>
                                      ))}
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-slate-200/80 dark:divide-slate-800">
                                    {telemetryTable.readings.map((row) => (
                                      <TelemetryTableRow key={row.key} row={row} known />
                                    ))}
                                    {telemetryTable.others.length > 0 && (
                                      <tr>
                                        <th
                                          scope="rowgroup"
                                          colSpan={4}
                                          className="bg-slate-100/90 px-2 py-1 text-left text-[9px] font-black uppercase tracking-[0.08em] text-slate-500 dark:bg-slate-900/80 dark:text-slate-400"
                                        >
                                          Other fields ({telemetryTable.others.length})
                                        </th>
                                      </tr>
                                    )}
                                    {telemetryTable.others.map((row) => (
                                      <TelemetryTableRow key={row.key} row={row} known={false} />
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          </DrawerErrorBoundary>
                        </div>
                      )}
                    </div>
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
