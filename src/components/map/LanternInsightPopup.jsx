/* eslint-disable react/prop-types */
import {
  Activity,
  AlertTriangle,
  ArrowRight,
  CheckCircle2,
  Clock3,
  Gauge,
  Waves,
  Zap,
} from 'lucide-react';
import { Popup } from 'react-map-gl/mapbox';
import GlowingBadge from '../common/GlowingBadge';
import {
  getRuleStatePresentation,
  hasExplicitStreetlightV2Authority,
} from '../../utils/streetlightRulePresentation';
import { formatElectricalValue, getElectricalTelemetry } from '../../utils/electricalTelemetry';
import { isRecordFreshForDisplay } from '../../utils/lanternStatus';
import { getLanternCountedState } from '../../features/map/lanternStateInfo';
import {
  SEVERITY_CRITICAL,
  SEVERITY_MAJOR,
  SEVERITY_WARNING,
  incidentForRule,
  primaryIncidentOf,
} from '../../features/map/lanternCardSummary';

/*
 * The hover card on a lantern (user, 28 Oct: "make it more modern ... match
 * our system theme"). It follows the Lantern Details card: the cyan glass
 * panel, cyan section labels, and the incident named in plain words by the
 * same lanternCardSummary helpers -- never a rule id the operator would have
 * to look up -- so hovering a lantern and opening it say the same thing.
 */
const SEVERITY_TONE = {
  [SEVERITY_CRITICAL]: {
    accent: 'from-rose-500/90 via-rose-400/50 to-transparent',
    panel: 'border-rose-400/30 bg-rose-500/[0.07] dark:border-rose-400/25 dark:bg-rose-500/[0.09]',
    text: 'text-rose-600 dark:text-rose-300',
  },
  [SEVERITY_MAJOR]: {
    accent: 'from-orange-500/90 via-orange-400/50 to-transparent',
    panel:
      'border-orange-400/30 bg-orange-500/[0.07] dark:border-orange-400/25 dark:bg-orange-500/[0.09]',
    text: 'text-orange-600 dark:text-orange-300',
  },
  [SEVERITY_WARNING]: {
    accent: 'from-amber-500/90 via-amber-400/50 to-transparent',
    panel:
      'border-amber-400/30 bg-amber-500/[0.07] dark:border-amber-400/25 dark:bg-amber-500/[0.09]',
    text: 'text-amber-600 dark:text-amber-300',
  },
};
const HEALTHY_ACCENT = 'from-cyan-500/80 via-cyan-400/40 to-transparent';

const Reading = ({ icon: Icon, label, value, unit, title }) => {
  const missing = value === '--';
  return (
    <div
      title={title}
      className="min-w-0 rounded-xl border border-slate-200/80 bg-white/65 px-2.5 py-2 dark:border-white/[0.06] dark:bg-white/[0.035]"
    >
      <div className="flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">
        <Icon className="h-3 w-3 shrink-0 text-cyan-600 dark:text-cyan-300" aria-hidden="true" />
        <span className="truncate">{label}</span>
      </div>
      <div className="mt-0.5 flex min-w-0 items-baseline gap-1">
        <span
          className={`truncate text-[15px] font-black tabular-nums leading-tight ${missing ? 'text-slate-400 dark:text-slate-500' : 'text-slate-950 dark:text-white'}`}
        >
          {value}
        </span>
        {!missing && unit && (
          <span className="text-[10px] font-bold text-slate-400 dark:text-slate-500">{unit}</span>
        )}
      </div>
    </div>
  );
};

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
  const lastSeen = getIncidentAge(hoveredNode);
  const powerFactorDerived = electrical.powerFactorSource.startsWith('derived_');

  // The incident the map counts this lantern under, in the card's words; a
  // fault still waiting for its confirming reading is shown as such.
  const counted = primaryIncidentOf(hoveredNode, getLanternCountedState(hoveredNode), rule.ruleId);
  const pending =
    !counted && rule.isCandidate
      ? incidentForRule(rule.candidateRuleId || rule.ruleId, hoveredNode)
      : null;
  const incident = counted || pending;
  const tone = incident
    ? SEVERITY_TONE[incident.severity] || SEVERITY_TONE[SEVERITY_WARNING]
    : null;
  const incidentStatus = pending
    ? {
        label: 'Awaiting confirmation',
        className: 'bg-amber-500/15 text-amber-700 dark:text-amber-300',
      }
    : rule.isRetained || !isNodeOnline
      ? { label: 'Last known', className: 'bg-slate-500/15 text-slate-600 dark:text-slate-300' }
      : { label: 'Active', className: 'bg-rose-500/15 text-rose-700 dark:text-rose-300' };
  const groupName = getGroupName(hoveredNode);

  return (
    <Popup
      longitude={pos[0]}
      latitude={pos[1]}
      closeButton={false}
      closeOnClick={false}
      anchor="bottom"
      offset={18}
      className="lantern-insight-popup z-[100]"
      maxWidth="300px"
    >
      <div className="relative w-[280px] overflow-hidden rounded-2xl border border-cyan-400/25 bg-[linear-gradient(140deg,rgba(8,145,178,0.12),rgba(255,255,255,0.97)_55%)] shadow-[0_18px_45px_-12px_rgba(2,6,23,0.45)] backdrop-blur-md dark:border-cyan-400/20 dark:bg-[linear-gradient(140deg,rgba(8,145,178,0.2),rgba(2,6,23,0.96)_55%)]">
        <div
          className={`h-[3px] w-full bg-gradient-to-r ${tone ? tone.accent : HEALTHY_ACCENT}`}
          aria-hidden="true"
        />

        <div className="p-3.5">
          <div className="flex min-w-0 items-center justify-between gap-2">
            <span className="flex min-w-0 items-center gap-1.5">
              <span
                className={`h-2 w-2 shrink-0 rounded-full ${stateInfo.isOutOfService ? 'bg-slate-500' : getStateDotClass(stateInfo.state)}`}
              />
              <span className="truncate text-[10px] font-black uppercase tracking-[0.16em] text-cyan-700 dark:text-cyan-300">
                Lantern
              </span>
            </span>
            <GlowingBadge
              status={stateInfo.state}
              className={`!gap-1 !px-2 !text-[9px] !tracking-[0.06em] ${getStateTextClass(stateInfo.state)}`}
            >
              {stateInfo.displayLabel}
            </GlowingBadge>
          </div>

          <div className="mt-1.5 text-2xl font-black leading-none text-slate-950 [overflow-wrap:anywhere] dark:text-white">
            {getLanternDisplayId(hoveredNode)}
          </div>
          <div className="mt-1 text-[10px] font-extrabold uppercase tracking-wide text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
            {groupName === 'Unassigned group' ? 'No group' : `Group ${groupName}`}
          </div>

          <div className="mt-3 flex min-w-0 items-center justify-between gap-2 rounded-xl border border-slate-200/80 bg-white/65 px-2.5 py-1.5 dark:border-white/[0.06] dark:bg-white/[0.035]">
            <span className="flex min-w-0 items-center gap-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300">
              <Clock3
                className="h-3.5 w-3.5 shrink-0 text-cyan-600 dark:text-cyan-300"
                aria-hidden="true"
              />
              <span className="truncate">Last seen {lastSeen}</span>
            </span>
            <span
              title={
                isNodeOnline
                  ? 'Reporting within the last hour'
                  : 'No heartbeat in the last hour. The map shows its last known state.'
              }
              className={`inline-flex shrink-0 items-center gap-1 rounded-full px-2 py-0.5 text-[9px] font-black uppercase tracking-[0.08em] ${
                isNodeOnline
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
              }`}
            >
              <span
                className={`h-1.5 w-1.5 rounded-full ${isNodeOnline ? 'animate-pulse bg-emerald-500' : 'bg-slate-400'}`}
              />
              {isNodeOnline ? 'Online' : 'Offline'}
            </span>
          </div>

          {incident ? (
            <div
              className={`mt-2 rounded-xl border px-2.5 py-2 ${tone.panel}`}
              title={incident.title || undefined}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.1em] ${tone.text}`}
                >
                  <AlertTriangle className="h-3 w-3" aria-hidden="true" />
                  {incident.severity || 'Incident'}
                </span>
                <span
                  className={`rounded-full px-1.5 py-px text-[9px] font-black uppercase tracking-[0.06em] ${incidentStatus.className}`}
                >
                  {incidentStatus.label}
                </span>
              </div>
              <div
                className={`mt-1 text-[13px] font-black leading-snug [overflow-wrap:anywhere] ${tone.text}`}
              >
                {incident.headline}
              </div>
              {incident.detail && (
                <div className="mt-0.5 text-[11px] font-semibold leading-snug text-slate-600 [overflow-wrap:anywhere] dark:text-slate-300">
                  {incident.detail}
                </div>
              )}
            </div>
          ) : (
            hasV2 && (
              <div className="mt-2 flex items-center gap-1.5 rounded-xl border border-emerald-400/25 bg-emerald-500/[0.07] px-2.5 py-1.5 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                <CheckCircle2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                No open issue
              </div>
            )
          )}

          <div className="mt-3 flex items-center justify-between gap-2">
            <span className="text-[9px] font-black uppercase tracking-[0.12em] text-cyan-700 dark:text-cyan-300">
              {isNodeOnline ? 'Live readings' : 'Last readings'}
            </span>
            {!isNodeOnline && (
              <span className="text-[9px] font-bold text-slate-500 dark:text-slate-400">
                {lastSeen}
              </span>
            )}
          </div>
          <div className={`mt-1 grid grid-cols-2 gap-1.5 ${isNodeOnline ? '' : 'opacity-75'}`}>
            <Reading
              icon={Zap}
              label="Voltage"
              value={formatElectricalValue(electrical.voltage, 2)}
              unit="V"
            />
            <Reading
              icon={Activity}
              label="Current"
              value={formatElectricalValue(electrical.current, 3)}
              unit="A"
            />
            <Reading
              icon={Gauge}
              label="Power"
              value={formatElectricalValue(electrical.power, 2)}
              unit="W"
            />
            <Reading
              icon={Waves}
              label={powerFactorDerived ? 'Power factor*' : 'Power factor'}
              value={formatElectricalValue(electrical.powerFactor, 3)}
              title={
                powerFactorDerived
                  ? 'Worked out from power, voltage and current; the node does not report it.'
                  : undefined
              }
            />
          </div>

          <button
            type="button"
            onClick={(event) => {
              event.stopPropagation();
              onOpenDetails(hoveredNode);
            }}
            className="group mt-3 flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-amber-400 to-amber-500 py-2.5 text-xs font-black text-slate-950 shadow-lg shadow-amber-500/25 transition hover:from-amber-300 hover:to-amber-400 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-amber-300/70 active:scale-[0.98]"
          >
            View details
            <ArrowRight
              className="h-4 w-4 transition-transform group-hover:translate-x-0.5"
              aria-hidden="true"
            />
          </button>
        </div>
      </div>
    </Popup>
  );
}
