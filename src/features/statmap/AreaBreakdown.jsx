/* eslint-disable react/prop-types */
/*
 * The picked figure in each of the eleven areas, most first (user, 4 Dec
 * 2026: one by-area chart that follows the tile picked, in place of a chart
 * per section). A bar picks its area, as the old charts' bars did; pressing
 * it again goes back to all Kuala Lumpur.
 */
import { areaFigureRows, shareText } from './statMapData';

const count = (value) => Number(value || 0).toLocaleString('en-US');

export default function AreaBreakdown({
  rows,
  metric,
  selectedArea,
  onSelectArea,
  loading = false,
}) {
  const all = areaFigureRows(rows, metric.key);
  // Areas with none of it share one line, so the ones that matter have the
  // room; an area picked keeps its own row whatever its figure.
  const bars = all.filter((bar) => bar.count > 0 || bar.name === selectedArea);
  const none = all.filter((bar) => bar.count === 0 && bar.name !== selectedArea);
  const top = Math.max(1, ...bars.map((bar) => bar.count));
  if (loading)
    return <p className="py-6 text-center text-[11px] text-slate-500">Loading last night…</p>;
  return (
    <ol className="space-y-0.5">
      {bars.map((bar) => {
        const picked = bar.name === selectedArea;
        const dim = selectedArea && !picked;
        return (
          <li key={bar.name}>
            <button
              type="button"
              onClick={() => onSelectArea(bar.name)}
              aria-pressed={picked}
              title={`${bar.name}: ${count(bar.count)} of ${count(bar.total)} lanterns (${shareText(bar.share)}) · ${picked ? 'press again for all Kuala Lumpur' : 'press to show this area'}`}
              className={`grid w-full grid-cols-[minmax(0,108px)_1fr_44px] items-center gap-2 rounded px-1 py-[3px] text-left text-[11px] transition-colors ${
                picked
                  ? 'bg-amber-100 ring-1 ring-amber-500/60 dark:bg-amber-400/15 dark:ring-amber-400/60'
                  : 'hover:bg-slate-100 dark:hover:bg-white/[0.04]'
              } ${dim ? 'opacity-45' : ''}`}
            >
              <span className="truncate text-[10px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
                {bar.name}
              </span>
              <span className="h-2 overflow-hidden rounded-sm bg-slate-200 dark:bg-slate-400/10">
                <span
                  className="block h-full rounded-sm"
                  style={{
                    width: bar.count > 0 ? `max(3px, ${(bar.count / top) * 100}%)` : 0,
                    background: `linear-gradient(90deg, ${metric.color}99, ${metric.color})`,
                  }}
                />
              </span>
              <span className="text-right font-bold tabular-nums text-slate-800 dark:text-slate-100">
                {count(bar.count)}
              </span>
            </button>
          </li>
        );
      })}
      {none.length > 0 && (
        <li className="px-1 pt-1 text-[10px] leading-snug text-slate-500">
          <span className="font-bold text-slate-600 dark:text-slate-400">0</span> in{' '}
          {none.map((bar, index) => (
            <span key={bar.name}>
              {index > 0 && ' · '}
              <button
                type="button"
                onClick={() => onSelectArea(bar.name)}
                title={`Show ${bar.name}`}
                className="uppercase tracking-wide hover:text-slate-800 dark:hover:text-slate-200"
              >
                {bar.name}
              </button>
            </span>
          ))}
        </li>
      )}
    </ol>
  );
}
