/* eslint-disable react/prop-types */
import GlowingCard from '../../../components/common/GlowingCard';
import NightSectionsTimeline from './NightSectionsTimeline';
import { CHART_TOOLTIP_CURSOR, NIGHT_HISTORY_CHART_TITLES } from '../statisticsConstants';
import { formatDate } from '../statisticsFormatters';
import { CustomTooltip, Section } from './StatisticsPrimitives';
import { ResponsiveContainer } from './StatisticsResponsiveContainer';
import { Download, Moon } from 'lucide-react';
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

/*
 * Moved verbatim out of StatisticsPage.jsx (11 Nov 2026, codebase quality
 * pass): every value it reads is a prop of the same name.
 */
export default function NightHistorySection({
  displayScope,
  exportHistoricalArchiveCsv,
  hasHistoricalLateOn,
  hasHistoricalUptime,
  historicalNightDays,
  historicalNightLabel,
  latestHistoricalNightDate,
  latestHistoricalNightStartDate,
  missingHistoricalNightDates,
  nightHistoryError,
  nightHistoryLoading,
  nightTrend,
  period,
  statisticsQuery,
}) {
  return (
    <Section
      id="night-history"
      title={`${historicalNightLabel} Night History`}
      subtitle={`${displayScope}: stored nightly operation rows from night_operation_lantern_daily`}
      icon={Moon}
    >
      <div className="mb-4 flex flex-col gap-3 rounded-xl border border-cyan-400/20 bg-cyan-400/[0.06] p-4 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <div className="text-sm font-black text-slate-900 dark:text-white">
            {historicalNightDays}-day report export
          </div>
          <div className="mt-1 text-xs font-semibold text-slate-500">
            Download the historical data represented in the visualizations below.
          </div>
        </div>
        <button
          type="button"
          onClick={exportHistoricalArchiveCsv}
          disabled={!nightTrend.length}
          className="inline-flex h-10 shrink-0 items-center justify-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-4 text-xs font-black text-cyan-700 dark:text-cyan-200 transition hover:bg-cyan-400/15 disabled:opacity-40"
        >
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
              <div className="mb-3 text-sm font-black text-slate-900 dark:text-white">
                {chartTitle}
              </div>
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
      ) : nightHistoryError ? (
        <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100/60 dark:bg-slate-950/40 px-4 text-center">
          <div className="flex flex-col items-center gap-3 text-xs font-bold text-slate-500 dark:text-slate-400">
            Could not load the last {historicalNightDays} nights. The server may be busy.
            <button
              type="button"
              onClick={() => statisticsQuery.refetch()}
              className="inline-flex h-8 items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-3 text-xs font-black text-cyan-700 dark:text-cyan-200 transition hover:bg-cyan-400/15"
            >
              Try again
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 xl:grid-cols-2">
          <GlowingCard
            glowColor="56 189 248"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4 xl:col-span-2"
          >
            <div className="mb-3">
              <div className="text-sm font-black text-slate-900 dark:text-white">
                Night Outcome Timeline
              </div>
              <div className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Dates are the night-ending morning in MYT
                {latestHistoricalNightDate && latestHistoricalNightStartDate
                  ? ` · ${formatDate(latestHistoricalNightDate)} covers ${formatDate(latestHistoricalNightStartDate)} 19:00 → ${formatDate(latestHistoricalNightDate)} 07:00`
                  : ''}
              </div>
              {missingHistoricalNightDates.length > 0 && (
                <div className="mt-2 rounded-md border border-amber-400/35 bg-amber-400/10 px-2.5 py-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                  Missing stored nightly aggregate:{' '}
                  {missingHistoricalNightDates.map(formatDate).join(', ')}
                </div>
              )}
            </div>
            <NightSectionsTimeline rows={nightTrend} missingDates={missingHistoricalNightDates} />
          </GlowingCard>

          <GlowingCard
            glowColor="245 158 11"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4"
          >
            <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">
              Daily Late ON
            </div>
            <div className="mb-3 text-xs font-semibold text-slate-500">
              Lanterns first switching ON after their timetable expected-on grace window for each
              night.
            </div>
            {hasHistoricalLateOn ? (
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={nightTrend}>
                    <CartesianGrid
                      stroke="#cbd5e1"
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeDasharray="3 6"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      minTickGap={period === '30days' ? 24 : 8}
                      tick={{ fill: '#64748b', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      allowDecimals={false}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                    <Bar
                      dataKey="lateOn"
                      name="Late ON"
                      fill="#f59e0b"
                      radius={[6, 6, 0, 0]}
                      maxBarSize={34}
                    />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            ) : (
              <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/40 px-4 text-center text-sm font-bold text-slate-500 dark:text-slate-400">
                No daily Late ON history was returned for this period.
              </div>
            )}
          </GlowingCard>

          <GlowingCard
            glowColor="52 211 153"
            className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4"
          >
            <div className="mb-1 text-sm font-black text-slate-900 dark:text-white">
              Daily Telemetry Reporting Rate
            </div>
            {/* This series is operational_uptime_pct / uptime_pct, which the
              backend returns equal to heartbeat_reporting_rate_pct. It has
              never been lit time, so it is no longer titled as though it
              were, and the bare 95% line no longer implies an uptime SLA. */}
            <div className="mb-3 text-xs font-semibold text-slate-500">
              Share of lanterns that reported telemetry each night. Not a lit rate.
            </div>
            {hasHistoricalUptime ? (
              <div className="h-[300px]">
                <ResponsiveContainer width="100%" height="100%">
                  <LineChart data={nightTrend}>
                    <CartesianGrid
                      stroke="#cbd5e1"
                      className="stroke-slate-200 dark:stroke-slate-800"
                      strokeDasharray="3 6"
                      vertical={false}
                    />
                    <XAxis
                      dataKey="label"
                      minTickGap={period === '30days' ? 24 : 8}
                      tick={{ fill: '#64748b', fontSize: 10 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <YAxis
                      domain={[0, 100]}
                      tickFormatter={(value) => `${value}%`}
                      tick={{ fill: '#64748b', fontSize: 11 }}
                      axisLine={false}
                      tickLine={false}
                    />
                    <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                    <ReferenceLine y={95} stroke="#f59e0b" strokeDasharray="5 5" />
                    <Line
                      type="monotone"
                      dataKey="uptime"
                      name="Reporting rate %"
                      stroke="#34d399"
                      strokeWidth={3}
                      connectNulls={false}
                      dot={{ r: 3, fill: '#34d399' }}
                      activeDot={{ r: 5 }}
                    />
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
  );
}
