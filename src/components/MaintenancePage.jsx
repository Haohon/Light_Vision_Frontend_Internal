/* eslint-disable react/prop-types */
import { useCallback, useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  Filter,
  MapPin,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  ShieldAlert,
  Wrench,
} from 'lucide-react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import useMaintenanceIssues from '../features/maintenance/hooks/useMaintenanceIssues';
import {
  formatIssueDate,
  formatIssueStatus,
  ISSUE_STATUSES,
  attachBlackoutGroup,
  attachLiveLanternPosition,
  attachMaintenanceParliament,
  attachStructuralEvent,
  groupRepeatedMaintenanceIssues,
  isBlackoutMaintenanceIssue,
  isPoleLeaningMaintenanceIssue,
  normalizeText,
} from '../features/maintenance/maintenanceUtils';
import {
  PRIORITY_META,
  HOLD_REASONS,
} from '../features/maintenance/maintenanceConstants';
import MaintenanceTicketDrawer from '../features/maintenance/components/MaintenanceTicketDrawer';
import CreateTicketModal from '../features/maintenance/components/CreateTicketModal';
import { buildNotificationHierarchy } from '../features/notifications/notificationHierarchy';
import useNotifications from '../hooks/useNotifications';
import { useUiStore } from '../store';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import LoadingState from './common/LoadingState';

const boardColumns = [
  {
    id: 'open',
    title: 'To-do',
    subtitle: 'Waiting in backlog',
    icon: ClipboardList,
    accent: 'rose',
  },
  {
    id: 'in_progress',
    title: 'In Progress',
    subtitle: 'Active diagnosis / repair',
    icon: Wrench,
    accent: 'cyan',
  },
  {
    id: 'on_hold',
    title: 'On Hold',
    subtitle: 'Blocked or paused',
    icon: PauseCircle,
    accent: 'amber',
  },
  {
    id: 'resolved',
    title: 'Resolved',
    subtitle: 'Field work completed',
    icon: CheckCircle2,
    accent: 'emerald',
  },
];

const accentClass = {
  rose: {
    panel: 'border-rose-500/20 bg-rose-500/[0.04]',
    icon: 'border-rose-400/25 bg-rose-400/10 text-rose-300',
    badge: 'bg-rose-500 text-white',
    soft: 'bg-rose-500/10 text-rose-700 dark:text-rose-200',
  },
  cyan: {
    panel: 'border-cyan-500/20 bg-cyan-500/[0.04]',
    icon: 'border-cyan-400/25 bg-cyan-400/10 text-cyan-300',
    badge: 'bg-cyan-500 text-slate-950',
    soft: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-200',
  },
  amber: {
    panel: 'border-amber-500/20 bg-amber-500/[0.04]',
    icon: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
    badge: 'bg-amber-400 text-slate-950',
    soft: 'bg-amber-500/10 text-amber-700 dark:text-amber-200',
  },
  emerald: {
    panel: 'border-emerald-500/20 bg-emerald-500/[0.04]',
    icon: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    badge: 'bg-emerald-500 text-slate-950',
    soft: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-200',
  },
};

const getIssuePriority = (issue) => {
  const p = issue.priority_code || issue.priority;
  if (p && PRIORITY_META[p]) return PRIORITY_META[p].label;
  if (isPoleLeaningMaintenanceIssue(issue)) return 'P1 Critical';
  if (issue.status === 'open') return 'P1 Critical';
  if (issue.status === 'on_hold') return 'P2 High';
  if (issue.status === 'in_progress') return 'P3 Medium';
  return 'P4 Low';
};

const getAccountInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
};

function InitialAvatar({ label }) {
  return (
    <span className="grid h-7 w-7 shrink-0 place-items-center rounded-full border-2 border-slate-950 bg-cyan-400 text-[9px] font-black text-slate-950 shadow-sm">
      {label}
    </span>
  );
}

function HighlightedText({ text, query }) {
  if (!query) return <>{text}</>;
  const parts = String(text).split(new RegExp(`(${query})`, 'gi'));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <span key={i} className="bg-yellow-200 text-yellow-900 dark:bg-yellow-500/30 dark:text-yellow-200 px-0.5 rounded-sm">{part}</span>
        ) : (
          part
        )
      )}
    </>
  );
}

function IssueCard({ issue, accent, index, searchQuery, onOpen }) {
  const tone = accentClass[accent] || accentClass.cyan;
  const isGroupedBlackout = isBlackoutMaintenanceIssue(issue);
  const actorName = issue.status === 'open' ? '' : (issue.assignedTo || issue.assigned_team_name);
  const isOnHold = issue.status === 'on_hold';
  const hasIncident = issue.incident_ids?.length > 0;

  return (
    <Draggable draggableId={String(issue.id)} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          style={provided.draggableProps.style}
          onClick={(e) => {
            if (!snapshot.isDragging && !e.defaultPrevented) {
              onOpen(issue);
            }
          }}
          className={`group w-full rounded-2xl border p-4 text-left transition-all ${
            snapshot.isDragging
              ? 'border-cyan-400 bg-slate-50 dark:bg-slate-900 shadow-2xl scale-[1.02] z-50'
              : 'cursor-pointer border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950/70 shadow-sm hover:-translate-y-0.5 hover:border-cyan-300/35 hover:bg-slate-50 dark:hover:bg-slate-900 hover:shadow-xl hover:shadow-slate-950/25'
          }`}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap gap-1.5">
              <span className={`rounded-md px-2 py-0.5 text-[10px] font-black leading-none ${tone.badge}`}>
                {getIssuePriority(issue)}
              </span>
              <span className={`rounded-md px-2 py-0.5 text-[10px] font-black leading-none ${tone.soft}`}>
                {formatIssueStatus(issue.status)}
              </span>
              {hasIncident && (
                <span className="flex items-center gap-1 rounded-md bg-rose-500/10 px-1.5 py-0.5 text-[9px] font-bold text-rose-500">
                  <ShieldAlert className="h-3 w-3" />
                  {issue.incident_ids[0]}
                </span>
              )}
            </div>
            <span className="font-mono text-[10px] font-bold text-slate-400">
              #{issue.ticket_id || issue.id}
            </span>
          </div>

          <div className="flex items-start gap-2">
            <div className="min-w-0">
              <h3 className="break-words text-sm font-black leading-5 text-slate-900 dark:text-white">
                <HighlightedText
                  text={isGroupedBlackout ? (issue.parlimen || 'Parliament unavailable') : issue.title}
                  query={searchQuery}
                />
              </h3>
              <p className="mt-1 font-mono text-[10px] font-bold text-slate-500">
                {issue.ticketCount > 1
                  ? `${issue.ticketCount} repeated reports consolidated`
                  : `Scope: ${issue.scope_type || 'NODE'}`}
              </p>
            </div>
          </div>

          <div className="mt-3 grid gap-1.5 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500 dark:text-cyan-300" />
              <span className="break-words truncate">
                {isGroupedBlackout && <span className="text-slate-400">Jalan / Group: </span>}
                <HighlightedText text={issue.location || 'No location'} query={searchQuery} />
              </span>
            </div>
            {!isGroupedBlackout && (
              <div className="flex items-start gap-2">
                <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
                <span className="break-words">
                  Asset/Pole:{' '}
                  <HighlightedText text={issue.assetId || issue.lanternId || issue.poleId || 'No asset linked'} query={searchQuery} />
                </span>
              </div>
            )}
          </div>

          {isOnHold && issue.hold_reason && (
            <div className="mt-2.5 rounded-lg border border-amber-500/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-300">
              Hold: {HOLD_REASONS.find((r) => r.id === issue.hold_reason)?.label || issue.hold_reason}
            </div>
          )}

          {issue.actionNote && !isOnHold && (
            <div className="mt-2.5 rounded-lg border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-2.5 py-1.5 text-[10px] font-medium leading-4 text-slate-500 dark:text-slate-400 line-clamp-2">
              {issue.actionNote}
            </div>
          )}

          <div className="mt-3 flex items-center justify-between gap-3 border-t border-slate-100 dark:border-white/5 pt-2.5">
            {actorName ? (
              <div className="flex min-w-0 items-center gap-2" title={`Assigned to ${actorName}`}>
                <InitialAvatar label={getAccountInitials(actorName)} />
                <span className="truncate text-[10px] font-bold text-slate-600 dark:text-slate-300">
                  {actorName}
                </span>
              </div>
            ) : (
              <span className="text-[10px] text-slate-400">Unassigned</span>
            )}
            <div className="flex items-center gap-1 text-[10px] font-black text-slate-400">
              <CalendarDays className="h-3 w-3" />
              <span>{formatIssueDate(issue.updatedAt || issue.createdAt).split(',')[0]}</span>
            </div>
          </div>
        </div>
      )}
    </Draggable>
  );
}

function BoardColumn({ column, issues, searchQuery, onOpen, onAdd }) {
  const Icon = column.icon;
  const tone = accentClass[column.accent] || accentClass.cyan;

  return (
    <section className={`flex max-h-[calc(100vh-280px)] min-h-[520px] min-w-[300px] flex-col rounded-3xl border ${tone.panel}`}>
      <header className="border-b border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950/35 px-5 py-4 rounded-t-3xl">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2.5">
              <span className={`grid h-8 w-8 place-items-center rounded-xl border ${tone.icon}`}>
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-black text-slate-900 dark:text-white">{column.title}</h2>
                <p className="truncate text-[11px] font-semibold text-slate-500">{column.subtitle}</p>
              </div>
            </div>
          </div>
          <span className="rounded-lg border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-slate-950 px-2.5 py-1 text-xs font-black text-slate-700 dark:text-slate-300">
            {issues.length}
          </span>
        </div>
      </header>

      <Droppable droppableId={column.id}>
        {(provided, snapshot) => (
          <div
            ref={provided.innerRef}
            {...provided.droppableProps}
            className={`custom-scrollbar flex-1 space-y-3 overflow-y-auto p-3 transition-colors ${
              snapshot.isDraggingOver ? 'bg-slate-100/50 dark:bg-white/[0.02]' : ''
            }`}
          >
            {issues.map((issue, index) => (
              <IssueCard
                key={issue.id}
                issue={issue}
                index={index}
                accent={column.accent}
                searchQuery={searchQuery}
                onOpen={onOpen}
              />
            ))}
            {provided.placeholder}
            {!issues.length && (
              <div className="grid h-28 place-items-center rounded-2xl border border-dashed border-slate-300 dark:border-white/10 p-4 text-center text-xs font-semibold text-slate-400">
                Drag tickets here
              </div>
            )}
          </div>
        )}
      </Droppable>

      <button
        type="button"
        onClick={onAdd}
        className="m-3 mt-0 flex h-11 items-center justify-center gap-2 rounded-xl border border-dashed border-slate-300 dark:border-white/15 bg-slate-100 dark:bg-slate-950/45 text-xs font-black text-slate-600 dark:text-slate-300 transition hover:border-cyan-500/40 hover:text-cyan-600"
      >
        <Plus className="h-4 w-4" />
        Add Ticket
      </button>
    </section>
  );
}

export default function MaintenancePage() {
  const { addToast, setMapFocus, setPage } = useUiStore();
  const maintenance = useMaintenanceIssues();
  const notifications = useNotifications();

  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedParliament, setSelectedParliament] = useState('all');
  const [selectedPriority, setSelectedPriority] = useState('all');
  const [selectedStatuses, setSelectedStatuses] = useState(new Set(['all']));
  const [selectedTicket, setSelectedTicket] = useState(null);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [optimisticStatuses, setOptimisticStatuses] = useState({});

  useEffect(() => {
    const handler = setTimeout(() => {
      setDebouncedQuery(query);
    }, 200);
    return () => clearTimeout(handler);
  }, [query]);

  const toggleStatusFilter = (status) => {
    const newStatuses = new Set(selectedStatuses);
    if (status === 'all') {
      newStatuses.clear();
      newStatuses.add('all');
    } else {
      newStatuses.delete('all');
      if (newStatuses.has(status)) {
        newStatuses.delete(status);
        if (newStatuses.size === 0) newStatuses.add('all');
      } else {
        newStatuses.add(status);
      }
    }
    setSelectedStatuses(newStatuses);
  };

  const getEffectiveStatus = useCallback(
    (issue) => optimisticStatuses[issue.groupKey] || optimisticStatuses[issue.id] || issue.status,
    [optimisticStatuses]
  );

  const getIssueColumn = (status) => (status === 'resolved' ? 'resolved' : status);

  const blackoutHierarchy = useMemo(
    () => buildNotificationHierarchy(
      notifications.operationalOverview,
      notifications.activeAlerts,
      notifications.blackoutIncidents
    ),
    [
      notifications.activeAlerts,
      notifications.blackoutIncidents,
      notifications.operationalOverview,
    ]
  );

  const enrichedIssues = useMemo(
    () => maintenance.issues.map((issue) => attachMaintenanceParliament(
      attachLiveLanternPosition(
        attachStructuralEvent(
          attachBlackoutGroup(issue, blackoutHierarchy),
          notifications.events
        ),
        notifications.operationalOverview
      ),
      notifications.operationalOverview
    )),
    [
      blackoutHierarchy,
      maintenance.issues,
      notifications.events,
      notifications.operationalOverview,
    ]
  );

  const allIssues = useMemo(
    () => groupRepeatedMaintenanceIssues(enrichedIssues),
    [enrichedIssues]
  );

  const parliamentOptions = useMemo(
    () => [...new Set(allIssues.map((issue) => issue.parlimen).filter(Boolean))].sort(),
    [allIssues]
  );

  const filteredIssues = useMemo(() => {
    const search = normalizeText(debouncedQuery);
    return allIssues.filter((issue) => {
      const effStatus = getEffectiveStatus(issue);

      if (selectedParliament !== 'all' && issue.parlimen !== selectedParliament) return false;
      if (selectedPriority !== 'all' && (issue.priority_code || issue.priority) !== selectedPriority) return false;

      if (!selectedStatuses.has('all')) {
        if (!selectedStatuses.has(effStatus)) return false;
      }

      if (!search) return true;
      return [
        issue.id,
        issue.ticket_id,
        issue.title,
        issue.assetId,
        issue.lanternId,
        issue.poleId,
        issue.location,
        issue.parlimen,
        issue.incident_ids?.join(' '),
      ].some((value) => normalizeText(value).includes(search));
    });
  }, [allIssues, debouncedQuery, getEffectiveStatus, selectedParliament, selectedPriority, selectedStatuses]);

  const summary = useMemo(() => {
    const counts = { open: 0, inProgress: 0, onHold: 0, resolved: 0 };
    allIssues.forEach((issue) => {
      const status = getEffectiveStatus(issue);
      if (status === 'open') counts.open++;
      else if (status === 'in_progress') counts.inProgress++;
      else if (status === 'on_hold') counts.onHold++;
      else if (status === 'resolved') counts.resolved++;
    });
    return counts;
  }, [allIssues, getEffectiveStatus]);

  const boardIssues = useMemo(() => (
    boardColumns.reduce((acc, column) => {
      acc[column.id] = filteredIssues
        .filter((issue) => getIssueColumn(getEffectiveStatus(issue)) === column.id)
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
      return acc;
    }, {})
  ), [filteredIssues, getEffectiveStatus]);

  const onDragEnd = async (result) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    const newStatus = destination.droppableId;
    const currentIssue = allIssues.find((issue) => String(issue.id) === String(draggableId));
    const targetIds = currentIssue?.groupedTicketIds?.length
      ? currentIssue.groupedTicketIds
      : [draggableId];

    setOptimisticStatuses((prev) => {
      const next = { ...prev };
      targetIds.forEach((id) => { next[id] = newStatus; });
      return next;
    });

    try {
      if (targetIds.length > 1) {
        await maintenance.updateManyMutation.mutateAsync({
          ids: targetIds,
          data: { status: newStatus, action_note: `Moved to ${formatIssueStatus(newStatus)} via board.` },
        });
      } else {
        await maintenance.updateMutation.mutateAsync({
          id: draggableId,
          data: { status: newStatus, action_note: `Moved to ${formatIssueStatus(newStatus)} via board.` },
        });
      }
      addToast(`Moved ticket to ${formatIssueStatus(newStatus)}`, 'success');
    } catch {
      setOptimisticStatuses((prev) => {
        const next = { ...prev };
        targetIds.forEach((id) => { delete next[id]; });
        return next;
      });
      addToast('Failed to update ticket status.', 'error');
    }
  };

  const viewIssueOnMap = (issue) => {
    if (isBlackoutMaintenanceIssue(issue) && (issue.blackoutGroup || issue.blackoutGroupId)) {
      setMapFocus({
        kind: 'blackout_group',
        groupId: issue.blackoutGroupId || issue.blackoutGroup?.name,
        parliament: issue.parlimen,
        lanternIds: (issue.blackoutGroup?.lanterns || []).map((l) => l.id),
      });
      setSelectedTicket(null);
      setPage('map');
      return;
    }

    const latitude = Number(issue.latitude);
    const longitude = Number(issue.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      addToast('Ticket location coordinates not available.', 'error');
      return;
    }
    setMapFocus({
      latitude,
      longitude,
      label: issue.assetId || issue.title,
      assetId: issue.assetId,
      title: issue.title,
    });
    setSelectedTicket(null);
    setPage('map');
  };

  const handleCreateTicket = async (ticketData) => {
    try {
      await maintenance.createTicketMutation.mutateAsync(ticketData);
      setShowCreateModal(false);
      addToast('Maintenance ticket created successfully.', 'success');
    } catch {
      addToast('Failed to create maintenance ticket.', 'error');
    }
  };

  if (maintenance.loading) return <LoadingState message="Loading maintenance work board…" />;

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1720px] space-y-5">
        {/* Header */}
        <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20">
              <Wrench className="h-6 w-6" />
            </span>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-2xl font-black">Maintenance Operations</h1>
                <span className="rounded-full bg-cyan-500/10 px-2 py-0.5 text-[9px] font-black uppercase text-cyan-600 dark:text-cyan-400">
                  Spec v1.0
                </span>
              </div>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                Work-ticket consolidation, Kanban execution, field activity and Incident integration.
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setShowCreateModal(true)}
              className="flex h-11 items-center gap-2 rounded-xl bg-cyan-500 px-4 text-xs font-black text-slate-950 transition hover:bg-cyan-400"
            >
              <Plus className="h-4 w-4" />
              New Ticket
            </button>
            <button
              type="button"
              onClick={() => maintenance.refresh()}
              className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black transition hover:bg-slate-50 dark:border-white/10 dark:bg-white/5 dark:hover:bg-white/10"
            >
              <RefreshCw className={`h-4 w-4 ${maintenance.refreshing ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        {maintenance.error && (
          <ErrorState message={maintenance.error?.body?.error || maintenance.error.message} onRetry={() => maintenance.refresh()} />
        )}

        {/* Summary KPI Cards */}
        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          {boardColumns.map((column) => {
            const Icon = column.icon;
            const tone = accentClass[column.accent] || accentClass.cyan;
            const count = column.id === 'open'
              ? summary.open
              : column.id === 'in_progress'
                ? summary.inProgress
                : column.id === 'on_hold'
                  ? summary.onHold
                  : summary.resolved;
            return (
              <div key={column.id} className={`rounded-2xl border p-4 ${tone.panel} transition-all`}>
                <span className={`grid h-10 w-10 place-items-center rounded-xl border ${tone.icon}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-4 text-xs font-black text-slate-500 dark:text-slate-400">{column.title}</div>
                <div className="mt-1 text-3xl font-black text-slate-900 dark:text-white">{count}</div>
              </div>
            );
          })}
        </section>

        {/* Board & Filters Container */}
        <section className="flex flex-col gap-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728] p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-slate-200 pb-5 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-1.5 mr-2 text-xs font-black uppercase text-slate-500">
                <Filter className="h-3.5 w-3.5" /> Filters
              </span>
              <button
                onClick={() => toggleStatusFilter('all')}
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                  selectedStatuses.has('all')
                    ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900 shadow-md'
                    : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400'
                }`}
              >
                All Statuses
              </button>
              {ISSUE_STATUSES.map((status) => (
                <button
                  key={status}
                  onClick={() => toggleStatusFilter(status)}
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${
                    selectedStatuses.has(status)
                      ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20'
                      : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400'
                  }`}
                >
                  {formatIssueStatus(status)}
                </button>
              ))}
              <select
                value={selectedParliament}
                onChange={(e) => setSelectedParliament(e.target.value)}
                className="h-8 rounded-full border border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-600 outline-none dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
              >
                <option value="all">All Parliaments</option>
                {parliamentOptions.map((p) => <option key={p} value={p}>{p}</option>)}
              </select>
              <select
                value={selectedPriority}
                onChange={(e) => setSelectedPriority(e.target.value)}
                className="h-8 rounded-full border border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-600 outline-none dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
              >
                <option value="all">All Priorities</option>
                <option value="P1">P1 Critical</option>
                <option value="P2">P2 High</option>
                <option value="P3">P3 Medium</option>
                <option value="P4">P4 Low</option>
              </select>
            </div>

            <div className="relative w-full lg:w-80">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={query}
                onChange={(e) => setQuery(e.target.value)}
                className="h-10 w-full rounded-full border border-slate-200 bg-slate-50 pl-10 pr-4 text-xs font-semibold text-slate-900 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-slate-950 dark:text-white"
                placeholder="Search ticket ID, incident ID, asset, or title…"
              />
            </div>
          </div>

          <div className="text-xs font-semibold text-slate-500">
            Showing {filteredIssues.length} of {allIssues.length} consolidated work packages across Federal Territory.
          </div>

          {!allIssues.length ? (
            <EmptyState
              title="No maintenance reports"
              message="A ticket will be created automatically for an active blackout zone or requested from the Incident Management module."
            />
          ) : (
            <div className="custom-scrollbar overflow-x-auto pb-4">
              {filteredIssues.length ? (
                <DragDropContext onDragEnd={onDragEnd}>
                  <div className="grid min-w-[1240px] gap-5 xl:grid-cols-4">
                    {boardColumns
                      .filter((col) => selectedStatuses.has('all') || selectedStatuses.has(col.id))
                      .map((col) => (
                        <BoardColumn
                          key={col.id}
                          column={col}
                          issues={boardIssues[col.id] || []}
                          searchQuery={debouncedQuery}
                          onOpen={setSelectedTicket}
                          onAdd={() => setShowCreateModal(true)}
                        />
                      ))}
                  </div>
                </DragDropContext>
              ) : (
                <div className="p-10 text-center text-sm font-semibold text-slate-500">
                  <AlertTriangle className="mx-auto mb-3 h-6 w-6 opacity-50" />
                  No tickets match the selected filters or search terms.
                </div>
              )}
            </div>
          )}
        </section>
      </div>

      {/* Ticket Detail Drawer */}
      {selectedTicket && (
        <MaintenanceTicketDrawer
          ticket={selectedTicket}
          onClose={() => setSelectedTicket(null)}
          onStart={async (id, data) => {
            const res = await maintenance.startMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onHold={async (id, data) => {
            const res = await maintenance.holdMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onResume={async (id, data) => {
            const res = await maintenance.resumeMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onResolve={async (id, data) => {
            const res = await maintenance.resolveMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onAssign={async (id, data) => {
            const res = await maintenance.assignMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onAddNote={async (id, data) => {
            const res = await maintenance.addNoteMutation.mutateAsync({ id, data });
            setSelectedTicket(res);
          }}
          onViewMap={viewIssueOnMap}
          isWorking={
            maintenance.startMutation.isPending ||
            maintenance.holdMutation.isPending ||
            maintenance.resumeMutation.isPending ||
            maintenance.resolveMutation.isPending
          }
        />
      )}

      {/* Create Ticket Modal */}
      {showCreateModal && (
        <CreateTicketModal
          onClose={() => setShowCreateModal(false)}
          onCreate={handleCreateTicket}
          isSubmitting={maintenance.createTicketMutation.isPending}
        />
      )}
    </div>
  );
}
