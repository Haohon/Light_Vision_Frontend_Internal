/* eslint-disable react/prop-types */
import { Clock3, Info } from 'lucide-react';
import { Popup } from 'react-map-gl/mapbox';
import GlowingBadge from '../common/GlowingBadge';
import { getRuleStatePresentation, hasExplicitStreetlightV2Authority } from '../../utils/streetlightRulePresentation';
import { formatElectricalValue, getElectricalTelemetry } from '../../utils/electricalTelemetry';
import { isRecordFreshForDisplay } from '../../utils/lanternStatus';

const ElectricalMetric = ({ label, value }) => (
  <div className="min-w-0 rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
    <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">{label}</div>
    <div className="mt-1 truncate text-sm font-black text-amber-500" title={value}>{value}</div>
  </div>
);

export default function LanternInsightPopup({ hoveredNode, helpers, onOpenDetails }) {
  const {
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
  // Same contract the details drawer reads, so hovering a lantern and opening
  // it can never report different rule states for the same record.
  const rule = getRuleStatePresentation(hoveredNode, stateInfo);
  const hasV2 = hasExplicitStreetlightV2Authority(hoveredNode);
  const electrical = getElectricalTelemetry(hoveredNode);
  // Connectivity is not a map status. A silent lantern keeps the state above
  // and is drawn faded, so this popup states the radio's condition separately,
  // alongside the last-seen age it is derived from.
  const isNodeOnline = isRecordFreshForDisplay(hoveredNode);
  const powerFactorLabel = electrical.powerFactorSource.startsWith('derived_')
    ? 'Power Factor (Derived)'
    : 'Power Factor';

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

        <div className="mb-2 grid grid-cols-2 gap-2">
          <ElectricalMetric label="Voltage" value={formatElectricalValue(electrical.voltage, 2, 'V')} />
          <ElectricalMetric label="Current" value={formatElectricalValue(electrical.current, 3, 'A')} />
          <ElectricalMetric label="Active Power" value={formatElectricalValue(electrical.power, 2, 'W')} />
          <ElectricalMetric label={powerFactorLabel} value={formatElectricalValue(electrical.powerFactor, 3)} />
        </div>

        <div className="mb-4 min-w-0 rounded-lg bg-slate-100 p-2.5 text-center dark:bg-slate-800/50">
            <div className="text-[9px] font-bold uppercase tracking-wider text-slate-400">Status</div>
            <GlowingBadge
              status={stateInfo.state}
              className={`mx-auto mt-1 !gap-1 !px-2 !text-[9px] !tracking-normal ${getStateTextClass(stateInfo.state)}`}
            >
              {stateInfo.displayLabel}
            </GlowingBadge>
            {!isNodeOnline && (
              <div className="mt-1 text-[9px] font-bold uppercase tracking-wider text-slate-400">
                Last known · node not reporting
              </div>
            )}
        </div>

        {hasV2 && (
          <div className="mb-4 rounded-lg border border-cyan-500/25 bg-cyan-500/[0.06] px-3 py-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[9px] font-black uppercase tracking-wider text-cyan-600 dark:text-cyan-300">
                Backend rule
              </span>
              <span className={`rounded px-1.5 py-0.5 text-[9px] font-black ${
                rule.tone === 'pending'
                  ? 'bg-amber-500/15 text-amber-600 dark:text-amber-300'
                  : rule.tone === 'active'
                    ? 'bg-rose-500/15 text-rose-600 dark:text-rose-300'
                    : rule.tone === 'unknown'
                      ? 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                      : 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-300'
              }`}>
                {rule.isCandidate ? 'PENDING' : rule.ruleState}
              </span>
            </div>
            <div className={`mt-1 text-xs font-extrabold ${
              rule.isRetained
                ? 'text-slate-500 dark:text-slate-400'
                : 'text-slate-800 dark:text-slate-100'
            }`}>
              {rule.ruleId || '--'} · {rule.label}
            </div>
            {rule.isRetained && (
              <div className="mt-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Last classified rule — not re-evaluated while offline
              </div>
            )}
            {rule.isCandidate && (
              <div className="mt-1 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                Not yet shown as an active fault marker
              </div>
            )}
          </div>
        )}

        <div className="mb-4 flex items-center justify-between gap-2 rounded-md border border-slate-200 bg-slate-50 px-3 py-2 dark:border-slate-700 dark:bg-slate-800">
          <span className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
            <Clock3 className="h-3 w-3" /> Last Seen
          </span>
          <span className="flex items-center gap-1.5">
            <span
              title={isNodeOnline
                ? 'Reporting within the last hour'
                : 'No heartbeat in the last hour — the map presents this lantern as OFF'}
              className={`rounded border px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] ${isNodeOnline
                ? 'border-emerald-400/40 bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                : 'border-slate-400/40 bg-slate-500/15 text-slate-600 dark:text-slate-300'}`}
            >
              {isNodeOnline ? 'Online' : 'Offline'}
            </span>
            <span className="text-xs font-bold text-slate-700 dark:text-slate-300">
              {getIncidentAge(hoveredNode)}
            </span>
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
