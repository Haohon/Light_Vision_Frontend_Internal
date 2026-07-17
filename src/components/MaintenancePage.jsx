/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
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
} from 'lucide-react';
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
const labelClass = 'space-y-1.5 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400';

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
    soft: 'bg-rose-500/10 text-rose-200',
  },
  cyan: {
    panel: 'border-cyan-500/20 bg-cyan-500/[0.04]',
    icon: 'border-cyan-400/25 bg-cyan-400/10 text-cyan-300',
    badge: 'bg-cyan-500 text-slate-950',
    soft: 'bg-cyan-500/10 text-cyan-200',
  },
  amber: {
    panel: 'border-amber-500/20 bg-amber-500/[0.04]',
    icon: 'border-amber-400/25 bg-amber-400/10 text-amber-300',
    badge: 'bg-amber-400 text-slate-950',
    soft: 'bg-amber-500/10 text-amber-200',
  },
  emerald: {
    panel: 'border-emerald-500/20 bg-emerald-500/[0.04]',
    icon: 'border-emerald-400/25 bg-emerald-400/10 text-emerald-300',
    badge: 'bg-emerald-500 text-slate-950',
    soft: 'bg-emerald-500/10 text-emerald-200',
  },
};

const getIssueColumn = (issue) => (['resolved', 'verified'].includes(issue.status) ? 'resolved' : issue.status);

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

function IssueCard({ issue, accent, onOpen }) {
  const tone = accentClass[accent] || accentClass.cyan;
  const initials = getIssueInitials(issue);

  return (
    <button
      type="button"
      onClick={() => onOpen(issue)}
      className="group w-full rounded-lg border border-white/10 bg-slate-950/70 p-3 text-left shadow-sm transition hover:-translate-y-0.5 hover:border-cyan-300/35 hover:bg-slate-900 hover:shadow-xl hover:shadow-slate-950/25"
    >
      <div className="mb-3 flex items-center justify-between gap-2">
        <div className="flex min-w-0 flex-wrap gap-1.5">
          <span className={`rounded px-2 py-1 text-[10px] font-black leading-none ${tone.badge}`}>
            {getIssuePriority(issue)}
          </span>
          <span className="rounded bg-blue-600 px-2 py-1 text-[10px] font-black leading-none text-white">
            {formatIssueStatus(issue.status)}
          </span>
        </div>
        <span className="text-slate-500 transition group-hover:text-slate-300">▾</span>
      </div>

      <div className="flex items-start gap-2">
        <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded border border-slate-500 bg-slate-900" />
        <div className="min-w-0">
          <h3 className="break-words text-sm font-black leading-5 text-white">{issue.title}</h3>
          <p className="mt-1 font-mono text-[10px] font-bold text-slate-500">Report #{issue.id}</p>
        </div>
      </div>

      <div className="mt-3 grid gap-2 text-[11px] font-semibold text-slate-300">
        <div className="flex items-start gap-2">
          <MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-300" />
          <span className="break-words">{issue.location || 'No location'}</span>
        </div>
        <div className="flex items-start gap-2">
          <Wrench className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span className="break-words">{issue.assetId || issue.lanternId || issue.poleId || 'No asset linked'}</span>
        </div>
        <div className="flex items-start gap-2">
          <CalendarDays className="mt-0.5 h-3.5 w-3.5 shrink-0 text-slate-500" />
          <span>{formatIssueDate(issue.updatedAt)}</span>
        </div>
      </div>

      <div className="mt-3 rounded-md border border-white/10 bg-white/[0.03] px-2.5 py-2 text-xs font-semibold leading-5 text-slate-300">
        {issue.actionNote || 'No action note recorded yet.'}
      </div>

      <div className="mt-3 flex items-center justify-between gap-3">
        <div className="flex -space-x-2">
          {initials.map((label, index) => <InitialAvatar key={`${label}-${index}`} label={label} index={index} />)}
        </div>
        <span className={`rounded px-2 py-1 text-[10px] font-black uppercase tracking-wide ${tone.soft}`}>
          Review
        </span>
      </div>
    </button>
  );
}

function BoardColumn({ column, issues, onOpen, onAdd }) {
  const Icon = column.icon;
  const tone = accentClass[column.accent] || accentClass.cyan;

  return (
    <section className={`flex max-h-[calc(100vh-280px)] min-h-[520px] min-w-[292px] flex-col rounded-xl border ${tone.panel}`}>
      <header className="border-b border-white/10 bg-slate-950/35 px-3 py-3">
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-2">
              <span className={`grid h-8 w-8 place-items-center rounded-lg border ${tone.icon}`}>
                <Icon className="h-4 w-4" />
              </span>
              <div className="min-w-0">
                <h2 className="truncate text-sm font-black text-white">{column.title}</h2>
                <p className="truncate text-[11px] font-semibold text-slate-500">{column.subtitle}</p>
              </div>
            </div>
            <p className="mt-2 text-[11px] font-bold text-slate-500">Total Tickets: {issues.length}</p>
          </div>
          <span className="rounded-md border border-white/10 bg-slate-950 px-2 py-1 text-xs font-black text-slate-300">{issues.length}</span>
        </div>
      </header>

      <div className="custom-scrollbar flex-1 space-y-3 overflow-y-auto p-3">
        {issues.length ? issues.map((issue) => (
          <IssueCard key={issue.id} issue={issue} accent={column.accent} onOpen={onOpen} />
        )) : (
          <div className="grid h-40 place-items-center rounded-lg border border-dashed border-white/10 bg-slate-950/35 p-4 text-center text-xs font-semibold text-slate-500">
            No tickets in this lane.
          </div>
        )}
      </div>

      <button type="button" onClick={onAdd} className="m-3 mt-0 flex h-11 items-center justify-center gap-2 rounded-lg border border-dashed border-white/15 bg-slate-950/45 text-sm font-black text-slate-300 transition hover:border-cyan-300/40 hover:text-cyan-200">
        <Plus className="h-4 w-4" />
        Add Ticket
      </button>
    </section>
  );
}

function IssueDrawer({ issue, onClose, onSave, working }) {
  const initialStatus = ['in_progress', 'on_hold', 'resolved'].includes(issue.status)
    ? issue.status
    : 'in_progress';
  const [status, setStatus] = useState(initialStatus);
  const [actionNote, setActionNote] = useState(issue.actionNote || '');

  const submit = async (event) => {
    event.preventDefault();
    await onSave(issue.id, {
      action_note: actionNote.trim(),
      status,
    });
  };

  return (
    <div className="fixed inset-0 z-[90] bg-slate-950/65 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="absolute inset-y-0 right-0 flex w-full max-w-xl flex-col border-l border-white/10 bg-white text-slate-900 shadow-2xl dark:bg-[#07111f] dark:text-white">
        <header className="flex items-start justify-between border-b border-slate-200 p-5 dark:border-white/10">
          <div>
            <StatusPill status={issue.status} />
            <h2 className="mt-3 text-xl font-black">{issue.title}</h2>
            <p className="mt-1 font-mono text-xs text-slate-500">Maintenance report #{issue.id}</p>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 place-items-center rounded-xl bg-slate-100 dark:bg-white/5"><X className="h-4 w-4" /></button>
        </header>

        <div className="custom-scrollbar flex-1 space-y-5 overflow-y-auto p-5">
          <section className="grid gap-3 sm:grid-cols-2">
            {[
              ['Asset ID', issue.assetId || '—'],
              ['Lantern ID', issue.lanternId || '—'],
              ['Pole ID', issue.poleId || '—'],
              ['Location', issue.location || '—'],
              ['Created', formatIssueDate(issue.createdAt)],
              ['Last updated', formatIssueDate(issue.updatedAt)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.035]">
                <div className="text-[9px] font-black uppercase tracking-wider text-slate-500">{label}</div>
                <div className="mt-1 break-words text-sm font-bold">{value}</div>
              </div>
            ))}
          </section>

          {issue.latitude != null && issue.longitude != null && (
            <div className="flex items-center gap-2 rounded-2xl border border-cyan-500/20 bg-cyan-500/[0.06] p-4 text-sm font-semibold text-cyan-700 dark:text-cyan-300">
              <MapPin className="h-4 w-4" />
              {issue.latitude}, {issue.longitude}
            </div>
          )}

          <form onSubmit={submit} className="space-y-4 rounded-2xl border border-cyan-500/20 bg-cyan-500/[0.04] p-4">
            <div>
              <h3 className="font-black">Review Issue</h3>
              <p className="mt-1 text-xs font-semibold text-slate-500">Record the field decision and current maintenance outcome.</p>
            </div>
            <label className={labelClass}>Decision
              <select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}>
                <option value="in_progress">Assign / Start Work</option>
                <option value="on_hold">Need Review / Hold</option>
                <option value="resolved">Resolved</option>
              </select>
            </label>
            <label className={labelClass}>Action note
              <textarea required rows="6" value={actionNote} onChange={(event) => setActionNote(event.target.value)} className={`${inputClass} h-auto py-3`} placeholder="Describe the inspection, work required, action taken, or reason for holding the issue." />
            </label>
            <button disabled={working || !actionNote.trim()} className="flex h-11 w-full items-center justify-center gap-2 rounded-xl bg-cyan-500 text-xs font-black text-slate-950 disabled:opacity-50">
              <CheckCircle2 className="h-4 w-4" />{working ? 'Saving…' : 'Save Review'}
            </button>
          </form>
        </div>
      </aside>
    </div>
  );
}

export default function MaintenancePage() {
  const { addToast } = useUiStore();
  const maintenance = useMaintenanceIssues();
  const [query, setQuery] = useState('');
  const [status, setStatus] = useState('all');
  const [selectedIssue, setSelectedIssue] = useState(null);

  const filteredIssues = useMemo(() => {
    const search = normalizeText(query);
    return maintenance.issues.filter((issue) => {
      if (status !== 'all' && issue.status !== status) return false;
      if (!search) return true;
      return [
        issue.id,
        issue.title,
        issue.issueType,
        issue.assetId,
        issue.lanternId,
        issue.poleId,
        issue.location,
        issue.actionNote,
      ].some((value) => normalizeText(value).includes(search));
    });
  }, [maintenance.issues, query, status]);

  const summary = useMemo(() => ({
    open: maintenance.issues.filter((issue) => issue.status === 'open').length,
    inProgress: maintenance.issues.filter((issue) => issue.status === 'in_progress').length,
    onHold: maintenance.issues.filter((issue) => issue.status === 'on_hold').length,
    resolved: maintenance.issues.filter((issue) => ['resolved', 'verified'].includes(issue.status)).length,
  }), [maintenance.issues]);

  const boardIssues = useMemo(() => (
    boardColumns.reduce((acc, column) => {
      acc[column.id] = filteredIssues
        .filter((issue) => getIssueColumn(issue) === column.id)
        .sort((a, b) => new Date(b.updatedAt || b.createdAt || 0) - new Date(a.updatedAt || a.createdAt || 0));
      return acc;
    }, {})
  ), [filteredIssues]);

  const updateIssue = async (id, data) => {
    try {
      const result = await maintenance.updateMutation.mutateAsync({ id, data });
      setSelectedIssue(normalizeIssue(result));
      addToast('Maintenance review saved.', 'success');
    } catch {
      addToast('Unable to save maintenance review.', 'error');
    }
  };

  if (maintenance.loading) return <LoadingState message="Loading maintenance reports..." />;

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1680px] space-y-5">
        <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20"><Wrench className="h-6 w-6" /></span>
            <div>
              <h1 className="text-2xl font-black">Maintenance</h1>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">Review maintenance reports created from device incidents and record field action.</p>
            </div>
          </div>
          <button type="button" onClick={() => maintenance.refresh()} className="flex h-11 items-center gap-2 rounded-xl border border-slate-200 bg-white px-4 text-xs font-black dark:border-white/10 dark:bg-white/5">
            <RefreshCw className={`h-4 w-4 ${maintenance.refreshing ? 'animate-spin' : ''}`} />Refresh
          </button>
        </header>

        {maintenance.error && <ErrorState message={maintenance.error?.body?.error || maintenance.error.message} onRetry={() => maintenance.refresh()} />}

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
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
              <div key={column.id} className={`rounded-xl border p-4 ${tone.panel}`}>
                <span className={`grid h-11 w-11 place-items-center rounded-lg border ${tone.icon}`}>
                  <Icon className="h-5 w-5" />
                </span>
                <div className="mt-4 text-xs font-black text-slate-400">{column.title}</div>
                <div className="mt-2 text-3xl font-black text-white">{count}</div>
              </div>
            );
          })}
        </section>

        <section className="overflow-hidden rounded-3xl border border-white/10 bg-[#0b1728] shadow-2xl shadow-slate-950/20">
          <div className="grid gap-3 border-b border-white/10 p-4 md:grid-cols-[1fr_220px]">
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(event) => setQuery(event.target.value)} className={`${inputClass} pl-10`} placeholder="Search issue, asset, lantern, pole, location, or action note" />
            </div>
            <select value={status} onChange={(event) => setStatus(event.target.value)} className={inputClass}>
              <option value="all">All statuses</option>
              {ISSUE_STATUSES.map((value) => <option key={value} value={value}>{formatIssueStatus(value)}</option>)}
              <option value="verified">Verified</option>
            </select>
          </div>

          <div className="border-b border-white/10 px-4 py-2 text-xs font-semibold text-slate-500">
            Showing {filteredIssues.length} of {maintenance.issues.length} reports
          </div>

          {!maintenance.issues.length ? (
            <EmptyState title="No maintenance reports" message="Use Create issue from the Incidents module to generate a maintenance report." />
          ) : (
            <div className="custom-scrollbar overflow-x-auto p-4">
              {filteredIssues.length ? (
                <div className="grid min-w-[1180px] gap-4 xl:grid-cols-4">
                  {boardColumns
                    .filter((column) => status === 'all' || column.id === status || (status === 'verified' && column.id === 'resolved'))
                    .map((column) => (
                      <BoardColumn
                        key={column.id}
                        column={column}
                        issues={boardIssues[column.id] || []}
                        onOpen={setSelectedIssue}
                        onAdd={() => addToast('Create maintenance tickets from the Alerts / Incidents module.', 'info')}
                      />
                    ))}
                </div>
              ) : (
                <div className="p-10 text-center text-sm font-semibold text-slate-500">
                  <AlertTriangle className="mx-auto mb-2 h-5 w-5" />
                  No reports match the selected filters.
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
