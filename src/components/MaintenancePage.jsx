/* eslint-disable react/prop-types */
import { useCallback, useMemo, useState, useEffect } from 'react';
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
  Filter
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
  normalizeIssue,
  normalizeText,
} from '../features/maintenance/maintenanceUtils';
import { buildNotificationHierarchy } from '../features/notifications/notificationHierarchy';
import useNotifications from '../hooks/useNotifications';
import { useUiStore } from '../store';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import LoadingState from './common/LoadingState';

const inputClass = 'h-11 w-full rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5 dark:text-white';

const withActorMarker = (note, actorName) => {
  const cleanName = String(actorName || '').replaceAll('[', '').replaceAll(']', '').trim();
  return cleanName ? `[[actor:${cleanName}]] ${note}` : note;
};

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
  if (isPoleLeaningMaintenanceIssue(issue)) return 'P1 Critical';
  const explicitPriority = issue.priority || issue.priority_level || issue.severity;
  if (explicitPriority) return String(explicitPriority).replace(/^priority\s*/i, 'Priority ');
  if (issue.status === 'open') return 'Priority 1';
  if (issue.status === 'on_hold') return 'Priority 2';
  if (issue.status === 'in_progress') return 'Priority 3';
  return 'Priority 4';
};

const getAccountInitials = (name) => {
  const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
  if (!parts.length) return '?';
  return parts.slice(0, 2).map((part) => part[0]).join('').toUpperCase();
};

function StatusPill({ status }) {
  return (
    <span className={`inline-flex rounded-full border px-2.5 py-1 text-[9px] font-black uppercase tracking-wide ${statusClass[status] || statusClass.open}`}>
      {formatIssueStatus(status)}
    </span>
  );
}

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

const faultBuckets = [
  {
    id: 'critical',
    title: 'Critical Faults',
    description: 'Power loss, AC supply cut, E2',
    badge: 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-300',
    dot: 'bg-rose-500',
  },
  {
    id: 'lantern_fault',
    title: 'Lantern Faults',
    description: 'Driver, lamp, open circuit, undercurrent',
    badge: 'border-amber-500/25 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    dot: 'bg-amber-400',
  },
  {
    id: 'other_fault',
    title: 'Other Faults',
    description: 'Sensor, meter, node, communication, offline',
    badge: 'border-slate-400/25 bg-slate-500/10 text-slate-600 dark:text-slate-300',
    dot: 'bg-slate-400',
  },
];

const groupBucketCount = (group, bucketId) => {
  const liveCount = (group?.lanterns || []).filter((lantern) => lantern.level === bucketId).length;
  if (bucketId === 'critical') return Math.max(liveCount, Number(group?.criticalCount || 0));
  if (bucketId === 'lantern_fault') return Math.max(liveCount, Number(group?.lanternFaultCount || 0));
  return Math.max(liveCount, Number(group?.otherFaultCount || 0));
};

function BlackoutFaultSummary({ group }) {
  if (!group) return null;
  return (
    <div className="mt-3 grid grid-cols-3 gap-1.5">
      {faultBuckets.map((bucket) => (
        <span key={bucket.id} className={`rounded-md border px-2 py-1.5 text-center text-[9px] font-black ${bucket.badge}`}>
          {groupBucketCount(group, bucket.id)} {bucket.id === 'critical' ? 'critical' : bucket.id === 'lantern_fault' ? 'lantern' : 'other'}
        </span>
      ))}
    </div>
  );
}

function BlackoutLanternBreakdown({ group }) {
  if (!group) return null;

  return (
    <section className="rounded-2xl border border-rose-500/20 bg-rose-500/[0.035] p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10px] font-black uppercase tracking-wider text-rose-600 dark:text-rose-300">Active blackout zone</div>
          <h3 className="mt-1 text-lg font-black">{group.name}</h3>
          <p className="mt-1 text-xs font-semibold text-slate-500">
            {group.affected} affected of {group.total || '—'} lanterns · largest continuous cluster {group.largestCluster || group.affected}
          </p>
        </div>
        <span className="rounded-lg bg-rose-500 px-3 py-2 text-[10px] font-black uppercase text-white">P1 Critical</span>
      </div>

      <div className="mt-5 space-y-3">
        {faultBuckets.map((bucket) => {
          const lanterns = (group.lanterns || []).filter((lantern) => lantern.level === bucket.id);
          const count = groupBucketCount(group, bucket.id);
          return (
            <details key={bucket.id} open={bucket.id === 'critical'} className="overflow-hidden rounded-xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1728]">
              <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-3">
                <span className="flex min-w-0 items-center gap-3">
                  <span className={`h-2.5 w-2.5 shrink-0 rounded-full ${bucket.dot}`} />
                  <span>
                    <strong className="block text-sm">{bucket.title}</strong>
                    <span className="block text-[10px] font-semibold text-slate-500">{bucket.description}</span>
                  </span>
                </span>
                <span className={`rounded-full border px-2.5 py-1 text-[10px] font-black ${bucket.badge}`}>{count}</span>
              </summary>
              <div className="border-t border-slate-200 dark:border-white/10">
                {lanterns.length ? lanterns.map((lantern) => (
                  <div key={`${bucket.id}:${lantern.id}`} className="flex items-start justify-between gap-3 border-b border-slate-100 px-4 py-3 last:border-b-0 dark:border-white/5">
                    <div className="min-w-0">
                      <div className="break-all font-mono text-xs font-black">{lantern.id}</div>
                      <div className="mt-1 text-[10px] font-semibold text-slate-500">{lantern.reason}</div>
                    </div>
                    <span className="shrink-0 text-[9px] font-bold text-slate-400">{formatIssueDate(lantern.lastSeenAt)}</span>
                  </div>
                )) : (
                  <div className="px-4 py-3 text-xs font-semibold text-slate-500">
                    {count
                      ? `${count} lanterns reported in the zone aggregate; individual IDs are not available in this snapshot.`
                      : `No ${bucket.title.toLowerCase()} in this blackout zone.`}
                  </div>
                )}
              </div>
            </details>
          );
        })}
      </div>
    </section>
  );
}

function IssueCard({ issue, accent, index, searchQuery, onOpen }) {
  const tone = accentClass[accent] || accentClass.cyan;
  const isGroupedBlackout = isBlackoutMaintenanceIssue(issue);
  const actorName = issue.status === 'open' ? '' : issue.assignedTo;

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
          </div>

          <div className="flex items-start gap-2">
            <span className="mt-1 h-3.5 w-3.5 shrink-0 rounded border border-slate-300 dark:border-slate-500 bg-slate-100 dark:bg-slate-900" />
            <div className="min-w-0">
              <h3 className="break-words text-sm font-black leading-5 text-slate-900 dark:text-white">
                <HighlightedText
                  text={isGroupedBlackout ? (issue.parlimen || 'Parliament unavailable') : issue.title}
                  query={searchQuery}
                />
              </h3>
              <p className="mt-1 font-mono text-[10px] font-bold text-slate-500">
                {issue.ticketCount > 1
                  ? `${issue.ticketCount} repeated reports grouped`
                  : `Report #${issue.id}`}
              </p>
            </div>
          </div>

          <div className="mt-3 grid gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-300">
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

          {issue.actionNote && (
            <div className="mt-3 rounded-md border border-slate-200 dark:border-white/10 bg-slate-50 dark:bg-white/[0.03] px-2.5 py-2 text-[10px] font-medium leading-4 text-slate-500 dark:text-slate-400 line-clamp-2">
              {issue.actionNote}
            </div>
          )}

          {issue.blackoutGroup && <BlackoutFaultSummary group={issue.blackoutGroup} />}

          <div className="mt-4 flex items-center justify-between gap-3">
            {actorName ? (
              <div className="flex min-w-0 items-center gap-2" title={`Updated by ${actorName}`}>
                <InitialAvatar label={getAccountInitials(actorName)} />
                <span className="truncate text-[10px] font-bold text-slate-500 dark:text-slate-300">
                  {actorName}
                </span>
              </div>
            ) : <span />}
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

function IssueDrawer({ issue, onClose, onSave, onViewMap, working }) {
  const [actionNote, setActionNote] = useState(issue.actionNote || '');

  const submitStatus = async (newStatus) => {
    await onSave(issue.id, {
      action_note: actionNote.trim(),
      status: newStatus,
    });
  };

  return (
    <div className="fixed inset-0 z-[90] grid place-items-center bg-slate-950/65 p-3 backdrop-blur-sm sm:p-6" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="relative flex max-h-[92vh] w-full max-w-4xl flex-col overflow-hidden rounded-3xl border border-slate-200 bg-white text-slate-900 shadow-2xl animate-in fade-in zoom-in-95 duration-200 dark:border-white/10 dark:bg-[#07111f] dark:text-white">
        <header className="flex flex-shrink-0 items-start justify-between border-b border-slate-200 p-6 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div>
            <div className="flex items-center gap-3">
              <StatusPill status={issue.status} />
              <span className="rounded bg-slate-200 dark:bg-white/10 px-2 py-1 text-[10px] font-black uppercase text-slate-700 dark:text-slate-300">
                {getIssuePriority(issue)}
              </span>
            </div>
            <h2 className="mt-4 text-2xl font-black">
              {isBlackoutMaintenanceIssue(issue)
                ? `${issue.parlimen || 'Parliament unavailable'} · ${issue.blackoutGroupId || issue.location}`
                : issue.title}
            </h2>
            <p className="mt-1 font-mono text-xs font-medium text-slate-500">
              {issue.ticketCount > 1
                ? `${issue.ticketCount} source reports consolidated into one group ticket`
                : `Maintenance Report #${issue.id}`}
            </p>
          </div>
          <button type="button" onClick={onClose} className="grid h-10 w-10 shrink-0 place-items-center rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-600 dark:bg-white/5 dark:text-slate-300 transition"><X className="h-5 w-5" /></button>
        </header>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-6">
          <section className="grid gap-4 sm:grid-cols-2">
            {[
              [
                isBlackoutMaintenanceIssue(issue) ? 'Blackout Zone' : 'Asset / Lantern ID',
                issue.blackoutGroupId || issue.blackoutGroup?.name || issue.assetId || issue.lanternId || '—',
              ],
              ['Pole ID', issue.poleId || '—'],
              ['Parliament', issue.parlimen || issue.parliament || '—'],
              ['Created', formatIssueDate(issue.createdAt)],
            ].map(([label, value]) => (
              <div key={label} className="rounded-2xl border border-slate-200 bg-white p-3 dark:border-white/10 dark:bg-[#0b1728]">
                <div className="text-[10px] font-black uppercase tracking-wider text-slate-500">{label}</div>
                <div className="mt-1.5 break-words text-sm font-bold">{value}</div>
              </div>
            ))}
          </section>

          <BlackoutLanternBreakdown group={issue.blackoutGroup} />

          {((issue.latitude != null && issue.longitude != null) ||
            (isBlackoutMaintenanceIssue(issue) &&
              (issue.blackoutGroup || issue.blackoutGroupId || issue.location))) && (
            <button type="button" onClick={() => onViewMap(issue)} className="flex w-full items-center justify-between gap-2 rounded-2xl border border-cyan-500/20 bg-cyan-50 dark:bg-cyan-500/[0.06] p-4 text-sm font-semibold text-cyan-700 dark:text-cyan-300 transition hover:bg-cyan-100 dark:hover:bg-cyan-500/10">
              <div className="flex items-center gap-3">
                <MapPin className="h-5 w-5" />
                <span>
                  {isBlackoutMaintenanceIssue(issue)
                    ? 'View Blackout Lanterns on Map'
                    : 'View Coordinates on Map'}
                </span>
              </div>
              <span className="font-mono text-xs">
                {isBlackoutMaintenanceIssue(issue)
                  ? `${issue.blackoutGroup?.affected ?? issue.affectedLanterns ?? 'All'} faulted lanterns`
                  : `${issue.latitude}, ${issue.longitude}`}
              </span>
            </button>
          )}

          <div className="grid gap-4 sm:grid-cols-2">
            <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
              <div className="mb-3 flex items-center gap-2 text-xs font-black uppercase tracking-wide text-slate-500">
                <LinkIcon className="h-4 w-4" /> Linked Incidents
              </div>
              {issue.blackoutGroup ? (
                <div className="rounded-lg border border-rose-500/20 bg-rose-500/5 p-3 text-xs font-semibold text-slate-600 dark:text-slate-300">
                  SELMOS blackout incident · {issue.parlimen || 'Unknown parliament'} · {issue.blackoutGroup.name}
                </div>
              ) : (
                <div className="rounded-lg border border-dashed border-slate-300 bg-slate-50 p-3 text-center text-xs font-semibold text-slate-500 dark:border-white/10 dark:bg-white/5 dark:text-slate-400">
                  No incidents explicitly linked.
                </div>
              )}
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
  const { accountUser, addToast, setMapFocus, setPage } = useUiStore();
  const maintenance = useMaintenanceIssues();
  const notifications = useNotifications();
  const accountName = accountUser?.display_name || accountUser?.username || '';
  
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [selectedParliament, setSelectedParliament] = useState('all');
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

  const getEffectiveStatus = useCallback(
    (issue) => optimisticStatuses[issue.groupKey] || optimisticStatuses[issue.id] || issue.status,
    [optimisticStatuses]
  );
  
  const getIssueColumn = (status) => (['resolved', 'verified'].includes(status) ? 'resolved' : status);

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
    () => [...new Set(allIssues.map((issue) => issue.parlimen).filter(Boolean))]
      .sort((left, right) => left.localeCompare(right)),
    [allIssues]
  );

  const filteredIssues = useMemo(() => {
    const search = normalizeText(debouncedQuery);
    return allIssues.filter((issue) => {
      const effStatus = getEffectiveStatus(issue);

      if (selectedParliament !== 'all' && issue.parlimen !== selectedParliament) return false;
      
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
        issue.parlimen,
        issue.blackoutGroupId,
      ].some((value) => normalizeText(value).includes(search));
    });
  }, [allIssues, debouncedQuery, getEffectiveStatus, selectedParliament, selectedStatuses]);

  const summary = useMemo(() => {
    const counts = { open: 0, inProgress: 0, onHold: 0, resolved: 0 };
    allIssues.forEach(issue => {
      const status = getEffectiveStatus(issue);
      if (status === 'open') counts.open++;
      else if (status === 'in_progress') counts.inProgress++;
      else if (status === 'on_hold') counts.onHold++;
      else if (['resolved', 'verified'].includes(status)) counts.resolved++;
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

  const updateIssue = async (id, data) => {
    const currentIssue = allIssues.find((issue) => String(issue.id) === String(id)) || selectedIssue;
    const targetIds = currentIssue?.groupedTicketIds?.length
      ? currentIssue.groupedTicketIds
      : [id];
    const optimisticKeys = [
      currentIssue?.groupKey,
      ...targetIds,
    ].filter(Boolean);
    const actionNote = data.action_note?.trim()
      || currentIssue?.actionNote?.trim()
      || `Status updated to ${formatIssueStatus(data.status || currentIssue?.status)}.`;
    const updateData = {
      ...data,
      action_note: withActorMarker(actionNote, accountName),
    };
    if (data.status) {
      setOptimisticStatuses((previous) => {
        const next = { ...previous };
        optimisticKeys.forEach((key) => {
          next[key] = data.status;
        });
        return next;
      });
    }
    try {
      if (targetIds.length > 1) {
        await maintenance.updateManyMutation.mutateAsync({ ids: targetIds, data: updateData });
        setSelectedIssue((current) => current ? {
          ...current,
          status: data.status || current.status,
          actionNote,
          assignedTo: accountName || current.assignedTo,
        } : current);
      } else {
        const result = await maintenance.updateMutation.mutateAsync({ id, data: updateData });
        setSelectedIssue((current) => attachBlackoutGroup({
          ...current,
          ...normalizeIssue(result?.issue || result?.data || result),
        }, blackoutHierarchy));
      }
      addToast(
        targetIds.length > 1
          ? `Grouped ticket saved across ${targetIds.length} repeated reports.`
          : 'Maintenance ticket saved successfully.',
        'success'
      );
    } catch {
      setOptimisticStatuses((previous) => {
        const next = { ...previous };
        optimisticKeys.forEach((key) => {
          delete next[key];
        });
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
    const currentIssue = allIssues.find((issue) => String(issue.id) === String(draggableId));
    const targetIds = currentIssue?.groupedTicketIds?.length
      ? currentIssue.groupedTicketIds
      : [draggableId];
    const optimisticKeys = [
      currentIssue?.groupKey,
      ...targetIds,
    ].filter(Boolean);

    setOptimisticStatuses((previous) => {
      const next = { ...previous };
      optimisticKeys.forEach((key) => {
        next[key] = newStatus;
      });
      return next;
    });
    
    try {
      const actionNote = currentIssue?.actionNote?.trim()
        || `Status moved to ${formatIssueStatus(newStatus)} from the maintenance board.`;
      const updateData = {
        status: newStatus,
        action_note: withActorMarker(actionNote, accountName),
      };
      if (targetIds.length > 1) {
        await maintenance.updateManyMutation.mutateAsync({ ids: targetIds, data: updateData });
      } else {
        await maintenance.updateMutation.mutateAsync({ id: draggableId, data: updateData });
      }
      addToast(
        targetIds.length > 1
          ? `Moved grouped ticket (${targetIds.length} reports) to ${formatIssueStatus(newStatus)}`
          : `Moved ticket to ${formatIssueStatus(newStatus)}`,
        'success'
      );
    } catch {
      setOptimisticStatuses((previous) => {
        const next = { ...previous };
        optimisticKeys.forEach((key) => {
          delete next[key];
        });
        return next;
      });
      addToast('Failed to update ticket status.', 'error');
    }
  };

  const viewIssueOnMap = (issue) => {
    const blackoutGroupId =
      issue?.blackoutGroup?.name ||
      issue?.blackoutGroupId ||
      issue?.location;

    if (isBlackoutMaintenanceIssue(issue) && blackoutGroupId) {
      const lanternIds = (issue.blackoutGroup?.lanterns || [])
        .flatMap((lantern) => [
          lantern?.id,
          lantern?.lanternId,
          lantern?.eui64,
          lantern?.nodeId,
        ])
        .filter(Boolean);

      setMapFocus({
        kind: 'blackout_group',
        groupId: blackoutGroupId,
        parliament: issue.parlimen || issue.parliament,
        lanternIds: [...new Set(lanternIds)],
        label: issue.title || `Blackout Zone - ${blackoutGroupId}`,
        issueId: issue.id,
        title: issue.title,
      });
      setSelectedIssue(null);
      setPage('map');
      return;
    }

    const latitude = Number(issue.latitude);
    const longitude = Number(issue.longitude);
    if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) {
      addToast('This maintenance ticket does not have valid map coordinates.', 'error');
      return;
    }
    setMapFocus({
      latitude,
      longitude,
      label: issue.assetId || issue.lanternId || issue.title,
      assetId: issue.assetId,
      lanternId: issue.lanternId,
      poleId: issue.poleId,
      eui64: issue.eui64 || issue.nodeId,
      issueId: issue.id,
      title: issue.title,
    });
    setSelectedIssue(null);
    setPage('map');
  };

  if (maintenance.loading) return <LoadingState message="Loading maintenance reports..." />;

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1720px] space-y-5">
        <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-cyan-400 text-slate-950 shadow-lg shadow-cyan-500/20"><Wrench className="h-6 w-6" /></span>
            <div>
              <h1 className="text-2xl font-black">Maintenance Operations</h1>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">Tickets are created automatically for active blackout zones and structural pole alerts.</p>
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
              <select
                value={selectedParliament}
                onChange={(event) => setSelectedParliament(event.target.value)}
                className="h-8 rounded-full border border-slate-200 bg-slate-100 px-3 text-xs font-bold text-slate-600 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"
                aria-label="Filter by parliament"
              >
                <option value="all">All Parliaments</option>
                {parliamentOptions.map((parliament) => <option key={parliament} value={parliament}>{parliament}</option>)}
              </select>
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
            Showing {filteredIssues.length} of {allIssues.length} grouped work items from {enrichedIssues.length} source reports.
            {enrichedIssues.length > allIssues.length && (
              <span className="ml-1 text-cyan-600 dark:text-cyan-300">
                {enrichedIssues.length - allIssues.length} repeated group reports consolidated.
              </span>
            )}
          </div>

          {!allIssues.length ? (
            <EmptyState title="No maintenance reports" message="A ticket will be created automatically for an active blackout zone, pole-leaning alert, or qualifying vibration alert." />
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

      {selectedIssue && <IssueDrawer issue={selectedIssue} onClose={() => setSelectedIssue(null)} onSave={updateIssue} onViewMap={viewIssueOnMap} working={maintenance.updateMutation.isPending || maintenance.updateManyMutation.isPending} />}
    </div>
  );
}
