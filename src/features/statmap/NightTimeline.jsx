/* eslint-disable react/prop-types */
/*
 * Last night's blackout groups on one line, 19:00 -> 07:00 (user, 4 Dec
 * 2026, the command-centre layout): each group a dot where it went dark,
 * sized by the lanterns that lost power, stacked when groups went dark
 * together. The tightest bunch is marked. A dot shows its group on the map,
 * as a row of the Blackout groups list does.
 */
import { clock } from '../statistics/blackoutGroupText';
import { densestStartWindow, morningLabel, nightSpan, timelineDots } from './statMapData';

const HOURS = Array.from({ length: 13 }, (_, index) => index);
const MIDNIGHT = 5 / 12;
const LEVEL_PX = 13;
const sizeOf = (lanterns) => Math.min(22, 7 + Math.sqrt(Math.max(0, lanterns)) * 2);

export default function NightTimeline({
  groups = [],
  reportDate,
  selectedId,
  onSelect,
  loading = false,
}) {
  if (loading)
    return <p className="py-6 text-center text-[11px] text-slate-500">Loading last night…</p>;
  if (!groups.length)
    return (
      <p className="py-6 text-center text-[11px] text-slate-500">No blackout groups last night.</p>
    );
  const dots = timelineDots(groups, reportDate);
  const bunch = densestStartWindow(groups);
  const bunchGroups = bunch ? groups.filter((group) => bunch.ids.includes(group.id)) : [];
  const bunchSpan =
    bunch && bunch.count >= 3
      ? {
          from: Math.min(...bunchGroups.map((group) => nightSpan(group, reportDate)?.start ?? 1)),
          to: Math.max(...bunchGroups.map((group) => nightSpan(group, reportDate)?.start ?? 0)),
        }
      : null;

  return (
    <div className="flex h-full min-h-[118px] flex-col overflow-hidden">
      <div className="relative mx-1 mt-3 min-h-[64px] flex-1 rounded border border-sky-500/20 bg-sky-50 dark:border-sky-400/15 dark:bg-sky-400/[0.04]">
        {HOURS.map((h) => (
          <span
            key={h}
            aria-hidden="true"
            className="absolute inset-y-0 w-px bg-slate-300/70 dark:bg-slate-400/10"
            style={{ left: `${(h / 12) * 100}%` }}
          />
        ))}
        <span
          aria-hidden="true"
          className="absolute -bottom-1 -top-2.5 w-px bg-amber-500/70 dark:bg-amber-400/70"
          style={{ left: `${MIDNIGHT * 100}%` }}
        />
        <span
          className="absolute -top-3.5 -translate-x-1/2 text-[9px] font-bold uppercase text-amber-600 dark:text-amber-400"
          style={{ left: `${MIDNIGHT * 100}%` }}
        >
          {morningLabel(reportDate)}
        </span>
        {bunchSpan && (
          <>
            <span
              aria-hidden="true"
              className="absolute top-1.5 h-px bg-red-500 dark:bg-red-300"
              style={{
                left: `calc(${bunchSpan.from * 100}% - 6px)`,
                width: `calc(${(bunchSpan.to - bunchSpan.from) * 100}% + 12px)`,
              }}
            />
            <span
              className="absolute top-0 -translate-x-full whitespace-nowrap pr-1.5 text-[9.5px] font-bold text-red-600 dark:text-red-300"
              style={{ left: `calc(${bunchSpan.from * 100}% - 6px)` }}
            >
              {bunch.count} groups {clock(bunch.fromAt)}–{clock(bunch.toAt)}
            </span>
          </>
        )}
        {dots.map((dot) => {
          const size = sizeOf(dot.lanterns);
          const picked = dot.id === selectedId;
          return (
            <button
              key={dot.id}
              type="button"
              onClick={() => onSelect?.(dot.id)}
              aria-pressed={picked}
              title={`${dot.name} · ${dot.area || 'Unknown area'} · went dark ${dot.clock || '—'} · ${dot.lanterns} lanterns${dot.minutes !== null ? ` · ${dot.minutes} min dark` : ''}`}
              className={`absolute -translate-x-1/2 translate-y-1/2 rounded-full border transition-transform hover:scale-125 ${
                picked
                  ? 'z-10 border-violet-900 bg-violet-300 shadow-[0_0_10px_rgba(139,92,246,0.8)] dark:border-white dark:bg-violet-200 dark:shadow-[0_0_10px_rgba(196,181,253,0.9)]'
                  : 'border-violet-800/40 bg-violet-500/80 dark:border-violet-100/70 dark:bg-violet-400/85'
              }`}
              style={{
                left: `${dot.x * 100}%`,
                bottom: `${12 + dot.level * LEVEL_PX}px`,
                width: size,
                height: size,
              }}
            />
          );
        })}
        {dots
          .filter((dot) => dot.level === 0 && dot.x < 0.72)
          .slice(0, 3)
          .map((dot) => (
            <span
              key={`label-${dot.id}`}
              className="pointer-events-none absolute whitespace-nowrap text-[9px] font-semibold text-violet-700 dark:text-violet-200"
              style={{
                left: `calc(${dot.x * 100}% + ${sizeOf(dot.lanterns) / 2 + 4}px)`,
                bottom: `${10 + sizeOf(dot.lanterns) / 2}px`,
              }}
            >
              {dot.name.split(' ')[0]} · {dot.lanterns}
            </span>
          ))}
      </div>
      <div className="relative mx-1 mt-1 h-3.5 text-[9.5px] font-semibold tabular-nums text-slate-500">
        {HOURS.filter((h) => h % 2 === 0).map((h) => (
          <span
            key={h}
            className={`absolute ${h === 0 ? '' : h === 12 ? '-translate-x-full' : '-translate-x-1/2'}`}
            style={{ left: `${(h / 12) * 100}%` }}
          >
            {String((19 + h) % 24).padStart(2, '0')}:00
          </span>
        ))}
      </div>
      <p className="mx-1 mt-0.5 truncate text-[9.5px] text-slate-500">
        ● size = lanterns that lost power · press a dot to show the group
      </p>
    </div>
  );
}
