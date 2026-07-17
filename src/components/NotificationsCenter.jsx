/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bell,
  CheckCircle2,
  ChevronRight,
  Clock3,
  Eye,
  RefreshCw,
  Search,
  ShieldAlert,
  TicketPlus,
  X,
} from 'lucide-react';
import useNotificationCenterData from '../features/notifications/hooks/useNotificationCenterData';
import useNotifications from '../hooks/useNotifications';
import { useUiStore } from '../store';

const INITIAL_ALERT_FILTERS = { status: '', event_code: '', severity: '', eui64: '' };
const INITIAL_EVENT_FILTERS = { event_code: '', severity: '', state: '', eui64: '', date_from: '', date_to: '' };

const severityClass = {
  critical: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  info: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-300',
};

const statusClass = {
  active: 'border-rose-500/30 bg-rose-500/10 text-rose-300',
  acknowledged: 'border-amber-500/30 bg-amber-500/10 text-amber-300',
  resolved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300',
};

const formatDate = (value) => {
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-MY', { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
};

const targetId = (item = {}) => {
  const target = item.target && typeof item.target === 'object' ? item.target : {};
  if (item.group_id || target.group_id) return `Group ${item.group_id || target.group_id}`;
  if (item.lantern_id || target.lantern_id) return `Lantern ${item.lantern_id || target.lantern_id}`;
  if (item.eui64 || item.ftd_eui64 || target.eui64) return item.eui64 || item.ftd_eui64 || target.eui64;
  if (item.node_id || target.node_id) return `Node ${item.node_id || target.node_id}`;
  if (item.otbr_id || item.parent_otbr_id || target.otbr_id) return `OTBR ${item.otbr_id || item.parent_otbr_id || target.otbr_id}`;
  return 'System';
};

function FilterField({ children, label }) {
  return (
    <label className="min-w-[130px] flex-1 text-[9px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
      {label}
      {children}
    </label>
  );
}

export default function NotificationsCenter() {
  const { setPage } = useUiStore();
  const snapshot = useNotifications();
  const [view, setView] = useState('alerts');
  const [alertFilters, setAlertFilters] = useState(INITIAL_ALERT_FILTERS);
  const [eventFilters, setEventFilters] = useState(INITIAL_EVENT_FILTERS);
  const [appliedAlertFilters, setAppliedAlertFilters] = useState(INITIAL_ALERT_FILTERS);
  const [appliedEventFilters, setAppliedEventFilters] = useState(INITIAL_EVENT_FILTERS);
  const [message, setMessage] = useState('');
  const [createdIssue, setCreatedIssue] = useState(null);
  const [details, setDetails] = useState(null);
  const {
    actionMutation,
    alerts,
    error: requestError,
    events,
    loading,
    refresh,
  } = useNotificationCenterData({
    alertFilters: appliedAlertFilters,
    eventFilters: appliedEventFilters,
  });
  const error = requestError?.body?.error || requestError?.message || '';
  const working = actionMutation.isPending
    ? `${actionMutation.variables?.action}:${actionMutation.variables?.alert?.id}`
    : '';

  const handleAction = async (action, alert) => {
    try {
      const result = await actionMutation.mutateAsync({ action, alert });
      if (action === 'issue') {
        const issue = result?.issue || result?.data || result;
        setCreatedIssue(issue && typeof issue === 'object' ? issue : {});
        setMessage(result?.created
          ? 'Maintenance issue created.'
          : 'A maintenance issue already exists for this alert.');
      }
    } catch {
      // Mutation errors are exposed by the query hook.
    }
  };

  const applyFilters = () => {
    setMessage('');
    setCreatedIssue(null);
    setAppliedAlertFilters({ ...alertFilters });
    setAppliedEventFilters({ ...eventFilters });
  };

  const handleRefresh = () => {
    setMessage('');
    setCreatedIssue(null);
    refresh();
  };

  const latestLabel = useMemo(
    () => snapshot.stats.latest ? `${snapshot.stats.latest.title} · ${formatDate(snapshot.stats.latest.createdAt)}` : 'No live item',
    [snapshot.stats.latest]
  );

  const inputClass = 'mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold normal-case tracking-normal text-slate-900 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5 dark:text-white';

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1680px] space-y-5">
        <header className="flex flex-col gap-4 rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728] lg:flex-row lg:items-center lg:justify-between">
          <div className="flex items-center gap-4">
            <span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20">
              <Bell className="h-6 w-6" />
            </span>
            <div>
              <h1 className="text-2xl font-black">Notifications Center</h1>
              <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">Actionable device alerts and immutable event history.</p>
            </div>
          </div>
          <button type="button" onClick={handleRefresh} className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-black text-white transition hover:-translate-y-0.5 dark:bg-amber-400 dark:text-slate-950">
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
            Refresh
          </button>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          {[
            ['Unread Active', snapshot.stats.unreadAlerts, Bell, 'text-cyan-500'],
            ['Active Alerts', snapshot.stats.alerts, AlertTriangle, 'text-amber-500'],
            ['Critical', snapshot.stats.critical, ShieldAlert, 'text-rose-500'],
            ['Events Loaded', events.length, Clock3, 'text-violet-500'],
          ].map(([label, value, Icon, color]) => (
            <div key={label} className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
              <div className="flex items-center justify-between">
                <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">{label}</span>
                <Icon className={`h-4 w-4 ${color}`} />
              </div>
              <div className="mt-2 text-3xl font-black">{value}</div>
            </div>
          ))}
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-black/20">
              {['alerts', 'events'].map((tab) => (
                <button key={tab} type="button" onClick={() => setView(tab)} className={`rounded-lg px-5 py-2 text-xs font-black uppercase tracking-wide transition ${view === tab ? 'bg-white text-slate-950 shadow-sm dark:bg-amber-400' : 'text-slate-500 dark:text-slate-400'}`}>
                  {tab}
                </button>
              ))}
            </div>
            <div className="truncate text-xs font-semibold text-slate-500 dark:text-slate-400">Latest: {latestLabel}</div>
          </div>

          {error && <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-600 dark:text-rose-300">{error}</div>}
          {message && (
            <div className="flex items-center justify-between gap-3 border-b border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              <span>{message}{createdIssue?.issue_number ? ` ${createdIssue.issue_number}` : ''}</span>
              {createdIssue && (
                <button type="button" onClick={() => setPage('groups')} className="shrink-0 rounded-lg bg-emerald-500 px-3 py-2 text-[10px] font-black uppercase text-white">
                  Open Maintenance
                </button>
              )}
            </div>
          )}

          {view === 'alerts' ? (
            <>
              <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-white/10">
                <FilterField label="Status">
                  <select value={alertFilters.status} onChange={(event) => setAlertFilters((current) => ({ ...current, status: event.target.value }))} className={inputClass}>
                    <option value="">Open (Active + Acknowledged)</option><option value="active">Active</option><option value="acknowledged">Acknowledged</option><option value="resolved">Resolved</option><option value="all">All</option>
                  </select>
                </FilterField>
                <FilterField label="Event code"><input value={alertFilters.event_code} onChange={(event) => setAlertFilters((current) => ({ ...current, event_code: event.target.value }))} className={inputClass} placeholder="T2" /></FilterField>
                <FilterField label="Severity">
                  <select value={alertFilters.severity} onChange={(event) => setAlertFilters((current) => ({ ...current, severity: event.target.value }))} className={inputClass}>
                    <option value="">All</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option>
                  </select>
                </FilterField>
                <FilterField label="EUI64"><input value={alertFilters.eui64} onChange={(event) => setAlertFilters((current) => ({ ...current, eui64: event.target.value }))} className={inputClass} placeholder="Device EUI64" /></FilterField>
                <button type="button" onClick={applyFilters} className="mt-auto flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-black text-slate-950"><Search className="h-3.5 w-3.5" />Apply</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1120px] border-collapse text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
                    <tr><th className="p-3">Alert</th><th className="p-3">Target</th><th className="p-3">Severity / Status</th><th className="p-3">Last Seen</th><th className="p-3">Count</th><th className="p-3">Actions</th></tr>
                  </thead>
                  <tbody>
                    {alerts.map((alert) => (
                      <tr key={alert.id || alert.alert_key} className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]">
                        <td className="p-3">
                          <strong className="block text-sm">{alert.event_name || alert.title || alert.type || 'Alert'}</strong>
                          <span className="mt-1 block text-[11px] font-semibold text-sky-600 dark:text-sky-300">{alert.event_code || alert.alert_key || 'general'}</span>
                        </td>
                        <td className="p-3 font-mono text-[11px]">{targetId(alert)}</td>
                        <td className="p-3">
                          <div className="flex flex-col items-start gap-1.5">
                            <span className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${severityClass[alert.severity] || severityClass.info}`}>{alert.severity || 'info'}</span>
                            <span className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusClass[alert.status] || statusClass.active}`}>{alert.status || 'active'}</span>
                          </div>
                        </td>
                        <td className="p-3">{formatDate(alert.last_seen_at || alert.updatedAt || alert.createdAt)}</td>
                        <td className="p-3 font-black">{alert.count ?? '—'}</td>
                        <td className="p-3">
                          <div className="flex gap-1.5">
                            <button type="button" title="Acknowledge alert" aria-label="Acknowledge alert" disabled={alert.status !== 'active' || working === `ack:${alert.id}`} onClick={() => handleAction('ack', alert)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-amber-400 hover:text-amber-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"><CheckCircle2 className="h-4 w-4" /></button>
                            <button type="button" title="Resolve alert" aria-label="Resolve alert" disabled={alert.status === 'resolved' || working === `resolve:${alert.id}`} onClick={() => handleAction('resolve', alert)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-emerald-400 hover:text-emerald-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"><CheckCircle2 className="h-4 w-4" /></button>
                            <button type="button" title="Create maintenance issue" aria-label="Create maintenance issue" disabled={working === `issue:${alert.id}`} onClick={() => handleAction('issue', alert)} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-cyan-400 hover:text-cyan-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"><TicketPlus className="h-4 w-4" /></button>
                            <button type="button" title="View alert details" aria-label="View alert details" onClick={() => setDetails({ kind: 'Alert', item: alert })} className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white text-slate-700 shadow-sm transition hover:border-violet-400 hover:text-violet-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-300"><Eye className="h-4 w-4" /></button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!loading && !alerts.length && <div className="p-10 text-center text-sm font-semibold text-slate-500">No matching alerts.</div>}
              </div>
            </>
          ) : (
            <>
              <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-white/10">
                <FilterField label="Event code"><input value={eventFilters.event_code} onChange={(event) => setEventFilters((current) => ({ ...current, event_code: event.target.value }))} className={inputClass} placeholder="T2" /></FilterField>
                <FilterField label="Severity">
                  <select value={eventFilters.severity} onChange={(event) => setEventFilters((current) => ({ ...current, severity: event.target.value }))} className={inputClass}><option value="">All</option><option value="critical">Critical</option><option value="warning">Warning</option><option value="info">Info</option></select>
                </FilterField>
                <FilterField label="State">
                  <select value={eventFilters.state} onChange={(event) => setEventFilters((current) => ({ ...current, state: event.target.value }))} className={inputClass}><option value="">All</option><option value="active">Active</option><option value="cleared">Cleared</option></select>
                </FilterField>
                <FilterField label="EUI64"><input value={eventFilters.eui64} onChange={(event) => setEventFilters((current) => ({ ...current, eui64: event.target.value }))} className={inputClass} /></FilterField>
                <FilterField label="From"><input type="date" value={eventFilters.date_from} onChange={(event) => setEventFilters((current) => ({ ...current, date_from: event.target.value }))} className={inputClass} /></FilterField>
                <FilterField label="To"><input type="date" value={eventFilters.date_to} onChange={(event) => setEventFilters((current) => ({ ...current, date_to: event.target.value }))} className={inputClass} /></FilterField>
                <button type="button" onClick={applyFilters} className="mt-auto flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-black text-slate-950"><Search className="h-3.5 w-3.5" />Apply</button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1280px] border-collapse text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
                    <tr><th className="p-3">Time</th><th className="p-3">Event</th><th className="p-3">Severity</th><th className="p-3">State</th><th className="p-3">Device EUI64</th><th className="p-3">OTBR</th><th className="p-3">Tilt</th><th className="p-3">Roll</th><th className="p-3">Pitch</th><th className="p-3">Mag</th><th className="p-3">Source</th><th className="p-3">Details</th></tr>
                  </thead>
                  <tbody>
                    {events.map((event) => (
                      <tr key={event.id || `${event.event_code}-${event.createdAt}`} className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]">
                        <td className="p-3">{formatDate(event.createdAt || event.created_at)}</td>
                        <td className="p-3"><strong className="block">{event.event_code || '—'}</strong><span className="text-slate-500">{event.event_name || event.title || '—'}</span></td>
                        <td className="p-3"><span className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${severityClass[event.severity] || severityClass.info}`}>{event.severity || 'info'}</span></td>
                        <td className="p-3">{event.state || '—'}</td><td className="p-3 font-mono text-[11px]">{targetId(event)}</td><td className="p-3">{event.otbr_id || event.parent_otbr_id || event.target?.otbr_id || '—'}</td>
                        <td className="p-3">{event.tilt_angle_deg ?? '—'}</td><td className="p-3">{event.roll_deg ?? '—'}</td><td className="p-3">{event.pitch_deg ?? '—'}</td><td className="p-3">{event.mag_mg ?? '—'}</td><td className="p-3">{event.source || event.topic || '—'}</td>
                        <td className="p-3"><button type="button" onClick={() => setDetails({ kind: 'Event', item: event })} className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-2 font-black text-slate-600 dark:bg-white/5 dark:text-slate-300">View <ChevronRight className="h-3.5 w-3.5" /></button></td>
                      </tr>
                    ))}
                  </tbody>
                </table>
                {!loading && !events.length && <div className="p-10 text-center text-sm font-semibold text-slate-500">No matching events.</div>}
              </div>
            </>
          )}
          {loading && <div className="flex items-center justify-center gap-2 border-t border-slate-200 p-4 text-xs font-bold text-slate-500 dark:border-white/10"><RefreshCw className="h-4 w-4 animate-spin" />Loading notifications…</div>}
        </section>
      </div>

      {details && (
        <div className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm" onMouseDown={(event) => event.target === event.currentTarget && setDetails(null)}>
          <section className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0b1728] text-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-3"><CheckCircle2 className="h-5 w-5 text-cyan-400" /><strong>{details.kind} {details.item.id}</strong></div>
              <button type="button" onClick={() => setDetails(null)} className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-slate-400 hover:text-white"><X className="h-4 w-4" /></button>
            </header>
            <pre className="custom-scrollbar overflow-auto p-5 text-xs leading-6 text-slate-300">{JSON.stringify(details.item.latest_payload || details.item.payload || details.item.raw || details.item, null, 2)}</pre>
          </section>
        </div>
      )}
    </div>
  );
}
