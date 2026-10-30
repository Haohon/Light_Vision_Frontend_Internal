/* eslint-disable react/prop-types */
import { ChevronRight, History, MapPin, Wrench } from 'lucide-react';
import InfoHint from './InfoHint';
import {
  INCIDENT_STATUS_COLORS,
  MAINTENANCE_STATUS_COLORS,
  SLA_STATUS_COLORS,
  formatIncidentStatus,
} from '../incidentConstants';
import {
  INCIDENT_STATUS_HELP,
  MAINTENANCE_STATUS_HELP,
  SLA_STATUS_HELP,
  formatDateTime,
  formatDuration,
  getPrimaryAction,
  getSeverityTone,
  ordinal,
} from '../incidentPresentation';

/**
 * One incident, arranged so it reads top-to-bottom as a sentence:
 * what is wrong -> where -> how long and what state -> what to do next.
 *
 * This replaces a twelve-column table that needed 1,100px of horizontal scroll
 * and gave every column equal visual weight. The same twelve facts are all
 * still here; they are ranked instead of tabulated, and each badge can explain
 * itself rather than assuming the reader knows the vocabulary.
 */
export default function IncidentRow({
  incident,
  onOpen,
  onAcknowledge,
  onRequestMaintenance,
  isWorking,
}) {
  const severity = String(incident.severity || 'LOW').toUpperCase();
  const tone = getSeverityTone(severity);
  const statusColors = INCIDENT_STATUS_COLORS[incident.incident_status];
  const statusHelp = INCIDENT_STATUS_HELP[incident.incident_status];
  const maintenanceStatus = incident.maintenance?.status;
  const ticketIds = incident.maintenance?.ticket_ids || [];
  const slaStatus = incident.sla_status || 'ON_TRACK';
  const repeatIndex = Number(incident.recurrence?.index || 1);
  const repeatWindow = Number(incident.recurrence?.window_days || 30);
  const affected = Number(incident.affected_current || 0);
  const totalMembers = Number(incident.total_members || 1);
  const startedAt = incident.opened_at || incident.confirmed_at;
  const action = getPrimaryAction(incident);

  const runAction = (event) => {
    event.stopPropagation();
    if (action?.key === 'acknowledge') onAcknowledge?.(incident);
    if (action?.key === 'request-maintenance') onRequestMaintenance?.(incident);
  };

  return (
    <article
      role="button"
      tabIndex={0}
      onClick={() => onOpen?.(incident)}
      onKeyDown={(event) => {
        if (event.key === 'Enter' || event.key === ' ') {
          event.preventDefault();
          onOpen?.(incident);
        }
      }}
      className="group relative flex cursor-pointer gap-3 border-b border-slate-200 p-4 transition last:border-b-0 hover:bg-slate-50 focus:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-cyan-400 dark:border-white/5 dark:hover:bg-white/[0.035]"
    >
      <span className={`mt-1 h-auto w-1 shrink-0 rounded-full ${tone.rail}`} aria-hidden="true" />

      <div className="min-w-0 flex-1 space-y-2">
        {/* What is wrong */}
        <div className="flex flex-wrap items-center gap-2">
          <span
            className={`rounded-md border px-2 py-0.5 text-[9px] font-black uppercase tracking-wide ${tone.badge}`}
          >
            {severity}
          </span>
          <strong className="text-sm font-black text-slate-900 dark:text-white">
            {incident.fault_title || incident.fault_code || 'Incident'}
          </strong>
          <span className="rounded bg-slate-100 px-1.5 py-0.5 font-mono text-[10px] font-bold text-slate-600 dark:bg-white/5 dark:text-slate-300">
            {incident.primary_rule_id}
          </span>
          <span className="font-mono text-[10px] font-bold text-slate-400">
            {incident.incident_id}
          </span>
        </div>

        {/* Where */}
        <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
          <MapPin className="h-3.5 w-3.5 shrink-0" />
          <span className="text-slate-700 dark:text-slate-200">
            {incident.parlimen_name || 'Unknown parliament'}
          </span>
          {(incident.group_name || incident.group_id) && (
            <>
              <span aria-hidden="true">·</span>
              <span>{incident.group_name || incident.group_id}</span>
            </>
          )}
          <span aria-hidden="true">·</span>
          <span className="inline-flex items-center gap-1">
            {incident.scope_type} scope
            <InfoHint label="Scope">
              What this one case covers. NODE is a single lantern; GROUP, FEEDER, CIRCUIT, CABINET
              and ZONE are shared electrical or operational areas; OTBR is a gateway.
            </InfoHint>
          </span>
          <span aria-hidden="true">·</span>
          <span>
            <strong className={affected ? 'text-rose-500' : 'text-emerald-500'}>{affected}</strong>
            {' of '}
            {totalMembers}
            {totalMembers === 1 ? ' lantern' : ' lanterns'}
            {' affected'}
          </span>
        </div>

        {/* How long and what state */}
        <div className="flex flex-wrap items-center gap-1.5">
          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase ${statusColors?.badge || ''}`}
          >
            {formatIncidentStatus(incident.incident_status)}
            {statusHelp && (
              <InfoHint label={formatIncidentStatus(incident.incident_status)}>
                {`${statusHelp.meaning} Next: ${statusHelp.next}`}
              </InfoHint>
            )}
          </span>

          <span
            className="rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[9px] font-black uppercase text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
            title={`Started ${formatDateTime(startedAt)}`}
          >
            {formatDuration(startedAt)} old
          </span>

          {ticketIds.length ? (
            <span
              className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase ${MAINTENANCE_STATUS_COLORS[maintenanceStatus] || ''}`}
            >
              <Wrench className="h-3 w-3" />
              {ticketIds.length > 1 ? `${ticketIds.length} tickets` : ticketIds[0]}
              {' · '}
              {String(maintenanceStatus || '').replace(/_/g, ' ')}
              <InfoHint label="Maintenance" align="right">
                {MAINTENANCE_STATUS_HELP[maintenanceStatus] || 'Status of the linked field work.'}
              </InfoHint>
            </span>
          ) : (
            <span className="inline-flex items-center gap-1 rounded-full border border-slate-200 bg-slate-50 px-2.5 py-1 text-[9px] font-black uppercase text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
              No field work
              <InfoHint label="No field work" align="right">
                No maintenance ticket is linked to this incident yet. Not every problem needs one —
                many recover on their own.
              </InfoHint>
            </span>
          )}

          <span
            className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase ${SLA_STATUS_COLORS[slaStatus] || ''}`}
          >
            SLA {String(slaStatus).replace(/_/g, ' ')}
            <InfoHint label="SLA" align="right">
              {SLA_STATUS_HELP[slaStatus] || 'Time budget for resolving this incident.'}
              {' This clock is separate from the maintenance ticket clock.'}
            </InfoHint>
          </span>

          {repeatIndex > 1 && (
            <span className="inline-flex items-center gap-1 rounded-full border border-violet-500/30 bg-violet-500/10 px-2.5 py-1 text-[9px] font-black uppercase text-violet-600 dark:text-violet-300">
              <History className="h-3 w-3" />
              {`${ordinal(repeatIndex)} time in ${repeatWindow}d`}
              <InfoHint label="Repeat" align="right">
                {`This same problem has now happened ${repeatIndex} times on this equipment within ${repeatWindow} days. Repeats often mean the underlying cause was never fixed.`}
              </InfoHint>
            </span>
          )}
        </div>
      </div>

      {/* What to do next */}
      <div className="flex shrink-0 flex-col items-end justify-center gap-2">
        {action && (
          <button
            type="button"
            onClick={runAction}
            disabled={isWorking}
            title={action.hint}
            className="whitespace-nowrap rounded-xl bg-slate-950 px-3 py-2 text-[11px] font-black text-white transition hover:-translate-y-0.5 disabled:opacity-50 dark:bg-amber-400 dark:text-slate-950"
          >
            {action.label}
          </button>
        )}
        <span className="flex items-center gap-1 whitespace-nowrap text-[11px] font-black text-slate-500 group-hover:text-cyan-600 dark:text-slate-400 dark:group-hover:text-cyan-300">
          Open case
          <ChevronRight className="h-3.5 w-3.5" />
        </span>
      </div>
    </article>
  );
}
