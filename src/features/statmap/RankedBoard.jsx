/* eslint-disable react/prop-types */
/*
 * One look for the Test map's two top-10 lists, Blackout groups and Most
 * Fault Lanterns. User, 19 Nov 2026: "i want to show very clear to user that
 * which is the highest to lowest, not just row by row without a clear
 * direction on getting the info". So every list says its order in four ways
 * at once:
 *
 *   - a line under the order buttons says what sits at the top
 *     ("Most faulty lanterns at the top"), with an arrow down;
 *   - the rank in a badge, the top three filled in the list's colour;
 *   - the figure the list is ordered by, large, at the right of each row;
 *   - a bar under each row on one baseline, the row's figure against the
 *     first row's, so the bars shorten down the list. An order with no
 *     amount to compare (Earliest) draws the night instead, 19:00 -> 07:00,
 *     with the row's dark spell on it.
 *
 * Since 4 Dec 2026 (the command-centre layout) the list sits inside a panel
 * (CommandPanel) instead of floating over the map; the panel carries its
 * title.
 */
import { ArrowDown } from 'lucide-react';

// Written out whole so the build finds every class. Light theme first, then
// the dark theme's (user, 4 Dec 2026: light mode on the Analytic page).
const ACCENTS = {
  violet: {
    icon: 'text-violet-600 dark:text-violet-300',
    tabOn: 'bg-violet-500 text-white',
    badgeTop: 'bg-violet-500 text-white dark:bg-violet-400 dark:text-slate-950',
    rowSelected: 'border-violet-400/70 bg-violet-50 dark:bg-violet-500/20',
    detail: 'text-violet-700 dark:text-violet-200',
    bar: 'bg-violet-400',
    barSelected: 'bg-violet-700 dark:bg-violet-200',
  },
  rose: {
    icon: 'text-rose-600 dark:text-rose-300',
    tabOn: 'bg-rose-500 text-white',
    badgeTop: 'bg-rose-500 text-white',
    rowSelected: 'border-rose-400/70 bg-rose-50 dark:bg-rose-500/20',
    detail: 'text-rose-700 dark:text-rose-200',
    bar: 'bg-red-500',
    barSelected: 'bg-red-800 dark:bg-red-200',
  },
};

function RowBar({ bar, colorClass }) {
  if (!bar) return null;
  if (bar.span) {
    return (
      <span className="relative mt-1 block h-1.5 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
        {/* Midnight. */}
        <span
          className="absolute inset-y-0 left-[41.667%] w-px bg-slate-400/60 dark:bg-white/25"
          aria-hidden="true"
        />
        <span
          className={`absolute inset-y-0 rounded-full ${colorClass}`}
          style={{
            left: `${bar.span.start * 100}%`,
            width: `max(3px, ${(bar.span.end - bar.span.start) * 100}%)`,
          }}
        />
      </span>
    );
  }
  const share = Math.min(1, Math.max(0, Number(bar.share) || 0));
  return (
    <span className="mt-1 block h-1 w-full overflow-hidden rounded-full bg-slate-200 dark:bg-white/[0.07]">
      <span
        className={`block h-full rounded-full ${colorClass}`}
        style={{ width: share > 0 ? `max(4px, ${share * 100}%)` : 0 }}
      />
    </span>
  );
}

/**
 * @param {object} props
 * @param {'violet'|'rose'} props.accent
 * @param {string} props.caption            what sits at the top
 * @param {Array}  [props.sorts]            [{key, label}] order buttons, if any
 * @param {Array}  props.rows               [{id, name, value, unit, sub, aside, badge, bar, title, detail}]
 *                                          bar = {share: 0-1} or {span: {start, end}};
 *                                          badge = {text, hot}
 * @param {object} props.footer             {left, middle, right} texts under the list
 * @param {string} props.empty              what to say with no rows
 */
export default function RankedBoard({
  accent = 'violet',
  caption,
  sorts = null,
  sortKey,
  onSort,
  sortLabel = 'Order by',
  rows = [],
  selectedId,
  onSelect,
  footer = null,
  empty = 'Nothing last night',
  ariaLabel,
}) {
  const colors = ACCENTS[accent] || ACCENTS.violet;
  if (!rows.length)
    return <p className="py-4 text-center text-[11px] font-semibold text-slate-500">{empty}</p>;
  return (
    <div className="flex h-full min-h-0 flex-col" aria-label={ariaLabel}>
      {sorts?.length > 0 && (
        <div role="group" aria-label={sortLabel} className="flex shrink-0 gap-1 pb-1.5">
          {sorts.map((sort) => {
            const active = sort.key === sortKey;
            return (
              <button
                key={sort.key}
                type="button"
                aria-pressed={active}
                onClick={() => onSort?.(sort.key)}
                className={`rounded-full border px-2.5 py-0.5 text-[10.5px] font-bold transition-colors ${
                  active
                    ? `border-transparent ${colors.tabOn}`
                    : 'border-slate-300 text-slate-600 hover:bg-slate-100 hover:text-slate-900 dark:border-slate-700 dark:text-slate-300 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                {sort.label}
              </button>
            );
          })}
        </div>
      )}

      <div className="flex shrink-0 items-center gap-1.5 pb-1 text-[10.5px] font-bold text-slate-600 dark:text-slate-300">
        <ArrowDown className={`h-3 w-3 shrink-0 ${colors.icon}`} aria-hidden="true" />
        {caption}
      </div>

      <ol className="custom-scrollbar min-h-0 flex-1 overflow-y-auto pr-0.5">
        {rows.map((row, index) => {
          const selected = row.id === selectedId;
          const rank = index + 1;
          return (
            <li
              key={row.id}
              className="border-b border-slate-200/80 last:border-b-0 dark:border-slate-400/[0.08]"
            >
              <button
                type="button"
                onClick={() => onSelect?.(row.id)}
                aria-pressed={selected}
                title={selected ? 'Press again to go back' : row.title}
                className={`w-full rounded-md border px-1.5 py-1.5 text-left transition-colors ${
                  selected
                    ? colors.rowSelected
                    : 'border-transparent hover:border-slate-200 hover:bg-slate-50 dark:hover:border-white/10 dark:hover:bg-white/[0.05]'
                }`}
              >
                <span className="flex items-start gap-2">
                  <span
                    aria-label={`Number ${rank}`}
                    className={`mt-0.5 grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-black tabular-nums ${
                      rank <= 3
                        ? colors.badgeTop
                        : 'bg-slate-200 text-slate-600 dark:bg-white/10 dark:text-slate-300'
                    }`}
                  >
                    {rank}
                  </span>
                  <span className="min-w-0 flex-1">
                    <span className="flex items-baseline justify-between gap-2">
                      <span className="truncate text-[12px] font-bold text-slate-900 dark:text-white">
                        {row.name}
                      </span>
                      <span className="shrink-0 text-[14px] font-black leading-none tabular-nums text-slate-900 dark:text-white">
                        {row.value}
                        {row.unit && (
                          <span className="ml-1 text-[9.5px] font-semibold text-slate-500 dark:text-slate-400">
                            {row.unit}
                          </span>
                        )}
                      </span>
                    </span>
                    <span className="mt-0.5 flex items-center justify-between gap-2 text-[10.5px] font-medium text-slate-500 dark:text-slate-400">
                      <span className="truncate">{row.sub}</span>
                      <span className="flex shrink-0 items-center gap-1.5 tabular-nums">
                        {row.aside}
                        {row.badge && (
                          <span
                            className={`rounded px-1.5 py-px text-[10px] font-bold ${
                              row.badge.hot
                                ? 'bg-red-500 text-white dark:bg-red-500/30'
                                : 'bg-red-100 text-red-700 dark:bg-red-500/10 dark:text-red-300'
                            }`}
                          >
                            {row.badge.text}
                          </span>
                        )}
                      </span>
                    </span>
                    <RowBar bar={row.bar} colorClass={selected ? colors.barSelected : colors.bar} />
                    {selected && row.detail && (
                      <span
                        className={`mt-1 block text-[10.5px] font-semibold leading-snug ${colors.detail}`}
                      >
                        {row.detail}
                      </span>
                    )}
                  </span>
                </span>
              </button>
            </li>
          );
        })}
      </ol>
      {footer && (
        <div className="flex shrink-0 justify-between gap-2 border-t border-slate-200 pt-1.5 text-[10px] font-semibold text-slate-500 dark:border-white/10">
          <span>{footer.left}</span>
          <span className="text-center">{footer.middle}</span>
          <span>{footer.right}</span>
        </div>
      )}
    </div>
  );
}
