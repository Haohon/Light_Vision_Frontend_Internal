import { useEffect, useMemo, useState } from 'react';
import {
  BarChart3,
  CheckCircle2,
  Globe,
  History,
  RefreshCw,
  Search,
  ShieldAlert,
  Siren,
} from 'lucide-react';
import useIncidentsData from '../features/incidents/hooks/useIncidentsData';
import { INCIDENT_STATUS } from '../features/incidents/incidentConstants';
import { summariseBoard } from '../features/incidents/incidentPresentation';
import { DEFAULT_PERIOD } from '../features/incidents/incidentAnalytics';
import IncidentMetrics from '../features/incidents/components/IncidentMetrics';
import IncidentRow from '../features/incidents/components/IncidentRow';
import InfoHint from '../features/incidents/components/InfoHint';
import IncidentDetailDrawer from '../features/incidents/components/IncidentDetailDrawer';
import LanternEpisodesDrawer from '../features/incidents/components/LanternEpisodesDrawer';
import RepeatedIssuesView from '../features/incidents/components/RepeatedIssuesView';
import ParlimenHotspotsView from '../features/incidents/components/ParlimenHotspotsView';
import SelmosAlertsView from '../features/incidents/components/SelmosAlertsView';
import IncidentHistory from './IncidentHistory';
import { useUiStore } from '../store';

/**
 * Incident Management.
 *
 * The page is organised around three questions rather than five sibling tabs of
 * equal weight: what needs attention now (Active), what happened (History), and
 * what keeps happening (Analytics). Analytics holds the two reporting views,
 * which share one period selector so both halves of the tab always describe the
 * same window.
 *
 * Labels here are the words an operator uses. The page previously advertised its
 * own specification section numbers — "Spec Section 10", "Parlimen & Hotspot
 * Aggregation (Spec §9)", "Authority: SL Engine V2" — which tell a reader
 * nothing about what they are looking at.
 */

const TABS = [
  {
    id: 'active',
    label: 'Active',
    icon: ShieldAlert,
    help: 'Problems that are not finished yet, newest and most severe first. This is the working list.',
  },
  {
    id: 'history',
    label: 'History',
    icon: History,
    help: 'Incidents that have been resolved or closed, kept for reporting and audit.',
  },
  {
    id: 'analytics',
    label: 'Analytics',
    icon: BarChart3,
    help: 'Which places and which lanterns keep failing over a period, rather than what is broken this minute.',
  },
  {
    id: 'selmos',
    label: 'SELMOS alerts',
    icon: Siren,
    help: 'Raw alerts from the SELMOS system before the engine groups them into incidents.',
  },
];

const ANALYTICS_VIEWS = [
  { id: 'repeated', label: 'Repeated issues', icon: BarChart3 },
  { id: 'hotspots', label: 'Constituency hotspots', icon: Globe },
];

/** Incidents where the next move belongs to an operator, not to the platform. */
const needsDecision = (incident) =>
  incident.incident_status === INCIDENT_STATUS.OPEN ||
  incident.sla_status === 'BREACHED' ||
  (incident.maintenance_required && !incident.maintenance?.ticket_ids?.length);

export default function IncidentModule() {
  const { addToast } = useUiStore();
  const [tab, setTab] = useState('active');
  const [analyticsView, setAnalyticsView] = useState('repeated');
  const [period, setPeriod] = useState(DEFAULT_PERIOD);
  const [query, setQuery] = useState('');
  const [statusFilter, setStatusFilter] = useState('all');
  const [severityFilter, setSeverityFilter] = useState('all');
  const [scopeFilter, setScopeFilter] = useState('all');
  const [onlyNeedsDecision, setOnlyNeedsDecision] = useState(false);
  const [selectedIncident, setSelectedIncident] = useState(null);
  const [selectedLantern, setSelectedLantern] = useState(null);

  const {
    incidents,
    loading,
    refreshing,
    refresh,
    summary,
    recurrence,
    recurrenceLoading,
    parlimenData,
    parlimenLoading,
    acknowledgeMutation,
    requestMaintenanceMutation,
    startMonitoringMutation,
    resolveMutation,
    forceResolveMutation,
    closeMutation,
  } = useIncidentsData(
    { query, status: statusFilter, severity: severityFilter, scope: scopeFilter },
    period,
  );

  const activeIncidents = useMemo(
    () =>
      incidents.filter((incident) =>
        [INCIDENT_STATUS.OPEN, INCIDENT_STATUS.ACKNOWLEDGED, INCIDENT_STATUS.MONITORING].includes(
          incident.incident_status,
        ),
      ),
    [incidents],
  );

  const decisionCount = useMemo(
    () => activeIncidents.filter(needsDecision).length,
    [activeIncidents],
  );

  const visibleIncidents = useMemo(
    () => (onlyNeedsDecision ? activeIncidents.filter(needsDecision) : activeIncidents),
    [activeIncidents, onlyNeedsDecision],
  );

  useEffect(() => {
    const title =
      activeIncidents.length > 0
        ? `(${activeIncidents.length}) Incidents - KL Light Vision`
        : 'Incidents - KL Light Vision';
    if (document.title !== title) document.title = title;
  }, [activeIncidents.length]);

  const openMaintenanceRequest = (incident) => setSelectedIncident(incident);

  return (
    <div className="custom-scrollbar h-full overflow-y-auto bg-slate-50 p-4 text-slate-900 dark:bg-[#070d18] dark:text-white sm:p-6">
      <div className="mx-auto max-w-[1680px] space-y-5">
        {/* Header — one sentence describing the whole board before any number. */}
        <header className="relative overflow-hidden rounded-3xl border border-slate-200 bg-white p-5 shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="pointer-events-none absolute -right-10 -top-20 h-52 w-52 rounded-full bg-amber-400/10 blur-3xl" />
          <div className="relative flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-4">
              <span className="grid h-12 w-12 shrink-0 place-items-center rounded-2xl bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/20">
                <ShieldAlert className="h-6 w-6" />
              </span>
              <div>
                <h1 className="text-2xl font-black">Incidents</h1>
                <p className="mt-1 text-sm font-semibold text-slate-500 dark:text-slate-400">
                  {summariseBoard({
                    activeCount: activeIncidents.length,
                    needsDecisionCount: decisionCount,
                    affectedLanterns: summary.affected_lanterns,
                  })}
                </p>
              </div>
            </div>
            <button
              type="button"
              onClick={refresh}
              className="flex h-11 shrink-0 items-center justify-center gap-2 rounded-xl bg-slate-950 px-4 text-xs font-black text-white transition hover:-translate-y-0.5 dark:bg-amber-400 dark:text-slate-950"
            >
              <RefreshCw className={`h-4 w-4 ${refreshing || loading ? 'animate-spin' : ''}`} />
              Refresh
            </button>
          </div>
        </header>

        <IncidentMetrics
          summary={summary}
          needsDecisionCount={decisionCount}
          needsDecisionActive={onlyNeedsDecision && tab === 'active'}
          onShowNeedsDecision={() => {
            setTab('active');
            setOnlyNeedsDecision((current) => !current);
          }}
        />

        <section className="overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-sm dark:border-white/10 dark:bg-[#0b1728]">
          <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1 dark:bg-black/20">
              {TABS.map(({ id, label, icon: Icon, help }) => (
                <span key={id} className="flex items-center">
                  <button
                    type="button"
                    onClick={() => setTab(id)}
                    aria-pressed={tab === id}
                    className={`flex items-center gap-1.5 rounded-lg px-3.5 py-2 text-[11px] font-black uppercase tracking-wide transition ${
                      tab === id
                        ? 'bg-white text-slate-950 shadow-sm dark:bg-amber-400'
                        : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                    }`}
                  >
                    <Icon className="h-3.5 w-3.5" />
                    {label}
                    {id === 'active' &&
                      activeIncidents.length > 0 &&
                      ` (${activeIncidents.length})`}
                    <InfoHint label={label}>{help}</InfoHint>
                  </button>
                </span>
              ))}
            </div>
          </div>

          {/* ACTIVE */}
          {tab === 'active' && (
            <>
              <div className="flex flex-col gap-3 border-b border-slate-200 p-4 dark:border-white/10 md:flex-row md:items-center">
                <div className="relative flex-1">
                  <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
                  <input
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                    placeholder="Search incident, rule, constituency or group…"
                    className="h-10 w-full rounded-xl border border-slate-200 bg-slate-50 pl-10 pr-3 text-xs font-semibold outline-none transition focus:border-cyan-400 dark:border-white/10 dark:bg-white/5"
                  />
                </div>
                <select
                  value={statusFilter}
                  onChange={(event) => setStatusFilter(event.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#0b1728]"
                >
                  <option value="all">Any state</option>
                  <option value="OPEN">Open — nobody has picked it up</option>
                  <option value="ACKNOWLEDGED">Acknowledged — seen, still faulty</option>
                  <option value="MONITORING">Monitoring — verifying recovery</option>
                </select>
                <select
                  value={severityFilter}
                  onChange={(event) => setSeverityFilter(event.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#0b1728]"
                >
                  <option value="all">Any severity</option>
                  <option value="CRITICAL">Critical</option>
                  <option value="HIGH">High</option>
                  <option value="MEDIUM">Medium</option>
                </select>
                <select
                  value={scopeFilter}
                  onChange={(event) => setScopeFilter(event.target.value)}
                  className="h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-semibold outline-none dark:border-white/10 dark:bg-[#0b1728]"
                >
                  <option value="all">Any scope</option>
                  <option value="NODE">Single lantern</option>
                  <option value="AREA">Area / blackout</option>
                  <option value="FEEDER">Feeder</option>
                </select>
              </div>

              {onlyNeedsDecision && (
                <div className="flex items-center justify-between gap-3 border-b border-amber-400/30 bg-amber-400/[0.07] px-4 py-2.5">
                  <span className="text-xs font-bold text-amber-700 dark:text-amber-300">
                    Showing only the {decisionCount} incidents waiting on an operator decision.
                  </span>
                  <button
                    type="button"
                    onClick={() => setOnlyNeedsDecision(false)}
                    className="text-xs font-black text-amber-700 hover:underline dark:text-amber-300"
                  >
                    Show all
                  </button>
                </div>
              )}

              <div className="space-y-3 p-4">
                {visibleIncidents.map((incident) => (
                  <IncidentRow
                    key={incident.incident_id}
                    incident={incident}
                    onOpen={setSelectedIncident}
                    onAcknowledge={async (target) => {
                      await acknowledgeMutation.mutateAsync({ id: target.incident_id, data: {} });
                      addToast('Incident acknowledged.', 'success');
                    }}
                    onRequestMaintenance={openMaintenanceRequest}
                    isWorking={acknowledgeMutation.isPending}
                  />
                ))}

                {!loading && !visibleIncidents.length && (
                  <div className="grid min-h-[240px] place-items-center p-8 text-center">
                    <div>
                      <CheckCircle2 className="mx-auto h-8 w-8 text-emerald-500" />
                      <h3 className="mt-3 text-sm font-black">
                        {onlyNeedsDecision ? 'Nothing is waiting on you' : 'No active incidents'}
                      </h3>
                      <p className="mt-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                        {onlyNeedsDecision
                          ? 'Every active incident has been acknowledged and has the field work it needs.'
                          : 'Every monitored circuit is reporting normally.'}
                      </p>
                    </div>
                  </div>
                )}
              </div>
            </>
          )}

          {/* HISTORY */}
          {tab === 'history' && <IncidentHistory />}

          {/* ANALYTICS — both views share one window. */}
          {tab === 'analytics' && (
            <>
              <div className="flex flex-wrap items-center gap-1 border-b border-slate-200 p-4 dark:border-white/10">
                <div className="flex rounded-xl bg-slate-100 p-1 dark:bg-black/20">
                  {ANALYTICS_VIEWS.map(({ id, label, icon: Icon }) => (
                    <button
                      key={id}
                      type="button"
                      onClick={() => setAnalyticsView(id)}
                      aria-pressed={analyticsView === id}
                      className={`flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-[11px] font-black uppercase tracking-wide transition ${
                        analyticsView === id
                          ? 'bg-cyan-500 text-slate-950'
                          : 'text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white'
                      }`}
                    >
                      <Icon className="h-3.5 w-3.5" />
                      {label}
                    </button>
                  ))}
                </div>
              </div>

              {analyticsView === 'repeated' ? (
                <RepeatedIssuesView
                  recurrenceData={recurrence}
                  period={period}
                  onPeriodChange={setPeriod}
                  onSelectLantern={setSelectedLantern}
                  loading={recurrenceLoading}
                />
              ) : (
                <ParlimenHotspotsView
                  parlimenData={parlimenData}
                  period={period}
                  loading={parlimenLoading}
                />
              )}
            </>
          )}

          {/* SELMOS */}
          {tab === 'selmos' && <SelmosAlertsView />}
        </section>
      </div>

      {selectedIncident && (
        <IncidentDetailDrawer
          incident={selectedIncident}
          onClose={() => setSelectedIncident(null)}
          onAcknowledge={async () => {
            await acknowledgeMutation.mutateAsync({ id: selectedIncident.incident_id, data: {} });
            setSelectedIncident((current) =>
              current ? { ...current, incident_status: INCIDENT_STATUS.ACKNOWLEDGED } : current,
            );
            addToast('Incident acknowledged.', 'success');
          }}
          onRequestMaintenance={async (formData) => {
            const res = await requestMaintenanceMutation.mutateAsync({
              id: selectedIncident.incident_id,
              data: formData,
            });
            setSelectedIncident(res.incident || null);
          }}
          onStartMonitoring={async () => {
            const res = await startMonitoringMutation.mutateAsync({
              id: selectedIncident.incident_id,
              data: {},
            });
            setSelectedIncident(res);
            addToast('Incident is now monitoring for verified recovery.', 'success');
          }}
          onResolve={async (data) => {
            setSelectedIncident(
              await resolveMutation.mutateAsync({ id: selectedIncident.incident_id, data }),
            );
          }}
          onForceResolve={async (data) => {
            setSelectedIncident(
              await forceResolveMutation.mutateAsync({ id: selectedIncident.incident_id, data }),
            );
          }}
          onCloseIncident={async () => {
            setSelectedIncident(
              await closeMutation.mutateAsync({ id: selectedIncident.incident_id, data: {} }),
            );
          }}
          isWorking={
            acknowledgeMutation.isPending ||
            requestMaintenanceMutation.isPending ||
            startMonitoringMutation.isPending ||
            resolveMutation.isPending ||
            forceResolveMutation.isPending
          }
        />
      )}

      {selectedLantern && (
        <LanternEpisodesDrawer lantern={selectedLantern} onClose={() => setSelectedLantern(null)} />
      )}
    </div>
  );
}
