/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import {
  CheckCircle2,
  CircleDot,
  Map as MapIcon,
  MessageSquare,
  PauseCircle,
  PlayCircle,
  RotateCcw,
  Undo2,
  X,
} from 'lucide-react';
import {
  PRIORITY_META,
  PRIORITY_OPTIONS,
  problemExplanationOf,
  RESOLUTION_LABELS,
  STATUS_LABELS,
  holdReasonLabel,
} from '../maintenanceConstants';
import {
  formatAge,
  formatDateTime,
  parliamentName,
  streetLanterns,
  ticketPlace,
} from '../maintenanceUtils';
import { useMaintenanceTicket } from '../hooks/useMaintenanceData';
import HoldTicketModal from './HoldTicketModal';
import ResolveTicketModal from './ResolveTicketModal';
import {
  Button,
  CrewChip,
  PriorityBadge,
  SourceBadge,
  inputClass,
  surface,
  textMuted,
  textPrimary,
  textSecondary,
  textareaClass,
} from './maintenanceUi';

// The fault's freshness for the crew (lanternStateService.faultCheckSummary).
const faultCheckText = (check = {}) => {
  if (check.needs_site_check) {
    return check.freshness === 'UNVERIFIED'
      ? 'Not re-checked by any reading for 48 hours: check on site, it may be silent rather than fixed'
      : `Not re-checked for ${check.nights_unchecked} nights: check on site, it may be silent rather than fixed`;
  }
  return (
    {
      NEW: 'New this night',
      RECONFIRMED: 'Re-confirmed this night',
      CARRIED_OVER: 'Carried over, not yet re-checked this night',
    }[check.freshness] || ''
  );
};

const STATUS_TONES = {
  todo: 'bg-slate-100 text-slate-800 dark:bg-[#22304f] dark:text-slate-100',
  in_progress: 'bg-sky-100 text-sky-900 dark:bg-sky-400/15 dark:text-sky-100',
  on_hold: 'bg-amber-100 text-amber-900 dark:bg-amber-400/15 dark:text-amber-100',
  resolved: 'bg-emerald-100 text-emerald-900 dark:bg-emerald-400/15 dark:text-emerald-100',
};

function Section({ title, children, action }) {
  return (
    <section className="grid gap-2.5 border-t border-slate-200 px-5 py-4 dark:border-[#26334d]">
      <div className="flex items-center justify-between gap-2">
        <h3 className={`text-[13px] font-semibold uppercase tracking-wide ${textMuted}`}>
          {title}
        </h3>
        {action}
      </div>
      {children}
    </section>
  );
}

function AssignCrew({ ticket, crews, canManage, onAssign, isSaving }) {
  const [crewId, setCrewId] = useState(ticket.crew?.id ? String(ticket.crew.id) : '');
  const [memberIds, setMemberIds] = useState((ticket.members || []).map((m) => m.id));
  // Follow the saved assignment only when it changes. The board refetches
  // every 20 s, and a new array each time would wipe a selection mid-edit.
  const savedKey = `${ticket.crew?.id || ''}|${(ticket.members || [])
    .map((m) => m.id)
    .sort()
    .join(',')}`;
  useEffect(() => {
    const [savedCrew, savedMembers] = savedKey.split('|');
    setCrewId(savedCrew);
    setMemberIds(savedMembers ? savedMembers.split(',').map(Number) : []);
  }, [savedKey]);

  const crew = crews.find((c) => String(c.id) === crewId) || null;
  const changed =
    crewId !== (ticket.crew?.id ? String(ticket.crew.id) : '') ||
    [...memberIds].sort().join(',') !==
      (ticket.members || [])
        .map((m) => m.id)
        .sort()
        .join(',');

  if (!canManage) return <CrewChip crew={ticket.crew} members={ticket.members} />;
  if (!crews.length) {
    return (
      <p className={`text-sm ${textSecondary}`}>
        No crews yet. Create one in the Crews tab, then assign it here.
      </p>
    );
  }
  return (
    <div className="grid gap-3">
      <select
        aria-label="Crew"
        className={inputClass}
        value={crewId}
        onChange={(e) => {
          setCrewId(e.target.value);
          setMemberIds([]);
        }}
      >
        <option value="">Not assigned</option>
        {crews.map((c) => (
          <option key={c.id} value={c.id}>
            {c.name}
          </option>
        ))}
      </select>
      {crew &&
        (crew.members.length ? (
          <div className="flex flex-wrap gap-2">
            {crew.members.map((member) => {
              const on = memberIds.includes(member.id);
              return (
                <label
                  key={member.id}
                  className={`flex cursor-pointer items-center gap-2 rounded-lg border px-3 py-1.5 text-sm ${on ? 'border-sky-500 bg-sky-50 text-sky-900 dark:border-sky-400 dark:bg-sky-400/10 dark:text-sky-100' : 'border-slate-200 text-slate-800 dark:border-[#2a3756] dark:text-slate-100'}`}
                >
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() =>
                      setMemberIds((cur) =>
                        on ? cur.filter((id) => id !== member.id) : [...cur, member.id],
                      )
                    }
                    className="h-4 w-4 accent-sky-600"
                  />
                  {member.name}
                  {member.role && <span className={`text-[13px] ${textMuted}`}>{member.role}</span>}
                </label>
              );
            })}
          </div>
        ) : (
          <p className={`text-[13px] ${textMuted}`}>
            This crew has no members yet. Add them in the Crews tab.
          </p>
        ))}
      {changed && (
        <div>
          <Button
            tone="primary"
            size="sm"
            disabled={isSaving}
            onClick={() =>
              onAssign({ crew_id: crew ? crew.id : null, member_ids: crew ? memberIds : [] })
            }
          >
            {isSaving ? 'Saving…' : 'Save assignment'}
          </Button>
        </div>
      )}
    </div>
  );
}

export default function TicketPanel({
  ticketId,
  initialTicket,
  crews,
  canManage,
  actions,
  onClose,
  onViewOnMap,
  notify,
}) {
  const detail = useMaintenanceTicket(ticketId);
  const ticket = detail.data?.ticket || initialTicket;
  const events = detail.data?.events || [];
  const [dialog, setDialog] = useState(null);
  const [note, setNote] = useState('');

  useEffect(() => {
    const onKey = (event) => {
      if (event.key === 'Escape' && !dialog) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [dialog, onClose]);

  const lanterns = useMemo(() => streetLanterns(ticket), [ticket]);
  if (!ticket) return null;

  const run = async (mutation, variables, success) => {
    try {
      await mutation.mutateAsync({ id: ticket.id, ...variables });
      if (success) notify(success, 'success');
      return true;
    } catch (error) {
      notify(error?.body?.error || 'That change could not be saved.', 'error');
      return false;
    }
  };
  const busy = Object.values(actions).some((m) => m.isPending);
  const explanation = ticket.source === 'auto' ? problemExplanationOf(ticket) : ticket.description;
  const parliament = parliamentName(ticket.parlimen);
  const isOpen = ticket.status !== 'resolved';

  return (
    <div
      className="fixed inset-0 z-[150] flex justify-end bg-slate-900/30 dark:bg-black/50"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
      role="presentation"
    >
      <aside
        role="dialog"
        aria-modal="true"
        aria-label={`Ticket ${ticket.ticket_no}`}
        className={`flex h-full w-full max-w-[560px] flex-col overflow-hidden shadow-2xl ${surface} border-y-0 border-r-0`}
      >
        <header className="px-5 pb-4 pt-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex flex-wrap items-center gap-2">
              <span
                className={`inline-flex h-6 items-center rounded-md px-2 text-xs font-semibold ${STATUS_TONES[ticket.status]}`}
              >
                {STATUS_LABELS[ticket.status]}
              </span>
              <PriorityBadge priority={ticket.priority} />
              <SourceBadge source={ticket.source} />
              <span className={`font-mono text-[13px] ${textMuted}`}>{ticket.ticket_no}</span>
            </div>
            <button
              type="button"
              onClick={onClose}
              className={`rounded-md p-1.5 ${textMuted} hover:bg-slate-100 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 dark:hover:bg-[#1a2540]`}
              aria-label="Close ticket panel"
            >
              <X className="h-5 w-5" />
            </button>
          </div>
          <h2 className={`mt-3 text-xl font-semibold leading-snug ${textPrimary}`}>
            {ticket.title}
          </h2>
          <p className={`mt-1 text-sm ${textSecondary}`}>
            {ticketPlace(ticket)}
            {parliament ? ` · ${parliament}` : ''}
          </p>

          {canManage && (
            <div className="mt-4 flex flex-wrap gap-2">
              {ticket.status === 'todo' && (
                <Button
                  tone="primary"
                  disabled={busy}
                  onClick={() => run(actions.start, {}, 'Work started.')}
                >
                  <PlayCircle className="h-4 w-4" />
                  Start work
                </Button>
              )}
              {ticket.status === 'on_hold' && (
                <Button
                  tone="primary"
                  disabled={busy}
                  onClick={() => run(actions.resume, {}, 'Work resumed.')}
                >
                  <PlayCircle className="h-4 w-4" />
                  Resume work
                </Button>
              )}
              {(ticket.status === 'todo' || ticket.status === 'in_progress') && (
                <Button disabled={busy} onClick={() => setDialog('hold')}>
                  <PauseCircle className="h-4 w-4" />
                  Put on hold
                </Button>
              )}
              {(ticket.status === 'in_progress' || ticket.status === 'on_hold') && (
                <Button
                  disabled={busy}
                  onClick={() => run(actions.toTodo, {}, 'Moved back to To-do.')}
                >
                  <Undo2 className="h-4 w-4" />
                  Back to To-do
                </Button>
              )}
              {isOpen && (
                <Button tone="success" disabled={busy} onClick={() => setDialog('resolve')}>
                  <CheckCircle2 className="h-4 w-4" />
                  Close ticket
                </Button>
              )}
              {!isOpen && (
                <Button disabled={busy} onClick={() => run(actions.reopen, {}, 'Ticket reopened.')}>
                  <RotateCcw className="h-4 w-4" />
                  Reopen
                </Button>
              )}
            </div>
          )}
        </header>

        <div className="flex-1 overflow-y-auto">
          <Section title="Problem">
            {explanation && (
              <p className={`text-[15px] leading-relaxed ${textPrimary}`}>{explanation}</p>
            )}
            <dl className="grid grid-cols-[max-content_1fr] gap-x-4 gap-y-1.5 text-sm">
              <dt className={textMuted}>{ticket.source === 'auto' ? 'Fault since' : 'Raised'}</dt>
              <dd className={textPrimary}>
                {formatDateTime(ticket.opened_at)}{' '}
                <span className={textMuted}>({formatAge(ticket.opened_at)} ago)</span>
              </dd>
              {ticket.last_reading_at && (
                <>
                  <dt className={textMuted}>Last reading</dt>
                  <dd className={textPrimary}>
                    {formatDateTime(ticket.last_reading_at)}{' '}
                    <span className={textMuted}>({formatAge(ticket.last_reading_at)} ago)</span>
                  </dd>
                </>
              )}
              {/* The fault as last tested by a reading that could show it
                  (lanternStateService): a reading with the lamp off does not
                  re-confirm a lamp that does not light. */}
              {ticket.fault_check?.fault_checked_at && (
                <>
                  <dt className={textMuted}>Last confirmed</dt>
                  <dd className={textPrimary}>
                    {formatDateTime(ticket.fault_check.fault_checked_at)}{' '}
                    <span className={textMuted}>
                      ({formatAge(ticket.fault_check.fault_checked_at)} ago)
                    </span>
                    <span
                      className={`block text-xs ${ticket.fault_check.needs_site_check ? 'font-semibold text-amber-700 dark:text-amber-300' : textMuted}`}
                    >
                      {faultCheckText(ticket.fault_check)}
                    </span>
                  </dd>
                </>
              )}
              <dt className={textMuted}>Raised by</dt>
              <dd className={textPrimary}>
                {ticket.source === 'auto'
                  ? 'Rule engine (automatic)'
                  : ticket.created_by_name || 'Operator'}
              </dd>
              {ticket.status === 'on_hold' && (
                <>
                  <dt className={textMuted}>On hold</dt>
                  <dd className={textPrimary}>
                    {holdReasonLabel(ticket.hold_reason)}
                    {ticket.hold_note ? ` — ${ticket.hold_note}` : ''}
                  </dd>
                </>
              )}
              {!isOpen && (
                <>
                  <dt className={textMuted}>Closed</dt>
                  <dd className={textPrimary}>
                    {RESOLUTION_LABELS[ticket.resolution] || 'Resolved'} ·{' '}
                    {formatDateTime(ticket.resolved_at)}
                    {ticket.resolved_by_name
                      ? ` by ${ticket.resolved_by_name === 'System' ? 'the rule engine' : ticket.resolved_by_name}`
                      : ''}
                  </dd>
                </>
              )}
            </dl>
            {canManage && isOpen && (
              <div className="flex items-center gap-2 text-sm">
                <label htmlFor="ticket-priority-edit" className={textMuted}>
                  Priority
                </label>
                <select
                  id="ticket-priority-edit"
                  className={`${inputClass} h-8 w-auto`}
                  value={ticket.priority}
                  onChange={(e) =>
                    run(actions.update, { data: { priority: e.target.value } }, 'Priority changed.')
                  }
                >
                  {PRIORITY_OPTIONS.map((p) => (
                    <option key={p} value={p}>
                      {PRIORITY_META[p].label}
                    </option>
                  ))}
                </select>
              </div>
            )}
          </Section>

          <Section
            title={ticket.scope === 'street' ? `Lanterns (${lanterns.length})` : 'Where'}
            action={
              <Button size="sm" tone="ghost" onClick={() => onViewOnMap(ticket)}>
                <MapIcon className="h-4 w-4" />
                View on map
              </Button>
            }
          >
            {ticket.scope === 'street' && lanterns.length > 0 ? (
              <ul className="grid gap-1.5">
                {lanterns.map((lantern) => (
                  <li
                    key={lantern.identity_key}
                    className="flex items-center justify-between gap-3 rounded-md bg-slate-50 px-3 py-2 text-sm dark:bg-[#1a2540]"
                  >
                    <span className={`font-mono ${textPrimary}`}>
                      {lantern.node_id}
                      {lantern.lantern_id && lantern.lantern_id !== lantern.node_id
                        ? ` (${lantern.lantern_id})`
                        : ''}
                    </span>
                    {lantern.active !== false ? (
                      <span className="text-[13px] font-medium text-rose-700 dark:text-rose-300">
                        Still affected
                      </span>
                    ) : (
                      <span className="text-[13px] font-medium text-emerald-700 dark:text-emerald-300">
                        Working again
                      </span>
                    )}
                  </li>
                ))}
              </ul>
            ) : (
              <p className={`text-sm ${textPrimary}`}>
                {ticketPlace(ticket)}
                {parliament ? ` · ${parliament}` : ''}
              </p>
            )}
          </Section>

          <Section title="Crew">
            <AssignCrew
              ticket={ticket}
              crews={crews}
              canManage={canManage && isOpen}
              isSaving={actions.assign.isPending}
              onAssign={(assignment) =>
                run(
                  actions.assign,
                  assignment,
                  assignment.crew_id ? 'Crew assigned.' : 'Assignment removed.',
                )
              }
            />
          </Section>

          <Section title="History">
            {canManage && (
              <form
                className="grid gap-2"
                onSubmit={async (e) => {
                  e.preventDefault();
                  if (!note.trim()) return;
                  if (await run(actions.note, { note: note.trim() }, 'Note added.')) setNote('');
                }}
              >
                <label htmlFor="ticket-note" className="sr-only">
                  Add a note
                </label>
                <textarea
                  id="ticket-note"
                  rows={2}
                  className={textareaClass}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Add a note for the crew or the next shift"
                />
                <div>
                  <Button size="sm" type="submit" disabled={!note.trim() || actions.note.isPending}>
                    <MessageSquare className="h-4 w-4" />
                    Add note
                  </Button>
                </div>
              </form>
            )}
            {detail.isLoading && !events.length ? (
              <p className={`text-sm ${textMuted}`}>Loading history…</p>
            ) : (
              <ol className="grid gap-3">
                {[...events].reverse().map((event) => (
                  <li key={event.id} className="grid grid-cols-[16px_1fr] gap-3">
                    <CircleDot
                      className={`mt-0.5 h-4 w-4 ${event.actor_name === 'System' ? 'text-sky-600 dark:text-sky-300' : textMuted}`}
                      aria-hidden="true"
                    />
                    <div className="min-w-0">
                      <p className={`text-sm ${textPrimary}`}>
                        {event.note || event.type.replace('_', ' ')}
                      </p>
                      <p className={`text-xs ${textMuted}`}>
                        {event.actor_name === 'System' ? 'Rule engine' : event.actor_name} ·{' '}
                        {formatDateTime(event.created_at)}
                        {event.type === 'held' && event.data?.reason
                          ? ` · ${holdReasonLabel(event.data.reason)}`
                          : ''}
                      </p>
                    </div>
                  </li>
                ))}
              </ol>
            )}
          </Section>
        </div>
      </aside>

      {dialog === 'hold' && (
        <HoldTicketModal
          ticket={ticket}
          isSubmitting={actions.hold.isPending}
          onClose={() => setDialog(null)}
          onSubmit={async ({ reason, note: holdNote }) => {
            if (await run(actions.hold, { reason, note: holdNote }, 'Put on hold.'))
              setDialog(null);
          }}
        />
      )}
      {dialog === 'resolve' && (
        <ResolveTicketModal
          ticket={ticket}
          isSubmitting={actions.resolve.isPending}
          onClose={() => setDialog(null)}
          onSubmit={async ({ outcome, note: resolveNote }) => {
            if (await run(actions.resolve, { outcome, note: resolveNote }, 'Ticket closed.'))
              setDialog(null);
          }}
        />
      )}
    </div>
  );
}
