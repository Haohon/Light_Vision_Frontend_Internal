/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { DragDropContext, Draggable, Droppable } from '@hello-pangea/dnd';
import { ChevronDown, Info, Plus, RefreshCw, Search, Wrench } from 'lucide-react';
import { hasPermission } from '../features/account/accountPermissions';
import {
  useMaintenanceActions,
  useMaintenanceBoard,
  useMaintenanceCrews,
} from '../features/maintenance/hooks/useMaintenanceData';
import {
  BOARD_COLUMNS,
  PRIORITY_META,
  PRIORITY_OPTIONS,
} from '../features/maintenance/maintenanceConstants';
import {
  formatDateTime,
  isOpenTicket,
  parliamentName,
  sortForColumn,
  ticketSearchText,
} from '../features/maintenance/maintenanceUtils';
import CreateTicketModal from '../features/maintenance/components/CreateTicketModal';
import CrewsPanel from '../features/maintenance/components/CrewsPanel';
import HoldTicketModal from '../features/maintenance/components/HoldTicketModal';
import ResolveTicketModal from '../features/maintenance/components/ResolveTicketModal';
import TicketCard from '../features/maintenance/components/TicketCard';
import TicketPanel from '../features/maintenance/components/TicketPanel';
import {
  Button,
  inputClass,
  surface,
  textMuted,
  textPrimary,
  textSecondary,
} from '../features/maintenance/components/maintenanceUi';
import { useUiStore } from '../store';

/*
 * Maintenance: repair work for faulty lanterns, shared by everyone.
 *
 * The rule engine opens and closes the automatic tickets on the server; this
 * page shows them, lets a crew move them through the columns, and manages the
 * crews they are assigned to. See api/maintenance.js and, in s5-api,
 * maintenanceTicketService.js for the rules.
 */

const COLUMN_DOTS = {
  todo: 'bg-slate-500 dark:bg-slate-300',
  in_progress: 'bg-sky-500',
  on_hold: 'bg-amber-500',
  resolved: 'bg-emerald-500',
};

const HELP_STORAGE_KEY = 's5.maintenance.help-open';
const readHelpOpen = () => {
  try {
    return window.localStorage.getItem(HELP_STORAGE_KEY) !== 'false';
  } catch {
    return true;
  }
};

function HowItWorks() {
  const [open, setOpen] = useState(readHelpOpen);
  const toggle = () => {
    setOpen((value) => {
      try {
        window.localStorage.setItem(HELP_STORAGE_KEY, String(!value));
      } catch {
        /* remembered for this visit only */
      }
      return !value;
    });
  };
  return (
    <section className="rounded-xl border border-sky-200 bg-sky-50 dark:border-sky-400/25 dark:bg-sky-400/[0.06]">
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="flex w-full items-center justify-between gap-3 px-4 py-3 text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500"
      >
        <span className="flex items-center gap-2 text-sm font-semibold text-sky-900 dark:text-sky-100">
          <Info className="h-4 w-4" aria-hidden="true" />
          How tickets work
        </span>
        <ChevronDown
          className={`h-4 w-4 text-sky-800 transition-transform dark:text-sky-200 ${open ? 'rotate-180' : ''}`}
          aria-hidden="true"
        />
      </button>
      {open && (
        <ul className="grid gap-2 px-4 pb-4 text-sm leading-relaxed text-sky-950 dark:text-sky-50 md:grid-cols-3 md:gap-4">
          <li>
            <strong className="font-semibold">Opened automatically</strong> when the rule engine
            confirms a fault a crew can fix: one ticket per lantern, or one per street when lanterns
            lose power together.
          </li>
          <li>
            <strong className="font-semibold">Closed automatically</strong> when the lantern reports
            normally again. If the crew closes a ticket and a later reading still shows the fault,
            it reopens by itself.
          </li>
          <li>
            <strong className="font-semibold">Not every alert is a ticket.</strong> Sensor and
            controller diagnostics and low-voltage warnings are left out. Use New ticket for
            anything else.
          </li>
        </ul>
      )}
    </section>
  );
}

function FilterSelect({ id, label, value, onChange, children }) {
  return (
    <label htmlFor={id} className="grid gap-1">
      <span className={`text-xs font-medium ${textMuted}`}>{label}</span>
      <select
        id={id}
        className={`${inputClass} min-w-[150px]`}
        value={value}
        onChange={(e) => onChange(e.target.value)}
      >
        {children}
      </select>
    </label>
  );
}

export default function MaintenancePage() {
  const { addToast, setMapFocus, setPage } = useUiStore();
  const accountUser = useUiStore((state) => state.accountUser);
  const canManage = hasPermission(accountUser, 'maintenance.manage');

  const board = useMaintenanceBoard();
  const crewsQuery = useMaintenanceCrews();
  const actions = useMaintenanceActions();
  const crews = useMemo(() => crewsQuery.data || [], [crewsQuery.data]);

  const [tab, setTab] = useState('board');
  const [query, setQuery] = useState('');
  const [crewFilter, setCrewFilter] = useState('all');
  const [priorityFilter, setPriorityFilter] = useState('all');
  const [parliamentFilter, setParliamentFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const [showCreate, setShowCreate] = useState(false);
  const [dropDialog, setDropDialog] = useState(null); // { ticket, kind: 'hold' | 'resolve' }
  const [optimistic, setOptimistic] = useState({});
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Ages on the cards ("open 3 h") move on without a refetch.
  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 60_000);
    return () => window.clearInterval(timer);
  }, []);

  const tickets = useMemo(() => board.data?.tickets || [], [board.data]);
  const parliaments = useMemo(
    () => [...new Set(tickets.map((t) => parliamentName(t.parlimen)).filter(Boolean))].sort(),
    [tickets],
  );

  const filtered = useMemo(() => {
    const search = query.trim().toLowerCase();
    return tickets.filter((ticket) => {
      if (crewFilter === 'none' && ticket.crew) return false;
      if (crewFilter !== 'all' && crewFilter !== 'none' && String(ticket.crew?.id) !== crewFilter)
        return false;
      if (priorityFilter !== 'all' && ticket.priority !== priorityFilter) return false;
      if (parliamentFilter !== 'all' && parliamentName(ticket.parlimen) !== parliamentFilter)
        return false;
      return !search || ticketSearchText(ticket).includes(search);
    });
  }, [tickets, query, crewFilter, priorityFilter, parliamentFilter]);

  const statusOf = useCallback((ticket) => optimistic[ticket.id] || ticket.status, [optimistic]);
  const columns = useMemo(
    () =>
      BOARD_COLUMNS.map((column) => ({
        ...column,
        tickets: sortForColumn(
          filtered.filter((ticket) => statusOf(ticket) === column.id),
          column.id,
        ),
      })),
    [filtered, statusOf],
  );

  const openCount = tickets.filter(isOpenTicket).length;
  const filtersActive =
    query || crewFilter !== 'all' || priorityFilter !== 'all' || parliamentFilter !== 'all';

  const notify = useCallback((message, type = 'info') => addToast(message, type), [addToast]);

  const move = async (ticket, to, mutation, variables = {}, message) => {
    setOptimistic((current) => ({ ...current, [ticket.id]: to }));
    try {
      await mutation.mutateAsync({ id: ticket.id, ...variables });
      if (message) notify(message, 'success');
      return true;
    } catch (error) {
      notify(error?.body?.error || 'That change could not be saved.', 'error');
      return false;
    } finally {
      setOptimistic((current) => {
        const next = { ...current };
        delete next[ticket.id];
        return next;
      });
    }
  };

  const onDragEnd = ({ destination, source, draggableId }) => {
    if (!destination || destination.droppableId === source.droppableId) return;
    const ticket = tickets.find((t) => String(t.id) === draggableId);
    if (!ticket) return;
    const from = statusOf(ticket);
    const to = destination.droppableId;
    if (to === 'on_hold') {
      if (from === 'resolved') {
        notify('Reopen the ticket first: drag it to To-do.', 'error');
        return;
      }
      setDropDialog({ ticket, kind: 'hold' });
      return;
    }
    if (to === 'resolved') {
      setDropDialog({ ticket, kind: 'resolve' });
      return;
    }
    if (from === 'resolved') {
      if (to === 'todo') move(ticket, 'todo', actions.reopen, {}, `${ticket.ticket_no} reopened.`);
      else notify('Reopen the ticket first: drag it to To-do.', 'error');
      return;
    }
    if (to === 'in_progress') {
      move(
        ticket,
        'in_progress',
        from === 'on_hold' ? actions.resume : actions.start,
        {},
        `${ticket.ticket_no}: work started.`,
      );
      return;
    }
    if (to === 'todo')
      move(ticket, 'todo', actions.toTodo, {}, `${ticket.ticket_no} moved back to To-do.`);
  };

  const viewOnMap = (ticket) => {
    const lat = Number(ticket.lat);
    const lng = Number(ticket.lng);
    if (
      ticket.scope === 'lantern' &&
      ticket.lat !== null &&
      ticket.lng !== null &&
      Number.isFinite(lat) &&
      Number.isFinite(lng)
    ) {
      setMapFocus({
        latitude: lat,
        longitude: lng,
        label: ticket.node_id,
        assetId: ticket.node_id,
        title: ticket.title,
      });
    } else {
      const lanternIds =
        ticket.scope === 'street'
          ? (ticket.lanterns || []).map((l) => l.node_id)
          : [ticket.node_id].filter(Boolean);
      if (!lanternIds.length && !ticket.group_id) {
        notify('This ticket has no position on the map.', 'error');
        return;
      }
      setMapFocus({
        kind: 'blackout_group',
        groupId: ticket.group_id,
        parliament: ticket.parlimen,
        lanternIds,
      });
    }
    setSelected(null);
    setPage('map');
  };

  const createTicket = async (data) => {
    try {
      const result = await actions.create.mutateAsync(data);
      setShowCreate(false);
      notify(`${result.ticket?.ticket_no || 'Ticket'} created.`, 'success');
    } catch (error) {
      notify(error?.body?.error || 'The ticket could not be created.', 'error');
    }
  };

  return (
    <div className="h-full overflow-y-auto bg-slate-50 text-slate-900 dark:bg-[#0b111c] dark:text-slate-50">
      <div className="mx-auto grid max-w-[1720px] gap-5 px-4 py-6 sm:px-6">
        <header className="flex flex-wrap items-start justify-between gap-4">
          <div className="flex min-w-0 items-start gap-3">
            <span className="grid h-11 w-11 shrink-0 place-items-center rounded-xl bg-sky-600 text-[#fff]">
              <Wrench className="h-5 w-5" aria-hidden="true" />
            </span>
            <div className="min-w-0">
              <h1 className={`text-2xl font-semibold ${textPrimary}`}>Maintenance</h1>
              <p className={`mt-0.5 max-w-3xl text-[15px] ${textSecondary}`}>
                Repair work for faulty lanterns. {openCount} open{' '}
                {openCount === 1 ? 'ticket' : 'tickets'}
                {board.data?.generatedAt
                  ? `, updated ${formatDateTime(board.data.generatedAt)}`
                  : ''}
                .
              </p>
            </div>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              onClick={() => {
                board.refetch();
                crewsQuery.refetch();
              }}
              aria-label="Refresh"
              disabled={board.isFetching}
            >
              <RefreshCw
                className={`h-4 w-4 ${board.isFetching ? 'animate-spin' : ''}`}
                aria-hidden="true"
              />
              Refresh
            </Button>
            {canManage && (
              <Button tone="primary" onClick={() => setShowCreate(true)}>
                <Plus className="h-4 w-4" aria-hidden="true" />
                New ticket
              </Button>
            )}
          </div>
        </header>

        <HowItWorks />

        <nav
          className="flex gap-1 border-b border-slate-200 dark:border-[#26334d]"
          aria-label="Maintenance sections"
        >
          {[
            { id: 'board', label: 'Work board', count: openCount },
            { id: 'crews', label: 'Crews', count: crews.length },
          ].map((item) => (
            <button
              key={item.id}
              type="button"
              onClick={() => setTab(item.id)}
              aria-current={tab === item.id ? 'page' : undefined}
              className={`-mb-px flex items-center gap-2 border-b-2 px-4 py-2.5 text-[15px] font-semibold transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-500 ${
                tab === item.id
                  ? 'border-sky-600 text-sky-700 dark:border-sky-400 dark:text-sky-300'
                  : 'border-transparent text-slate-600 hover:text-slate-900 dark:text-slate-300 dark:hover:text-slate-50'
              }`}
            >
              {item.label}
              <span className="rounded-full bg-slate-200 px-2 py-0.5 text-xs font-semibold tabular-nums text-slate-700 dark:bg-[#22304f] dark:text-slate-100">
                {item.count}
              </span>
            </button>
          ))}
        </nav>

        {tab === 'crews' ? (
          <CrewsPanel
            crews={crews}
            loading={crewsQuery.isLoading}
            canManage={canManage}
            actions={actions}
            notify={notify}
          />
        ) : (
          <>
            <div className="flex flex-wrap items-end gap-3">
              <label
                htmlFor="maintenance-search"
                className="grid min-w-[240px] flex-1 gap-1 sm:max-w-sm"
              >
                <span className={`text-xs font-medium ${textMuted}`}>Search</span>
                <span className="relative">
                  <Search
                    className={`pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 ${textMuted}`}
                    aria-hidden="true"
                  />
                  <input
                    id="maintenance-search"
                    className={`${inputClass} pl-9`}
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Lantern, street, ticket number or person"
                  />
                </span>
              </label>
              <FilterSelect
                id="maintenance-crew-filter"
                label="Crew"
                value={crewFilter}
                onChange={setCrewFilter}
              >
                <option value="all">All crews</option>
                <option value="none">Not assigned</option>
                {crews.map((crew) => (
                  <option key={crew.id} value={String(crew.id)}>
                    {crew.name}
                  </option>
                ))}
              </FilterSelect>
              <FilterSelect
                id="maintenance-priority-filter"
                label="Priority"
                value={priorityFilter}
                onChange={setPriorityFilter}
              >
                <option value="all">All priorities</option>
                {PRIORITY_OPTIONS.map((p) => (
                  <option key={p} value={p}>
                    {PRIORITY_META[p].label}
                  </option>
                ))}
              </FilterSelect>
              {parliaments.length > 1 && (
                <FilterSelect
                  id="maintenance-parliament-filter"
                  label="Parliament"
                  value={parliamentFilter}
                  onChange={setParliamentFilter}
                >
                  <option value="all">All parliaments</option>
                  {parliaments.map((p) => (
                    <option key={p} value={p}>
                      {p}
                    </option>
                  ))}
                </FilterSelect>
              )}
              {filtersActive && (
                <Button
                  tone="ghost"
                  onClick={() => {
                    setQuery('');
                    setCrewFilter('all');
                    setPriorityFilter('all');
                    setParliamentFilter('all');
                  }}
                >
                  Clear filters
                </Button>
              )}
            </div>

            {!canManage && (
              <p className={`text-sm ${textSecondary}`}>
                View only: your account can see tickets but not change them.
              </p>
            )}

            {board.isError && !tickets.length ? (
              <div className={`rounded-xl p-6 ${surface}`}>
                <p className={`font-semibold ${textPrimary}`}>The tickets could not be loaded.</p>
                <p className={`mt-1 text-sm ${textSecondary}`}>
                  Check the connection, then try again.
                </p>
                <Button className="mt-3" onClick={() => board.refetch()}>
                  Try again
                </Button>
              </div>
            ) : (
              <DragDropContext onDragEnd={onDragEnd}>
                <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-4">
                  {columns.map((column) => (
                    <section
                      key={column.id}
                      className="flex min-w-0 flex-col rounded-xl border border-slate-200 bg-slate-100/70 dark:border-[#1f2a40] dark:bg-[#0f1726]"
                      aria-label={column.label}
                    >
                      <header className="flex items-start justify-between gap-2 px-4 pb-2 pt-3.5">
                        <div className="min-w-0">
                          <h2
                            className={`flex items-center gap-2 text-[15px] font-semibold ${textPrimary}`}
                          >
                            <span
                              className={`h-2.5 w-2.5 rounded-full ${COLUMN_DOTS[column.id]}`}
                              aria-hidden="true"
                            />
                            {column.label}
                          </h2>
                          <p className={`mt-0.5 text-[13px] ${textMuted}`}>{column.hint}</p>
                        </div>
                        <span className="rounded-full bg-white px-2.5 py-0.5 text-sm font-semibold tabular-nums text-slate-800 ring-1 ring-slate-200 dark:bg-[#1a2540] dark:text-slate-100 dark:ring-[#2c3a57]">
                          {column.tickets.length}
                        </span>
                      </header>
                      <Droppable droppableId={column.id} isDropDisabled={!canManage}>
                        {(provided, snapshot) => (
                          <div
                            ref={provided.innerRef}
                            {...provided.droppableProps}
                            className={`grid min-h-[120px] content-start gap-2.5 overflow-y-auto px-3 pb-3 xl:max-h-[calc(100vh-360px)] ${snapshot.isDraggingOver ? 'bg-sky-50 dark:bg-sky-400/[0.06]' : ''}`}
                          >
                            {column.tickets.map((ticket, index) => (
                              <Draggable
                                key={ticket.id}
                                draggableId={String(ticket.id)}
                                index={index}
                                isDragDisabled={!canManage}
                              >
                                {(dragProvided, dragSnapshot) => (
                                  <div
                                    ref={dragProvided.innerRef}
                                    {...dragProvided.draggableProps}
                                    {...dragProvided.dragHandleProps}
                                  >
                                    <TicketCard
                                      ticket={ticket}
                                      onOpen={setSelected}
                                      dragging={dragSnapshot.isDragging}
                                      nowMs={nowMs}
                                    />
                                  </div>
                                )}
                              </Draggable>
                            ))}
                            {provided.placeholder}
                            {!column.tickets.length && (
                              <p
                                className={`rounded-lg border border-dashed border-slate-300 px-3 py-6 text-center text-[13px] dark:border-[#2c3a57] ${textMuted}`}
                              >
                                {board.isLoading
                                  ? 'Loading…'
                                  : filtersActive
                                    ? 'No tickets match the filters'
                                    : 'Nothing here'}
                              </p>
                            )}
                          </div>
                        )}
                      </Droppable>
                    </section>
                  ))}
                </div>
              </DragDropContext>
            )}
          </>
        )}
      </div>

      {selected && (
        <TicketPanel
          ticketId={selected.id}
          initialTicket={tickets.find((t) => t.id === selected.id) || selected}
          crews={crews}
          canManage={canManage}
          actions={actions}
          notify={notify}
          onClose={() => setSelected(null)}
          onViewOnMap={viewOnMap}
        />
      )}
      {showCreate && (
        <CreateTicketModal
          crews={crews}
          isSubmitting={actions.create.isPending}
          onClose={() => setShowCreate(false)}
          onSubmit={createTicket}
        />
      )}
      {dropDialog?.kind === 'hold' && (
        <HoldTicketModal
          ticket={dropDialog.ticket}
          isSubmitting={actions.hold.isPending}
          onClose={() => setDropDialog(null)}
          onSubmit={async ({ reason, note }) => {
            if (
              await move(
                dropDialog.ticket,
                'on_hold',
                actions.hold,
                { reason, note },
                `${dropDialog.ticket.ticket_no} put on hold.`,
              )
            )
              setDropDialog(null);
          }}
        />
      )}
      {dropDialog?.kind === 'resolve' && (
        <ResolveTicketModal
          ticket={dropDialog.ticket}
          isSubmitting={actions.resolve.isPending}
          onClose={() => setDropDialog(null)}
          onSubmit={async ({ outcome, note }) => {
            if (
              await move(
                dropDialog.ticket,
                'resolved',
                actions.resolve,
                { outcome, note },
                `${dropDialog.ticket.ticket_no} closed.`,
              )
            )
              setDropDialog(null);
          }}
        />
      )}
    </div>
  );
}
