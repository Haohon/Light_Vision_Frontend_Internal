/* eslint-disable react/prop-types */
import { useMemo, useState, useEffect } from 'react';
import {
  AlertTriangle,
  CalendarDays,
  CheckCircle2,
  ClipboardList,
  MapPin,
  PauseCircle,
  Plus,
  RefreshCw,
  Search,
  Wrench,
  X,
  Clock,
  Link as LinkIcon,
  Image as ImageIcon,
  User,
  Filter
} from 'lucide-react';
import { DragDropContext, Droppable, Draggable } from '@hello-pangea/dnd';
import useMaintenanceIssues from '../features/maintenance/hooks/useMaintenanceIssues';
import {
  formatIssueDate,
  formatIssueStatus,
  ISSUE_STATUSES,
  normalizeIssue,
  normalizeText,
} from '../features/maintenance/maintenanceUtils';
import { useUiStore } from '../store';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import LoadingState from './common/LoadingState';

const inputClass = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5 dark:text-white';

const statusClass = {
  open: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  in_progress: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300',
  on_hold: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  resolved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  verified: 'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-300',
};

const boardColumns = [
  {
    id: 'open',
    title: 'To-do',
    subtitle: 'Selected for development',
    icon: ClipboardList,
    accent: 'rose',
  },
  {
    id: 'in_progress',
    title: 'In Progress',
    subtitle: 'Work underway',
    icon: Wrench,
    accent: 'cyan',
  },
  {
    id: 'on_hold',
    title: 'On Hold',
    subtitle: 'Needs review',
    icon: PauseCircle,
    accent: 'amber',
  },
  {
    id: 'resolved',
    title: 'Resolved',
    subtitle: 'Completed / verified',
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
  const explicitPriority = issue.priority || issue.priority_level || issue.severity;
  if (explicitPriority) return String(explicitPriority).replace(/^priority\s*/i, 'Priority ');
  if (issue.status === 'open') return 'Priority 1';
  if (issue.status === 'on_hold') return 'Priority 2';
  if (issue.status === 'in_progress') return 'Priority 3';
  return 'Priority 4';
};

const getIssueInitials = (issue) => {
  const values = [
    issue.assetId,
    issue.lanternId,
    issue.poleId,
  ].filter(Boolean);
  const seed = values.length ? values : [issue.title, issue.location, `Report ${issue.id}`];
  return seed.slice(0, 3).map((value) => String(value).replace(/[^A-Za-z0-9]/g, '').slice(0, 2).toUpperCase() || 'MT');
};

function StatusPill({ status }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wide ${statusClass[status] || statusClass.open}`}>
      {formatIssueStatus(status)}
    </span>
  );
}

function InitialAvatar({ label, index }) {
  const tones = [
    'bg-cyan-400 text-slate-950',
    'bg-amber-300 text-slate-950',
    'bg-rose-300 text-slate-950',
  ];
  return (
    <span className={`grid h-7 w-7 place-items-center rounded-full border-2 border-slate-950 text-[9px] font-black shadow-sm ${tones[index % tones.length]}`}>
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
  const initials = getIssueInitials(issue);

  return (
    <Draggable draggableId={String(issue.id)} index={index}>
      {(provided, snapshot) => (
        <div
          ref={provided.innerRef}
          {...provided.draggableProps}
          {...provided.dragHandleProps}
          style={provided.draggableProps.style}
          onClick={(e) => {
            // Prevent opening drawer if user is dragging
            if (!snapshot.isDragging && !e.defaultPrevented) {
              onOpen(issue);
            }
          }}
          className={`group w-full rounded-lg border p-4 text-left transition-all ${
            snapshot.isDragging 
              ? 'border-cyan-400 bg-slate-50 dark:bg-slate-900 shadow-2xl scale-[1.02] z-50' 
              : 'cursor-pointer border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950/70 shadow-sm hover:-translate-y-0.5 hover:border-cyan-300/35 hover:bg-slate-50 dark:hover:bg-slate-900 hover:shadow-xl hover:shadow-slate-950/25'
          }`}
        >
          <div className="mb-3 flex items-center justify-between gap-2">
            <div className="flex min-w-0 flex-wrap gap-1.5">
              <span className={`rounded px-2 py-1 text-[10px] font-black leading-none ${tone.badge}`}>
                {getIssuePriority(issue)}
              </span>
              <span className={`rounded px-2 py-1 text-[10px] font-black leading-none ${tone.soft}`}>
                {formatIssueStatus(issue.status)}
              </span>
            </div>
            <span className="text-slate-400 transition group-hover:text-slate-600 dark:group-hover:text-slate-300">
              <User className="h-4 w-4" />
            </span>
          </div>

          <div className="flex items-start gap-2">
            <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded border border-slate-300 dark:border-slate-500 bg-slate-100 dark:bg-slate-900" />
            <div className="min-w-0">
              <h3 className="break-words text-sm font-black leading-5 text-slate-900 dark:text-white">
                <HighlightedText text={issue.title} query={searchQuery} />
              </h3>
              <p className="mt-1 font-mono text-[10px] font-bold text-slate-500">
                Report #{issue.id}
              </p>
            </div>
          </div>

          <div className="mt-3 grid gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
            <div className="flex items-start gap-2">
              <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500 dark:text-cyan-300" />
              <span className="break-words truncate">
                <HighlightedText text={issue.location || 'No location'} query={searchQuery} />
              </span>
            </div>
            <div className="flex items-start gap-2">
              <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-400 dark:text-slate-500" />
              <span className="break-words">
                Asset/Pole:{' '}
                <HighlightedText text={issue.assetId || issue.lanternId || issue.poleId || 'No asset linked'} query={searchQuery} />
              </span>
            </div>
          </div>

          {issue.actionNote && (
            <div className="mt-3 rounded-md border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-2.5 py-2 text-[10px] font-medium leading-4 text-slate-500 dark:text-slate-400 line-clamp-2">
              {issue.actionNote}
            </div>
          )}

          <div className="mt-4 flex items-center justify-between gap-3">
            <div className="flex -space-x-2">
              {initials.map((label, i) => <InitialAvatar key={`${label}-${i}`} label={label} index={i} />)}
            </div>
            <div className="flex items-center gap-1.5 text-[10px] font-black text-slate-400">
              <CalendarDays className="h-3 w-3" />
              <span>{formatIssueDate(issue.updatedAt).split(',')[0]}</span>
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
    <section className={`flex max-h-[calc(100vh-280px)] min-h-[520px] min-w-[300px] flex-col rounded-xl border ${tone.panel}`}>
      <header className="border-b border-slate-200 dark:border-white/10 bg-white dark:bg-slate-950/35 px-4 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`grid h-8 w-8 place-items-center rounded-lg border ${tone.icon}`}>
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-black text-slate-900 dark:text-white">{column.title}</h2>
                <p className="truncate text-[11px] font-semibold text-slate-500">{column.subtitle}</p>
              </div>
            </div>
          </div>
          <span className="rounded-md border border-slate-200 dark:border-white/10 bg-slate-100 dark:bg-slate-950 px-2.5 py-1 text-xs font-black text-slate-600 dark:text-slate-300">{issues.length}</span>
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
              <IssueCard key={issue.id} issue={issue} index={index} accent={column.accent} searchQuery={searchQuery} onOpen={onOpen} />
            ))}
            {provided.placeholder}
            {!issues.length && (
              <div className="grid h-24 place-items-center rounded-lg border border-dashed border-slate-300 dark:border-white/10 bg-transparent p-4 text-center text-xs font-semibold text-slate-400">
                Drag tickets here
              </div>
            )}
          </div>
        )}
      </Droppable>

      <button type="button" onClick={onAdd} className="m-3 mt-0 flex h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-slate-300 dark:border-white/15 bg-slate-100 dark:bg-slate-950/45 text-sm font-black text-slate-600 dark:text-slate-300 transition hover:border-cyan-500/40 dark:hover:border-cyan-300/40 hover:text-cyan-600 dark:hover:text-cyan-200">
        <Plus className="h-4 w-4" />
        Add Ticket
      </button>
    </section>
  );
}

function IssueDrawer({ issue, onClose, onSave, working }) {
  const [actionNote, setActionNote] = useState(issue.actionNote || '');

  const submitStatus = async (newStatus) => {
    await onSave(issue.id, {
      action_note: actionNote.trim(),
      status: newStatus,
    });
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/65 backdrop-blur-sm flex justify-end" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="relative flex w-full max-w-2xl flex-col border-l border-white/10 bg-white text-slate-900 shadow-2xl dark:bg-[#07111f] dark:text-white h-full animate-in slide-in-from-right duration-300">
        <header className="flex flex-shrink-0 items-start justify-between border-b border-slate-200 p-6 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div>
            <div className="flex items-center gap-3">
              <StatusPill status={issue.status} />
              <span className="rounded bg-slate-200 dark:bg-white/10 px-2 py-1 text-[10px] font-black uppercase text-slate-700 dark:text-slate-300">
                {getIssuePriority(issue)}
              </span>
            </div>
            <h2 className="mt-4 text-2xl font-black">{issue.title}</h2>
            <p className="mt-1 font-mono text-xs font-medium text-slate-500">Maintenance Report #{issue.id}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-600 dark:bg-white/5 dark:text-slate-300 transition"><X className="h-5 w-5" /></button>
        </header>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-6">
          <section className="grid gap-4 sm:grid-cols-2">
            {[
              ['Asset / Lantern ID', issue.assetId || issue.lanternId || '—'],
              ['Pole ID', issue.poleId || '—'],
              ['Location', issue.location || '—'],
              ['Created', formatIssueDate(issue.createdAt)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0b1728]">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label}</div>
                <div className="mt-1.5 break-words text-sm font-bold">{value}</div>
              </div>
            ))}
          </section>

          {issue.latitude != null && issue.longitude != null && (
            <button type="button" onClick={() => window.location.href = `/map?lat=${issue.latitude}&lng=${issue.longitude}`} className="flex w-full items-center justify-between gap-2 rounded-2xl border border-cyan-500/20 bg-cyan-50 dark:bg-cyan-500/[0.06] p-4 text-sm font-semibold text-cyan-700 dark:text-cyan-300 transition hover:bg-cyan-100 dark:hover:bg-cyan-500/10">
              <div className="flex items-center gap-3">
                <MapPin className="h-5 w-5" />
                <span>View Coordinates on Map</span>
              </div>
              <span className="font-mono text-xs">{issue.latitude}, {issue.longitude}</span>
            </button>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
              <div className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500">
                <LinkIcon className="h-4 w-4" /> Linked Incidents
              </div>
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                No incidents explicitly linked.
              </div>
            </div>
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
              <div className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500">
                <ImageIcon className="h-4 w-4" /> Attachments
              </div>
              <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                No photos attached to this report.
              </div>
            </div>
          </div>

          <div className="space-y-4 rounded-2xl border border-slate-200 bg-slate-50 p-5 dark:border-white/10 dark:bg-white/5">
            <div>
              <h3 className="font-black">Maintenance Action Note</h3>
              <p className="mt-1 text-xs font-medium text-slate-500">Update the field decision, inspection details, or work required.</p>
            </div>
            <textarea 
              rows="4" 
              value={actionNote} 
              onChange={(event) => setActionNote(event.target.value)} 
              className={`${inputClass} h-auto py-3`} 
              placeholder="Describe the inspection, work required, action taken, or reason for holding the issue." 
            />
            
            <div className="pt-2">
              <h4 className="mb-3 text-[10px] font-black uppercase tracking-widest text-slate-500">Update Status & Save</h4>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-3">
                <button 
                  disabled={working} 
                  onClick={() => submitStatus('in_progress')}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl bg-cyan-100 text-cyan-800 transition hover:bg-cyan-200 dark:bg-cyan-500/20 dark:text-cyan-200 dark:hover:bg-cyan-500/30 text-xs font-black"
                >
                  <Wrench className="h-4 w-4" /> In Progress
                </button>
                <button 
                  disabled={working} 
                  onClick={() => submitStatus('on_hold')}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl bg-amber-100 text-amber-800 transition hover:bg-amber-200 dark:bg-amber-500/20 dark:text-amber-200 dark:hover:bg-amber-500/30 text-xs font-black"
                >
                  <PauseCircle className="h-4 w-4" /> On Hold
                </button>
                <button 
                  disabled={working} 
                  onClick={() => submitStatus('resolved')}
                  className="flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-100 text-emerald-800 transition hover:bg-emerald-200 dark:bg-emerald-500/20 dark:text-emerald-200 dark:hover:bg-emerald-500/30 text-xs font-black sm:col-span-1 col-span-2"
                >
                  <CheckCircle2 className="h-4 w-4" /> Resolved
                </button>
              </div>
            </div>
          </div>
          
          <div className="rounded-2xl border border-slate-200 bg-white p-5 dark:border-white/10 dark:bg-[#0b1728]">
            <h3 className="mb-4 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500">
              <Clock className="h-4 w-4" /> History & Timeline
            </h3>
            <div className="relative border-l-2 border-slate-200 dark:border-slate-800 ml-3 space-y-6">
              <div className="relative pl-6">
                <span className="absolute -left-[9px] top-1 h-4 w-4 rounded-full border-4 border-white bg-cyan-400 dark:border-[#0b1728]" />
                <div className="text-sm font-bold">Last Updated</div>
                <div className="mt-0.5 text-xs font-medium text-slate-500">{formatIssueDate(issue.updatedAt)}</div>
              </div>
              <div className="relative pl-6">
                <span className="absolute -left-[9px] top-1 h-4 w-4 rounded-full border-4 border-white bg-slate-300 dark:border-[#0b1728] dark:bg-slate-700" />
                <div className="text-sm font-bold">Issue Created</div>
                <div className="mt-0.5 text-xs font-medium text-slate-500">{formatIssueDate(issue.createdAt)}</div>
              </div>
            </div>
          </div>
        </div>
      </aside>
    </div>
  );
}

export default function MaintenancePage() {
  const { addToast } = useUiStore();
  const maintenance = useMaintenanceIssues();
  
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedStatuses, setSelectedStatuses] = useState(new Set(['all']));
  const [selectedIssue, setSelectedIssue] = useState(null);
  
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

  const getEffectiveStatus = (issue) => {
    return optimisticStatuses[issue.id] || issue.status;
  };
  
  const getIssueColumn = (status) => (['resolved', 'verified'].includes(status) ? 'resolved' : status);

  const filteredIssues = useMemo(() => {
    const search = normalizeText(debouncedQuery);
    return maintenance.issues.filter((issue) => {
      const effStatus = getEffectiveStatus(issue);
      
      if (!selectedStatuses.has('all')) {
        if (!selectedStatuses.has(effStatus) && !(selectedStatuses.has('verified') && effStatus === 'resolved')) {
          return false;
        }
      }
      
      if (!search) return true;
      return [
        issue.id,
        issue.title,
        issue.assetId,
        issue.lanternId,
        issue.poleId,
        issue.location,
      ].some((value) => normalizeText(value).includes(search));
    });
  }, [maintenance.issues, debouncedQuery, selectedStatuses, optimisticStatuses]);

  const summary = useMemo(() => {
    const counts = { open: 0, inProgress: 0, onHold: 0, resolved: 0 };
    maintenance.issues.forEach(issue => {
      const status = getEffectiveStatus(issue);
      if (status === 'open') counts.open++;
      else if (status === 'in_progress') counts.inProgress++;
      else if (status === 'on_hold') counts.onHold++;
      else if (['resolved', 'verified'].includes(status)) counts.resolved++;
    });
    return counts;
  }, [maintenance.issues, optimisticStatuses]);

  const boardIssues = useMemo(() => (
    boardColumns.reduce((acc, column) => {
      acc[column.id] = filteredIssues
        .filter((issue) => getIssueColumn(getEffectiveStatus(issue)) === column.id)
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
      return acc;
    }, {})
  ), [filteredIssues]);

  const updateIssue = async (id, data) => {
    if (data.status) {
      setOptimisticStatuses((prev) => ({ ...prev, [id]: data.status }));
    }
    try {
      const result = await maintenance.updateMutation.mutateAsync({ id, data });
      setSelectedIssue(normalizeIssue(result));
      addToast('Maintenance ticket saved successfully.', 'success');
    } catch {
      setOptimisticStatuses((prev) => {
        const next = { ...prev };
        delete next[id];
        return next;
      });
      addToast('Unable to save maintenance ticket.', 'error');
    }
  };

  const onDragEnd = async (result) => {
    const { destination, source, draggableId } = result;
    if (!destination) return;
    if (destination.droppableId === source.droppableId && destination.index === source.index) return;

    const newStatus = destination.droppableId;
    
    setOptimisticStatuses((prev) => ({ ...prev, [draggableId]: newStatus }));
    
    try {
      await maintenance.updateMutation.mutateAsync({ 
        id: draggableId, 
        data: { status: newStatus } 
      });
      addToast(`Moved ticket to ${formatIssueStatus(newStatus)}`, 'success');
    } catch {
      setOptimisticStatuses((prev) => {
        const next = { ...prev };
        delete next[draggableId];
        return next;
      });
      addToast('Failed to update ticket status.', 'error');
    }
  };

  if (maintenance.loading) return <LoadingState message="Loading maintenance reports..." />;

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1720px] space-y-5">
        <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20"><Wrench className="h-6 w-6" /></span>
            <div>
              <h1 className="text-2xl font-black">Maintenance Kanban</h1>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">Drag and drop tickets to update status or click to view details.</p>
            </div>
          </div>
          <button type="button" onClick={() => maintenance.refresh()} className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black dark:border-white/10 dark:bg-white/5 transition hover:bg-slate-50 dark:hover:bg-white/10">
            <RefreshCw className={`h-4 w-4 ${maintenance.refreshing ? 'animate-spin' : ''}`} />Refresh
          </button>
        </header>

        {maintenance.error && <ErrorState message={maintenance.error?.body?.error || maintenance.error.message} onRetry={() => maintenance.refresh()} />}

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
              <div key={column.id} className={`rounded-xl border p-4 ${tone.panel} transition-all`}>
                <span className={`grid h-10 w-10 place-items-center rounded-lg border ${tone.icon}`}>
                  <Icon className="h-4 w-4" />
                </span>
                <div className="mt-4 text-xs font-black text-slate-500 dark:text-slate-400">{column.title}</div>
                <div className="mt-1 text-3xl font-black text-slate-900 dark:text-white">{count}</div>
              </div>
            );
          })}
        </section>

        <section className="flex flex-col gap-5 overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728] dark:shadow-2xl dark:shadow-slate-950/20 p-5">
          <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between border-b border-slate-200 pb-5 dark:border-white/10">
            <div className="flex flex-wrap items-center gap-2">
              <span className="flex items-center gap-2 mr-2 text-xs font-black uppercase text-slate-500">
                <Filter className="h-4 w-4" /> Filter by
              </span>
              <button 
                onClick={() => toggleStatusFilter('all')} 
                className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${selectedStatuses.has('all') ? 'bg-slate-800 text-white dark:bg-white dark:text-slate-900 shadow-md' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10'}`}
              >
                All Statuses
              </button>
              {ISSUE_STATUSES.map((status) => (
                <button 
                  key={status} 
                  onClick={() => toggleStatusFilter(status)} 
                  className={`rounded-full px-3 py-1.5 text-xs font-bold transition-all ${selectedStatuses.has(status) ? 'bg-cyan-500 text-slate-950 shadow-md shadow-cyan-500/20' : 'bg-slate-100 text-slate-600 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10'}`}
                >
                  {formatIssueStatus(status)}
                </button>
              ))}
            </div>
            
            <div className="relative w-full lg:w-[320px]">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input 
                value={query} 
                onChange={(event) => setQuery(event.target.value)} 
                className="h-10 w-full rounded-full border border-slate-200 bg-slate-50 pl-10 pr-4 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-400 focus:bg-white dark:border-white/10 dark:bg-slate-950 dark:text-white dark:focus:border-cyan-400/50" 
                placeholder="Search ticket ID, asset, or title..." 
              />
            </div>
          </div>

          <div className="text-xs font-semibold text-slate-500">
            Showing {filteredIssues.length} of {maintenance.issues.length} tickets matching filters.
          </div>

          {!maintenance.issues.length ? (
            <EmptyState title="No maintenance reports" message="Use Create issue from the Incidents module to generate a maintenance report." />
          ) : (
            <div className="custom-scrollbar overflow-x-auto pb-4">
              {filteredIssues.length ? (
                <DragDropContext onDragEnd={onDragEnd}>
                  <div className="grid min-w-[1240px] gap-5 xl:grid-cols-4">
                    {boardColumns
                      .filter((column) => selectedStatuses.has('all') || selectedStatuses.has(column.id) || (selectedStatuses.has('verified') && column.id === 'resolved'))
                      .map((column) => (
                        <BoardColumn
                          key={column.id}
                          column={column}
                          issues={boardIssues[column.id] || []}
                          searchQuery={debouncedQuery}
                          onOpen={setSelectedIssue}
                          onAdd={() => addToast('Create maintenance tickets from the Alerts / Incidents module.', 'info')}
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

      {selectedIssue && <IssueDrawer issue={selectedIssue} onClose={() => setSelectedIssue(null)} onSave={updateIssue} working={maintenance.updateMutation.isPending} />}
    </div>
  );
}
