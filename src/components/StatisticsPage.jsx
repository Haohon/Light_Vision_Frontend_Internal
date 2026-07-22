import { useEffect, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  Line,
  LineChart,
  ReferenceLine,
  Pie,
  PieChart,
  ResponsiveContainer as RechartsResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BatteryCharging,
  CheckCircle2,
  Clock3,
  Download,
  Lightbulb,
  Moon,
  Search,
  ShieldCheck,
  Zap,
} from 'lucide-react';
import { asArray } from '../api/client';
import { getNightOperationSummary } from '../api/analytics';
import useStatisticsData from '../features/statistics/hooks/useStatisticsData';
import LazyChartMount from '../features/statistics/components/LazyChartMount';
import StatisticsHeader from '../features/statistics/components/StatisticsHeader';
import ParliamentSidebar from '../features/statistics/components/ParliamentSidebar';
import RecurringHotspotsSection from '../features/statistics/components/RecurringHotspotsSection';
import {
  CustomTooltip,
  NightReportSection,
  NightSectionIndicator,
  OutcomeLegendItem,
  PerformanceGauge,
  Section,
  StatCard,
} from '../features/statistics/components/StatisticsPrimitives';
import { NIGHT_REPORT_SECTIONS } from '../features/statistics/nightReportSections';
import {
  formatDate,
  formatMalaysiaTime,
  formatNumber,
  formatPercent,
  number,
  optionalNumber,
} from '../features/statistics/statisticsFormatters';
import { downloadSectionedXlsx } from '../utils/excelExport';
import { getLanternDisplayState, isBackendLanternFaulty } from '../utils/lanternStatus';
import ErrorState from './common/ErrorState';
import GlowingCard from './common/GlowingCard';
import GlowingBadge from './common/GlowingBadge';
import LoadingState from './common/LoadingState';

const PARLIAMENT_COLORS = {
  'BANDAR TUN RAZAK': '#5eead4',
  BATU: '#22c55e',
  'BUKIT BINTANG': '#38bdf8',
  CHERAS: '#f9a8d4',
  KEPONG: '#e11d48',
  'LEMBAH PANTAI': '#d946ef',
  SEGAMBUT: '#3b82f6',
  SEPUTEH: '#a3e635',
  SETIAWANGSA: '#f97316',
  TITIWANGSA: '#9333ea',
  'WANGSA MAJU': '#facc15',
};

const KL_PARLIAMENTS = Object.keys(PARLIAMENT_COLORS).sort((a, b) => a.localeCompare(b));

const PERIODS = [
  { label: 'Today', value: 'today', range: 'today' },
  { label: '7 Days', value: '7days', range: '7d' },
  { label: '30 Days', value: '30days', range: '30d' },
  { label: 'Last Night', value: 'night', range: 'night' },
];

const STATUS_COLORS = {
  on: '#10b981',
  dim: '#facc15',
  off: '#94a3b8',
  critical: '#7f1d1d',
  faulty: '#ef4444',
  day_burner: '#f97316',
  node_fault: '#f97316',
  sensor_fault: '#f59e0b',
  blackout: '#dc2626',
  power_loss: '#3b82f6',
  offline: '#64748b',
};

const STATUS_LABELS = {
  on: 'ON',
  dim: 'DIM',
  off: 'OFF',
  critical: 'CRITICAL',
  faulty: 'LANTERN FAULT',
  day_burner: 'DAY BURNER',
  node_fault: 'NODE FAULT',
  sensor_fault: 'SENSOR FAULT',
  blackout: 'BLACKOUT',
  power_loss: 'SUPPLY FAULT',
  offline: 'OFFLINE',
};

const CHART_TOOLTIP_CURSOR = {
  fill: '#1e293b',
  fillOpacity: 0.72,
  stroke: '#334155',
  strokeOpacity: 0.55,
};

const INITIAL_CHART_DIMENSION = { width: 1, height: 1 };

function ResponsiveContainer(props) {
  return (
    <LazyChartMount>
      <RechartsResponsiveContainer
        {...props}
        initialDimension={INITIAL_CHART_DIMENSION}
        minWidth={0}
        minHeight={0}
      />
    </LazyChartMount>
  );
}

const getOperationStatusColor = (status = '') => {
  const normalized = String(status || '').toLowerCase();
  if (normalized.includes('power_cut')) return STATUS_COLORS.critical;
  if (normalized.includes('power')) return STATUS_COLORS.power_loss;
  if (normalized.includes('supply')) return STATUS_COLORS.power_loss;
  if (normalized.includes('node') || normalized.includes('controller')) return STATUS_COLORS.node_fault;
  if (normalized.includes('sensor') || normalized.includes('meter')) return STATUS_COLORS.sensor_fault;
  if (normalized.includes('critical')) return STATUS_COLORS.critical;
  if (normalized.includes('fault')) return STATUS_COLORS.faulty;
  if (normalized.includes('miss') || normalized.includes('late')) return STATUS_COLORS.dim;
  if (normalized.includes('off')) return STATUS_COLORS.off;
  if (normalized.includes('on') || normalized.includes('normal')) return STATUS_COLORS.on;
  return '#38bdf8';
};

const emptyOverview = {
  summary: {},
  zones: [],
  incidents: [],
  points: [],
};

const normalizeName = (value = '') => {
  const cleaned = String(value || '')
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .trim()
    .toUpperCase();
  const matched = KL_PARLIAMENTS.find((p) => cleaned === p || cleaned.startsWith(p));
  return matched || cleaned;
};
const normalizeToken = (value = '') => String(value || '')
  .trim()
  .toUpperCase()
  .replace(/[\s-]+/g, '_');
const normalizeDomain = (value = '') => String(value || '')
  .trim()
  .toLowerCase()
  .replace(/[\s-]+/g, '_');
const parseBooleanish = (value) => (
  value === true
  || value === 1
  || value === '1'
  || String(value).toLowerCase() === 'true'
);
const titleize = (value = '') => String(value || '')
  .replace(/_/g, ' ')
  .replace(/\w\S*/g, (word) => word.charAt(0).toUpperCase() + word.slice(1).toLowerCase());

const firstPresent = (...values) => values.find((value) => value !== undefined && value !== null && value !== '');

const normalizeTimeLabel = (value) => {
  if (value === undefined || value === null || value === '') return null;
  if (value instanceof Date && !Number.isNaN(value.getTime())) {
    return value.toLocaleTimeString('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour: '2-digit',
      minute: '2-digit',
      hourCycle: 'h23',
    });
  }

  const raw = String(value).trim();
  const date = new Date(raw);
  if (raw.includes('T') && !Number.isNaN(date.getTime())) {
    return normalizeTimeLabel(date);
  }

  const match = raw.match(/(\d{1,2})[:.](\d{1,2})/);
  if (!match) return raw;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (!Number.isFinite(hour) || !Number.isFinite(minute)) return raw;
  return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
};

const addMinutesToTimeLabel = (timeLabel, minutesToAdd) => {
  const match = String(timeLabel || '').match(/^(\d{1,2}):(\d{2})$/);
  const minutes = Number(minutesToAdd);
  if (!match || !Number.isFinite(minutes)) return null;
  const total = ((Number(match[1]) * 60 + Number(match[2]) + minutes) % 1440 + 1440) % 1440;
  return `${String(Math.floor(total / 60)).padStart(2, '0')}:${String(total % 60).padStart(2, '0')}`;
};

const getSwitchOnTiming = (turnOnAnalysis = {}) => {
  const window = turnOnAnalysis.window || turnOnAnalysis.timing_window || turnOnAnalysis.switch_on_window || {};
  const expectedOn = normalizeTimeLabel(firstPresent(
    turnOnAnalysis.expected_on_time,
    turnOnAnalysis.expected_on,
    turnOnAnalysis.scheduled_on_time,
    turnOnAnalysis.profile_on_time,
    window.expected_on_time,
    window.expected_on,
    window.scheduled_on_time
  ));
  const graceMinutes = Number(firstPresent(
    turnOnAnalysis.on_time_grace_minutes,
    turnOnAnalysis.grace_minutes,
    turnOnAnalysis.late_threshold_minutes,
    window.on_time_grace_minutes,
    window.grace_minutes
  ));
  const normalEnd = normalizeTimeLabel(firstPresent(
    turnOnAnalysis.on_time_until,
    turnOnAnalysis.normal_window_end,
    window.on_time_until,
    window.normal_end
  )) || (expectedOn && Number.isFinite(graceMinutes) ? addMinutesToTimeLabel(expectedOn, graceMinutes) : null);
  const lateEnd = normalizeTimeLabel(firstPresent(
    turnOnAnalysis.late_on_until,
    turnOnAnalysis.cutoff_time,
    turnOnAnalysis.never_on_after,
    window.late_on_until,
    window.cutoff_time,
    window.never_on_after
  ));

  return {
    expectedOn,
    normalEnd,
    lateEnd,
    onTimeLabel: expectedOn && normalEnd ? `ON ${expectedOn}-${normalEnd}` : 'ON in expected window',
    lateOnLabel: normalEnd && lateEnd ? `Late ON ${normalEnd}-${lateEnd}` : 'Late ON after expected window',
    neverOnLabel: lateEnd ? `Never ON by ${lateEnd}` : 'Never ON by cutoff',
    onByCutoffLabel: lateEnd ? `ON by ${lateEnd}` : 'ON by cutoff',
    lateDetail: normalEnd && lateEnd ? `first ON between ${normalEnd}-${lateEnd}` : 'first ON after expected-on grace window',
    explanation: expectedOn
      ? `First heartbeat above 10 W is compared with each lantern timetable. ON is on time from expected ON ${expectedOn}${normalEnd ? ` until ${normalEnd}` : ''}; Late On is after that grace window${lateEnd ? ` until ${lateEnd}` : ''}.`
      : 'First heartbeat above 10 W is compared with each lantern timetable. ON, Late On, and Never On should be classified against the lantern expected-on time instead of a fixed network-wide hour.',
  };
};

const getSwitchOnTimeline = (turnOnAnalysis = {}) => {
  const candidates = [
    turnOnAnalysis.timeline,
    turnOnAnalysis.hourly_distribution,
    turnOnAnalysis.first_on_distribution,
    turnOnAnalysis.distribution,
    turnOnAnalysis.buckets,
  ];
  return asArray(candidates.find((candidate) => asArray(candidate).length));
};

const getRowExpectedOnLabel = (row = {}) => normalizeTimeLabel(firstPresent(
  row.expected_on_time,
  row.expected_on_at,
  row.scheduled_on_time,
  row.scheduled_on_at,
  row.profile_on_time,
  row.timetable_on_time
)) || '--';

const FAILED_OFF_POWER_THRESHOLD_W = 10;
const FAILED_OFF_MAINS_THRESHOLD_V = 180;
const ANALYTICS_FAULT_TYPES = new Set([
  'SENSOR_FAULT',
  'LOW_VOLTAGE',
  'ABNORMAL_POWER_FACTOR',
  'GPS_TIME_INVALID',
]);

const SENSOR_EVIDENCE_TYPES = new Set([
  'SENSOR_FAULT',
  'LOW_VOLTAGE',
  'ABNORMAL_POWER_FACTOR',
  'VOLTAGE_SENSOR_INCONSISTENT',
  'METER_INVALID',
  'DATA_INCOMPLETE',
]);

const SUPPLY_FAULT_CODES = new Set([
  'SUPPLY_POWER_CUT',
  'SUPPLY_POWER_CUT_E2',
  'SUPPLY_UNDERVOLTAGE',
  'SUPPLY_OVERVOLTAGE',
  'POWER_CUT',
  'POWER_LOSS',
  'E2',
]);

const NODE_FAULT_CODES = new Set([
  'CONTROL_OFF_MISMATCH',
  'DAY_BURNING_OBSERVED',
  'FAILED_TO_TURN_OFF',
  'NODE_CONTROL_OFF_MISMATCH',
]);

const getBackendOutcomeEvidence = (row = {}) => {
  const healthStatus = normalizeToken(row.health_status || row.health || row.lantern_health_status);
  const faultCode = normalizeToken(row.fault_code || row.faultCode || row.lantern_fault_code);
  const faultDomain = normalizeDomain(row.fault_domain || row.domain);
  const lanternFaulty = parseBooleanish(row.lantern_faulty);

  const power = Number(row.night_pwr ?? row.pwr ?? row.power ?? row.power_w ?? row.active_power ?? 0);
  const brightness = Number(row.night_brightness ?? row.dim ?? row.brightness ?? row.brightness_percent ?? 0);
  const statusToken = normalizeToken(row.status || row.worst_state || row.night_status || row.final_status || row.outcome);

  const isPowerCut = ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(statusToken)
    || ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(faultCode)
    || healthStatus === 'CRITICAL';

  const isLanternFault = lanternFaulty
    || healthStatus === 'FAULT'
    || healthStatus === 'FAULTY'
    || statusToken === 'FAULT'
    || statusToken === 'FAULTY'
    || (brightness >= 100 && power < 10);

  const isSupplyFault = (healthStatus === 'SUPPLY_FAULT'
    || faultCode === 'SUPPLY_UNDERVOLTAGE'
    || faultCode === 'SUPPLY_OVERVOLTAGE'
    || faultDomain === 'supply'
    || statusToken === 'SUPPLY_FAULT') && !isPowerCut;

  return {
    healthStatus,
    faultCode,
    faultDomain,
    lanternFaulty,
    isCriticalFault: isPowerCut,
    isSupplyFault,
    isSensorFault: healthStatus === 'SENSOR_FAULT'
      || ['sensor', 'meter', 'measurement'].includes(faultDomain)
      || SENSOR_EVIDENCE_TYPES.has(faultCode)
      || statusToken === 'SENSOR_FAULT',
    isNodeFault: healthStatus === 'NODE_FAULT'
      || ['node', 'node_controller', 'circuit'].includes(faultDomain)
      || NODE_FAULT_CODES.has(faultCode)
      || statusToken === 'NODE_FAULT',
    isLanternFault,
  };
};

const getKualaLumpurTimeParts = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
  return {
    hour: Number(values.hour),
    minute: Number(values.minute),
    second: Number(values.second),
  };
};

const isConfirmedFailedToTurnOff = (warning = {}) => {
  const type = String(warning.warning_type || warning.type || '').toUpperCase();
  if (type !== 'FAILED_TO_TURN_OFF') return false;

  const reading = warning.actual_reading || {};
  if (reading.confirmed_after_07 === true) return true;
  const time = getKualaLumpurTimeParts(reading.heartbeat_at || warning.time);
  if (!time) return false;

  // This rule applies to the morning switch-off boundary only.
  const isAtOrAfterMorningCutoff = time.hour >= 7 && time.hour < 12;
  const power = number(reading.pwr ?? reading.power ?? reading.powerW);
  const voltage = number(reading.vrms ?? reading.voltage);
  return (
    isAtOrAfterMorningCutoff
    && power > FAILED_OFF_POWER_THRESHOLD_W
    && voltage >= FAILED_OFF_MAINS_THRESHOLD_V
  );
};

const auditNightFaultCodes = (payload = {}, window = {}, overviewPoints = []) => {
  const fromMs = Date.parse(window.from || '');
  const toMs = Date.parse(window.to || '');
  const zcdLanterns = new Set();
  const actionableFaultLanterns = new Set();
  const readingsByLantern = new Map();
  const identityDetails = new Map();
  const zcdMinutesByParliament = {};
  const zcdMinutesByGroup = {};
  const codesByLantern = {};

  asArray(overviewPoints).forEach((point) => {
    const details = {
      lanternId: point?.lantern_id || point?.node_id || point?.eui64 || point?.id || 'Unknown lantern',
      eui64: point?.eui64 || point?.node_id || '-',
      parlimen: point?.parlimen || point?.parliament || point?.region || 'Unknown',
      group: point?.group_id || point?.jalan_id || point?.jalan || point?.group_name || 'Unknown',
    };
    [
      point?.eui64,
      point?.node_id,
      point?.lantern_id,
      point?.id,
    ].filter(Boolean).forEach((identity) => {
      identityDetails.set(String(identity).trim().toLowerCase(), details);
    });
  });

  asArray(payload.frames).forEach((frame) => {
    asArray(frame?.data?.features).forEach((feature) => {
      const properties = feature?.properties || {};
      const timestamp = Date.parse(properties.replay_time || '');
      if (Number.isFinite(fromMs) && timestamp < fromMs) return;
      if (Number.isFinite(toMs) && timestamp > toMs) return;

      const lanternId = properties.eui64 || properties.node_id || properties.id;
      if (!lanternId) return;

      const code = String(properties.ack_code || properties.status || '').toUpperCase();
      if (code === 'E1') zcdLanterns.add(String(lanternId));
      if (/^E[3-5]$/.test(code)) actionableFaultLanterns.add(String(lanternId));

      const key = String(lanternId).trim().toLowerCase();
      if (!codesByLantern[key]) codesByLantern[key] = new Set();
      if (code) codesByLantern[key].add(code);
      if (!readingsByLantern.has(key)) readingsByLantern.set(key, []);
      readingsByLantern.get(key).push({
        timestamp,
        code,
        parlimen: properties.parlimen || properties.parliament || 'Unknown',
      });
    });
  });

  let zcdMinutes = 0;
  const offlineLanterns = [];
  readingsByLantern.forEach((readings, lanternKey) => {
    const uniqueReadings = Array.from(
      readings.reduce((acc, reading) => {
        acc.set(`${reading.timestamp}-${reading.code}`, reading);
        return acc;
      }, new Map()).values()
    ).sort((a, b) => a.timestamp - b.timestamp);

    uniqueReadings.forEach((reading, index) => {
      if (reading.code !== 'E1') return;

      const nextTimestamp = uniqueReadings[index + 1]?.timestamp ?? toMs;
      // A status is trusted for at most the same 30-minute freshness window
      // used by the live lantern-state logic.
      const durationMs = Math.max(0, Math.min(nextTimestamp - reading.timestamp, 30 * 60 * 1000));
      const durationMinutes = durationMs / 60000;
      if (durationMinutes <= 0) return;

      const details = identityDetails.get(lanternKey) || {};
      const parlimen = details.parlimen || reading.parlimen || 'Unknown';
      const group = details.group || 'Unknown';
      zcdMinutes += durationMinutes;
      zcdMinutesByParliament[normalizeName(parlimen)] = number(zcdMinutesByParliament[normalizeName(parlimen)]) + durationMinutes;
      zcdMinutesByGroup[normalizeName(group)] = number(zcdMinutesByGroup[normalizeName(group)]) + durationMinutes;
    });

    const gapBoundaries = [
      fromMs,
      ...uniqueReadings.map((reading) => reading.timestamp),
      toMs,
    ].filter(Number.isFinite);
    let offlineMinutes = 0;
    let longestGapMinutes = 0;
    for (let index = 0; index < gapBoundaries.length - 1; index += 1) {
      const gapMinutes = Math.max(0, (gapBoundaries[index + 1] - gapBoundaries[index]) / 60000);
      longestGapMinutes = Math.max(longestGapMinutes, gapMinutes);
      offlineMinutes += Math.max(0, gapMinutes - 30);
    }
    if (offlineMinutes > 0) {
      const details = identityDetails.get(lanternKey) || {};
      offlineLanterns.push({
        lanternId: details.lanternId || lanternKey,
        eui64: details.eui64 || lanternKey,
        parlimen: details.parlimen || uniqueReadings[0]?.parlimen || 'Unknown',
        group: details.group || 'Unknown',
        offlineMinutes,
        longestGapMinutes,
      });
    }
  });

  return {
    zcd: zcdLanterns.size,
    actionableFaults: actionableFaultLanterns.size,
    zcdMinutes,
    zcdMinutesByParliament,
    zcdMinutesByGroup,
    offlineLanterns: offlineLanterns.sort((a, b) => b.offlineMinutes - a.offlineMinutes),
    codesByLantern: Object.fromEntries(
      Object.entries(codesByLantern).map(([key, codes]) => [key, Array.from(codes)])
    ),
  };
};

const normalizeOverview = (payload = {}) => ({
  summary: payload.summary || {},
  zones: asArray(payload.zones),
  incidents: asArray(payload.incidents),
  points: asArray(payload.lantern_light_points || payload.points || payload.lanterns),
});

const stateKeyFromDisplayState = (state) => {
  switch (state) {
    case 'ON':
      return 'on';
    case 'DIM':
      return 'dim';
    case 'OFF':
      return 'off';
    case 'CRITICAL':
      return 'critical';
    case 'LANTERN_FAULT':
      return 'faulty';
    case 'SUPPLY_FAULT':
      return 'power_loss';
    case 'DAY_BURNER':
      return 'day_burner';
    case 'NODE_FAULT':
      return 'node_fault';
    case 'SENSOR_FAULT':
      return 'sensor_fault';
    case 'OFFLINE':
    case 'UNKNOWN':
    default:
      return 'offline';
  }
};

const isLegacyPowerCutPoint = (point = {}) => {
  const status = String(point.ack_code_label || point.ack_code || point.status_code || point.status || '').trim().toUpperCase();
  const rawState = String(point.current_state || point.state || point.status || '').trim().toLowerCase();
  return status === 'E2' || rawState.includes('power_cut') || rawState.includes('power_loss');
};

const buildPeriodParams = (period, parliament) => {
  const selected = PERIODS.find((item) => item.value === period) || PERIODS[0];
  const params = selected.range === 'night'
    ? {}
    : { range: selected.range };
  if (parliament) params.parlimen = parliament;
  return params;
};

const DATE_KEY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

const dateKeyFromValue = (value) => {
  const key = String(value || '').slice(0, 10);
  return DATE_KEY_PATTERN.test(key) ? key : null;
};

const addDaysToDateKey = (dateKey, days) => {
  const date = new Date(`${dateKey}T00:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const buildContinuousNightRows = (rows, dayCount) => {
  const byDate = new Map();
  asArray(rows).forEach((row) => {
    const key = dateKeyFromValue(row.date || row.operation_date);
    if (key) byDate.set(key, { ...row, date: key });
  });

  if (!dayCount || !byDate.size) return asArray(rows);

  const latestDate = [...byDate.keys()].sort().at(-1);
  const startDate = addDaysToDateKey(latestDate, -(dayCount - 1));
  if (!startDate) return asArray(rows);

  return Array.from({ length: dayCount }, (_, index) => {
    const date = addDaysToDateKey(startDate, index);
    return byDate.get(date) || {
      date,
      missing_stored_night: true,
      source: 'missing_night_operation_lantern_daily',
    };
  });
};

const getPointParliament = (point) => point?.parlimen || point?.parliament || point?.region || 'Unknown';
const getPointState = (point) => {
  const displayState = getLanternDisplayState(point);
  if (displayState) return stateKeyFromDisplayState(displayState.state);

  if (isLegacyPowerCutPoint(point)) return 'critical';
  if (isBackendLanternFaulty(point)) return 'faulty';

  const code = String(point?.ack_code || point?.status_code || '').toUpperCase();
  const warningType = String(point?.warning_type || point?.fault_type || '').toUpperCase();

  if (code === 'E1' || warningType === 'ZCD_FAULT') {
    const power = number(point?.pwr ?? point?.power ?? point?.powerW);
    const brightness = number(point?.brightness ?? point?.dim_level);
    if (power > 10 || brightness >= 100) return 'on';
    if (power > 0 || brightness > 0) return 'dim';
    return 'off';
  }

  const rawState = String(point?.current_state || point?.status || 'offline').toLowerCase();
  if (rawState === 'fault' || rawState === 'faulty' || rawState === 'lantern_fault') return 'faulty';
  if (rawState === 'supply_fault') return 'power_loss';
  if (rawState === 'node_fault') return 'node_fault';
  if (rawState === 'sensor_fault') return 'sensor_fault';
  if (rawState === 'critical') return 'critical';
  return rawState;
};
const getRowParliament = (row) => row?.parlimen || row?.parliament || row?.zone || row?.name || 'Unknown';

const summarizeLivePoints = (points, fallbackSummary = {}, zones = []) => {
  const counts = {
    total: points.length || number(fallbackSummary.total_lanterns),
    on: 0,
    dim: 0,
    off: 0,
    critical: 0,
    faulty: 0,
    day_burner: 0,
    node_fault: 0,
    sensor_fault: 0,
    blackout: 0,
    power_loss: 0,
    offline: 0,
  };

  points.forEach((point) => {
    const state = getPointState(point);
    if (counts[state] !== undefined) counts[state] += 1;
    else counts.offline += 1;
  });

  const canonical = fallbackSummary.status_counts;
  if (!points.length && canonical && typeof canonical === 'object') {
    counts.on = number(canonical.on);
    counts.dim = number(canonical.dim);
    counts.off = number(canonical.off);
    counts.critical = number(canonical.critical);
    counts.faulty = number(canonical.lantern_fault);
    counts.power_loss = number(canonical.supply_fault);
    counts.day_burner = number(canonical.day_burner);
    counts.node_fault = number(canonical.node_fault);
    counts.sensor_fault = number(canonical.sensor_fault);
    counts.offline = number(canonical.offline);
  }

  if (!points.length && !canonical && zones.length) {
    counts.total = 0;
    counts.on = 0;
    counts.dim = 0;
    counts.off = 0;
    counts.critical = 0;
    counts.faulty = 0;
    counts.day_burner = 0;
    counts.node_fault = 0;
    counts.sensor_fault = 0;
    counts.blackout = 0;
    counts.power_loss = 0;
    counts.offline = 0;

    zones.forEach((zone) => {
      counts.total += number(zone.total);
      counts.on += number(zone.on);
      counts.dim += number(zone.dim);
      counts.off += number(zone.off);
      counts.critical += number(zone.critical) + number(zone.power_loss) + number(zone.power_cut);
      counts.faulty += number(zone.lantern_faults ?? zone.lantern_faulty ?? zone.lantern_fault ?? zone.faulty);
      counts.day_burner += number(zone.day_burner ?? zone.day_burners);
      counts.node_fault += number(zone.node_fault);
      counts.sensor_fault += number(zone.sensor_fault);
      counts.blackout += number(zone.blackout);
      counts.power_loss += number(zone.supply_fault);
      counts.offline += number(zone.offline);
    });
  }

  if (fallbackSummary.blackout_zone_count != null || fallbackSummary.blackout_areas != null) {
    counts.blackout = number(fallbackSummary.blackout_zone_count ?? fallbackSummary.blackout_areas);
  }

  if (!points.length && !zones.length) {
    counts.offline = number(fallbackSummary.offline);
    counts.power_loss = number(fallbackSummary.supply_fault);
    counts.critical = number(fallbackSummary.critical ?? fallbackSummary.power_loss);
    counts.day_burner = number(fallbackSummary.day_burner ?? fallbackSummary.day_burners);
    counts.node_fault = number(fallbackSummary.node_fault);
    counts.sensor_fault = number(fallbackSummary.sensor_fault);
    counts.blackout = number(fallbackSummary.blackout || fallbackSummary.lantern_blackout);
    counts.faulty = number(fallbackSummary.lantern_faults ?? fallbackSummary.lantern_faulty ?? fallbackSummary.lantern_fault);
    counts.on = number(fallbackSummary.active_tonight);
  }

  counts.active = counts.on + counts.dim;
  counts.issues = counts.critical + counts.faulty + counts.day_burner + counts.node_fault + counts.sensor_fault + counts.blackout + counts.power_loss;
  counts.availability = counts.total > 0
    ? Math.round(((counts.total - counts.offline) / counts.total) * 100)
    : 0;
  return counts;
};

const makeEmptyParliament = (name) => ({
  name,
  total: 0,
  active: 0,
  on: 0,
  dim: 0,
  off: 0,
  offline: 0,
  issues: 0,
  power_loss: 0,
  critical: 0,
  faulty: 0,
  node_fault: 0,
  sensor_fault: 0,
  blackout: 0,
  kwh: 0,
  missing: 0,
});

const buildParliamentOptions = (overview, dashboard = {}) => {
  const byParliament = new Map(KL_PARLIAMENTS.map((name) => [name, makeEmptyParliament(name)]));
  const zoneBackedParliaments = new Set();

  const ensureBucket = (rawName) => {
    const normalized = normalizeName(rawName);
    const canonical = KL_PARLIAMENTS.find((name) => normalizeName(name) === normalized) || String(rawName || 'Unknown').trim() || 'Unknown';
    if (!byParliament.has(canonical)) byParliament.set(canonical, makeEmptyParliament(canonical));
    return byParliament.get(canonical);
  };

  asArray(overview.zones).forEach((zone) => {
    const bucket = ensureBucket(zone.parlimen);
    zoneBackedParliaments.add(normalizeName(bucket.name));
    const active = number(zone.active) || number(zone.on) + number(zone.dim);
    bucket.total += number(zone.total);
    bucket.active += active;
    bucket.on += number(zone.on);
    bucket.dim += number(zone.dim);
    bucket.off += number(zone.off);
    bucket.offline += number(zone.offline);
    const critical = number(zone.critical) + number(zone.power_loss) + number(zone.power_cut);
    const lanternFault = number(zone.lantern_faults ?? zone.lantern_faulty ?? zone.lantern_fault ?? zone.faulty);
    const nodeFault = number(zone.node_fault);
    const sensorFault = number(zone.sensor_fault);
    const blackout = number(zone.blackout);
    const supplyFault = number(zone.supply_fault);
    bucket.critical += critical;
    bucket.faulty += lanternFault;
    bucket.node_fault += nodeFault;
    bucket.sensor_fault += sensorFault;
    bucket.blackout += blackout;
    bucket.power_loss += supplyFault;
    bucket.issues += critical + lanternFault + nodeFault + sensorFault + blackout + supplyFault;
  });

  asArray(overview.points).forEach((point) => {
    const bucket = ensureBucket(getPointParliament(point));
    if (zoneBackedParliaments.has(normalizeName(bucket.name))) return;
    bucket.total += 1;
    const state = getPointState(point);
    if (bucket[state] !== undefined) bucket[state] += 1;
    else bucket.offline += 1;
    bucket.active = bucket.on + bucket.dim;
    bucket.issues = bucket.critical + bucket.faulty + bucket.node_fault + bucket.sensor_fault + bucket.blackout + bucket.power_loss;
  });

  asArray(dashboard.energy_by_parlimen || dashboard.parliament_stats).forEach((row) => {
    const bucket = ensureBucket(getRowParliament(row));
    bucket.total = Math.max(bucket.total, number(row.total));
    bucket.kwh = number(row.period_kwh ?? row.kwh);
    bucket.missing = number(row.missing_reports);
    if (bucket.issues === 0) {
      bucket.issues = number(row.critical)
        + number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.faulty)
        + number(row.node_fault)
        + number(row.sensor_fault)
        + number(row.power_cut_events)
        + number(row.lantern_blackout);
    }
  });

  return [...byParliament.values()]
    .map((item) => ({
      ...item,
      health: item.total > 0 ? Math.round((item.active / item.total) * 100) : 0,
    }))
    .filter((item) => normalizeName(item.name) !== 'UNKNOWN' || item.total > 0)
    .sort((a, b) => {
      const ak = KL_PARLIAMENTS.includes(a.name) ? 0 : 1;
      const bk = KL_PARLIAMENTS.includes(b.name) ? 0 : 1;
      return ak - bk || a.name.localeCompare(b.name);
    });
};

export default function StatisticsPage() {
  const [period, setPeriod] = useState('today');
  const [selectedParliament, setSelectedParliament] = useState('');
  const [searchQuery, setSearchQuery] = useState('');
  const [nightLanternQuery, setNightLanternQuery] = useState('');
  const [nightReportParliament, setNightReportParliament] = useState('');
  const [nightReportJalan, setNightReportJalan] = useState('');
  const [nightReportOutcome, setNightReportOutcome] = useState('');
  const [activeNightSection, setActiveNightSection] = useState('night-overview');
  const [showNightSectionIndicator, setShowNightSectionIndicator] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [historicalNightMetrics, setHistoricalNightMetrics] = useState({});

  const isToday = period === 'today';
  const isNight = period === 'night';
  const historicalNightDays = period === '7days' ? 7 : period === '30days' ? 30 : 0;
  const isHistoricalNightPeriod = historicalNightDays > 0;
  const reportSections = useMemo(() => {
    if (isNight) return NIGHT_REPORT_SECTIONS;
    if (isToday) {
      return [
        { id: 'live-lantern-state', number: '01', label: 'Live State', icon: Activity },
        { id: 'period-operation', number: '02', label: 'Energy Trend', icon: BatteryCharging },
        { id: 'energy-by-parliament', number: '03', label: 'Energy', icon: BatteryCharging },
        { id: 'lantern-operation-visuals', number: '04', label: 'Operation Visuals', icon: Clock3 },
      ];
    }
    if (isHistoricalNightPeriod) {
      return [
        { id: 'night-history', number: '01', label: `${historicalNightDays}-Day Nights`, icon: Moon },
        { id: 'energy-by-parliament', number: '02', label: 'Energy', icon: BatteryCharging },
        { id: 'recurring-hotspots', number: '03', label: 'Recurring Hotspots', icon: AlertTriangle },
      ];
    }
    return [];
  }, [historicalNightDays, isHistoricalNightPeriod, isNight, isToday]);
  const statisticsQuery = useStatisticsData({
    auditNightFaultCodes,
    buildPeriodParams,
    normalizeOverview,
    period,
    selectedParliament,
  });
  const state = {
    loading: statisticsQuery.isPending,
    error: statisticsQuery.error?.message || null,
    lastUpdated: statisticsQuery.data?.lastUpdated || null,
    overview: statisticsQuery.data?.overview || emptyOverview,
    navigationOverview: statisticsQuery.data?.navigationOverview || emptyOverview,
    dashboard: statisticsQuery.data?.dashboard || {},
    operations: statisticsQuery.data?.operations || {},
    nightSummary: statisticsQuery.data?.nightSummary || {},
    nightWarnings: statisticsQuery.data?.nightWarnings || { items: [] },
    nightTrend: statisticsQuery.data?.nightTrend || { rows: [] },
    warningZones: statisticsQuery.data?.warningZones || { rows: [] },
    repeatedFaults: statisticsQuery.data?.repeatedFaults || { rows: [] },
    nightEnergyPattern: statisticsQuery.data?.nightEnergyPattern || { rows: [] },
    nightFaultAudit: statisticsQuery.data?.nightFaultAudit || null,
  };

  useEffect(() => {
    setActiveNightSection(reportSections[0]?.id || '');
  }, [reportSections]);

  useEffect(() => {
    if (!isHistoricalNightPeriod) {
      setHistoricalNightMetrics({});
      return undefined;
    }

    const allTrendRows = asArray(state.nightTrend.rows);
    if (!allTrendRows.length) return undefined;

    let cancelled = false;

    // Immediately populate metrics from nightTrend rows so data displays instantly without waiting or errors
    const initialMetrics = {};
    allTrendRows.forEach((row) => {
      const date = String(row.date || '').slice(0, 10);
      initialMetrics[date] = {
        lateOn: optionalNumber(row.late_on, row.late_on_count, row.turn_on_analysis?.late_on),
        uptime: optionalNumber(row.operational_uptime_pct, row.uptime_pct),
        totalLanterns: optionalNumber(row.total_lanterns),
        normal: optionalNumber(row.normal),
        warning: optionalNumber(row.warning),
        critical: optionalNumber(row.critical),
        supplyFault: optionalNumber(row.supply_fault ?? row.supply_faults),
        sensorFault: optionalNumber(row.sensor_fault ?? row.sensor_faults),
        nodeFault: optionalNumber(row.node_fault ?? row.node_faults ?? row.day_burner ?? row.day_burners),
        lanternFault: optionalNumber(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.fault),
        noData: optionalNumber(row.no_data),
      };
    });
    setHistoricalNightMetrics(initialMetrics);

    const loadHistoricalMetrics = async () => {
      const metrics = { ...initialMetrics };
      const batchSize = 2;

      for (let index = 0; index < allTrendRows.length; index += batchSize) {
        const batch = allTrendRows.slice(index, index + batchSize);
        const results = await Promise.allSettled(batch.map((row) => (
          getNightOperationSummary({
            ...(selectedParliament ? { parlimen: selectedParliament } : {}),
            operation_date: String(row.date || '').slice(0, 10),
            summary_only: 'true',
          })
        )));

        if (cancelled) return;
        results.forEach((result, resultIndex) => {
          if (result.status !== 'fulfilled' || !result.value) return;
          const row = batch[resultIndex];
          const date = String(row.date || '').slice(0, 10);
          const summary = result.value?.summary && typeof result.value.summary === 'object'
            ? result.value.summary
            : result.value || {};
          metrics[date] = {
            lateOn: optionalNumber(
              result.value?.turn_on_analysis?.late_on,
              summary.late_on,
              summary.late_on_count,
              metrics[date]?.lateOn
            ),
            uptime: optionalNumber(
              summary.operational_uptime_pct,
              summary.uptime_pct,
              metrics[date]?.uptime
            ),
            totalLanterns: optionalNumber(summary.total_lanterns, metrics[date]?.totalLanterns),
            normal: optionalNumber(summary.normal, metrics[date]?.normal),
            warning: optionalNumber(summary.warning, metrics[date]?.warning),
            critical: optionalNumber(summary.critical, metrics[date]?.critical),
            supplyFault: optionalNumber(summary.supply_fault ?? summary.supply_faults, metrics[date]?.supplyFault),
            sensorFault: optionalNumber(summary.sensor_fault ?? summary.sensor_faults, metrics[date]?.sensorFault),
            nodeFault: optionalNumber(summary.node_fault ?? summary.node_faults ?? summary.day_burner ?? summary.day_burners, metrics[date]?.nodeFault),
            lanternFault: optionalNumber(summary.lantern_faults ?? summary.lantern_faulty ?? summary.lantern_fault ?? summary.fault, metrics[date]?.lanternFault),
            noData: optionalNumber(summary.no_data, metrics[date]?.noData),
          };
        });
      }

      if (!cancelled) setHistoricalNightMetrics(metrics);
    };

    loadHistoricalMetrics();
    return () => {
      cancelled = true;
    };
  }, [isHistoricalNightPeriod, selectedParliament, state.nightTrend.rows]);

  useEffect(() => {
    if (!reportSections.length) return undefined;

    const sections = reportSections
      .map((item) => document.getElementById(item.id))
      .filter(Boolean);
    if (!sections.length) return undefined;

    let animationFrame = 0;
    const updateActiveSection = () => {
      animationFrame = 0;
      const readingLine = window.innerHeight * 0.36;
      const sectionAtReadingLine = sections.find((section) => {
        const rect = section.getBoundingClientRect();
        return rect.top <= readingLine && rect.bottom >= readingLine;
      });
      const closestSection = sectionAtReadingLine || sections.reduce((closest, section) => {
        const rect = section.getBoundingClientRect();
        const distance = Math.abs(((rect.top + rect.bottom) / 2) - readingLine);
        return !closest || distance < closest.distance ? { section, distance } : closest;
      }, null)?.section;

      if (closestSection?.id) {
        setActiveNightSection((current) => current === closestSection.id ? current : closestSection.id);
      }
    };
    const scheduleUpdate = () => {
      if (animationFrame) return;
      animationFrame = window.requestAnimationFrame(updateActiveSection);
    };

    updateActiveSection();
    document.addEventListener('scroll', scheduleUpdate, true);
    window.addEventListener('resize', scheduleUpdate);
    return () => {
      document.removeEventListener('scroll', scheduleUpdate, true);
      window.removeEventListener('resize', scheduleUpdate);
      if (animationFrame) window.cancelAnimationFrame(animationFrame);
    };
  }, [reportSections, state.loading]);

  useEffect(() => {
    if (!reportSections.length) {
      setShowNightSectionIndicator(false);
      return undefined;
    }

    setShowNightSectionIndicator(true);
    const timeout = window.setTimeout(() => setShowNightSectionIndicator(false), 1800);
    return () => window.clearTimeout(timeout);
  }, [activeNightSection, reportSections]);

  const parliamentOptions = useMemo(
    () => buildParliamentOptions(state.navigationOverview, selectedParliament ? {} : state.dashboard),
    [selectedParliament, state.dashboard, state.navigationOverview]
  );
  const selectedPoints = useMemo(() => {
    const selected = normalizeName(selectedParliament);
    return selected
      ? state.overview.points.filter((point) => normalizeName(getPointParliament(point)) === selected)
      : state.overview.points;
  }, [selectedParliament, state.overview.points]);

  const liveMetrics = useMemo(() => summarizeLivePoints(
    selectedPoints,
    state.overview.summary,
    state.overview.zones
  ), [selectedPoints, state.overview.summary, state.overview.zones]);

  const displayScope = selectedParliament || 'All Kuala Lumpur Parliament Zones';
  const selectedOption = useMemo(
    () => parliamentOptions.find((item) => normalizeName(item.name) === normalizeName(selectedParliament)),
    [parliamentOptions, selectedParliament]
  );
  const displayedParliamentCount = selectedParliament ? 1 : KL_PARLIAMENTS.length;

  const filteredParliamentOptions = useMemo(() => {
    const query = searchQuery.trim().toLowerCase();
    if (!query) return parliamentOptions;
    return parliamentOptions.filter((item) => item.name.toLowerCase().includes(query));
  }, [parliamentOptions, searchQuery]);

  const dashboardKpis = state.dashboard.kpis || {};
  const operationsKpis = state.operations.kpis || {};
  // Operation KPIs are the source of truth, including valid zero values.
  // Nullish fallback avoids replacing a real 0 with a dashboard snapshot.
  const periodTotal = number(operationsKpis.total_lanterns ?? dashboardKpis.total_lanterns);
  const periodOn = number(operationsKpis.lantern_on ?? dashboardKpis.lantern_on);
  const periodCritical = number(operationsKpis.critical ?? dashboardKpis.critical)
    + number(operationsKpis.power_cut ?? dashboardKpis.power_cut_events ?? dashboardKpis.power_cut ?? 0);
  const periodFault = number(
    operationsKpis.lantern_faults
    ?? operationsKpis.lantern_faulty
    ?? operationsKpis.faulty
    ?? dashboardKpis.lantern_faults
    ?? dashboardKpis.lantern_faulty
    ?? dashboardKpis.faulty
  );
  const periodNodeFault = number(operationsKpis.node_fault ?? dashboardKpis.node_fault);
  const periodSensorFault = number(operationsKpis.sensor_fault ?? dashboardKpis.sensor_fault);
  const periodSupplyFault = number(
    operationsKpis.supply_fault
    ?? dashboardKpis.supply_fault
    ?? 0
  );
  const periodExpectedOff = number(operationsKpis.expected_on_but_off ?? dashboardKpis.lantern_late_on);
  const periodBlackout = number(
    state.overview.summary?.blackout_zone_count
    ?? state.overview.summary?.blackout_areas
    ?? operationsKpis.blackout_zone_count
    ?? operationsKpis.blackout
    ?? operationsKpis.lantern_blackout
    ?? dashboardKpis.blackout_zone_count
    ?? dashboardKpis.blackout_areas
    ?? dashboardKpis.lantern_blackout
  );
  const periodExclusiveOff = Math.max(
    0,
    periodTotal - periodOn - periodExpectedOff - periodCritical - periodFault - periodNodeFault - periodSensorFault - periodSupplyFault
  );
  const statusChartData = [
    { name: 'ON', value: periodOn, fill: STATUS_COLORS.on },
    { name: 'OFF', value: periodExclusiveOff, fill: STATUS_COLORS.off },
    { name: 'Expected ON but OFF', value: periodExpectedOff, fill: STATUS_COLORS.dim },
    { name: 'Critical', value: periodCritical, fill: STATUS_COLORS.critical },
    { name: 'Supply Fault', value: periodSupplyFault, fill: STATUS_COLORS.power_loss },
    { name: 'Lantern Fault', value: periodFault, fill: STATUS_COLORS.faulty },
    { name: 'Node Fault', value: periodNodeFault, fill: STATUS_COLORS.node_fault },
    { name: 'Sensor Fault', value: periodSensorFault, fill: STATUS_COLORS.sensor_fault },
  ].filter((item) => item.value > 0 || periodTotal === 0);

  const livePieData = Object.entries(STATUS_LABELS)
    .filter(([key]) => key !== 'blackout')
    .map(([key, label]) => ({ name: label, value: liveMetrics[key] || 0, fill: STATUS_COLORS[key] }))
    .filter((item) => item.value > 0);

  const energyTrend = asArray(state.dashboard.energy_trend).map((row) => ({
    label: row.label,
    kwh: number(row.kwh),
  }));

  const energyByParliament = asArray(state.dashboard.energy_by_parlimen || state.dashboard.parliament_stats)
    .map((row) => ({
      name: row.parlimen || row.zone || 'Unknown',
      total: number(row.total),
      kwh: number(row.period_kwh ?? row.kwh),
      night_kwh: number(row.night_kwh),
      faults: number(row.critical)
        + number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.faulty)
        + number(row.node_fault)
        + number(row.sensor_fault)
        + number(row.power_cut_events)
        + number(row.lantern_blackout),
      missing: number(row.missing_reports),
    }))
    .sort((a, b) => b.kwh - a.kwh);

  const operationRows = asArray(state.operations.rows);
  const parliamentHealthVisualData = parliamentOptions
    .map((item) => ({
      name: item.name,
      on: number(item.on),
      off: number(item.off),
      critical: number(item.critical),
      faulty: number(item.faulty),
      supply: number(item.power_loss ?? item.supply_fault),
      node: number(item.node_fault),
      sensor: number(item.sensor_fault),
      blackout: number(item.blackout),
      total: number(item.on)
        + number(item.off)
        + number(item.critical)
        + number(item.faulty)
        + number(item.power_loss ?? item.supply_fault)
        + number(item.node_fault)
        + number(item.sensor_fault)
        + number(item.blackout),
    }))
    .filter((item) => (selectedParliament ? normalizeName(item.name) === normalizeName(selectedParliament) : item.total >= 0))
    .sort((a, b) => b.total - a.total);
  const groupEnergyVisualData = Object.values(
    operationRows.reduce((acc, row) => {
      const key = row.group_id || 'Ungrouped';
      if (!acc[key]) {
        acc[key] = {
          name: key,
          consumed: 0,
          actual: 0,
          expected: 0,
        };
      }
      acc[key].consumed += number(row.consumed_kwh);
      acc[key].actual += number(row.actual_power_w);
      acc[key].expected += number(row.expected_power_w);
      return acc;
    }, {})
  )
    .sort((a, b) => b.consumed - a.consumed)
    .slice(0, 10);
  const powerCompareVisualData = operationRows
    .map((row) => ({
      name: row.lantern_id || row.node_id || 'Lantern',
      actual: number(row.actual_power_w),
      expected: number(row.expected_power_w),
      consumed: number(row.consumed_kwh),
    }))
    .filter((row) => row.actual > 0 || row.expected > 0 || row.consumed > 0)
    .sort((a, b) => b.consumed - a.consumed)
    .slice(0, 10);
  const allNightWarnings = asArray(state.nightWarnings.items);
  const warningsByLantern = allNightWarnings.reduce((acc, warning) => {
    const identities = [
      warning.eui64,
      warning.node_id,
      warning.lantern_id,
    ].filter(Boolean).map((value) => String(value).trim().toLowerCase());
    identities.forEach((identity) => {
      if (!acc[identity]) acc[identity] = [];
      acc[identity].push(warning);
    });
    return acc;
  }, {});
  const storedNightLanterns = asArray(state.nightSummary.turn_on_analysis?.lanterns);
  const classificationSources = storedNightLanterns.length
    ? storedNightLanterns
    : ((isNight || isHistoricalNightPeriod) ? [] : (operationRows.length ? operationRows : selectedPoints));
  const nightLanternClassifications = classificationSources.map((row) => {
    const identities = [
      row.eui64,
      row.node_id,
      row.lantern_id,
      row.id,
    ].filter(Boolean).map((value) => String(value).trim().toLowerCase());
    const lanternWarnings = Array.from(new Set(
      identities.flatMap((identity) => warningsByLantern[identity] || [])
    ));
    const warningTypes = Array.from(new Set(lanternWarnings.map(
      (warning) => normalizeToken(warning.warning_type || warning.type || 'UNKNOWN')
    )));
    const codes = Array.from(new Set(
      identities.flatMap((identity) => state.nightFaultAudit?.codesByLantern?.[identity] || [])
    )).map(normalizeToken);
    const actionableFaultCodes = codes.filter((code) => /^E[3-5]$/.test(code));
    const confirmedFailedOffWarning = lanternWarnings.find(isConfirmedFailedToTurnOff);
    const confirmedFailedToTurnOff = Boolean(confirmedFailedOffWarning);
    const failedOffReading = confirmedFailedOffWarning?.actual_reading || null;
    const analyticsFaultTypes = warningTypes.filter((type) => ANALYTICS_FAULT_TYPES.has(type));
    const sensorEvidenceTypes = warningTypes.filter((type) => SENSOR_EVIDENCE_TYPES.has(type));
    const powerCutWarnings = (codes.some((c) => ['E2', 'POWER_CUT', 'POWER_LOSS', 'AC_LOSS', 'BLACKOUT'].includes(c))) ? ['CRITICAL_POWER_CUT'] : [];
    const backendEvidence = getBackendOutcomeEvidence(row);
    const storedOutcome = normalizeToken(row.outcome || row.worst_state);

    const isPowerCut = powerCutWarnings.length > 0 || backendEvidence.isCriticalFault || ['CRITICAL', 'POWER_CUT', 'POWER_LOSS', 'E2', 'BLACKOUT'].includes(storedOutcome);
    const sensorFaultEvidence = sensorEvidenceTypes.length > 0 || backendEvidence.isSensorFault || storedOutcome === 'SENSOR_FAULT';
    const nodeFaultEvidence = confirmedFailedToTurnOff || backendEvidence.isNodeFault || storedOutcome === 'NODE_FAULT';
    const supplyFaultEvidence = !isPowerCut && (backendEvidence.isSupplyFault || storedOutcome === 'SUPPLY_FAULT');
    const lanternFaultEvidence = backendEvidence.isLanternFault || ['FAULT', 'FAULTY', 'LANTERN_FAULT'].includes(storedOutcome);

    const outcome = storedOutcome === 'NO_DATA'
      ? 'NO_DATA'
      : (
        isPowerCut
          ? 'CRITICAL'
          : (
            lanternFaultEvidence
              ? 'FAULT'
              : (
                supplyFaultEvidence
                  ? 'SUPPLY_FAULT'
                  : (
                    sensorFaultEvidence
                      ? 'SENSOR_FAULT'
                      : (
                        nodeFaultEvidence
                          ? 'NODE_FAULT'
                          : (
                            ['NORMAL', 'WARNING'].includes(storedOutcome)
                              ? storedOutcome
                              : (actionableFaultCodes.length ? 'WARNING' : 'NORMAL')
                          )
                      )
                  )
              )
          )
      );
    const observedTypes = Array.from(new Set([
      ...(outcome === 'NO_DATA' ? ['NO_HEARTBEAT_DURING_OPERATION'] : []),
      ...(outcome === 'NODE_FAULT' ? ['NODE_CONTROL_OFF_MISMATCH'] : []),
      ...powerCutWarnings,
      ...((outcome === 'FAULT' || outcome === 'WARNING' || outcome === 'SENSOR_FAULT') ? actionableFaultCodes.map((code) => `NODE_REPORTED_${code}`) : []),
      ...analyticsFaultTypes,
      ...(backendEvidence.faultCode && backendEvidence.faultCode !== '-' ? [backendEvidence.faultCode] : []),
      ...(warningTypes.includes('NO_KWH_REPORT') ? ['NO_KWH_REPORT'] : []),
    ]));

    return {
      lanternId: row.lantern_id || row.node_id || row.eui64 || 'Unknown lantern',
      eui64: row.eui64 || row.node_id || '-',
      group: row.group_id || row.jalan_id || row.jalan || 'Unknown',
      parlimen: row.parlimen || row.parliament || row.region || 'Unknown',
      outcome,
      types: observedTypes.length ? observedTypes : [
        outcome === 'NO_DATA' ? 'NO_HEARTBEAT_DURING_OPERATION' :
        ['NORMAL', 'WARNING'].includes(outcome) ? 'NORMAL_OPERATION' : outcome
      ],
      confirmedFailedToTurnOff,
      failedOffEvidence: failedOffReading ? {
        confirmedAt: failedOffReading.heartbeat_at || confirmedFailedOffWarning.time || null,
        confirmedPower: failedOffReading.pwr ?? null,
        confirmedVoltage: failedOffReading.vrms ?? null,
        turnedOffAt: failedOffReading.turned_off_at || null,
        turnOffDelayMinutes: failedOffReading.turn_off_delay_minutes ?? null,
        offPower: failedOffReading.off_pwr ?? null,
        offVoltage: failedOffReading.off_vrms ?? null,
        offAckCode: failedOffReading.off_ack_code || null,
        turnOffReason: failedOffReading.turn_off_reason || null,
      } : null,
    };
  }).sort((a, b) => {
    const priority = { SUPPLY_FAULT: 0, SENSOR_FAULT: 1, NODE_FAULT: 2, FAULT: 3, WARNING: 4, NO_DATA: 5, NORMAL: 6 };
    return priority[a.outcome] - priority[b.outcome] || a.lanternId.localeCompare(b.lanternId);
  });
  const nightReportParliamentOptions = Array.from(new Set(
    nightLanternClassifications.map((row) => row.parlimen).filter(Boolean)
  )).sort((a, b) => a.localeCompare(b));
  const nightReportJalanOptions = Array.from(new Set(
    nightLanternClassifications
      .filter((row) => !nightReportParliament || normalizeName(row.parlimen) === normalizeName(nightReportParliament))
      .map((row) => row.group)
      .filter(Boolean)
  )).sort((a, b) => a.localeCompare(b));
  const filteredNightLanternClassifications = nightLanternClassifications.filter((row) => {
    const query = nightLanternQuery.trim().toLowerCase();
    if (nightReportParliament && normalizeName(row.parlimen) !== normalizeName(nightReportParliament)) return false;
    if (nightReportJalan && normalizeName(row.group) !== normalizeName(nightReportJalan)) return false;
    if (nightReportOutcome && row.outcome !== nightReportOutcome) return false;
    if (!query) return true;
    return [row.lanternId, row.eui64, row.group, row.parlimen, row.outcome, ...row.types]
      .some((value) => String(value).toLowerCase().includes(query));
  });
  const classificationCounts = nightLanternClassifications.reduce((acc, row) => {
    acc[row.outcome] = (acc[row.outcome] || 0) + 1;
    return acc;
  }, { NORMAL: 0, WARNING: 0, SUPPLY_FAULT: 0, SENSOR_FAULT: 0, NODE_FAULT: 0, FAULT: 0, NO_DATA: 0 });
  const classificationTotal = Object.values(classificationCounts).reduce((sum, value) => sum + number(value), 0);

  const rawNightSummary = state.nightSummary.summary && typeof state.nightSummary.summary === 'object'
    ? state.nightSummary.summary
    : {};
  const nightSummary = { ...rawNightSummary };
  Object.entries(state.nightSummary || {}).forEach(([key, value]) => {
    if (key !== 'summary' && value !== undefined && value !== null) {
      nightSummary[key] = value;
    }
  });
  // Keep the headline outcome in lockstep with the detail rows. Older summary
  // payloads may expose a broad `fault` count that includes supply/sensor/node evidence.
  const selmosNightMeta = state.nightSummary.integrations?.selmos || null;
  const hasLimitedNightDetails = Boolean(selmosNightMeta?.detail_limited);
  const turnOnAnalysis = state.nightSummary.turn_on_analysis || {};
  const switchOnTiming = getSwitchOnTiming(turnOnAnalysis);
  const turnOnTimeline = getSwitchOnTimeline(turnOnAnalysis);
  const turnOnLanterns = asArray(turnOnAnalysis.lanterns);
  const onByCutoffCount = firstPresent(turnOnAnalysis.on_by_cutoff, turnOnAnalysis.on_by_04);
  const onByCutoffPct = firstPresent(turnOnAnalysis.on_by_cutoff_pct, turnOnAnalysis.on_by_04_pct);
  const nightParliamentUptime = asArray(state.nightSummary.uptime_by_parlimen);
  const nightJalanUptime = asArray(state.nightSummary.uptime_by_jalan);
  const summaryTotal = number(nightSummary.total_lanterns);
  const nightOutcomeCounts = classificationTotal > 0 && !hasLimitedNightDetails
    ? {
      total: summaryTotal || classificationTotal,
      normal: classificationCounts.NORMAL,
      warning: classificationCounts.WARNING,
      critical: classificationCounts.CRITICAL,
      supplyFault: classificationCounts.SUPPLY_FAULT,
      sensorFault: classificationCounts.SENSOR_FAULT,
      nodeFault: classificationCounts.NODE_FAULT,
      lanternFault: classificationCounts.FAULT,
      noData: classificationCounts.NO_DATA,
    }
    : {
      total: summaryTotal,
      normal: number(nightSummary.normal),
      warning: number(nightSummary.warning),
      critical: number(nightSummary.critical) + number(nightSummary.power_cut),
      supplyFault: number(nightSummary.supply_fault ?? nightSummary.supply_faults),
      sensorFault: number(nightSummary.sensor_fault ?? nightSummary.sensor_faults),
      nodeFault: number(nightSummary.node_fault ?? nightSummary.node_faults ?? nightSummary.day_burner ?? nightSummary.day_burners),
      lanternFault: number(nightSummary.lantern_faults ?? nightSummary.lantern_faulty ?? nightSummary.lantern_fault ?? nightSummary.fault),
      noData: number(nightSummary.no_data),
    };
  const nightClassificationBadgeCounts = {
    NORMAL: number(nightOutcomeCounts.normal),
    WARNING: number(nightOutcomeCounts.warning),
    CRITICAL: number(nightOutcomeCounts.critical),
    SUPPLY_FAULT: number(nightOutcomeCounts.supplyFault),
    SENSOR_FAULT: number(nightOutcomeCounts.sensorFault),
    NODE_FAULT: number(nightOutcomeCounts.nodeFault),
    FAULT: number(nightOutcomeCounts.lanternFault),
    NO_DATA: number(nightOutcomeCounts.noData),
  };
  const lastNightOutcomeData = [
    { name: 'Normal', value: number(nightOutcomeCounts.normal), fill: STATUS_COLORS.on },
    { name: 'Warnings', value: number(nightOutcomeCounts.warning), fill: STATUS_COLORS.dim },
    { name: 'Critical Fault', value: number(nightOutcomeCounts.critical), fill: STATUS_COLORS.critical },
    { name: 'Supply Fault', value: number(nightOutcomeCounts.supplyFault), fill: STATUS_COLORS.power_loss },
    { name: 'Sensor Fault', value: number(nightOutcomeCounts.sensorFault), fill: STATUS_COLORS.sensor_fault },
    { name: 'Node Fault', value: number(nightOutcomeCounts.nodeFault), fill: STATUS_COLORS.node_fault },
    { name: 'Lantern Fault', value: number(nightOutcomeCounts.lanternFault), fill: STATUS_COLORS.faulty },
    { name: 'No Data', value: number(nightOutcomeCounts.noData), fill: STATUS_COLORS.offline },
  ];
  const lastNightOutcomeSlices = lastNightOutcomeData.filter((item) => item.value > 0);
  const nightTotal = number(nightOutcomeCounts.total);
  const nightUptime = number(nightSummary.operational_uptime_pct ?? nightSummary.uptime_pct);
  const nightCompliance = number(nightSummary.operation_compliance_pct);
  const nightHeartbeat = number(nightSummary.heartbeat_reporting_rate_pct);
  const nightParliamentChartData = nightParliamentUptime
    .map((row) => ({
      ...row,
      name: row.name || 'Unknown',
      uptime: number(row.operational_uptime_pct),
      reporting: number(row.reporting_availability_pct),
      issueHours: number(row.issue_minutes) / 60,
    }))
    .sort((a, b) => a.uptime - b.uptime);
  const nightJalanMatrixData = nightJalanUptime
    .map((row) => ({
      name: row.name || 'Unknown road',
      parlimen: row.parlimen || 'Unknown',
      uptime: number(row.operational_uptime_pct),
      reporting: number(row.reporting_availability_pct),
      lanterns: Math.max(1, number(row.total_lanterns)),
    }))
    .sort((a, b) => a.uptime - b.uptime);
  const latestCorrectedNightDate = String(state.nightSummary.operation_date || '').slice(0, 10);
  const historicalNightRows = buildContinuousNightRows(state.nightTrend.rows, historicalNightDays);
  const nightTrend = historicalNightRows.map((row) => {
    const dateKey = String(row.date || '').slice(0, 10);
    const historicalMetrics = historicalNightMetrics[dateKey] || {};
    const isMissingNightRow = row.missing_stored_night === true;
    const isLatestCorrectedNight = latestCorrectedNightDate
      && dateKey === latestCorrectedNightDate;
    // When historical metrics come from the per-date summary API, it may cover a
    // different scope (e.g. all-regions 80k vs trend-scoped 40k). Scale proportionally.
    const trendTotal = number(row.total_lanterns);
    const summaryTotal = number(historicalMetrics.totalLanterns);
    const scaleFactor = (summaryTotal > 0 && trendTotal > 0 && summaryTotal !== trendTotal)
      ? trendTotal / summaryTotal
      : 1;
    const scaled = (value) => Math.round(number(value) * scaleFactor);
    const lateOn = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? optionalNumber(turnOnAnalysis.late_on, nightSummary.late_on, nightSummary.late_on_count)
      : optionalNumber(
        row.late_on,
        row.late_on_count,
        row.late_on_lanterns,
        row.turn_on_late,
        historicalMetrics.lateOn
      );
    const uptime = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? optionalNumber(nightSummary.operational_uptime_pct, nightSummary.uptime_pct)
      : optionalNumber(
        row.operational_uptime_pct,
        row.uptime_pct,
        row.uptime,
        row.operation_uptime_pct,
        historicalMetrics.uptime
      );
    const rawWarning = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.warning)
      : (historicalMetrics.warning !== null && historicalMetrics.warning !== undefined)
        ? scaled(historicalMetrics.warning)
        : number(row.warnings ?? row.active_warnings ?? row.warning);
    const rawCritical = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.critical)
      : (historicalMetrics.critical !== null && historicalMetrics.critical !== undefined)
        ? scaled(historicalMetrics.critical)
        : number(row.critical) + number(row.power_cut);
    const rawSupplyFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.supplyFault)
      : (historicalMetrics.supplyFault !== null && historicalMetrics.supplyFault !== undefined)
        ? scaled(historicalMetrics.supplyFault)
        : number(row.supply_fault ?? row.supply_faults);
    const rawSensorFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.sensorFault)
      : (historicalMetrics.sensorFault !== null && historicalMetrics.sensorFault !== undefined)
        ? scaled(historicalMetrics.sensorFault)
        : number(row.sensor_fault ?? row.sensor_faults);
    const rawNodeFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.nodeFault)
      : (historicalMetrics.nodeFault !== null && historicalMetrics.nodeFault !== undefined)
        ? scaled(historicalMetrics.nodeFault)
        : number(row.node_fault ?? row.node_faults ?? row.day_burner ?? row.day_burners);
    const rawLanternFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.lanternFault)
      : (historicalMetrics.lanternFault !== null && historicalMetrics.lanternFault !== undefined)
        ? scaled(historicalMetrics.lanternFault)
        : number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.fault);
    const rawNormal = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.normal)
      : (historicalMetrics.normal !== null && historicalMetrics.normal !== undefined)
        ? scaled(historicalMetrics.normal)
        : number(row.normal);
    const rawNoData = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.noData)
      : (historicalMetrics.noData !== null && historicalMetrics.noData !== undefined)
        ? scaled(historicalMetrics.noData)
        : number(row.no_data);
    const totalFault = isMissingNightRow
      ? null
      : rawCritical + rawSupplyFault + rawSensorFault + rawNodeFault + rawLanternFault;
    return {
      date: row.date,
      label: formatDate(row.date),
      normal: rawNormal,
      warning: rawWarning,
      critical: rawCritical,
      supply_fault: rawSupplyFault,
      sensor_fault: rawSensorFault,
      node_fault: rawNodeFault,
      lantern_fault: rawLanternFault,
      fault: totalFault,
      no_data: rawNoData,
      warnings: rawWarning,
      lateOn,
      uptime,
      corrected: Boolean(isLatestCorrectedNight),
      dataMissing: isMissingNightRow,
    };
  });
  const hasHistoricalLateOn = nightTrend.some((row) => row.lateOn !== null);
  const hasHistoricalUptime = nightTrend.some((row) => row.uptime !== null);
  const nightEnergyRows = buildContinuousNightRows(state.nightEnergyPattern.rows, historicalNightDays).map((row) => ({
    date: row.date,
    label: formatDate(row.date),
    kwh: row.missing_stored_night ? null : number(row.total_night_kwh),
    reporting: row.missing_stored_night ? null : number(row.reporting_lanterns),
    missing: row.missing_stored_night ? null : number(row.missing_kwh_report),
    dataMissing: row.missing_stored_night === true,
  }));
  const historicalNightLabel = period === '30days' ? '30-Day' : '7-Day';
  const exportTodayCsv = async () => {
    const safeScope = String(displayScope || 'all-zones').replace(/[^0-9A-Za-z-]/g, '-');
    const exportedAt = new Date().toLocaleString('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      hour12: false,
    });

    await downloadSectionedXlsx(`lighting-network-today-${safeScope}.xlsx`, [
      {
        title: 'TODAY LIVE SUMMARY',
        columns: [
          { key: 'metric', label: 'Metric' },
          { key: 'value', label: 'Value' },
          { key: 'detail', label: 'Detail' },
        ],
        rows: [
          { metric: 'Report Scope', value: displayScope, detail: '' },
          { metric: 'Exported At (MYT)', value: exportedAt, detail: 'Live API snapshot at export time' },
          { metric: 'Live Lanterns', value: liveMetrics.total, detail: selectedParliament ? 'Selected parliament' : 'All parliament zones' },
          { metric: 'ON', value: liveMetrics.on, detail: `${formatPercent(liveMetrics.on, liveMetrics.total)} of network` },
          { metric: 'DIM', value: liveMetrics.dim, detail: `${formatPercent(liveMetrics.dim, liveMetrics.total)} of network` },
          { metric: 'OFF', value: liveMetrics.off, detail: `${formatPercent(liveMetrics.off, liveMetrics.total)} of network` },
          { metric: 'Critical', value: liveMetrics.critical, detail: `${formatPercent(liveMetrics.critical, liveMetrics.total)} of network` },
          { metric: 'Lantern Fault', value: liveMetrics.faulty, detail: `${formatPercent(liveMetrics.faulty, liveMetrics.total)} confirmed lantern fault` },
          { metric: 'Supply Fault', value: liveMetrics.power_loss, detail: `${formatPercent(liveMetrics.power_loss, liveMetrics.total)} of network` },
          { metric: 'Day Burner', value: liveMetrics.day_burner, detail: `${formatPercent(liveMetrics.day_burner, liveMetrics.total)} on outside timetable` },
          { metric: 'Node Fault', value: liveMetrics.node_fault, detail: `${formatPercent(liveMetrics.node_fault, liveMetrics.total)} of network` },
          { metric: 'Sensor Fault', value: liveMetrics.sensor_fault, detail: `${formatPercent(liveMetrics.sensor_fault, liveMetrics.total)} of network` },
          { metric: 'Offline', value: liveMetrics.offline, detail: `${formatPercent(liveMetrics.offline, liveMetrics.total)} of network` },
          { metric: 'Availability %', value: liveMetrics.availability, detail: 'From live lantern overview' },
          { metric: 'Period Total Lanterns', value: periodTotal, detail: 'From lantern operations API' },
          { metric: 'Period ON', value: periodOn, detail: `${formatPercent(periodOn, periodTotal)} active ratio` },
          { metric: 'Period OFF', value: periodExclusiveOff, detail: `${formatPercent(periodExclusiveOff, periodTotal)} confirmed normal off` },
          { metric: 'Expected ON but OFF', value: periodExpectedOff, detail: `${formatPercent(periodExpectedOff, periodTotal)} current snapshot` },
          { metric: 'Critical', value: periodCritical, detail: `${formatPercent(periodCritical, periodTotal)} severe electrical issue` },
          { metric: 'Lantern Fault', value: periodFault, detail: `${formatPercent(periodFault, periodTotal)} confirmed lantern fault` },
          { metric: 'Supply Fault', value: periodSupplyFault, detail: `${formatPercent(periodSupplyFault, periodTotal)} voltage outside 180-260V` },
          { metric: 'Node Fault', value: periodNodeFault, detail: `${formatPercent(periodNodeFault, periodTotal)} controller/circuit issue` },
          { metric: 'Sensor Fault', value: periodSensorFault, detail: `${formatPercent(periodSensorFault, periodTotal)} measurement issue` },
          { metric: 'Blackout Zones', value: periodBlackout, detail: 'Group-level metric' },
          { metric: 'Period kWh', value: dashboardKpis.period_kwh, detail: `${formatNumber(dashboardKpis.night_kwh, 3)} night kWh` },
        ],
      },
      {
        title: 'LIVE LANTERN DETAIL',
        columns: [
          { key: 'lantern', label: 'Lantern' },
          { key: 'eui64', label: 'EUI64' },
          { key: 'state', label: 'Live State' },
          { key: 'parliament', label: 'Parliament' },
          { key: 'group', label: 'Group / Jalan' },
          { key: 'power', label: 'Power W' },
          { key: 'voltage', label: 'Voltage V' },
          { key: 'lastHeartbeat', label: 'Last Heartbeat' },
          { key: 'latitude', label: 'Latitude' },
          { key: 'longitude', label: 'Longitude' },
        ],
        rows: selectedPoints.map((point) => ({
          lantern: point.lantern_id || point.node_id || point.eui64 || point.id || 'Unknown',
          eui64: point.eui64 || point.node_id || '',
          state: titleize(getPointState(point)),
          parliament: getPointParliament(point),
          group: point.group_id || point.jalan_id || point.jalan || point.zone_name || '',
          power: point.pwr ?? point.power ?? point.powerW ?? '',
          voltage: point.vrms ?? point.voltage ?? '',
          lastHeartbeat: point.last_heartbeat || point.last_heartbeat_at || point.heartbeat_at || point.updated_at || '',
          latitude: point.latitude ?? point.lat ?? '',
          longitude: point.longitude ?? point.lng ?? point.lon ?? '',
        })),
      },
      {
        title: 'TODAY OPERATION ROWS',
        columns: [
          { key: 'lantern', label: 'Lantern' },
          { key: 'eui64', label: 'EUI64' },
          { key: 'status', label: 'Status' },
          { key: 'parliament', label: 'Parliament' },
          { key: 'group', label: 'Group / Jalan' },
          { key: 'actualPower', label: 'Actual Power W' },
          { key: 'expectedPower', label: 'Expected Power W' },
          { key: 'consumedKwh', label: 'Consumed kWh' },
        ],
        rows: operationRows.map((row) => ({
          lantern: row.lantern_id || row.node_id || row.eui64 || 'Unknown',
          eui64: row.eui64 || row.node_id || '',
          status: titleize(row.status || row.current_state || 'unknown'),
          parliament: row.parlimen || row.parliament || row.region || '',
          group: row.group_id || row.jalan_id || row.jalan || '',
          actualPower: row.actual_power_w ?? '',
          expectedPower: row.expected_power_w ?? '',
          consumedKwh: row.consumed_kwh ?? '',
        })),
      },
      {
        title: 'ENERGY BY PARLIAMENT',
        columns: [
          { key: 'name', label: 'Parliament' },
          { key: 'total', label: 'Total Lanterns' },
          { key: 'kwh', label: 'Period kWh' },
          { key: 'night_kwh', label: 'Night kWh' },
          { key: 'faults', label: 'Fault / Power / Blackout Count' },
          { key: 'missing', label: 'Missing Reports' },
        ],
        rows: energyByParliament,
      },
    ]);
  };

  const exportHistoricalArchiveCsv = async () => {
    const energyByDate = Object.fromEntries(
      nightEnergyRows.map((row) => [String(row.date || '').slice(0, 10), row])
    );
    await downloadSectionedXlsx(`lighting-network-${historicalNightDays}-day-night-history.xlsx`, [{
      title: `${historicalNightDays}-DAY NIGHT REPORT ARCHIVE`,
      columns: [
        { key: 'date', label: 'Operation Date' },
        { key: 'total', label: 'Total Lanterns' },
        { key: 'normal', label: 'Normal' },
        { key: 'warning', label: 'Warning' },
        { key: 'critical', label: 'Critical Fault' },
        { key: 'lanternFault', label: 'Lantern Fault' },
        { key: 'supplyFault', label: 'Supply Fault' },
        { key: 'nodeFault', label: 'Node Fault' },
        { key: 'sensorFault', label: 'Sensor Fault' },
        { key: 'totalFault', label: 'Total Fault' },
        { key: 'noData', label: 'No Data' },
        { key: 'uptime', label: 'Operational Uptime %' },
        { key: 'lateOn', label: 'Late ON' },
        { key: 'kwh', label: 'Night Energy kWh' },
        { key: 'missingKwh', label: 'Missing kWh Reports' },
      ],
      rows: nightTrend.map((row) => {
        const date = String(row.date || '').slice(0, 10);
        const energy = energyByDate[date] || {};
        return {
          date,
          total: row.dataMissing ? null : number(row.normal) + number(row.warning) + number(row.fault) + number(row.no_data),
          normal: row.normal,
          warning: row.warning,
          critical: row.critical,
          lanternFault: row.lantern_fault,
          supplyFault: row.supply_fault,
          nodeFault: row.node_fault,
          sensorFault: row.sensor_fault,
          totalFault: row.fault,
          noData: row.no_data,
          uptime: row.uptime,
          lateOn: row.lateOn,
          kwh: energy.kwh,
          missingKwh: energy.missing,
        };
      }),
    }]);
  };

  const exportLastNightCsv = async () => {
    const safeDate = String(state.nightSummary.operation_date || 'last-night').replace(/[^0-9A-Za-z-]/g, '-');
    const summaryRows = [
      ['Report Scope', displayScope],
      ['Operation Date', state.nightSummary.operation_date || safeDate],
      ['Total Lanterns', nightOutcomeCounts.total],
      ['Normal', nightOutcomeCounts.normal],
      ['Warning', nightOutcomeCounts.warning],
      ['Supply Fault', nightOutcomeCounts.supplyFault],
      ['Sensor Fault', nightOutcomeCounts.sensorFault],
      ['Node Fault', nightOutcomeCounts.nodeFault],
      ['Lantern Fault', nightOutcomeCounts.lanternFault],
      ['No Data', nightOutcomeCounts.noData],
      ['Operational Uptime %', nightSummary.operational_uptime_pct ?? nightSummary.uptime_pct],
      ['E1/ZCD Minutes Excluded', state.nightFaultAudit?.zcdMinutes],
      ['Operation Compliance %', nightSummary.operation_compliance_pct],
      ['Heartbeat Reporting %', nightSummary.heartbeat_reporting_rate_pct],
      ['Late ON', turnOnAnalysis.late_on],
      ['Late ON %', turnOnAnalysis.late_on_pct],
      ['SLA Performance %', nightSummary.sla_performance_pct],
      ['SLA Status', titleize(nightSummary.sla_status)],
      ['Night Energy kWh', nightSummary.total_night_kwh],
      ['Accumulator kWh', nightSummary.consumption_accumulator_kwh],
      ['Average Accumulator kWh', nightSummary.avg_consumption_accumulator_kwh],
      ['Missing Heartbeats', nightSummary.missing_heartbeat],
      ['Missing kWh Reports', nightSummary.missing_kwh_report],
      ['Expected-ON Issue Minutes', nightSummary.failed_on_duration_minutes],
    ].map(([field, value]) => ({ field, value }));

    const outcomeRows = [
      ['Normal', nightOutcomeCounts.normal],
      ['Warning', nightOutcomeCounts.warning],
      ['Supply Fault', nightOutcomeCounts.supplyFault],
      ['Sensor Fault', nightOutcomeCounts.sensorFault],
      ['Node Fault', nightOutcomeCounts.nodeFault],
      ['Lantern Fault', nightOutcomeCounts.lanternFault],
      ['No Data', nightOutcomeCounts.noData],
    ].map(([outcome, count]) => ({
      outcome,
      count: number(count),
      percentage: formatPercent(count, nightOutcomeCounts.total),
    }));

    const switchOnSummaryRows = [
      [switchOnTiming.onTimeLabel, turnOnAnalysis.on_time, turnOnAnalysis.on_time_pct],
      [switchOnTiming.lateOnLabel, turnOnAnalysis.late_on, turnOnAnalysis.late_on_pct],
      [switchOnTiming.neverOnLabel, turnOnAnalysis.never_on, turnOnAnalysis.never_on_pct],
      ['No Data', turnOnAnalysis.no_data, turnOnAnalysis.no_data_pct],
      [switchOnTiming.onByCutoffLabel, onByCutoffCount, onByCutoffPct],
    ].map(([classification, count, percentage]) => ({ classification, count, percentage }));

    const switchOnEvidenceRows = turnOnLanterns.map((row) => {
      const status = String(row.turn_on_status || 'no_data').toLowerCase();
      return {
        parliament: row.parlimen,
        jalan: row.group_id,
        lantern: row.lantern_id || row.node_id || row.eui64,
        eui64: row.eui64 || row.node_id,
        expectedOn: getRowExpectedOnLabel(row),
        result: status === 'on_time'
          ? 'ON'
          : status === 'late_on'
            ? 'LATE ON'
            : status === 'never_on'
              ? 'OFF / NEVER ON'
              : 'NO DATA',
        firstOnAt: row.first_on_at ? formatMalaysiaTime(row.first_on_at) : '--',
        delayMinutes: row.turn_on_delay_minutes ?? '--',
      };
    });

    const lanternRows = nightLanternClassifications.map((row) => {
      const evidence = row.failedOffEvidence || {};
      return {
        parliament: row.parlimen,
        jalan: row.group,
        lantern: row.lanternId,
        eui64: row.eui64,
        outcome: row.outcome,
        observedStatuses: row.types.map(titleize).join(' | '),
        faultEvidence: row.confirmedFailedToTurnOff
          ? [
            `Confirmed ${evidence.confirmedAt ? new Date(evidence.confirmedAt).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false }) : ''}`,
            evidence.confirmedPower != null ? `${evidence.confirmedPower} W` : '',
            evidence.confirmedVoltage != null ? `${evidence.confirmedVoltage} V` : '',
            evidence.turnedOffAt ? `First OFF ${new Date(evidence.turnedOffAt).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false })}` : '',
            evidence.turnOffDelayMinutes != null ? `${evidence.turnOffDelayMinutes} min delay` : '',
            titleize(evidence.turnOffReason || ''),
          ].filter(Boolean).join(' | ')
          : '—',
      };
    });

    const sections = [
      {
        title: 'REPORT SUMMARY',
        columns: [{ key: 'field', label: 'Metric' }, { key: 'value', label: 'Value' }],
        rows: summaryRows,
      },
      {
        title: 'NIGHT OUTCOME COUNTS',
        columns: [
          { key: 'outcome', label: 'Outcome' },
          { key: 'count', label: 'Lantern Count' },
          { key: 'percentage', label: 'Percentage' },
        ],
        rows: outcomeRows,
      },
      {
        title: 'SWITCH-ON SUMMARY',
        columns: [
          { key: 'classification', label: 'Classification' },
          { key: 'count', label: 'Lantern Count' },
          { key: 'percentage', label: 'Percentage' },
        ],
        rows: switchOnSummaryRows,
      },
      {
        title: 'SWITCH-ON TIMELINE',
        columns: [
          { key: 'label', label: 'Time Window' },
          { key: 'classification', label: 'Classification' },
          { key: 'lanterns', label: 'Lantern Count' },
          { key: 'percentage', label: 'Percentage' },
          { key: 'cumulative_on', label: 'Cumulative ON' },
          { key: 'cumulative_percentage', label: 'Cumulative Percentage' },
        ],
        rows: turnOnTimeline.map((row) => ({
          ...row,
          classification: titleize(row.classification),
        })),
      },
      {
        title: 'LANTERN SWITCH-ON EVIDENCE',
        columns: [
          { key: 'parliament', label: 'Parliament' },
          { key: 'jalan', label: 'Jalan / Group' },
          { key: 'lantern', label: 'Lantern' },
          { key: 'eui64', label: 'EUI64' },
          { key: 'expectedOn', label: 'Expected ON' },
          { key: 'result', label: 'Result' },
          { key: 'firstOnAt', label: 'First ON Time (MYT)' },
          { key: 'delayMinutes', label: 'Delay Minutes' },
        ],
        rows: switchOnEvidenceRows,
      },
      {
        title: 'PARLIAMENT UPTIME',
        columns: [
          { key: 'name', label: 'Parliament' },
          { key: 'total_lanterns', label: 'Total Lanterns' },
          { key: 'operational_minutes', label: 'Operational Minutes' },
          { key: 'expected_minutes', label: 'Expected Minutes' },
          { key: 'issue_minutes', label: 'Issue Minutes' },
          { key: 'operational_uptime_pct', label: 'Operational Uptime %' },
          { key: 'reporting_availability_pct', label: 'Reporting Availability %' },
        ],
        rows: nightParliamentUptime,
      },
      {
        title: 'JALAN / GROUP UPTIME',
        columns: [
          { key: 'parlimen', label: 'Parliament' },
          { key: 'name', label: 'Jalan / Group' },
          { key: 'total_lanterns', label: 'Total Lanterns' },
          { key: 'operational_minutes', label: 'Operational Minutes' },
          { key: 'expected_minutes', label: 'Expected Minutes' },
          { key: 'issue_minutes', label: 'Issue Minutes' },
          { key: 'operational_uptime_pct', label: 'Operational Uptime %' },
          { key: 'reporting_availability_pct', label: 'Reporting Availability %' },
        ],
        rows: nightJalanUptime,
      },
      {
        title: 'LANTERN CLASSIFICATION & EVIDENCE',
        columns: [
          { key: 'parliament', label: 'Parliament' },
          { key: 'jalan', label: 'Jalan / Group' },
          { key: 'lantern', label: 'Lantern' },
          { key: 'eui64', label: 'EUI64' },
          { key: 'outcome', label: 'Outcome' },
          { key: 'observedStatuses', label: 'Observed Statuses' },
          { key: 'faultEvidence', label: 'Fault Evidence' },
        ],
        rows: lanternRows,
      },
    ];

    await downloadSectionedXlsx(`lighting-network-last-night-${safeDate}.xlsx`, sections);
  };

  if (state.loading) {
    return (
      <div className="h-full overflow-y-auto bg-slate-950 p-6">
        <LoadingState message="Loading backend analytics..." />
      </div>
    );
  }

  if (state.error) {
    return (
      <div className="h-full overflow-y-auto bg-slate-950 p-6">
        <ErrorState message={state.error} onRetry={() => statisticsQuery.refetch()} />
      </div>
    );
  }

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-950 p-4 text-slate-100 sm:p-5">
      <div className={`grid gap-5 transition-[grid-template-columns] duration-300 ${showSidebar ? 'xl:grid-cols-[340px_minmax(0,1fr)]' : 'xl:grid-cols-[56px_minmax(0,1fr)]'}`}>
        <ParliamentSidebar
          displayScope={displayScope}
          displayedParliamentCount={displayedParliamentCount}
          filteredParliamentOptions={filteredParliamentOptions}
          liveMetrics={liveMetrics}
          parliamentColors={PARLIAMENT_COLORS}
          searchQuery={searchQuery}
          selectedOption={selectedOption}
          selectedParliament={selectedParliament}
          setSearchQuery={setSearchQuery}
          setSelectedParliament={setSelectedParliament}
          setShowSidebar={setShowSidebar}
          showSidebar={showSidebar}
        />

        <main className="min-w-0 space-y-5">
          <StatisticsHeader
            displayScope={displayScope}
            exportHistoricalArchiveCsv={exportHistoricalArchiveCsv}
            exportLastNightCsv={exportLastNightCsv}
            exportTodayCsv={exportTodayCsv}
            historicalNightDays={historicalNightDays}
            isHistoricalNightPeriod={isHistoricalNightPeriod}
            isNight={isNight}
            lastUpdated={state.lastUpdated}
            nightTotal={nightTotal}
            period={period}
            periodTotal={periodTotal}
            periods={PERIODS}
            refetch={() => statisticsQuery.refetch()}
            setPeriod={setPeriod}
          />

          <NightSectionIndicator
            activeSection={activeNightSection}
            sections={reportSections}
            visible={showNightSectionIndicator}
          />

          {isToday && (
            <Section id="live-lantern-state" title="Live Lantern State" subtitle={`${displayScope}: current ON, DIM, OFF, lantern fault, supply fault, node fault, sensor fault, blackout, and offline state from /analytics/lantern-overview`} icon={Activity}>
              <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                <StatCard icon={Lightbulb} label="Live Lanterns" value={formatNumber(liveMetrics.total)} detail={selectedParliament ? 'selected parliament' : 'all 11 parliaments'} tone="cyan" />
                <StatCard icon={CheckCircle2} label="ON / DIM" value={formatNumber(liveMetrics.active)} detail={`${formatPercent(liveMetrics.active, liveMetrics.total)} of network · ${liveMetrics.on} on, ${liveMetrics.dim} dim`} tone="emerald" />
                <StatCard icon={Moon} label="OFF" value={formatNumber(liveMetrics.off)} detail={`${formatPercent(liveMetrics.off, liveMetrics.total)} of network`} tone="slate" />
                <StatCard icon={ShieldCheck} label="Availability" value={`${liveMetrics.availability}%`} detail={`${liveMetrics.offline} offline · ${formatPercent(liveMetrics.offline, liveMetrics.total)}`} tone={liveMetrics.availability >= 90 ? 'emerald' : 'amber'} />
                <StatCard icon={AlertTriangle} label="Critical" value={formatNumber(liveMetrics.critical)} detail={`${formatPercent(liveMetrics.critical, liveMetrics.total)} severe`} tone="rose" />
                <StatCard icon={AlertTriangle} label="Lantern Fault" value={formatNumber(liveMetrics.faulty)} detail={`${formatPercent(liveMetrics.faulty, liveMetrics.total)} confirmed lantern`} tone="rose" />
                <StatCard icon={Zap} label="Supply Fault" value={formatNumber(liveMetrics.power_loss)} detail={`${formatPercent(liveMetrics.power_loss, liveMetrics.total)} affected`} tone="blue" />
                <StatCard icon={AlertTriangle} label="Day Burner" value={formatNumber(liveMetrics.day_burner)} detail={`${formatPercent(liveMetrics.day_burner, liveMetrics.total)} on outside timetable`} tone="amber" />
                <StatCard icon={AlertTriangle} label="Node Fault" value={formatNumber(liveMetrics.node_fault)} detail={`${formatPercent(liveMetrics.node_fault, liveMetrics.total)} control/circuit`} tone="amber" />
                <StatCard icon={AlertTriangle} label="Sensor Fault" value={formatNumber(liveMetrics.sensor_fault)} detail={`${formatPercent(liveMetrics.sensor_fault, liveMetrics.total)} measurement`} tone="amber" />
                <StatCard icon={AlertTriangle} label="Blackout Groups" value={formatNumber(liveMetrics.blackout)} detail={`${formatNumber(liveMetrics.blackout)} confirmed Jalan / group`} tone="rose" />
              </div>

              <div className="mt-4 grid gap-4 xl:grid-cols-[360px_minmax(0,1fr)]">
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                  <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Live State Distribution</div>
                  <div className="h-[240px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <PieChart>
                        <Pie data={livePieData} dataKey="value" nameKey="name" innerRadius={58} outerRadius={92} paddingAngle={2}>
                          {livePieData.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                        </Pie>
                        <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                      </PieChart>
                    </ResponsiveContainer>
                  </div>
                </div>

                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                  <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Active Incidents in Scope</div>
                  <div className="grid gap-2 lg:grid-cols-2">
                    {state.overview.incidents.length ? state.overview.incidents.slice(0, 6).map((incident) => (
                      <div key={incident.id || `${incident.zone}-${incident.type}`} className="rounded-lg border border-rose-200 dark:border-rose-500/25 bg-rose-50 dark:bg-rose-500/10 px-3 py-2">
                        <div className="break-words text-sm font-black leading-5 text-slate-900 dark:text-white [overflow-wrap:anywhere]">{incident.title || incident.zone || 'Incident'}</div>
                        <div className="mt-1 text-xs font-semibold text-rose-700 dark:text-rose-200">{incident.type || 'issue'} | {formatNumber(incident.count)} affected ({formatPercent(incident.count, liveMetrics.total)}) | {incident.parlimen || 'Unknown'}</div>
                      </div>
                    )) : (
                      <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/10 px-3 py-6 text-center text-sm font-bold text-emerald-200 lg:col-span-2">
                        No active incidents from live overview.
                      </div>
                    )}
                  </div>
                </div>
              </div>
            </Section>
          )}

          {(isToday || isNight) && (
            <Section
              id="period-operation"
              title={isNight ? 'Last Night Operation Review' : 'Energy Trend'}
              subtitle={isNight ? `${displayScope}: night compliance, warnings, and heartbeat reporting` : `${displayScope}: energy consumption trend for the selected period`}
              icon={isNight ? Moon : BatteryCharging}
            >
              {isNight ? (
                <div className="space-y-4">
                  <NightReportSection
                    id="night-overview"
                    number="01"
                    title="Night Overview"
                    subtitle="Start here for the final classification, operational health, reporting coverage, SLA, and energy totals."
                    icon={Moon}
                    active={activeNightSection === 'night-overview'}
                  >
                    <div className="grid gap-4 2xl:grid-cols-[minmax(0,1.25fr)_minmax(440px,0.75fr)]">
                      <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
                        <div className="mb-1 text-sm font-black text-white">Night outcome</div>
                        <div className="text-xs font-semibold text-slate-500">{formatNumber(nightTotal)} lanterns reviewed</div>
                        <div className="mt-3 grid items-center gap-4 md:grid-cols-[230px_minmax(0,1fr)]">
                          <div className="relative h-[230px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <PieChart>
                                <Pie
                                  data={lastNightOutcomeSlices}
                                  dataKey="value"
                                  nameKey="name"
                                  innerRadius={72}
                                  outerRadius={104}
                                  paddingAngle={2}
                                  stroke="none"
                                >
                                  {lastNightOutcomeSlices.map((entry) => <Cell key={entry.name} fill={entry.fill} />)}
                                </Pie>
                                <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              </PieChart>
                            </ResponsiveContainer>
                            <div className="pointer-events-none absolute inset-0 grid place-content-center text-center">
                              <div className="text-3xl font-black text-white">{formatNumber(nightTotal)}</div>
                              <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">reviewed</div>
                            </div>
                          </div>
                          <div className="grid gap-2 sm:grid-cols-2">
                            {lastNightOutcomeData.map((item) => (
                              <OutcomeLegendItem key={item.name} item={item} total={nightTotal} />
                            ))}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
                        <div className="mb-1 text-sm font-black text-white">Performance pulse</div>
                        <div className="text-xs font-semibold text-slate-500">Three rates that describe last night at a glance</div>
                        <div className="mt-4 grid gap-2">
                          <PerformanceGauge
                            label="Operational uptime"
                            value={nightUptime}
                            color="#a78bfa"
                            caption={number(state.nightFaultAudit?.zcdMinutes) > 0
                              ? `E1/ZCD excluded · ${formatNumber(state.nightFaultAudit.zcdMinutes, 1)} minutes restored`
                              : 'ON + DIM across expected night hours'}
                          />
                          <PerformanceGauge label="Operation compliance" value={nightCompliance} color="#34d399" caption={`${formatNumber(nightSummary.normal)} lanterns completed normally`} />
                          <PerformanceGauge label="Heartbeat reporting" value={nightHeartbeat} color="#38bdf8" caption={`${formatNumber(nightSummary.missing_heartbeat)} heartbeat reports missing`} />
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                      <StatCard
                        icon={Clock3}
                        label="Late On"
                        value={formatNumber(turnOnAnalysis.late_on)}
                        detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% ${switchOnTiming.lateDetail}`}
                        tone="amber"
                      />
                      <StatCard icon={ShieldCheck} label="SLA" value={`${formatNumber(nightSummary.sla_performance_pct, 1)}%`} detail={nightSummary.sla_status === 'met' ? 'target met' : 'target missed'} tone={nightSummary.sla_status === 'met' ? 'emerald' : 'rose'} />
                      <StatCard icon={BatteryCharging} label="Night Energy" value={`${formatNumber(nightSummary.total_night_kwh, 3)} kWh`} detail={`${formatNumber(nightSummary.missing_kwh_report)} reports missing`} tone="cyan" />
                      <StatCard icon={BatteryCharging} label="Accumulator" value={`${formatNumber(nightSummary.consumption_accumulator_kwh, 3)} kWh`} detail={`${formatNumber(nightSummary.avg_consumption_accumulator_kwh, 3)} average`} tone="violet" />
                    </div>
                  </NightReportSection>

                  <NightReportSection
                    id="night-switch-on"
                    number="02"
                    title="Switch-On Timeline"
                    subtitle="Review when each lantern first switched on and separate normal switch-on, Late On, Never On, and No Data evidence."
                    icon={Clock3}
                    active={activeNightSection === 'night-switch-on'}
                  >
                    <GlowingCard glowColor="251 191 36" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                        <div>
                          <div className="text-sm font-black text-slate-900 dark:text-white">Switch-On Timeline Analysis</div>
                          <div className="mt-1 text-xs font-semibold text-slate-500">
                            {switchOnTiming.explanation} OFF readings after the cutoff do not change the first-on result.
                          </div>
                        </div>
                      </div>

                      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                        <StatCard icon={CheckCircle2} label={switchOnTiming.onTimeLabel} value={formatNumber(turnOnAnalysis.on_time)} detail={`${formatNumber(turnOnAnalysis.on_time_pct, 1)}% on within expected window`} tone="emerald" />
                        <StatCard icon={Clock3} label={switchOnTiming.lateOnLabel} value={formatNumber(turnOnAnalysis.late_on)} detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% switched on late`} tone="amber" />
                        <StatCard icon={Moon} label={switchOnTiming.neverOnLabel} value={formatNumber(turnOnAnalysis.never_on)} detail={`${formatNumber(turnOnAnalysis.never_on_pct, 1)}% remained off`} tone="rose" />
                        <StatCard icon={ShieldCheck} label={switchOnTiming.onByCutoffLabel} value={`${formatNumber(onByCutoffPct, 1)}%`} detail={`${formatNumber(onByCutoffCount)} of ${formatNumber(turnOnAnalysis.total_lanterns)} lanterns`} tone="cyan" />
                      </div>

                      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,0.9fr)_minmax(620px,1.1fr)]">
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/45 p-3">
                          <div className="mb-3 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">Hourly first ON distribution</div>
                          <div className="space-y-2">
                            {turnOnTimeline.map((bucket) => (
                              <div key={bucket.label}>
                                <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-bold">
                                  <span className={bucket.classification === 'late_on' ? 'text-amber-600 dark:text-amber-300' : 'text-emerald-600 dark:text-emerald-300'}>{bucket.label}</span>
                                  <span className="text-slate-500">
                                    {formatNumber(bucket.lanterns)} · {formatNumber(bucket.percentage, 1)}% · cumulative {formatNumber(bucket.cumulative_percentage, 1)}%
                                  </span>
                                </div>
                                <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <div
                                    className={`h-full rounded-full transition-all duration-500 ${bucket.classification === 'late_on' ? 'bg-amber-400' : 'bg-emerald-400'}`}
                                    style={{ width: `${Math.max(bucket.lanterns ? 3 : 0, number(bucket.percentage))}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/45">
                          <div className="border-b border-slate-200 dark:border-slate-800 px-3 py-3 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">Lantern switch-on evidence</div>
                          <div className="custom-scrollbar max-h-[330px] overflow-auto">
                            <table className="w-full min-w-[720px] text-xs">
                              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 text-[9px] font-black uppercase tracking-wide text-slate-500">
                                <tr>
                                  <th className="px-3 py-2 text-left">Lantern</th>
                                  <th className="px-3 py-2 text-left">Jalan</th>
                                  <th className="px-3 py-2 text-left">Expected ON</th>
                                  <th className="px-3 py-2 text-left">Result</th>
                                  <th className="px-3 py-2 text-left">First ON</th>
                                  <th className="px-3 py-2 text-right">Delay</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                {turnOnLanterns.length ? turnOnLanterns.slice(0, 250).map((row) => {
                                  const status = row.turn_on_status || 'no_data';
                                  const statusLabel = status === 'on_time'
                                    ? 'ON'
                                    : status === 'late_on'
                                      ? 'LATE ON'
                                      : status === 'never_on'
                                        ? 'OFF / NEVER ON'
                                        : 'NO DATA';
                                  const statusClass = status === 'on_time'
                                    ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                    : status === 'late_on'
                                      ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                      : status === 'never_on'
                                        ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                        : 'bg-slate-500/10 text-slate-600 dark:text-slate-400';
                                  return (
                                    <tr key={`${row.eui64}-${row.lantern_id}`} className="hover:bg-slate-100 dark:hover:bg-white/[0.03]">
                                      <td className="px-3 py-2.5">
                                        <div className="font-black text-slate-900 dark:text-white">{row.lantern_id || row.eui64}</div>
                                        <div className="font-mono text-[9px] text-slate-500 dark:text-slate-600">{row.eui64}</div>
                                      </td>
                                      <td className="px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-400">{row.group_id || 'Unassigned'}</td>
                                      <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">{getRowExpectedOnLabel(row)}</td>
                                      <td className="px-3 py-2.5">
                                        <GlowingBadge status={status === 'on_time' ? 'ON' : status === 'late_on' ? 'LATE_ON' : status === 'never_on' ? 'NEVER_ON' : 'NO_DATA'} className={statusClass}>
                                          {statusLabel}
                                        </GlowingBadge>
                                      </td>
                                      <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">{row.first_on_at ? formatMalaysiaTime(row.first_on_at) : '--'}</td>
                                      <td className="px-3 py-2.5 text-right font-bold text-slate-500 dark:text-slate-400">{row.turn_on_delay_minutes == null ? '--' : `${formatNumber(row.turn_on_delay_minutes, 1)} min`}</td>
                                    </tr>
                                  );
                                }) : (
                                  <tr><td colSpan={6} className="px-3 py-8 text-center font-semibold text-slate-500">No stored switch-on analysis is available.</td></tr>
                                )}
                                {turnOnLanterns.length > 250 && (
                                  <tr><td colSpan={6} className="px-3 py-4 text-center text-xs font-semibold text-slate-500">Showing first 250 of {turnOnLanterns.length} lanterns. Export to view all.</td></tr>
                                )}
                              </tbody>
                            </table>
                          </div>
                        </div>
                      </div>
                    </GlowingCard>
                  </NightReportSection>

                  <NightReportSection
                    id="night-performance"
                    number="03"
                    title="Operational Performance"
                    subtitle="Compare uptime by Parliament and Jalan, with reporting quality shown beside operational performance."
                    icon={BarChart3}
                    active={activeNightSection === 'night-performance'}
                  >
                    <div className="grid gap-4 xl:grid-cols-[minmax(0,1.15fr)_minmax(380px,0.85fr)]">
                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                        <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Operational Uptime by Parliament</div>
                        <div className="mb-3 text-xs font-semibold text-slate-500">Lowest uptime first. E1/ZCD time is treated as operational. Red is below 85%; amber is below 95%.</div>
                        {nightParliamentChartData.length ? (
                          <div className="h-[300px]">
                            <ResponsiveContainer width="100%" height="100%">
                              <BarChart data={nightParliamentChartData} layout="vertical" margin={{ left: 10, right: 36 }}>
                                <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" horizontal={false} />
                                <XAxis type="number" domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                                <YAxis type="category" dataKey="name" width={128} tick={{ fill: '#475569', fontSize: 10, fontWeight: 800 }} axisLine={false} tickLine={false} />
                                <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                                <Bar dataKey="uptime" name="Uptime %" radius={[0, 6, 6, 0]} maxBarSize={24}>
                                  {nightParliamentChartData.map((entry) => (
                                    <Cell
                                      key={entry.name}
                                      fill={entry.uptime >= 95 ? '#34d399' : entry.uptime >= 85 ? '#fbbf24' : '#fb7185'}
                                    />
                                  ))}
                                </Bar>
                              </BarChart>
                            </ResponsiveContainer>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/50 px-3 py-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400">No Parliament uptime rows returned.</div>
                        )}
                      </div>

                      <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                        <div className="flex flex-wrap items-start justify-between gap-3">
                          <div>
                            <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Jalan Performance Ranking</div>
                            <div className="text-xs font-semibold text-slate-500">Weakest uptime first, compared directly with reporting quality.</div>
                          </div>
                          <div className="flex items-center gap-4 text-[10px] font-black uppercase text-slate-500">
                            <span className="flex items-center gap-1.5">
                              <span className="h-2.5 w-2.5 rounded-sm bg-amber-400" />
                              Uptime
                            </span>
                            <span className="flex items-center gap-1.5">
                              <span className="h-2.5 w-2.5 rounded-sm bg-sky-400" />
                              Reporting
                            </span>
                          </div>
                        </div>
                        {nightJalanMatrixData.length ? (
                          <div className="custom-scrollbar mt-4 max-h-[390px] overflow-y-auto pr-2">
                            <div style={{ height: `${Math.max(270, nightJalanMatrixData.length * 54)}px` }}>
                              <ResponsiveContainer width="100%" height="100%">
                                <BarChart
                                  data={nightJalanMatrixData}
                                  layout="vertical"
                                  barCategoryGap="28%"
                                  margin={{ top: 4, right: 22, bottom: 8, left: 8 }}
                                >
                                  <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" horizontal={false} />
                                  <XAxis
                                    type="number"
                                    domain={[0, 100]}
                                    tickFormatter={(value) => `${value}%`}
                                    tick={{ fill: '#64748b', fontSize: 10 }}
                                    axisLine={false}
                                    tickLine={false}
                                  />
                                  <YAxis
                                    type="category"
                                    dataKey="name"
                                    width={128}
                                    tick={{ fill: '#475569', fontSize: 10, fontWeight: 800 }}
                                    axisLine={false}
                                    tickLine={false}
                                  />
                                  <ReferenceLine x={95} stroke="#34d399" strokeDasharray="4 4" strokeOpacity={0.7} label={{ value: '95% target', fill: '#34d399', fontSize: 9, position: 'insideTopRight' }} />
                                  <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                                  <Bar dataKey="uptime" name="Uptime %" radius={[0, 5, 5, 0]} maxBarSize={13}>
                                    {nightJalanMatrixData.map((row) => (
                                      <Cell
                                        key={`${row.parlimen}-${row.name}-uptime`}
                                        fill={row.uptime >= 95 ? '#34d399' : row.uptime >= 85 ? '#fbbf24' : '#fb7185'}
                                      />
                                    ))}
                                  </Bar>
                                  <Bar dataKey="reporting" name="Reporting %" fill="#38bdf8" radius={[0, 5, 5, 0]} maxBarSize={13} />
                                </BarChart>
                              </ResponsiveContainer>
                            </div>
                          </div>
                        ) : (
                          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/50 px-3 py-6 text-center text-sm font-bold text-slate-500 dark:text-slate-400">No Jalan uptime rows returned.</div>
                        )}
                      </div>
                    </div>
                  </NightReportSection>

                  <NightReportSection
                    id="night-lanterns"
                    number="04"
                    title="Lantern Classification & Evidence"
                    subtitle="Filter, search, inspect, and export the final stored outcome and supporting statuses for every lantern."
                    icon={Lightbulb}
                    active={activeNightSection === 'night-lanterns'}
                  >
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="flex flex-col gap-3">
                        <div>
                          <div className="text-sm font-black text-slate-900 dark:text-white">Last Night Lantern Classification</div>
                          <div className="mt-1 text-xs font-semibold text-slate-500">
                            Failed-to-turn-off is only a fault from 07:00–11:59 MYT when power is above 10 W and voltage is at least 180 V. ZCD is hidden.
                            {hasLimitedNightDetails
                              ? ` Totals below use the full backend summary for ${formatNumber(number(nightSummary.total_lanterns))} lanterns; the table shows ${formatNumber(selmosNightMeta.detail_count)} SELMOS evidence sample rows.`
                              : ''}
                          </div>
                        </div>
                        <div className="grid gap-2 md:grid-cols-2 xl:grid-cols-[1fr_1fr_160px_minmax(220px,1.4fr)_auto]">
                          <select
                            value={nightReportParliament}
                            onChange={(event) => {
                              setNightReportParliament(event.target.value);
                              setNightReportJalan('');
                            }}
                            className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
                          >
                            <option value="">All Parliaments</option>
                            {nightReportParliamentOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                          <select
                            value={nightReportJalan}
                            onChange={(event) => setNightReportJalan(event.target.value)}
                            className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
                          >
                            <option value="">All Jalan / Groups</option>
                            {nightReportJalanOptions.map((name) => <option key={name} value={name}>{name}</option>)}
                          </select>
                          <select
                            value={nightReportOutcome}
                            onChange={(event) => setNightReportOutcome(event.target.value)}
                            className="h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-semibold text-slate-900 dark:text-white outline-none focus:border-cyan-400/60"
                          >
                            <option value="">All Outcomes</option>
                            <option value="NORMAL">Normal</option>
                            <option value="WARNING">Warning</option>
                            <option value="SUPPLY_FAULT">Supply Fault</option>
                            <option value="SENSOR_FAULT">Sensor Fault</option>
                            <option value="NODE_FAULT">Node Fault</option>
                            <option value="FAULT">Fault</option>
                            <option value="NO_DATA">No Data</option>
                          </select>
                          <div className="relative">
                            <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                            <input
                              value={nightLanternQuery}
                              onChange={(event) => setNightLanternQuery(event.target.value)}
                              placeholder="Search lantern, EUI64, status..."
                              className="h-10 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 pl-9 pr-3 text-xs font-semibold text-slate-900 dark:text-white outline-none placeholder:text-slate-500 dark:placeholder:text-slate-600 focus:border-cyan-400/60"
                            />
                          </div>
                        </div>
                      </div>

                      <div className="mt-3 flex flex-wrap gap-2 text-xs font-black">
                        <span className="rounded bg-emerald-500/10 px-2.5 py-1.5 text-emerald-700 dark:text-emerald-300">Normal {formatNumber(nightClassificationBadgeCounts.NORMAL)}</span>
                        <span className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">Warning {formatNumber(nightClassificationBadgeCounts.WARNING)}</span>
                        <span className="rounded bg-blue-500/10 px-2.5 py-1.5 text-blue-700 dark:text-blue-300">Supply Fault {formatNumber(nightClassificationBadgeCounts.SUPPLY_FAULT)}</span>
                        <span className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">Sensor Fault {formatNumber(nightClassificationBadgeCounts.SENSOR_FAULT)}</span>
                        <span className="rounded bg-orange-500/10 px-2.5 py-1.5 text-orange-700 dark:text-orange-300">Node Fault {formatNumber(nightClassificationBadgeCounts.NODE_FAULT)}</span>
                        <span className="rounded bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">Lantern Fault {formatNumber(nightClassificationBadgeCounts.FAULT)}</span>
                        <span className="rounded bg-slate-500/10 px-2.5 py-1.5 text-slate-600 dark:text-slate-300">No Data {formatNumber(nightClassificationBadgeCounts.NO_DATA)}</span>
                      </div>

                      <div className="custom-scrollbar mt-4 max-h-[520px] overflow-auto rounded-lg border border-slate-200 dark:border-slate-800">
                        <table className="w-full min-w-[1260px] text-sm">
                          <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                            <tr>
                              <th className="px-3 py-3 text-left">Lantern</th>
                              <th className="px-3 py-3 text-left">EUI64</th>
                              <th className="px-3 py-3 text-left">Group / Jalan</th>
                              <th className="px-3 py-3 text-left">Outcome</th>
                              <th className="px-3 py-3 text-left">Observed Statuses</th>
                              <th className="px-3 py-3 text-left">Fault Evidence</th>
                            </tr>
                          </thead>
                          <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                            {filteredNightLanternClassifications.length ? filteredNightLanternClassifications.slice(0, 250).map((row) => (
                              <tr key={`${row.eui64}-${row.lanternId}`} className="bg-slate-50 dark:bg-slate-950/30 hover:bg-slate-100 dark:hover:bg-slate-900/60">
                                <td className="px-3 py-3 font-black text-slate-900 dark:text-white">{row.lanternId}</td>
                                <td className="px-3 py-3 font-mono text-xs text-slate-500 dark:text-slate-400">{row.eui64}</td>
                                <td className="px-3 py-3">
                                  <div className="font-semibold text-slate-900 dark:text-slate-300">{row.group}</div>
                                  <div className="mt-0.5 text-[10px] font-bold uppercase text-slate-500 dark:text-slate-600">{row.parlimen}</div>
                                </td>
                                <td className="px-3 py-3">
                                  <GlowingBadge status={row.outcome} className={`${row.outcome === 'SUPPLY_FAULT'
                                    ? 'bg-blue-500/15 text-blue-700 dark:text-blue-300'
                                    : row.outcome === 'SENSOR_FAULT'
                                      ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                      : row.outcome === 'NODE_FAULT'
                                        ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                                        : row.outcome === 'FAULT'
                                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                          : row.outcome === 'WARNING'
                                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                            : row.outcome === 'NO_DATA'
                                              ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    }`}>
                                    {row.outcome === 'NO_DATA' ? 'NO DATA' : row.outcome.replace(/_/g, ' ')}
                                  </GlowingBadge>
                                </td>
                                <td className="px-3 py-3">
                                  <div className="flex flex-wrap gap-1.5">
                                    {row.types.map((type) => (
                                      <span
                                        key={type}
                                        className={`rounded border px-2 py-1 text-[10px] font-bold ${type === 'NO_KWH_REPORT'
                                          ? 'border-slate-300 dark:border-slate-600/30 bg-slate-200 dark:bg-slate-700/20 text-slate-600 dark:text-slate-400'
                                          : type === 'NORMAL_OPERATION'
                                            ? 'border-emerald-500/20 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                            : type.startsWith('FAULT_')
                                              || ANALYTICS_FAULT_TYPES.has(type)
                                              || (type === 'FAILED_TO_TURN_OFF' && row.confirmedFailedToTurnOff)
                                              ? 'border-rose-500/20 bg-rose-500/10 text-rose-700 dark:text-rose-300'
                                              : 'border-amber-500/20 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                          }`}
                                      >
                                        {type === 'FAILED_TO_TURN_OFF'
                                          ? row.confirmedFailedToTurnOff
                                            ? 'Failed To Turn Off · Confirmed After 07:00'
                                            : 'Failed To Turn Off · Before 07:00 (Normal)'
                                          : type === 'NODE_CONTROL_OFF_MISMATCH'
                                            ? 'Day Burner'
                                            : titleize(type)}
                                      </span>
                                    ))}
                                  </div>
                                </td>
                                <td className="px-3 py-3">
                                  {row.failedOffEvidence ? (
                                    <div className="min-w-[260px] rounded-lg border border-rose-500/20 bg-rose-50 dark:bg-rose-500/[0.06] p-2.5 text-[10px]">
                                      <div className="font-black text-rose-700 dark:text-rose-300">
                                        Confirmed {formatMalaysiaTime(row.failedOffEvidence.confirmedAt)}
                                        {' · '}{formatNumber(row.failedOffEvidence.confirmedPower, 2)} W
                                        {' · '}{formatNumber(row.failedOffEvidence.confirmedVoltage, 2)} V
                                      </div>
                                      {row.failedOffEvidence.turnedOffAt ? (
                                        <>
                                          <div className="mt-1.5 font-bold text-emerald-700 dark:text-emerald-300">
                                            First OFF {formatMalaysiaTime(row.failedOffEvidence.turnedOffAt)}
                                            {' · '}{formatNumber(row.failedOffEvidence.turnOffDelayMinutes, 2)} min after 07:00
                                          </div>
                                          <div className="mt-1 text-slate-500 dark:text-slate-400">
                                            {formatNumber(row.failedOffEvidence.offPower, 2)} W
                                            {' · '}{formatNumber(row.failedOffEvidence.offVoltage, 2)} V
                                            {row.failedOffEvidence.offAckCode ? ` · ${row.failedOffEvidence.offAckCode}` : ''}
                                            {row.failedOffEvidence.turnOffReason ? ` · ${titleize(row.failedOffEvidence.turnOffReason)}` : ''}
                                          </div>
                                        </>
                                      ) : (
                                        <div className="mt-1.5 font-bold text-amber-700 dark:text-amber-300">No OFF heartbeat found before 12:00 MYT</div>
                                      )}
                                    </div>
                                  ) : (
                                    <span className="text-xs font-semibold text-slate-500 dark:text-slate-600">—</span>
                                  )}
                                </td>
                              </tr>
                            )) : (
                              <tr>
                                <td colSpan={6} className="px-3 py-8 text-center font-semibold text-slate-500 dark:text-slate-400">
                                  No lanterns match this search.
                                </td>
                              </tr>
                            )}
                            {filteredNightLanternClassifications.length > 250 && (
                              <tr><td colSpan={6} className="px-3 py-4 text-center text-xs font-semibold text-slate-500">Showing first 250 of {filteredNightLanternClassifications.length} lanterns. Export to view all.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  </NightReportSection>

                </div>
              ) : (
                <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                  <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Energy Trend</div>
                  <div className="h-[320px]">
                    <ResponsiveContainer width="100%" height="100%">
                      <BarChart data={energyTrend}>
                        <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                        <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                        <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                        <Bar dataKey="kwh" name="kWh" fill="#38bdf8" radius={[6, 6, 0, 0]} maxBarSize={42} />
                      </BarChart>
                    </ResponsiveContainer>
                  </div>
                </div>
              )}
            </Section>
          )}

          {!isNight && (
            <>
              {isHistoricalNightPeriod && (
                <Section id="night-history" title={`${historicalNightLabel} Night History`} subtitle={`${displayScope}: stored nightly operation rows from night_operation_lantern_daily`} icon={Moon}>
                  <div className="mb-4 flex flex-col gap-3 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
                    <div>
                      <div className="text-sm font-black text-slate-900 dark:text-white">{historicalNightDays}-day report export</div>
                      <div className="mt-1 text-xs font-semibold text-slate-500">Download the historical data represented in the visualizations below.</div>
                    </div>
                    <button type="button" onClick={exportHistoricalArchiveCsv} disabled={!nightTrend.length} className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-4 text-xs font-black text-cyan-700 dark:text-cyan-200 transition hover:bg-cyan-400/15 disabled:opacity-40">
                      <Download className="h-4 w-4" />
                      Export {historicalNightDays}-Day Excel
                    </button>
                  </div>

                  <div className="grid gap-4 xl:grid-cols-2">
                    <GlowingCard glowColor="56 189 248" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Night Outcome Timeline</div>
                      <div className="h-[340px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={nightTrend}>
                            <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                            <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                            <Line type="monotone" dataKey="normal" name="Normal" stroke="#10b981" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="warning" name="Warning" stroke="#f59e0b" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="critical" name="Critical Fault" stroke="#dc2626" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="lantern_fault" name="Lantern Fault" stroke="#f43f5e" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="supply_fault" name="Supply Fault" stroke="#f97316" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="node_fault" name="Node Fault" stroke="#ea580c" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="sensor_fault" name="Sensor Fault" stroke="#eab308" strokeWidth={2} dot={false} />
                            <Line type="monotone" dataKey="no_data" name="No Data" stroke="#94a3b8" strokeWidth={2} dot={false} />
                          </LineChart>
                        </ResponsiveContainer>
                      </div>
                    </GlowingCard>

                    <GlowingCard glowColor="245 158 11" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Night kWh And Reporting</div>
                      <div className="h-[300px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <BarChart data={nightEnergyRows}>
                            <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                            <XAxis dataKey="label" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                            <Bar dataKey="kwh" name="Night kWh" fill="#38bdf8" radius={[6, 6, 0, 0]} maxBarSize={34} />
                            <Bar dataKey="missing" name="Missing kWh Reports" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={34} />
                          </BarChart>
                        </ResponsiveContainer>
                      </div>
                    </GlowingCard>

                    <GlowingCard glowColor="245 158 11" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Daily Late ON</div>
                      <div className="mb-3 text-xs font-semibold text-slate-500">Lanterns first switching ON after their timetable expected-on grace window for each night.</div>
                      {hasHistoricalLateOn ? (
                        <div className="h-[300px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={nightTrend}>
                              <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                              <XAxis dataKey="label" minTickGap={period === '30days' ? 24 : 8} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                              <YAxis allowDecimals={false} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <Bar dataKey="lateOn" name="Late ON" fill="#f59e0b" radius={[6, 6, 0, 0]} maxBarSize={34} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/40 px-4 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
                          No daily Late ON history was returned for this period.
                        </div>
                      )}
                    </GlowingCard>

                    <GlowingCard glowColor="52 211 153" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4">
                      <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Daily Operational Uptime</div>
                      <div className="mb-3 text-xs font-semibold text-slate-500">Operational uptime percentage recorded for each night.</div>
                      {hasHistoricalUptime ? (
                        <div className="h-[300px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={nightTrend}>
                              <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                              <XAxis dataKey="label" minTickGap={period === '30days' ? 24 : 8} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                              <YAxis domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <ReferenceLine y={95} stroke="#f59e0b" strokeDasharray="5 5" />
                              <Line type="monotone" dataKey="uptime" name="Uptime %" stroke="#34d399" strokeWidth={3} connectNulls={false} dot={{ r: 3, fill: '#34d399' }} activeDot={{ r: 5 }} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/40 px-4 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
                          No daily uptime history was returned for this period.
                        </div>
                      )}
                    </GlowingCard>
                  </div>

                  <div className="mt-4 grid gap-3 md:grid-cols-2 xl:grid-cols-4">
                    {nightTrend.slice(-4).map((row) => {
                      const total = row.dataMissing
                        ? null
                        : number(row.normal)
                          + number(row.warning)
                          + number(row.critical)
                          + number(row.lantern_fault)
                          + number(row.supply_fault)
                          + number(row.sensor_fault)
                          + number(row.node_fault)
                          + number(row.no_data);
                      const outcomeSegments = [
                        { label: 'Normal', value: row.normal, color: 'bg-emerald-400', text: 'text-emerald-700 dark:text-emerald-300' },
                        { label: 'Warning', value: row.warning, color: 'bg-amber-400', text: 'text-amber-700 dark:text-amber-300' },
                        { label: 'Critical', value: row.critical, color: 'bg-red-600', text: 'text-red-700 dark:text-red-300' },
                        { label: 'Lantern Fault', value: row.lantern_fault, color: 'bg-rose-500', text: 'text-rose-700 dark:text-rose-300' },
                        { label: 'Supply Fault', value: row.supply_fault, color: 'bg-orange-400', text: 'text-orange-700 dark:text-orange-300' },
                        { label: 'Node Fault', value: row.node_fault, color: 'bg-orange-600', text: 'text-orange-700 dark:text-orange-300' },
                        { label: 'Sensor Fault', value: row.sensor_fault, color: 'bg-yellow-400', text: 'text-yellow-700 dark:text-yellow-300' },
                        { label: 'No Data', value: row.no_data, color: 'bg-slate-500', text: 'text-slate-700 dark:text-slate-300' },
                      ];
                      const uptime = row.uptime === null ? null : Math.max(0, Math.min(100, row.uptime));
                      const uptimeTone = uptime === null
                        ? 'text-slate-500'
                        : uptime >= 95
                          ? 'text-emerald-700 dark:text-emerald-300'
                          : uptime >= 85
                            ? 'text-amber-700 dark:text-amber-300'
                            : 'text-rose-700 dark:text-rose-300';
                      const uptimeBar = uptime === null
                        ? 'bg-slate-400'
                        : uptime >= 95
                          ? 'bg-emerald-400'
                          : uptime >= 85
                            ? 'bg-amber-400'
                            : 'bg-rose-500';

                      return (
                        <GlowingCard key={row.date} glowColor="56 189 248" className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/55 p-4">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="text-base font-black text-slate-900 dark:text-white">{formatDate(row.date)}</div>
                              <div className="mt-1 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500">
                                {row.dataMissing ? 'Missing stored night' : `${formatNumber(total)} lantern records`}
                              </div>
                            </div>
                            <div className="text-right">
                              <div className={`text-xl font-black ${uptimeTone}`}>
                                {uptime === null ? '--' : `${formatNumber(uptime, 1)}%`}
                              </div>
                              <div className="text-[9px] font-black uppercase tracking-wide text-slate-500">Uptime</div>
                            </div>
                          </div>

                          <div className="mt-4">
                            <div
                              className="flex h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800 ring-1 ring-black/5 dark:ring-white/5"
                              role="img"
                              aria-label={row.dataMissing
                                ? `${formatDate(row.date)} missing stored nightly data`
                                : `${formatDate(row.date)} outcomes: ${outcomeSegments.map((item) => `${item.label} ${item.value}`).join(', ')}`}
                            >
                              {outcomeSegments.map((item) => (
                                item.value > 0 && (
                                  <span
                                    key={item.label}
                                    className={`${item.color} h-full transition-all duration-500`}
                                    style={{ width: `${total > 0 ? (item.value / total) * 100 : 0}%` }}
                                  />
                                )
                              ))}
                            </div>
                            <div className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2">
                              {outcomeSegments.map((item) => (
                                <div key={item.label} className="flex min-w-0 items-center justify-between gap-2 text-[11px] font-bold">
                                  <span className="flex min-w-0 items-center gap-1.5 text-slate-500">
                                    <span className={`h-2 w-2 shrink-0 rounded-full ${item.color}`} />
                                    <span>{item.label}</span>
                                  </span>
                                  <span className={`shrink-0 ${item.text}`}>
                                    {row.dataMissing ? '--' : formatNumber(item.value)}
                                    {!row.dataMissing && <span className="text-[9px] opacity-70"> {formatPercent(item.value, total)}</span>}
                                  </span>
                                </div>
                              ))}
                            </div>
                          </div>

                          <div className="mt-4 border-t border-slate-200 dark:border-slate-800 pt-3">
                            <div className="mb-1.5 flex items-center justify-between text-[10px] font-black uppercase tracking-wide">
                              <span className="text-slate-500">Operational uptime</span>
                              <span className={uptimeTone}>{uptime === null ? 'No data' : `${formatNumber(uptime, 1)}%`}</span>
                            </div>
                            <div className="h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                              <div
                                className={`h-full rounded-full transition-all duration-500 ${uptimeBar}`}
                                style={{ width: `${uptime ?? 0}%` }}
                              />
                            </div>
                          </div>

                          <div className="mt-3 flex items-center justify-between rounded-lg border border-amber-400/15 bg-amber-400/[0.06] px-3 py-2">
                            <span className="inline-flex items-center gap-2 text-[10px] font-black uppercase tracking-wide text-amber-700 dark:text-amber-300">
                              <Clock3 className="h-3.5 w-3.5" />
                              Late ON
                            </span>
                            <span className="text-sm font-black text-amber-800 dark:text-amber-200">
                              {row.lateOn === null ? '--' : formatNumber(row.lateOn)}
                            </span>
                          </div>
                        </GlowingCard>
                      );
                    })}
                  </div>
                </Section>
              )}

              <Section id="energy-by-parliament" title="Energy by Parliament" subtitle={selectedParliament ? `${selectedParliament}: period kWh and data-quality counters` : 'All 11 KL parliaments: period kWh and data-quality counters'} icon={BatteryCharging}>
                <div className="grid gap-3 xl:grid-cols-2">
                  {energyByParliament.length ? energyByParliament.slice(0, 10).map((item) => {
                    const max = energyByParliament[0]?.kwh || 1;
                    const width = Math.min(100, Math.round((item.kwh / max) * 100));
                    return (
                      <div key={item.name} className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/55 p-4">
                        <div className="mb-2 flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <div className="break-words text-sm font-black uppercase leading-5 text-slate-900 dark:text-white [overflow-wrap:anywhere]">{item.name}</div>
                            <div className="mt-1 text-xs font-semibold text-slate-500">{item.total} lanterns | {item.faults} issues ({formatPercent(item.faults, item.total)}) | {item.missing} missing ({formatPercent(item.missing, item.total)})</div>
                          </div>
                          <div className="shrink-0 text-right text-lg font-black text-cyan-700 dark:text-cyan-300">{formatNumber(item.kwh, 3)} kWh</div>
                        </div>
                        <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                          <div className="h-full rounded-full bg-cyan-400" style={{ width: `${width}%` }} />
                        </div>
                      </div>
                    );
                  }) : (
                    <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-900/55 px-4 py-8 text-center text-sm font-bold text-slate-500 dark:text-slate-400 xl:col-span-2">No energy-by-parliament rows returned for this period.</div>
                  )}
                </div>
              </Section>

              {isHistoricalNightPeriod && (
                <RecurringHotspotsSection
                  repeatedFaults={state.repeatedFaults}
                  nightTrend={{ ...state.nightTrend, rows: nightTrend }}
                  activeSection={activeNightSection}
                />
              )}

              {isToday && (
                <Section id="lantern-operation-visuals" title="Lantern Operation Visuals" subtitle={`${displayScope}: parliament health, power comparison, and kWh distribution`} icon={Clock3}>
                  {operationRows.length || parliamentHealthVisualData.length ? (
                    <div className="grid gap-4 xl:grid-cols-2">
                      <GlowingCard glowColor="52 211 153" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 xl:col-span-2">
                        <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">Parliament Health</div>
                        <div className="h-[340px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={parliamentHealthVisualData} layout="vertical" margin={{ left: 18, right: 18 }}>
                              <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" horizontal={false} />
                              <XAxis type="number" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <YAxis type="category" dataKey="name" width={132} tick={{ fill: '#475569', fontSize: 10, fontWeight: 800 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <Bar dataKey="on" name="ON" stackId="health" fill="#10b981" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="off" name="Off" stackId="health" fill="#94a3b8" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="critical" name="Critical" stackId="health" fill="#7f1d1d" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="faulty" name="Lantern Fault" stackId="health" fill="#ef4444" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="supply" name="Supply Fault" stackId="health" fill="#3b82f6" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="node" name="Node Fault" stackId="health" fill="#f97316" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="sensor" name="Sensor Fault" stackId="health" fill="#f59e0b" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="blackout" name="Blackout" stackId="health" fill="#dc2626" radius={[0, 6, 6, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </GlowingCard>

                      <GlowingCard glowColor="56 189 248" className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
                        <div className="mb-3 text-sm font-black text-white">Actual vs Expected Power</div>
                        <div className="h-[300px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={powerCompareVisualData} margin={{ left: 4, right: 18 }}>
                              <CartesianGrid stroke="#1e293b" strokeDasharray="3 6" vertical={false} />
                              <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} interval={0} angle={-20} textAnchor="end" height={64} />
                              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <Bar dataKey="expected" name="Expected W" fill="#facc15" radius={[6, 6, 0, 0]} maxBarSize={22} />
                              <Bar dataKey="actual" name="Actual W" fill="#38bdf8" radius={[6, 6, 0, 0]} maxBarSize={22} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </GlowingCard>

                      <GlowingCard glowColor="34 211 238" className="rounded-lg border border-slate-800 bg-slate-900/50 p-4">
                        <div className="mb-3 text-sm font-black text-white">Consumed kWh by Group</div>
                        <div className="h-[300px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <BarChart data={groupEnergyVisualData} margin={{ left: 4, right: 18 }}>
                              <CartesianGrid stroke="#1e293b" strokeDasharray="3 6" vertical={false} />
                              <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10 }} axisLine={false} tickLine={false} interval={0} angle={-20} textAnchor="end" height={64} />
                              <YAxis tick={{ fill: '#94a3b8', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <Bar dataKey="consumed" name="Consumed kWh" fill="#22d3ee" radius={[6, 6, 0, 0]} maxBarSize={34} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </GlowingCard>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-800 bg-slate-900/55 px-4 py-10 text-center text-sm font-bold text-slate-400">
                      No lantern operation visuals returned for this period.
                    </div>
                  )}
                </Section>
              )}
            </>
          )}

        </main>
      </div>
    </div>
  );
}
