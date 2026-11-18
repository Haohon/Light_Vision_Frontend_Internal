/* eslint-disable react/prop-types */
import { Bar, BarChart, CartesianGrid, Tooltip, XAxis, YAxis } from 'recharts';
import GlowingCard from '../../../components/common/GlowingCard';
import { CHART_TOOLTIP_CURSOR } from '../statisticsConstants';
import { CustomTooltip } from './StatisticsPrimitives';
import { ResponsiveContainer } from './StatisticsResponsiveContainer';
import useLiveAreaSections from '../hooks/useLiveAreaSections';
import { LIVE_SECTIONS, sectionTotal } from '../liveAreaSections';

const formatCount = (value) => Number(value || 0).toLocaleString('en-US');

function SectionChart({ section, rows }) {
  const total = rows.reduce((sum, row) => sum + sectionTotal(row, section), 0);
  const height = Math.max(110, rows.length * 34 + 40);
  return (
    <GlowingCard
      glowColor="52 211 153"
      className="min-w-0 rounded-lg border border-slate-200 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900/50"
    >
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <div className="text-sm font-black text-slate-900 dark:text-white">{section.title}</div>
        <div className="text-xs font-bold text-slate-500 dark:text-slate-400">
          {formatCount(total)} lanterns
        </div>
      </div>
      <div className="mb-3 flex flex-wrap gap-x-3 gap-y-1">
        {section.rows.map((item) => (
          <span
            key={item.key}
            className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300"
          >
            <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: item.color }} />
            {item.label}
            <span className="font-black text-slate-900 dark:text-white">
              {formatCount(rows.reduce((sum, row) => sum + (Number(row[item.key]) || 0), 0))}
            </span>
          </span>
        ))}
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            className="stats-area-chart"
            data={rows}
            layout="vertical"
            margin={{ left: 8, right: 18 }}
          >
            <CartesianGrid
              stroke="#cbd5e1"
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeDasharray="3 6"
              horizontal={false}
            />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={124}
              tick={{ fill: '#475569', fontSize: 10, fontWeight: 800 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
            {section.rows.map((item, index) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                name={item.label}
                stackId={section.key}
                fill={item.color}
                radius={index === section.rows.length - 1 ? [0, 6, 6, 0] : [0, 0, 0, 0]}
              />
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </GlowingCard>
  );
}

/*
 * Parliament Health on the Live map's four sections (liveAreaSections.js):
 * one chart per section, one bar per area, counted as the area's Live map
 * panel counts it.
 */
export default function ParliamentSectionsChart({ areaNames = [], enabled = true }) {
  const { rows, loading, failed } = useLiveAreaSections(areaNames, { enabled });
  const ordered = [...rows].sort((a, b) => b.total - a.total);

  if (!ordered.length) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white px-4 py-10 text-center text-sm font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-900/55 dark:text-slate-400">
        {loading ? 'Loading the Live map sections…' : 'No area data was returned.'}
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div className="grid gap-4 xl:grid-cols-2">
        {LIVE_SECTIONS.map((section) => (
          <SectionChart key={section.key} section={section} rows={ordered} />
        ))}
      </div>
      <div className="text-xs font-semibold text-slate-500 dark:text-slate-400">
        Counted as the Live map counts each area, in lanterns. A lantern can be in more than one
        section (an OFF lantern with a Lantern fault).
        {loading ? ` Loading ${areaNames.length - ordered.length} more area(s)…` : ''}
        {failed.length ? ` Not loaded: ${failed.join(', ')}.` : ''}
      </div>
    </div>
  );
}
