/* eslint-disable react/prop-types */
import { useState } from 'react';
import {
  CheckCircle2,
  Clock,
  ExternalLink,
  FileText,
  Layers,
  Link as LinkIcon,
  MapPin,
  Package,
  PauseCircle,
  Play,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { useUiStore } from '../../../store';
import { PRIORITY_META, HOLD_REASONS } from '../maintenanceConstants';
import HoldTicketModal from './HoldTicketModal';
import ResolveTicketModal from './ResolveTicketModal';

const formatIssueDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getTime() === 0
    ? '—'
    : date.toLocaleString('en-MY', {
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
};

const durationMinutes = (value) => {
  if (!value) return 0;
  const started = new Date(value).getTime();
  if (!Number.isFinite(started) || started === 0) return 0;
  return Math.max(1, Math.round((Date.now() - started) / 60000));
};

const formatDuration = (value) => {
  const minutes = durationMinutes(value);
  if (!minutes) return '—';
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) return `${hours}h ${remainingMinutes}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

export default function MaintenanceTicketDrawer({
  ticket,
  onClose,
  onStart,
  onHold,
  onResume,
  onResolve,
  onAddNote,
  onViewMap,
  isWorking,
}) {
  const { setPage, addToast } = useUiStore();
  const [activeTab, setActiveTab] = useState('overview'); // 'overview' | 'assets' | 'timeline' | 'diagnosis' | 'parts' | 'incidents'
  const [showHoldModal, setShowHoldModal] = useState(false);
  const [showResolveModal, setShowResolveModal] = useState(false);
  const [noteText, setNoteText] = useState('');

  if (!ticket) return null;

  const isTodo = ticket.status === 'open' || ticket.status === 'TODO';
  const isInProgress = ticket.status === 'in_progress' || ticket.status === 'IN_PROGRESS';
  const isOnHold = ticket.status === 'on_hold' || ticket.status === 'ON_HOLD';
  const isResolved = ticket.status === 'resolved' || ticket.status === 'RESOLVED';

  const priorityMeta = PRIORITY_META[ticket.priority_code || ticket.priority] || PRIORITY_META.P2;

  const handleAddNote = async (e) => {
    e.preventDefault();
    if (!noteText.trim()) return;
    try {
      await onAddNote(ticket.ticket_id || ticket.id, { note: noteText.trim(), actor: 'Technician' });
      setNoteText('');
      addToast('Technician note recorded on timeline.', 'success');
    } catch {
      addToast('Failed to add note.', 'error');
    }
  };

  const handleStartWork = async () => {
    try {
      await onStart(ticket.ticket_id || ticket.id, { note: 'Technician accepted ticket and started diagnosis.' });
      addToast('Work started -> Ticket moved to IN_PROGRESS.', 'success');
    } catch {
      addToast('Failed to start ticket.', 'error');
    }
  };

  const handleResumeWork = async () => {
    try {
      await onResume(ticket.ticket_id || ticket.id, { note: 'Hold blocker cleared. Work resumed.' });
      addToast('Ticket resumed -> Moved to IN_PROGRESS.', 'success');
    } catch {
      addToast('Failed to resume ticket.', 'error');
    }
  };

  const handleConfirmHold = async (holdData) => {
    try {
      await onHold(ticket.ticket_id || ticket.id, holdData);
      setShowHoldModal(false);
      addToast('Ticket moved to ON_HOLD.', 'success');
    } catch {
      addToast('Failed to put ticket on hold.', 'error');
    }
  };

  const handleConfirmResolve = async (resolveData) => {
    try {
      await onResolve(ticket.ticket_id || ticket.id, resolveData);
      setShowResolveModal(false);
      addToast('Work completed -> Ticket marked RESOLVED. Linked incident placed in MONITORING.', 'success');
    } catch {
      addToast('Failed to resolve ticket.', 'error');
    }
  };

  const handleJumpToIncident = () => {
    setPage('alerts');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-sm" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-4xl flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#07111f] dark:text-white animate-in slide-in-from-right duration-200">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Wrench className="h-5 w-5 text-cyan-500" />
              <span className="font-mono text-xs font-bold text-slate-500">{ticket.ticket_id || ticket.id}</span>
              <span className={`rounded-lg px-2.5 py-0.5 text-[10px] font-black uppercase ${priorityMeta.badge}`}>
                {priorityMeta.label}
              </span>
              <span className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase ${
                isResolved
                  ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : isOnHold
                    ? 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300'
                    : isInProgress
                      ? 'border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-400'
                      : 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-400'
              }`}>
                {isResolved ? 'Resolved' : isOnHold ? 'On Hold' : isInProgress ? 'In Progress' : 'To-do'}
              </span>
              {ticket.ticketCount > 1 && (
                <span className="rounded-lg bg-violet-500/10 px-2 py-0.5 text-[10px] font-black text-violet-600 dark:text-violet-400">
                  {ticket.ticketCount} Consolidated Reports
                </span>
              )}
            </div>
            <h2 className="mt-1.5 truncate text-xl font-black">{ticket.title}</h2>
            <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {ticket.parlimen} · {ticket.location || 'Location not specified'} · Asset ID: {ticket.assetId || ticket.asset_ids?.[0] || '—'}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={() => onViewMap(ticket)}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-cyan-500/10 px-3 text-xs font-black text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
            >
              <MapPin className="h-3.5 w-3.5" />
              View location
            </button>
            <button
              type="button"
              onClick={onClose}
              className="grid h-9 w-9 place-items-center rounded-xl bg-slate-100 text-slate-500 hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        {/* Section Tabs */}
        <nav className="flex overflow-x-auto border-b border-slate-200 bg-slate-100/60 px-4 dark:border-white/10 dark:bg-black/20">
          {[
            { id: 'overview', label: 'Overview & SLA', icon: Layers },
            { id: 'assets', label: `Assets (${ticket.asset_ids?.length || 1})`, icon: MapPin },
            { id: 'timeline', label: 'Timeline & Notes', icon: Clock },
            { id: 'diagnosis', label: 'Diagnosis & Action', icon: FileText },
            { id: 'parts', label: `Parts (${ticket.parts?.length || 0})`, icon: Package },
            { id: 'incidents', label: `Linked Incidents (${ticket.incident_ids?.length || 0})`, icon: LinkIcon },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`flex shrink-0 items-center gap-1.5 border-b-2 px-4 py-3 text-xs font-bold transition ${
                  active
                    ? 'border-cyan-500 text-slate-950 dark:border-cyan-400 dark:text-white'
                    : 'border-transparent text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </nav>

        {/* Drawer Body */}
        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-6">
          {/* TAB 1: OVERVIEW & SLA */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Ticket Lifecycle Clocks (Spec Section 17) */}
              <section>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Maintenance Performance & SLA Clocks (Spec §17)
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">Ticket Age</span>
                    <strong className="mt-1 block text-lg font-black text-slate-900 dark:text-white">
                      {formatDuration(ticket.created_at || ticket.createdAt)}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Since {formatIssueDate(ticket.created_at || ticket.createdAt)}</span>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">Repair Duration</span>
                    <strong className="mt-1 block text-lg font-black text-cyan-500">
                      {ticket.work_started_at ? formatDuration(ticket.work_started_at) : 'Not started'}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Active diagnosis/work</span>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">Assigned Team</span>
                    <strong className="mt-1 block text-xs font-bold text-slate-900 dark:text-white truncate">
                      {ticket.assigned_team_name || ticket.assigned_team_id || 'Alpha Crew'}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Tech: {ticket.assignedTo || 'Unassigned'}</span>
                  </div>
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">Consolidation</span>
                    <strong className="mt-1 block text-lg font-black text-violet-500">
                      {ticket.ticketCount || 1} Reports
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Consolidated work item</span>
                  </div>
                </div>
              </section>

              {/* Action Note / Latest update */}
              {ticket.actionNote && (
                <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                  <span className="text-[10px] font-black uppercase text-slate-400">Field Decision / Latest Note</span>
                  <p className="mt-1 text-xs font-semibold text-slate-800 dark:text-slate-200">{ticket.actionNote}</p>
                </section>
              )}

              {/* Hold Reason Banner if On Hold */}
              {isOnHold && (
                <section className="rounded-2xl border border-amber-500/30 bg-amber-500/10 p-4">
                  <div className="flex items-center gap-2 text-amber-700 dark:text-amber-300">
                    <PauseCircle className="h-5 w-5" />
                    <strong className="text-sm font-black">Work Paused (ON_HOLD)</strong>
                  </div>
                  <p className="mt-1 text-xs text-amber-800 dark:text-amber-200 font-medium">
                    Hold Reason: <strong>{HOLD_REASONS.find((r) => r.id === ticket.hold_reason)?.label || ticket.hold_reason || 'Site Blocker'}</strong>
                  </p>
                </section>
              )}
            </div>
          )}

          {/* TAB 2: AFFECTED ASSETS */}
          {activeTab === 'assets' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Work Scope Assets ({ticket.asset_ids?.length || 1} Covered)
              </h3>
              <div className="space-y-2">
                {(ticket.asset_ids || [ticket.assetId]).map((aid) => (
                  <div key={aid} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-white/10 dark:bg-[#0b1728]">
                    <div>
                      <strong className="font-mono text-sm">{aid}</strong>
                      <span className="block text-[10px] text-slate-400">{ticket.parlimen} · {ticket.location}</span>
                    </div>
                    <span className="rounded-md bg-cyan-500/10 px-2 py-0.5 text-[9px] font-bold text-cyan-600 dark:text-cyan-400">
                      Work Target
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* TAB 3: TIMELINE & NOTES */}
          {activeTab === 'timeline' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Append-Only Ticket Events (Spec §8)</h3>
              <div className="relative ml-3 border-l-2 border-slate-200 dark:border-slate-800 space-y-6">
                {(ticket.timeline || []).map((evt, idx) => (
                  <div key={evt.event_id || idx} className="relative pl-6">
                    <span className="absolute -left-[9px] top-1.5 h-4 w-4 rounded-full border-4 border-white bg-cyan-500 dark:border-[#07111f]" />
                    <div className="flex items-center gap-2">
                      <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-black dark:bg-white/10">{evt.type}</span>
                      <strong className="text-xs font-black">{evt.note}</strong>
                    </div>
                    <span className="mt-1 block text-[10px] text-slate-400">Actor: {evt.actor || 'Technician'} · {formatIssueDate(evt.created_at)}</span>
                  </div>
                ))}
              </div>

              {/* Add Note Form */}
              <form onSubmit={handleAddNote} className="mt-6 rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                <label className="block text-[10px] font-black uppercase tracking-wider text-slate-500">Add Append-Only Site Note</label>
                <textarea
                  rows={2}
                  value={noteText}
                  onChange={(e) => setNoteText(e.target.value)}
                  placeholder="Record arrival, inspection finding, or status update…"
                  className="mt-1.5 w-full rounded-xl border border-slate-200 bg-white p-3 text-xs outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-[#07111f]"
                />
                <div className="mt-2 flex justify-end">
                  <button type="submit" disabled={!noteText.trim()} className="rounded-xl bg-slate-950 px-4 py-2 text-xs font-black text-white hover:bg-slate-800 dark:bg-amber-400 dark:text-slate-950 disabled:opacity-50">
                    Add Note
                  </button>
                </div>
              </form>
            </section>
          )}

          {/* TAB 4: DIAGNOSIS & ACTION */}
          {activeTab === 'diagnosis' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Structured Root Cause & Corrective Action</h3>
              <div className="grid gap-3 sm:grid-cols-2">
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">Diagnosed Root Cause</span>
                  <strong className="mt-1 block text-sm font-black text-slate-900 dark:text-white">
                    {ticket.root_cause_code || 'Awaiting diagnostic completion'}
                  </strong>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">Corrective Action</span>
                  <strong className="mt-1 block text-sm font-black text-slate-900 dark:text-white">
                    {ticket.corrective_action_code || 'Pending field work execution'}
                  </strong>
                </div>
              </div>
            </section>
          )}

          {/* TAB 5: PARTS */}
          {activeTab === 'parts' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">Replaced Components & Traceability</h3>
              {ticket.parts?.length ? (
                <div className="space-y-2">
                  {ticket.parts.map((p, idx) => (
                    <div key={idx} className="flex items-center justify-between rounded-xl border border-slate-200 p-3 dark:border-white/10 dark:bg-[#0b1728]">
                      <div>
                        <strong className="font-mono text-xs">{p.part_no}</strong>
                        <span className="block text-[10px] text-slate-400">SN / Batch: {p.serial_batch || '—'}</span>
                      </div>
                      <span className="rounded bg-emerald-500/10 px-2 py-0.5 text-[9px] font-black text-emerald-600">
                        Qty: {p.qty} ({p.action || 'INSTALLED'})
                      </span>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-400 dark:border-white/10">
                  <Package className="mx-auto h-8 w-8 opacity-40 mb-2" />
                  No replacement components recorded for this ticket.
                </div>
              )}
            </section>
          )}

          {/* TAB 6: LINKED INCIDENTS (M:N) */}
          {activeTab === 'incidents' && (
            <section className="space-y-4">
              <div>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Cross-Module Linked Incidents (Diagram 2: M:N)
                </h3>
                <p className="text-[11px] text-slate-400">Source problem cases that prompted this work package</p>
              </div>

              {ticket.incident_ids?.length ? (
                <div className="space-y-3">
                  {ticket.incident_ids.map((incId) => (
                    <div key={incId} className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]">
                      <div className="flex items-center gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-rose-500/10 text-rose-500">
                          <ShieldAlert className="h-5 w-5" />
                        </span>
                        <div>
                          <strong className="font-mono text-sm">{incId}</strong>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Problem case · Scope: {ticket.scope_type || 'NODE'} · {ticket.parlimen}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleJumpToIncident(incId)}
                        className="flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-200 dark:bg-white/5 dark:text-cyan-300"
                      >
                        View Incident <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-400 dark:border-white/10">
                  No source incidents explicitly linked to this ticket.
                </div>
              )}
            </section>
          )}
        </div>

        {/* Footer Lifecycle Buttons (Diagram 4) */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div className="text-xs text-slate-500 font-medium">
            {isTodo && 'Ticket is waiting in backlog (TO-DO).'}
            {isInProgress && 'Work is actively in progress on site.'}
            {isOnHold && 'Work is temporarily paused (ON_HOLD).'}
            {isResolved && 'Work completed & resolved. Verification notified.'}
          </div>

          <div className="flex items-center gap-2">
            {isTodo && (
              <button
                type="button"
                disabled={isWorking}
                onClick={handleStartWork}
                className="flex h-10 items-center gap-2 rounded-xl bg-cyan-500 px-5 text-xs font-black text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                Start Work (IN_PROGRESS)
              </button>
            )}

            {isInProgress && (
              <>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setShowHoldModal(true)}
                  className="flex h-10 items-center gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-4 text-xs font-black text-amber-700 dark:text-amber-300 transition hover:bg-amber-500/20 disabled:opacity-50"
                >
                  <PauseCircle className="h-4 w-4" />
                  Put On Hold
                </button>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={() => setShowResolveModal(true)}
                  className="flex h-10 items-center gap-2 rounded-xl bg-emerald-500 px-5 text-xs font-black text-white transition hover:bg-emerald-600 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Complete & Resolve
                </button>
              </>
            )}

            {isOnHold && (
              <button
                type="button"
                disabled={isWorking}
                onClick={handleResumeWork}
                className="flex h-10 items-center gap-2 rounded-xl bg-cyan-500 px-5 text-xs font-black text-slate-950 transition hover:bg-cyan-400 disabled:opacity-50"
              >
                <Play className="h-4 w-4" />
                Resume Work (IN_PROGRESS)
              </button>
            )}
          </div>
        </footer>

        {/* Hold Modal */}
        {showHoldModal && (
          <HoldTicketModal
            ticket={ticket}
            onClose={() => setShowHoldModal(false)}
            onHold={handleConfirmHold}
            isSubmitting={isWorking}
          />
        )}

        {/* Resolve Modal */}
        {showResolveModal && (
          <ResolveTicketModal
            ticket={ticket}
            onClose={() => setShowResolveModal(false)}
            onResolve={handleConfirmResolve}
            isSubmitting={isWorking}
          />
        )}
      </aside>
    </div>
  );
}
