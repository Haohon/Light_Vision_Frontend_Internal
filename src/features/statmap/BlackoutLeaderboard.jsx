/* eslint-disable react/prop-types */
/*
 * Last night's blackout groups as a top-10 board on the Test map (user,
 * 18 Nov 2026): "use this last night blackout group leader board, and show
 * the top 10 blackout group with maybe the earliest, and when user click
 * every row, they can see directly in the map with their area and individual
 * lantern just like how live map do".
 *
 * The groups and their numbers are the Statistic page's own (its Blackout
 * groups list): the lanterns counted on a group are the ones that lost power.
 * Each row's bar is the night from 19:00 to 07:00 with the group's dark spell
 * on it, so the earliest cuts read at a glance.
 */
import { ChevronDown, ChevronUp, ZapOff } from 'lucide-react';
import { clock, darkMinutes, howItEnded } from '../statistics/blackoutGroupText';
import { BLACKOUT_SORTS, nightSpan } from './statMapData';

const VIOLET = '#a78bfa';

const areaText = (group) =>
  String(group.parlimen || '')
    .replace(/^parlimen\s+/i, '')
    .trim() || 'Unknown area';

function NightBar({ span, selected }) {
  return (
    <div className="relative mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-white/10">
      {/* Midnight. */}
      <span className="absolute inset-y-0 left-1/2 w-px bg-white/25" aria-hidden="true" />
      {span && (
        <span
          className="absolute inset-y-0 rounded-full"
          style={{
            left: `${span.start * 100}%`,
            width: `max(3px, ${(span.end - span.start) * 100}%)`,
            backgroundColor: selected ? '#c4b5fd' : VIOLET,
          }}
        />
      )}
    </div>
  );
}

export default function BlackoutLeaderboard({
  groups = [],
  total = 0,
  sortKey,
  onSort,
  selectedId,
  onSelect,
  reportDate,
  loading = false,
  collapsed = false,
  onToggleCollapsed,
}) {
  return (
    <section
      aria-label="Last night's blackout groups"
      className="pointer-events-auto absolute left-[364px] top-[104px] z-20 flex max-h-[calc(100%-220px)] w-[330px] flex-col overflow-hidden rounded-2xl border border-white/10 bg-[#0b1220]/95 shadow-2xl backdrop-blur min-[1760px]:top-3 min-[1760px]:max-h-[calc(100%-130px)]"
    >
      <button
        type="button"
        onClick={onToggleCollapsed}
        aria-expanded={!collapsed}
        className="flex items-start justify-between gap-2 border-b border-white/10 px-4 py-3 text-left hover:bg-white/[0.03]"
      >
        <span className="min-w-0">
          <span className="flex items-center gap-1.5 text-[15px] font-black text-white">
            <ZapOff className="h-4 w-4 text-violet-300" aria-hidden="true" />
            Blackout groups
          </span>
          <span className="block text-[10px] font-bold uppercase tracking-wider text-slate-400">
            {loading
              ? 'Loading last night…'
              : total
                ? `Last night · top ${Math.min(groups.length, total)} of ${total} · press a row`
                : 'Last night · none'}
          </span>
        </span>
        {collapsed ? (
          <ChevronDown className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        ) : (
          <ChevronUp className="mt-1 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
        )}
      </button>

      {!collapsed && total > 0 && (
        <>
          <div
            role="group"
            aria-label="Order the groups by"
            className="flex gap-1 border-b border-white/10 px-3 py-2"
          >
            {BLACKOUT_SORTS.map((sort) => {
              const active = sort.key === sortKey;
              return (
                <button
                  key={sort.key}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSort(sort.key)}
                  className={`rounded-full px-2.5 py-1 text-[11px] font-bold transition-colors ${
                    active
                      ? 'bg-violet-500 text-white'
                      : 'text-slate-300 hover:bg-white/10 hover:text-white'
                  }`}
                >
                  {sort.label}
                </button>
              );
            })}
          </div>

          <ol className="min-h-0 flex-1 space-y-1 overflow-y-auto p-2">
            {groups.map((group, index) => {
              const selected = group.id === selectedId;
              const minutes = darkMinutes(group);
              return (
                <li key={group.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(group.id)}
                    aria-pressed={selected}
                    title={selected ? 'Press again to go back' : `Show ${group.name} on the map`}
                    className={`w-full rounded-xl border px-2.5 py-2 text-left transition-colors ${
                      selected
                        ? 'border-violet-400/70 bg-violet-500/20'
                        : 'border-transparent hover:border-white/10 hover:bg-white/[0.05]'
                    }`}
                  >
                    <span className="flex items-start gap-2.5">
                      <span
                        className={`mt-0.5 grid h-6 w-6 shrink-0 place-items-center rounded-full text-[11px] font-black tabular-nums ${
                          selected ? 'bg-violet-400 text-slate-950' : 'bg-white/10 text-slate-200'
                        }`}
                      >
                        {index + 1}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline justify-between gap-2">
                          <span className="truncate text-[13px] font-black text-white">
                            {group.name}
                          </span>
                          <span className="shrink-0 text-[13px] font-black tabular-nums text-white">
                            {group.critical.length}
                            <span className="ml-1 text-[10px] font-semibold text-slate-400">
                              {group.critical.length === 1 ? 'lantern' : 'lanterns'}
                            </span>
                          </span>
                        </span>
                        <span className="block truncate text-[11px] font-semibold text-slate-400">
                          {areaText(group)}
                          {' · '}
                          <span className="text-slate-200">
                            Lost power {clock(group.started_at) || '—'}
                          </span>
                          {minutes !== null ? ` · ${minutes} min dark` : ''}
                        </span>
                        <NightBar span={nightSpan(group, reportDate)} selected={selected} />
                        {selected && (
                          <span className="mt-1 block text-[11px] font-semibold text-violet-200">
                            {howItEnded(group)}
                          </span>
                        )}
                      </span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ol>
          <div className="flex justify-between border-t border-white/10 px-4 py-1.5 text-[10px] font-semibold text-slate-500">
            <span>19:00</span>
            <span>bar = when it was dark</span>
            <span>07:00</span>
          </div>
        </>
      )}
    </section>
  );
}
