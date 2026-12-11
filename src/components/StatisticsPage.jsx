import NightHistorySection from '../features/statistics/components/NightHistorySection';
import NightGlanceTab from '../features/statistics/components/NightGlanceTab';
import { useEffect, useMemo, useState } from 'react';
import '../features/statistics/statisticsLight.css';
import { Activity, AlertTriangle, BatteryCharging, Clock3, Moon } from 'lucide-react';
import { asArray } from '../api/client';
import useStatisticsData from '../features/statistics/hooks/useStatisticsData';
import { sortSwitchOnEvidence } from '../features/statistics/switchOnEvidence';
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
import { nightSectionValues } from '../features/statistics/liveAreaSections';
import {
  NightSectionIndicator,
  Section,
} from '../features/statistics/components/StatisticsPrimitives';
import {
  formatDate,
  formatNumber,
  number,
  optionalNumber,
} from '../features/statistics/statisticsFormatters';
import ErrorState from './common/ErrorState';
import LoadingState from './common/LoadingState';
import { PERIODS } from '../features/statistics/statisticsConstants';
import {
  addDaysToDateKey,
  buildContinuousNightRows,
  buildPeriodParams,
  dateKeyFromValue,
  emptyOverview,
  firstPresent,
  normalizeName,
  normalizeOverview,
} from '../features/statistics/statisticsNormalize';
import { getSwitchOnTimeline, getSwitchOnTiming } from '../features/statistics/switchOnTiming';
import { auditNightFaultCodes } from '../features/statistics/nightOutcome';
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
  const [activeNightSection, setActiveNightSection] = useState('night-overview');
  const [showNightSectionIndicator, setShowNightSectionIndicator] = useState(false);
  const [showSidebar, setShowSidebar] = useState(true);
  const [historicalNightMetrics, setHistoricalNightMetrics] = useState({});

  const isToday = period === 'today';
  // Last Night (and a night picked in the calendar) is drawn as charts
  // (NightGlanceTab) since 10 Dec 2026 (john: "replace the test as the real
  // last night"). It has no numbered sections, so no section indicator.
  const isNight = period === 'night';
  const historicalNightDays = period === '7days' ? 7 : period === '30days' ? 30 : 0;
  const isHistoricalNightPeriod = historicalNightDays > 0;
  const reportSections = useMemo(() => {
    if (isToday) {
      return [
        // The Now tab's two sections. Energy Trend and Energy were listed here
        // but are not drawn on this tab (2 Dec 2026).
        { id: 'live-lantern-state', number: '01', label: 'Live State', icon: Activity },
        { id: 'lantern-operation-visuals', number: '02', label: 'Operation Visuals', icon: Clock3 },
      ];
    }
    if (isHistoricalNightPeriod) {
      return [
        {
          id: 'night-history',
          number: '01',
          label: `${historicalNightDays} Nights`,
          icon: Moon,
        },
        { id: 'energy-by-parliament', number: '02', label: 'Energy', icon: BatteryCharging },
        { id: 'recurring-hotspots', number: '03', label: 'Broken Lights', icon: AlertTriangle },
      ];
    }
    return [];
  }, [historicalNightDays, isHistoricalNightPeriod, isToday]);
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
  // Switch-on problems first, lanterns with no readings last (switchOnEvidence.js).
  const turnOnLanterns = useMemo(
    () => sortSwitchOnEvidence(storedNightLanterns),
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
  // A blackout group's lanterns are Critical Faults, one each (user, 8 Oct);
  // the groups have their own card. An R13 lantern -- the area rule has never
  // fired -- is counted with them rather than on a Blackout row of its own.
  const nightCriticalCount =
    number(nightOutcomeCounts.critical) + number(nightOutcomeCounts.blackout);
  const nightBlackoutGroupList = asArray(state.nightSummary.blackout_groups);
  /*
   * The night on the live map's four lines (user rule 2026-10-13: the night's
   * counts are defined as the live map defines them). Worked out by the API
   * (nightStateDimensions) for the night and area on screen; the Excel export
   * reads them.
   */
  const nightDimensions = state.nightSummary.state_dimensions || null;
  const dimension = (section, key) => number(nightDimensions?.[section]?.[key]);
  const nightGroupPowerLossLanterns = dimension('site', 'GROUP_POWER_LOSS');
  const nightBlackoutGroupCount = number(nightDimensions?.blackout_groups);
  const nightLatePowerStreets = number(nightDimensions?.late_power_on?.streets);
  const nightUnderVoltage = dimension('site', 'UNDER_VOLTAGE');
  const nightOverVoltage = dimension('site', 'OVER_VOLTAGE');
  const nightTotal = number(nightOutcomeCounts.total);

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
  const historicalNightLabel = period === '30days' ? '30-Night' : '7-Night';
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
    // The area panel docks like the Live Map's (ParliamentSidebar); only the
    // report beside it scrolls.
    <div className="stats-page flex h-full bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100">
      <ParliamentSidebar
        filteredParliamentOptions={filteredParliamentOptions}
        searchQuery={searchQuery}
        selectedParliament={selectedParliament}
        setSearchQuery={setSearchQuery}
        setSelectedParliament={setSelectedParliament}
        setShowSidebar={setShowSidebar}
        showSidebar={showSidebar}
      />

      <div className="custom-scrollbar min-w-0 flex-1 overflow-y-auto p-4 sm:p-5">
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

          {isToday && (
            <LiveLanternStateSection
              areaNames={healthAreaNames}
              displayScope={displayScope}
              selectedParliament={selectedParliament}
            />
          )}

          {isNight &&
            (statisticsQuery.nightError ? (
              <ErrorState
                message={
                  statisticsQuery.nightError.message || 'The night report could not be loaded.'
                }
                onRetry={() => statisticsQuery.refetch()}
              />
            ) : (
              <NightGlanceTab
                nightSummary={state.nightSummary}
                loading={Boolean(statisticsQuery.nightLoading)}
                rowsLoading={Boolean(statisticsQuery.nightLanternsLoading)}
                heading={`${nightDate ? shownNightTitle : 'Last night'} at a glance`}
                nightPhrase={shownNightPhrase}
                scopeLabel={`${selectedParliament || 'All Kuala Lumpur'}${state.nightSummary.operation_date ? ` · ${nightRangeLabel(String(state.nightSummary.operation_date).slice(0, 10))}` : ''}`}
                areaName={
                  String(selectedParliament || '').replace(/^parlimen\s+/i, '') ||
                  'All Kuala Lumpur'
                }
                byRoad={Boolean(selectedParliament)}
              />
            ))}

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
