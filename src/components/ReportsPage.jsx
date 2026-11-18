/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import { keepPreviousData, useQuery } from '@tanstack/react-query';
import {
  Activity,
  AlertTriangle,
  BarChart3,
  BatteryCharging,
  CalendarDays,
  CheckCircle2,
  Clock3,
  Download,
  FileText,
  LoaderCircle,
  Printer,
  RefreshCw,
  ShieldCheck,
} from 'lucide-react';
import { getNightOperationSummary, getNightOperationTrend } from '../api/analytics';
import { asArray } from '../api/client';
import {
  formatMalaysiaTime,
  formatNumber,
  formatPercent,
  number,
} from '../features/statistics/statisticsFormatters';
import { downloadSectionedXlsx } from '../utils/excelExport';
import {
  combineParliamentUptimeRows,
  hasEvidenceBasedUptime,
  isUptimeAliasedToReporting,
} from '../utils/parliamentUptime';
import ErrorState from './common/ErrorState';
import { useUiStore } from '../store';

const TIME_ZONE = 'Asia/Kuala_Lumpur';

const getMytIsoDate = (date = new Date()) => {
  const parts = new Intl.DateTimeFormat('en-GB', {
    timeZone: TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  })
    .formatToParts(date)
    .reduce((acc, part) => {
      if (part.type !== 'literal') acc[part.type] = part.value;
      return acc;
    }, {});
  return `${parts.year}-${parts.month}-${parts.day}`;
};

const shiftIsoDate = (isoDate, days) => {
  const date = new Date(`${isoDate}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const getDefaultOperationDate = () => shiftIsoDate(getMytIsoDate(), -1);

const titleize = (value) =>
  String(value || '')
    .replace(/[_-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/\b\w/g, (char) => char.toUpperCase());

const safeRows = (value) => asArray(value).filter(Boolean);

const formatValue = (value, digits = 0) =>
  value === null || value === undefined || value === '' ? '--' : formatNumber(value, digits);

const formatPctValue = (value) =>
  value === null || value === undefined || value === '' ? '--' : `${formatNumber(value, 1)}%`;

const csvEscape = (value) => {
  const text = value == null ? '' : String(Array.isArray(value) ? value.join(' | ') : value);
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
};

const downloadCsv = (filename, sections) => {
  const lines = [];
  sections.forEach((section, sectionIndex) => {
    if (sectionIndex > 0) lines.push('');
    lines.push(section.title);
    lines.push(section.columns.map((column) => csvEscape(column.label)).join(','));
    const rows = section.rows?.length ? section.rows : [{ __empty: 'No rows returned' }];
    rows.forEach((row) => {
      lines.push(
        section.columns
          .map((column, index) =>
            csvEscape(row.__empty ? (index === 0 ? row.__empty : '') : row[column.key]),
          )
          .join(','),
      );
    });
  });

  const blob = new Blob([lines.join('\n')], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename.replace(/\.(csv|xlsx)$/i, '.csv');
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
};

const getOutcomeCounts = (summary = {}) => {
  const total = number(summary.total_lanterns ?? summary.reviewed);
  const lanternFault = number(summary.lantern_faults ?? summary.lantern_fault ?? summary.fault);
  return {
    total,
    normal: number(summary.normal),
    warning: number(summary.warning),
    critical: number(summary.critical),
    supplyFault: number(summary.supply_fault),
    nodeFault: number(summary.node_fault),
    incompleteTelemetry: number(summary.incomplete_telemetry),
    sensorFault: number(summary.sensor_fault),
    dayBurner: number(summary.day_burner),
    assetFault: number(summary.asset_fault),
    lanternFault,
    noData: number(summary.no_data),
  };
};

const getNightWindowLabel = (report) => {
  const start = report?.window?.start || report?.window_start;
  const end = report?.window?.end || report?.window_end;
  if (!start || !end) return 'Completed stored night report';
  return `${new Date(start).toLocaleString('en-GB', { timeZone: TIME_ZONE, hour12: false })} to ${new Date(end).toLocaleString('en-GB', { timeZone: TIME_ZONE, hour12: false })} MYT`;
};

const buildReportSections = (report, includeEvidence = false) => {
  const summary = report?.summary || {};
  const counts = getOutcomeCounts(summary);
  const turnOn = report?.turn_on_analysis || {};
  const turnOnSummary = turnOn.summary || turnOn;
  const parliamentUptimeRows = safeRows(report?.uptime_by_parlimen || report?.uptime_by_parliament);
  const uptimeByJalan = safeRows(report?.uptime_by_jalan);
  // The denominator comes from the report's own window, not a fixed 12 hours.
  const uptimeByParliament = combineParliamentUptimeRows(
    parliamentUptimeRows,
    report?.window || report?.accumulator,
  );
  // An exported figure outlives the screen it came from, so a column that is
  // really reporting availability has to say so in the export too.
  const uptimeIsEvidenceBased = hasEvidenceBasedUptime(parliamentUptimeRows);
  const uptimeIsReportingOnly =
    !uptimeIsEvidenceBased &&
    (isUptimeAliasedToReporting(parliamentUptimeRows) || isUptimeAliasedToReporting(uptimeByJalan));
  const uptimeColumnLabel = uptimeIsReportingOnly
    ? 'Operational Uptime % (reporting availability — see note)'
    : 'Operational Uptime %';
  // An exported figure outlives its context, so the coverage behind an
  // evidence-based uptime has to be exported alongside it, not left on screen.
  const evidenceColumns = uptimeIsEvidenceBased
    ? [
        { key: 'lit_uptime_pct', label: 'Lit Uptime % (of observed time)' },
        { key: 'observation_coverage_pct', label: 'Observation Coverage %' },
        { key: 'silent_lantern_pct', label: 'Lanterns With No Telemetry %' },
        { key: 'heartbeat_count', label: 'Heartbeats' },
      ]
    : [];
  const lanterns = includeEvidence
    ? safeRows(
        report?.lanterns || report?.details || report?.items || report?.rows || turnOn?.lanterns,
      )
    : [];

  const sections = [
    {
      title: 'DAILY LAST NIGHT REPORT',
      columns: [
        { key: 'field', label: 'Metric' },
        { key: 'value', label: 'Value' },
      ],
      rows: [
        { field: 'Operation Date', value: report?.operation_date || '--' },
        { field: 'Night Window', value: getNightWindowLabel(report) },
        { field: 'Report Source', value: report?.source || 'stored night_operation_lantern_daily' },
        { field: 'Reviewed Lanterns', value: counts.total },
        {
          field: 'Operational Uptime %',
          value: summary.operational_uptime_pct ?? summary.uptime_pct,
        },
        { field: 'Operation Compliance %', value: summary.operation_compliance_pct },
        { field: 'Heartbeat Reporting %', value: summary.heartbeat_reporting_rate_pct },
        { field: 'Night Energy kWh', value: summary.total_night_kwh },
        { field: 'Accumulator kWh', value: summary.consumption_accumulator_kwh },
        { field: 'Missing Heartbeats', value: summary.missing_heartbeat },
        { field: 'Missing kWh Reports', value: summary.missing_kwh_report },
      ],
    },
    {
      title: 'NIGHT OUTCOME COUNTS',
      columns: [
        { key: 'outcome', label: 'Outcome' },
        { key: 'count', label: 'Lantern Count' },
        { key: 'percentage', label: 'Percentage' },
      ],
      rows: [
        ['Normal', counts.normal],
        ['Warning', counts.warning],
        ['Critical Fault', counts.critical],
        ['Node Fault', counts.nodeFault],
        ['Incomplete Telemetry', counts.incompleteTelemetry],
        ['Sensor Fault', counts.sensorFault],
        ['Day Burner', counts.dayBurner],
        ['Asset Event', counts.assetFault],
        ['Lantern Fault', counts.lanternFault],
        ['No Data', counts.noData],
      ].map(([outcome, count]) => ({
        outcome,
        count,
        percentage: formatPercent(count, counts.total),
      })),
    },
    {
      title: 'SWITCH-ON SUMMARY',
      columns: [
        { key: 'classification', label: 'Classification' },
        { key: 'count', label: 'Lantern Count' },
        { key: 'percentage', label: 'Percentage' },
      ],
      rows: [
        ['On In Expected Window', turnOnSummary.on_time, turnOnSummary.on_time_pct],
        ['Late On', turnOnSummary.late_on, turnOnSummary.late_on_pct],
        ['Never On By Cutoff', turnOnSummary.never_on, turnOnSummary.never_on_pct],
        ['No Data', turnOnSummary.no_data, turnOnSummary.no_data_pct],
      ].map(([classification, count, percentage]) => ({ classification, count, percentage })),
    },
    {
      title: 'PARLIAMENT UPTIME',
      columns: [
        { key: 'name', label: 'Parliament' },
        { key: 'total_lanterns', label: 'Total Lanterns' },
        { key: 'operational_uptime_pct', label: uptimeColumnLabel },
        { key: 'reporting_availability_pct', label: 'Reporting Availability %' },
        ...evidenceColumns,
        { key: 'issue_minutes', label: 'Issue Minutes' },
      ],
      rows: uptimeByParliament.map((row) => ({
        ...row,
        name: row.name || row.parlimen || row.parliament,
      })),
    },
    {
      title: 'JALAN / GROUP UPTIME',
      columns: [
        { key: 'parlimen', label: 'Parliament' },
        { key: 'name', label: 'Jalan / Group' },
        { key: 'total_lanterns', label: 'Total Lanterns' },
        { key: 'operational_uptime_pct', label: uptimeColumnLabel },
        { key: 'reporting_availability_pct', label: 'Reporting Availability %' },
        ...evidenceColumns,
        { key: 'issue_minutes', label: 'Issue Minutes' },
      ],
      rows: uptimeByJalan.map((row) => ({
        ...row,
        name: row.name || row.group_id || row.jalan,
      })),
    },
  ];

  if (includeEvidence) {
    sections.push({
      title: 'LANTERN CLASSIFICATION EVIDENCE',
      columns: [
        { key: 'parlimen', label: 'Parliament' },
        { key: 'group', label: 'Jalan / Group' },
        { key: 'lantern', label: 'Lantern' },
        { key: 'eui64', label: 'EUI64' },
        { key: 'outcome', label: 'Outcome' },
        { key: 'statuses', label: 'Observed Statuses' },
        { key: 'evidence', label: 'Fault Evidence' },
      ],
      rows: lanterns.map((row) => {
        const evidence = row.failedOffEvidence || row.failed_off_evidence || {};
        return {
          parlimen: row.parlimen || row.parliament,
          group: row.group || row.group_id || row.jalan,
          lantern: row.lanternId || row.lantern_id || row.node_id,
          eui64: row.eui64 || row.node_id,
          outcome: row.outcome || titleize(row.worst_state),
          statuses: safeRows(row.types || row.observed_statuses || row.statuses)
            .map(titleize)
            .join(' | '),
          evidence: [
            evidence.confirmedAt || evidence.confirmed_at,
            evidence.confirmedPower ?? evidence.confirmed_power,
            evidence.confirmedVoltage ?? evidence.confirmed_voltage,
            evidence.turnOffDelayMinutes ?? evidence.turn_off_delay_minutes,
          ]
            .filter((value) => value !== null && value !== undefined && value !== '')
            .join(' | '),
        };
      }),
    });
  }

  return sections;
};

function MetricCard({ icon: Icon, label, value, detail, tone = 'slate' }) {
  const tones = {
    emerald:
      'border-emerald-200 bg-emerald-50 text-emerald-700 dark:border-emerald-900/60 dark:bg-emerald-950/30 dark:text-emerald-200',
    amber:
      'border-amber-200 bg-amber-50 text-amber-700 dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-200',
    rose: 'border-rose-200 bg-rose-50 text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200',
    blue: 'border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/30 dark:text-blue-200',
    slate:
      'border-slate-200 bg-white text-slate-700 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-200',
  };

  return (
    <div className={`rounded-lg border p-4 shadow-sm ${tones[tone] || tones.slate}`}>
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-xs font-bold uppercase tracking-[0.18em] opacity-70">{label}</div>
          <div className="mt-2 text-2xl font-black text-slate-950 dark:text-white">{value}</div>
        </div>
        <Icon className="h-5 w-5 shrink-0" />
      </div>
      {detail ? <div className="mt-2 text-xs font-semibold opacity-75">{detail}</div> : null}
    </div>
  );
}

function DataTable({ title, rows, columns, emptyText }) {
  return (
    <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
      <h2 className="text-base font-black text-slate-950 dark:text-white">{title}</h2>
      <div className="mt-3 overflow-x-auto">
        <table className="min-w-full text-left text-sm">
          <thead className="text-xs font-bold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
            <tr>
              {columns.map((column) => (
                <th
                  key={column.key}
                  className={`whitespace-nowrap border-b border-slate-200 px-3 py-2 dark:border-slate-800 ${column.align === 'right' ? 'text-right' : ''}`}
                >
                  {column.label}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {rows.length ? (
              rows.map((row, index) => (
                <tr
                  key={`${row.name || row.date || index}-${index}`}
                  className="border-b border-slate-100 last:border-0 dark:border-slate-800/70"
                >
                  {columns.map((column) => (
                    <td
                      key={column.key}
                      className={`whitespace-nowrap px-3 py-2.5 text-slate-700 dark:text-slate-200 ${column.align === 'right' ? 'text-right font-bold' : ''}`}
                    >
                      {column.render ? column.render(row) : (row[column.key] ?? '--')}
                    </td>
                  ))}
                </tr>
              ))
            ) : (
              <tr>
                <td
                  className="px-3 py-8 text-center text-sm font-semibold text-slate-500"
                  colSpan={columns.length}
                >
                  {emptyText}
                </td>
              </tr>
            )}
          </tbody>
        </table>
      </div>
    </section>
  );
}

/*
 * Reports paused (user, 18 Nov 2026: "stop the process for report module ...
 * the module and everything can stay, just it stop processing from now on").
 * While true the page asks the API for nothing -- not the night's summary,
 * not the 14-night trend, not the full report the CSV / Excel / PDF exports
 * fetch -- and says so. The night review itself keeps running: the Statistic
 * page (Last Night, Test, 7 / 30 Days), the Test map and the Live Map's 19:00
 * carry-over read the same stored nights. Set to false to switch Reports back
 * on; nothing else needs to change.
 */
export const REPORTS_PAUSED = true;

function PausedReports() {
  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-950 dark:bg-[#07111f] dark:text-slate-100">
      <div className="mx-auto max-w-[1520px] space-y-5 p-4 sm:p-6">
        <header className="flex items-center gap-3 border-b border-slate-200 pb-5 dark:border-slate-800">
          <div className="grid h-11 w-11 place-items-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
            <BarChart3 className="h-6 w-6" />
          </div>
          <div>
            <h1 className="text-3xl font-black tracking-normal text-slate-950 dark:text-white">
              Reports & Analytics
            </h1>
            <p className="mt-1 text-sm font-semibold text-slate-600 dark:text-slate-400">
              Daily last-night reports from completed stored analytics
            </p>
          </div>
        </header>
        <div
          role="status"
          className="rounded-xl border border-amber-300 bg-amber-50 p-5 dark:border-amber-500/30 dark:bg-amber-500/10"
        >
          <div className="text-base font-black text-amber-900 dark:text-amber-200">
            Reports are paused
          </div>
          <p className="mt-1 max-w-3xl text-sm font-semibold text-amber-800 dark:text-amber-200/80">
            This page does not load or export reports for now. Last night&apos;s figures are still
            on the Statistic page (Last Night and Test).
          </p>
        </div>
      </div>
    </div>
  );
}

export default function ReportsPage() {
  const [operationDate, setOperationDate] = useState(getDefaultOperationDate);
  const [exporting, setExporting] = useState(null);
  const [pdfError, setPdfError] = useState(null);
  const accountUser = useUiStore((state) => state.accountUser);

  const reportQuery = useQuery({
    queryKey: ['reports', 'night-operation-summary', operationDate],
    queryFn: ({ signal }) =>
      getNightOperationSummary({
        operation_date: operationDate,
        summary_only: 'true',
        signal,
      }),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    enabled: !REPORTS_PAUSED,
  });

  const historyQuery = useQuery({
    queryKey: ['reports', 'night-operation-trend', 14],
    queryFn: ({ signal }) => getNightOperationTrend({ days: 14, summary_only: 'true', signal }),
    placeholderData: keepPreviousData,
    staleTime: 5 * 60 * 1000,
    enabled: !REPORTS_PAUSED,
  });

  const report = reportQuery.data || {};
  const summary = useMemo(() => report.summary || {}, [report.summary]);
  const counts = useMemo(() => getOutcomeCounts(summary), [summary]);
  const turnOn = report.turn_on_analysis?.summary || report.turn_on_analysis || {};
  const historyRows = safeRows(historyQuery.data?.rows)
    .map((row) => {
      const computedFaultTotal = [
        row.critical,
        row.supply_fault,
        row.sensor_fault,
        row.node_fault,
        row.day_burner,
        row.asset_fault,
        row.lantern_fault,
      ].reduce((total, value) => total + number(value), 0);
      return {
        ...row,
        date: String(row.date || row.operation_date || '').slice(0, 10),
        faultTotal: row.fault == null ? computedFaultTotal : number(row.fault),
      };
    })
    .filter((row) => row.date)
    .sort((a, b) => b.date.localeCompare(a.date));

  const parliamentUptimeRows = safeRows(report.uptime_by_parlimen || report.uptime_by_parliament);
  const uptimeByParliament = combineParliamentUptimeRows(
    parliamentUptimeRows,
    report.window || report.accumulator,
  )
    .map((row) => ({ ...row, name: row.name || row.parlimen || row.parliament }))
    .slice(0, 12);
  // Detected, not assumed: the stored report currently returns one figure
  // under both names, and a table headed "Uptime" must not imply otherwise.
  const uptimeIsReportingOnly =
    isUptimeAliasedToReporting(parliamentUptimeRows) ||
    isUptimeAliasedToReporting(safeRows(report.uptime_by_jalan));
  const uptimeByJalan = safeRows(report.uptime_by_jalan)
    .map((row) => ({ ...row, name: row.name || row.group_id || row.jalan }))
    .slice(0, 15);

  const completionDate = shiftIsoDate(operationDate, 1);
  const hasReport = Boolean(report.operation_date || counts.total > 0);

  // A designed A4 document built from the report's figures, not a print of
  // this screen (features/reports/nightReportPdf.js, loaded on demand).
  const downloadPdf = async () => {
    if (REPORTS_PAUSED) return;
    setExporting('pdf');
    setPdfError(null);
    try {
      const { downloadNightReportPdf } = await import('../features/reports/nightReportPdf');
      await downloadNightReportPdf({
        report,
        counts,
        turnOn,
        historyRows,
        uptimeByParliament,
        uptimeByJalan,
        uptimeIsReportingOnly,
        operationDate,
        generatedBy: accountUser?.display_name || accountUser?.username || null,
      });
    } catch (error) {
      setPdfError(error?.message || 'The PDF could not be created.');
    } finally {
      setExporting(null);
    }
  };

  const exportReport = async (type) => {
    if (REPORTS_PAUSED) return;
    setExporting(type);
    try {
      const fullReport = await getNightOperationSummary({ operation_date: operationDate });
      const safeDate = String(fullReport.operation_date || operationDate).replace(
        /[^0-9A-Za-z-]/g,
        '-',
      );
      const sections = buildReportSections(fullReport, true);
      if (type === 'csv') {
        downloadCsv(`daily-last-night-report-${safeDate}.csv`, sections);
      } else {
        await downloadSectionedXlsx(`daily-last-night-report-${safeDate}.xlsx`, sections);
      }
    } finally {
      setExporting(null);
    }
  };

  if (REPORTS_PAUSED) return <PausedReports />;

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-950 dark:bg-[#07111f] dark:text-slate-100">
      <div className="mx-auto max-w-[1520px] space-y-5 p-4 sm:p-6 print:max-w-none print:p-0">
        <header className="flex flex-col gap-4 border-b border-slate-200 pb-5 dark:border-slate-800 lg:flex-row lg:items-end lg:justify-between">
          <div>
            <div className="flex items-center gap-3">
              <div className="grid h-11 w-11 place-items-center rounded-lg border border-blue-200 bg-blue-50 text-blue-700 dark:border-blue-900/60 dark:bg-blue-950/40 dark:text-blue-200">
                <BarChart3 className="h-6 w-6" />
              </div>
              <div>
                <h1 className="text-3xl font-black tracking-normal text-slate-950 dark:text-white">
                  Reports & Analytics
                </h1>
                <p className="mt-1 text-sm font-semibold text-slate-600 dark:text-slate-400">
                  Daily last-night reports from completed stored analytics
                </p>
              </div>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 print:hidden">
            <label className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-3 py-2 text-sm font-bold text-slate-700 shadow-sm dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200">
              <CalendarDays className="h-4 w-4 text-blue-600 dark:text-blue-300" />
              <input
                type="date"
                value={operationDate}
                max={getDefaultOperationDate()}
                onChange={(event) => setOperationDate(event.target.value)}
                className="bg-transparent font-bold text-slate-900 outline-none dark:text-white"
              />
            </label>
            <button
              type="button"
              onClick={() => reportQuery.refetch()}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-black text-slate-700 shadow-sm transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              <RefreshCw className={`h-4 w-4 ${reportQuery.isFetching ? 'animate-spin' : ''}`} />
              Refresh
            </button>
            <button
              type="button"
              onClick={() => exportReport('csv')}
              disabled={!hasReport || exporting}
              className="inline-flex items-center gap-2 rounded-lg bg-slate-950 px-4 py-2 text-sm font-black text-white shadow-sm transition hover:bg-slate-800 disabled:cursor-not-allowed disabled:opacity-50 dark:bg-white dark:text-slate-950 dark:hover:bg-slate-200"
            >
              {exporting === 'csv' ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Download className="h-4 w-4" />
              )}
              CSV
            </button>
            <button
              type="button"
              onClick={() => exportReport('xlsx')}
              disabled={!hasReport || exporting}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-black text-white shadow-sm transition hover:bg-blue-700 disabled:cursor-not-allowed disabled:opacity-50"
            >
              {exporting === 'xlsx' ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <FileText className="h-4 w-4" />
              )}
              XLSX
            </button>
            <button
              type="button"
              onClick={downloadPdf}
              disabled={!hasReport || exporting}
              title="Download the night report as a PDF document"
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-black text-slate-700 shadow-sm transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
            >
              {exporting === 'pdf' ? (
                <LoaderCircle className="h-4 w-4 animate-spin" />
              ) : (
                <Printer className="h-4 w-4" />
              )}
              PDF
            </button>
          </div>
        </header>

        {pdfError ? (
          <div className="rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm font-semibold text-rose-700 dark:border-rose-900/60 dark:bg-rose-950/30 dark:text-rose-200">
            {pdfError}
          </div>
        ) : null}

        {reportQuery.isError ? (
          <ErrorState
            message={reportQuery.error?.message || 'Unable to load daily report'}
            onRetry={() => reportQuery.refetch()}
          />
        ) : null}

        <section className="rounded-lg border border-amber-200 bg-amber-50 p-4 text-amber-950 shadow-sm dark:border-amber-900/60 dark:bg-amber-950/30 dark:text-amber-100">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div>
              <div className="flex items-center gap-2 text-sm font-black uppercase tracking-[0.16em]">
                <Clock3 className="h-4 w-4" />
                Scheduled Daily Report
              </div>
              <p className="mt-2 text-sm font-semibold">
                Report date {operationDate} is based on the completed night window and is available
                after {completionDate} 07:00 MYT.
              </p>
            </div>
            <div className="text-sm font-bold">
              Default starts at yesterday: {getDefaultOperationDate()}
            </div>
          </div>
        </section>

        {reportQuery.isLoading ? (
          <div className="grid min-h-[360px] place-items-center rounded-lg border border-slate-200 bg-white dark:border-slate-800 dark:bg-slate-900/60">
            <div className="flex items-center gap-3 text-sm font-bold text-slate-500">
              <LoaderCircle className="h-5 w-5 animate-spin text-blue-600" />
              Loading daily report summary...
            </div>
          </div>
        ) : (
          <>
            <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
              <MetricCard
                icon={ShieldCheck}
                label="Reviewed"
                value={formatValue(counts.total)}
                detail={`Operation date ${report.operation_date || operationDate}`}
                tone="slate"
              />
              <MetricCard
                icon={CheckCircle2}
                label="Normal"
                value={formatValue(counts.normal)}
                detail={formatPercent(counts.normal, counts.total)}
                tone="emerald"
              />
              <MetricCard
                icon={AlertTriangle}
                label="Critical Fault"
                value={formatValue(counts.critical)}
                detail={formatPercent(counts.critical, counts.total)}
                tone="rose"
              />
              <MetricCard
                icon={AlertTriangle}
                label="Supply Fault"
                value={formatValue(counts.supplyFault)}
                detail={formatPercent(counts.supplyFault, counts.total)}
                tone="blue"
              />
              <MetricCard
                icon={Activity}
                label="Operational Uptime"
                value={formatPctValue(summary.operational_uptime_pct ?? summary.uptime_pct)}
                detail={`${formatValue(summary.failed_on_duration_minutes, 1)} issue minutes`}
                tone="emerald"
              />
              <MetricCard
                icon={ShieldCheck}
                label="Compliance"
                value={formatPctValue(summary.operation_compliance_pct)}
                detail={`${formatValue(summary.normal)} lanterns completed normally`}
                tone="amber"
              />
              <MetricCard
                icon={Activity}
                label="Heartbeat Reporting"
                value={formatPctValue(summary.heartbeat_reporting_rate_pct)}
                detail={`${formatValue(summary.missing_heartbeat)} missing reports`}
                tone="blue"
              />
              <MetricCard
                icon={BatteryCharging}
                label="Night Energy"
                value={`${formatValue(summary.total_night_kwh, 3)} kWh`}
                detail={`${formatValue(summary.missing_kwh_report)} kWh reports missing`}
                tone="slate"
              />
            </section>

            <section className="grid gap-4 xl:grid-cols-[1fr_1.25fr]">
              <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
                <h2 className="text-base font-black text-slate-950 dark:text-white">
                  Night Outcome
                </h2>
                <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {getNightWindowLabel(report)}
                </p>
                <div className="mt-4 grid gap-2 sm:grid-cols-2">
                  {[
                    ['Normal', counts.normal, 'text-emerald-600'],
                    ['Warning', counts.warning, 'text-amber-600'],
                    ['Critical Fault', counts.critical, 'text-rose-700'],
                    ['Supply Fault', counts.supplyFault, 'text-blue-600'],
                    ['Node Fault', counts.nodeFault, 'text-orange-600'],
                    ['Incomplete Telemetry', counts.incompleteTelemetry, 'text-slate-500'],
                    ['Sensor Fault', counts.sensorFault, 'text-amber-700'],
                    ['Lantern Fault', counts.lanternFault, 'text-red-600'],
                    ['No Data', counts.noData, 'text-slate-500'],
                  ].map(([label, value, color]) => (
                    <div
                      key={label}
                      className="rounded-lg border border-slate-200 p-3 dark:border-slate-800"
                    >
                      <div className="flex items-center justify-between gap-3">
                        <span className="text-sm font-bold text-slate-600 dark:text-slate-300">
                          {label}
                        </span>
                        <span className={`text-lg font-black ${color}`}>{formatValue(value)}</span>
                      </div>
                      <div className="mt-1 text-xs font-semibold text-slate-500">
                        {formatPercent(value, counts.total)} of reviewed
                      </div>
                    </div>
                  ))}
                </div>
              </section>

              <section className="rounded-lg border border-slate-200 bg-white p-4 shadow-sm dark:border-slate-800 dark:bg-slate-900/60">
                <h2 className="text-base font-black text-slate-950 dark:text-white">
                  Switch-On Summary
                </h2>
                <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  Classified against each lantern expected-on timetable.
                </p>
                <div className="mt-4 grid gap-3 sm:grid-cols-2">
                  {[
                    [
                      'On In Expected Window',
                      turnOn.on_time,
                      turnOn.on_time_pct,
                      CheckCircle2,
                      'emerald',
                    ],
                    ['Late On', turnOn.late_on, turnOn.late_on_pct, Clock3, 'amber'],
                    [
                      'Never On By Cutoff',
                      turnOn.never_on,
                      turnOn.never_on_pct,
                      AlertTriangle,
                      'rose',
                    ],
                    ['No Data', turnOn.no_data, turnOn.no_data_pct, Activity, 'slate'],
                  ].map(([label, value, pct, Icon, tone]) => (
                    <MetricCard
                      key={label}
                      icon={Icon}
                      label={label}
                      value={formatValue(value)}
                      detail={formatPctValue(pct)}
                      tone={tone}
                    />
                  ))}
                </div>
              </section>
            </section>

            <section className="grid gap-4 2xl:grid-cols-2">
              <DataTable
                title={
                  uptimeIsReportingOnly
                    ? 'Reporting Availability by Parliament'
                    : 'Operational Uptime by Parliament'
                }
                rows={uptimeByParliament}
                emptyText="No Parliament uptime rows returned."
                columns={[
                  { key: 'name', label: 'Parliament' },
                  {
                    key: 'total_lanterns',
                    label: 'Lanterns',
                    align: 'right',
                    render: (row) => formatValue(row.total_lanterns),
                  },
                  {
                    key: 'operational_uptime_pct',
                    label: uptimeIsReportingOnly ? 'Reporting' : 'Uptime',
                    align: 'right',
                    render: (row) => formatPctValue(row.operational_uptime_pct ?? row.uptime_pct),
                  },
                  ...(uptimeIsReportingOnly
                    ? []
                    : [
                        {
                          key: 'reporting_availability_pct',
                          label: 'Reporting',
                          align: 'right',
                          render: (row) => formatPctValue(row.reporting_availability_pct),
                        },
                      ]),
                ]}
              />
              <DataTable
                title={
                  uptimeIsReportingOnly
                    ? 'Weakest Jalan / Group Reporting'
                    : 'Weakest Jalan / Group Uptime'
                }
                rows={uptimeByJalan}
                emptyText="No Jalan uptime rows returned."
                columns={[
                  { key: 'name', label: 'Jalan / Group' },
                  { key: 'parlimen', label: 'Parliament' },
                  {
                    key: 'total_lanterns',
                    label: 'Lanterns',
                    align: 'right',
                    render: (row) => formatValue(row.total_lanterns),
                  },
                  {
                    key: 'operational_uptime_pct',
                    label: uptimeIsReportingOnly ? 'Reporting' : 'Uptime',
                    align: 'right',
                    render: (row) => formatPctValue(row.operational_uptime_pct ?? row.uptime_pct),
                  },
                ]}
              />
            </section>
          </>
        )}

        <DataTable
          title="Available Daily Last-Night Reports"
          rows={historyRows}
          emptyText={
            historyQuery.isLoading
              ? 'Loading stored report history...'
              : 'No stored daily reports returned.'
          }
          columns={[
            { key: 'date', label: 'Report Date' },
            {
              key: 'normal',
              label: 'Normal',
              align: 'right',
              render: (row) => formatValue(row.normal),
            },
            {
              key: 'faultTotal',
              label: 'Faults',
              align: 'right',
              render: (row) => formatValue(row.faultTotal || row.fault),
            },
            {
              key: 'no_data',
              label: 'No Data',
              align: 'right',
              render: (row) => formatValue(row.no_data),
            },
            {
              key: 'uptime',
              label: 'Uptime',
              align: 'right',
              render: (row) => formatPctValue(row.uptime),
            },
            {
              key: 'lateOn',
              label: 'Late On',
              align: 'right',
              render: (row) => (row.lateOn == null ? '--' : formatValue(row.lateOn)),
            },
          ]}
        />

        <footer className="pb-4 text-xs font-semibold text-slate-500 print:hidden">
          Full lantern classification evidence is included in CSV/XLSX exports. Times display in
          Malaysia time where available, for example {formatMalaysiaTime(new Date().toISOString())}.
        </footer>
      </div>
    </div>
  );
}
