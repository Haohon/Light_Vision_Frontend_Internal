/* eslint-disable react/prop-types */
/*
 * One tile per figure of the night, above the map (user, 4 Dec 2026): the
 * row of small readouts in the approved command-centre picture. A tile is
 * what the old section chips were -- pressing one shows that figure on the
 * map and in the by-area chart -- so every figure is visible at once and the
 * one on the map glows in its own colour, over the panel surface of the
 * theme in force (--cc-surface, set on the page).
 */
import { metricFigure, shareText, shortLabel, tint } from './statMapData';

const count = (value) => Number(value || 0).toLocaleString('en-US');

export default function MetricTiles({
  metrics,
  rows,
  blackoutGroups = 0,
  activeKey,
  onSelect,
  loading = false,
}) {
  return (
    <div
      role="group"
      aria-label="What the map shows"
      className="grid shrink-0 gap-2 [grid-template-columns:repeat(auto-fit,minmax(88px,1fr))]"
    >
      {metrics.map((metric) => {
        const figure = metricFigure(metric, rows, blackoutGroups);
        const active = metric.key === activeKey;
        return (
          <button
            key={metric.key}
            type="button"
            onClick={() => onSelect(metric.key)}
            aria-pressed={active}
            title={`${metric.sectionTitle} · show ${metric.label} on the map`}
            className={`relative min-w-0 overflow-hidden rounded-[5px] border py-1.5 pl-3 pr-2 text-left transition-colors ${
              active
                ? ''
                : 'border-slate-200 bg-white hover:border-sky-400/60 dark:border-sky-400/15 dark:bg-[#06101d]/90 dark:hover:border-sky-400/40'
            }`}
            style={
              active
                ? {
                    borderColor: metric.color,
                    background: `linear-gradient(135deg, ${tint(metric.color, 0.3)}, rgb(var(--cc-surface, 6 16 29) / 0.92))`,
                    boxShadow: `0 0 16px ${tint(metric.color, 0.3)}`,
                  }
                : undefined
            }
          >
            <span
              aria-hidden="true"
              className="absolute inset-y-0 left-0 w-[3px]"
              style={{ backgroundColor: metric.color }}
            />
            <span
              className={`block truncate text-[10.5px] font-semibold ${
                active ? 'text-slate-900 dark:text-white' : 'text-slate-500 dark:text-slate-400'
              }`}
            >
              {shortLabel(metric)}
            </span>
            <span className="block text-[19px] font-extrabold leading-tight tabular-nums text-slate-900 dark:text-slate-50">
              {loading ? '—' : count(figure.value)}
            </span>
            <span className="block truncate text-[9.5px] font-medium text-slate-500">
              {loading ? ' ' : figure.detail || shareText(figure.share)}
            </span>
          </button>
        );
      })}
    </div>
  );
}
