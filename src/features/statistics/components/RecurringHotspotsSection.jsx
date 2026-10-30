/* eslint-disable react/prop-types */
import { Fragment, useMemo, useState } from 'react';
import {
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ResponsiveContainer as RechartsResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { AlertTriangle, ChevronDown, ChevronRight, Download } from 'lucide-react';
import { NightReportSection, StatCard, CustomTooltip } from './StatisticsPrimitives';
import LazyChartMount from './LazyChartMount';
import { formatNumber } from '../statisticsFormatters';
import { asArray } from '../../../api/client';
import { PROBLEM_NAMES } from '../../../utils/problemNames';

const INITIAL_CHART_DIMENSION = { width: 1, height: 1 };
const STREET_PAGE_SIZE = 10;

// Colours for "how long has it been broken": grey = watch, orange = check
// soon, red = needs repair. Kept together so the chart, legend and chips agree.
const BUCKET_COLORS = {
  one_night: '#94a3b8',
  keeps_coming_back: '#f59e0b',
  still_broken: '#f43f5e',
};
const FLOW_COLORS = {
  fixed: '#10b981',
  newly_broken: '#f43f5e',
  stopped_reporting: '#64748b',
};

function countFrom(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function problemName(ruleId) {
  if (!ruleId) return 'Other problem';
  return PROBLEM_NAMES[String(ruleId).toUpperCase()] || 'Other problem';
}

function nightLabel(date) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date || ''))) return String(date || '-');
  return new Date(`${date}T00:00:00`).toLocaleDateString('en-GB', {
    weekday: 'short',
    day: 'numeric',
    month: 'short',
  });
}

function nightsText(from, to) {
  if (to <= from) return `${from} night${from === 1 ? '' : 's'}`;
  return `${from}–${to} nights`;
}

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

function downloadStreetList(streets, nightCount, stillBrokenMin, lastDate) {
  const header = [
    'Street',
    'Area',
    'Light',
    `Nights broken (of ${nightCount})`,
    'Status',
    'Broken last night',
    'Main problem',
    'Last broken',
  ];
  const lines = [header];
  streets.forEach((street) => {
    asArray(street.repeat_lanterns).forEach((lantern) => {
      lines.push([
        street.group_id,
        street.parlimen,
        lantern.lantern_id,
        lantern.broken_nights,
        lantern.broken_nights >= stillBrokenMin ? 'Still broken' : 'Keeps coming back',
        lantern.broken_last_night ? 'Yes' : 'No',
        problemName(lantern.main_rule),
        lantern.last_broken_date || '',
      ]);
    });
  });
  const blob = new Blob([lines.map((line) => line.map(csvCell).join(',')).join('\n')], {
    type: 'text/csv;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `streets-to-visit-${lastDate || 'latest'}.csv`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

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

function Panel({ title, subtitle, action, children, className = '' }) {
  return (
    <div
      className={`rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/50 ${className}`}
    >
      <div className="mb-4 flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">{title}</h4>
          {subtitle && (
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {subtitle}
            </p>
          )}
        </div>
        {action}
      </div>
      {children}
    </div>
  );
}

function LegendDot({ color, children }) {
  return (
    <span className="inline-flex items-center gap-1.5">
      <span className="h-2.5 w-2.5 shrink-0 rounded-sm" style={{ backgroundColor: color }} />
      {children}
    </span>
  );
}

function EmptyNote({ children }) {
  return (
    <div className="rounded-lg border border-slate-100 bg-slate-50 px-4 py-8 text-center text-sm font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
      {children}
    </div>
  );
}

function StackedBar({ still, keeps, max }) {
  const total = still + keeps;
  const width = max > 0 ? Math.max(4, (total / max) * 100) : 0;
  return (
    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
      <div className="flex h-full" style={{ width: `${width}%` }}>
        <div
          className="h-full"
          style={{
            width: `${total ? (still / total) * 100 : 0}%`,
            backgroundColor: BUCKET_COLORS.still_broken,
          }}
        />
        <div
          className="h-full"
          style={{
            width: `${total ? (keeps / total) * 100 : 0}%`,
            backgroundColor: BUCKET_COLORS.keeps_coming_back,
          }}
        />
      </div>
    </div>
  );
}

export default function RecurringHotspotsSection({ persistence, loading, failed, activeSection }) {
  const [expandedStreet, setExpandedStreet] = useState(null);
  const [visibleStreets, setVisibleStreets] = useState(STREET_PAGE_SIZE);
  const isActive = activeSection === 'recurring-hotspots';

  const nightCount = countFrom(persistence?.night_count);
  const stillBrokenMin = countFrom(persistence?.thresholds?.still_broken_min_nights) || 5;
  const keepsMax = Math.max(2, stillBrokenMin - 1);
  const summary = persistence?.summary || {};
  const dates = asArray(persistence?.dates);
  const lastDate = dates.at(-1);
  const streets = asArray(persistence?.streets);
  const parliaments = asArray(persistence?.parliaments);
  const problems = asArray(persistence?.problems);

  const nightsBrokenData = useMemo(() => {
    const byNights = new Map(
      asArray(persistence?.nights_broken).map((row) => [countFrom(row.nights), row]),
    );
    return Array.from({ length: nightCount }, (_, index) => {
      const nights = index + 1;
      const row = byNights.get(nights);
      return {
        name: String(nights),
        nights,
        lanterns: countFrom(row?.lanterns),
        bucket:
          nights >= stillBrokenMin
            ? 'still_broken'
            : nights >= 2
              ? 'keeps_coming_back'
              : 'one_night',
      };
    });
  }, [nightCount, persistence?.nights_broken, stillBrokenMin]);

  const flowData = useMemo(
    () =>
      asArray(persistence?.nightly_flow).map((row) => ({
        name: nightLabel(row.date),
        fixed: countFrom(row.fixed),
        newly_broken: countFrom(row.newly_broken),
        stopped_reporting: countFrom(row.stopped_reporting),
      })),
    [persistence?.nightly_flow],
  );

  const problemRows = useMemo(() => {
    // Several rule ids share one plain name (R05/R07 are both "Sensor problem").
    const byName = new Map();
    problems.forEach((row) => {
      const name = problemName(row.rule_id);
      const bucket = byName.get(name) || { name, still: 0, keeps: 0 };
      bucket.still += countFrom(row.still_broken);
      bucket.keeps += countFrom(row.keeps_coming_back);
      byName.set(name, bucket);
    });
    return [...byName.values()]
      .filter((row) => row.still + row.keeps > 0)
      .sort((a, b) => b.still + b.keeps - (a.still + a.keeps));
  }, [problems]);

  const brokenEveryNight = nightsBrokenData.at(-1)?.lanterns || 0;
  const fixed = countFrom(summary.fixed);
  const newlyBroken = countFrom(summary.newly_broken);
  const stoppedReporting = countFrom(summary.stopped_reporting);
  const fixingFaster = fixed >= newlyBroken;
  const periodText = nightCount ? `last ${nightCount} nights` : 'selected nights';
  const maxStreet = streets.reduce(
    (max, row) => Math.max(max, countFrom(row.still_broken) + countFrom(row.keeps_coming_back)),
    0,
  );
  const maxArea = parliaments.reduce(
    (max, row) => Math.max(max, countFrom(row.still_broken) + countFrom(row.keeps_coming_back)),
    0,
  );
  const maxProblem = problemRows[0] ? problemRows[0].still + problemRows[0].keeps : 0;

  let body;
  if (!persistence && failed && !loading) {
    body = (
      <EmptyNote>Could not load this section. Please refresh the page to try again.</EmptyNote>
    );
  } else if (!persistence) {
    body = <EmptyNote>Loading the {periodText}…</EmptyNote>;
  } else if (!nightCount) {
    body = <EmptyNote>No finished nights to show yet.</EmptyNote>;
  } else {
    body = (
      <>
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label="Still broken"
            value={formatNumber(summary.still_broken)}
            detail={`Broken ${stillBrokenMin} or more of the ${periodText}`}
            tone="rose"
          />
          <StatCard
            label="Keeps coming back"
            value={formatNumber(summary.keeps_coming_back)}
            detail={`Broken on ${nightsText(2, keepsMax)}`}
            tone="amber"
          />
          <StatCard
            label="On and off"
            value={formatNumber(summary.on_and_off)}
            detail="Worked again, then broke again"
            tone="violet"
          />
          <StatCard
            label="Fixed vs new"
            value={`${formatNumber(fixed)} / ${formatNumber(newlyBroken)}`}
            detail={`${formatNumber(fixed)} fixed, ${formatNumber(newlyBroken)} newly broken. ${fixingFaster ? 'More fixed than new.' : 'More new than fixed.'}`}
            tone={fixingFaster ? 'emerald' : 'rose'}
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-2">
          <Panel
            title="How many nights was each light broken?"
            subtitle={
              brokenEveryNight
                ? `${formatNumber(brokenEveryNight)} lights were broken every night`
                : `Out of the ${periodText}`
            }
          >
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart
                  data={nightsBrokenData}
                  margin={{ top: 10, right: 10, left: -10, bottom: 18 }}
                >
                  <CartesianGrid
                    strokeDasharray="3 3"
                    vertical={false}
                    stroke="#334155"
                    opacity={0.2}
                  />
                  <XAxis
                    dataKey="name"
                    tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }}
                    axisLine={false}
                    tickLine={false}
                    interval={nightCount > 14 ? 1 : 0}
                    label={{
                      value: 'Nights broken',
                      position: 'insideBottom',
                      offset: -12,
                      fill: '#94a3b8',
                      fontSize: 11,
                      fontWeight: 700,
                    }}
                  />
                  <YAxis
                    tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }}
                    axisLine={false}
                    tickLine={false}
                  />
                  <Tooltip
                    content={(props) => (
                      <CustomTooltip
                        {...props}
                        label={`Broken ${props.label} night${String(props.label) === '1' ? '' : 's'}`}
                      />
                    )}
                    cursor={{ fill: '#1e293b', opacity: 0.25 }}
                  />
                  <Bar dataKey="lanterns" name="Lights" radius={[4, 4, 0, 0]} maxBarSize={40}>
                    {nightsBrokenData.map((row) => (
                      <Cell key={row.nights} fill={BUCKET_COLORS[row.bucket]} />
                    ))}
                  </Bar>
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <LegendDot color={BUCKET_COLORS.one_night}>1 night: just watch</LegendDot>
              <LegendDot color={BUCKET_COLORS.keeps_coming_back}>
                {nightsText(2, keepsMax)}: check soon
              </LegendDot>
              <LegendDot color={BUCKET_COLORS.still_broken}>
                {nightsText(stillBrokenMin, nightCount)}: needs repair
              </LegendDot>
            </div>
          </Panel>

          <Panel
            title="Fixed vs newly broken, each night"
            subtitle="Compared with the night before"
          >
            {flowData.length ? (
              <>
                <div className="h-[220px]">
                  <ResponsiveContainer width="100%" height="100%">
                    <BarChart
                      data={flowData}
                      margin={{ top: 10, right: 10, left: -10, bottom: 18 }}
                    >
                      <CartesianGrid
                        strokeDasharray="3 3"
                        vertical={false}
                        stroke="#334155"
                        opacity={0.2}
                      />
                      <XAxis
                        dataKey="name"
                        tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 700 }}
                        axisLine={false}
                        tickLine={false}
                        interval={flowData.length > 10 ? 'preserveStartEnd' : 0}
                      />
                      <YAxis
                        tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }}
                        axisLine={false}
                        tickLine={false}
                      />
                      <Tooltip
                        content={<CustomTooltip />}
                        cursor={{ fill: '#1e293b', opacity: 0.25 }}
                      />
                      <Bar
                        dataKey="fixed"
                        name="Fixed"
                        fill={FLOW_COLORS.fixed}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                      <Bar
                        dataKey="newly_broken"
                        name="Newly broken"
                        fill={FLOW_COLORS.newly_broken}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                      <Bar
                        dataKey="stopped_reporting"
                        name="Stopped reporting"
                        fill={FLOW_COLORS.stopped_reporting}
                        radius={[4, 4, 0, 0]}
                        maxBarSize={22}
                      />
                    </BarChart>
                  </ResponsiveContainer>
                </div>
                <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <LegendDot color={FLOW_COLORS.fixed}>Fixed</LegendDot>
                  <LegendDot color={FLOW_COLORS.newly_broken}>Newly broken</LegendDot>
                  <LegendDot color={FLOW_COLORS.stopped_reporting}>
                    Stopped reporting ({formatNumber(stoppedReporting)}): not known if fixed
                  </LegendDot>
                </div>
              </>
            ) : (
              <EmptyNote>Needs at least two nights to compare.</EmptyNote>
            )}
          </Panel>
        </div>

        <Panel
          title="Streets to visit first"
          subtitle="Streets with the most lights that are still broken or keep coming back. Click a street to see its lights."
          action={
            streets.length > 0 && (
              <button
                type="button"
                onClick={() => downloadStreetList(streets, nightCount, stillBrokenMin, lastDate)}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-slate-200 bg-white px-3 py-1.5 text-xs font-black text-slate-700 transition-colors hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-white/[0.06]"
              >
                <Download className="h-3.5 w-3.5" />
                Download list
              </button>
            )
          }
        >
          {streets.length ? (
            <>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[720px] text-left text-sm">
                  <thead className="text-[11px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                    <tr className="border-b border-slate-100 dark:border-slate-800">
                      <th className="py-2 pr-3">Street</th>
                      <th className="px-3 py-2">Area</th>
                      <th className="px-3 py-2">Broken lights</th>
                      <th className="px-3 py-2 text-right">Out of</th>
                      <th className="px-3 py-2">Main problem</th>
                      <th className="py-2 pl-3 text-right">Last broken</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                    {streets.slice(0, visibleStreets).map((street) => {
                      const still = countFrom(street.still_broken);
                      const keeps = countFrom(street.keeps_coming_back);
                      const lanterns = countFrom(street.lanterns);
                      const expanded = expandedStreet === street.group_id;
                      const repeatLanterns = asArray(street.repeat_lanterns);
                      return (
                        <Fragment key={street.group_id}>
                          <tr
                            className="cursor-pointer transition-colors hover:bg-slate-50 dark:hover:bg-white/[0.03]"
                            onClick={() => setExpandedStreet(expanded ? null : street.group_id)}
                          >
                            <td className="py-3 pr-3 font-black text-slate-900 dark:text-slate-100">
                              <span className="inline-flex items-center gap-1.5">
                                {expanded ? (
                                  <ChevronDown className="h-4 w-4 text-slate-400" />
                                ) : (
                                  <ChevronRight className="h-4 w-4 text-slate-400" />
                                )}
                                {street.group_id}
                              </span>
                            </td>
                            <td className="px-3 py-3 font-semibold text-slate-600 dark:text-slate-300">
                              {street.parlimen || '-'}
                            </td>
                            <td className="px-3 py-3">
                              <div className="flex items-center gap-3">
                                <span className="w-10 shrink-0 text-base font-black text-slate-900 dark:text-white">
                                  {formatNumber(still + keeps)}
                                </span>
                                <div className="min-w-[120px] flex-1">
                                  <StackedBar still={still} keeps={keeps} max={maxStreet} />
                                  <div className="mt-1 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                    {formatNumber(still)} still broken · {formatNumber(keeps)} keep
                                    coming back
                                  </div>
                                </div>
                              </div>
                            </td>
                            <td className="px-3 py-3 text-right font-semibold text-slate-600 dark:text-slate-300">
                              {formatNumber(lanterns)} lights
                              <div className="text-[11px] font-bold text-slate-400">
                                {lanterns
                                  ? `${formatNumber(((still + keeps) / lanterns) * 100, 0)}% broken`
                                  : ''}
                              </div>
                            </td>
                            <td className="px-3 py-3 font-semibold text-slate-600 dark:text-slate-300">
                              {problemName(street.main_rule)}
                            </td>
                            <td className="py-3 pl-3 text-right font-semibold text-slate-500 dark:text-slate-400">
                              {nightLabel(street.last_broken_date)}
                            </td>
                          </tr>
                          {expanded && (
                            <tr>
                              <td
                                colSpan="6"
                                className="bg-slate-50 px-4 py-4 dark:bg-slate-950/40"
                              >
                                <div className="mb-2 text-xs font-bold text-slate-500 dark:text-slate-400">
                                  {formatNumber(repeatLanterns.length)} lights on {street.group_id}{' '}
                                  broken on 2 or more nights. The number is how many nights out of{' '}
                                  {nightCount}.
                                </div>
                                <div className="flex flex-wrap gap-1.5">
                                  {repeatLanterns.map((lantern) => {
                                    const isStill =
                                      countFrom(lantern.broken_nights) >= stillBrokenMin;
                                    return (
                                      <span
                                        key={lantern.lantern_id}
                                        title={`${problemName(lantern.main_rule)} · last broken ${nightLabel(lantern.last_broken_date)}${lantern.broken_last_night ? ' · broken last night' : ''}`}
                                        className={`inline-flex items-center gap-1 rounded-md px-2 py-1 text-xs font-black ring-1 ring-inset ${
                                          isStill
                                            ? 'bg-rose-50 text-rose-700 ring-rose-500/25 dark:bg-rose-500/10 dark:text-rose-300'
                                            : 'bg-amber-50 text-amber-700 ring-amber-500/25 dark:bg-amber-500/10 dark:text-amber-300'
                                        }`}
                                      >
                                        {lantern.lantern_id}
                                        <span className="font-bold opacity-70">
                                          {lantern.broken_nights}/{nightCount}
                                        </span>
                                      </span>
                                    );
                                  })}
                                </div>
                              </td>
                            </tr>
                          )}
                        </Fragment>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              {streets.length > visibleStreets && (
                <button
                  type="button"
                  onClick={() => setVisibleStreets((count) => count + STREET_PAGE_SIZE)}
                  className="mt-3 w-full rounded-lg border border-slate-200 py-2 text-xs font-black text-slate-600 transition-colors hover:bg-slate-50 dark:border-slate-800 dark:text-slate-300 dark:hover:bg-white/[0.04]"
                >
                  Show more streets ({formatNumber(streets.length - visibleStreets)} more)
                </button>
              )}
            </>
          ) : (
            <EmptyNote>No street has a light broken on 2 or more nights.</EmptyNote>
          )}
        </Panel>

        <div className="grid gap-6 lg:grid-cols-2">
          <Panel
            title="Areas with the most broken lights"
            subtitle="Still broken and keeps coming back, by parliament area"
          >
            {parliaments.length ? (
              <div className="space-y-3">
                {parliaments.slice(0, 11).map((row) => {
                  const still = countFrom(row.still_broken);
                  const keeps = countFrom(row.keeps_coming_back);
                  return (
                    <div key={row.parlimen}>
                      <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                        <span className="truncate font-black text-slate-700 dark:text-slate-200">
                          {row.parlimen}
                        </span>
                        <span className="shrink-0 font-bold text-slate-500 dark:text-slate-400">
                          <span className="font-black text-slate-900 dark:text-white">
                            {formatNumber(still + keeps)}
                          </span>{' '}
                          of {formatNumber(row.lanterns)} lights
                        </span>
                      </div>
                      <StackedBar still={still} keeps={keeps} max={maxArea} />
                    </div>
                  );
                })}
              </div>
            ) : (
              <EmptyNote>No area has repeat broken lights.</EmptyNote>
            )}
          </Panel>

          <Panel
            title="What is wrong with them"
            subtitle="Main problem of lights that are still broken or keep coming back"
          >
            {problemRows.length ? (
              <div className="space-y-3">
                {problemRows.map((row) => (
                  <div key={row.name}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-black text-slate-700 dark:text-slate-200">
                        {row.name}
                      </span>
                      <span className="shrink-0 font-black text-slate-900 dark:text-white">
                        {formatNumber(row.still + row.keeps)}
                      </span>
                    </div>
                    <StackedBar still={row.still} keeps={row.keeps} max={maxProblem} />
                  </div>
                ))}
              </div>
            ) : (
              <EmptyNote>No repeat problems.</EmptyNote>
            )}
            <div className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
              <LegendDot color={BUCKET_COLORS.still_broken}>Still broken</LegendDot>
              <LegendDot color={BUCKET_COLORS.keeps_coming_back}>Keeps coming back</LegendDot>
            </div>
          </Panel>
        </div>
      </>
    );
  }

  return (
    <NightReportSection
      id="recurring-hotspots"
      number="03"
      title="Lights That Keep Breaking"
      subtitle={`${nightCount ? `Last ${nightCount} nights` : 'Selected nights'}: which lights stay broken, which keep coming back, and which streets to visit first`}
      icon={AlertTriangle}
      active={isActive}
    >
      <div className="mt-6 space-y-6">{body}</div>
    </NightReportSection>
  );
}
