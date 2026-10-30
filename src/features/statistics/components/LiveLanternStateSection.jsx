/* eslint-disable react/prop-types */
import { useMemo } from 'react';
import {
  PieChart,
  Pie,
  Cell,
  Tooltip,
  ResponsiveContainer as RechartsResponsiveContainer,
} from 'recharts';
import {
  Activity,
  AlertTriangle,
  CheckCircle2,
  Radio,
  ShieldAlert,
  ShieldCheck,
  MapPin,
} from 'lucide-react';
import GlowingCard from '../../../components/common/GlowingCard';
import GlowingBadge from '../../../components/common/GlowingBadge';
import LazyChartMount from './LazyChartMount';
import { Section, CustomTooltip } from './StatisticsPrimitives';
import { formatNumber, formatPercent } from '../statisticsFormatters';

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

export default function LiveLanternStateSection({
  liveMetrics,
  livePieData,
  incidents = [],
  displayScope,
  selectedParliament,
}) {
  // Sort pie data for cleaner legend rendering
  const sortedPieData = useMemo(() => {
    return [...livePieData].sort((a, b) => b.value - a.value);
  }, [livePieData]);

  // Keep the summary focused on the two decisions operators make first:
  // "How much of the network is reachable?" and "What needs attention?"
  const total = Number(liveMetrics.total) || 0;
  const offline = Number(liveMetrics.offline) || 0;
  const reachable = Math.max(0, total - offline);
  const avail = Number(liveMetrics.availability) || 0;
  const isHealthyAvail = avail >= 90;
  const isWarningAvail = avail >= 70 && avail < 90;
  const availabilityLabel = isHealthyAvail
    ? 'Healthy'
    : isWarningAvail
      ? 'Needs attention'
      : 'Degraded';
  const availabilityColor = isHealthyAvail
    ? 'text-emerald-600 dark:text-emerald-400'
    : isWarningAvail
      ? 'text-amber-600 dark:text-amber-400'
      : 'text-rose-600 dark:text-rose-400';
  const availabilityBarColor = isHealthyAvail
    ? 'bg-emerald-500'
    : isWarningAvail
      ? 'bg-amber-500'
      : 'bg-rose-500';
  const hardwareFaults =
    (Number(liveMetrics.faulty) || 0) +
    (Number(liveMetrics.node_fault) || 0) +
    (Number(liveMetrics.sensor_fault) || 0);
  const controlAndSensorFaults =
    (Number(liveMetrics.node_fault) || 0) + (Number(liveMetrics.sensor_fault) || 0);
  /*
   * The "Active backend rules - first valid heartbeat" chips were removed from
   * this section.
   *
   * They read summary.rule_counts, which is each lantern's latched rule from
   * its most recent VALID heartbeat, however old that is. On a fleet where 36%
   * of lanterns sent no heartbeat at all last night and the average was ~6 per
   * night, that is not a statement about now. Measured against the very same
   * live summary object: status counts reported 4 current faults
   * (supply_fault 4, everything else 0) while rule_counts totalled 5,498 --
   * two numbers from one payload, three orders of magnitude apart, sitting
   * side by side in a section titled real-time operational health.
   *
   * The counts are still exported (see the Excel section in StatisticsPage,
   * where each is labelled "Backend Rule Rnn"), because as a fleet-wide
   * diagnostic of what is latched they are genuinely useful -- just not as a
   * live figure. See [[stale-lantern-keeps-rule-id-lifecycle-unknown]].
   */
  return (
    <Section
      id="live-lantern-state"
      title="Live Lantern State"
      subtitle={`${displayScope}: real-time network operational health, availability, and fault telemetry`}
      icon={Activity}
    >
      <div className="space-y-4">
        {/* A single reading order: network health first, then issues requiring action. */}
        <div className="grid gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.75fr)]">
          <GlowingCard
            glowColor={
              isHealthyAvail ? '52 211 153' : isWarningAvail ? '251 191 36' : '251 113 133'
            }
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    </span>
                    <span className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                      Live network health
                    </span>
                  </div>
                  <h4 className="mt-2 text-lg font-black text-slate-900 dark:text-white">
                    Network availability
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {selectedParliament ? 'Selected parliament zone' : 'All 11 parliament zones'}
                  </p>
                </div>
                <div
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${
                    isHealthyAvail
                      ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                      : isWarningAvail
                        ? 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                        : 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {availabilityLabel}
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex items-end gap-3">
                    <span
                      className={`text-5xl font-black leading-none tracking-tight ${availabilityColor}`}
                    >
                      {avail}%
                    </span>
                    <span className="pb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {formatNumber(reachable)} reachable
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Radio className="h-3.5 w-3.5 text-cyan-500" />
                    Updated from live telemetry
                  </div>
                </div>
                <div className="mt-4 h-2.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800">
                  <div
                    className={`h-full rounded-full transition-[width] duration-500 ${availabilityBarColor}`}
                    style={{ width: `${Math.min(100, Math.max(0, avail))}%` }}
                  />
                </div>
                <div className="mt-2 flex justify-between text-[11px] font-medium text-slate-400">
                  <span>Reachable</span>
                  <span>{formatNumber(offline)} offline</span>
                </div>
              </div>

              <div className="grid grid-cols-3 divide-x divide-slate-200 rounded-xl border border-slate-200 bg-slate-50/80 dark:divide-slate-800 dark:border-slate-800 dark:bg-slate-950/35">
                <div className="min-w-0 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                    Total
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">
                    {formatNumber(total)}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500">
                    Monitored lanterns
                  </div>
                </div>
                <div className="min-w-0 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-emerald-600 dark:text-emerald-400">
                    Active
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">
                    {formatNumber(liveMetrics.active)}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500">
                    {formatNumber(liveMetrics.on)} on · {formatNumber(liveMetrics.dim)} dim
                  </div>
                </div>
                <div className="min-w-0 p-3.5">
                  <div className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                    Off
                  </div>
                  <div className="mt-1 text-xl font-black text-slate-900 dark:text-white">
                    {formatNumber(liveMetrics.off)}
                  </div>
                  <div className="mt-0.5 truncate text-[10px] text-slate-500">
                    {formatPercent(liveMetrics.off, total)} of network
                  </div>
                </div>
              </div>
            </div>
          </GlowingCard>

          <div className="rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="h-4 w-4" />
                  <span className="text-[11px] font-black uppercase tracking-[0.16em]">
                    Attention required
                  </span>
                </div>
                <h4 className="mt-2 text-lg font-black text-slate-900 dark:text-white">
                  Current issues
                </h4>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  Highest priority first
                </p>
              </div>
              <span className="rounded-lg bg-amber-500/10 px-2.5 py-1 text-xs font-black text-amber-600 dark:text-amber-400">
                {formatNumber(hardwareFaults)} hardware
              </span>
            </div>

            <div className="mt-4 divide-y divide-slate-200 dark:divide-slate-800">
              {[
                {
                  label: 'Critical lanterns',
                  detail: 'Severe condition',
                  value: liveMetrics.critical,
                  dot: 'bg-rose-500',
                  valueClass: 'text-rose-600 dark:text-rose-400',
                },
                {
                  label: 'Blackout groups',
                  detail: 'Confirmed Jalan / group',
                  value: liveMetrics.blackout,
                  dot: 'bg-rose-500',
                  valueClass: 'text-rose-600 dark:text-rose-400',
                },
                {
                  label: 'Lantern faults',
                  detail: 'Hardware fault',
                  value: liveMetrics.faulty,
                  dot: 'bg-amber-500',
                  valueClass: 'text-amber-600 dark:text-amber-400',
                },
                {
                  label: 'Supply faults',
                  detail: 'Power interruption',
                  value: liveMetrics.power_loss,
                  dot: 'bg-blue-500',
                  valueClass: 'text-blue-600 dark:text-blue-400',
                },
                {
                  label: 'Control & sensor',
                  detail: `${formatNumber(liveMetrics.node_fault)} node · ${formatNumber(liveMetrics.sensor_fault)} sensor`,
                  value: controlAndSensorFaults,
                  dot: 'bg-violet-500',
                  valueClass: 'text-violet-600 dark:text-violet-400',
                },
              ].map((item) => (
                <div
                  key={item.label}
                  className="flex items-center justify-between gap-3 py-3 first:pt-1 last:pb-0"
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${item.dot}`} />
                    <div className="min-w-0">
                      <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-200">
                        {item.label}
                      </div>
                      <div className="truncate text-[10px] text-slate-400">{item.detail}</div>
                    </div>
                  </div>
                  <span
                    className={`text-lg font-black tabular-nums ${Number(item.value) === 0 ? 'text-slate-400' : item.valueClass}`}
                  >
                    {formatNumber(item.value)}
                  </span>
                </div>
              ))}
            </div>

            <div className="mt-4 flex items-center justify-between rounded-xl border border-amber-500/20 bg-amber-500/[0.06] px-3.5 py-2.5">
              <div>
                <div className="text-[10px] font-bold uppercase tracking-wider text-amber-600 dark:text-amber-400">
                  Schedule anomaly
                </div>
                <div className="mt-0.5 text-[10px] text-slate-500">Day burners detected</div>
              </div>
              <span className="text-lg font-black text-amber-600 dark:text-amber-400">
                {formatNumber(liveMetrics.day_burner)}
              </span>
            </div>
          </div>
        </div>

        {/* Charts & Incidents Grid */}
        <div className="grid gap-4 xl:grid-cols-[400px_minmax(0,1fr)]">
          {/* Donut Chart & Distribution Breakdown */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between mb-2">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  Live State Distribution
                </h4>
                <p className="text-[11px] text-slate-500">Network ratio across status categories</p>
              </div>
              <span className="px-2 py-0.5 text-[10px] font-bold rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400">
                {livePieData.length} STATES
              </span>
            </div>

            {/* Donut Chart with Center Text */}
            <div className="relative h-[210px]">
              <ResponsiveContainer width="100%" height="100%">
                <PieChart>
                  <Pie
                    data={sortedPieData}
                    dataKey="value"
                    nameKey="name"
                    innerRadius={62}
                    outerRadius={92}
                    paddingAngle={3}
                    stroke="none"
                  >
                    {sortedPieData.map((entry) => (
                      <Cell key={entry.name} fill={entry.fill} />
                    ))}
                  </Pie>
                  <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
                </PieChart>
              </ResponsiveContainer>
              <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
                <span className="text-2xl font-black tracking-tight text-slate-900 dark:text-white">
                  {formatNumber(total)}
                </span>
                <span className="text-[10px] font-bold uppercase tracking-wider text-slate-400">
                  TOTAL LANTERNS
                </span>
              </div>
            </div>

            {/* Distribution Legend List */}
            <div className="mt-3 space-y-1.5 max-h-[180px] overflow-y-auto pr-1">
              {sortedPieData.map((item) => {
                const pct = total > 0 ? ((item.value / total) * 100).toFixed(1) : '0.0';
                return (
                  <div
                    key={item.name}
                    className="flex items-center justify-between text-xs py-1 px-2 rounded-lg bg-slate-50 dark:bg-slate-800/40 border border-slate-100 dark:border-slate-800/60"
                  >
                    <div className="flex items-center gap-2">
                      <span
                        className="w-2.5 h-2.5 rounded-full shrink-0"
                        style={{ backgroundColor: item.fill }}
                      />
                      <span className="font-semibold text-slate-700 dark:text-slate-300">
                        {item.name}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <span className="font-black text-slate-900 dark:text-white">
                        {formatNumber(item.value)}
                      </span>
                      <span className="text-[10px] font-medium text-slate-400 w-10 text-right">
                        {pct}%
                      </span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>

          {/* Active Incidents Feed */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white/80 dark:bg-slate-900/60 p-4 flex flex-col justify-between shadow-xs">
            <div className="flex items-center justify-between mb-3">
              <div>
                <h4 className="text-sm font-black text-slate-900 dark:text-white">
                  Active Incidents in Scope
                </h4>
                <p className="text-[11px] text-slate-500">
                  Live operational clusters and fault alerts requiring response
                </p>
              </div>
              <span
                className={`px-2.5 py-0.5 text-xs font-black rounded-full ${
                  incidents.length > 0
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400 border border-rose-500/30'
                    : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/30'
                }`}
              >
                {incidents.length} ACTIVE
              </span>
            </div>

            <div className="grid gap-2.5 md:grid-cols-2 min-h-[300px]">
              {incidents.length > 0 ? (
                incidents.slice(0, 6).map((incident) => {
                  const isPowerLoss = String(incident.type || '')
                    .toLowerCase()
                    .includes('power');
                  const glowColor = isPowerLoss ? '59 130 246' : '239 68 68';

                  return (
                    <GlowingCard
                      key={incident.id || `${incident.zone}-${incident.type}`}
                      glowColor={glowColor}
                      className="rounded-xl border border-rose-500/20 bg-rose-500/[0.04] dark:bg-rose-950/20 p-3 flex flex-col justify-between gap-2"
                    >
                      <div className="space-y-1">
                        <div className="flex items-start justify-between gap-2">
                          <span className="text-xs font-black text-slate-900 dark:text-white break-words line-clamp-1">
                            {incident.title || incident.zone || 'Incident'}
                          </span>
                          <GlowingBadge status={incident.type || 'FAULT'}>
                            {incident.type || 'issue'}
                          </GlowingBadge>
                        </div>
                      </div>

                      <div className="flex items-center justify-between text-xs pt-2 border-t border-rose-500/10 text-slate-500 dark:text-slate-400">
                        <div className="flex items-center gap-1 text-[11px] font-semibold text-rose-700 dark:text-rose-300">
                          <AlertTriangle className="w-3.5 h-3.5" />
                          <span>
                            {formatNumber(incident.count)} affected (
                            {formatPercent(incident.count, total)})
                          </span>
                        </div>
                        <div className="flex items-center gap-1 text-[10px] font-bold text-slate-400">
                          <MapPin className="w-3 h-3 text-slate-400" />
                          <span>{incident.parlimen || 'KL'}</span>
                        </div>
                      </div>
                    </GlowingCard>
                  );
                })
              ) : (
                <div className="md:col-span-2 rounded-xl border border-emerald-500/20 bg-emerald-500/5 p-8 text-center flex flex-col items-center justify-center gap-2">
                  <div className="w-10 h-10 rounded-full bg-emerald-500/15 flex items-center justify-center text-emerald-500 border border-emerald-500/30">
                    <CheckCircle2 className="w-6 h-6" />
                  </div>
                  <div className="text-sm font-black text-emerald-700 dark:text-emerald-300">
                    No Active Incidents
                  </div>
                  <div className="text-xs text-slate-500 dark:text-slate-400 max-w-sm">
                    All monitored lantern clusters in the selected scope are operating normally with
                    no active fault clusters reported.
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
