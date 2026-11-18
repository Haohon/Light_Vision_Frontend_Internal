/*
 * The Statistics page's three Excel exports (Today, the 7/30-day night
 * history, last night), moved verbatim out of StatisticsPage.jsx (11 Nov 2026,
 * codebase quality pass): the page passes in the values each one reads, and
 * nothing else changed. A value missing here is a lint error (no-undef), never
 * a silent blank column.
 */
import { downloadSectionedXlsx } from '../../utils/excelExport';
import { LIVE_SECTIONS } from './liveAreaSections';
import { getPointParliament, getPointState } from './livePointSummary';
import { formatMalaysiaTime, formatNumber, formatPercent, number } from './statisticsFormatters';
import { titleize } from './statisticsNormalize';
import { getRowExpectedOnLabel } from './switchOnTiming';

export async function exportTodayWorkbook(ctx) {
  const {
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
  } = ctx;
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
        {
          metric: 'Exported At (MYT)',
          value: exportedAt,
          detail: 'Live API snapshot at export time',
        },
        {
          metric: 'Live Lanterns',
          value: liveMetrics.total,
          detail: selectedParliament ? 'Selected parliament' : 'All parliament zones',
        },
        {
          metric: 'ON',
          value: liveMetrics.on,
          detail: `${formatPercent(liveMetrics.on, liveMetrics.total)} of network`,
        },
        {
          metric: 'DIM',
          value: liveMetrics.dim,
          detail: `${formatPercent(liveMetrics.dim, liveMetrics.total)} of network`,
        },
        {
          metric: 'OFF',
          value: liveMetrics.off,
          detail: `${formatPercent(liveMetrics.off, liveMetrics.total)} of network`,
        },
        {
          metric: 'Critical',
          value: liveMetrics.critical,
          detail: `${formatPercent(liveMetrics.critical, liveMetrics.total)} of network`,
        },
        {
          metric: 'Lantern Fault',
          value: liveMetrics.faulty,
          detail: `${formatPercent(liveMetrics.faulty, liveMetrics.total)} confirmed lantern fault`,
        },
        {
          metric: 'Supply Fault',
          value: liveMetrics.power_loss,
          detail: `${formatPercent(liveMetrics.power_loss, liveMetrics.total)} of network`,
        },
        {
          metric: 'Day Burner',
          value: liveMetrics.day_burner,
          detail: `${formatPercent(liveMetrics.day_burner, liveMetrics.total)} on outside timetable`,
        },
        {
          metric: 'Node Fault',
          value: liveMetrics.node_fault,
          detail: `${formatPercent(liveMetrics.node_fault, liveMetrics.total)} of network`,
        },
        {
          metric: 'Incomplete Telemetry',
          value: liveMetrics.incomplete_telemetry,
          detail: `${formatPercent(liveMetrics.incomplete_telemetry, liveMetrics.total)} of network`,
        },
        {
          metric: 'Sensor Fault',
          value: liveMetrics.sensor_fault,
          detail: `${formatPercent(liveMetrics.sensor_fault, liveMetrics.total)} of network`,
        },
        {
          metric: 'Asset Event',
          value: liveMetrics.asset_fault,
          detail: `${formatPercent(liveMetrics.asset_fault, liveMetrics.total)} of network`,
        },
        ...Object.entries(liveMetrics.ruleCounts || {})
          .filter(([, count]) => Number(count) > 0)
          .map(([ruleId, count]) => ({
            metric: `Backend Rule ${ruleId}`,
            value: count,
            detail: 'Confirmed by streetlight rule engine V2',
          })),
        ...Object.entries(liveMetrics.candidateRuleCounts || {})
          .filter(([, count]) => Number(count) > 0)
          .map(([ruleId, count]) => ({
            metric: `Candidate Rule ${ruleId}`,
            value: count,
            detail: 'Pending confirmation; excluded from fault totals',
          })),
        {
          metric: 'Offline',
          value: liveMetrics.offline,
          detail: `${formatPercent(liveMetrics.offline, liveMetrics.total)} of network`,
        },
        {
          metric: 'Availability %',
          value: liveMetrics.availability,
          detail: 'From live lantern overview',
        },
        {
          metric: 'Period Total Lanterns',
          value: periodTotal,
          detail: 'From lantern operations API',
        },
        {
          metric: 'Period ON',
          value: periodOn,
          detail: `${formatPercent(periodOn, periodTotal)} active ratio`,
        },
        {
          metric: 'Period OFF',
          value: periodExclusiveOff,
          detail: `${formatPercent(periodExclusiveOff, periodTotal)} confirmed normal off`,
        },
        {
          metric: 'Expected ON but OFF',
          value: periodExpectedOff,
          detail: `${formatPercent(periodExpectedOff, periodTotal)} current snapshot`,
        },
        {
          metric: 'Critical',
          value: periodCritical,
          detail: `${formatPercent(periodCritical, periodTotal)} severe electrical issue`,
        },
        {
          metric: 'Lantern Fault',
          value: periodFault,
          detail: `${formatPercent(periodFault, periodTotal)} confirmed lantern fault`,
        },
        {
          metric: 'Supply Fault',
          value: periodSupplyFault,
          detail: `${formatPercent(periodSupplyFault, periodTotal)} classified supply anomaly`,
        },
        {
          metric: 'Node Fault',
          value: periodNodeFault,
          detail: `${formatPercent(periodNodeFault, periodTotal)} controller/circuit issue`,
        },
        {
          metric: 'Sensor Fault',
          value: periodSensorFault,
          detail: `${formatPercent(periodSensorFault, periodTotal)} measurement issue`,
        },
        { metric: 'Blackout Zones', value: periodBlackout, detail: 'Group-level metric' },
        {
          metric: 'Period kWh',
          value: dashboardKpis.period_kwh,
          detail: `${formatNumber(dashboardKpis.night_kwh, 3)} night kWh`,
        },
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
        lastHeartbeat:
          point.last_heartbeat ||
          point.last_heartbeat_at ||
          point.heartbeat_at ||
          point.updated_at ||
          '',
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
}

export async function exportNightHistoryWorkbook(ctx) {
  const { historicalNightDays, nightEnergyRows, nightTrend } = ctx;
  const energyByDate = Object.fromEntries(
    nightEnergyRows.map((row) => [String(row.date || '').slice(0, 10), row]),
  );
  await downloadSectionedXlsx(`lighting-network-${historicalNightDays}-day-night-history.xlsx`, [
    {
      title: `${historicalNightDays}-DAY NIGHT REPORT ARCHIVE`,
      columns: [
        { key: 'date', label: 'Operation Date' },
        { key: 'total', label: 'Total Lanterns' },
        // The live map's sections, as the charts (NightSectionsTimeline).
        ...LIVE_SECTIONS.flatMap((section) =>
          section.rows
            .filter((item) => nightTrend.some((row) => row[item.key] !== null))
            .map((item) => ({ key: item.key, label: `${section.title}: ${item.label}` })),
        ),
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
          total:
            row.dataMissing || row.operating_ON === null
              ? null
              : number(row.operating_ON) +
                number(row.operating_OFF) +
                number(row.operating_UNKNOWN),
          ...Object.fromEntries(
            LIVE_SECTIONS.flatMap((section) =>
              section.rows.map((item) => [item.key, row[item.key]]),
            ),
          ),
          uptime: row.uptime,
          lateOn: row.lateOn,
          kwh: energy.kwh,
          missingKwh: energy.missing,
        };
      }),
    },
  ]);
}

export async function exportLastNightWorkbook(ctx) {
  const {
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
  } = ctx;
  const safeDate = String(state.nightSummary.operation_date || 'last-night').replace(
    /[^0-9A-Za-z-]/g,
    '-',
  );
  const summaryRows = [
    ['Report Scope', displayScope],
    ['Operation Date', state.nightSummary.operation_date || safeDate],
    ['Total Lanterns', nightOutcomeCounts.total],
    // The Live Map's four sections for this night (nightDimensions).
    ...(nightDimensions
      ? [
          ['Operating state: ON (lit at some reading)', dimension('operating', 'ON')],
          ['Operating state: OFF (reported, never lit)', dimension('operating', 'OFF')],
          [
            'Operating state: UNKNOWN / OFFLINE (no reading all night)',
            dimension('operating', 'UNKNOWN'),
          ],
          ['Device faults: Lantern fault', dimension('device', 'LANTERN')],
          ['Device faults: Node fault (reported from the field)', dimension('device', 'NODE')],
          ['Device faults: Node degraded', dimension('device', 'NODE_DEGRADED')],
          ['Site issues: Group power loss / Blackout (groups)', nightBlackoutGroupCount],
          ['Site issues: Group power loss / Blackout (lanterns)', nightGroupPowerLossLanterns],
          [
            'Site issues: Individual supply loss',
            nightGroupPowerLossLanterns + dimension('site', 'POWER_LOSS'),
          ],
          ['Site issues: Late power ON', dimension('site', 'LATE_POWER_ON')],
          ['Site issues: Late power ON (streets)', nightLatePowerStreets],
          ['Site issues: Under-voltage (below 206 V)', nightUnderVoltage],
          ['Site issues: Over-voltage (above 260 V)', nightOverVoltage],
          ['Asset conditions: Project / Construction', dimension('lifecycle', 'PROJECT')],
          ['Asset conditions: Accident pole', dimension('lifecycle', 'ACCIDENT')],
          ['Asset conditions: Decommissioned', dimension('lifecycle', 'DECOMMISSIONED')],
        ]
      : []),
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
      result:
        status === 'on_time'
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
            evidence.turnedOffAt
              ? `First OFF ${new Date(evidence.turnedOffAt).toLocaleString('en-GB', { timeZone: 'Asia/Kuala_Lumpur', hour12: false })}`
              : '',
            evidence.turnOffDelayMinutes != null ? `${evidence.turnOffDelayMinutes} min delay` : '',
            titleize(evidence.turnOffReason || ''),
          ]
            .filter(Boolean)
            .join(' | ')
        : '—',
    };
  });

  const sections = [
    {
      title: 'REPORT SUMMARY',
      columns: [
        { key: 'field', label: 'Metric' },
        { key: 'value', label: 'Value' },
      ],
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
}
