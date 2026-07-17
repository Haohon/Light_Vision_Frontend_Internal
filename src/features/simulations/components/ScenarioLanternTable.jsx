/* eslint-disable react/prop-types */
import { useRef } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { LoaderCircle } from 'lucide-react';
import { STATUS_FIELDS } from '../simulationConstants';

export default function ScenarioLanternTable({
  changeLanternStatus,
  lanterns,
  scenarioId,
  working,
}) {
  const scrollRef = useRef(null);
  const rowVirtualizer = useVirtualizer({
    count: lanterns.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 49,
    overscan: 8,
  });

  if (working === `load:${scenarioId}`) {
    return <LoaderCircle className="mx-auto h-5 w-5 animate-spin text-cyan-400" />;
  }

  return (
    <div
      ref={scrollRef}
      role="table"
      aria-rowcount={lanterns.length}
      className="max-h-80 overflow-auto rounded-lg border border-slate-800 text-left text-xs"
    >
      <div className="min-w-[760px]">
        <div role="row" className="sticky top-0 z-10 grid grid-cols-[minmax(140px,0.8fr)_minmax(220px,1.4fr)_minmax(180px,1fr)_minmax(160px,0.8fr)] bg-[#111a2d] font-bold text-slate-400">
          <div role="columnheader" className="px-3 py-2.5">Lantern</div>
          <div role="columnheader" className="px-3 py-2.5">Group / road</div>
          <div role="columnheader" className="px-3 py-2.5">Coordinates</div>
          <div role="columnheader" className="px-3 py-2.5">Simulated status</div>
        </div>
        <div
          role="rowgroup"
          className="relative"
          style={{ height: `${rowVirtualizer.getTotalSize()}px` }}
        >
          {rowVirtualizer.getVirtualItems().map((virtualRow) => {
            const lantern = lanterns[virtualRow.index];
            return (
              <div
                key={lantern.id}
                role="row"
                aria-rowindex={virtualRow.index + 1}
                className="absolute left-0 top-0 grid w-full grid-cols-[minmax(140px,0.8fr)_minmax(220px,1.4fr)_minmax(180px,1fr)_minmax(160px,0.8fr)] border-t border-slate-800 text-slate-300"
                style={{ transform: `translateY(${virtualRow.start}px)` }}
              >
                <div role="cell" className="px-3 py-2 font-mono">{lantern.lantern_id}</div>
                <div role="cell" className="truncate px-3 py-2">{lantern.group_id}</div>
                <div role="cell" className="px-3 py-2 font-mono text-slate-500">{lantern.lat.toFixed(5)}, {lantern.lon.toFixed(5)}</div>
                <div role="cell" className="px-3 py-2">
                <select
                  value={lantern.simulated_status}
                  disabled={working === `lantern:${lantern.id}`}
                  onChange={(event) => changeLanternStatus(scenarioId, lantern, event.target.value)}
                  className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 font-bold text-white outline-none focus:border-cyan-400 disabled:opacity-50"
                >
                  {STATUS_FIELDS.map(([key, label]) => <option key={key} value={key}>{label}</option>)}
                </select>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
