/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronRight,
  Clock3,
  History,
  LightbulbOff,
  MapPin,
  RefreshCw,
  Search,
  ShieldAlert,
  UserRound,
  X,
} from 'lucide-react';
import useNotificationCenterData from '../features/notifications/hooks/useNotificationCenterData';
import {
  buildNotificationHierarchy,
  hierarchyTotals,
} from '../features/notifications/notificationHierarchy';
import useNotifications from '../hooks/useNotifications';
import IncidentHistory from './IncidentHistory';
import { useUiStore } from '../store';
import { acknowledgeAlert, resolveAlert } from '../api/alerts';

const EMPTY_ALERT_FILTERS = { status: '', event_code: '', severity: '', eui64: '' };
const EMPTY_EVENT_FILTERS = {
  event_code: '',
  severity: '',
  state: '',
  eui64: '',
  date_from: '',
  date_to: '',
};

const valueFrom = (...values) => values.find(
  (value) => value !== null && value !== undefined && value !== ''
);

const incidentPayload = (group = {}) => {
  const incident = group.incident && typeof group.incident === 'object' ? group.incident : {};
  const payload = incident.latest_payload && typeof incident.latest_payload === 'object'
    ? incident.latest_payload
    : {};
  return { incident, payload };
};

const incidentStartedAt = (group = {}) => {
  const { incident, payload } = incidentPayload(group);
  return valueFrom(
    incident.first_seen_at,
    incident.current_started_at,
    payload.first_seen_at,
    payload.started_at,
    group.raw?.first_seen_at,
    group.latestAt
  );
};

const formatDate = (value) => {
  if (!value) return 'Not available';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getTime() === 0
    ? 'Not available'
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

const readable = (value, fallback = 'Not recorded') => (
  String(value || '').trim().replace(/_/g, ' ') || fallback
);

const statusFor = (group = {}) => {
  const { incident } = incidentPayload(group);
  const value = String(incident.status || incident.current_status || 'active').toLowerCase();
  if (value === 'acknowledged' || value === 'maintenance') return 'Under maintenance';
  if (value === 'monitoring') return 'Monitoring';
  if (value === 'resolved' || value === 'closed') return 'Resolved';
  return 'Active';
};

const statusClasses = {
  Active: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  'Under maintenance': 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  Monitoring: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
  Resolved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

function SummaryCard({ icon: Icon, label, value, detail, tone }) {
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">{label}</span>
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${tone}`}><Icon className="h-4 w-4" /></span>
      </div>
      <strong className="mt-2 block text-3xl font-black text-slate-950 dark:text-white">{value}</strong>
      <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{detail}</p>
    </article>
  );
}

function DetailValue({ label, children }) {
  return (
    <div className="rounded-xl border border-slate-200 bg-slate-50 p-3 dark:border-white/10 dark:bg-white/[0.025]">
      <span className="text-[9px] font-black uppercase tracking-[0.14em] text-slate-400">{label}</span>
      <strong className="mt-1 block text-xs text-slate-900 dark:text-white">{children}</strong>
    </div>
  );
}

function TimelineStep({ complete, label, detail, last }) {
  return (
    <div className="relative flex gap-3">
      {!last && <span className="absolute left-[13px] top-7 h-[calc(100%-10px)] w-px bg-slate-200 dark:bg-white/10" />}
      <span className={`relative z-10 mt-0.5 grid h-7 w-7 shrink-0 place-items-center rounded-full ${complete ? 'bg-emerald-500 text-white' : 'bg-slate-200 text-slate-500 dark:bg-white/10 dark:text-slate-400'}`}>
        {complete ? <CheckCircle2 className="h-3.5 w-3.5" /> : <Clock3 className="h-3.5 w-3.5" />}
      </span>
      <div className={`min-w-0 flex-1 ${last ? '' : 'pb-5'}`}>
        <strong className="block text-xs text-slate-900 dark:text-white">{label}</strong>
        <span className="mt-0.5 block text-[10px] font-semibold text-slate-500 dark:text-slate-400">{detail}</span>
      </div>
    </div>
  );
}

function IncidentDrawer({ group, onClose, onRefresh }) {
  const { setPage, setMapFocus, addToast } = useUiStore();
  const [submitting, setSubmitting] = useState(false);

  if (!group) return null;
  const { incident, payload } = incidentPayload(group);
  const incidentId = incident.id || incident.alert_key;
  const startedAt = incidentStartedAt(group);
  const status = statusFor(group);
  const owner = valueFrom(
    incident.assignee_name,
    incident.assignee,
    incident.owner,
    payload.assignee_name,
    payload.owner
  );
  const rootCause = valueFrom(
    incident.root_cause,
    payload.root_cause,
    payload.cause,
    group.raw?.root_cause
  );
  const resolution = valueFrom(
    incident.resolution_type,
    incident.resolution,
    payload.resolution_type,
    payload.resolution
  );
  const acknowledgedAt = valueFrom(incident.acknowledged_at, payload.acknowledged_at);
  const maintenanceAt = valueFrom(
    incident.dispatched_at,
    incident.maintenance_started_at,
    payload.dispatched_at
  );
  const restoredAt = valueFrom(incident.resolved_at, payload.restored_at, payload.resolved_at);

  const handleJumpToMap = () => {
    setMapFocus({
      kind: 'blackout_group',
      groupId: group.name,
      lanternIds: group.lanterns.map((l) => l.id),
    });
    setPage('map');
    onClose();
  };

  const handleAction = async (action) => {
    if (!incidentId || submitting) return;
    setSubmitting(true);
    try {
      if (action === 'acknowledge') {
        await acknowledgeAlert(incidentId, { note: 'Acknowledged from Incident Module' });
        addToast('Incident acknowledged successfully', 'success');
      } else if (action === 'resolve') {
        await resolveAlert(incidentId, { resolution: 'Resolved from Incident Module' });
        addToast('Incident resolved successfully', 'success');
      }
      if (onRefresh) onRefresh();
      onClose();
    } catch (err) {
      addToast(err?.body?.error || err.message || `Failed to ${action} incident`, 'error');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-[120] bg-slate-950/70 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <aside className="absolute right-0 top-0 flex h-full w-full max-w-2xl flex-col border-l border-slate-200 bg-white text-slate-900 shadow-2xl dark:border-white/10 dark:bg-[#0b1728] dark:text-white">
        <header className="flex items-start justify-between gap-4 border-b border-slate-200 p-5 dark:border-white/10">
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <ShieldAlert className="h-5 w-5 text-rose-500" />
              <h2 className="truncate text-lg font-black">{group.name}</h2>
              <span className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusClasses[status]}`}>{status}</span>
            </div>
            <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">{group.parliament}{group.jalan ? ` · ${group.jalan}` : ''}</p>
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
            <button type="button" onClick={onClose} aria-label="Close incident details" className="grid h-9 w-9 shrink-0 place-items-center rounded-xl bg-slate-100 text-slate-500 transition hover:bg-slate-200 dark:bg-white/5 dark:text-slate-400 dark:hover:bg-white/10">
              <X className="h-4 w-4" />
            </button>
          </div>
        </header>

        <div className="custom-scrollbar flex-1 space-y-6 overflow-y-auto p-5">
          <section>
            <h3 className="text-sm font-black">Impact summary</h3>
            <p className="mt-1 text-xs leading-5 text-slate-500 dark:text-slate-400">
              {group.affected} of {group.total || group.affected} lanterns are affected in this group. The incident has been active for {formatDuration(startedAt)}.
            </p>
            <div className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-4">
              <DetailValue label="Affected">{group.affected}/{group.total || '—'}</DetailValue>
              <DetailValue label="Critical">{group.criticalCount || 0}</DetailValue>
              <DetailValue label="Started">{formatDate(startedAt)}</DetailValue>
              <DetailValue label="Owner">{owner || 'Unassigned'}</DetailValue>
            </div>
          </section>

          <section>
            <h3 className="text-sm font-black">Response timeline</h3>
            <div className="mt-3">
              <TimelineStep complete label="Detected" detail={formatDate(startedAt)} />
              <TimelineStep complete={Boolean(acknowledgedAt || status !== 'Active')} label="Acknowledged" detail={acknowledgedAt ? formatDate(acknowledgedAt) : 'Awaiting operator acknowledgement'} />
              <TimelineStep complete={Boolean(maintenanceAt || ['Under maintenance', 'Monitoring', 'Resolved'].includes(status))} label="Maintenance response" detail={maintenanceAt ? formatDate(maintenanceAt) : 'No dispatch time recorded'} />
              <TimelineStep complete={Boolean(restoredAt || status === 'Resolved')} label="Restoration verified" detail={restoredAt ? formatDate(restoredAt) : 'Telemetry restoration not yet confirmed'} last />
            </div>
          </section>

          <section>
            <div className="flex items-center justify-between gap-3">
              <h3 className="text-sm font-black">Affected lanterns</h3>
              <span className="text-[10px] font-semibold text-slate-400">{group.lanterns.length ? `${group.lanterns.length} device records` : 'Aggregate data only'}</span>
            </div>
            <div className="mt-3 space-y-2">
              {group.lanterns.slice(0, 50).map((lantern) => (
                <div key={`${lantern.id}:${lantern.eui64}`} className="flex items-center gap-3 rounded-xl border border-slate-200 p-3 dark:border-white/10 dark:bg-white/[0.025]">
                  <span className={`grid h-9 w-9 shrink-0 place-items-center rounded-lg ${lantern.level === 'critical' ? 'bg-rose-500/10 text-rose-500' : 'bg-amber-500/10 text-amber-500'}`}>
                    <LightbulbOff className="h-4 w-4" />
                  </span>
                  <div className="min-w-0 flex-1">
                    <strong className="block truncate text-xs">{lantern.id}</strong>
                    <span className="mt-0.5 block truncate text-[10px] text-slate-500 dark:text-slate-400">{readable(lantern.reason)} · Last signal {formatDate(lantern.lastSeenAt)}</span>
                  </div>
                  <span className="shrink-0 text-[9px] font-black uppercase text-slate-400">{lantern.label}</span>
                </div>
              ))}
              {!group.lanterns.length && (
                <div className="rounded-xl border border-dashed border-slate-300 p-4 text-xs leading-5 text-slate-500 dark:border-white/10 dark:text-slate-400">
                  The live feed currently reports the group impact without individual lantern records. Device identity should be confirmed before dispatch and closure.
                </div>
              )}
            </div>
          </section>

          <section>
            <h3 className="text-sm font-black">Cause and resolution</h3>
            <div className="mt-3 grid gap-2 sm:grid-cols-2">
              <DetailValue label="Root cause">{readable(rootCause)}</DetailValue>
              <DetailValue label="Resolution">{readable(resolution)}</DetailValue>
            </div>
            {!rootCause && (
              <p className="mt-2 flex items-start gap-2 rounded-xl bg-amber-500/10 p-3 text-[11px] leading-5 text-amber-700 dark:text-amber-300">
                <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
                Record the cause and resolution method before this incident is finally closed.
              </p>
            )}
          </section>
        </div>

        {incidentId && status !== 'Resolved' && (
          <footer className="flex shrink-0 items-center justify-end gap-3 border-t border-slate-200 p-5 dark:border-white/10">
            {status === 'Active' && (
              <button
                type="button"
                disabled={submitting}
                onClick={() => handleAction('acknowledge')}
                className="flex h-10 items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-6 text-xs font-black text-slate-900 transition hover:bg-slate-50 disabled:opacity-50 dark:border-white/10 dark:bg-[#0b1728] dark:text-white dark:hover:bg-white/5"
              >
                Acknowledge
              </button>
            )}
            <button
              type="button"
              disabled={submitting}
              onClick={() => handleAction('resolve')}
              className="flex h-10 items-center justify-center gap-2 rounded-xl bg-emerald-500 px-6 text-xs font-black text-white transition hover:bg-emerald-600 disabled:opacity-50"
            >
              {submitting && <RefreshCw className="h-4 w-4 animate-spin" />}
              Mark as Resolved
            </button>
          </footer>
        )}
      </aside>
    </div>
  );
}

export default function IncidentModule() {
  const snapshot = useNotifications();
  const [view, setView] = useState('active');
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [selected, setSelected] = useState(null);
  const {
    error: requestError,
    loading,
    operationalOverview,
    refresh,
  } = useNotificationCenterData({
    alertFilters: EMPTY_ALERT_FILTERS,
    eventFilters: EMPTY_EVENT_FILTERS,
    loadOperationalOverview: view === 'active',
  });
  const hierarchy = useMemo(
    () => buildNotificationHierarchy(
      operationalOverview || snapshot.operationalOverview,
      snapshot.activeAlerts,
      snapshot.blackoutIncidents
    ),
    [
      operationalOverview,
      snapshot.activeAlerts,
      snapshot.blackoutIncidents,
      snapshot.operationalOverview,
    ]
  );
  const totals = useMemo(() => hierarchyTotals(hierarchy), [hierarchy]);
  const incidents = useMemo(
    () => hierarchy.flatMap((parliament) => parliament.groups.map((group) => ({
      ...group,
      parliament: parliament.name,
    }))),
    [hierarchy]
  );
  const visibleIncidents = useMemo(() => {
    const normalizedQuery = query.trim().toLowerCase();
    return incidents.filter((incident) => {
      const matchesQuery = !normalizedQuery || `${incident.name} ${incident.parliament} ${incident.jalan || ''}`.toLowerCase().includes(normalizedQuery);
      const matchesStatus = statusFilter === 'all' || statusFor(incident) === statusFilter;
      return matchesQuery && matchesStatus;
    });
  }, [incidents, query, statusFilter]);
  const longestIncident = incidents.reduce((longest, incident) => {
    const startedAt = incidentStartedAt(incident);
    return durationMinutes(startedAt) > durationMinutes(longest) ? startedAt : longest;
  }, null);
  const recurringCount = (snapshot.blackoutIncidents || []).filter((incident) => (
    Number(incident.episodes_7d || incident.latest_payload?.episodes_7d || 0) > 1
  )).length;
  const error = requestError?.body?.error || requestError?.message || snapshot.error || '';

  useEffect(() => {
    const title = totals.groups > 0 ? `(${totals.groups}) Incidents - KL Light Vision` : 'Incidents - KL Light Vision';
    if (document.title !== title) {
      document.title = title;
    }
  }, [totals.groups]);

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1680px] space-y-5">
        <header className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="pointer-events-none absolute -right-10 -top-20 h-52 w-52 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20"><ShieldAlert className="h-6 w-6" /></span>
              <div>
                <div className="flex flex-wrap items-center gap-2">
                  <h1 className="text-2xl font-black">Incidents</h1>
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] font-black uppercase text-emerald-600 dark:text-emerald-300"><span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />Live</span>
                </div>
                <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">Current lighting service impact, response progress, and restoration status.</p>
              </div>
            </div>
            <button type="button" onClick={refresh} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-black text-white transition hover:-translate-y-0.5 dark:bg-amber-400 dark:text-slate-950">
              <RefreshCw className={`h-4 w-4 ${loading || snapshot.loading ? 'animate-spin' : ''}`} />Refresh live data
            </button>
          </div>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <SummaryCard label="Open incidents" value={totals.groups} detail="One case per affected group" icon={ShieldAlert} tone="bg-rose-500/10 text-rose-600 dark:text-rose-300" />
          <SummaryCard label="Affected lanterns" value={totals.critical + totals.lanternFaults + totals.otherFaults} detail="Current confirmed device impact" icon={LightbulbOff} tone="bg-cyan-500/10 text-cyan-600 dark:text-cyan-300" />
          <SummaryCard label="Longest active" value={formatDuration(longestIncident)} detail="Oldest incident requiring attention" icon={Clock3} tone="bg-amber-500/10 text-amber-700 dark:text-amber-300" />
          <SummaryCard label="Recurring incidents" value={recurringCount} detail="Repeated within the last 7 days" icon={History} tone="bg-violet-500/10 text-violet-600 dark:text-violet-300" />
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex w-fit rounded-xl bg-slate-100 p-1 dark:bg-black/20">
              <button type="button" onClick={() => setView('active')} className={`rounded-lg px-4 py-2 text-[10px] font-black uppercase tracking-wide transition ${view === 'active' ? 'bg-white text-slate-950 shadow-sm dark:bg-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>Active incidents</button>
              <button type="button" onClick={() => setView('history')} className={`rounded-lg px-4 py-2 text-[10px] font-black uppercase tracking-wide transition ${view === 'history' ? 'bg-white text-slate-950 shadow-sm dark:bg-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>Incident history</button>
            </div>
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">Latest signal {formatDate(snapshot.stats?.latest?.createdAt)}</span>
          </div>

          {error && <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-600 dark:text-rose-300">{error}</div>}

          {view === 'history' ? <IncidentHistory /> : (
            <>
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search incident, parliament, road or group" className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-xs font-semibold outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5" />
                </div>
                <select value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#0b1728]">
                  <option value="all">All statuses</option>
                  <option value="Active">Active</option>
                  <option value="Under maintenance">Under maintenance</option>
                  <option value="Monitoring">Monitoring</option>
                </select>
              </div>

              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] border-collapse text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
                    <tr>
                      <th className="p-4">Incident</th>
                      <th className="p-4">Location</th>
                      <th className="p-4">Impact</th>
                      <th className="p-4">Duration</th>
                      <th className="p-4">Status</th>
                      <th className="p-4">Owner</th>
                      <th className="p-4">Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {visibleIncidents.map((incident) => {
                      const { incident: storedIncident, payload } = incidentPayload(incident);
                      const status = statusFor(incident);
                      const owner = valueFrom(storedIncident.assignee_name, storedIncident.assignee, storedIncident.owner, payload.owner);
                      const startedAt = incidentStartedAt(incident);
                      return (
                        <tr key={incident.key} className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]">
                          <td className="p-4">
                            <strong className="block text-sm text-slate-950 dark:text-white">{incident.name}</strong>
                            <span className="mt-1 block text-[10px] font-semibold text-slate-500 dark:text-slate-400">Group lighting outage</span>
                          </td>
                          <td className="p-4">
                            <span className="flex items-start gap-2"><MapPin className="mt-0.5 h-3.5 w-3.5 shrink-0 text-cyan-500" /><span><strong className="block">{incident.parliament}</strong><small className="mt-0.5 block text-[10px] text-slate-500 dark:text-slate-400">{incident.jalan || 'Road not recorded'}</small></span></span>
                          </td>
                          <td className="p-4">
                            <strong className="text-base">{incident.affected}<span className="text-xs text-slate-400">/{incident.total || '—'}</span></strong>
                            <span className="mt-1 block text-[10px] text-slate-500 dark:text-slate-400">{incident.criticalCount || 0} critical faults</span>
                          </td>
                          <td className="p-4">
                            <strong>{formatDuration(startedAt)}</strong>
                            <span className="mt-1 block text-[10px] text-slate-500 dark:text-slate-400">Since {formatDate(startedAt)}</span>
                          </td>
                          <td className="p-4"><span className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusClasses[status]}`}>{status}</span></td>
                          <td className="p-4"><span className="flex items-center gap-1.5 text-[10px] font-semibold text-slate-600 dark:text-slate-300"><UserRound className="h-3.5 w-3.5" />{owner || 'Unassigned'}</span></td>
                          <td className="p-4">
                            <button type="button" onClick={() => setSelected(incident)} className="flex items-center gap-1 rounded-lg bg-slate-100 px-3 py-2 text-[10px] font-black text-slate-700 transition hover:bg-slate-200 dark:bg-white/5 dark:text-cyan-300 dark:hover:bg-white/10">View incident <ChevronRight className="h-3.5 w-3.5" /></button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!loading && !visibleIncidents.length && (
                  <div className="grid min-h-[260px] place-items-center p-8 text-center">
                    <div>
                      <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                      <h3 className="mt-3 text-sm font-black">No matching active incidents</h3>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">The network has no confirmed group outage matching this view.</p>
                    </div>
                  </div>
                )}
              </div>
              {(loading || snapshot.loading) && <div className="flex items-center justify-center gap-2 border-t border-slate-200 p-4 text-xs font-semibold text-slate-500 dark:border-white/10 dark:text-slate-400"><RefreshCw className="h-4 w-4 animate-spin" />Updating incident data…</div>}
            </>
          )}
        </section>

        <p className="px-1 text-[10px] font-semibold leading-5 text-slate-500 dark:text-slate-400">
          An incident represents one managed service disruption. Repeated telemetry remains supporting evidence and does not create duplicate incident rows.
        </p>
      </div>

      {selected && <IncidentDrawer group={selected} onClose={() => setSelected(null)} onRefresh={refresh} />}
    </div>
  );
}
