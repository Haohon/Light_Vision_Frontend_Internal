import NightOverviewSection from '../features/statistics/components/NightOverviewSection';
import NightHistorySection from '../features/statistics/components/NightHistorySection';
import NightLanternsSection from '../features/statistics/components/NightLanternsSection';
import NightSwitchOnSection from '../features/statistics/components/NightSwitchOnSection';
import NightGlanceTab from '../features/statistics/components/NightGlanceTab';
import { useEffect, useMemo, useState } from 'react';
import '../features/statistics/statisticsLight.css';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Line,
  LineChart,
  ReferenceLine,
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
import StatisticsHeader from '../features/statistics/components/StatisticsHeader';
import ParliamentSidebar from '../features/statistics/components/ParliamentSidebar';
import RecurringHotspotsSection from '../features/statistics/components/RecurringHotspotsSection';
import LiveLanternStateSection from '../features/statistics/components/LiveLanternStateSection';
import ParliamentSectionsChart from '../features/statistics/components/ParliamentSectionsChart';
import {
  exportLastNightWorkbook,
  exportNightHistoryWorkbook,
  exportTodayWorkbook,
} from '../features/statistics/statisticsExports';
import { buildNightLanternClassifications } from '../features/statistics/nightLanternClassifications';
import NightSectionsTimeline from '../features/statistics/components/NightSectionsTimeline';
import { nightSectionValues } from '../features/statistics/liveAreaSections';
import NightOutcomeByParliament from '../features/statistics/components/NightOutcomeByParliament';
import NightBlackoutGroups from '../features/statistics/components/NightBlackoutGroups';
import NightOverview, {
  LoadingPanel,
  Shimmer,
  TableLoadingRows,
} from '../features/statistics/components/NightOverview';
import {
  CustomTooltip,
  NightReportSection,
  NightSectionIndicator,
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
import {
  buildParliamentNightOutcomes,
  buildRoadNightOutcomes,
  combineParliamentUptimeRows,
  getPossibleMinutesPerLantern,
  hasEvidenceBasedUptime,
} from '../utils/parliamentUptime';
import ErrorState from './common/ErrorState';
import GlowingCard from './common/GlowingCard';
import GlowingBadge from './common/GlowingBadge';
import LoadingState from './common/LoadingState';
import {
  CHART_TOOLTIP_CURSOR,
  NIGHT_HISTORY_CHART_TITLES,
  NIGHT_OPERATING_COLORS,
  PERIODS,
  STATUS_COLORS,
  STATUS_LABELS,
  SWITCH_ON_PROBLEM_BADGES,
} from '../features/statistics/statisticsConstants';
import { ResponsiveContainer } from '../features/statistics/components/StatisticsResponsiveContainer';
import {
  addDaysToDateKey,
  buildContinuousNightRows,
  buildPeriodParams,
  dateKeyFromValue,
  emptyOverview,
  firstPresent,
  normalizeName,
  normalizeOverview,
  titleize,
} from '../features/statistics/statisticsNormalize';
import {
  getRowExpectedOnLabel,
  getSwitchOnTimeline,
  getSwitchOnTiming,
} from '../features/statistics/switchOnTiming';
import {
  ANALYTICS_FAULT_TYPES,
  auditNightFaultCodes,
  NIGHT_DIMENSIONS_EXPLANATION,
  NIGHT_OUTCOME_EXPLANATION,
  NODE_DEGRADED_COLOR,
  WARNING_RULE_LABEL,
} from '../features/statistics/nightOutcome';
import {
  buildParliamentOptions,
  getPointParliament,
  summarizeLivePoints,
} from '../features/statistics/livePointSummary';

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
  // The Test tab shows last night as charts: it loads the Last Night tab's own
  // data (the hook is asked for the night), and only its own view is drawn.
  const isTest = period === 'test';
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
        {
          id: 'night-history',
          number: '01',
          label: `${historicalNightDays}-Day Nights`,
          icon: Moon,
        },
        { id: 'energy-by-parliament', number: '02', label: 'Energy', icon: BatteryCharging },
        { id: 'recurring-hotspots', number: '03', label: 'Broken Lights', icon: AlertTriangle },
      ];
    }
    return [];
  }, [historicalNightDays, isHistoricalNightPeriod, isNight, isToday]);
  const statisticsQuery = useStatisticsData({
    auditNightFaultCodes,
    buildPeriodParams,
    nightDate: isTest ? null : nightDate,
    normalizeOverview,
    period: isTest ? 'night' : period,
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
  const pendingNote =
    statisticsQuery.pending === 'area'
      ? `Loading ${areaLabel(selectedParliament)}… still showing ${areaLabel(statisticsQuery.shownScope)}`
      : statisticsQuery.pending === 'refresh'
        ? `Updating ${areaLabel(selectedParliament)}…`
        : statisticsQuery.pending === 'details'
          ? 'Loading energy and operations…'
          : null;
  const shownNightTitle = nightTitle(nightDate);
  const shownNightPhrase = nightDate ? 'that night' : 'last night';
  // The nights come on their own query, fetched ahead of the click and kept
  // in local storage (useStatisticsData): this is only ever the first visit.
  const nightHistoryLoading = statisticsQuery.nightTrendLoading;
  const nightHistoryError = statisticsQuery.nightTrendError;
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
        assetFault: optionalNumber(
          row.asset_fault ?? row.asset_faults ?? row.asset_event ?? row.asset_events,
        ),
        lanternFault: optionalNumber(
          row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.fault,
        ),
        noData: optionalNumber(row.no_data),
      };
    });
    setHistoricalNightMetrics(initialMetrics);

    return undefined;
  }, [isHistoricalNightPeriod, selectedParliament, state.nightTrend.rows]);

  useEffect(() => {
    if (!reportSections.length) return undefined;

    const sections = reportSections.map((item) => document.getElementById(item.id)).filter(Boolean);
    if (!sections.length) return undefined;

    let animationFrame = 0;
    const updateActiveSection = () => {
      animationFrame = 0;
      const readingLine = window.innerHeight * 0.36;
      const sectionAtReadingLine = sections.find((section) => {
        const rect = section.getBoundingClientRect();
        return rect.top <= readingLine && rect.bottom >= readingLine;
      });
      const closestSection =
        sectionAtReadingLine ||
        sections.reduce((closest, section) => {
          const rect = section.getBoundingClientRect();
          const distance = Math.abs((rect.top + rect.bottom) / 2 - readingLine);
          return !closest || distance < closest.distance ? { section, distance } : closest;
        }, null)?.section;

      if (closestSection?.id) {
        setActiveNightSection((current) =>
          current === closestSection.id ? current : closestSection.id,
        );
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
    () =>
      buildParliamentOptions(state.navigationOverview, selectedParliament ? {} : state.dashboard),
    [selectedParliament, state.dashboard, state.navigationOverview],
  );
  const selectedPoints = useMemo(() => {
    const selected = normalizeName(selectedParliament);
    return selected
      ? state.overview.points.filter(
          (point) => normalizeName(getPointParliament(point)) === selected,
        )
      : state.overview.points;
  }, [selectedParliament, state.overview.points]);

  const liveMetrics = useMemo(
    () => summarizeLivePoints(selectedPoints, state.overview.summary, state.overview.zones),
    [selectedPoints, state.overview.summary, state.overview.zones],
  );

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
  const periodCritical =
    number(operationsKpis.critical ?? dashboardKpis.critical) +
    number(
      operationsKpis.power_cut ?? dashboardKpis.power_cut_events ?? dashboardKpis.power_cut ?? 0,
    );
  const periodFault = number(
    operationsKpis.lantern_faults ??
      operationsKpis.lantern_faulty ??
      operationsKpis.faulty ??
      dashboardKpis.lantern_faults ??
      dashboardKpis.lantern_faulty ??
      dashboardKpis.faulty,
  );
  const periodNodeFault = number(operationsKpis.node_fault ?? dashboardKpis.node_fault);
  const periodSensorFault = number(operationsKpis.sensor_fault ?? dashboardKpis.sensor_fault);
  const periodSupplyFault = number(operationsKpis.supply_fault ?? dashboardKpis.supply_fault ?? 0);
  const periodExpectedOff = number(
    operationsKpis.expected_on_but_off ?? dashboardKpis.lantern_late_on,
  );
  const periodBlackout = isToday
    ? liveMetrics.blackout
    : number(
        operationsKpis.blackout_zone_count ??
          operationsKpis.blackout ??
          operationsKpis.lantern_blackout ??
          dashboardKpis.blackout_zone_count ??
          dashboardKpis.blackout_areas ??
          dashboardKpis.lantern_blackout,
      );
  const periodExclusiveOff = Math.max(
    0,
    periodTotal -
      periodOn -
      periodExpectedOff -
      periodCritical -
      periodFault -
      periodNodeFault -
      periodSensorFault -
      periodSupplyFault,
  );
  const livePieData = Object.entries(STATUS_LABELS)
    .filter(([key]) => key !== 'blackout')
    .map(([key, label]) => ({
      name: label,
      value: liveMetrics[key] || 0,
      fill: STATUS_COLORS[key],
    }))
    .filter((item) => item.value > 0);

  const energyByParliament = useMemo(
    () =>
      asArray(state.dashboard.energy_by_parlimen || state.dashboard.parliament_stats)
        .map((row) => ({
          name: row.parlimen || row.zone || 'Unknown',
          total: number(row.total),
          kwh: number(row.period_kwh ?? row.kwh),
          night_kwh: number(row.night_kwh),
          faults:
            number(row.critical) +
            number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.faulty) +
            number(row.node_fault) +
            number(row.sensor_fault) +
            number(row.power_cut_events) +
            number(row.lantern_blackout),
          missing: number(row.missing_reports),
        }))
        .sort((a, b) => b.kwh - a.kwh),
    [state.dashboard.energy_by_parlimen, state.dashboard.parliament_stats],
  );

  const operationRows = useMemo(() => asArray(state.operations.rows), [state.operations.rows]);
  // Parliament Health, in the Live map's sections (ParliamentSectionsChart).
  const healthAreaNames = useMemo(
    () =>
      selectedParliament
        ? [selectedParliament]
        : // "Unknown" (no area recorded) is not an area the Live map can open:
          // asked for it, the API answers with the whole city (10 Nov).
          parliamentOptions
            .filter((item) => number(item.total) > 0 && normalizeName(item.name) !== 'UNKNOWN')
            .map((item) => item.name),
    [parliamentOptions, selectedParliament],
  );
  const allNightWarnings = useMemo(
    () => asArray(state.nightWarnings.items),
    [state.nightWarnings.items],
  );
  const warningsByLantern = useMemo(
    () =>
      allNightWarnings.reduce((acc, warning) => {
        const identities = [warning.eui64, warning.node_id, warning.lantern_id]
          .filter(Boolean)
          .map((value) => String(value).trim().toLowerCase());
        identities.forEach((identity) => {
          if (!acc[identity]) acc[identity] = [];
          acc[identity].push(warning);
        });
        return acc;
      }, {}),
    [allNightWarnings],
  );
  const storedNightLanterns = useMemo(
    () => asArray(state.nightSummary.turn_on_analysis?.lanterns),
    [state.nightSummary.turn_on_analysis?.lanterns],
  );
  const classificationSources = useMemo(
    () =>
      storedNightLanterns.length
        ? storedNightLanterns
        : isNight || isHistoricalNightPeriod
          ? []
          : operationRows.length
            ? operationRows
            : selectedPoints,
    [storedNightLanterns, isNight, isHistoricalNightPeriod, operationRows, selectedPoints],
  );
  // Every lantern of the night classified (nightLanternClassifications.js).
  const nightLanternClassifications = useMemo(
    () =>
      buildNightLanternClassifications({
        classificationSources,
        warningsByLantern,
        nightFaultAudit: state.nightFaultAudit,
      }),
    [classificationSources, warningsByLantern, state.nightFaultAudit],
  );
  // Over every lantern of the night (38,212 city-wide): worked out once per
  // answer and filter, not on every render.
  const nightReportParliamentOptions = useMemo(
    () =>
      Array.from(
        new Set(nightLanternClassifications.map((row) => row.parlimen).filter(Boolean)),
      ).sort((a, b) => a.localeCompare(b)),
    [nightLanternClassifications],
  );
  const nightReportJalanOptions = useMemo(
    () =>
      Array.from(
        new Set(
          nightLanternClassifications
            .filter(
              (row) =>
                !nightReportParliament ||
                normalizeName(row.parlimen) === normalizeName(nightReportParliament),
            )
            .map((row) => row.group)
            .filter(Boolean),
        ),
      ).sort((a, b) => a.localeCompare(b)),
    [nightLanternClassifications, nightReportParliament],
  );
  const filteredNightLanternClassifications = useMemo(
    () =>
      nightLanternClassifications.filter((row) => {
        const query = nightLanternQuery.trim().toLowerCase();
        if (
          nightReportParliament &&
          normalizeName(row.parlimen) !== normalizeName(nightReportParliament)
        )
          return false;
        if (nightReportJalan && normalizeName(row.group) !== normalizeName(nightReportJalan))
          return false;
        if (nightReportOutcome && row.outcome !== nightReportOutcome) return false;
        if (!query) return true;
        return [row.lanternId, row.eui64, row.group, row.parlimen, row.outcome, ...row.types].some(
          (value) => String(value).toLowerCase().includes(query),
        );
      }),
    [
      nightLanternClassifications,
      nightLanternQuery,
      nightReportJalan,
      nightReportOutcome,
      nightReportParliament,
    ],
  );
  const classificationCounts = useMemo(
    () =>
      nightLanternClassifications.reduce(
        (acc, row) => {
          acc[row.outcome] = (acc[row.outcome] || 0) + 1;
          return acc;
        },
        {
          NORMAL: 0,
          WARNING: 0,
          NODE_DEGRADED: 0,
          CRITICAL: 0,
          BLACKOUT: 0,
          SUPPLY_FAULT: 0,
          SENSOR_FAULT: 0,
          NODE_FAULT: 0,
          DAY_BURNER: 0,
          FAULT: 0,
          ASSET_FAULT: 0,
          PENDING: 0,
          INCOMPLETE_TELEMETRY: 0,
          NO_DATA: 0,
        },
      ),
    [nightLanternClassifications],
  );
  const classificationTotal = Object.values(classificationCounts).reduce(
    (sum, value) => sum + number(value),
    0,
  );
  const v2ClassifiedCount = useMemo(
    () =>
      nightLanternClassifications.filter(
        (row) => row.classificationAuthority === 'streetlight_rule_engine_v2',
      ).length,
    [nightLanternClassifications],
  );
  const legacyClassifiedCount = Math.max(0, classificationTotal - v2ClassifiedCount);
  const nightClassificationAuthority =
    classificationTotal === 0
      ? 'No per-lantern classification records'
      : legacyClassifiedCount === 0
        ? 'Streetlight Rule Engine V2'
        : v2ClassifiedCount === 0
          ? 'Legacy nightly classifier'
          : `Mixed: V2 ${formatNumber(v2ClassifiedCount)} · legacy ${formatNumber(legacyClassifiedCount)}`;

  /*
   * Who classified the night. Read from the lantern rows when they are in;
   * before then (they load after the summary) from the summary's own record,
   * which said "No per-lantern classification records" for the first seconds.
   */
  const summaryAuthority = String(
    state.nightSummary.summary?.classification_authority || '',
  ).toLowerCase();
  const nightAuthority =
    classificationTotal > 0
      ? {
          label:
            legacyClassifiedCount === 0
              ? 'Classified by Rule Engine V2'
              : `Classification: ${nightClassificationAuthority}`,
          ok: legacyClassifiedCount === 0 && v2ClassifiedCount > 0,
        }
      : summaryAuthority === 'streetlight_rule_engine_v2'
        ? { label: 'Classified by Rule Engine V2', ok: true }
        : summaryAuthority
          ? { label: 'Classification: Legacy nightly classifier', ok: false }
          : null;

  const rawNightSummary =
    state.nightSummary.summary && typeof state.nightSummary.summary === 'object'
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
  const turnOnLanterns = useMemo(
    () => sortSwitchOnEvidence(storedNightLanterns),
    [storedNightLanterns],
  );
  // The evidence table shows only lanterns with a problem; the export keeps all.
  const switchOnProblemLanterns = useMemo(
    () => switchOnProblemRows(storedNightLanterns),
    [storedNightLanterns],
  );
  const onByCutoffCount = firstPresent(turnOnAnalysis.on_by_cutoff, turnOnAnalysis.on_by_04);
  const onByCutoffPct = firstPresent(turnOnAnalysis.on_by_cutoff_pct, turnOnAnalysis.on_by_04_pct);
  const nightParliamentUptime = asArray(state.nightSummary.uptime_by_parlimen);
  const nightJalanUptime = asArray(state.nightSummary.uptime_by_jalan);
  const summaryTotal = number(nightSummary.total_lanterns);
  const nightOutcomeCounts =
    classificationTotal > 0 && !hasLimitedNightDetails
      ? {
          total: summaryTotal || classificationTotal,
          normal: classificationCounts.NORMAL,
          warning: classificationCounts.WARNING,
          nodeDegraded: classificationCounts.NODE_DEGRADED,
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
          // An answer from before 27 Oct can still count "unclassified" nights
          // apart; they were normal nights (see getV2NightOutcome), so add them.
          normal: number(nightSummary.normal) + number(nightSummary.unclassified),
          // The API reports the split; `warning` remains the combined total for
          // older payloads, so fall back to it only when the split is absent.
          nodeDegraded: number(nightSummary.node_degraded),
          warning:
            nightSummary.under_voltage == null
              ? number(nightSummary.warning)
              : number(nightSummary.under_voltage),
          critical: number(nightSummary.critical) + number(nightSummary.power_cut),
          blackout: number(nightSummary.blackout),
          supplyFault: number(nightSummary.supply_fault ?? nightSummary.supply_faults),
          sensorFault: number(nightSummary.sensor_fault ?? nightSummary.sensor_faults),
          nodeFault: number(nightSummary.node_fault ?? nightSummary.node_faults),
          dayBurner: number(nightSummary.day_burner ?? nightSummary.day_burners),
          lanternFault: number(
            nightSummary.lantern_faults ??
              nightSummary.lantern_faulty ??
              nightSummary.lantern_fault ??
              nightSummary.fault,
          ),
          assetFault: number(nightSummary.asset_fault ?? nightSummary.asset_faults),
          pending: number(nightSummary.pending_confirmation ?? nightSummary.candidate),
          incompleteTelemetry: number(nightSummary.incomplete_telemetry),
          noData: number(nightSummary.no_data),
        };
  const nightClassificationBadgeCounts = {
    NORMAL: number(nightOutcomeCounts.normal),
    WARNING: number(nightOutcomeCounts.warning),
    NODE_DEGRADED: number(nightOutcomeCounts.nodeDegraded),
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
  const nightCriticalCount =
    number(nightOutcomeCounts.critical) + number(nightOutcomeCounts.blackout);
  const nightBlackoutGroupList = asArray(state.nightSummary.blackout_groups);
  const lastNightOutcomeGroups = [
    {
      key: 'normal_quality',
      title: 'Normal & Warnings',
      accent: '#34d399',
      items: [
        { name: 'Normal', value: number(nightOutcomeCounts.normal), fill: STATUS_COLORS.on },
        // Under-voltage only. The unclassified rows that used to be summed in
        // here are a data-quality signal and now sit with Telemetry below.
        {
          name: WARNING_RULE_LABEL,
          value: number(nightOutcomeCounts.warning),
          fill: STATUS_COLORS.dim,
        },
        // The node reported a failed command while its lamp obeyed (27 Oct).
        {
          name: 'Node degraded',
          value: number(nightOutcomeCounts.nodeDegraded),
          fill: NODE_DEGRADED_COLOR,
        },
      ],
    },
    {
      key: 'grid_supply',
      title: 'Critical & Supply Faults',
      accent: '#fb7185',
      items: [
        { name: 'Critical Fault', value: nightCriticalCount, fill: STATUS_COLORS.critical },
        {
          name: 'Supply Fault',
          value: number(nightOutcomeCounts.supplyFault),
          fill: STATUS_COLORS.power_loss,
        },
      ],
    },
    {
      // Counted in groups, not lanterns: each group's lanterns are already
      // among the Critical Faults, so this card adds nothing to the night.
      key: 'blackout',
      title: 'Blackout',
      accent: '#f87171',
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
      accent: '#fbbf24',
      items: [
        {
          name: 'Node Fault',
          value: number(nightOutcomeCounts.nodeFault),
          fill: STATUS_COLORS.node_fault,
        },
        {
          name: 'Day Burner',
          value: number(nightOutcomeCounts.dayBurner),
          fill: STATUS_COLORS.day_burner,
        },
        {
          name: 'Sensor Fault',
          value: number(nightOutcomeCounts.sensorFault),
          fill: STATUS_COLORS.sensor_fault,
        },
        {
          name: 'Lantern Fault',
          value: number(nightOutcomeCounts.lanternFault),
          fill: STATUS_COLORS.faulty,
        },
        {
          name: 'Asset Event',
          value: number(nightOutcomeCounts.assetFault),
          fill: STATUS_COLORS.asset_fault,
        },
      ],
    },
    {
      key: 'telemetry_coverage',
      title: 'Telemetry & Data Coverage',
      accent: '#a78bfa',
      items: [
        {
          name: 'Legacy pending',
          value: number(nightOutcomeCounts.pending),
          fill: STATUS_COLORS.dim,
        },
        {
          name: 'Incomplete Telemetry',
          value: number(nightOutcomeCounts.incompleteTelemetry),
          fill: '#a78bfa',
        },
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
  // The night is on its way: the overview is drawn in its loaded layout with
  // placeholders for the numbers (NightOverview), not the older cards.
  const nightLoading = isNight && Boolean(statisticsQuery.nightLoading);
  const nightLanternsLoading = isNight && Boolean(statisticsQuery.nightLanternsLoading);
  const dimension = (section, key) => number(nightDimensions?.[section]?.[key]);
  const nightGroupPowerLossLanterns = dimension('site', 'GROUP_POWER_LOSS');
  const nightBlackoutGroupCount = number(nightDimensions?.blackout_groups);
  const nightLatePowerStreets = number(nightDimensions?.late_power_on?.streets);
  const nightUnderVoltage = dimension('site', 'UNDER_VOLTAGE');
  const nightOverVoltage = dimension('site', 'OVER_VOLTAGE');
  const nightSiteLanterns =
    nightGroupPowerLossLanterns +
    dimension('site', 'POWER_LOSS') +
    dimension('site', 'LATE_POWER_ON') +
    nightUnderVoltage +
    nightOverVoltage;
  // The operating state heads the overview as one bar (NightOverview).
  const nightOperatingData =
    nightDimensions || nightLoading
      ? [
          {
            name: 'ON',
            value: dimension('operating', 'ON'),
            fill: NIGHT_OPERATING_COLORS.ON,
            hint: 'Lit (21 W or more) at some reading of the night',
          },
          {
            name: 'OFF',
            value: dimension('operating', 'OFF'),
            fill: NIGHT_OPERATING_COLORS.OFF,
            hint: 'Reported during the night, never lit',
          },
          {
            name: 'UNKNOWN / OFFLINE',
            value: dimension('operating', 'UNKNOWN'),
            fill: NIGHT_OPERATING_COLORS.UNKNOWN,
            hint: 'No reading all night',
          },
        ]
      : null;
  const nightDimensionGroups =
    nightDimensions || nightLoading
      ? [
          {
            key: 'device',
            title: 'Device faults',
            accent: '#fb7185',
            items: [
              // New this night vs carried in from an earlier one (the first
              // safeguard of the state specification; nightStateDimensions).
              {
                name: 'Lantern fault',
                value: dimension('device', 'LANTERN'),
                fill: STATUS_COLORS.faulty,
                hint: 'Lamp not lighting when told ON, or a fault found on its node',
                detail: nightDimensions?.device_new
                  ? `${formatPercent(dimension('device', 'LANTERN'), number(nightDimensions.total))} · ${formatNumber(dimension('device_new', 'LANTERN'))} new this night`
                  : undefined,
              },
              {
                name: 'Node fault',
                value: dimension('device', 'NODE'),
                fill: '#fb923c',
                // Only what an operator reported by hand (user rule 6 Nov).
                hint: 'Reported from the field (Field report tab)',
                detail: nightDimensions
                  ? `${formatPercent(dimension('device', 'NODE'), number(nightDimensions.total))} · reported from the field`
                  : undefined,
              },
              {
                name: 'Node degraded',
                value: dimension('device', 'NODE_DEGRADED'),
                fill: '#f59e0b',
                hint: 'Voltage sensor reads 0 V while the supply is on',
              },
            ],
          },
          {
            key: 'site',
            title: 'Site issues',
            accent: '#fb923c',
            badgeText: `${formatNumber(nightSiteLanterns)} · ${formatPercent(nightSiteLanterns, number(nightDimensions?.total))}`,
            items: [
              {
                name: 'Group power loss / Blackout',
                value: nightBlackoutGroupCount,
                fill: STATUS_COLORS.blackout,
                detail: `${nightBlackoutGroupCount === 1 ? 'group' : 'groups'} · ${formatNumber(nightGroupPowerLossLanterns)} lanterns`,
                hint: 'Lanterns that lost power together, counted by group',
              },
              // Every lantern that lost power, in a group or not (user, 28 Oct).
              {
                name: 'Individual supply loss',
                value: nightGroupPowerLossLanterns + dimension('site', 'POWER_LOSS'),
                fill: STATUS_COLORS.critical,
                hint:
                  nightGroupPowerLossLanterns > 0
                    ? `Each lantern that lost power (power cut / E2) · ${formatNumber(nightGroupPowerLossLanterns)} of them in a group`
                    : 'Each lantern that lost power (power cut / E2)',
              },
              {
                name: 'Late power ON',
                value: dimension('site', 'LATE_POWER_ON'),
                fill: '#f59e0b',
                detail: `${formatPercent(dimension('site', 'LATE_POWER_ON'), number(nightDimensions?.total))} · ${formatNumber(nightLatePowerStreets)} ${nightLatePowerStreets === 1 ? 'street' : 'streets'}`,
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
            accent: '#94a3b8',
            items: [
              {
                name: 'Project / Construction',
                value: dimension('lifecycle', 'PROJECT'),
                fill: '#94a3b8',
                hint: 'Out of service for works on site, marked from a field report',
              },
              {
                name: 'Accident pole',
                value: dimension('lifecycle', 'ACCIDENT'),
                fill: '#94a3b8',
                hint: 'Pole hit or damaged, marked from a field report',
              },
              {
                name: 'Decommissioned',
                value: dimension('lifecycle', 'DECOMMISSIONED'),
                fill: '#94a3b8',
                hint: 'Retired from service, still on the register',
              },
            ],
          },
          // Not a live-map section: what the night's telemetry let us judge at all.
          lastNightOutcomeGroups.find((group) => group.key === 'telemetry_coverage'),
        ]
      : null;
  const nightOverviewGroups = nightDimensionGroups || lastNightOutcomeGroups;
  // A night with no live-map sections (rebuilt live from raw heartbeats): its
  // outcomes folded into four for the headline bar.
  const legacyFaultCount =
    nightCriticalCount +
    number(nightOutcomeCounts.supplyFault) +
    number(nightOutcomeCounts.sensorFault) +
    number(nightOutcomeCounts.nodeFault) +
    number(nightOutcomeCounts.dayBurner) +
    number(nightOutcomeCounts.lanternFault) +
    number(nightOutcomeCounts.assetFault);
  const nightHeadlineSegments = nightOperatingData || [
    {
      name: 'Normal',
      value: number(nightOutcomeCounts.normal),
      fill: STATUS_COLORS.on,
      hint: 'Completed the night normally',
    },
    {
      name: 'Warnings',
      value: number(nightOutcomeCounts.warning) + number(nightOutcomeCounts.nodeDegraded),
      fill: STATUS_COLORS.dim,
      hint: `${WARNING_RULE_LABEL} or node degraded`,
    },
    {
      name: 'Faults',
      value: legacyFaultCount,
      fill: STATUS_COLORS.critical,
      hint: 'Any fault outcome',
    },
    {
      name: 'No data',
      value:
        number(nightOutcomeCounts.noData) +
        number(nightOutcomeCounts.incompleteTelemetry) +
        number(nightOutcomeCounts.pending),
      fill: STATUS_COLORS.offline,
      hint: 'No usable reading all night',
    },
  ];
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
          ? litUptime == null
            ? null
            : number(litUptime)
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
  const nightFleetTotals = nightParliamentRows.reduce(
    (totals, row) => {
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
    },
    {
      lanterns: 0,
      observedLanterns: 0,
      possibleMinutes: 0,
      observedMinutes: 0,
      litMinutes: 0,
      evidenceMinutes: 0,
    },
  );
  const nightFleetCoveragePct =
    nightFleetTotals.possibleMinutes > 0
      ? (nightFleetTotals.observedMinutes / nightFleetTotals.possibleMinutes) * 100
      : 0;
  const nightFleetLitPct =
    nightFleetTotals.evidenceMinutes > 0
      ? (nightFleetTotals.litMinutes / nightFleetTotals.evidenceMinutes) * 100
      : null;
  /*
   * Lantern counts, not minutes. Everything else in this section is
   * time-weighted and two of those figures are the same number, so "how much
   * of this area was fine last night" had no answer anywhere on the page.
   */
  const nightOutcomes = useMemo(
    () => buildParliamentNightOutcomes(storedNightLanterns),
    [storedNightLanterns],
  );
  /*
   * Road-group level, because that is where a crew is sent. Parliament is too
   * coarse to act on and the road chart this replaced ranked roads by
   * telemetry sparsity rather than by anything broken.
   */
  const nightRoadOutcomes = useMemo(
    () => buildRoadNightOutcomes(storedNightLanterns),
    [storedNightLanterns],
  );

  const latestCorrectedNightDate = String(state.nightSummary.operation_date || '').slice(0, 10);
  const historicalNightRows = buildContinuousNightRows(state.nightTrend.rows, historicalNightDays);
  const nightTrend = historicalNightRows.map((row) => {
    const dateKey = String(row.date || '').slice(0, 10);
    const historicalMetrics = historicalNightMetrics[dateKey] || {};
    const isMissingNightRow = row.missing_stored_night === true;
    const isLatestCorrectedNight = latestCorrectedNightDate && dateKey === latestCorrectedNightDate;
    // When historical metrics come from the per-date summary API, it may cover a
    // different scope (e.g. all-regions 80k vs trend-scoped 40k). Scale proportionally.
    const trendTotal = number(row.total_lanterns);
    const summaryTotal = number(historicalMetrics.totalLanterns);
    const scaleFactor =
      summaryTotal > 0 && trendTotal > 0 && summaryTotal !== trendTotal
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
            historicalMetrics.lateOn,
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
            historicalMetrics.uptime,
          );
    const rawWarning = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.warning)
        : historicalMetrics.warning !== null && historicalMetrics.warning !== undefined
          ? scaled(historicalMetrics.warning)
          : number(row.warnings ?? row.active_warnings ?? row.warning);
    const rawCritical = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.critical)
        : historicalMetrics.critical !== null && historicalMetrics.critical !== undefined
          ? scaled(historicalMetrics.critical)
          : number(row.critical) + number(row.power_cut);
    const rawSupplyFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.supplyFault)
        : historicalMetrics.supplyFault !== null && historicalMetrics.supplyFault !== undefined
          ? scaled(historicalMetrics.supplyFault)
          : number(row.supply_fault ?? row.supply_faults);
    const rawSensorFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.sensorFault)
        : historicalMetrics.sensorFault !== null && historicalMetrics.sensorFault !== undefined
          ? scaled(historicalMetrics.sensorFault)
          : number(row.sensor_fault ?? row.sensor_faults);
    const rawNodeFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.nodeFault)
        : historicalMetrics.nodeFault !== null && historicalMetrics.nodeFault !== undefined
          ? scaled(historicalMetrics.nodeFault)
          : number(row.node_fault ?? row.node_faults);
    const rawDayBurner = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.dayBurner)
        : historicalMetrics.dayBurner !== null && historicalMetrics.dayBurner !== undefined
          ? scaled(historicalMetrics.dayBurner)
          : number(row.day_burner ?? row.day_burners);
    const rawAssetFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.assetFault)
        : historicalMetrics.assetFault !== null && historicalMetrics.assetFault !== undefined
          ? scaled(historicalMetrics.assetFault)
          : number(row.asset_fault ?? row.asset_faults ?? row.asset_event ?? row.asset_events);
    const rawLanternFault = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.lanternFault)
        : historicalMetrics.lanternFault !== null && historicalMetrics.lanternFault !== undefined
          ? scaled(historicalMetrics.lanternFault)
          : number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.fault);
    const rawNormal = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.normal)
        : historicalMetrics.normal !== null && historicalMetrics.normal !== undefined
          ? scaled(historicalMetrics.normal)
          : number(row.normal);
    const rawNoData = isMissingNightRow
      ? null
      : isLatestCorrectedNight
        ? number(nightOutcomeCounts.noData)
        : historicalMetrics.noData !== null && historicalMetrics.noData !== undefined
          ? scaled(historicalMetrics.noData)
          : number(row.no_data);
    const totalFault = isMissingNightRow
      ? null
      : rawCritical +
        rawSupplyFault +
        rawSensorFault +
        rawNodeFault +
        rawDayBurner +
        rawAssetFault +
        rawLanternFault;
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
      // The night on the live map's sections (NightSectionsTimeline).
      ...nightSectionValues(isMissingNightRow ? null : row.state_dimensions),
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
  const nightEnergyRows = buildContinuousNightRows(
    state.nightEnergyPattern.rows,
    historicalNightDays,
  ).map((row) => ({
    date: row.date,
    label: formatDate(row.date),
    kwh: row.missing_stored_night ? null : number(row.total_night_kwh),
    reporting: row.missing_stored_night ? null : number(row.reporting_lanterns),
    missing: row.missing_stored_night ? null : number(row.missing_kwh_report),
    dataMissing: row.missing_stored_night === true,
  }));
  const historicalNightLabel = period === '30days' ? '30-Day' : '7-Day';
  // The Excel exports (statisticsExports.js), each given what it reads.
  const exportTodayCsv = () =>
    exportTodayWorkbook({
      dashboardKpis,
      displayScope,
      energyByParliament,
      liveMetrics,
      operationRows,
      periodBlackout,
      periodCritical,
      periodExclusiveOff,
      periodExpectedOff,
      periodFault,
      periodNodeFault,
      periodOn,
      periodSensorFault,
      periodSupplyFault,
      periodTotal,
      selectedParliament,
      selectedPoints,
    });
  const exportHistoricalArchiveCsv = () =>
    exportNightHistoryWorkbook({
      historicalNightDays,
      nightEnergyRows,
      nightTrend,
    });
  const exportLastNightCsv = () =>
    exportLastNightWorkbook({
      dimension,
      displayScope,
      nightBlackoutGroupCount,
      nightBlackoutGroupList,
      nightClassificationAuthority,
      nightCriticalCount,
      nightDimensions,
      nightGroupPowerLossLanterns,
      nightJalanUptime,
      nightLanternClassifications,
      nightLatePowerStreets,
      nightOutcomeCounts,
      nightOverVoltage,
      nightParliamentUptime,
      nightSummary,
      nightUnderVoltage,
      onByCutoffCount,
      onByCutoffPct,
      state,
      switchOnTiming,
      turnOnAnalysis,
      turnOnLanterns,
      turnOnTimeline,
    });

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
    <div className="stats-page custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 sm:p-5 dark:bg-slate-950 dark:text-slate-100">
      <div
        className={`grid gap-5 transition-[grid-template-columns] duration-300 ${showSidebar ? 'xl:grid-cols-[340px_minmax(0,1fr)]' : 'xl:grid-cols-[56px_minmax(0,1fr)]'}`}
      >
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
            nightLanternsLoading={statisticsQuery.nightLanternsLoading}
            nightTotal={nightTotal}
            pendingNote={pendingNote}
            prefetchNight={statisticsQuery.prefetchNight}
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

          {isTest && (
            <NightGlanceTab
              nightSummary={state.nightSummary}
              loading={Boolean(statisticsQuery.nightLoading)}
              rowsLoading={Boolean(statisticsQuery.nightLanternsLoading)}
              scopeLabel={`${selectedParliament || 'All Kuala Lumpur'}${state.nightSummary.operation_date ? ` · ${nightRangeLabel(String(state.nightSummary.operation_date).slice(0, 10))}` : ''}`}
              areaName={
                String(selectedParliament || '').replace(/^parlimen\s+/i, '') || 'All Kuala Lumpur'
              }
              byRoad={Boolean(selectedParliament)}
            />
          )}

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
              {statisticsQuery.nightError ? (
                <ErrorState
                  message={
                    statisticsQuery.nightError.message || 'The night report could not be loaded.'
                  }
                  onRetry={() => statisticsQuery.refetch()}
                />
              ) : (
                <div className="space-y-4">
                  <NightOverviewSection
                    activeNightSection={activeNightSection}
                    displayScope={displayScope}
                    nightAuthority={nightAuthority}
                    nightCompliance={nightCompliance}
                    nightDimensions={nightDimensions}
                    nightFleetCoveragePct={nightFleetCoveragePct}
                    nightFleetLitPct={nightFleetLitPct}
                    nightHeadlineSegments={nightHeadlineSegments}
                    nightHeartbeat={nightHeartbeat}
                    nightLoading={nightLoading}
                    nightOverviewGroups={nightOverviewGroups}
                    nightSummary={nightSummary}
                    nightTotal={nightTotal}
                    shownNightPhrase={shownNightPhrase}
                    state={state}
                    switchOnTiming={switchOnTiming}
                    turnOnAnalysis={turnOnAnalysis}
                  />

                  <NightSwitchOnSection
                    activeNightSection={activeNightSection}
                    nightLanternsLoading={nightLanternsLoading}
                    nightLoading={nightLoading}
                    onByCutoffCount={onByCutoffCount}
                    onByCutoffPct={onByCutoffPct}
                    switchOnProblemLanterns={switchOnProblemLanterns}
                    switchOnTiming={switchOnTiming}
                    turnOnAnalysis={turnOnAnalysis}
                    turnOnBusiestHour={turnOnBusiestHour}
                    turnOnLanterns={turnOnLanterns}
                    turnOnTimelineByHour={turnOnTimelineByHour}
                  />

                  <NightReportSection
                    id="night-performance"
                    number="03"
                    title={nightDate ? `How the ${shownNightTitle} Went` : 'How Last Night Went'}
                    subtitle="Of all the lanterns in each area, how many worked properly all night — and which roads to look at first."
                    icon={BarChart3}
                    active={activeNightSection === 'night-performance'}
                  >
                    {/* Counted from each lantern's row, which loads after the summary. */}
                    {nightLanternsLoading ? (
                      <LoadingPanel
                        label="Loading each lantern's night…"
                        className="min-h-[420px]"
                      />
                    ) : (
                      <NightOutcomeByParliament
                        rows={nightOutcomes.rows}
                        fleet={nightOutcomes.fleet}
                        roads={nightRoadOutcomes}
                        coveragePct={nightFleetCoveragePct}
                        nightPhrase={shownNightPhrase}
                      />
                    )}
                  </NightReportSection>

                  <NightLanternsSection
                    activeNightSection={activeNightSection}
                    filteredNightLanternClassifications={filteredNightLanternClassifications}
                    hasLimitedNightDetails={hasLimitedNightDetails}
                    nightClassificationBadgeCounts={nightClassificationBadgeCounts}
                    nightLanternQuery={nightLanternQuery}
                    nightLanternsLoading={nightLanternsLoading}
                    nightReportJalan={nightReportJalan}
                    nightReportJalanOptions={nightReportJalanOptions}
                    nightReportOutcome={nightReportOutcome}
                    nightReportParliament={nightReportParliament}
                    nightReportParliamentOptions={nightReportParliamentOptions}
                    nightSummary={nightSummary}
                    selmosNightMeta={selmosNightMeta}
                    setNightLanternQuery={setNightLanternQuery}
                    setNightReportJalan={setNightReportJalan}
                    setNightReportOutcome={setNightReportOutcome}
                    setNightReportParliament={setNightReportParliament}
                    shownNightTitle={shownNightTitle}
                  />
                </div>
              )}
            </Section>
          )}

          {!isNight && (
            <>
              {isHistoricalNightPeriod && (
                <NightHistorySection
                  displayScope={displayScope}
                  exportHistoricalArchiveCsv={exportHistoricalArchiveCsv}
                  hasHistoricalLateOn={hasHistoricalLateOn}
                  hasHistoricalUptime={hasHistoricalUptime}
                  historicalNightDays={historicalNightDays}
                  historicalNightLabel={historicalNightLabel}
                  latestHistoricalNightDate={latestHistoricalNightDate}
                  latestHistoricalNightStartDate={latestHistoricalNightStartDate}
                  missingHistoricalNightDates={missingHistoricalNightDates}
                  nightHistoryError={nightHistoryError}
                  nightHistoryLoading={nightHistoryLoading}
                  nightTrend={nightTrend}
                  period={period}
                  statisticsQuery={statisticsQuery}
                />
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
                <Section
                  id="lantern-operation-visuals"
                  title="Lantern Operation Visuals"
                  subtitle={`${displayScope}: each area in the Live map's sections -- operating state, device faults, site issues and asset conditions`}
                  icon={Clock3}
                >
                  <ParliamentSectionsChart areaNames={healthAreaNames} enabled={isToday} />
                </Section>
              )}
            </>
          )}
        </main>
      </div>
    </div>
  );
}
