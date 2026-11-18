/* eslint-disable react/prop-types */
import GlowingBadge from '../../../components/common/GlowingBadge';
import GlowingCard from '../../../components/common/GlowingCard';
import { SWITCH_ON_PROBLEM_BADGES } from '../statisticsConstants';
import { formatMalaysiaTime, formatNumber, number } from '../statisticsFormatters';
import { isStandingEarlyOff, switchOnProblems } from '../switchOnEvidence';
import { getRowExpectedOnLabel } from '../switchOnTiming';
import { Shimmer, TableLoadingRows } from './NightOverview';
import { NightReportSection, StatCard } from './StatisticsPrimitives';
import { CheckCircle2, Clock3, Moon, PowerOff, ShieldCheck } from 'lucide-react';

/*
 * Moved verbatim out of StatisticsPage.jsx (11 Nov 2026, codebase quality
 * pass): every value it reads is a prop of the same name.
 */
export default function NightSwitchOnSection({
  activeNightSection,
  nightLanternsLoading,
  nightLoading,
  onByCutoffCount,
  onByCutoffPct,
  switchOnProblemLanterns,
  switchOnTiming,
  turnOnAnalysis,
  turnOnBusiestHour,
  turnOnLanterns,
  turnOnTimelineByHour,
}) {
  return (
    <NightReportSection
      id="night-switch-on"
      number="02"
      title="Switch-On Timeline"
      subtitle="Review when each lantern first switched on and separate normal switch-on, Late On, Never On, and No Data evidence."
      icon={Clock3}
      active={activeNightSection === 'night-switch-on'}
    >
      <GlowingCard
        glowColor="251 191 36"
        className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-900/50 p-4"
      >
        <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="text-sm font-black text-slate-900 dark:text-white">
              Switch-On Timeline Analysis
            </div>
            <div className="mt-1 text-xs font-semibold text-slate-500">
              {switchOnTiming.explanation} OFF readings after the cutoff do not change the first-on
              result.
            </div>
          </div>
        </div>

        <div className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-5">
          <StatCard
            loading={nightLoading}
            icon={CheckCircle2}
            label={switchOnTiming.onTimeLabel}
            value={formatNumber(turnOnAnalysis.on_time)}
            detail={`${formatNumber(turnOnAnalysis.on_time_pct, 1)}% on within expected window`}
            tone="emerald"
          />
          <StatCard
            loading={nightLoading}
            icon={Clock3}
            label={switchOnTiming.lateOnLabel}
            value={formatNumber(turnOnAnalysis.late_on)}
            detail={`${formatNumber(turnOnAnalysis.late_on_pct, 1)}% switched on late`}
            tone="amber"
          />
          <StatCard
            loading={nightLoading}
            icon={PowerOff}
            label="Early OFF 05:00-07:00"
            value={formatNumber(turnOnAnalysis.early_off)}
            detail={`${number(turnOnAnalysis.early_off) === 1 ? 'lantern' : 'lanterns'} without power before the 07:00 switch-off`}
            tone="rose"
          />
          <StatCard
            loading={nightLoading}
            icon={Moon}
            label={switchOnTiming.neverOnLabel}
            value={formatNumber(turnOnAnalysis.never_on)}
            detail={`${formatNumber(turnOnAnalysis.never_on_pct, 1)}% remained off`}
            tone="rose"
          />
          <StatCard
            loading={nightLoading}
            icon={ShieldCheck}
            label={switchOnTiming.onByCutoffLabel}
            value={`${formatNumber(onByCutoffPct, 1)}%`}
            detail={`${formatNumber(onByCutoffCount)} of ${formatNumber(turnOnAnalysis.total_lanterns)} lanterns`}
            tone="cyan"
          />
        </div>

        <div className="mt-4 grid gap-4 2xl:grid-cols-[minmax(0,0.9fr)_minmax(620px,1.1fr)]">
          <div className="rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-100 dark:bg-slate-950/45 p-3">
            <div className="mb-3 text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
              Hourly first ON distribution
            </div>
            <div className="space-y-2">
              {/* One bar per hour, one colour: how many lanterns switched on in it.
                  Lengths are relative to the busiest hour. */}
              {nightLoading &&
                Array.from({ length: 12 }, (_, index) => (
                  <div key={index} aria-hidden="true">
                    <div className="mb-1 flex items-center justify-between gap-3">
                      <Shimmer className="h-2.5 w-10" />
                      <Shimmer className="h-2.5 w-16" />
                    </div>
                    <div className="h-2 animate-pulse rounded-full bg-slate-200 dark:bg-slate-800" />
                  </div>
                ))}
              {!nightLoading &&
                turnOnTimelineByHour.map((bucket) => (
                  <div key={bucket.label}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-[10px] font-bold">
                      <span className="text-slate-600 dark:text-slate-300">{bucket.label}</span>
                      <span className="text-slate-500">
                        {formatNumber(bucket.lanterns)}{' '}
                        {bucket.lanterns === 1 ? 'lantern' : 'lanterns'}
                      </span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                      <div
                        className="h-full rounded-full bg-emerald-400 transition-all duration-500"
                        style={{
                          width: `${bucket.lanterns ? Math.max(2, (bucket.lanterns / turnOnBusiestHour) * 100) : 0}%`,
                        }}
                      />
                    </div>
                  </div>
                ))}
            </div>
          </div>

          <div className="overflow-hidden rounded-lg border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950/45">
            <div className="border-b border-slate-200 dark:border-slate-800 px-3 py-3">
              <div className="text-xs font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
                Lanterns with a switch-on problem
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                {nightLanternsLoading
                  ? 'Loading the lanterns that switched on late, stayed off all night, or lost power between 05:00 and 07:00…'
                  : `${formatNumber(switchOnProblemLanterns.length)} ${switchOnProblemLanterns.length === 1 ? 'lantern' : 'lanterns'} switched on late, stayed off all night, or lost power between 05:00 and 07:00`}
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
                  {nightLanternsLoading ? (
                    <TableLoadingRows columns={8} />
                  ) : switchOnProblemLanterns.length ? (
                    switchOnProblemLanterns.slice(0, 250).map((row) => (
                      <tr
                        key={`${row.eui64}-${row.lantern_id}`}
                        className="hover:bg-slate-100 dark:hover:bg-white/[0.03]"
                      >
                        <td className="px-3 py-2.5">
                          <div className="font-black text-slate-900 dark:text-white">
                            {row.lantern_id || row.eui64}
                          </div>
                          <div className="font-mono text-[9px] text-slate-500 dark:text-slate-600">
                            {row.eui64}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-semibold text-slate-600 dark:text-slate-400">
                          {row.group_id || 'Unassigned'}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">
                          {getRowExpectedOnLabel(row)}
                        </td>
                        <td className="px-3 py-2.5">
                          <div className="flex flex-wrap gap-1">
                            {switchOnProblems(row).map((problem) => (
                              <GlowingBadge
                                key={problem}
                                status={SWITCH_ON_PROBLEM_BADGES[problem].status}
                                className={SWITCH_ON_PROBLEM_BADGES[problem].className}
                              >
                                {SWITCH_ON_PROBLEM_BADGES[problem].label}
                              </GlowingBadge>
                            ))}
                          </div>
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">
                          {row.first_on_at ? formatMalaysiaTime(row.first_on_at) : '--'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-slate-500 dark:text-slate-400">
                          {row.turn_on_delay_minutes == null
                            ? '--'
                            : `${formatNumber(row.turn_on_delay_minutes, 1)} min`}
                        </td>
                        <td className="px-3 py-2.5 font-bold text-slate-700 dark:text-slate-300">
                          {row.early_off_at
                            ? `${isStandingEarlyOff(row) ? 'Out since ' : ''}${formatMalaysiaTime(row.early_off_at)}`
                            : '--'}
                        </td>
                        <td className="px-3 py-2.5 text-right font-bold text-rose-600 dark:text-rose-300">
                          {row.early_off_event_count
                            ? formatNumber(row.early_off_event_count)
                            : '--'}
                        </td>
                      </tr>
                    ))
                  ) : (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-3 py-8 text-center font-semibold text-slate-500"
                      >
                        {turnOnLanterns.length
                          ? 'No lantern switched on late, stayed off all night or lost power early.'
                          : 'No stored switch-on or early-off analysis is available.'}
                      </td>
                    </tr>
                  )}
                  {switchOnProblemLanterns.length > 250 && (
                    <tr>
                      <td
                        colSpan={8}
                        className="px-3 py-4 text-center text-xs font-semibold text-slate-500"
                      >
                        Showing first 250 of {formatNumber(switchOnProblemLanterns.length)}{' '}
                        lanterns. Export to view all.
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      </GlowingCard>
    </NightReportSection>
  );
}
