/* eslint-disable react/prop-types */
import { memo, forwardRef, useImperativeHandle, useState } from 'react';

// The infrastructure states are one Site issue row. Node fault is the
// controller's (stateDimensions.getDeviceFault): its own diagnostics, and a
// lamp-not-lighting or relay fault the node is to blame for, which the
// lantern state names NODE_FAULT (utils/controllerFault.js). Each row sums
// its own property keys.
const ISSUE_ROWS = [
  [['critical', 'blackoutLanterns', 'assetFault', 'supplyFault'], 'Site issue', 'bg-[#ff334e]'],
  [['lanternFault'], 'Lantern fault', 'bg-rose-500'],
  [['nodeFault', 'sensorFault'], 'Node fault', 'bg-purple-400'],
  [['dayBurner'], 'Day burner', 'bg-orange-400'],
];

const IssueAreaTooltip = forwardRef(({ variant = 'bar' }, ref) => {
  const [feature, setFeature] = useState(null);
  const [point, setPoint] = useState(null);

  useImperativeHandle(ref, () => ({
    update: (newFeature, newPoint) => {
      setFeature(newFeature);
      setPoint(newPoint);
    },
  }));

  const properties = feature?.properties;
  if (!properties || !point) return null;

  // A bar raised by one panel row (Historical) is that row's lanterns: named
  // by the row, with no fault breakdown.
  const filterLabel = properties.filterLabel || null;
  const rows = filterLabel
    ? []
    : ISSUE_ROWS.map(([keys, label, color]) => [
        label,
        keys.reduce((sum, key) => sum + Number(properties[key] || 0), 0),
        color,
      ]).filter(([, count]) => variant === 'focus' || count > 0);

  if (variant === 'focus') {
    return (
      <div
        className="pointer-events-none absolute z-[35]"
        style={{
          left: 0,
          top: 0,
          transform: `translate3d(var(--map-tooltip-x, ${point.x + 18}px), var(--map-tooltip-y, ${point.y + 18}px), 0)`,
          willChange: 'transform',
        }}
      >
        <div className="w-[236px] rounded-md border border-slate-200 dark:border-cyan-300/25 bg-white/95 dark:bg-[#071421]/90 px-3.5 py-3 text-slate-900 dark:text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-white/10 pb-2">
            <div>
              <div className="text-[11px] font-black uppercase tracking-[0.18em] text-cyan-700 dark:text-cyan-200">
                Issue Breakdown
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                Selected hexagon area
              </div>
            </div>
            <div className="rounded bg-yellow-500/10 dark:bg-yellow-300/15 px-2 py-1 text-right">
              <div className="text-2xl font-black leading-none text-yellow-600 dark:text-yellow-300">
                {properties.count || 0}
              </div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-yellow-700/80 dark:text-yellow-100/80">
                total
              </div>
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            {rows.map(([label, count, color]) => (
              <div key={label} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${color}`} />
                  <span className="truncate font-semibold text-slate-700 dark:text-slate-100">
                    {label}
                  </span>
                </span>
                <span className="min-w-[24px] text-center rounded border border-slate-200/80 bg-slate-100 px-2 py-0.5 font-black tabular-nums text-slate-900 dark:border-white/15 dark:bg-white/10 dark:text-white">
                  {count}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pointer-events-none absolute z-[35]"
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(var(--map-tooltip-x, ${point.x + 18}px), var(--map-tooltip-y, ${point.y + 18}px), 0)`,
        willChange: 'transform',
      }}
    >
      <div className="min-w-[208px] border border-slate-200 dark:border-black/20 bg-white/95 dark:bg-[#2f2f2f]/95 px-2.5 py-2 text-slate-900 dark:text-white shadow-xl">
        <div className="flex items-baseline justify-between gap-4 font-serif text-base leading-tight">
          <span>{filterLabel || 'Affected lanterns'}</span>
          <span>{properties.count || 0}</span>
        </div>
        <div className="mt-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:text-slate-300">
          {properties.count || 0} of {properties.totalCount || properties.count || 0} registered
          {' · '}
          {properties.faultPct || 0}%{filterLabel ? ' of them' : ' affected'}
        </div>
        <div className="mt-1 space-y-0.5 font-serif text-[15px] leading-tight">
          {rows.map(([label, count, color]) => (
            <div key={label} className="flex items-center justify-between gap-4">
              <span className="inline-flex min-w-0 items-center gap-1.5">
                <span className={`h-2 w-2 shrink-0 ${color}`} />
                <span className="truncate">{label}</span>
              </span>
              <span className="tabular-nums">{count}</span>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
});

IssueAreaTooltip.displayName = 'IssueAreaTooltip';

export default memo(IssueAreaTooltip);
