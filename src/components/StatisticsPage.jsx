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
  PowerOff,
  Search,
  ShieldCheck,
} from 'lucide-react';
import { asArray } from '../api/client';
import useStatisticsData from '../features/statistics/hooks/useStatisticsData';
import {
  isStandingEarlyOff,
  mergeSwitchOnTimelineByHour,
  sortSwitchOnEvidence,
  switchOnProblemRows,
  switchOnProblems,
} from '../features/statistics/switchOnEvidence';
import { nightRangeLabel, nightTitle } from '../features/statistics/nightCalendar';
import LazyChartMount from '../features/statistics/components/LazyChartMount';
import StatisticsHeader from '../features/statistics/components/StatisticsHeader';
import ParliamentSidebar from '../features/statistics/components/ParliamentSidebar';
import RecurringHotspotsSection from '../features/statistics/components/RecurringHotspotsSection';
import LiveLanternStateSection from '../features/statistics/components/LiveLanternStateSection';
import NightOutcomeByParliament from '../features/statistics/components/NightOutcomeByParliament';
import NightBlackoutGroups from '../features/statistics/components/NightBlackoutGroups';
import {
  CustomTooltip,
  NightReportSection,
  NightSectionIndicator,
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
import { getLanternDisplayState } from '../utils/lanternStatus';
import { countActiveBlackoutGroups, uniqueOverviewZones } from '../utils/overviewZones';
import {
  buildParliamentNightOutcomes,
  buildRoadNightOutcomes,
  combineParliamentUptimeRows,
  getPossibleMinutesPerLantern,
  hasEvidenceBasedUptime,
} from '../utils/parliamentUptime';
import {
  getStreetlightRulePresentation,
  hasStreetlightV2Authority,
  STREETLIGHT_RULES,
} from '../utils/streetlightRulePresentation';
import { getControllerFaultRuleId } from '../utils/controllerFault';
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

// Badges for the switch-on problem table (switchOnProblems).
const SWITCH_ON_PROBLEM_BADGES = Object.freeze({
  late_on: { label: 'Late on', status: 'LATE_ON', className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300' },
  never_on: { label: 'Never on all night', status: 'NEVER_ON', className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300' },
  early_off: { label: 'Early off', status: 'EARLY_OFF', className: 'bg-violet-500/10 text-violet-700 dark:text-violet-300' },
});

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
  asset_fault: '#f472b6',
  blackout: '#dc2626',
  power_loss: '#3b82f6',
  offline: '#64748b',
};

// The live map's operating-state dots.
const NIGHT_OPERATING_COLORS = Object.freeze({ ON: '#f59e0b', OFF: '#3b82f6', UNKNOWN: '#64748b' });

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

// Titles mirror the real cards below, so the section keeps its shape while the
// night rows load instead of collapsing to blank axes.
const NIGHT_HISTORY_CHART_TITLES = [
  'Night Outcome Timeline',
  'Daily Late ON',
  'Daily Operational Uptime',
];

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

  const statusToken = normalizeToken(row.status || row.worst_state || row.night_status || row.final_status || row.outcome);

  const isPowerCut = ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(statusToken)
    || ['POWER_CUT', 'POWER_LOSS', 'E2', 'AC_LOSS', 'AC_MISSING', 'BLACKOUT', 'CRITICAL'].includes(faultCode)
    || healthStatus === 'CRITICAL';

  const isLanternFault = lanternFaulty
    || healthStatus === 'FAULT'
    || healthStatus === 'FAULTY'
    || statusToken === 'FAULT'
    || statusToken === 'FAULTY';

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

/*
| The warning bucket's label is read off the catalogue instead of typed here,
| so adding a second isWarning rule renames the bucket rather than quietly
| filing a new condition under "Under-voltage". Today R10 is the only one.
*/
const WARNING_RULE_LABEL = Object.values(STREETLIGHT_RULES)
  .filter((rule) => rule?.isWarning)
  .map((rule) => rule.label)
  .join(' / ') || 'Supply warning';

const UNCLASSIFIED_COLOR = '#94a3b8';

const V2_STATE_TO_NIGHT_OUTCOME = Object.freeze({
  CRITICAL: 'CRITICAL',
  BLACKOUT: 'BLACKOUT',
  SUPPLY_FAULT: 'SUPPLY_FAULT',
  SENSOR_FAULT: 'SENSOR_FAULT',
  NODE_FAULT: 'NODE_FAULT',
  DAY_BURNER: 'DAY_BURNER',
  LANTERN_FAULT: 'FAULT',
  ASSET_FAULT: 'ASSET_FAULT',
});

const getV2NightOutcome = (row = {}) => {
  if (!hasStreetlightV2Authority(row)) return null;
  const persistedOutcome = normalizeToken(row.worst_state || row.outcome);
  const nightOutcomeRuleId = normalizeToken(row.night_outcome_rule_id || row.worst_rule_id);
  const rule = getStreetlightRulePresentation(
    nightOutcomeRuleId ? {
      ...row,
      active_rule_id: null,
      candidate_rule_id: null,
      lifecycle_status: 'NIGHT_OUTCOME',
      rule_id: nightOutcomeRuleId,
    } : row
  );
  // A warning rule is ACTIVE in the engine but is not a fault, and its state
  // is its own (R10 -> UNDER_VOLTAGE). That state is deliberately absent from
  // V2_STATE_TO_NIGHT_OUTCOME, which maps faults only -- so before this check
  // an under-voltage night outcome matched no branch at all and fell through
  // to the NO_DATA catch-all at the bottom. Last night that mislabelled 1,214
  // lanterns which each reported heartbeats as "No Data = zero heartbeat",
  // inflating No Data from 14,758 to 15,972 (38.8% -> 42.0% of the fleet) and
  // hiding the same 1,214 from the Warnings count.
  if (nightOutcomeRuleId && STREETLIGHT_RULES[nightOutcomeRuleId]?.isWarning) {
    return { outcome: 'WARNING', rule };
  }
  const nightState = STREETLIGHT_RULES[nightOutcomeRuleId]?.state;
  if (nightState && V2_STATE_TO_NIGHT_OUTCOME[nightState]) {
    const outcome = V2_STATE_TO_NIGHT_OUTCOME[nightState];
    // A lamp fault the controller caused -- a relay that would not open, or a
    // lamp its controller held off -- is a node fault, as on the live map
    // (utils/controllerFault.js). The API marks it on the row.
    if (outcome === 'FAULT' && (row.device_fault === 'NODE' || getControllerFaultRuleId(row, nightOutcomeRuleId))) {
      return { outcome: 'NODE_FAULT', rule };
    }
    return { outcome, rule };
  }
  if (rule.isCandidate) return { outcome: 'PENDING', rule };
  if (persistedOutcome === 'INCOMPLETE_TELEMETRY') return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  // Fault readings that never ran to three in a row. The row's stored rule is
  // its last normal one, so without this it would read as a plain NORMAL night
  // while the summary counted it as pending.
  if (persistedOutcome === 'PENDING_CONFIRMATION') return { outcome: 'PENDING', rule };
  /*
  | Reached only when no warning RULE fired, so this is not the same thing as
  | the branch above. The V2 replay stores worst_state='warning' when a lantern
  | reported but at least one reading matched no rule at all
  | (`unclassifiedCount > 0 || hasUnconfirmedEvidence`, nightOperationV2Replay
  | Service). That is a telemetry-quality problem, not an electrical condition,
  | and summing it with under-voltage produced a single "Warnings" figure that
  | was two unrelated populations added together.
  */
  if (persistedOutcome === 'WARNING') return { outcome: 'UNCLASSIFIED', rule };
  if (persistedOutcome === 'NO_DATA') return { outcome: 'NO_DATA', rule };
  if (rule.isNormal) return { outcome: 'NORMAL', rule };
  if (rule.isActive && V2_STATE_TO_NIGHT_OUTCOME[rule.state]) {
    return { outcome: V2_STATE_TO_NIGHT_OUTCOME[rule.state], rule };
  }
  // NO_DATA is a factual claim -- the card defines it as "zero heartbeat" --
  // so it must never be the resting place for a row this function simply
  // could not map. A row that reported is, at worst, telemetry we could not
  // classify. The warning branch above covers every such row in the current
  // ruleset; this keeps the next unmapped rule from being reported as silence.
  const reported = number(row.heartbeat_count) > 0 || number(row.observation_count) > 0;
  if (reported) return { outcome: 'INCOMPLETE_TELEMETRY', rule };
  return { outcome: 'NO_DATA', rule };
};

const isConfirmedFailedToTurnOff = (warning = {}) => {
  const type = String(warning.warning_type || warning.type || '').toUpperCase();
  const reading = warning.actual_reading || {};
  const ruleId = normalizeToken(
    warning.active_rule_id || warning.rule_id || reading.active_rule_id || reading.rule_id
  );
  const faultCode = normalizeToken(
    warning.fault_code || reading.fault_code || warning.warning_type || warning.type
  );
  return ruleId === 'R04'
    || faultCode === 'DAY_BURNER'
    || faultCode === 'DAY_BURNING_OBSERVED'
    || (type === 'FAILED_TO_TURN_OFF' && reading.confirmed_after_07 === true);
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
  zones: uniqueOverviewZones(asArray(payload.zones)),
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
  return 'offline';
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
    incomplete_telemetry: 0,
    sensor_fault: 0,
    asset_fault: 0,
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
    counts.incomplete_telemetry = number(canonical.incomplete_telemetry);
    counts.sensor_fault = number(canonical.sensor_fault);
    counts.asset_fault = number(canonical.asset_fault);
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
    counts.incomplete_telemetry = 0;
    counts.sensor_fault = 0;
    counts.asset_fault = 0;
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
      counts.asset_fault += number(zone.asset_fault);
      counts.blackout += number(zone.blackout);
      counts.power_loss += number(zone.supply_fault);
      counts.offline += number(zone.offline);
    });
  }

  if (zones.length) {
    counts.blackout = countActiveBlackoutGroups(zones);
  } else if (fallbackSummary.blackout_zone_count != null || fallbackSummary.blackout_areas != null) {
    counts.blackout = number(fallbackSummary.blackout_zone_count ?? fallbackSummary.blackout_areas);
  }

  if (!points.length && !zones.length) {
    counts.offline = number(fallbackSummary.offline);
    counts.power_loss = number(fallbackSummary.supply_fault);
    counts.critical = number(fallbackSummary.critical ?? fallbackSummary.power_loss);
    counts.day_burner = number(fallbackSummary.day_burner ?? fallbackSummary.day_burners);
    counts.node_fault = number(fallbackSummary.node_fault);
    counts.sensor_fault = number(fallbackSummary.sensor_fault);
    counts.asset_fault = number(fallbackSummary.asset_fault);
    counts.blackout = number(fallbackSummary.blackout || fallbackSummary.lantern_blackout);
    counts.faulty = number(fallbackSummary.lantern_faults ?? fallbackSummary.lantern_faulty ?? fallbackSummary.lantern_fault);
    counts.on = number(fallbackSummary.active_tonight);
  }

  counts.active = counts.on + counts.dim;
  counts.issues = counts.critical + counts.faulty + counts.day_burner + counts.node_fault + counts.sensor_fault + counts.asset_fault + counts.blackout + counts.power_loss;
  counts.ruleCounts = fallbackSummary.rule_counts && typeof fallbackSummary.rule_counts === 'object'
    ? fallbackSummary.rule_counts
    : {};
  counts.candidateRuleCounts = fallbackSummary.candidate_rule_counts && typeof fallbackSummary.candidate_rule_counts === 'object'
    ? fallbackSummary.candidate_rule_counts
    : {};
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
  // A night picked on the calendar (its operation date); null = the latest night.
  const [nightDate, setNightDate] = useState(null);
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
        { id: 'recurring-hotspots', number: '03', label: 'Broken Lights', icon: AlertTriangle },
      ];
    }
    return [];
  }, [historicalNightDays, isHistoricalNightPeriod, isNight, isToday]);
  const statisticsQuery = useStatisticsData({
    auditNightFaultCodes,
    buildPeriodParams,
    nightDate,
    normalizeOverview,
    period,
    selectedParliament,
  });
  const choosePeriod = (value) => {
    setPeriod(value);
    setNightDate(null);
  };
  const pickNight = (operationDate) => {
    setNightDate(operationDate || null);
    setPeriod('night');
  };
  const areaLabel = (value) => value || 'All Kuala Lumpur';
  const pendingNote = statisticsQuery.pending === 'area'
    ? `Loading ${areaLabel(selectedParliament)}… still showing ${areaLabel(statisticsQuery.shownScope)}`
    : statisticsQuery.pending === 'refresh'
      ? `Updating ${areaLabel(selectedParliament)}…`
      : statisticsQuery.pending === 'details'
        ? 'Loading energy and operations…'
        : null;
  const shownNightTitle = nightTitle(nightDate);
  const shownNightPhrase = nightDate ? 'that night' : 'last night';
  /*
   * `isPending` is false while switching period, because keepPreviousData hands
   * back the previous period's cache as placeholder data. For the night-history
   * section that placeholder is empty -- Today never fetches nightTrend -- so
   * the charts used to render as blank axes for the whole request instead of
   * announcing they were loading. isPlaceholderData is what distinguishes
   * "showing another period's data" from "this is the answer".
   */
  const nightHistoryLoading = isHistoricalNightPeriod && (
    statisticsQuery.isPlaceholderData
    || (statisticsQuery.isFetching && !asArray(statisticsQuery.data?.nightTrend?.rows).length)
  );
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
    faultPersistence: statisticsQuery.data?.faultPersistence || null,
    faultPersistenceFailed: Boolean(statisticsQuery.data?.faultPersistenceFailed),
    faultPersistenceLoading: Boolean(statisticsQuery.data?.faultPersistenceLoading),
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

    /*
     * Every metric below comes straight off the trend rows.
     *
     * This used to follow up with one getNightOperationSummary call per date
     * (batched 8 at a time), which was pure duplication: verified field by
     * field against a live response, all 13 metrics were already identical in
     * the trend row. Worse, /night-operation-trend builds itself by awaiting
     * getStoredNightSummary once per date sequentially, so the follow-up asked
     * the API to redo work it had just finished -- ~1.8s on 7 days and ~7s on
     * 30, plus 7-30 extra requests, for no new information.
     */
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
        nodeFault: optionalNumber(row.node_fault ?? row.node_faults),
        dayBurner: optionalNumber(row.day_burner ?? row.day_burners),
        assetFault: optionalNumber(row.asset_fault ?? row.asset_faults ?? row.asset_event ?? row.asset_events),
        lanternFault: optionalNumber(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.fault),
        noData: optionalNumber(row.no_data),
      };
    });
    setHistoricalNightMetrics(initialMetrics);

    return undefined;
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
  const periodBlackout = isToday
    ? liveMetrics.blackout
    : number(
      operationsKpis.blackout_zone_count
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
  const livePieData = Object.entries(STATUS_LABELS)
    .filter(([key]) => key !== 'blackout')
    .map(([key, label]) => ({ name: label, value: liveMetrics[key] || 0, fill: STATUS_COLORS[key] }))
    .filter((item) => item.value > 0);

  const energyByParliament = useMemo(() => asArray(state.dashboard.energy_by_parlimen || state.dashboard.parliament_stats)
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
    .sort((a, b) => b.kwh - a.kwh), [state.dashboard.energy_by_parlimen, state.dashboard.parliament_stats]);

  const operationRows = useMemo(() => asArray(state.operations.rows), [state.operations.rows]);
  const parliamentHealthVisualData = useMemo(() => parliamentOptions
    .map((item) => ({
      name: item.name,
      on: number(item.on),
      off: number(item.off),
      critical: number(item.critical),
      faulty: number(item.faulty),
      supply: number(item.power_loss ?? item.supply_fault),
      node: number(item.node_fault),
      sensor: number(item.sensor_fault),
      day_burner: number(item.day_burner),
      asset: number(item.asset_fault),
      blackout: number(item.blackout),
      total: number(item.on)
        + number(item.off)
        + number(item.critical)
        + number(item.faulty)
        + number(item.power_loss ?? item.supply_fault)
        + number(item.node_fault)
        + number(item.sensor_fault)
        + number(item.day_burner)
        + number(item.asset_fault)
        + number(item.blackout),
    }))
    .filter((item) => (selectedParliament ? normalizeName(item.name) === normalizeName(selectedParliament) : item.total >= 0))
    .sort((a, b) => b.total - a.total), [parliamentOptions, selectedParliament]);
  const allNightWarnings = useMemo(() => asArray(state.nightWarnings.items), [state.nightWarnings.items]);
  const warningsByLantern = useMemo(() => allNightWarnings.reduce((acc, warning) => {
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
  }, {}), [allNightWarnings]);
  const storedNightLanterns = useMemo(
    () => asArray(state.nightSummary.turn_on_analysis?.lanterns),
    [state.nightSummary.turn_on_analysis?.lanterns]
  );
  const classificationSources = useMemo(
    () => (storedNightLanterns.length
      ? storedNightLanterns
      : ((isNight || isHistoricalNightPeriod) ? [] : (operationRows.length ? operationRows : selectedPoints))),
    [storedNightLanterns, isNight, isHistoricalNightPeriod, operationRows, selectedPoints]
  );
  const nightLanternClassifications = useMemo(() => classificationSources.map((row) => {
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
    const v2Classification = getV2NightOutcome(row);

    const isPowerCut = powerCutWarnings.length > 0 || backendEvidence.isCriticalFault || ['CRITICAL', 'POWER_CUT', 'POWER_LOSS', 'E2', 'BLACKOUT'].includes(storedOutcome);
    const sensorFaultEvidence = sensorEvidenceTypes.length > 0 || backendEvidence.isSensorFault || storedOutcome === 'SENSOR_FAULT';
    const nodeFaultEvidence = confirmedFailedToTurnOff || backendEvidence.isNodeFault || storedOutcome === 'NODE_FAULT';
    const supplyFaultEvidence = !isPowerCut && (backendEvidence.isSupplyFault || storedOutcome === 'SUPPLY_FAULT');
    const lanternFaultEvidence = backendEvidence.isLanternFault || ['FAULT', 'FAULTY', 'LANTERN_FAULT'].includes(storedOutcome);

    const legacyOutcome = storedOutcome === 'DAY_BURNER'
      ? 'DAY_BURNER'
      : storedOutcome === 'BLACKOUT'
        ? 'BLACKOUT'
          : storedOutcome === 'ASSET_FAULT'
            ? 'ASSET_FAULT'
            : storedOutcome === 'NO_DATA'
              ? 'NO_DATA'
              : storedOutcome === 'INCOMPLETE_TELEMETRY'
                ? 'INCOMPLETE_TELEMETRY'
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
    const outcome = v2Classification?.outcome || legacyOutcome;
    const rulePresentation = v2Classification?.rule || getStreetlightRulePresentation(row);
    const observedTypes = Array.from(new Set([
      ...(rulePresentation.ruleId ? [`${rulePresentation.ruleId}: ${rulePresentation.label}`] : []),
      ...(outcome === 'NO_DATA' ? ['NO_HEARTBEAT_DURING_OPERATION'] : []),
      ...(outcome === 'INCOMPLETE_TELEMETRY' ? [`HEARTBEAT_RECEIVED_BUT_V2_FIELDS_INCOMPLETE (${number(row.classifiable_count)}/${number(row.observation_count)} classifiable)`] : []),
      // The fields arrived; no rule matched them. Stating the count keeps this
      // apart from INCOMPLETE_TELEMETRY, which is the opposite problem.
      ...(outcome === 'UNCLASSIFIED' ? [`HEARTBEAT_RECEIVED_BUT_NO_RULE_MATCHED (${number(row.unclassified_count)}/${number(row.observation_count)} readings)`] : []),
      ...(outcome === 'PENDING' ? ['Fault readings seen but not confirmed (earlier confirmation policy)'] : []),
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
      ruleId: rulePresentation.ruleId || null,
      ruleLabel: rulePresentation.label,
      lifecycle: rulePresentation.lifecycle || null,
      classificationAuthority: v2Classification ? 'streetlight_rule_engine_v2' : 'legacy_nightly_classifier',
      types: observedTypes.length ? observedTypes : [
        outcome === 'NO_DATA' ? 'NO_HEARTBEAT_DURING_OPERATION' :
        ['NORMAL', 'WARNING'].includes(outcome) ? 'NORMAL_OPERATION' :
        outcome === 'UNCLASSIFIED' ? 'HEARTBEAT_RECEIVED_BUT_NO_RULE_MATCHED' : outcome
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
    const priority = { BLACKOUT: 0, CRITICAL: 1, SUPPLY_FAULT: 2, SENSOR_FAULT: 3, NODE_FAULT: 4, DAY_BURNER: 5, FAULT: 6, ASSET_FAULT: 7, PENDING: 8, WARNING: 9, INCOMPLETE_TELEMETRY: 10, NO_DATA: 11, NORMAL: 12 };
    return priority[a.outcome] - priority[b.outcome] || a.lanternId.localeCompare(b.lanternId);
  }), [classificationSources, warningsByLantern, state.nightFaultAudit]);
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
  }, { NORMAL: 0, WARNING: 0, UNCLASSIFIED: 0, CRITICAL: 0, BLACKOUT: 0, SUPPLY_FAULT: 0, SENSOR_FAULT: 0, NODE_FAULT: 0, DAY_BURNER: 0, FAULT: 0, ASSET_FAULT: 0, PENDING: 0, INCOMPLETE_TELEMETRY: 0, NO_DATA: 0 });
  const classificationTotal = Object.values(classificationCounts).reduce((sum, value) => sum + number(value), 0);
  const v2ClassifiedCount = nightLanternClassifications.filter(
    (row) => row.classificationAuthority === 'streetlight_rule_engine_v2'
  ).length;
  const legacyClassifiedCount = Math.max(0, classificationTotal - v2ClassifiedCount);
  const nightClassificationAuthority = classificationTotal === 0
    ? 'No per-lantern classification records'
    : legacyClassifiedCount === 0
      ? 'Streetlight Rule Engine V2'
      : v2ClassifiedCount === 0
        ? 'Legacy nightly classifier'
        : `Mixed: V2 ${formatNumber(v2ClassifiedCount)} · legacy ${formatNumber(legacyClassifiedCount)}`;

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
  // The chart draws one bar per hour; the export keeps one row per classification.
  const turnOnTimelineByHour = mergeSwitchOnTimelineByHour(turnOnTimeline);
  const turnOnBusiestHour = Math.max(1, ...turnOnTimelineByHour.map((bucket) => bucket.lanterns));
  // Switch-on problems first, lanterns with no readings last (switchOnEvidence.js).
  const turnOnLanterns = sortSwitchOnEvidence(asArray(turnOnAnalysis.lanterns));
  // The evidence table shows only lanterns with a problem; the export keeps all.
  const switchOnProblemLanterns = switchOnProblemRows(asArray(turnOnAnalysis.lanterns));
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
      unclassified: classificationCounts.UNCLASSIFIED,
      critical: classificationCounts.CRITICAL,
      blackout: classificationCounts.BLACKOUT,
      supplyFault: classificationCounts.SUPPLY_FAULT,
      sensorFault: classificationCounts.SENSOR_FAULT,
      nodeFault: classificationCounts.NODE_FAULT,
      dayBurner: classificationCounts.DAY_BURNER,
      lanternFault: classificationCounts.FAULT,
      assetFault: classificationCounts.ASSET_FAULT,
      pending: classificationCounts.PENDING,
      incompleteTelemetry: classificationCounts.INCOMPLETE_TELEMETRY,
      noData: classificationCounts.NO_DATA,
    }
    : {
      total: summaryTotal,
      normal: number(nightSummary.normal),
      // The API reports the split; `warning` remains the combined total for
      // older payloads, so fall back to it only when the split is absent.
      warning: nightSummary.under_voltage == null
        ? number(nightSummary.warning)
        : number(nightSummary.under_voltage),
      unclassified: number(nightSummary.unclassified),
      critical: number(nightSummary.critical) + number(nightSummary.power_cut),
      blackout: number(nightSummary.blackout),
      supplyFault: number(nightSummary.supply_fault ?? nightSummary.supply_faults),
      sensorFault: number(nightSummary.sensor_fault ?? nightSummary.sensor_faults),
      nodeFault: number(nightSummary.node_fault ?? nightSummary.node_faults),
      dayBurner: number(nightSummary.day_burner ?? nightSummary.day_burners),
      lanternFault: number(nightSummary.lantern_faults ?? nightSummary.lantern_faulty ?? nightSummary.lantern_fault ?? nightSummary.fault),
      assetFault: number(nightSummary.asset_fault ?? nightSummary.asset_faults),
      pending: number(nightSummary.pending_confirmation ?? nightSummary.candidate),
      incompleteTelemetry: number(nightSummary.incomplete_telemetry),
      noData: number(nightSummary.no_data),
    };
  const nightClassificationBadgeCounts = {
    NORMAL: number(nightOutcomeCounts.normal),
    WARNING: number(nightOutcomeCounts.warning),
    UNCLASSIFIED: number(nightOutcomeCounts.unclassified),
    CRITICAL: number(nightOutcomeCounts.critical),
    BLACKOUT: number(nightOutcomeCounts.blackout),
    SUPPLY_FAULT: number(nightOutcomeCounts.supplyFault),
    SENSOR_FAULT: number(nightOutcomeCounts.sensorFault),
    NODE_FAULT: number(nightOutcomeCounts.nodeFault),
    DAY_BURNER: number(nightOutcomeCounts.dayBurner),
    FAULT: number(nightOutcomeCounts.lanternFault),
    ASSET_FAULT: number(nightOutcomeCounts.assetFault),
    PENDING: number(nightOutcomeCounts.pending),
    INCOMPLETE_TELEMETRY: number(nightOutcomeCounts.incompleteTelemetry),
    NO_DATA: number(nightOutcomeCounts.noData),
  };
  // A blackout group's lanterns are Critical Faults, one each (user, 8 Oct);
  // the groups have their own card. An R13 lantern -- the area rule has never
  // fired -- is counted with them rather than on a Blackout row of its own.
  const nightCriticalCount = number(nightOutcomeCounts.critical) + number(nightOutcomeCounts.blackout);
  const nightBlackoutGroupList = asArray(state.nightSummary.blackout_groups);
  const lastNightOutcomeData = [
    { name: 'Normal', value: number(nightOutcomeCounts.normal), fill: STATUS_COLORS.on },
    { name: WARNING_RULE_LABEL, value: number(nightOutcomeCounts.warning), fill: STATUS_COLORS.dim },
    { name: 'Unclassified Telemetry', value: number(nightOutcomeCounts.unclassified), fill: UNCLASSIFIED_COLOR },
    { name: 'Critical Fault', value: nightCriticalCount, fill: STATUS_COLORS.critical },
    { name: 'Supply Fault', value: number(nightOutcomeCounts.supplyFault), fill: STATUS_COLORS.power_loss },
    { name: 'Sensor Fault', value: number(nightOutcomeCounts.sensorFault), fill: STATUS_COLORS.sensor_fault },
    { name: 'Node Fault', value: number(nightOutcomeCounts.nodeFault), fill: STATUS_COLORS.node_fault },
    { name: 'Day Burner', value: number(nightOutcomeCounts.dayBurner), fill: STATUS_COLORS.day_burner },
    { name: 'Lantern Fault', value: number(nightOutcomeCounts.lanternFault), fill: STATUS_COLORS.faulty },
    { name: 'Asset Event', value: number(nightOutcomeCounts.assetFault), fill: STATUS_COLORS.asset_fault },
    { name: 'Legacy pending', value: number(nightOutcomeCounts.pending), fill: STATUS_COLORS.dim },
    { name: 'Incomplete Telemetry', value: number(nightOutcomeCounts.incompleteTelemetry), fill: '#a78bfa' },
    { name: 'No Data', value: number(nightOutcomeCounts.noData), fill: STATUS_COLORS.offline },
  ];
  const lastNightOutcomeGroups = [
    {
      key: 'normal_quality',
      title: 'Normal & Warnings',
      accentColor: 'border-emerald-500/25 bg-emerald-950/20',
      headerColor: 'text-emerald-400',
      badgeColor: 'bg-emerald-500/10 text-emerald-300 border-emerald-500/30',
      items: [
        { name: 'Normal', value: number(nightOutcomeCounts.normal), fill: STATUS_COLORS.on },
        // Under-voltage only. The unclassified rows that used to be summed in
        // here are a data-quality signal and now sit with Telemetry below.
        { name: WARNING_RULE_LABEL, value: number(nightOutcomeCounts.warning), fill: STATUS_COLORS.dim },
      ],
    },
    {
      key: 'grid_supply',
      title: 'Critical & Supply Faults',
      accentColor: 'border-rose-500/25 bg-rose-950/20',
      headerColor: 'text-rose-400',
      badgeColor: 'bg-rose-500/10 text-rose-300 border-rose-500/30',
      items: [
        { name: 'Critical Fault', value: nightCriticalCount, fill: STATUS_COLORS.critical },
        { name: 'Supply Fault', value: number(nightOutcomeCounts.supplyFault), fill: STATUS_COLORS.power_loss },
      ],
    },
    {
      // Counted in groups, not lanterns: each group's lanterns are already
      // among the Critical Faults, so this card adds nothing to the night.
      key: 'blackout',
      title: 'Blackout',
      accentColor: 'border-red-500/25 bg-red-950/20',
      headerColor: 'text-red-400',
      badgeColor: 'bg-red-500/10 text-red-700 border-red-500/30 dark:text-red-300',
      badgeText: `${formatNumber(nightBlackoutGroupList.length)} ${nightBlackoutGroupList.length === 1 ? 'group' : 'groups'}`,
      emptyText: 'No blackout group this night',
      items: nightBlackoutGroupList.map((group) => ({
        key: group.id,
        name: group.name,
        value: number(group.critical_count),
        fill: STATUS_COLORS.blackout,
        detail: 'critical',
      })),
    },
    {
      key: 'node_equipment',
      title: 'Node & Equipment Issues',
      accentColor: 'border-amber-500/25 bg-amber-950/20',
      headerColor: 'text-amber-400',
      badgeColor: 'bg-amber-500/10 text-amber-300 border-amber-500/30',
      items: [
        { name: 'Node Fault', value: number(nightOutcomeCounts.nodeFault), fill: STATUS_COLORS.node_fault },
        { name: 'Day Burner', value: number(nightOutcomeCounts.dayBurner), fill: STATUS_COLORS.day_burner },
        { name: 'Sensor Fault', value: number(nightOutcomeCounts.sensorFault), fill: STATUS_COLORS.sensor_fault },
        { name: 'Lantern Fault', value: number(nightOutcomeCounts.lanternFault), fill: STATUS_COLORS.faulty },
        { name: 'Asset Event', value: number(nightOutcomeCounts.assetFault), fill: STATUS_COLORS.asset_fault },
      ],
    },
    {
      key: 'telemetry_coverage',
      title: 'Telemetry & Data Coverage',
      accentColor: 'border-violet-500/25 bg-violet-950/20',
      headerColor: 'text-violet-400',
      badgeColor: 'bg-violet-500/10 text-violet-700 border-violet-500/30 dark:text-violet-300',
      items: [
        { name: 'Legacy pending', value: number(nightOutcomeCounts.pending), fill: STATUS_COLORS.dim },
        { name: 'Incomplete Telemetry', value: number(nightOutcomeCounts.incompleteTelemetry), fill: '#a78bfa' },
        // Distinct from Incomplete Telemetry: the fields arrived, they just
        // matched no rule in the engine.
        { name: 'Unclassified Telemetry', value: number(nightOutcomeCounts.unclassified), fill: UNCLASSIFIED_COLOR },
        { name: 'No Data', value: number(nightOutcomeCounts.noData), fill: STATUS_COLORS.offline },
      ],
    },
  ];
  /*
   * The night on the live map's four lines (user rule 2026-10-13: the night's
   * counts are defined as the live map defines them). Worked out by the API
   * (nightStateDimensions) for the night and area on screen. A night rebuilt
   * live from raw heartbeats has none and keeps the cards above.
   */
  const nightDimensions = state.nightSummary.state_dimensions || null;
  const dimension = (section, key) => number(nightDimensions?.[section]?.[key]);
  const nightGroupPowerLossLanterns = dimension('site', 'GROUP_POWER_LOSS');
  const nightBlackoutGroupCount = number(nightDimensions?.blackout_groups);
  const nightLatePowerStreets = number(nightDimensions?.late_power_on?.streets);
  const nightUnderVoltage = dimension('site', 'UNDER_VOLTAGE');
  const nightOverVoltage = dimension('site', 'OVER_VOLTAGE');
  const nightSiteLanterns = nightGroupPowerLossLanterns + dimension('site', 'POWER_LOSS')
    + dimension('site', 'LATE_POWER_ON') + nightUnderVoltage + nightOverVoltage;
  const nightOperatingData = nightDimensions ? [
    { name: 'ON', value: dimension('operating', 'ON'), fill: NIGHT_OPERATING_COLORS.ON },
    { name: 'OFF', value: dimension('operating', 'OFF'), fill: NIGHT_OPERATING_COLORS.OFF },
    { name: 'UNKNOWN / OFFLINE', value: dimension('operating', 'UNKNOWN'), fill: NIGHT_OPERATING_COLORS.UNKNOWN },
  ] : null;
  const nightDimensionGroups = nightDimensions ? [
    {
      key: 'operating',
      title: 'Operating state',
      accentColor: 'border-sky-500/25 bg-sky-950/20',
      headerColor: 'text-sky-400',
      badgeColor: 'bg-sky-500/10 text-sky-700 border-sky-500/30 dark:text-sky-300',
      items: [
        { ...nightOperatingData[0], hint: 'Lit (15 W or more) at some reading of the night' },
        { ...nightOperatingData[1], hint: 'Reported during the night, never lit' },
        { ...nightOperatingData[2], hint: 'No reading all night' },
      ],
    },
    {
      key: 'device',
      title: 'Device faults',
      accentColor: 'border-rose-500/25 bg-rose-950/20',
      headerColor: 'text-rose-400',
      badgeColor: 'bg-rose-500/10 text-rose-700 border-rose-500/30 dark:text-rose-300',
      items: [
        // New this night vs carried in from an earlier one (the first
        // safeguard of the state specification; nightStateDimensions).
        {
          name: 'Lantern fault',
          value: dimension('device', 'LANTERN'),
          fill: STATUS_COLORS.faulty,
          hint: 'Switched on with mains, but the lamp did not light',
          detail: nightDimensions.device_new
            ? `(${formatPercent(dimension('device', 'LANTERN'), number(nightDimensions.total))}) · ${formatNumber(dimension('device_new', 'LANTERN'))} new`
            : undefined,
        },
        {
          name: 'Node fault',
          value: dimension('device', 'NODE'),
          fill: '#fb923c',
          hint: "The controller held the lamp off, wouldn't switch it off, or its sensors were wrong",
          detail: nightDimensions.device_new
            ? `(${formatPercent(dimension('device', 'NODE'), number(nightDimensions.total))}) · ${formatNumber(dimension('device_new', 'NODE'))} new`
            : undefined,
        },
      ],
    },
    {
      key: 'site',
      title: 'Site issues',
      accentColor: 'border-orange-500/25 bg-orange-950/20',
      headerColor: 'text-orange-400',
      badgeColor: 'bg-orange-500/10 text-orange-700 border-orange-500/30 dark:text-orange-300',
      badgeText: `${formatNumber(nightSiteLanterns)} · ${formatPercent(nightSiteLanterns, number(nightDimensions.total))}`,
      items: [
        {
          name: 'Group power loss / Blackout',
          value: nightBlackoutGroupCount,
          fill: STATUS_COLORS.blackout,
          detail: `${nightBlackoutGroupCount === 1 ? 'group' : 'groups'} · ${formatNumber(nightGroupPowerLossLanterns)} lanterns`,
          hint: 'Lanterns that lost power together, counted by group',
        },
        { name: 'Individual supply loss', value: dimension('site', 'POWER_LOSS'), fill: STATUS_COLORS.critical, hint: 'One lantern lost power while its street kept it' },
        {
          name: 'Late power ON',
          value: dimension('site', 'LATE_POWER_ON'),
          fill: '#f59e0b',
          detail: `(${formatPercent(dimension('site', 'LATE_POWER_ON'), number(nightDimensions.total))}) · ${formatNumber(nightLatePowerStreets)} ${nightLatePowerStreets === 1 ? 'street' : 'streets'}`,
          hint: "Power came after the lantern's own timetable switch-on",
        },
        {
          name: 'Under-voltage / Over-voltage',
          value: nightUnderVoltage + nightOverVoltage,
          fill: STATUS_COLORS.dim,
          detail: `${formatNumber(nightUnderVoltage)} low · ${formatNumber(nightOverVoltage)} high`,
          hint: `Supply outside 206-260 V: ${formatNumber(nightUnderVoltage)} below 206 V, ${formatNumber(nightOverVoltage)} above 260 V`,
        },
      ],
    },
    {
      key: 'lifecycle',
      title: 'Asset conditions',
      accentColor: 'border-slate-500/25 bg-slate-900/20',
      headerColor: 'text-slate-400',
      badgeColor: 'bg-slate-500/10 text-slate-700 border-slate-500/30 dark:text-slate-300',
      items: [
        { name: 'Project / Construction', value: dimension('lifecycle', 'PROJECT'), fill: '#94a3b8', hint: 'Out of service for works on site, marked from a field report' },
        { name: 'Accident pole', value: dimension('lifecycle', 'ACCIDENT'), fill: '#94a3b8', hint: 'Pole hit or damaged, marked from a field report' },
        { name: 'Decommissioned', value: dimension('lifecycle', 'DECOMMISSIONED'), fill: '#94a3b8', hint: 'Retired from service, still on the register' },
      ],
    },
    // Not a live-map section: what the night's telemetry let us judge at all.
    lastNightOutcomeGroups.find((group) => group.key === 'telemetry_coverage'),
  ] : null;
  const nightOverviewGroups = nightDimensionGroups || lastNightOutcomeGroups;
  const lastNightOutcomeSlices = (nightOperatingData || lastNightOutcomeData).filter((item) => item.value > 0);
  const nightTotal = number(nightOutcomeCounts.total);
  const nightCompliance = number(nightSummary.operation_compliance_pct);
  const nightHeartbeat = number(nightSummary.heartbeat_reporting_rate_pct);
  // The report's own window drives the denominator; see parliamentUptime.
  const nightReportWindow = state.nightSummary.window || state.nightSummary.accumulator || null;
  // Detected, not assumed: while the backend returns one figure under both
  // names, this view must not claim to be showing operational uptime.
  // The API and this app deploy separately, so the shape is detected. Once the
  // API sends lit_uptime_pct the chart plots real lit time; until then it falls
  // back to the aliased reporting figure and keeps saying so.
  const nightUptimeIsEvidenceBased = hasEvidenceBasedUptime(nightParliamentUptime);
  /*
  | Three quantities, three names, no sharing.
  |
  | "Uptime" used to name two different fractions in this one section -- the
  | parliament bar divided lit minutes by OBSERVED minutes, the jalan bar
  | divided observed minutes by the whole 720-minute night -- so the two charts
  | sitting side by side invited a comparison that meant nothing. Worse, the
  | jalan card drew `operational_uptime_pct` and `reporting_availability_pct` as
  | two bars when the backend returns them equal in every row (online_minutes is
  | filtered on a state list covering every state the pipeline emits, so it can
  | never differ from reporting_minutes), i.e. the same value twice under two
  | names. isUptimeAliasedToReporting() catches exactly that, but it is only
  | consulted on the non-evidence branch, so the duplicate survived once the API
  | started sending lit_uptime_pct.
  |
  | The fix is vocabulary, enforced by the field names:
  |   coverage  -- share of the night any telemetry arrived for
  |   litPct    -- of covered time only, share the lantern was lit (on or dim)
  |   silentPct -- share of lanterns that reported nothing at all
  | No key is called "uptime", because true uptime (lit minutes over night
  | minutes) is not measurable at this coverage and must not be implied.
  */
  const nightPossibleMinutesPerLantern = getPossibleMinutesPerLantern(nightReportWindow);
  const nightParliamentRows = combineParliamentUptimeRows(nightParliamentUptime, nightReportWindow)
    .map((row) => {
      const litUptime = row.lit_uptime_pct;
      return {
        ...row,
        name: row.name || 'Unknown',
        // null, never 0, when nothing reported: a parliament nobody polled has
        // no lit rate, and 0 would render as "every lantern dark".
        litPct: nightUptimeIsEvidenceBased
          ? (litUptime == null ? null : number(litUptime))
          : number(row.operational_uptime_pct),
        coverage: number(row.observation_coverage_pct),
        silentPct: number(row.silent_lantern_pct),
        lanterns: number(row.total_lanterns),
        observedLanterns: number(row.observed_lanterns),
        heartbeats: number(row.heartbeat_count),
      };
    })
    // Worst first, by the one figure on this screen with real spread. A fully
    // silent parliament belongs at the top of this ranking, not excluded from
    // it, so unlike the old lit-rate bar every row is plotted.
    .sort((a, b) => b.silentPct - a.silentPct);
  /*
  | Fleet totals for the vocabulary strip.
  |
  | Weighted the way each ratio is actually defined -- coverage and silent share
  | over lanterns, lit share over the observed minutes it is a ratio of -- so the
  | strip agrees with the bars instead of averaging eleven percentages.
  */
  const nightFleetTotals = nightParliamentRows.reduce((totals, row) => {
    const possibleMinutes = row.lanterns * nightPossibleMinutesPerLantern;
    const observedMinutes = possibleMinutes * (row.coverage / 100);
    totals.lanterns += row.lanterns;
    totals.observedLanterns += row.observedLanterns;
    totals.possibleMinutes += possibleMinutes;
    totals.observedMinutes += observedMinutes;
    if (row.litPct != null) {
      totals.litMinutes += observedMinutes * (row.litPct / 100);
      totals.evidenceMinutes += observedMinutes;
    }
    return totals;
  }, {
    lanterns: 0,
    observedLanterns: 0,
    possibleMinutes: 0,
    observedMinutes: 0,
    litMinutes: 0,
    evidenceMinutes: 0,
  });
  const nightFleetCoveragePct = nightFleetTotals.possibleMinutes > 0
    ? (nightFleetTotals.observedMinutes / nightFleetTotals.possibleMinutes) * 100
    : 0;
  const nightFleetLitPct = nightFleetTotals.evidenceMinutes > 0
    ? (nightFleetTotals.litMinutes / nightFleetTotals.evidenceMinutes) * 100
    : null;
  /*
   * Lantern counts, not minutes. Everything else in this section is
   * time-weighted and two of those figures are the same number, so "how much
   * of this area was fine last night" had no answer anywhere on the page.
   */
  const nightOutcomes = useMemo(
    () => buildParliamentNightOutcomes(storedNightLanterns),
    [storedNightLanterns]
  );
  /*
   * Road-group level, because that is where a crew is sent. Parliament is too
   * coarse to act on and the road chart this replaced ranked roads by
   * telemetry sparsity rather than by anything broken.
   */
  const nightRoadOutcomes = useMemo(
    () => buildRoadNightOutcomes(storedNightLanterns),
    [storedNightLanterns]
  );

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
        : number(row.node_fault ?? row.node_faults);
    const rawDayBurner = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.dayBurner)
      : (historicalMetrics.dayBurner !== null && historicalMetrics.dayBurner !== undefined)
        ? scaled(historicalMetrics.dayBurner)
        : number(row.day_burner ?? row.day_burners);
    const rawAssetFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
      ? number(nightOutcomeCounts.assetFault)
      : (historicalMetrics.assetFault !== null && historicalMetrics.assetFault !== undefined)
        ? scaled(historicalMetrics.assetFault)
        : number(row.asset_fault ?? row.asset_faults ?? row.asset_event ?? row.asset_events);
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
      : rawCritical + rawSupplyFault + rawSensorFault + rawNodeFault + rawDayBurner + rawAssetFault + rawLanternFault;
    return {
      date: row.date,
      label: formatDate(row.date),
      normal: rawNormal,
      warning: rawWarning,
      critical: rawCritical,
      supply_fault: rawSupplyFault,
      sensor_fault: rawSensorFault,
      node_fault: rawNodeFault,
      day_burner: rawDayBurner,
      asset_fault: rawAssetFault,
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
  const latestHistoricalNightDate = dateKeyFromValue(nightTrend.at(-1)?.date);
  const latestHistoricalNightStartDate = latestHistoricalNightDate
    ? addDaysToDateKey(latestHistoricalNightDate, -1)
    : null;
  const missingHistoricalNightDates = nightTrend
    .filter((row) => row.dataMissing)
    .map((row) => row.date);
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
          { metric: 'Incomplete Telemetry', value: liveMetrics.incomplete_telemetry, detail: `${formatPercent(liveMetrics.incomplete_telemetry, liveMetrics.total)} of network` },
          { metric: 'Sensor Fault', value: liveMetrics.sensor_fault, detail: `${formatPercent(liveMetrics.sensor_fault, liveMetrics.total)} of network` },
          { metric: 'Asset Event', value: liveMetrics.asset_fault, detail: `${formatPercent(liveMetrics.asset_fault, liveMetrics.total)} of network` },
          ...Object.entries(liveMetrics.ruleCounts || {})
            .filter(([, count]) => Number(count) > 0)
            .map(([ruleId, count]) => ({ metric: `Backend Rule ${ruleId}`, value: count, detail: 'Confirmed by streetlight rule engine V2' })),
          ...Object.entries(liveMetrics.candidateRuleCounts || {})
            .filter(([, count]) => Number(count) > 0)
            .map(([ruleId, count]) => ({ metric: `Candidate Rule ${ruleId}`, value: count, detail: 'Pending confirmation; excluded from fault totals' })),
          { metric: 'Offline', value: liveMetrics.offline, detail: `${formatPercent(liveMetrics.offline, liveMetrics.total)} of network` },
          { metric: 'Availability %', value: liveMetrics.availability, detail: 'From live lantern overview' },
          { metric: 'Period Total Lanterns', value: periodTotal, detail: 'From lantern operations API' },
          { metric: 'Period ON', value: periodOn, detail: `${formatPercent(periodOn, periodTotal)} active ratio` },
          { metric: 'Period OFF', value: periodExclusiveOff, detail: `${formatPercent(periodExclusiveOff, periodTotal)} confirmed normal off` },
          { metric: 'Expected ON but OFF', value: periodExpectedOff, detail: `${formatPercent(periodExpectedOff, periodTotal)} current snapshot` },
          { metric: 'Critical', value: periodCritical, detail: `${formatPercent(periodCritical, periodTotal)} severe electrical issue` },
          { metric: 'Lantern Fault', value: periodFault, detail: `${formatPercent(periodFault, periodTotal)} confirmed lantern fault` },
          { metric: 'Supply Fault', value: periodSupplyFault, detail: `${formatPercent(periodSupplyFault, periodTotal)} classified supply anomaly` },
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
          { key: 'activeRule', label: 'Active Rule' },
          { key: 'candidateRule', label: 'Candidate Rule' },
          { key: 'lifecycle', label: 'Rule Lifecycle' },
          { key: 'fault', label: 'Backend Fault' },
          { key: 'domain', label: 'Fault Domain' },
          { key: 'severity', label: 'Severity' },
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
          activeRule: point.active_rule_id || '',
          candidateRule: point.candidate_rule_id || '',
          lifecycle: point.lifecycle_status || '',
          fault: point.fault_code || '',
          domain: point.fault_domain || '',
          severity: point.severity || '',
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
        { key: 'dayBurner', label: 'Day Burner' },
        { key: 'assetFault', label: 'Asset Event' },
        { key: 'totalFault', label: 'Total Fault' },
        { key: 'noData', label: 'No Data' },
        { key: 'uptime', label: 'Telemetry Reporting Rate %' },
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
          dayBurner: row.day_burner,
          assetFault: row.asset_fault,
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
      // The Live Map's four sections for this night (nightDimensions).
      ...(nightDimensions ? [
        ['Operating state: ON (lit at some reading)', dimension('operating', 'ON')],
        ['Operating state: OFF (reported, never lit)', dimension('operating', 'OFF')],
        ['Operating state: UNKNOWN / OFFLINE (no reading all night)', dimension('operating', 'UNKNOWN')],
        ['Device faults: Lantern fault', dimension('device', 'LANTERN')],
        ['Device faults: Node fault', dimension('device', 'NODE')],
        ['Site issues: Group power loss / Blackout (groups)', nightBlackoutGroupCount],
        ['Site issues: Group power loss / Blackout (lanterns)', nightGroupPowerLossLanterns],
        ['Site issues: Individual supply loss', dimension('site', 'POWER_LOSS')],
        ['Site issues: Late power ON', dimension('site', 'LATE_POWER_ON')],
        ['Site issues: Late power ON (streets)', nightLatePowerStreets],
        ['Site issues: Under-voltage (below 206 V)', nightUnderVoltage],
        ['Site issues: Over-voltage (above 260 V)', nightOverVoltage],
        ['Asset conditions: Project / Construction', dimension('lifecycle', 'PROJECT')],
        ['Asset conditions: Accident pole', dimension('lifecycle', 'ACCIDENT')],
        ['Asset conditions: Decommissioned', dimension('lifecycle', 'DECOMMISSIONED')],
      ] : []),
      ['Normal', nightOutcomeCounts.normal],
      ['Warning', nightOutcomeCounts.warning],
      ['Critical / Power Loss', nightCriticalCount],
      ['Blackout groups', nightBlackoutGroupList.length],
      ['Supply Fault', nightOutcomeCounts.supplyFault],
      ['Sensor Fault', nightOutcomeCounts.sensorFault],
      ['Node Fault', nightOutcomeCounts.nodeFault],
      ['Day Burner', nightOutcomeCounts.dayBurner],
      ['Lantern Fault', nightOutcomeCounts.lanternFault],
      ['Asset Event', nightOutcomeCounts.assetFault],
      ['Pending Confirmation', nightOutcomeCounts.pending],
      ['Incomplete Telemetry', nightOutcomeCounts.incompleteTelemetry],
      ['No Data', nightOutcomeCounts.noData],
      ['Classification Authority', nightClassificationAuthority],
      ['Operational Uptime %', nightSummary.operational_uptime_pct ?? nightSummary.uptime_pct],
      ['E1/ZCD Minutes Excluded', state.nightFaultAudit?.zcdMinutes],
      ['Operation Compliance %', nightSummary.operation_compliance_pct],
      ['Heartbeat Reporting %', nightSummary.heartbeat_reporting_rate_pct],
      ['Late ON', turnOnAnalysis.late_on],
      ['Late ON %', turnOnAnalysis.late_on_pct],
      ['Early OFF (05:00-07:00)', turnOnAnalysis.early_off],
      ['Early OFF %', turnOnAnalysis.early_off_pct],
      ['Early OFF power-cut events', turnOnAnalysis.early_off_event_count],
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
      ['Critical / Power Loss', nightCriticalCount],
      ['Blackout groups', nightBlackoutGroupList.length],
      ['Supply Fault', nightOutcomeCounts.supplyFault],
      ['Sensor Fault', nightOutcomeCounts.sensorFault],
      ['Node Fault', nightOutcomeCounts.nodeFault],
      ['Day Burner', nightOutcomeCounts.dayBurner],
      ['Lantern Fault', nightOutcomeCounts.lanternFault],
      ['Asset Event', nightOutcomeCounts.assetFault],
      ['Pending Confirmation', nightOutcomeCounts.pending],
      ['Incomplete Telemetry', nightOutcomeCounts.incompleteTelemetry],
      ['No Data', nightOutcomeCounts.noData],
    ].map(([outcome, count]) => ({
      outcome,
      count: number(count),
      percentage: formatPercent(count, nightOutcomeCounts.total),
    }));

    const switchOnSummaryRows = [
      [switchOnTiming.onTimeLabel, turnOnAnalysis.on_time, turnOnAnalysis.on_time_pct],
      [switchOnTiming.lateOnLabel, turnOnAnalysis.late_on, turnOnAnalysis.late_on_pct],
      ['Early OFF 05:00-07:00', turnOnAnalysis.early_off, turnOnAnalysis.early_off_pct],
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
        earlyOff: row.early_off_status === 'early_off' ? 'EARLY OFF' : '—',
        earlyOffAt: row.early_off_at ? formatMalaysiaTime(row.early_off_at) : '--',
        powerCutEvents: row.early_off_event_count ?? 0,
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
        classificationAuthority: row.classificationAuthority,
        ruleId: row.ruleId || '—',
        ruleLabel: row.ruleId ? row.ruleLabel : 'Legacy nightly rule',
        lifecycle: row.lifecycle || '—',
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
          // operational_uptime_pct and reporting_availability_pct come back equal
          // in every row, so exporting both shipped one number under two headings.
          { key: 'operational_uptime_pct', label: 'Coverage of Night %' },
          { key: 'lit_uptime_pct', label: 'Lit When Seen %' },
          { key: 'silent_lantern_pct', label: 'Silent Lanterns %' },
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
          { key: 'operational_uptime_pct', label: 'Coverage of Night %' },
          { key: 'lit_uptime_pct', label: 'Lit When Seen %' },
          { key: 'silent_lantern_pct', label: 'Silent Lanterns %' },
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
          { key: 'classificationAuthority', label: 'Classification Authority' },
          { key: 'ruleId', label: 'Rule ID' },
          { key: 'ruleLabel', label: 'Rule' },
          { key: 'lifecycle', label: 'Lifecycle' },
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
      <div className="h-full overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
        <LoadingState message="Loading backend analytics..." />
      </div>
    );
  }

  if (state.error) {
    return (
      <div className="h-full overflow-y-auto bg-slate-50 p-6 dark:bg-slate-950">
        <ErrorState message={state.error} onRetry={() => statisticsQuery.refetch()} />
      </div>
    );
  }

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 sm:p-5 dark:bg-slate-950 dark:text-slate-100">
      <div className={`grid gap-5 transition-[grid-template-columns] duration-300 ${showSidebar ? 'xl:grid-cols-[340px_minmax(0,1fr)]' : 'xl:grid-cols-[56px_minmax(0,1fr)]'}`}>
        <ParliamentSidebar
          filteredParliamentOptions={filteredParliamentOptions}
          searchQuery={searchQuery}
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
            nightDate={nightDate}
            nightTotal={nightTotal}
            pendingNote={pendingNote}
            period={period}
            periodTotal={periodTotal}
            periods={PERIODS}
            pickNight={pickNight}
            refetch={() => statisticsQuery.refetch()}
            setPeriod={choosePeriod}
          />

          <NightSectionIndicator
            activeSection={activeNightSection}
            sections={reportSections}
            visible={showNightSectionIndicator}
          />

          {isToday && (
            <LiveLanternStateSection
              liveMetrics={liveMetrics}
              livePieData={livePieData}
              incidents={state.overview.incidents}
              displayScope={displayScope}
              selectedParliament={selectedParliament}
            />
          )}

          {isNight && (
            <Section
              id="period-operation"
              title={`${shownNightTitle} Operation Review`}
              subtitle={`${displayScope}${state.nightSummary.operation_date ? ` · ${nightRangeLabel(String(state.nightSummary.operation_date).slice(0, 10))}` : ''}: night compliance, warnings, and heartbeat reporting`}
              icon={Moon}
            >
              {(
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
                      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
                        <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Night outcome</div>
                        <div className="text-xs font-semibold text-slate-500">{formatNumber(nightTotal)} lanterns reviewed</div>
                        <div className={`mt-2 inline-flex rounded-full border px-2.5 py-1 text-[10px] font-black uppercase tracking-[0.12em] ${legacyClassifiedCount === 0 && v2ClassifiedCount > 0
                          ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                          : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                        }`}>
                          Classification: {nightClassificationAuthority}
                        </div>
                        {nightDimensions ? (
                          <div className="mt-2 text-[11px] font-semibold text-slate-400">
                            Counted the way the Live Map counts. Operating state: ON = lit (15 W or more) at some reading of the night, OFF = reported but never lit, UNKNOWN = no reading all night. Device faults: a lamp that stayed dark although its controller switched it on is a Lantern fault; a lamp its controller held off, a light that would not switch off, and a controller&apos;s own sensor or clock problems are Node faults. Site issues are one per lantern, in this order: group power loss (counted by blackout group), individual supply loss, late power ON (the supply came after the lantern&apos;s own timetable switch-on), then voltage outside 206-260 V. A lantern under an open field report is counted under Asset conditions and raises no fault.
                          </div>
                        ) : (
                        <div className="mt-2 text-[11px] font-semibold text-slate-400">
                          No Data = zero heartbeat. Incomplete Telemetry = heartbeat received but required V2 fields were missing. Unclassified Telemetry = the fields arrived but no rule matched them — the opposite problem, and not a lantern condition. {WARNING_RULE_LABEL} is the only non-fault rule outcome; it used to be summed with Unclassified under one &ldquo;Warnings&rdquo; figure. A fault is accepted on its first valid reading and cleared by one normal reading; Lantern Fault is raised below 15 W and cleared only above 20 W. Pending identifies records kept from an earlier confirmation policy.
                        </div>
                        )}
                        {/* The four Live Map sections need the full width; the
                            old outcome cards sat beside the donut. */}
                        <div className={`mt-3 grid items-center gap-4 ${nightDimensions ? '' : 'md:grid-cols-[230px_minmax(0,1fr)]'}`}>
                          <div className={`relative h-[230px] ${nightDimensions ? 'mx-auto w-[230px]' : ''}`}>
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
                              <div className="text-3xl font-black text-slate-900 dark:text-white">{formatNumber(nightTotal)}</div>
                              <div className="text-[10px] font-black uppercase tracking-[0.18em] text-slate-500">reviewed</div>
                            </div>
                          </div>
                          <div className="grid gap-2.5 sm:grid-cols-2">
                            {nightOverviewGroups.map((group) => {
                              const groupTotal = group.items.reduce((sum, it) => sum + it.value, 0);
                              return (
                                <div
                                  key={group.key}
                                  className={`rounded-lg border p-2.5 shadow-sm ${group.accentColor}`}
                                >
                                  <div className="mb-2 flex items-center justify-between gap-2">
                                    <span className={`text-[11px] font-black uppercase tracking-wider ${group.headerColor}`}>
                                      {group.title}
                                    </span>
                                    <span className={`inline-flex items-center rounded-full border px-2 py-0.5 text-[10px] font-black ${group.badgeColor}`}>
                                      {group.badgeText ?? `${formatNumber(groupTotal)} · ${formatPercent(groupTotal, nightTotal)}`}
                                    </span>
                                  </div>
                                  <div className="space-y-1.5">
                                    {group.items.length === 0 && group.emptyText && (
                                      <div className="rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 text-xs font-bold text-slate-500 dark:border-slate-800/80 dark:bg-slate-950/60">
                                        {group.emptyText}
                                      </div>
                                    )}
                                    {group.items.map((item) => (
                                      <div
                                        key={item.key ?? item.name}
                                        title={item.hint ? `${item.name}: ${item.hint}` : undefined}
                                        className="flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-2.5 py-1.5 transition hover:bg-slate-100 dark:border-slate-800/80 dark:bg-slate-950/60 dark:hover:bg-slate-950/80"
                                      >
                                        <span className="flex min-w-0 items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300">
                                          <span className="h-2 w-2 shrink-0 rounded-full" style={{ backgroundColor: item.fill }} />
                                          <span className="truncate" title={item.hint ? undefined : item.name}>{item.name}</span>
                                        </span>
                                        <div className="text-right">
                                          <span className="text-sm font-black text-slate-900 dark:text-white">{formatNumber(item.value)}</span>
                                          <span className="ml-1.5 text-[10px] font-semibold text-slate-500">{item.detail ?? `(${formatPercent(item.value, nightTotal)})`}</span>
                                        </div>
                                      </div>
                                    ))}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        </div>
                      </div>

                      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-900/50">
                        <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Performance pulse</div>
                        <div className="text-xs font-semibold text-slate-500">Three rates that describe {shownNightPhrase} at a glance</div>
                        <div className="mt-4 grid gap-2">
                          {/* Was "Operational uptime", reading nightUptime --
                              operational_uptime_pct, which the backend returns equal to
                              heartbeat_reporting_rate_pct. It therefore showed the same
                              number as the "Heartbeat reporting" gauge two rows down,
                              under a name that promised lit time. Lit-when-seen is the
                              genuinely third rate, so "three rates" is now true. */}
                          <PerformanceGauge
                            label="Lit when seen"
                            value={nightFleetLitPct == null ? 0 : nightFleetLitPct}
                            color="#a78bfa"
                            caption={nightFleetLitPct == null
                              ? `No telemetry arrived ${shownNightPhrase}`
                              : `Of the ${formatNumber(nightFleetCoveragePct, 0)}% of the night telemetry covered`}
                          />
                          <PerformanceGauge label="Operation compliance" value={nightCompliance} color="#34d399" caption={`${formatNumber(nightSummary.normal)} lanterns completed normally`} />
                          <PerformanceGauge label="Heartbeat reporting" value={nightHeartbeat} color="#38bdf8" caption={`${formatNumber(nightSummary.missing_heartbeat)} heartbeat reports missing`} />
                        </div>
                      </div>
                    </div>

                    <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                      <StatCard
                        icon={Clock3}
                        label="Late On"
                        value={formatNumber(turnOnAnalysis.late_on)}
                        detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% ${switchOnTiming.lateDetail}`}
                        tone="amber"
                      />
                      <StatCard
                        icon={PowerOff}
                        label="Early Off"
                        value={formatNumber(turnOnAnalysis.early_off)}
                        // A lantern counts when its power cut began 05:00-07:00. One
                        // already out before 05:00 belongs to the night, not here.
                        detail={`${number(turnOnAnalysis.early_off) === 1 ? 'lantern' : 'lanterns'} lost power between 05:00 and 07:00, before the morning switch-off`}
                        tone="rose"
                      />
                      <StatCard icon={ShieldCheck} label="SLA" value={`${formatNumber(nightSummary.sla_performance_pct, 1)}%`} detail={nightSummary.sla_status === 'met' ? 'target met' : 'target missed'} tone={nightSummary.sla_status === 'met' ? 'emerald' : 'rose'} />
                      <StatCard icon={BatteryCharging} label="Night Energy" value={`${formatNumber(nightSummary.total_night_kwh, 3)} kWh`} detail={`${formatNumber(nightSummary.missing_kwh_report)} reports missing`} tone="cyan" />
                      <StatCard icon={BatteryCharging} label="Accumulator" value={`${formatNumber(nightSummary.consumption_accumulator_kwh, 3)} kWh`} detail={`${formatNumber(nightSummary.avg_consumption_accumulator_kwh, 3)} average`} tone="violet" />
                    </div>

                    <NightBlackoutGroups groups={asArray(state.nightSummary.blackout_groups)} color={STATUS_COLORS.blackout} />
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

                      <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
                        <StatCard icon={CheckCircle2} label={switchOnTiming.onTimeLabel} value={formatNumber(turnOnAnalysis.on_time)} detail={`${formatNumber(turnOnAnalysis.on_time_pct, 1)}% on within expected window`} tone="emerald" />
                        <StatCard icon={Clock3} label={switchOnTiming.lateOnLabel} value={formatNumber(turnOnAnalysis.late_on)} detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% switched on late`} tone="amber" />
                        <StatCard icon={PowerOff} label="Early OFF 05:00-07:00" value={formatNumber(turnOnAnalysis.early_off)} detail={`${number(turnOnAnalysis.early_off) === 1 ? 'lantern' : 'lanterns'} without power before the 07:00 switch-off`} tone="rose" />
                        <StatCard icon={Moon} label={switchOnTiming.neverOnLabel} value={formatNumber(turnOnAnalysis.never_on)} detail={`${formatNumber(turnOnAnalysis.never_on_pct, 1)}% remained off`} tone="rose" />
                        <StatCard icon={ShieldCheck} label={switchOnTiming.onByCutoffLabel} value={`${formatNumber(onByCutoffPct, 1)}%`} detail={`${formatNumber(onByCutoffCount)} of ${formatNumber(turnOnAnalysis.total_lanterns)} lanterns`} tone="cyan" />
                      </div>

                      <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,0.9fr)_minmax(620px,1.1fr)]">
                        <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/45 p-3">
                          <div className="mb-3 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">Hourly first ON distribution</div>
                          <div className="space-y-2">
                            {/* One bar per hour, one colour: how many lanterns switched on in it.
                                Lengths are relative to the busiest hour. */}
                            {turnOnTimelineByHour.map((bucket) => (
                              <div key={bucket.label}>
                                <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-bold">
                                  <span className="text-slate-600 dark:text-slate-300">{bucket.label}</span>
                                  <span className="text-slate-500">
                                    {formatNumber(bucket.lanterns)} {bucket.lanterns === 1 ? 'lantern' : 'lanterns'}
                                  </span>
                                </div>
                                <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                                  <div
                                    className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                                    style={{ width: `${bucket.lanterns ? Math.max(2, (bucket.lanterns / turnOnBusiestHour) * 100) : 0}%` }}
                                  />
                                </div>
                              </div>
                            ))}
                          </div>
                        </div>

                        <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/45">
                          <div className="border-b border-slate-200 dark:border-slate-800 px-3 py-3">
                            <div className="text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">Lanterns with a switch-on problem</div>
                            <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              {formatNumber(switchOnProblemLanterns.length)} {switchOnProblemLanterns.length === 1 ? 'lantern' : 'lanterns'} switched on late, stayed off all night, or lost power between 05:00 and 07:00
                            </div>
                          </div>
                          <div className="custom-scrollbar max-h-[330px] overflow-auto">
                            <table className="w-full min-w-[920px] text-xs">
                              <thead className="sticky top-0 z-10 bg-slate-100 dark:bg-slate-900 text-[9px] font-black uppercase tracking-wide text-slate-500">
                                <tr>
                                  <th className="px-3 py-2 text-left">Lantern</th>
                                  <th className="px-3 py-2 text-left">Jalan</th>
                                  <th className="px-3 py-2 text-left">Expected ON</th>
                                  <th className="px-3 py-2 text-left">Problem</th>
                                  <th className="px-3 py-2 text-left">First ON</th>
                                  <th className="px-3 py-2 text-right">Delay</th>
                                  <th className="px-3 py-2 text-left">Early OFF</th>
                                  <th className="px-3 py-2 text-right">Events</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-200 dark:divide-slate-800">
                                {switchOnProblemLanterns.length ? switchOnProblemLanterns.slice(0, 250).map((row) => (
                                  <tr key={`${row.eui64}-${row.lantern_id}`} className="hover:bg-slate-100 dark:hover:bg-white/[0.03]">
                                    <td className="px-3 py-2.5">
                                      <div className="font-black text-slate-900 dark:text-white">{row.lantern_id || row.eui64}</div>
                                      <div className="font-mono text-[9px] text-slate-500 dark:text-slate-600">{row.eui64}</div>
                                    </td>
                                    <td className="px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-400">{row.group_id || 'Unassigned'}</td>
                                    <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">{getRowExpectedOnLabel(row)}</td>
                                    <td className="px-3 py-2.5">
                                      <div className="flex flex-wrap gap-1">
                                        {switchOnProblems(row).map((problem) => (
                                          <GlowingBadge key={problem} status={SWITCH_ON_PROBLEM_BADGES[problem].status} className={SWITCH_ON_PROBLEM_BADGES[problem].className}>
                                            {SWITCH_ON_PROBLEM_BADGES[problem].label}
                                          </GlowingBadge>
                                        ))}
                                      </div>
                                    </td>
                                    <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">{row.first_on_at ? formatMalaysiaTime(row.first_on_at) : '--'}</td>
                                    <td className="px-3 py-2.5 text-right font-bold text-slate-500 dark:text-slate-400">{row.turn_on_delay_minutes == null ? '--' : `${formatNumber(row.turn_on_delay_minutes, 1)} min`}</td>
                                    <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">
                                      {row.early_off_at
                                        ? `${isStandingEarlyOff(row) ? 'Out since ' : ''}${formatMalaysiaTime(row.early_off_at)}`
                                        : '--'}
                                    </td>
                                    <td className="px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-300">{row.early_off_event_count ? formatNumber(row.early_off_event_count) : '--'}</td>
                                  </tr>
                                )) : (
                                  <tr><td colSpan={8} className="px-3 py-8 text-center font-semibold text-slate-500">
                                    {turnOnLanterns.length
                                      ? 'No lantern switched on late, stayed off all night or lost power early.'
                                      : 'No stored switch-on or early-off analysis is available.'}
                                  </td></tr>
                                )}
                                {switchOnProblemLanterns.length > 250 && (
                                  <tr><td colSpan={8} className="px-3 py-4 text-center text-xs font-semibold text-slate-500">Showing first 250 of {formatNumber(switchOnProblemLanterns.length)} lanterns. Export to view all.</td></tr>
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
                    title={nightDate ? `How the ${shownNightTitle} Went` : 'How Last Night Went'}
                    subtitle="Of all the lanterns in each area, how many worked properly all night — and which roads to look at first."
                    icon={BarChart3}
                    active={activeNightSection === 'night-performance'}
                  >
                    <NightOutcomeByParliament
                      rows={nightOutcomes.rows}
                      fleet={nightOutcomes.fleet}
                      roads={nightRoadOutcomes}
                      coveragePct={nightFleetCoveragePct}
                      nightPhrase={shownNightPhrase}
                    />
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
                          <div className="text-sm font-black text-slate-900 dark:text-white">{shownNightTitle} Lantern Classification</div>
                          <div className="mt-1 text-xs font-semibold text-slate-500">
                            V2 rows use the persisted backend rule and lifecycle exactly. Older rows without V2 authority remain labelled as legacy and are never presented as a V2 result.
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
                            <option value="WARNING">{WARNING_RULE_LABEL}</option>
                            <option value="CRITICAL">Critical / Power Loss</option>
                            <option value="BLACKOUT">Blackout</option>
                            <option value="SUPPLY_FAULT">Supply Fault</option>
                            <option value="SENSOR_FAULT">Sensor Fault</option>
                            <option value="NODE_FAULT">Node Fault</option>
                            <option value="DAY_BURNER">Day Burner</option>
                            <option value="FAULT">Fault</option>
                            <option value="ASSET_FAULT">Asset Event</option>
                            <option value="PENDING">Pending Confirmation</option>
                            <option value="INCOMPLETE_TELEMETRY">Incomplete Telemetry</option>
                            <option value="UNCLASSIFIED">Unclassified Telemetry</option>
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
                        <span className="rounded bg-red-500/10 px-2.5 py-1.5 text-red-700 dark:text-red-300">Critical {formatNumber(nightClassificationBadgeCounts.CRITICAL)}</span>
                        <span className="rounded bg-violet-500/10 px-2.5 py-1.5 text-violet-700 dark:text-violet-300">Blackout {formatNumber(nightClassificationBadgeCounts.BLACKOUT)}</span>
                        <span className="rounded bg-blue-500/10 px-2.5 py-1.5 text-blue-700 dark:text-blue-300">Supply Fault {formatNumber(nightClassificationBadgeCounts.SUPPLY_FAULT)}</span>
                        <span className="rounded bg-amber-500/10 px-2.5 py-1.5 text-amber-700 dark:text-amber-300">Sensor Fault {formatNumber(nightClassificationBadgeCounts.SENSOR_FAULT)}</span>
                        <span className="rounded bg-orange-500/10 px-2.5 py-1.5 text-orange-700 dark:text-orange-300">Node Fault {formatNumber(nightClassificationBadgeCounts.NODE_FAULT)}</span>
                        <span className="rounded bg-orange-500/10 px-2.5 py-1.5 text-orange-700 dark:text-orange-300">Day Burner {formatNumber(nightClassificationBadgeCounts.DAY_BURNER)}</span>
                        <span className="rounded bg-rose-500/10 px-2.5 py-1.5 text-rose-700 dark:text-rose-300">Lantern Fault {formatNumber(nightClassificationBadgeCounts.FAULT)}</span>
                        <span className="rounded bg-pink-500/10 px-2.5 py-1.5 text-pink-700 dark:text-pink-300">Asset Event {formatNumber(nightClassificationBadgeCounts.ASSET_FAULT)}</span>
                        <span className="rounded bg-yellow-500/10 px-2.5 py-1.5 text-yellow-700 dark:text-yellow-300" title="Records kept from an earlier confirmation policy. A fault is now accepted on its first valid reading.">Legacy Pending {formatNumber(nightClassificationBadgeCounts.PENDING)}</span>
                        <span className="rounded bg-violet-500/10 px-2.5 py-1.5 text-violet-700 dark:text-violet-300" title="Heartbeat received, but required V2 electrical fields were missing or invalid.">Incomplete Telemetry {formatNumber(nightClassificationBadgeCounts.INCOMPLETE_TELEMETRY)}</span>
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
                                        : row.outcome === 'DAY_BURNER'
                                          ? 'bg-orange-500/15 text-orange-700 dark:text-orange-300'
                                          : row.outcome === 'BLACKOUT'
                                            ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                            : row.outcome === 'ASSET_FAULT'
                                              ? 'bg-pink-500/15 text-pink-700 dark:text-pink-300'
                                        : row.outcome === 'FAULT'
                                          ? 'bg-rose-500/15 text-rose-700 dark:text-rose-300'
                                          : row.outcome === 'WARNING'
                                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300'
                                            : row.outcome === 'INCOMPLETE_TELEMETRY'
                                              ? 'bg-violet-500/15 text-violet-700 dark:text-violet-300'
                                            : row.outcome === 'UNCLASSIFIED'
                                              ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                                            : row.outcome === 'NO_DATA'
                                              ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                                              : 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    }`}>
                                    {row.outcome === 'NO_DATA' ? 'NO DATA' : row.outcome.replace(/_/g, ' ')}
                                  </GlowingBadge>
                                  <div className="mt-1 text-[10px] font-bold text-slate-500">
                                    {row.ruleId
                                      ? `${row.ruleId} · ${row.ruleLabel}`
                                      : row.outcome === 'INCOMPLETE_TELEMETRY'
                                        ? 'V2 held · required telemetry missing'
                                        : row.outcome === 'UNCLASSIFIED'
                                          ? 'V2 ran · no rule matched the readings'
                                          : 'No confirmed V2 rule'}
                                  </div>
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

                  {nightHistoryLoading ? (
                    <div className="grid gap-4 xl:grid-cols-2" aria-busy="true" aria-live="polite">
                      <span className="sr-only">Loading {historicalNightDays}-day night history…</span>
                      {NIGHT_HISTORY_CHART_TITLES.map((chartTitle, index) => (
                        <div
                          key={chartTitle}
                          className={`rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 ${index === 0 ? 'xl:col-span-2' : ''}`}
                        >
                          <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">{chartTitle}</div>
                          <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-950/40">
                            <div className="flex items-center gap-2.5 text-xs font-bold text-slate-500 dark:text-slate-400">
                              <span
                                className="h-4 w-4 animate-spin rounded-full border-2 border-slate-300 border-t-cyan-500 dark:border-slate-700 dark:border-t-cyan-400"
                                aria-hidden="true"
                              />
                              Loading {historicalNightDays} nights…
                            </div>
                          </div>
                        </div>
                      ))}
                    </div>
                  ) : (
                  <div className="grid gap-4 xl:grid-cols-2">
                    <GlowingCard glowColor="56 189 248" className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 xl:col-span-2">
                      <div className="mb-3">
                        <div className="text-sm font-black text-slate-900 dark:text-white">Night Outcome Timeline</div>
                        <div className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                          Dates are the night-ending morning in MYT
                          {latestHistoricalNightDate && latestHistoricalNightStartDate
                            ? ` · ${formatDate(latestHistoricalNightDate)} covers ${formatDate(latestHistoricalNightStartDate)} 19:00 → ${formatDate(latestHistoricalNightDate)} 07:00`
                            : ''}
                        </div>
                        {missingHistoricalNightDates.length > 0 && (
                          <div className="mt-2 rounded-md border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                            Missing stored nightly aggregate: {missingHistoricalNightDates.map(formatDate).join(', ')}
                          </div>
                        )}
                      </div>
                      <div className="h-[340px]">
                        <ResponsiveContainer width="100%" height="100%">
                          <LineChart data={nightTrend}>
                            <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                            <XAxis dataKey="date" tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <YAxis tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                            {missingHistoricalNightDates.map((date) => (
                              <ReferenceLine
                                key={date}
                                x={date}
                                stroke="#f59e0b"
                                strokeDasharray="4 4"
                                label={{ value: 'Missing', fill: '#f59e0b', fontSize: 9, position: 'insideTop' }}
                              />
                            ))}
                            <Line type="monotone" dataKey="normal" name="Normal" stroke="#10b981" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="warning" name="Warning" stroke="#f59e0b" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="critical" name="Critical Fault" stroke="#dc2626" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="lantern_fault" name="Lantern Fault" stroke="#f43f5e" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="supply_fault" name="Supply Fault" stroke="#f97316" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="node_fault" name="Node Fault" stroke="#ea580c" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="sensor_fault" name="Sensor Fault" stroke="#eab308" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="day_burner" name="Day Burner" stroke="#fb7185" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="asset_fault" name="Asset Event" stroke="#f472b6" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                            <Line type="monotone" dataKey="no_data" name="No Data" stroke="#94a3b8" strokeWidth={2} dot={{ r: 2, strokeWidth: 1 }} />
                          </LineChart>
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
                      <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">Daily Telemetry Reporting Rate</div>
                      {/* This series is operational_uptime_pct / uptime_pct, which the
                          backend returns equal to heartbeat_reporting_rate_pct. It has
                          never been lit time, so it is no longer titled as though it
                          were, and the bare 95% line no longer implies an uptime SLA. */}
                      <div className="mb-3 text-xs font-semibold text-slate-500">Share of lanterns that reported telemetry each night. Not a lit rate.</div>
                      {hasHistoricalUptime ? (
                        <div className="h-[300px]">
                          <ResponsiveContainer width="100%" height="100%">
                            <LineChart data={nightTrend}>
                              <CartesianGrid stroke="#cbd5e1" className="stroke-slate-200 dark:stroke-slate-800" strokeDasharray="3 6" vertical={false} />
                              <XAxis dataKey="label" minTickGap={period === '30days' ? 24 : 8} tick={{ fill: '#64748b', fontSize: 10 }} axisLine={false} tickLine={false} />
                              <YAxis domain={[0, 100]} tickFormatter={(value) => `${value}%`} tick={{ fill: '#64748b', fontSize: 11 }} axisLine={false} tickLine={false} />
                              <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                              <ReferenceLine y={95} stroke="#f59e0b" strokeDasharray="5 5" />
                              <Line type="monotone" dataKey="uptime" name="Reporting rate %" stroke="#34d399" strokeWidth={3} connectNulls={false} dot={{ r: 3, fill: '#34d399' }} activeDot={{ r: 5 }} />
                            </LineChart>
                          </ResponsiveContainer>
                        </div>
                      ) : (
                        <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/40 px-4 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
                          No daily reporting history was returned for this period.
                        </div>
                      )}
                    </GlowingCard>
                  </div>
                  )}

                </Section>
              )}

              {isHistoricalNightPeriod && (
                <RecurringHotspotsSection
                  persistence={state.faultPersistence}
                  loading={state.faultPersistenceLoading}
                  failed={state.faultPersistenceFailed}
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
                              <Bar dataKey="day_burner" name="Day Burner" stackId="health" fill="#fb7185" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="asset" name="Asset Event" stackId="health" fill="#f472b6" radius={[0, 0, 0, 0]} />
                              <Bar dataKey="blackout" name="Blackout" stackId="health" fill="#dc2626" radius={[0, 6, 6, 0]} />
                            </BarChart>
                          </ResponsiveContainer>
                        </div>
                      </GlowingCard>
                    </div>
                  ) : (
                    <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/55 dark:text-slate-400">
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
