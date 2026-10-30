/* eslint-disable react/prop-types */
import { useState } from 'react';
import {
  AlertOctagon,
  CheckCircle2,
  Clock,
  ExternalLink,
  History,
  Layers,
  LightbulbOff,
  MapPin,
  RefreshCw,
  RotateCcw,
  ShieldAlert,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { useUiStore } from '../../../store';
import {
  INCIDENT_STATUS,
  INCIDENT_STATUS_COLORS,
  TECHNICAL_STATE_COLORS,
  MAINTENANCE_STATUS_COLORS,
  SLA_STATUS_COLORS,
  formatIncidentStatus,
  formatResolutionSource,
} from '../incidentConstants';
import RequestMaintenanceModal from './RequestMaintenanceModal';

const formatDate = (value) => {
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

const durationString = (start, end = Date.now()) => {
  if (!start) return '—';
  const startMs = new Date(start).getTime();
  const endMs = new Date(end).getTime();
  if (!Number.isFinite(startMs) || startMs === 0) return '—';
  const minutes = Math.max(1, Math.round((endMs - startMs) / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remainingMinutes = minutes % 60;
  if (hours < 24) return `${hours}h ${remainingMinutes}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

const timelineSourceColors = {
  ENGINE: 'bg-cyan-500 text-slate-950',
  SYSTEM: 'bg-slate-700 text-white dark:bg-slate-600',
  OPERATOR: 'bg-amber-500 text-slate-950',
  INTEGRATION: 'bg-violet-500 text-white',
};

export default function IncidentDetailDrawer({
  incident,
  onClose,
  onAcknowledge,
  onRequestMaintenance,
  onStartMonitoring,
  onResolve,
  onForceResolve,
  onCloseIncident,
  isWorking,
}) {
  const { setPage, setMapFocus, addToast } = useUiStore();
  const [activeTab, setActiveTab] = useState('overview');
  const [showMaintenanceModal, setShowMaintenanceModal] = useState(false);
  const [showOverrideModal, setShowOverrideModal] = useState(false);
  const [overrideReason, setOverrideReason] = useState('');
  const [resolutionSource, setResolutionSource] = useState('MAINTENANCE');

  if (!incident) return null;

  const isResolved =
    incident.incident_status === INCIDENT_STATUS.RESOLVED ||
    incident.incident_status === INCIDENT_STATUS.CLOSED;
  const isMonitoring = incident.incident_status === INCIDENT_STATUS.MONITORING;
  const isOpen = incident.incident_status === INCIDENT_STATUS.OPEN;
  const isAcknowledged = incident.incident_status === INCIDENT_STATUS.ACKNOWLEDGED;

  const handleJumpToMap = () => {
    if (incident.scope_type === 'AREA' || incident.scope_type === 'GROUP') {
      setMapFocus({
        kind: 'blackout_group',
        groupId: incident.group_name || incident.group_id,
        parliament: incident.parlimen_name,
        lanternIds: (incident.members || []).map((m) => m.node_id),
      });
    } else {
      const coord = incident.members?.[0]?.coordinates;
      if (coord && coord.length >= 2) {
        setMapFocus({
          latitude: coord[1],
          longitude: coord[0],
          label: incident.scope_id,
          assetId: incident.scope_id,
          title: incident.fault_title,
        });
      }
    }
    setPage('map');
    onClose();
  };

  const handleMaintenanceRequest = async (formData) => {
    try {
      await onRequestMaintenance(formData);
      setShowMaintenanceModal(false);
      addToast('Maintenance ticket requested & linked successfully.', 'success');
    } catch {
      addToast('Failed to request maintenance ticket.', 'error');
    }
  };

  const handleVerifyAndResolve = async () => {
    try {
      await onResolve({
        resolution_source: resolutionSource,
        reason: `Recovery telemetry verified healthy under rule ${incident.primary_rule_id}.`,
      });
      addToast(
        `Incident marked RESOLVED via ${formatResolutionSource(resolutionSource)}.`,
        'success',
      );
    } catch {
      addToast('Failed to resolve incident.', 'error');
    }
  };

  const handleForceResolve = async () => {
    if (!overrideReason.trim()) {
      addToast('Mandatory override justification required.', 'error');
      return;
    }
    try {
      await onForceResolve({ reason: overrideReason.trim() });
      setShowOverrideModal(false);
      addToast('Incident force-resolved with supervisor audit note.', 'success');
    } catch {
      addToast('Failed to force-resolve incident.', 'error');
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-sm"
      onMouseDown={(e) => e.target === e.currentTarget && onClose()}
    >
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-4xl flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#07111f] dark:text-white animate-in slide-in-from-right duration-200">
        {/* Header */}
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-500" />
              <span className="font-mono text-xs font-bold text-slate-500">
                {incident.incident_id}
              </span>
              <span className="rounded-lg bg-rose-500/10 px-2 py-0.5 text-[10px] font-black uppercase text-rose-600 dark:text-rose-400">
                {incident.severity}
              </span>
              <span
                className={`rounded-full border px-2.5 py-0.5 text-[10px] font-black uppercase ${INCIDENT_STATUS_COLORS[incident.incident_status]?.badge}`}
              >
                {formatIncidentStatus(incident.incident_status)}
              </span>
              <span className="rounded-lg bg-cyan-500/10 px-2 py-0.5 text-[10px] font-black uppercase text-cyan-600 dark:text-cyan-400">
                Scope: {incident.scope_type}
              </span>
            </div>
            <h2 className="mt-1.5 truncate text-xl font-black">
              {incident.fault_title} ({incident.primary_rule_id})
            </h2>
            <p className="mt-0.5 text-xs font-semibold text-slate-500 dark:text-slate-400">
              {incident.parlimen_name} · {incident.group_name || incident.group_id} · Scope ID:{' '}
              {incident.scope_id}
            </p>
          </div>

          <div className="flex shrink-0 items-center gap-2">
            <button
              type="button"
              onClick={handleJumpToMap}
              className="flex h-9 items-center gap-1.5 rounded-xl bg-cyan-500/10 px-3 text-xs font-black text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-300"
            >
              <MapPin className="h-3.5 w-3.5" />
              Show on map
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

        {/* Section Navigation Tabs */}
        <nav className="flex overflow-x-auto border-b border-slate-200 bg-slate-100/60 px-4 dark:border-white/10 dark:bg-black/20">
          {[
            { id: 'overview', label: 'Overview', icon: Layers },
            {
              id: 'members',
              label: `Affected Assets (${incident.members?.length || incident.affected_current})`,
              icon: LightbulbOff,
            },
            { id: 'timeline', label: 'Unified Timeline', icon: Clock },
            { id: 'telemetry', label: 'Telemetry & Evidence', icon: Zap },
            {
              id: 'maintenance',
              label: `Maintenance Links (${incident.maintenance?.ticket_ids?.length || 0})`,
              icon: Wrench,
            },
            { id: 'recurrence', label: 'Recurrence & History', icon: History },
            { id: 'audit', label: 'Audit & Override', icon: AlertOctagon },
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

        {/* Drawer Body Content */}
        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-6">
          {/* TAB 1: OVERVIEW */}
          {activeTab === 'overview' && (
            <div className="space-y-6">
              {/* Separate State Dimensions Matrix (Spec 3.1) */}
              <section>
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Separate State Dimensions (Spec §3.1)
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-4">
                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">
                      Incident Status
                    </span>
                    <strong className="mt-1 block text-sm font-black text-slate-900 dark:text-white">
                      {formatIncidentStatus(incident.incident_status)}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      Problem lifecycle
                    </span>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">
                      Technical State
                    </span>
                    <strong
                      className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-xs font-black ${TECHNICAL_STATE_COLORS[incident.technical_state]}`}
                    >
                      {incident.technical_state}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Telemetry truth</span>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">
                      Maintenance Status
                    </span>
                    <strong
                      className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-[10px] font-black ${MAINTENANCE_STATUS_COLORS[incident.maintenance_status]}`}
                    >
                      {incident.maintenance_status}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">Work execution</span>
                  </div>

                  <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                    <span className="text-[9px] font-black uppercase text-slate-400">
                      SLA Status
                    </span>
                    <strong
                      className={`mt-1 inline-block rounded-md border px-2 py-0.5 text-[10px] font-black ${SLA_STATUS_COLORS[incident.sla_status || 'ON_TRACK']}`}
                    >
                      {incident.sla_status || 'ON_TRACK'}
                    </strong>
                    <span className="mt-0.5 block text-[10px] text-slate-500">
                      Due {formatDate(incident.sla_due_at)}
                    </span>
                  </div>
                </div>
              </section>

              {/* Impact & Duration Summary */}
              <section className="rounded-2xl border border-slate-200 bg-slate-50 p-4 dark:border-white/10 dark:bg-white/[0.02]">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Problem Impact Summary
                </h3>
                <div className="mt-3 grid grid-cols-2 gap-4 sm:grid-cols-4">
                  <div>
                    <span className="text-[10px] font-bold text-slate-400">Current Affected</span>
                    <div className="mt-1 text-2xl font-black text-rose-500">
                      {incident.affected_current}{' '}
                      <span className="text-xs text-slate-400">
                        / {incident.total_members || 1}
                      </span>
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400">Active Duration</span>
                    <div className="mt-1 text-2xl font-black text-slate-900 dark:text-white">
                      {durationString(incident.opened_at || incident.confirmed_at)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400">Confirmed At</span>
                    <div className="mt-1 text-xs font-bold text-slate-700 dark:text-slate-300">
                      {formatDate(incident.confirmed_at)}
                    </div>
                  </div>
                  <div>
                    <span className="text-[10px] font-bold text-slate-400">Acknowledged By</span>
                    <div className="mt-1 text-xs font-bold text-slate-700 dark:text-slate-300">
                      {incident.acknowledged_by || 'Unacknowledged'}
                    </div>
                  </div>
                </div>
              </section>

              {/* Resolution Info if Resolved */}
              {isResolved && (
                <section className="rounded-2xl border border-emerald-500/30 bg-emerald-500/10 p-4">
                  <div className="flex items-center gap-2 text-emerald-700 dark:text-emerald-300">
                    <CheckCircle2 className="h-5 w-5" />
                    <strong className="text-sm font-black">
                      Problem Resolved & Recovery Verified
                    </strong>
                  </div>
                  <div className="mt-2 grid grid-cols-2 gap-3 text-xs text-slate-700 dark:text-slate-300 sm:grid-cols-3">
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-500">
                        Resolved At
                      </span>
                      <div className="font-bold">{formatDate(incident.resolved_at)}</div>
                    </div>
                    <div>
                      <span className="text-[9px] font-black uppercase text-slate-500">
                        Resolution Source
                      </span>
                      <div className="font-bold">
                        {formatResolutionSource(incident.resolution_source)}
                      </div>
                    </div>
                    <div className="col-span-2 sm:col-span-1">
                      <span className="text-[9px] font-black uppercase text-slate-500">
                        Verification Note
                      </span>
                      <div className="font-bold">
                        {incident.resolution_note || 'Telemetry healthy'}
                      </div>
                    </div>
                  </div>
                </section>
              )}
            </div>
          )}

          {/* TAB 2: AFFECTED ASSETS */}
          {activeTab === 'members' && (
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                  Incident Members ({incident.members?.length || 0} Assets)
                </h3>
                <span className="text-[10px] font-semibold text-slate-400">
                  {incident.members?.filter((m) => m.member_state === 'RECOVERED').length || 0}{' '}
                  recovered · {incident.affected_current} affected
                </span>
              </div>

              <div className="overflow-hidden rounded-2xl border border-slate-200 bg-white dark:border-white/10 dark:bg-[#0b1728]">
                <table className="w-full text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] uppercase tracking-wider text-slate-500 dark:bg-black/20">
                    <tr>
                      <th className="p-3">Node / EUI64</th>
                      <th className="p-3">Pole ID</th>
                      <th className="p-3">Fault Rule</th>
                      <th className="p-3">State</th>
                      <th className="p-3">Episodes (30d)</th>
                      <th className="p-3">Joined Time</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-200 dark:divide-white/5">
                    {(incident.members || []).map((member) => (
                      <tr
                        key={member.node_id}
                        className="hover:bg-slate-50 dark:hover:bg-white/[0.02]"
                      >
                        <td className="p-3 font-mono font-bold">
                          {member.node_id}
                          <small className="block text-[9px] font-normal text-slate-400">
                            {member.eui64}
                          </small>
                        </td>
                        <td className="p-3">{member.pole_id || '—'}</td>
                        <td className="p-3">
                          <span className="font-bold text-rose-500">{member.rule_id}</span>
                          <small className="block text-[9px] text-slate-400">
                            {member.fault_code}
                          </small>
                        </td>
                        <td className="p-3">
                          <span
                            className={`rounded-full px-2 py-0.5 text-[9px] font-black ${
                              member.member_state === 'RECOVERED'
                                ? 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                                : 'bg-rose-500/10 text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {member.member_state}
                          </span>
                        </td>
                        <td className="p-3 font-bold">{member.episodes_30d || 1}</td>
                        <td className="p-3 text-slate-500">{formatDate(member.joined_at)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TAB 3: UNIFIED TIMELINE */}
          {activeTab === 'timeline' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Append-Only Incident Timeline (Diagram 3)
              </h3>
              <div className="relative ml-3 border-l-2 border-slate-200 dark:border-slate-800 space-y-6">
                {(incident.timeline || []).map((event, index) => (
                  <div key={event.event_id || index} className="relative pl-6">
                    <span className="absolute -left-[9px] top-1.5 h-4 w-4 rounded-full border-4 border-white bg-cyan-500 dark:border-[#07111f]" />
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-1.5 py-0.5 text-[9px] font-black uppercase ${timelineSourceColors[event.source] || 'bg-slate-500 text-white'}`}
                      >
                        {event.source}
                      </span>
                      <strong className="text-xs font-black text-slate-900 dark:text-white">
                        {event.event}
                      </strong>
                      <span className="text-[10px] font-semibold text-slate-400">
                        · {formatDate(event.time)}
                      </span>
                    </div>
                    {event.notes && (
                      <p className="mt-1 text-xs text-slate-600 dark:text-slate-300">
                        {event.notes}
                      </p>
                    )}
                    <span className="mt-1 block text-[9px] font-bold uppercase text-slate-400">
                      Actor: {event.actor || 'System'}
                    </span>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* TAB 4: TELEMETRY & EVIDENCE */}
          {activeTab === 'telemetry' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Technical Telemetry & Verification Evidence
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">Voltage</span>
                  <strong className="mt-1 block text-lg font-black">
                    {incident.telemetry?.voltage_v ?? '—'} V
                  </strong>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">Current</span>
                  <strong className="mt-1 block text-lg font-black">
                    {incident.telemetry?.current_a ?? '—'} A
                  </strong>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Active Power
                  </span>
                  <strong className="mt-1 block text-lg font-black">
                    {incident.telemetry?.active_power_w ?? '—'} W
                  </strong>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Power Factor
                  </span>
                  <strong className="mt-1 block text-lg font-black">
                    {incident.telemetry?.power_factor ?? '—'}
                  </strong>
                </div>
              </div>

              <div className="rounded-2xl border border-slate-200 bg-slate-50 p-4 text-xs dark:border-white/10 dark:bg-white/[0.02] space-y-2">
                <div className="flex justify-between">
                  <span className="text-slate-500">ZCD Status:</span>
                  <strong className="font-mono">
                    {incident.telemetry?.zcd_status || 'HEALTHY'}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Commanded Control (Lamp / Dim):</span>
                  <strong className="font-mono">
                    {incident.telemetry?.lamp_control ?? 100}% /{' '}
                    {incident.telemetry?.dim_control ?? 100}%
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Engine Rule Version:</span>
                  <strong className="font-mono text-cyan-500">
                    {incident.telemetry?.rule_version || 'SL-ENGINE-V2.4'}
                  </strong>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Sample Reference Time:</span>
                  <strong className="font-mono">
                    {formatDate(incident.telemetry?.sample_time)}
                  </strong>
                </div>
              </div>
            </section>
          )}

          {/* TAB 5: MAINTENANCE LINKS (M:N) */}
          {activeTab === 'maintenance' && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div>
                  <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                    Associative Maintenance Links (Diagram 2: M:N)
                  </h3>
                  <p className="text-[11px] text-slate-400">
                    Cross-module work orders linked to this problem case
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setShowMaintenanceModal(true)}
                  className="flex items-center gap-1.5 rounded-xl bg-cyan-500 px-3 py-2 text-xs font-black text-slate-950 transition hover:bg-cyan-400"
                >
                  <Wrench className="h-3.5 w-3.5" />
                  Request / Link Work
                </button>
              </div>

              {incident.maintenance?.ticket_ids?.length ? (
                <div className="space-y-3">
                  {incident.maintenance.ticket_ids.map((tid) => (
                    <div
                      key={tid}
                      className="flex items-center justify-between rounded-2xl border border-slate-200 bg-white p-4 dark:border-white/10 dark:bg-[#0b1728]"
                    >
                      <div className="flex items-center gap-3">
                        <span className="grid h-10 w-10 place-items-center rounded-xl bg-cyan-500/10 text-cyan-500">
                          <Wrench className="h-5 w-5" />
                        </span>
                        <div>
                          <div className="flex items-center gap-2">
                            <strong className="font-mono text-sm">{tid}</strong>
                            <span
                              className={`rounded-full border px-2 py-0.5 text-[9px] font-black uppercase ${MAINTENANCE_STATUS_COLORS[incident.maintenance.status]}`}
                            >
                              {incident.maintenance.status}
                            </span>
                            <span className="rounded bg-slate-100 px-1.5 py-0.5 text-[9px] font-black dark:bg-white/10">
                              PRIMARY_WORK
                            </span>
                          </div>
                          <p className="mt-0.5 text-xs text-slate-500">
                            Assigned to:{' '}
                            {incident.maintenance.assigned_team_name ||
                              incident.maintenance.assigned_team_id ||
                              'Alpha Crew'}
                          </p>
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPage('groups');
                          onClose();
                        }}
                        className="flex items-center gap-1 rounded-xl bg-slate-100 px-3 py-1.5 text-xs font-black text-slate-700 hover:bg-slate-200 dark:bg-white/5 dark:text-cyan-300"
                      >
                        Open Kanban <ExternalLink className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="rounded-2xl border border-dashed border-slate-300 p-8 text-center text-xs text-slate-500 dark:border-white/10 dark:text-slate-400">
                  <Wrench className="mx-auto h-8 w-8 opacity-40 mb-2" />
                  No maintenance ticket linked yet. Click &quot;Request / Link Work&quot; to create
                  a field task.
                </div>
              )}
            </section>
          )}

          {/* TAB 6: RECURRENCE */}
          {activeTab === 'recurrence' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Recurrence & Reliability Analytics (Spec §8)
              </h3>
              <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Recurrence Index
                  </span>
                  <strong className="mt-1 block text-2xl font-black text-violet-500">
                    {incident.recurrence?.index || 1}
                  </strong>
                  <span className="mt-0.5 block text-[10px] text-slate-500">
                    in {incident.recurrence?.window_days || 30} days window
                  </span>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Total Episode Count
                  </span>
                  <strong className="mt-1 block text-2xl font-black">
                    {incident.recurrence?.episode_count || 1}
                  </strong>
                  <span className="mt-0.5 block text-[10px] text-slate-500">
                    Historical fault episodes
                  </span>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Days Since Last
                  </span>
                  <strong className="mt-1 block text-2xl font-black">
                    {incident.recurrence?.days_since_last ?? '—'}
                  </strong>
                  <span className="mt-0.5 block text-[10px] text-slate-500">
                    Prior incident gap
                  </span>
                </div>
                <div className="rounded-2xl border border-slate-200 bg-white p-3.5 dark:border-white/10 dark:bg-[#0b1728]">
                  <span className="text-[9px] font-black uppercase text-slate-400">
                    Previous Incident
                  </span>
                  <strong className="mt-1 block font-mono text-xs font-bold text-cyan-500">
                    {incident.recurrence?.previous_incident_id || 'None'}
                  </strong>
                  <span className="mt-0.5 block text-[10px] text-slate-500">Linked prior case</span>
                </div>
              </div>
            </section>
          )}

          {/* TAB 7: AUDIT & OVERRIDE */}
          {activeTab === 'audit' && (
            <section className="space-y-4">
              <h3 className="text-xs font-black uppercase tracking-wider text-slate-500">
                Audit & Supervisor Overrides
              </h3>
              <div className="rounded-2xl border border-rose-500/20 bg-rose-500/5 p-4 space-y-3">
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400 font-bold text-xs">
                  <AlertOctagon className="h-4 w-4" />
                  Privileged Force-Resolve (OPERATOR_OVERRIDE)
                </div>
                <p className="text-xs text-slate-500">
                  Force-resolving closes the problem without waiting for automated telemetry
                  recovery. A mandatory audit reason is permanently logged.
                </p>
                <button
                  type="button"
                  onClick={() => setShowOverrideModal(true)}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-700"
                >
                  Force-Resolve Incident
                </button>
              </div>
            </section>
          )}
        </div>

        {/* Footer Actions Flow */}
        <footer className="flex flex-wrap items-center justify-between gap-3 border-t border-slate-200 p-5 dark:border-white/10 bg-slate-50 dark:bg-[#0b1728]">
          <div className="text-xs text-slate-500 font-medium">
            {isOpen && 'Incident is OPEN · Awaiting operator acknowledgement'}
            {isAcknowledged && 'Incident is ACKNOWLEDGED · Field maintenance or recovery ongoing'}
            {isMonitoring &&
              'Incident is in MONITORING · Recovery telemetry verification in progress'}
            {isResolved && 'Incident is RESOLVED · Telemetry healthy'}
          </div>

          <div className="flex items-center gap-3">
            {isOpen && (
              <button
                type="button"
                disabled={isWorking}
                onClick={onAcknowledge}
                className="flex h-10 items-center gap-2 rounded-xl bg-amber-500 px-5 text-xs font-black text-slate-950 transition hover:bg-amber-400 disabled:opacity-50"
              >
                <CheckCircle2 className="h-4 w-4" />
                Acknowledge Incident
              </button>
            )}

            {!isResolved && !isMonitoring && (
              <button
                type="button"
                disabled={isWorking}
                onClick={onStartMonitoring}
                className="flex h-10 items-center gap-2 rounded-xl border border-cyan-500/30 bg-cyan-500/10 px-4 text-xs font-black text-cyan-600 dark:text-cyan-300 transition hover:bg-cyan-500/20 disabled:opacity-50"
              >
                <RotateCcw className="h-4 w-4" />
                Start Recovery Verification
              </button>
            )}

            {isMonitoring && (
              <div className="flex items-center gap-2">
                <select
                  value={resolutionSource}
                  onChange={(e) => setResolutionSource(e.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold dark:border-white/10 dark:bg-[#07111f]"
                >
                  <option value="MAINTENANCE">Source: Field Maintenance</option>
                  <option value="AUTO_RECOVERY">Source: Auto Recovery</option>
                  <option value="UPSTREAM_RESTORATION">Source: Upstream Restoration</option>
                  <option value="CONFIGURATION_CHANGE">Source: Config Change</option>
                </select>
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={handleVerifyAndResolve}
                  className="flex h-10 items-center gap-2 rounded-xl bg-emerald-500 px-5 text-xs font-black text-white transition hover:bg-emerald-600 disabled:opacity-50"
                >
                  {isWorking ? (
                    <RefreshCw className="h-4 w-4 animate-spin" />
                  ) : (
                    <CheckCircle2 className="h-4 w-4" />
                  )}
                  Verify & Resolve
                </button>
              </div>
            )}

            {isResolved &&
              incident.incident_status !== INCIDENT_STATUS.CLOSED &&
              onCloseIncident && (
                <button
                  type="button"
                  disabled={isWorking}
                  onClick={onCloseIncident}
                  className="flex h-10 items-center gap-2 rounded-xl border border-slate-300 dark:border-white/20 px-4 text-xs font-bold text-slate-700 dark:text-slate-200 transition hover:bg-slate-100 dark:hover:bg-white/10 disabled:opacity-50"
                >
                  <CheckCircle2 className="h-4 w-4" />
                  Archive / Close
                </button>
              )}
          </div>
        </footer>

        {/* Modal: Request Maintenance */}
        {showMaintenanceModal && (
          <RequestMaintenanceModal
            incident={incident}
            onClose={() => setShowMaintenanceModal(false)}
            onSubmit={handleMaintenanceRequest}
            isSubmitting={isWorking}
          />
        )}

        {/* Modal: Force Resolve Override */}
        {showOverrideModal && (
          <div
            className="fixed inset-0 z-[150] grid place-items-center bg-slate-950/70 p-4 backdrop-blur-sm"
            onMouseDown={(e) => e.target === e.currentTarget && setShowOverrideModal(false)}
          >
            <div className="w-full max-w-md rounded-3xl border border-slate-200 bg-white p-6 shadow-2xl dark:border-white/10 dark:bg-[#0b1728]">
              <h3 className="text-base font-black text-rose-500">Privileged Force-Resolve</h3>
              <p className="mt-1 text-xs text-slate-500">
                Provide an audit justification for manual resolution.
              </p>
              <textarea
                rows={3}
                value={overrideReason}
                onChange={(e) => setOverrideReason(e.target.value)}
                className="mt-3 w-full rounded-xl border border-slate-200 p-3 text-xs outline-none focus:border-rose-500 dark:border-white/10 dark:bg-[#07111f]"
                placeholder="Reason for manual resolution (e.g., False positive confirmed by site inspection)"
              />
              <div className="mt-4 flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setShowOverrideModal(false)}
                  className="rounded-xl px-4 py-2 text-xs font-bold text-slate-500"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={handleForceResolve}
                  className="rounded-xl bg-rose-600 px-4 py-2 text-xs font-black text-white hover:bg-rose-700"
                >
                  Confirm Override
                </button>
              </div>
            </div>
          </div>
        )}
      </aside>
    </div>
  );
}
