/* eslint-disable react/prop-types */
import { useMemo, useState } from 'react';
import {
  Bell,
  CheckCircle2,
  ChevronRight,
  CircleAlert,
  Clock3,
  Eye,
  Layers3,
  LightbulbOff,
  MapPin,
  Radio,
  RefreshCw,
  Search,
  ShieldAlert,
  TicketPlus,
  X,
  Zap,
} from 'lucide-react';
import useNotificationCenterData from '../features/notifications/hooks/useNotificationCenterData';
import {
  buildNotificationHierarchy,
  hierarchyTotals,
} from '../features/notifications/notificationHierarchy';
import {
  canCreateIncidentTicket,
  isSelmosIndividualAlert,
  maintenanceSignalSeverity,
} from '../features/notifications/notificationPolicy';
import useNotifications from '../hooks/useNotifications';
import { markNotificationRead } from '../services/notifications';
import { useUiStore } from '../store';
import StoredIncidentGroups from './StoredIncidentGroups';

const INITIAL_ALERT_FILTERS = { status: '', event_code: '', severity: '', eui64: '' };
const INITIAL_EVENT_FILTERS = {
  event_code: '',
  severity: '',
  state: '',
  eui64: '',
  date_from: '',
  date_to: '',
};

const severityClass = {
  critical: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  warning: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  info: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
};

const displaySeverity = (item = {}) => maintenanceSignalSeverity(item) || item.severity || 'info';
const blackoutScopePart = (value) =>
  String(value || '')
    .trim()
    .toUpperCase()
    .replace(/^PARLIMEN\s+/, '')
    .replace(/[^A-Z0-9]+/g, '');
const blackoutIdentity = (item = {}) => ({
  group: blackoutScopePart(item.group_id || item.target?.group_id || item.latest_payload?.group_id),
  parliament: blackoutScopePart(
    item.parlimen || item.target?.parlimen || item.latest_payload?.parlimen,
  ),
  blackout:
    `${item.type || ''} ${item.event || ''} ${item.event_code || ''}`
      .toLowerCase()
      .includes('blackout') || String(item.event_code || '').toUpperCase() === 'BO-01',
});

const statusClass = {
  active: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  acknowledged: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  resolved: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
};

const formatDate = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  const now = Date.now();
  const time = Math.min(date.getTime(), now);
  return new Date(time).toLocaleString('en-MY', {
    month: 'short',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const targetId = (item = {}) => {
  const target = item.target && typeof item.target === 'object' ? item.target : {};
  if (item.lantern_id || target.lantern_id)
    return `Lantern ${item.lantern_id || target.lantern_id}`;
  if (item.eui64 || item.ftd_eui64 || target.eui64)
    return item.eui64 || item.ftd_eui64 || target.eui64;
  if (item.node_id || target.node_id) return `Node ${item.node_id || target.node_id}`;
  if (item.group_id || target.group_id) return `Group ${item.group_id || target.group_id}`;
  if (item.otbr_id || item.parent_otbr_id || target.otbr_id)
    return `OTBR ${item.otbr_id || item.parent_otbr_id || target.otbr_id}`;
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

function MetricCard({ color, icon: Icon, label, value, detail }) {
  return (
    <div className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
      <div className="flex items-center justify-between gap-3">
        <span className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
          {label}
        </span>
        <span className={`grid h-8 w-8 place-items-center rounded-lg ${color}`}>
          <Icon className="h-4 w-4" />
        </span>
      </div>
      <div className="mt-2 text-3xl font-black">{value}</div>
      <p className="mt-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">{detail}</p>
    </div>
  );
}

function LayerHeader({ index, title, subtitle, count }) {
  return (
    <header className="flex items-start justify-between gap-3 border-b border-slate-200 px-4 py-4 dark:border-white/10">
      <div className="flex min-w-0 items-start gap-3">
        <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-slate-950 text-[10px] font-black text-white dark:bg-white dark:text-slate-950">
          {index}
        </span>
        <div className="min-w-0">
          <h3 className="text-sm font-black">{title}</h3>
          <p className="mt-0.5 truncate text-[10px] font-semibold text-slate-500 dark:text-slate-400">
            {subtitle}
          </p>
        </div>
      </div>
      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-black text-slate-600 dark:bg-white/5 dark:text-slate-300">
        {count}
      </span>
    </header>
  );
}

function EmptyLayer({ icon: Icon = Layers3, title, text }) {
  return (
    <div className="grid min-h-[260px] place-items-center px-8 py-12 text-center">
      <div>
        <span className="mx-auto grid h-12 w-12 place-items-center rounded-2xl bg-slate-100 text-slate-400 dark:bg-white/5">
          <Icon className="h-5 w-5" />
        </span>
        <h4 className="mt-3 text-sm font-black">{title}</h4>
        <p className="mx-auto mt-1 max-w-[260px] text-xs font-medium leading-5 text-slate-500 dark:text-slate-400">
          {text}
        </p>
      </div>
    </div>
  );
}

function OperationsExplorer({ hierarchy, loading, onDetails }) {
  const [query, setQuery] = useState('');
  const [faultFilter, setFaultFilter] = useState('all');
  const [selectedParliamentKey, setSelectedParliamentKey] = useState('');
  const [selectedGroupKey, setSelectedGroupKey] = useState('');
  const selectedParliament =
    (selectedParliamentKey && hierarchy.find((item) => item.key === selectedParliamentKey)) ||
    hierarchy[0] ||
    null;
  const selectedGroup =
    (selectedGroupKey &&
      selectedParliament?.groups.find((item) => item.key === selectedGroupKey)) ||
    selectedParliament?.groups[0] ||
    null;
  const normalizedQuery = query.trim().toLowerCase();
  const visibleParliaments = hierarchy.filter(
    (item) =>
      !normalizedQuery ||
      item.name.toLowerCase().includes(normalizedQuery) ||
      item.groups.some(
        (group) =>
          group.name.toLowerCase().includes(normalizedQuery) ||
          group.lanterns.some((lantern) =>
            `${lantern.id} ${lantern.eui64}`.toLowerCase().includes(normalizedQuery),
          ),
      ),
  );
  const visibleGroups = (selectedParliament?.groups || []).filter(
    (group) =>
      !normalizedQuery ||
      group.name.toLowerCase().includes(normalizedQuery) ||
      group.lanterns.some((lantern) =>
        `${lantern.id} ${lantern.eui64}`.toLowerCase().includes(normalizedQuery),
      ),
  );
  const visibleLanterns = (selectedGroup?.lanterns || []).filter(
    (lantern) =>
      (faultFilter === 'all' || lantern.level === faultFilter) &&
      (!normalizedQuery ||
        `${lantern.id} ${lantern.eui64} ${lantern.reason}`.toLowerCase().includes(normalizedQuery)),
  );

  if (!loading && !hierarchy.length) {
    return (
      <EmptyLayer
        icon={CheckCircle2}
        title="No affected parliament"
        text="There are no blackout groups or parliament incidents in the current live snapshot."
      />
    );
  }

  return (
    <div>
      <div className="flex flex-col gap-3 border-b border-slate-200 bg-slate-50/70 p-4 dark:border-white/10 dark:bg-black/10 lg:flex-row lg:items-center lg:justify-between">
        <div className="relative w-full max-w-xl">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search parliament, blackout group or lantern ID"
            className="h-11 w-full rounded-xl border border-slate-200 bg-white pl-10 pr-4 text-xs font-semibold outline-none transition focus:border-amber-400 dark:border-white/10 dark:bg-white/5"
          />
        </div>
        <div className="flex min-w-0 items-center gap-1 overflow-x-auto text-[10px] font-black text-slate-500">
          <span className="shrink-0 text-slate-900 dark:text-white">All affected areas</span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[180px] truncate">
            {selectedParliament?.name || 'Select parliament'}
          </span>
          <ChevronRight className="h-3.5 w-3.5 shrink-0" />
          <span className="max-w-[180px] truncate">{selectedGroup?.name || 'Select group'}</span>
        </div>
      </div>

      <div className="grid min-h-[560px] divide-y divide-slate-200 dark:divide-white/10 xl:grid-cols-[0.85fr_0.95fr_1.3fr] xl:divide-x xl:divide-y-0">
        <section className="min-w-0">
          <LayerHeader
            index="01"
            title="Parliament"
            subtitle="Areas with an active incident"
            count={visibleParliaments.length}
          />
          <div className="custom-scrollbar max-h-[650px] space-y-2 overflow-y-auto p-3">
            {visibleParliaments.map((parliament) => {
              const active = parliament.key === selectedParliament?.key;
              return (
                <button
                  key={parliament.key}
                  type="button"
                  onClick={() => {
                    setSelectedParliamentKey(parliament.key);
                    setSelectedGroupKey(parliament.groups[0]?.key || '');
                  }}
                  className={`group w-full rounded-2xl border p-4 text-left transition ${active ? 'border-amber-400 bg-amber-50 shadow-md shadow-amber-500/10 dark:bg-amber-400/10' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.025] dark:hover:bg-white/5'}`}
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="flex min-w-0 items-center gap-3">
                      <span
                        className={`grid h-9 w-9 shrink-0 place-items-center rounded-xl ${parliament.criticalCount ? 'bg-rose-500 text-white' : 'bg-amber-400 text-slate-950'}`}
                      >
                        <MapPin className="h-4 w-4" />
                      </span>
                      <div className="min-w-0">
                        <strong className="block truncate text-sm">{parliament.name}</strong>
                        <span className="mt-0.5 block text-[10px] font-semibold text-slate-500">
                          {parliament.affected} affected lanterns
                        </span>
                      </div>
                    </div>
                    <ChevronRight
                      className={`mt-2 h-4 w-4 shrink-0 transition ${active ? 'text-amber-600' : 'text-slate-400 group-hover:translate-x-0.5'}`}
                    />
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    <span className="rounded-md bg-slate-100 px-2 py-1 text-[9px] font-black text-slate-600 dark:bg-white/5 dark:text-slate-300">
                      {parliament.blackoutGroups} blackout{' '}
                      {parliament.blackoutGroups === 1 ? 'group' : 'groups'}
                    </span>
                    {!!parliament.otherIncidents && (
                      <span className="rounded-md bg-violet-500/10 px-2 py-1 text-[9px] font-black text-violet-600 dark:text-violet-300">
                        {parliament.otherIncidents} other
                      </span>
                    )}
                    {!!parliament.criticalCount && (
                      <span className="rounded-md bg-rose-500/10 px-2 py-1 text-[9px] font-black text-rose-600 dark:text-rose-300">
                        {parliament.criticalCount} critical
                      </span>
                    )}
                  </div>
                </button>
              );
            })}
            {!visibleParliaments.length && (
              <EmptyLayer
                icon={Search}
                title="No matching area"
                text="Try another parliament, group, or lantern ID."
              />
            )}
          </div>
        </section>

        <section className="min-w-0">
          <LayerHeader
            index="02"
            title="Blackout groups"
            subtitle={selectedParliament?.name || 'Choose a parliament'}
            count={visibleGroups.length}
          />
          {!selectedParliament?.groups.length ? (
            <EmptyLayer
              icon={Layers3}
              title="No blackout groups"
              text="This parliament has other incidents, but no confirmed blackout group."
            />
          ) : (
            <div className="custom-scrollbar max-h-[650px] space-y-2 overflow-y-auto p-3">
              {visibleGroups.map((group) => {
                const active = group.key === selectedGroup?.key;
                const percentage = group.total
                  ? Math.min(100, Math.round((group.affected / group.total) * 100))
                  : 0;
                return (
                  <button
                    key={group.key}
                    type="button"
                    onClick={() => setSelectedGroupKey(group.key)}
                    className={`group w-full rounded-2xl border p-4 text-left transition ${active ? 'border-rose-400 bg-rose-50 shadow-md shadow-rose-500/10 dark:bg-rose-500/10' : 'border-slate-200 bg-white hover:border-slate-300 hover:bg-slate-50 dark:border-white/10 dark:bg-white/[0.025] dark:hover:bg-white/5'}`}
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <strong className="block truncate text-sm">{group.name}</strong>
                        <span className="mt-1 block text-[10px] font-semibold text-slate-500">
                          Updated {formatDate(group.latestAt)}
                        </span>
                      </div>
                      <ChevronRight
                        className={`mt-1 h-4 w-4 shrink-0 ${active ? 'text-rose-500' : 'text-slate-400 group-hover:translate-x-0.5'}`}
                      />
                    </div>
                    <div className="mt-4 flex items-end justify-between gap-3">
                      <div>
                        <span className="text-2xl font-black">{group.affected}</span>
                        <span className="ml-1 text-[10px] font-bold text-slate-500">
                          /{group.total || group.affected} affected
                        </span>
                      </div>
                      <span className="text-xs font-black text-rose-600 dark:text-rose-300">
                        {percentage}%
                      </span>
                    </div>
                    <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-white/10">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-500"
                        style={{ width: `${percentage}%` }}
                      />
                    </div>
                    <div className="mt-3 flex flex-wrap gap-2 text-[9px] font-black">
                      <span className="rounded-md bg-rose-500/10 px-2 py-1 text-rose-600 dark:text-rose-300">
                        {group.criticalCount} critical
                      </span>
                      <span className="rounded-md bg-amber-500/10 px-2 py-1 text-amber-700 dark:text-amber-300">
                        {group.lanternFaultCount || 0} lantern
                      </span>
                      <span className="rounded-md bg-slate-500/10 px-2 py-1 text-slate-600 dark:text-slate-300">
                        {group.otherFaultCount || 0} other
                      </span>
                    </div>
                  </button>
                );
              })}
              {!visibleGroups.length && (
                <EmptyLayer
                  icon={Search}
                  title="No matching group"
                  text="Clear the search to see all blackout groups in this parliament."
                />
              )}
            </div>
          )}
        </section>

        <section className="min-w-0">
          <div className="border-b border-slate-200 dark:border-white/10">
            <LayerHeader
              index="03"
              title="Affected lanterns"
              subtitle={selectedGroup?.name || 'Choose a blackout group'}
              count={visibleLanterns.length}
            />
            <div className="flex gap-1 px-4 py-3">
              {[
                ['all', 'All', selectedGroup?.lanterns.length || 0],
                ['critical', 'Critical', selectedGroup?.criticalCount || 0],
                ['lantern_fault', 'Lantern', selectedGroup?.lanternFaultCount || 0],
                ['other_fault', 'Other', selectedGroup?.otherFaultCount || 0],
              ].map(([value, label, count]) => (
                <button
                  key={value}
                  type="button"
                  onClick={() => setFaultFilter(value)}
                  className={`rounded-lg px-3 py-2 text-[10px] font-black transition ${faultFilter === value ? 'bg-slate-950 text-white dark:bg-white dark:text-slate-950' : 'bg-slate-100 text-slate-500 dark:bg-white/5 dark:text-slate-300'}`}
                >
                  {label} <span className="ml-1 opacity-70">{count}</span>
                </button>
              ))}
            </div>
          </div>
          {!selectedGroup ? (
            <EmptyLayer
              icon={LightbulbOff}
              title="Select a blackout group"
              text="Choose a group to inspect its faulty and critical lanterns."
            />
          ) : !selectedGroup.lanterns.length ? (
            <EmptyLayer
              icon={Radio}
              title="Lantern details unavailable"
              text={`${selectedGroup.affected} affected lanterns are reported in this group, but this snapshot did not include their device-level records.`}
            />
          ) : (
            <div className="custom-scrollbar max-h-[590px] space-y-2 overflow-y-auto p-3">
              {visibleLanterns.map((lantern) => (
                <button
                  key={`${lantern.id}:${lantern.eui64}`}
                  type="button"
                  onClick={() => onDetails({ kind: 'Lantern', item: lantern.raw })}
                  className="flex w-full items-center gap-3 rounded-2xl border border-slate-200 bg-white p-3.5 text-left transition hover:border-cyan-400 hover:shadow-md dark:border-white/10 dark:bg-white/[0.025] dark:hover:bg-white/5"
                >
                  <span
                    className={`relative grid h-10 w-10 shrink-0 place-items-center rounded-xl text-white ${lantern.level === 'critical' ? 'bg-rose-500' : lantern.level === 'lantern_fault' ? 'bg-amber-500' : 'bg-slate-500'}`}
                  >
                    <LightbulbOff className="h-4 w-4" />
                    {lantern.level === 'critical' && (
                      <span className="absolute -right-1 -top-1 h-3 w-3 animate-pulse rounded-full border-2 border-white bg-rose-300 dark:border-[#0b1728]" />
                    )}
                  </span>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <strong className="truncate text-sm">{lantern.id}</strong>
                      <span
                        className={`shrink-0 rounded-full px-2 py-1 text-[8px] font-black uppercase ${lantern.level === 'critical' ? 'bg-rose-500/10 text-rose-600 dark:text-rose-300' : lantern.level === 'lantern_fault' ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300' : 'bg-slate-500/10 text-slate-600 dark:text-slate-300'}`}
                      >
                        {lantern.label}
                      </span>
                    </div>
                    <p className="mt-1 truncate text-[10px] font-semibold text-slate-500">
                      {lantern.reason.replace(/_/g, ' ')}
                    </p>
                    {lantern.eui64 && lantern.eui64 !== lantern.id && (
                      <p className="mt-0.5 truncate font-mono text-[9px] text-slate-400">
                        {lantern.eui64}
                      </p>
                    )}
                  </div>
                  <Eye className="h-4 w-4 shrink-0 text-slate-400" />
                </button>
              ))}
              {!visibleLanterns.length && (
                <EmptyLayer
                  icon={Search}
                  title="No matching lantern"
                  text="Change the fault filter or clear the search."
                />
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}

export default function NotificationsCenter() {
  const { setPage } = useUiStore();
  const snapshot = useNotifications();
  const [view, setView] = useState('operations');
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
    operationalOverview,
    refresh,
  } = useNotificationCenterData({
    alertFilters: appliedAlertFilters,
    eventFilters: appliedEventFilters,
    loadOperationalOverview: view === 'operations',
  });
  const error = requestError?.body?.error || requestError?.message || snapshot.error || '';
  const working = actionMutation.isPending
    ? `${actionMutation.variables?.action}:${actionMutation.variables?.alert?.id}`
    : '';

  const displayedAlerts = useMemo(() => {
    const byKey = new Map();
    const storedBlackouts = (snapshot.blackoutIncidents || []).filter((alert) =>
      ['active', 'acknowledged'].includes(alert.status),
    );
    const freshBlackoutScopes = (snapshot.derivedAlerts || []).map(blackoutIdentity);
    const isFreshBlackout = (alert) => {
      const identity = blackoutIdentity(alert);
      if (!identity.blackout) return true;
      return Boolean(
        identity.group &&
          freshBlackoutScopes.some(
            (fresh) =>
              fresh.group === identity.group &&
              (!fresh.parliament ||
                !identity.parliament ||
                fresh.parliament === identity.parliament),
          ),
      );
    };
    const persistedAlerts = [...alerts, ...storedBlackouts].filter(
      (alert) => !isSelmosIndividualAlert(alert) && isFreshBlackout(alert),
    );
    const persistedGroups = new Set(
      persistedAlerts
        .filter((alert) =>
          String(alert.type || alert.event || '')
            .toLowerCase()
            .includes('blackout'),
        )
        .map((alert) =>
          String(alert.group_id || alert.target?.group_id || alert.latest_payload?.group_id || '')
            .trim()
            .toUpperCase(),
        )
        .filter(Boolean),
    );
    snapshot.derivedAlerts?.forEach((alert) => {
      const group = String(alert.group_id || alert.target?.group_id || '')
        .trim()
        .toUpperCase();
      if (!group || !persistedGroups.has(group)) byKey.set(alert.key, alert);
    });
    persistedAlerts.forEach((alert) => {
      const key = alert.alert_key
        ? `alert:${alert.alert_key}`
        : alert.id !== null && alert.id !== undefined
          ? `alert:${alert.id}`
          : `server:${byKey.size}`;
      byKey.set(key, alert);
    });
    return [...byKey.values()].sort(
      (a, b) =>
        new Date(b.last_seen_at || b.updatedAt || b.createdAt || b.created_at || 0) -
        new Date(a.last_seen_at || a.updatedAt || a.createdAt || a.created_at || 0),
    );
  }, [alerts, snapshot.blackoutIncidents, snapshot.derivedAlerts]);
  const hierarchy = useMemo(
    () =>
      buildNotificationHierarchy(
        (view === 'operations' && operationalOverview) || snapshot.operationalOverview,
        snapshot.activeAlerts,
        snapshot.blackoutIncidents,
      ),
    [
      operationalOverview,
      snapshot.activeAlerts,
      snapshot.blackoutIncidents,
      snapshot.operationalOverview,
      view,
    ],
  );
  const totals = useMemo(() => hierarchyTotals(hierarchy), [hierarchy]);
  const inputClass =
    'mt-1 h-9 w-full rounded-lg border border-slate-200 bg-white px-3 text-xs font-semibold normal-case tracking-normal text-slate-900 outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5 dark:text-white';

  const handleAction = async (action, alert) => {
    try {
      const result = await actionMutation.mutateAsync({ action, alert });
      if (action === 'issue') {
        const issue = result?.issue || result?.data || result;
        setCreatedIssue(issue && typeof issue === 'object' ? issue : {});
        setMessage(
          result?.created
            ? 'Maintenance issue created.'
            : 'A maintenance issue already exists for this alert.',
        );
      }
    } catch {
      /* Mutation errors are exposed by the query hook. */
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

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1680px] space-y-5">
        <header className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="pointer-events-none absolute -right-12 -top-20 h-56 w-56 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <span className="grid h-12 w-12 place-items-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20">
                <Bell className="h-6 w-6" />
              </span>
              <div>
                <div className="flex items-center gap-2">
                  <h1 className="text-2xl font-black">Incident Notifications</h1>
                  <span className="flex items-center gap-1 rounded-full bg-emerald-500/10 px-2 py-1 text-[9px] font-black uppercase text-emerald-600 dark:text-emerald-300">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-emerald-500" />
                    Live
                  </span>
                </div>
                <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
                  Drill down from parliament to blackout group and affected lantern.
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              className="flex h-11 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-black text-white transition hover:-translate-y-0.5 dark:bg-amber-400 dark:text-slate-950"
            >
              <RefreshCw
                className={`h-4 w-4 ${loading || snapshot.loading ? 'animate-spin' : ''}`}
              />
              Refresh live data
            </button>
          </div>
        </header>

        <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
          <MetricCard
            label="Affected parliaments"
            value={totals.parliaments}
            detail="With an active blackout zone"
            icon={MapPin}
            color="bg-violet-500/10 text-violet-600 dark:text-violet-300"
          />
          <MetricCard
            label="Blackout groups"
            value={totals.groups}
            detail="Confirmed affected groups"
            icon={Layers3}
            color="bg-amber-500/10 text-amber-700 dark:text-amber-300"
          />
          <MetricCard
            label="Critical faults"
            value={totals.critical}
            detail="Require immediate attention"
            icon={Zap}
            color="bg-rose-500/10 text-rose-600 dark:text-rose-300"
          />
          <MetricCard
            label="Lantern faults"
            value={totals.lanternFaults}
            detail={`${totals.otherFaults} other faults · ${snapshot.stats.unreadAlerts} unread`}
            icon={LightbulbOff}
            color="bg-cyan-500/10 text-cyan-600 dark:text-cyan-300"
          />
        </section>

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex max-w-full overflow-x-auto rounded-xl bg-slate-100 p-1 dark:bg-black/20">
              {[
                ['operations', 'Incident overview'],
                ['incidents', 'Stored incidents'],
                ['alerts', `Alert queue · ${displayedAlerts.length}`],
                ['events', `Event history · ${events.length}`],
              ].map(([tab, label]) => (
                <button
                  key={tab}
                  type="button"
                  onClick={() => setView(tab)}
                  className={`shrink-0 rounded-lg px-4 py-2 text-[10px] font-black uppercase tracking-wide transition ${view === tab ? 'bg-white text-slate-950 shadow-sm dark:bg-amber-400' : 'text-slate-500 dark:text-slate-400'}`}
                >
                  {label}
                </button>
              ))}
            </div>
            <div className="flex items-center gap-2 text-[10px] font-bold text-slate-500">
              <Radio className="h-3.5 w-3.5 text-emerald-500" />
              Latest update {formatDate(snapshot.stats.latest?.createdAt)}
            </div>
          </div>
          {error && (
            <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-3 text-sm font-semibold text-rose-600 dark:text-rose-300">
              {error}
            </div>
          )}
          {message && (
            <div className="flex items-center justify-between gap-3 border-b border-emerald-500/20 bg-emerald-500/10 px-4 py-3 text-sm font-semibold text-emerald-700 dark:text-emerald-300">
              <span>
                {message}
                {createdIssue?.issue_number ? ` ${createdIssue.issue_number}` : ''}
              </span>
              {createdIssue && (
                <button
                  type="button"
                  onClick={() => setPage('groups')}
                  className="shrink-0 rounded-lg bg-emerald-500 px-3 py-2 text-[10px] font-black uppercase text-white"
                >
                  Open Maintenance
                </button>
              )}
            </div>
          )}

          {view === 'operations' && (
            <OperationsExplorer
              hierarchy={hierarchy}
              loading={loading || snapshot.loading}
              onDetails={setDetails}
            />
          )}

          {view === 'incidents' && <StoredIncidentGroups />}

          {view === 'alerts' && (
            <>
              <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-white/10">
                <FilterField label="Status">
                  <select
                    value={alertFilters.status}
                    onChange={(event) =>
                      setAlertFilters((current) => ({ ...current, status: event.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="">Open (Active + Acknowledged)</option>
                    <option value="active">Active</option>
                    <option value="acknowledged">Acknowledged</option>
                    <option value="resolved">Resolved</option>
                    <option value="all">All</option>
                  </select>
                </FilterField>
                <FilterField label="Event code">
                  <input
                    value={alertFilters.event_code}
                    onChange={(event) =>
                      setAlertFilters((current) => ({ ...current, event_code: event.target.value }))
                    }
                    className={inputClass}
                    placeholder="T2"
                  />
                </FilterField>
                <FilterField label="Severity">
                  <select
                    value={alertFilters.severity}
                    onChange={(event) =>
                      setAlertFilters((current) => ({ ...current, severity: event.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="">All</option>
                    <option value="critical">Critical</option>
                    <option value="warning">Warning</option>
                    <option value="info">Info</option>
                  </select>
                </FilterField>
                <FilterField label="EUI64">
                  <input
                    value={alertFilters.eui64}
                    onChange={(event) =>
                      setAlertFilters((current) => ({ ...current, eui64: event.target.value }))
                    }
                    className={inputClass}
                    placeholder="Device EUI64"
                  />
                </FilterField>
                <button
                  type="button"
                  onClick={applyFilters}
                  className="mt-auto flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-black text-slate-950"
                >
                  <Search className="h-3.5 w-3.5" />
                  Apply
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1100px] border-collapse text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
                    <tr>
                      <th className="p-3">Alert</th>
                      <th className="p-3">Target</th>
                      <th className="p-3">Severity / Status</th>
                      <th className="p-3">Last seen</th>
                      <th className="p-3">Count</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody>
                    {displayedAlerts.map((alert) => {
                      const derived = !alert.id && alert.key;
                      const canCreateTicket = canCreateIncidentTicket(alert);
                      const severity = displaySeverity(alert);
                      return (
                        <tr
                          key={alert.id || alert.alert_key || alert.key}
                          className="border-t border-slate-200 transition hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]"
                        >
                          <td className="p-3">
                            <strong className="block text-sm">
                              {alert.event_name || alert.title || alert.type || 'Alert'}
                            </strong>
                            <span className="mt-1 block text-[11px] font-semibold text-sky-600 dark:text-sky-300">
                              {alert.event_code || alert.alert_key || 'general'}
                            </span>
                          </td>
                          <td className="p-3 font-mono text-[11px]">{targetId(alert)}</td>
                          <td className="p-3">
                            <div className="flex flex-col items-start gap-1.5">
                              <span
                                className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${severityClass[severity] || severityClass.info}`}
                              >
                                {severity}
                              </span>
                              <span
                                className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${statusClass[alert.status] || statusClass.active}`}
                              >
                                {alert.status || 'active'}
                              </span>
                            </div>
                          </td>
                          <td className="p-3">
                            {formatDate(alert.last_seen_at || alert.updatedAt || alert.createdAt)}
                          </td>
                          <td className="p-3 font-black">{alert.count ?? '—'}</td>
                          <td className="p-3">
                            <div className="flex gap-1.5">
                              <button
                                type="button"
                                title="Acknowledge alert"
                                disabled={
                                  alert.status !== 'active' ||
                                  alert.read ||
                                  working === `ack:${alert.id}`
                                }
                                onClick={() =>
                                  derived
                                    ? markNotificationRead(alert.key)
                                    : handleAction('ack', alert)
                                }
                                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white transition hover:text-amber-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                              <button
                                type="button"
                                title="Resolve alert"
                                disabled={
                                  derived ||
                                  alert.status === 'resolved' ||
                                  working === `resolve:${alert.id}`
                                }
                                onClick={() => handleAction('resolve', alert)}
                                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white transition hover:text-emerald-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5"
                              >
                                <CheckCircle2 className="h-4 w-4" />
                              </button>
                              {canCreateTicket && (
                                <button
                                  type="button"
                                  title="Create maintenance issue"
                                  disabled={working === `issue:${alert.id}`}
                                  onClick={() => handleAction('issue', alert)}
                                  className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white transition hover:text-cyan-600 disabled:opacity-35 dark:border-white/10 dark:bg-white/5"
                                >
                                  <TicketPlus className="h-4 w-4" />
                                </button>
                              )}
                              <button
                                type="button"
                                title="View alert details"
                                onClick={() => setDetails({ kind: 'Alert', item: alert })}
                                className="grid h-9 w-9 place-items-center rounded-lg border border-slate-200 bg-white transition hover:text-violet-600 dark:border-white/10 dark:bg-white/5"
                              >
                                <Eye className="h-4 w-4" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!loading && !displayedAlerts.length && (
                  <EmptyLayer
                    icon={CircleAlert}
                    title="No matching alerts"
                    text="No alert matches the current filters."
                  />
                )}
              </div>
            </>
          )}

          {view === 'events' && (
            <>
              <div className="flex flex-wrap gap-3 border-b border-slate-200 p-4 dark:border-white/10">
                <FilterField label="Event code">
                  <input
                    value={eventFilters.event_code}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, event_code: event.target.value }))
                    }
                    className={inputClass}
                    placeholder="T2"
                  />
                </FilterField>
                <FilterField label="Severity">
                  <select
                    value={eventFilters.severity}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, severity: event.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="">All</option>
                    <option value="critical">Critical</option>
                    <option value="warning">Warning</option>
                    <option value="info">Info</option>
                  </select>
                </FilterField>
                <FilterField label="State">
                  <select
                    value={eventFilters.state}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, state: event.target.value }))
                    }
                    className={inputClass}
                  >
                    <option value="">All</option>
                    <option value="active">Active</option>
                    <option value="cleared">Cleared</option>
                  </select>
                </FilterField>
                <FilterField label="EUI64">
                  <input
                    value={eventFilters.eui64}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, eui64: event.target.value }))
                    }
                    className={inputClass}
                  />
                </FilterField>
                <FilterField label="From">
                  <input
                    type="date"
                    value={eventFilters.date_from}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, date_from: event.target.value }))
                    }
                    className={inputClass}
                  />
                </FilterField>
                <FilterField label="To">
                  <input
                    type="date"
                    value={eventFilters.date_to}
                    onChange={(event) =>
                      setEventFilters((current) => ({ ...current, date_to: event.target.value }))
                    }
                    className={inputClass}
                  />
                </FilterField>
                <button
                  type="button"
                  onClick={applyFilters}
                  className="mt-auto flex h-9 items-center gap-2 rounded-lg bg-cyan-500 px-4 text-xs font-black text-slate-950"
                >
                  <Search className="h-3.5 w-3.5" />
                  Apply
                </button>
              </div>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1000px] border-collapse text-left text-xs">
                  <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
                    <tr>
                      <th className="p-3">Time</th>
                      <th className="p-3">Event</th>
                      <th className="p-3">Severity</th>
                      <th className="p-3">State</th>
                      <th className="p-3">Device</th>
                      <th className="p-3">Source</th>
                      <th className="p-3">Details</th>
                    </tr>
                  </thead>
                  <tbody>
                    {events.map((event) => {
                      const severity = displaySeverity(event);
                      return (
                        <tr
                          key={event.id || `${event.event_code}-${event.createdAt}`}
                          className="border-t border-slate-200 hover:bg-slate-50 dark:border-white/10 dark:hover:bg-white/[0.035]"
                        >
                          <td className="p-3">{formatDate(event.createdAt || event.created_at)}</td>
                          <td className="p-3">
                            <strong className="block">{event.event_code || '—'}</strong>
                            <span className="text-slate-500">
                              {event.event_name || event.title || '—'}
                            </span>
                          </td>
                          <td className="p-3">
                            <span
                              className={`rounded-full border px-2 py-1 text-[9px] font-black uppercase ${severityClass[severity] || severityClass.info}`}
                            >
                              {severity}
                            </span>
                          </td>
                          <td className="p-3">{event.state || '—'}</td>
                          <td className="p-3 font-mono text-[11px]">{targetId(event)}</td>
                          <td className="p-3">{event.source || event.topic || '—'}</td>
                          <td className="p-3">
                            <button
                              type="button"
                              onClick={() => setDetails({ kind: 'Event', item: event })}
                              className="flex items-center gap-1 rounded-lg bg-slate-100 px-2.5 py-2 font-black text-slate-600 dark:bg-white/5 dark:text-slate-300"
                            >
                              View <ChevronRight className="h-3.5 w-3.5" />
                            </button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
                {!loading && !events.length && (
                  <EmptyLayer
                    icon={Clock3}
                    title="No matching events"
                    text="No event matches the current filters."
                  />
                )}
              </div>
            </>
          )}
          {(loading || snapshot.loading) && (
            <div className="flex items-center justify-center gap-2 border-t border-slate-200 p-4 text-xs font-bold text-slate-500 dark:border-white/10">
              <RefreshCw className="h-4 w-4 animate-spin" />
              Loading live notification data…
            </div>
          )}
        </section>
      </div>

      {details && (
        <div
          className="fixed inset-0 z-[100] grid place-items-center bg-slate-950/75 p-4 backdrop-blur-sm"
          onMouseDown={(event) => event.target === event.currentTarget && setDetails(null)}
        >
          <section className="flex max-h-[85vh] w-full max-w-3xl flex-col overflow-hidden rounded-3xl border border-white/10 bg-[#0b1728] text-white shadow-2xl">
            <header className="flex items-center justify-between border-b border-white/10 px-5 py-4">
              <div className="flex items-center gap-3">
                <ShieldAlert className="h-5 w-5 text-cyan-400" />
                <strong>{details.kind} details</strong>
              </div>
              <button
                type="button"
                onClick={() => setDetails(null)}
                className="grid h-9 w-9 place-items-center rounded-xl bg-white/5 text-slate-400 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>
            <pre className="custom-scrollbar overflow-auto p-5 text-xs leading-6 text-slate-300">
              {JSON.stringify(
                details.item.latest_payload ||
                  details.item.payload ||
                  details.item.raw ||
                  details.item,
                null,
                2,
              )}
            </pre>
          </section>
        </div>
      )}
    </div>
  );
}
