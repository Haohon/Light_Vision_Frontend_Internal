// src/components/Dashboard.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lightbulb, RadioTower, Zap, Clock, Activity, Power, Server } from 'lucide-react';
import { asArray } from '../api/client';
import { getDashboardSummary } from '../api/analytics';
import { getLatestHeartbeats, listDevices } from '../api/devices';
import { listActiveAlerts } from '../api/alerts';
import StatusCard from './common/StatusCard';
import LoadingState from './common/LoadingState';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import MorningAnalyticsPanel from './MorningAnalyticsPanel';
import { calculateLanternState, getHeartbeatTimeMs } from '../utils/lanternStatus';

// --- Widget Helper Components ---

// 1. Dial Widget (Semi-Circle Gauge for Health)
const DialWidget = ({ value, label, subtext, colorClass }) => {
  const radius = 60;
  const circumference = radius * Math.PI;
  const strokeDashoffset = circumference - (value / 100) * circumference;

  return (
    <div className="flex flex-col items-center justify-center rounded-xl border border-slate-200 bg-white p-6 shadow-sm dark:border-slate-800 dark:bg-[#111827]">
      <div className="relative flex items-center justify-center">
        <svg className="w-40 h-24 transform rotate-180">
          <path
            d="M 20 96 A 60 60 0 0 1 140 96"
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            className="text-slate-100 dark:text-slate-800"
          />
          <path
            d="M 20 96 A 60 60 0 0 1 140 96"
            fill="none"
            stroke="currentColor"
            strokeWidth="12"
            strokeLinecap="round"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            className={`transition-all duration-1000 ease-out ${colorClass}`}
          />
        </svg>
        <div className="absolute bottom-0 flex flex-col items-center translate-y-2">
          <span className="text-3xl font-black text-slate-900 dark:text-white">{value}%</span>
          <span className="text-[10px] font-bold uppercase tracking-widest text-slate-500">{label}</span>
        </div>
      </div>
      <p className="mt-4 text-xs font-medium text-slate-500 dark:text-slate-400">{subtext}</p>
    </div>
  );
};

// 2. Table Widget (For Active Alerts)
const AlertsTableWidget = ({ alerts }) => (
  <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm dark:border-slate-800 dark:bg-[#111827]">
    <div className="border-b border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-[#0f172a]">
      <h2 className="text-sm font-bold uppercase tracking-widest text-slate-800 dark:text-slate-300">Active Alerts</h2>
    </div>
    <div className="max-h-[300px] overflow-y-auto custom-scrollbar">
      {alerts.length === 0 ? (
        <div className="p-8 text-center text-sm font-medium text-slate-500 dark:text-slate-400">
          No active alerts at this time. System operating normally.
        </div>
      ) : (
        <table className="w-full text-left text-sm">
          <thead className="sticky top-0 bg-white text-[10px] font-black uppercase tracking-wider text-slate-400 dark:bg-[#111827]">
            <tr>
              <th className="px-6 py-3">Device ID</th>
              <th className="px-6 py-3">Alert Type</th>
              <th className="px-6 py-3">Severity</th>
              <th className="px-6 py-3 text-right">Time Detected</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-100 dark:divide-slate-800/50">
            {alerts.map((alert, idx) => (
              <tr key={idx} className="hover:bg-slate-50 dark:hover:bg-slate-800/50 transition-colors">
                <td className="px-6 py-3 font-bold text-slate-900 dark:text-white">{alert.node_id || alert.eui64 || 'Unknown'}</td>
                <td className="px-6 py-3 text-slate-600 dark:text-slate-300">{alert.type || alert.description}</td>
                <td className="px-6 py-3">
                  <span className="inline-flex rounded-full bg-rose-100 px-2.5 py-0.5 text-[10px] font-bold uppercase tracking-wide text-rose-700 dark:bg-rose-500/20 dark:text-rose-400">
                    Critical
                  </span>
                </td>
                <td className="px-6 py-3 text-right text-xs text-slate-500">
                  {new Date(alert.created_at || alert.timestamp).toLocaleString()}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  </div>
);

// --- Core Logic ---

const formatTime = (value) => {
  if (!value) return '-';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '-';
  return date.toLocaleString();
};

const getSummaryValue = (summary, keys, fallback = 0) => {
  for (const key of keys) {
    const value = Number(summary?.[key]);
    if (Number.isFinite(value)) return value;
  }
  return fallback;
};

const getNodeKey = (row) => row?.node_id || row?.eui64 || row?.lantern_id || row?.id;

const indexLatestHeartbeatByNodeKey = (rows) => rows.reduce((acc, row) => {
  const keys = [row.node_id, row.eui64, row.lantern_id, row.id].filter(Boolean).map(String);
  const rowTime = getHeartbeatTimeMs(row);

  keys.forEach((key) => {
    const existing = acc.get(key);
    const existingTime = getHeartbeatTimeMs(existing);
    if (!existing || !Number.isFinite(existingTime) || rowTime >= existingTime) {
      acc.set(key, row);
    }
  });

  return acc;
}, new Map());

export default function Dashboard() {
  const [currentTime, setCurrentTime] = useState(new Date());
  const [state, setState] = useState({
    loading: true,
    error: null,
    summary: null,
    devices: [],
    heartbeats: [],
    alerts: [],
    lastUpdated: null,
  });

  // Live clock for Date/Time Widget
  useEffect(() => {
    const timer = setInterval(() => setCurrentTime(new Date()), 1000);
    return () => clearInterval(timer);
  }, []);

  const loadDashboard = useCallback(async () => {
    setState((current) => ({ ...current, loading: !current.lastUpdated, error: null }));

    const [summaryResult, devicesResult, heartbeatResult, alertsResult] = await Promise.allSettled([
      getDashboardSummary(),
      listDevices(),
      getLatestHeartbeats(),
      listActiveAlerts(),
    ]);

    const failures = [summaryResult, devicesResult, heartbeatResult, alertsResult]
      .filter((result) => result.status === 'rejected');

    setState({
      loading: false,
      error: failures.length ? failures[0].reason?.message || 'Some dashboard data failed to load.' : null,
      summary: summaryResult.status === 'fulfilled' ? summaryResult.value : null,
      devices: devicesResult.status === 'fulfilled' ? asArray(devicesResult.value) : [],
      heartbeats: heartbeatResult.status === 'fulfilled' ? asArray(heartbeatResult.value) : [],
      alerts: alertsResult.status === 'fulfilled' ? asArray(alertsResult.value) : [],
      lastUpdated: new Date().toISOString(),
    });
  }, []);

  useEffect(() => {
    loadDashboard();
    const interval = window.setInterval(loadDashboard, 10000); // 10s refresh for IoT Dashboards
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const totalDevices = getSummaryValue(state.summary, ['total_lanterns', 'total_devices', 'total'], state.devices.length);

    const stateCounts = { ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0 };

    const heartbeatByKey = indexLatestHeartbeatByNodeKey(state.heartbeats);
    const devicesToCount = state.devices.length ? state.devices : Array.from(heartbeatByKey.values());

    devicesToCount.forEach((device) => {
      const heartbeat = heartbeatByKey.get(String(getNodeKey(device))) || heartbeatByKey.get(String(device.eui64));
      const stateInfo = calculateLanternState(heartbeat);
      stateCounts[stateInfo.state] = (stateCounts[stateInfo.state] || 0) + 1;
    });

    const activeCount = stateCounts.ON + stateCounts.DIM;
    const countedDevices = stateCounts.ON + stateCounts.DIM + stateCounts.OFF + stateCounts.FAULT + stateCounts.UNKNOWN;
    const missingDevices = Math.max(0, totalDevices - countedDevices);
    stateCounts.UNKNOWN += missingDevices;
    
    const unhealthyCount = stateCounts.FAULT + stateCounts.UNKNOWN;
    const totalPower = getSummaryValue(state.summary, ['total_power', 'total_power_w', 'active_power'], 0);
    const healthPercentage = totalDevices > 0 ? Math.round((activeCount / totalDevices) * 100) : 0;
    
    const networkStatus = totalDevices === 0 ? 'Unknown' : healthPercentage >= 90 ? 'Optimal' : healthPercentage >= 50 ? 'Degraded' : 'Critical';
    const healthColor = healthPercentage >= 90 ? 'text-emerald-500' : healthPercentage >= 50 ? 'text-amber-500' : 'text-rose-500';

    return {
      totalDevices,
      ...stateCounts,
      activeCount,
      unhealthyCount,
      faultAlerts: getSummaryValue(state.summary, ['fault_count', 'active_faults'], state.alerts.length),
      activeAlerts: state.alerts.length,
      totalPower,
      networkStatus,
      healthPercentage,
      healthColor,
      latestHeartbeatAt: state.heartbeats
        .map((heartbeat) => getHeartbeatTimeMs(heartbeat))
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
        .at(-1),
    };
  }, [state.alerts, state.devices, state.heartbeats, state.summary]);

  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6 transition-colors duration-300 dark:bg-[#0B1120] sm:p-8 custom-scrollbar">
      
      {/* HEADER & DATE/TIME WIDGET */}
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-slate-900 dark:text-white">IoT Operations Dashboard</h1>
          <p className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400">Real-time monitoring network overview</p>
        </div>
        <div className="flex gap-3">
          {/* Real-time Clock Widget */}
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-700 shadow-sm transition-colors dark:border-slate-800 dark:bg-[#111827] dark:text-slate-300">
            <Clock className="h-4 w-4 text-amber-500" />
            <span className="font-bold">{currentTime.toLocaleTimeString()}</span>
          </div>
          {/* Last Updated Widget */}
          <div className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-500 shadow-sm transition-colors dark:border-slate-800 dark:bg-[#111827] dark:text-slate-400">
            <Activity className="h-4 w-4 text-emerald-500" />
            Data synced: <span className="font-bold text-slate-900 dark:text-slate-200">{formatTime(state.lastUpdated)}</span>
          </div>
        </div>
      </div>

      {state.loading && <LoadingState message="Loading dashboard summary..." />}

      {!state.loading && state.error && (
        <div className="mb-6">
          <ErrorState message={state.error} onRetry={loadDashboard} />
        </div>
      )}

      {!state.loading && !state.error && metrics.totalDevices === 0 && (
        <EmptyState title="No monitoring data yet" message="The dashboard API responded, but no devices or heartbeat records were returned." />
      )}

      {!state.loading && metrics.totalDevices > 0 && (
        <>
          {/* ROW 1: CARD WIDGETS (Multivalued Metrics) */}
          <div className="mb-6 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatusCard icon={<Lightbulb className="h-5 w-5" />} title="Total Lanterns" value={metrics.totalDevices} subtitle="Registered hardware assets" tone="cyan" />
            <StatusCard icon={<Zap className="h-5 w-5" />} title="Active Status" value={metrics.activeCount} subtitle={`${metrics.ON} ON | ${metrics.DIM} DIMMED`} tone="green" />
            <StatusCard icon={<AlertTriangle className="h-5 w-5" />} title="Detected Issues" value={metrics.FAULT + metrics.UNKNOWN} subtitle={`${metrics.FAULT} FAULTS | ${metrics.UNKNOWN} OFFLINE`} tone={metrics.FAULT + metrics.UNKNOWN > 0 ? 'red' : 'slate'} />
            <StatusCard icon={<RadioTower className="h-5 w-5" />} title="Scheduled Off" value={metrics.OFF} subtitle="Intentional power state" tone="amber" />
          </div>

          {/* ROW 2: CHART/TIMELINE WIDGET & DIAL WIDGET */}
          <div className="mb-6 grid grid-cols-1 gap-6 xl:grid-cols-3">
            
            <div className="xl:col-span-2">
              <MorningAnalyticsPanel heartbeatHistory={state.heartbeats} />
            </div>

            {/* Dial & Secondary Cards Column */}
            <div className="flex flex-col gap-6">
              <DialWidget 
                value={metrics.healthPercentage} 
                label="Uptime Score" 
                subtext={`Status: ${metrics.networkStatus} Operations`}
                colorClass={metrics.healthColor} 
              />
              
              <div className="grid grid-cols-2 gap-4 flex-1">
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827] flex flex-col justify-center">
                  <Power className="h-5 w-5 text-amber-500 mb-2" />
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Total Power Draw</p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{metrics.totalPower ? `${metrics.totalPower.toFixed(0)} W` : '-'}</p>
                </div>
                
                <div className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm dark:border-slate-800 dark:bg-[#111827] flex flex-col justify-center">
                  <Server className="h-5 w-5 text-indigo-500 mb-2" />
                  <p className="text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Telemetry Rows</p>
                  <p className="text-2xl font-black text-slate-900 dark:text-white mt-1">{state.heartbeats.length}</p>
                </div>
              </div>
            </div>
          </div>

          {/* ROW 3: TABLE WIDGET (Reports Table) */}
          <AlertsTableWidget alerts={state.alerts} />
        </>
      )}
    </div>
  );
}