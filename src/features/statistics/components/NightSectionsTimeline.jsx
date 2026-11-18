/* eslint-disable react/prop-types */
import { useState } from 'react';
import { CartesianGrid, Line, LineChart, ReferenceLine, Tooltip, XAxis, YAxis } from 'recharts';
import { CHART_TOOLTIP_CURSOR } from '../statisticsConstants';
import { CustomTooltip } from './StatisticsPrimitives';
import { ResponsiveContainer } from './StatisticsResponsiveContainer';
import { LIVE_SECTIONS } from '../liveAreaSections';

/*
 * The 7/30-day Night Outcome Timeline on the live map's sections (user, 10 Nov
 * 2026): ONE chart, every row a line ("I want 1 line chart, but can see
 * different"), each night counted by the API's nightStateDimensions.
 *
 * Told apart by: colour per row, a line style per section, and a legend
 * grouped by section where a click hides or shows a line. ONE y-axis, every
 * line at its own value (user, 11 Nov: two scales were misleading). UNKNOWN
 * runs to ~34k against faults in the hundreds; hiding it from the legend
 * rescales the axis to the rest.
 */
const SECTION_STYLE = Object.freeze({
  operating: { dash: '10 5' },
  device: { dash: undefined },
  site: { dash: '6 3' },
  asset: { dash: '2 3' },
});

const LegendLine = ({ color, dash }) => (
  <svg width="22" height="8" aria-hidden="true">
    <line x1="1" y1="4" x2="21" y2="4" stroke={color} strokeWidth="2.5" strokeDasharray={dash} />
  </svg>
);

export default function NightSectionsTimeline({ rows = [], missingDates = [] }) {
  const [hidden, setHidden] = useState(() => new Set());
  const toggle = (key) =>
    setHidden((current) => {
      const next = new Set(current);
      if (next.has(key)) next.delete(key);
      else next.add(key);
      return next;
    });

  const sections = LIVE_SECTIONS.map((section) => ({
    ...section,
    style: SECTION_STYLE[section.key] || SECTION_STYLE.device,
    series: section.rows.filter((item) =>
      rows.some((row) => row[item.key] !== null && row[item.key] !== undefined),
    ),
  })).filter((section) => section.series.length);

  if (!sections.length) {
    return (
      <div className="grid h-[300px] place-items-center rounded-lg border border-slate-200 bg-white px-6 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Each night is counted in these sections by its morning report. Nights before 10 Nov are
        still being filled in.
      </div>
    );
  }
  return (
    <div>
      <div className="mb-3 grid gap-x-6 gap-y-2 sm:grid-cols-2 xl:grid-cols-4">
        {sections.map((section) => (
          <div key={section.key} className="min-w-0">
            <div className="mb-1 text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-200">
              {section.title}
            </div>
            <div className="flex flex-wrap gap-x-3 gap-y-1">
              {section.series.map((item) => {
                const off = hidden.has(item.key);
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => toggle(item.key)}
                    aria-pressed={!off}
                    title={off ? 'Show this line' : 'Hide this line'}
                    className={`inline-flex items-center gap-1.5 rounded px-1 text-[11px] font-semibold transition ${
                      off
                        ? 'text-slate-400 line-through opacity-60 dark:text-slate-500'
                        : 'text-slate-700 hover:bg-slate-100 dark:text-slate-200 dark:hover:bg-slate-800'
                    }`}
                  >
                    <LegendLine color={item.color} dash={section.style.dash} />
                    {item.label}
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>
      <div className="h-[380px]">
        <ResponsiveContainer width="100%" height="100%">
          <LineChart data={rows} margin={{ left: 0, right: 12, top: 6 }}>
            <CartesianGrid
              stroke="#cbd5e1"
              className="stroke-slate-200 dark:stroke-slate-800"
              strokeDasharray="3 6"
              vertical={false}
            />
            <XAxis
              dataKey="date"
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <YAxis
              allowDecimals={false}
              width={52}
              tick={{ fill: '#64748b', fontSize: 11 }}
              axisLine={false}
              tickLine={false}
            />
            <Tooltip content={<CustomTooltip />} cursor={CHART_TOOLTIP_CURSOR} />
            {missingDates.map((date) => (
              <ReferenceLine key={date} x={date} stroke="#f59e0b" strokeDasharray="4 4" />
            ))}
            {sections.flatMap((section) =>
              section.series.map((item) => (
                <Line
                  key={item.key}
                  type="monotone"
                  dataKey={item.key}
                  name={item.label}
                  stroke={item.color}
                  strokeWidth={2}
                  strokeDasharray={section.style.dash}
                  dot={{ r: 2, strokeWidth: 1 }}
                  hide={hidden.has(item.key)}
                  connectNulls={false}
                />
              )),
            )}
          </LineChart>
        </ResponsiveContainer>
      </div>
    </div>
  );
}
