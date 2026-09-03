/* eslint-disable react/prop-types */
import { memo } from 'react';
import { AlertTriangle } from 'lucide-react';

// One area row, shared by the live coverage navigator and the historical
// navigator. `meta` is whatever trailing detail the caller wants on the right
// (live shows how many are on; history shows nothing).
function ParliamentListRow({
  parliament,
  isActive,
  issues = 0,
  meta = null,
  onSelect,
  onPrefetch,
}) {
  const lanternCount = parliament.nodeCount || parliament.operationalStats?.total || 0;

  return (
    <button
      onPointerEnter={onPrefetch}
      onFocus={onPrefetch}
      onClick={onSelect}
      aria-pressed={isActive}
      className={`map-list-row relative mb-2 grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left shadow-sm transition-all duration-200 active:scale-[0.98]
        ${isActive
          ? 'border-cyan-400/70 bg-cyan-50/50 ring-1 ring-cyan-400/25 dark:border-cyan-400/60 dark:bg-[#26384a]'
          : 'border-slate-300 bg-white hover:-translate-y-[1px] hover:border-slate-400 hover:bg-slate-50 dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70 dark:hover:bg-[#2b384d]'}`}
    >
      <span className="min-w-0">
        <span className="flex flex-wrap items-center gap-1.5">
          <span className="break-words text-[14px] font-semibold leading-5 text-slate-900 [overflow-wrap:anywhere] dark:text-white">
            {parliament.name}
          </span>
          {issues > 0 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-rose-400/25 bg-rose-500/10 px-1.5 py-0.5 text-[9px] font-semibold uppercase tracking-wide text-rose-600 shadow-sm shadow-rose-600/10 dark:text-rose-300">
              <AlertTriangle className="h-2.5 w-2.5" />
              {issues} {issues === 1 ? 'issue' : 'issues'}
            </span>
          )}
        </span>
        <span className="mt-1 flex items-center gap-2 text-xs font-medium text-slate-500 dark:text-slate-400">
          <span>{lanternCount.toLocaleString()} lanterns</span>
        </span>
      </span>
      {meta}
    </button>
  );
}

export default memo(ParliamentListRow);
