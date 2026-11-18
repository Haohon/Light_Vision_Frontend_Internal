/* eslint-disable react/prop-types */
import { Bar, BarChart, CartesianGrid, Cell, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART_TOOLTIP_CURSOR } from '../statistics/statisticsConstants';
import { CustomTooltip } from '../statistics/components/StatisticsPrimitives';
import { ResponsiveContainer } from '../statistics/components/StatisticsResponsiveContainer';

const formatCount = (value) => Number(value || 0).toLocaleString('en-US');
const sumOf = (rows, key) => rows.reduce((sum, row) => sum + (Number(row[key]) || 0), 0);

// What a chip says beside its number, as the Statistic Night Overview says it.
function chipFigure(item, rows, blackoutGroups) {
  const lanterns = sumOf(rows, item.key);
  if (item.countsGroups)
    return {
      value: blackoutGroups,
      detail: `${blackoutGroups === 1 ? 'group' : 'groups'} · ${formatCount(lanterns)} lanterns`,
    };
  if (item.key === 'site_VOLTAGE')
    return {
      value: lanterns,
      detail: `${formatCount(sumOf(rows, 'site_UNDER_VOLTAGE'))} low · ${formatCount(sumOf(rows, 'site_OVER_VOLTAGE'))} high`,
    };
  return { value: lanterns, detail: null };
}

/*
 * One of the Statistic page's Operation Visuals charts (ParliamentSectionsChart)
 * narrowed for a side panel: one bar per area. The chips are the section's
 * figures as the Statistic Night Overview shows them, and pick what the map
 * shows; the bars stack the section's pieces that never overlap (statMapData
 * NIGHT_SECTIONS), so they add up to the section's lanterns. A bar picks the
 * area.
 */
export default function StatMapSectionChart({
  section,
  rows,
  activeMetric,
  onSelectMetric,
  selectedArea,
  onSelectArea,
  loading = false,
  blackoutGroups = 0,
}) {
  const total = section.segments.reduce((sum, item) => sum + sumOf(rows, item.key), 0);
  const height = Math.max(120, rows.length * 22 + 36);
  return (
    <section className="rounded-xl border border-white/10 bg-slate-950/60 p-3">
      <div className="mb-2 flex items-baseline justify-between gap-3">
        <h3 className="text-[13px] font-black text-white">{section.title}</h3>
        <span className="text-[11px] font-bold text-slate-400">
          {loading ? '—' : `${formatCount(total)} lanterns`}
        </span>
      </div>
      <div className="mb-2 flex flex-wrap gap-1.5">
        {section.rows.map((item) => {
          const isActive = activeMetric === item.key;
          const { value, detail } = chipFigure(item, rows, blackoutGroups);
          return (
            <button
              key={item.key}
              type="button"
              onClick={() => onSelectMetric(item.key)}
              aria-pressed={isActive}
              title={`Show ${item.label} on the map`}
              className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[11px] font-semibold transition-colors ${
                isActive
                  ? 'border-amber-400/80 bg-amber-400/20 text-white'
                  : 'border-white/10 text-slate-300 hover:border-white/25 hover:bg-white/5'
              }`}
            >
              <span className="h-2 w-2 rounded-full" style={{ backgroundColor: item.color }} />
              {item.label}
              <span className="font-black text-white">{loading ? '—' : formatCount(value)}</span>
              {detail && !loading && <span className="text-slate-400">{detail}</span>}
            </button>
          );
        })}
      </div>
      <div style={{ height }}>
        <ResponsiveContainer width="100%" height="100%">
          <BarChart
            data={rows}
            layout="vertical"
            margin={{ left: 0, right: 10, top: 0, bottom: 0 }}
          >
            <CartesianGrid stroke="#1e293b" strokeDasharray="3 6" horizontal={false} />
            <XAxis
              type="number"
              allowDecimals={false}
              tick={{ fill: '#64748b', fontSize: 10 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              type="category"
              dataKey="name"
              width={92}
              interval={0}
              tick={{ fill: '#94a3b8', fontSize: 9, fontWeight: 800 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
            {section.segments.map((item, index) => (
              <Bar
                key={item.key}
                dataKey={item.key}
                name={item.label}
                stackId={section.key}
                fill={item.color}
                cursor="pointer"
                onClick={(entry) => onSelectArea(entry?.payload?.name ?? entry?.name ?? null)}
                radius={index === section.segments.length - 1 ? [0, 4, 4, 0] : [0, 0, 0, 0]}
              >
                {rows.map((row) => (
                  <Cell
                    key={row.name}
                    fillOpacity={
                      (selectedArea && row.name !== selectedArea ? 0.3 : 1) *
                      ((item.partOf || [item.key]).includes(activeMetric) ||
                      !section.rows.some((r) => r.key === activeMetric)
                        ? 1
                        : 0.55)
                    }
                  />
                ))}
              </Bar>
            ))}
          </BarChart>
        </ResponsiveContainer>
      </div>
    </section>
  );
}
