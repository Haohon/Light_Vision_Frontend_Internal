/* eslint-disable react/prop-types */
import { useMemo } from 'react';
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
import { AlertTriangle } from 'lucide-react';
import { NightReportSection, StatCard, CustomTooltip } from './StatisticsPrimitives';
import LazyChartMount from './LazyChartMount';
import { formatNumber } from '../statisticsFormatters';
import { asArray } from '../../../api/client';

const INITIAL_CHART_DIMENSION = { width: 1, height: 1 };
const SOURCE_LABELS = {
  s5: 'S5',
  selmos: 'SELMOS',
};

function countFrom(value) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function labelForSource(value) {
  return SOURCE_LABELS[String(value || '').toLowerCase()] || 'S5';
}

function mergeSourceCounts(target, sourceCounts = {}, fallbackSource = 's5', fallbackCount = 0) {
  const entries = Object.entries(sourceCounts || {});
  if (!entries.length) {
    target[fallbackSource] = (target[fallbackSource] || 0) + countFrom(fallbackCount);
    return;
  }
  entries.forEach(([source, value]) => {
    const key = String(source || fallbackSource).toLowerCase();
    target[key] = (target[key] || 0) + countFrom(value);
  });
}

function sourceAffectedCount(row, source) {
  return countFrom(row.source_affected_counts?.[source] ?? row.source_counts?.[source]);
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

export default function RecurringHotspotsSection({ repeatedFaults, nightTrend, activeSection }) {
  const rows = asArray(repeatedFaults?.rows);
  const dailyByParliamentRows = asArray(repeatedFaults?.daily_by_parliament);
  const isActive = activeSection === 'recurring-hotspots';

  const metrics = useMemo(() => {
    const totalHotspots = rows.length;
    let maxConcentration = 0;
    let highestZone = 'N/A';
    let totalAffected = 0;
    let totalSamples = 0;
    const sourceCounts = { ...(repeatedFaults?.source_counts || {}) };
    const dailyRows = dailyByParliamentRows;
    const sourceAffectedCounts = {};

    if (dailyRows.length) {
      dailyRows.forEach((row) => {
        totalAffected += countFrom(row.affected_lanterns ?? row.faults);
        totalSamples += countFrom(row.fault_samples ?? row.faults);
        mergeSourceCounts(sourceAffectedCounts, row.source_affected_counts, 's5', row.affected_lanterns ?? row.faults);
      });
    }
    
    const zoneMap = new Map();
    rows.forEach(row => {
      const occurrences = countFrom(row.occurrences);
      const affected = countFrom(row.affected_lanterns || occurrences);
      if (!dailyRows.length) {
        totalAffected += affected;
        totalSamples += occurrences;
        mergeSourceCounts(sourceAffectedCounts, row.source_affected_counts, row.source || 's5', affected);
      }
      const zone = row.parlimen || row.zone || 'Unknown';
      const count = (zoneMap.get(zone) || 0) + affected;
      zoneMap.set(zone, count);
      if (!repeatedFaults?.source_counts) {
        mergeSourceCounts(sourceCounts, row.source_counts, row.source || 's5', occurrences);
      }
      if (count > maxConcentration) {
        maxConcentration = count;
        highestZone = zone;
      }
    });

    const sortedZones = [...zoneMap.entries()].sort((a, b) => b[1] - a[1]);
    const top3Count = sortedZones.slice(0, 3).reduce((sum, [, count]) => sum + count, 0);
    const top3Share = totalAffected > 0 ? (top3Count / totalAffected) * 100 : 0;

    return {
      totalHotspots,
      highestZone,
      totalAffected,
      totalSamples,
      top3Share,
      sourceCounts,
      sourceAffectedCounts,
      concentrationData: sortedZones.slice(0, 10).map(([name, value]) => ({ name, value }))
    };
  }, [dailyByParliamentRows, repeatedFaults?.source_counts, rows]);

  const topLocations = useMemo(() => {
    return rows
      .map(row => ({
        name: row.jalan_id || row.zone || 'Unknown',
        faults: countFrom(row.affected_lanterns ?? row.occurrences),
        samples: countFrom(row.occurrences),
        s5: sourceAffectedCount(row, 's5'),
        selmos: sourceAffectedCount(row, 'selmos'),
        zone: row.parlimen || row.zone || '-',
        issue: row.top_warning_type ? row.top_warning_type.replace(/_/g, ' ') : '-',
        lastSeen: row.latest_warning_at,
      }))
      .sort((a, b) => b.faults - a.faults)
      .slice(0, 6);
  }, [rows]);

  const dailyParliamentData = useMemo(() => {
    if (dailyByParliamentRows.length) {
      const byDate = new Map();
      dailyByParliamentRows.forEach((row) => {
        const key = row.date || 'Unknown';
        const bucket = byDate.get(key) || { date: key, faults: 0, s5: 0, selmos: 0 };
        bucket.faults += countFrom(row.affected_lanterns ?? row.faults);
        bucket.s5 += countFrom(row.source_affected_counts?.s5 ?? row.source_counts?.s5);
        bucket.selmos += countFrom(row.source_affected_counts?.selmos ?? row.source_counts?.selmos);
        byDate.set(key, bucket);
      });
      return [...byDate.values()]
        .sort((a, b) => String(a.date).localeCompare(String(b.date)))
        .map((row) => ({
          name: /^\d{4}-\d{2}-\d{2}$/.test(String(row.date))
            ? new Date(`${row.date}T00:00:00`).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
            : row.date,
          faults: row.faults,
          s5: row.s5,
          selmos: row.selmos,
        }));
    }
    return asArray(nightTrend?.rows).map(row => ({
      name: new Date(row.date).toLocaleDateString('en-US', { weekday: 'short' }),
      faults: row.fault != null
        ? countFrom(row.fault)
        : countFrom(row.critical) + countFrom(row.lantern_faults ?? row.lantern_fault) + countFrom(row.supply_fault) + countFrom(row.node_fault) + countFrom(row.sensor_fault) + countFrom(row.day_burner) + countFrom(row.asset_fault),
      s5: row.fault != null
        ? countFrom(row.fault)
        : countFrom(row.critical) + countFrom(row.lantern_faults ?? row.lantern_fault) + countFrom(row.supply_fault) + countFrom(row.node_fault) + countFrom(row.sensor_fault) + countFrom(row.day_burner) + countFrom(row.asset_fault),
      selmos: 0,
    }));
  }, [dailyByParliamentRows, nightTrend]);

  const topDailyParliamentRows = useMemo(() => (
    dailyByParliamentRows
      .slice()
      .sort((a, b) => (
        String(b.date || '').localeCompare(String(a.date || ''))
        || countFrom(b.affected_lanterns ?? b.faults) - countFrom(a.affected_lanterns ?? a.faults)
      ))
      .slice(0, 12)
  ), [dailyByParliamentRows]);

  const latestNightRows = useMemo(() => {
    if (!dailyByParliamentRows.length) return [];
    const latestDate = dailyByParliamentRows
      .map((row) => String(row.date || ''))
      .filter(Boolean)
      .sort()
      .at(-1);
    return dailyByParliamentRows
      .filter((row) => String(row.date || '') === latestDate)
      .sort((a, b) => countFrom(b.affected_lanterns ?? b.faults) - countFrom(a.affected_lanterns ?? a.faults))
      .slice(0, 6);
  }, [dailyByParliamentRows]);

  const latestNightTotal = latestNightRows.reduce((sum, row) => sum + countFrom(row.affected_lanterns ?? row.faults), 0);

  const sourceSummary = useMemo(() => (
    Object.entries(metrics.sourceAffectedCounts || metrics.sourceCounts || {})
      .filter(([, value]) => countFrom(value) > 0)
      .sort((a, b) => countFrom(b[1]) - countFrom(a[1]))
      .map(([source, value]) => `${labelForSource(source)} ${formatNumber(value)}`)
      .join(' + ') || 'S5 + SELMOS'
  ), [metrics.sourceAffectedCounts, metrics.sourceCounts]);

  return (
    <NightReportSection
      id="recurring-hotspots"
      number="03"
      title="Recurring Fault Hotspots"
      subtitle="Focus on locations with repeated issues to improve preventive maintenance planning"
      icon={AlertTriangle}
      active={isActive}
    >
      <div className="mt-6 space-y-6">
        <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
          <StatCard
            label="Total Hotspots"
            value={formatNumber(metrics.totalHotspots)}
            detail="recurring fault locations"
            tone="rose"
          />
          <StatCard
            label="Highest Concentration"
            value={metrics.highestZone}
            detail={`${formatNumber(metrics.concentrationData[0]?.value || 0)} faults`}
            tone="amber"
          />
          <StatCard
            label="7-Day Affected"
            value={formatNumber(metrics.totalAffected)}
            detail={`${sourceSummary}${metrics.totalSamples ? ` · ${formatNumber(metrics.totalSamples)} samples` : ''}`}
            tone="cyan"
          />
          <StatCard
            label="Top 3 Share"
            value={`${formatNumber(metrics.top3Share, 1)}%`}
            detail="of total hotspot faults"
            tone="blue"
          />
        </div>

        <div className="grid gap-6 xl:grid-cols-[minmax(0,1.15fr)_minmax(360px,0.85fr)]">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">Priority recurring locations</h4>
                <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">Top affected locations across the selected 7 nights</p>
              </div>
              <span className="rounded-full bg-rose-50 px-3 py-1 text-xs font-black text-rose-600 dark:bg-rose-500/10 dark:text-rose-300">
                Top {formatNumber(topLocations.length)}
              </span>
            </div>
            <div className="h-[230px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={topLocations} layout="vertical" margin={{ top: 0, right: 20, left: 0, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" horizontal={false} stroke="#334155" opacity={0.2} />
                  <XAxis type="number" hide />
                  <YAxis dataKey="name" type="category" width={120} tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} cursor={{ fill: '#1e293b', opacity: 0.4 }} />
                  <Bar dataKey="s5" stackId="source" name="S5 Affected" fill="#f43f5e" radius={[0, 0, 0, 0]} maxBarSize={32} />
                  <Bar dataKey="selmos" stackId="source" name="SELMOS Affected" fill="#22d3ee" radius={[0, 4, 4, 0]} maxBarSize={32} />
                  {!topLocations.some((row) => row.s5 || row.selmos) && (
                    <Bar dataKey="faults" name="Faults" radius={[0, 4, 4, 0]} maxBarSize={32}>
                      {topLocations.map((entry, index) => (
                        <Cell key={`cell-${index}`} fill={index === 0 ? '#f43f5e' : '#fbbf24'} />
                      ))}
                    </Bar>
                  )}
                </BarChart>
              </ResponsiveContainer>
            </div>
            <div className="mt-4 grid gap-2 md:grid-cols-2">
              {topLocations.slice(0, 4).map((row) => (
                <div key={`${row.name}-${row.zone}`} className="rounded-lg border border-slate-100 bg-slate-50 px-3 py-2 dark:border-slate-800 dark:bg-slate-950/35">
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-black text-slate-900 dark:text-slate-100">{row.name}</div>
                      <div className="mt-0.5 truncate text-xs font-semibold text-slate-500 dark:text-slate-400">{row.zone} · {row.issue}</div>
                    </div>
                    <div className="shrink-0 text-right">
                      <div className="text-sm font-black text-rose-500">{formatNumber(row.faults)}</div>
                      <div className="text-[10px] font-bold uppercase tracking-wide text-slate-400">affected</div>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
            <div className="mb-4 flex items-start justify-between gap-3">
              <div>
                <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">Latest night concentration</h4>
                <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{formatNumber(latestNightTotal)} affected across top parliaments</p>
              </div>
            </div>
            <div className="space-y-3">
              {latestNightRows.map((row) => {
                const affected = countFrom(row.affected_lanterns ?? row.faults);
                const width = latestNightRows[0]
                  ? Math.max(8, Math.round((affected / Math.max(1, countFrom(latestNightRows[0].affected_lanterns ?? latestNightRows[0].faults))) * 100))
                  : 0;
                return (
                  <div key={`${row.date}-${row.parlimen}`}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-black text-slate-700 dark:text-slate-200">{row.parlimen || 'Unknown'}</span>
                      <span className="shrink-0 font-black text-slate-900 dark:text-white">{formatNumber(affected)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-cyan-400" style={{ width: `${width}%` }} />
                    </div>
                    <div className="mt-1 flex items-center justify-between gap-3 text-[10px] font-bold uppercase tracking-wide text-slate-400">
                      <span>{row.top_warning_type ? row.top_warning_type.replace(/_/g, ' ') : '-'}</span>
                      <span>S5 {formatNumber(row.source_affected_counts?.s5 ?? row.source_counts?.s5 ?? 0)} · SELMOS {formatNumber(row.source_affected_counts?.selmos ?? row.source_counts?.selmos ?? 0)}</span>
                    </div>
                  </div>
                );
              })}
              {latestNightRows.length === 0 && (
                <div className="rounded-lg border border-slate-100 bg-slate-50 px-4 py-8 text-center text-sm font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/35 dark:text-slate-400">
                  No latest-night hotspot rows available.
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
            <h4 className="mb-4 text-sm font-black text-slate-800 dark:text-slate-100">Nightly affected lanterns</h4>
            <div className="h-[220px]">
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={dailyParliamentData} margin={{ top: 10, right: 10, left: -20, bottom: 34 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="#334155" opacity={0.2} />
                  <XAxis dataKey="name" tick={{ fill: '#94a3b8', fontSize: 10, fontWeight: 700 }} axisLine={false} tickLine={false} angle={-20} textAnchor="end" interval={0} height={44} />
                  <YAxis tick={{ fill: '#94a3b8', fontSize: 11, fontWeight: 700 }} axisLine={false} tickLine={false} />
                  <Tooltip content={<CustomTooltip />} />
                  <Bar dataKey="s5" stackId="source" name="S5 Affected" fill="#f43f5e" radius={[4, 4, 0, 0]} maxBarSize={34} />
                  <Bar dataKey="selmos" stackId="source" name="SELMOS Affected" fill="#22d3ee" radius={[4, 4, 0, 0]} maxBarSize={34} />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
            <h4 className="mb-4 text-sm font-black text-slate-800 dark:text-slate-100">Zone concentration</h4>
            <div className="space-y-3">
              {metrics.concentrationData.slice(0, 6).map((row) => {
                const width = metrics.concentrationData[0]
                  ? Math.max(8, Math.round((row.value / Math.max(1, metrics.concentrationData[0].value)) * 100))
                  : 0;
                return (
                  <div key={row.name}>
                    <div className="mb-1 flex items-center justify-between gap-3 text-xs">
                      <span className="truncate font-black text-slate-700 dark:text-slate-200">{row.name}</span>
                      <span className="shrink-0 font-black text-slate-900 dark:text-white">{formatNumber(row.value)}</span>
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-100 dark:bg-slate-800">
                      <div className="h-full rounded-full bg-blue-500" style={{ width: `${width}%` }} />
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        </div>

        <details className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-slate-900/50">
          <summary className="cursor-pointer px-5 py-4 text-sm font-black text-slate-800 marker:text-slate-400 dark:text-slate-100">
            Detailed hotspot rows
          </summary>
          <div className="grid gap-0 border-t border-slate-100 dark:border-slate-800 xl:grid-cols-2">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-black uppercase text-slate-500 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Location</th>
                    <th className="px-5 py-3">Zone</th>
                    <th className="px-5 py-3 text-right">Affected</th>
                    <th className="px-5 py-3 text-right">Samples</th>
                    <th className="px-5 py-3">Top Issue</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {rows.slice(0, 8).map((row, index) => (
                    <tr key={index} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-semibold text-slate-900 dark:text-slate-200">{row.jalan_id || row.group_id || 'Unknown Location'}</td>
                      <td className="px-5 py-3 font-medium text-slate-500 dark:text-slate-400">{row.parlimen || row.zone || '-'}</td>
                      <td className="px-5 py-3 text-right font-black text-rose-500">{formatNumber(row.affected_lanterns || 0)}</td>
                      <td className="px-5 py-3 text-right font-semibold text-slate-500 dark:text-slate-400">{formatNumber(row.occurrences || 0)}</td>
                      <td className="px-5 py-3 font-medium text-slate-500 dark:text-slate-400">{row.top_warning_type ? row.top_warning_type.replace(/_/g, ' ') : '-'}</td>
                    </tr>
                  ))}
                  {rows.length === 0 && (
                    <tr>
                      <td colSpan="5" className="px-5 py-8 text-center font-medium text-slate-500">No recurring fault data available for this period.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            <div className="overflow-x-auto border-t border-slate-100 dark:border-slate-800 xl:border-l xl:border-t-0">
              <table className="w-full min-w-[620px] text-left text-sm">
                <thead className="bg-slate-50 text-xs font-black uppercase text-slate-500 dark:bg-slate-950/50 dark:text-slate-400">
                  <tr>
                    <th className="px-5 py-3">Night</th>
                    <th className="px-5 py-3">Parliament</th>
                    <th className="px-5 py-3 text-right">S5</th>
                    <th className="px-5 py-3 text-right">SELMOS</th>
                    <th className="px-5 py-3 text-right">Total</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-slate-800">
                  {topDailyParliamentRows.map((row) => (
                    <tr key={`${row.date}-${row.parlimen}`} className="transition-colors hover:bg-slate-50 dark:hover:bg-slate-800/30">
                      <td className="px-5 py-3 font-black text-slate-900 dark:text-slate-200">{row.date || '-'}</td>
                      <td className="px-5 py-3 font-semibold text-slate-700 dark:text-slate-300">{row.parlimen || 'Unknown'}</td>
                      <td className="px-5 py-3 text-right font-black text-rose-500">{formatNumber(row.source_affected_counts?.s5 ?? row.source_counts?.s5 ?? 0)}</td>
                      <td className="px-5 py-3 text-right font-black text-cyan-500">{formatNumber(row.source_affected_counts?.selmos ?? row.source_counts?.selmos ?? 0)}</td>
                      <td className="px-5 py-3 text-right font-black text-slate-900 dark:text-white">{formatNumber(row.affected_lanterns ?? row.faults ?? 0)}</td>
                    </tr>
                  ))}
                  {topDailyParliamentRows.length === 0 && (
                    <tr>
                      <td colSpan="5" className="px-5 py-8 text-center font-medium text-slate-500">No parliament hotspot data available for this period.</td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </details>
      </div>
    </NightReportSection>
  );
}
