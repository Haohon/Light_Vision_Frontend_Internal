/* eslint-disable react/prop-types */
/*
 * A short list of figures, each a labelled bar that shows it on the map when
 * pressed: Operating state's ON / OFF / Unknown as meters of the whole night
 * (`meter`), Asset conditions as bars against the largest (`bar`).
 */
import { metricFigure, shareText } from './statMapData';

const count = (value) => Number(value || 0).toLocaleString('en-US');

export default function MetricMeters({
  metrics,
  rows,
  activeKey,
  onSelect,
  variant = 'meter',
  loading = false,
}) {
  const figures = metrics.map((metric) => ({ metric, figure: metricFigure(metric, rows) }));
  const top = Math.max(1, ...figures.map(({ figure }) => figure.value));
  return (
    <div className={variant === 'meter' ? 'space-y-1' : 'space-y-0.5'}>
      {figures.map(({ metric, figure }) => {
        const active = metric.key === activeKey;
        const width = variant === 'meter' ? figure.share * 100 : (figure.value / top) * 100;
        const bar = (
          <span
            className={`block overflow-hidden rounded-full bg-slate-200 dark:bg-slate-400/10 ${variant === 'meter' ? 'mt-1 h-[5px]' : 'h-2'}`}
          >
            <span
              className="block h-full rounded-full"
              style={{
                width: figure.value > 0 ? `max(3px, ${width}%)` : 0,
                backgroundColor: metric.color,
              }}
            />
          </span>
        );
        return (
          <button
            key={metric.key}
            type="button"
            onClick={() => onSelect(metric.key)}
            aria-pressed={active}
            title={`Show ${metric.label} on the map`}
            className={`block w-full rounded px-1.5 py-1 text-left text-[11.5px] transition-colors ${
              active
                ? 'bg-sky-50 ring-1 ring-sky-500/40 dark:bg-sky-400/10 dark:ring-sky-400/50'
                : 'hover:bg-slate-100 dark:hover:bg-white/[0.04]'
            }`}
          >
            {variant === 'meter' ? (
              <>
                <span className="flex items-baseline justify-between gap-2">
                  <span className="flex min-w-0 items-center gap-1.5 truncate text-slate-700 dark:text-slate-200">
                    <span
                      aria-hidden="true"
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: metric.color }}
                    />
                    {metric.label}
                  </span>
                  <span className="shrink-0 font-bold tabular-nums text-slate-900 dark:text-slate-100">
                    {loading ? '—' : count(figure.value)}
                    <span className="ml-1.5 font-medium text-slate-500">
                      {loading ? '' : shareText(figure.share)}
                    </span>
                  </span>
                </span>
                {bar}
              </>
            ) : (
              <span className="grid grid-cols-[minmax(0,140px)_1fr_40px] items-center gap-2">
                <span className="truncate text-slate-600 dark:text-slate-300">{metric.label}</span>
                {bar}
                <span className="text-right font-bold tabular-nums text-slate-900 dark:text-slate-100">
                  {loading ? '—' : count(figure.value)}
                </span>
              </span>
            )}
          </button>
        );
      })}
    </div>
  );
}
