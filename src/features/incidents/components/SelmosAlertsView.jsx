import { useMemo, useState } from 'react';
import { AlertTriangle, RefreshCw, Search, Server } from 'lucide-react';
import { useQuery } from '@tanstack/react-query';
import { listActiveAlerts } from '../../../api/alerts';
import { asArray } from '../../../api/client';
import { queryKeys } from '../../../query/queryKeys';
import {
  getStreetlightRulePresentation,
  parseAndFormatV2Rules,
} from '../../../utils/streetlightRulePresentation';

const formatDate = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? '—'
    : date.toLocaleString('en-MY', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
};

const alertIdentity = (alert = {}) =>
  alert.lantern_id ||
  alert.node_id ||
  alert.eui64 ||
  alert.ftd_eui64 ||
  alert.otbr_id ||
  alert.target?.lantern_id ||
  alert.target?.node_id ||
  alert.target?.eui64 ||
  'System';

const classifyAlert = (alert = {}) => {
  const direct = getStreetlightRulePresentation(alert);
  const parsed = parseAndFormatV2Rules(
    [
      alert.active_rule_id,
      alert.rule_id,
      alert.event_code,
      alert.event_name,
      alert.title,
      alert.type,
    ]
      .filter(Boolean)
      .join(' '),
  );
  const rule = direct.ruleId ? direct : parsed.primaryRule;
  return {
    ruleId: rule?.ruleId || '—',
    label: rule?.label || 'No classified rule',
    category: rule?.category || 'Unknown',
    state: rule?.state || 'UNCLASSIFIED',
    isEngineClassified: Boolean(direct.ruleId || parsed.primaryRule),
  };
};

const severityClass = {
  CRITICAL: 'bg-rose-500/10 text-rose-600 dark:text-rose-300',
  HIGH: 'bg-orange-500/10 text-orange-600 dark:text-orange-300',
  MEDIUM: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  LOW: 'bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
};

export default function SelmosAlertsView() {
  const [query, setQuery] = useState('');
  const [severity, setSeverity] = useState('all');
  const alertsQuery = useQuery({
    queryKey: queryKeys.alerts.list({ status: 'active', limit: 100 }),
    queryFn: ({ signal }) => listActiveAlerts({ limit: 100 }, { signal }),
    select: asArray,
    refetchInterval: 15_000,
  });
  const visibleAlerts = useMemo(() => {
    const alerts = alertsQuery.data || [];
    const normalizedQuery = query.trim().toLowerCase();
    return alerts.filter((alert) => {
      const matchesSeverity =
        severity === 'all' || String(alert.severity || '').toUpperCase() === severity;
      const searchable = [
        alert.id,
        alert.alert_key,
        alert.event_code,
        alert.event_name,
        alert.title,
        alert.lantern_id,
        alert.node_id,
        alert.eui64,
      ]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      return matchesSeverity && (!normalizedQuery || searchable.includes(normalizedQuery));
    });
  }, [alertsQuery.data, query, severity]);

  return (
    <div>
      <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 md:flex-row md:items-center">
        <div className="relative flex-1">
          <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
          <input
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder="Search alert, rule, event, or device…"
            className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-xs font-semibold outline-none focus:border-cyan-400 dark:border-white/10 dark:bg-white/5"
          />
        </div>
        <select
          value={severity}
          onChange={(event) => setSeverity(event.target.value)}
          className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#0b1728]"
        >
          <option value="all">All Severities</option>
          <option value="CRITICAL">Critical</option>
          <option value="HIGH">High</option>
          <option value="MEDIUM">Medium</option>
          <option value="LOW">Low</option>
        </select>
        <button
          type="button"
          onClick={() => alertsQuery.refetch()}
          className="flex h-10 items-center justify-center gap-2 rounded-xl bg-slate-950 px-3 text-xs font-black text-white dark:bg-amber-400 dark:text-slate-950"
        >
          <RefreshCw className={`h-4 w-4 ${alertsQuery.isFetching ? 'animate-spin' : ''}`} />
          Refresh
        </button>
      </div>

      {alertsQuery.error && (
        <div className="border-b border-rose-500/20 bg-rose-500/10 px-4 py-3 text-xs font-semibold text-rose-600 dark:text-rose-300">
          Unable to load SELMOS active alerts: {alertsQuery.error.message}
        </div>
      )}
      <div className="border-b border-slate-200 px-4 py-3 text-[10px] font-semibold text-slate-500 dark:border-white/10 dark:text-slate-400">
        {visibleAlerts.length} active SELMOS alert{visibleAlerts.length === 1 ? '' : 's'} · rules
        detected by Streetlight Rule Engine V2
      </div>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[980px] border-collapse text-left text-xs">
          <thead className="bg-slate-100/80 text-[9px] font-black uppercase tracking-wider text-slate-500 dark:bg-black/20 dark:text-slate-400">
            <tr>
              <th className="p-4">Alert</th>
              <th className="p-4">Severity</th>
              <th className="p-4">Engine Rule</th>
              <th className="p-4">Device</th>
              <th className="p-4">State</th>
              <th className="p-4">First Seen</th>
              <th className="p-4">Last Seen</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200 dark:divide-white/5">
            {visibleAlerts.map((alert, index) => {
              const classification = classifyAlert(alert);
              const alertKey =
                alert.id ||
                alert.alert_key ||
                `${alert.event_code}-${alertIdentity(alert)}-${index}`;
              const alertSeverity = String(alert.severity || 'INFO').toUpperCase();
              return (
                <tr
                  key={alertKey}
                  className="transition hover:bg-slate-50 dark:hover:bg-white/[0.035]"
                >
                  <td className="p-4">
                    <strong className="block font-mono text-cyan-600 dark:text-cyan-400">
                      {alert.id || alert.alert_key || '—'}
                    </strong>
                    <span className="mt-1 block font-semibold text-slate-700 dark:text-slate-200">
                      {alert.event_name || alert.title || alert.event_code || 'Alert'}
                    </span>
                    <span className="text-[10px] text-slate-400">
                      {alert.event_code || 'No event code'}
                    </span>
                  </td>
                  <td className="p-4">
                    <span
                      className={`rounded-md px-2 py-1 text-[9px] font-black uppercase ${severityClass[alertSeverity] || 'bg-slate-500/10 text-slate-500'}`}
                    >
                      {alertSeverity}
                    </span>
                  </td>
                  <td className="p-4">
                    <strong className="block text-slate-900 dark:text-white">
                      {classification.ruleId} · {classification.label}
                    </strong>
                    <span className="text-[10px] font-semibold text-slate-400">
                      {classification.category} ·{' '}
                      {classification.isEngineClassified ? 'V2 classified' : 'Needs classification'}
                    </span>
                  </td>
                  <td className="p-4">
                    <span className="flex items-center gap-2 font-mono text-[10px]">
                      <Server className="h-3.5 w-3.5 text-cyan-500" />
                      {alertIdentity(alert)}
                    </span>
                    <span className="mt-1 block font-mono text-[9px] text-slate-400">
                      {alert.eui64 || alert.ftd_eui64 || 'EUI64 not reported'}
                    </span>
                  </td>
                  <td className="p-4">
                    <span className="rounded-full border border-emerald-500/20 bg-emerald-500/10 px-2 py-1 text-[9px] font-black uppercase text-emerald-600 dark:text-emerald-300">
                      {classification.state}
                    </span>
                  </td>
                  <td className="p-4 text-[10px] font-semibold text-slate-500">
                    {formatDate(alert.first_seen_at || alert.created_at)}
                  </td>
                  <td className="p-4 text-[10px] font-semibold text-slate-500">
                    {formatDate(alert.last_seen_at || alert.updated_at || alert.created_at)}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
        {!alertsQuery.isFetching && !visibleAlerts.length && (
          <div className="grid min-h-[240px] place-items-center p-8 text-center">
            <div>
              <AlertTriangle className="mx-auto h-7 w-7 text-slate-400" />
              <strong className="mt-3 block text-sm">No matching SELMOS active alerts</strong>
              <p className="mt-1 text-xs text-slate-500">
                The active alert endpoint returned no records for these filters.
              </p>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
