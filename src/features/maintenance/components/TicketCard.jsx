/* eslint-disable react/prop-types */
import { memo } from 'react';
import { CheckCircle2, Clock3, MapPin, PauseCircle } from 'lucide-react';
import { RESOLUTION_LABELS, holdReasonLabel } from '../maintenanceConstants';
import { formatAge, parliamentName, stillAffectedCount, ticketPlace } from '../maintenanceUtils';
import {
  CrewChip,
  PriorityBadge,
  SourceBadge,
  textMuted,
  textPrimary,
  textSecondary,
} from './maintenanceUi';

/*
 * One ticket on the board: what is wrong, where, how long it has been open and
 * who has it. Everything else is in the ticket panel.
 */
function TicketCard({ ticket, onOpen, dragging = false, nowMs = Date.now() }) {
  const parliament = parliamentName(ticket.parlimen);
  const isResolved = ticket.status === 'resolved';
  const affected = ticket.scope === 'street' ? stillAffectedCount(ticket) : null;
  const readingAge = formatAge(ticket.last_reading_at, nowMs);

  return (
    <button
      type="button"
      onClick={() => onOpen(ticket)}
      className={`block w-full rounded-lg border bg-white p-3.5 text-left transition-shadow dark:bg-[#16203a] ${
        dragging
          ? 'border-sky-400 shadow-lg dark:border-sky-400'
          : 'border-slate-200 shadow-sm hover:border-slate-300 hover:shadow dark:border-[#2a3756] dark:hover:border-[#3b4b70]'
      } focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500`}
    >
      <div className="flex items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <PriorityBadge priority={ticket.priority} />
          <SourceBadge source={ticket.source} />
        </div>
        <span className={`font-mono text-xs ${textMuted}`}>{ticket.ticket_no}</span>
      </div>

      <h3 className={`mt-2.5 text-[15px] font-semibold leading-snug ${textPrimary}`}>
        {ticket.title}
      </h3>

      <p className={`mt-1 flex items-start gap-1.5 text-[13px] leading-snug ${textSecondary}`}>
        <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
        <span className="min-w-0 break-words">
          {ticketPlace(ticket)}
          {parliament && <span className={textMuted}> · {parliament}</span>}
        </span>
      </p>

      {affected !== null &&
        !isResolved &&
        ticket.lanterns?.length > 1 &&
        affected < ticket.lanterns.length && (
          <p className="mt-1 text-[13px] text-emerald-700 dark:text-emerald-300">
            {ticket.lanterns.length - affected} of {ticket.lanterns.length} have power again
          </p>
        )}

      {/* Two nights with no reading that could test the fault
          (lanternStateService.faultCheckSummary). */}
      {!isResolved && ticket.fault_check?.needs_site_check && (
        <p className="mt-2 rounded-md bg-amber-50 px-2 py-1 text-[12px] font-semibold text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">
          Needs a site check · not re-checked{' '}
          {ticket.fault_check.freshness === 'UNVERIFIED'
            ? 'for 48 h'
            : `for ${ticket.fault_check.nights_unchecked} nights`}
        </p>
      )}

      {ticket.status === 'on_hold' && ticket.hold_reason && (
        <p className="mt-2 flex items-start gap-1.5 rounded-md bg-amber-50 px-2 py-1.5 text-[13px] text-amber-900 dark:bg-amber-400/10 dark:text-amber-100">
          <PauseCircle className="mt-0.5 h-3.5 w-3.5 shrink-0" aria-hidden="true" />
          {holdReasonLabel(ticket.hold_reason)}
        </p>
      )}

      <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 dark:border-[#26334d]">
        {isResolved ? (
          <span className="flex items-center gap-1.5 text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
            <CheckCircle2 className="h-4 w-4" aria-hidden="true" />
            {RESOLUTION_LABELS[ticket.resolution] || 'Resolved'}
            <span className={`font-normal ${textMuted}`}>
              · {formatAge(ticket.resolved_at, nowMs)} ago
            </span>
          </span>
        ) : (
          <CrewChip crew={ticket.crew} members={ticket.members} />
        )}
        {!isResolved && (
          <span
            className={`flex items-center gap-1 text-xs ${textMuted}`}
            title={readingAge ? `Last reading ${readingAge} ago` : undefined}
          >
            <Clock3 className="h-3.5 w-3.5" aria-hidden="true" />
            Open {formatAge(ticket.opened_at, nowMs)}
          </span>
        )}
      </div>
    </button>
  );
}

export default memo(TicketCard);
