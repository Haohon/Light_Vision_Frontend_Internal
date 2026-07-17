/* eslint-disable react/prop-types */
import { Clock3, Info } from 'lucide-react';
import { Popup } from 'react-map-gl/mapbox';
import GlowingBadge from '../common/GlowingBadge';

export default function LanternInsightPopup({ hoveredNode, helpers, onOpenDetails }) {
  const {
    getDevicePower,
    getGroupName,
    getIncidentAge,
    getLanternDisplayId,
    getLanternPosition,
    getLanternStateInfo,
    getStateDotClass,
    getStateTextClass,
  } = helpers;

  const pos = hoveredNode ? getLanternPosition(hoveredNode) : null;
  if (!hoveredNode || !pos) return null;

  const stateInfo = getLanternStateInfo(hoveredNode);

  return (
    <Popup
      longitude={pos[0]}
      latitude={pos[1]}
      closeButton={false}
      closeOnClick={false}
      anchor="bottom"
      offset={24}
      className="z-[100]"
    >
      <div className="flex min-w-[240px] max-w-[320px] flex-col rounded-2xl border border-slate-200/80 bg-white/95 p-4 shadow-2xl backdrop-blur dark:border-slate-700 dark:bg-slate-900/95">
        <div className="mb-3 flex items-center justify-between border-b border-slate-200 pb-3 dark:border-slate-800">
          <h3 className="text-[10px] font-black uppercase tracking-[0.2em] text-slate-500 dark:text-slate-400">Lantern Insight</h3>
          <span className={`h-2.5 w-2.5 rounded-full ${getStateDotClass(stateInfo.state)}`} />
        </div>
        <div className="mb-1 break-words text-base font-black text-slate-900 [overflow-wrap:anywhere] dark:text-white">
          {getLanternDisplayId(hoveredNode)}
        </div>
        <div className="mb-4 break-words text-xs font-semibold text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
          Group: {getGroupName(hoveredNode)}
        </div>

        <div className="mb-4 grid grid-cols-[minmax(0,0.85fr)_minmax(112px,1.15fr)] gap-2">
          <div className="min-w-0 rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Power Draw</div>
            <div className="mt-1 text-sm font-black text-amber-500">{getDevicePower(hoveredNode)}W</div>
          </div>
          <div className="min-w-0 rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Status</div>
            <GlowingBadge
              status={stateInfo.state}
              className={`mx-auto mt-1 !gap-1 !px-2 !text-[9px] !tracking-normal ${getStateTextClass(stateInfo.state)}`}
            >
              {stateInfo.displayLabel}
            </GlowingBadge>
          </div>
        </div>

        <div className="mb-4 flex items-center justify-between rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Clock3 className="h-3 w-3" /> Last Seen
          </span>
          <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
            {getIncidentAge(hoveredNode)}
          </span>
        </div>

        <button
          onClick={(event) => {
            event.stopPropagation();
            onOpenDetails(hoveredNode);
          }}
          className="flex w-full items-center justify-center gap-2 rounded-lg bg-amber-500 py-2.5 text-xs font-black uppercase tracking-wider text-slate-900 shadow-md shadow-amber-500/20 transition-colors hover:bg-amber-400 active:scale-[0.97]"
        >
          <Info className="h-4 w-4" />
          View Details
        </button>
      </div>
    </Popup>
  );
}
