/* eslint-disable react/prop-types */

const ISSUE_ROWS = [
  ['critical', 'Critical fault', 'bg-red-950'],
  ['lanternFault', 'Lantern fault', 'bg-rose-500'],
  ['supplyFault', 'Supply fault', 'bg-blue-500'],
  ['nodeFault', 'Node fault', 'bg-orange-500'],
  ['sensorFault', 'Sensor fault', 'bg-amber-500'],
];

export default function IssueAreaTooltip({ feature, point, variant = 'bar' }) {
  const properties = feature?.properties;
  if (!properties || !point) return null;

  const rows = ISSUE_ROWS
    .map(([key, label, color]) => [label, Number(properties[key] || 0), color])
    .filter(([, count]) => variant === 'focus' || count > 0);

  if (variant === 'focus') {
    return (
      <div
        className="pointer-events-none absolute z-[35]"
        style={{
          left: `${point.x + 18}px`,
          top: `${point.y + 18}px`,
        }}
      >
        <div className="w-[236px] rounded-md border border-cyan-300/25 bg-[#071421]/90 px-3.5 py-3 text-white shadow-2xl backdrop-blur-md">
          <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-2">
            <div>
              <div className="text-[11px] font-black uppercase tracking-[0.18em] text-cyan-200">
                Issue Breakdown
              </div>
              <div className="mt-0.5 text-[11px] font-semibold text-slate-400">
                Selected hexagon area
              </div>
            </div>
            <div className="rounded bg-yellow-300/15 px-2 py-1 text-right">
              <div className="text-2xl font-black leading-none text-yellow-300">{properties.count || 0}</div>
              <div className="text-[9px] font-bold uppercase tracking-wide text-yellow-100/80">total</div>
            </div>
          </div>
          <div className="mt-2 space-y-1.5">
            {rows.map(([label, count, color]) => (
              <div key={label} className="flex items-center justify-between gap-3 text-[12px]">
                <span className="inline-flex min-w-0 items-center gap-2">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-sm ${color}`} />
                  <span className="truncate font-semibold text-slate-100">{label}</span>
                </span>
                <span className="rounded bg-white/8 px-1.5 py-0.5 font-black tabular-nums text-slate-50">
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
        left: `${point.x + 18}px`,
        top: `${point.y + 18}px`,
      }}
    >
      <div className="min-w-[208px] border border-black/20 bg-[#2f2f2f]/95 px-2.5 py-2 text-white shadow-xl">
        <div className="flex items-baseline justify-between gap-4 font-serif text-base leading-tight">
          <span>Affected lanterns</span>
          <span>{properties.count || 0}</span>
        </div>
        <div className="mt-0.5 font-sans text-[10px] font-semibold uppercase tracking-wide text-slate-300">
          In this hexagonal area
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
}
