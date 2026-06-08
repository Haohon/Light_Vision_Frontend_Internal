// src/components/Dashboard.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Lightbulb, RadioTower, Zap } from 'lucide-react';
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
  const [state, setState] = useState({
    loading: true,
    error: null,
    summary: null,
    devices: [],
    heartbeats: [],
    alerts: [],
    lastUpdated: null,
  });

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
    const interval = window.setInterval(loadDashboard, 1000);
    return () => window.clearInterval(interval);
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const totalDevices = getSummaryValue(state.summary, ['total_lanterns', 'total_devices', 'total'], state.devices.length);

    const stateCounts = {
      ON: 0,
      DIM: 0,
      OFF: 0,
      FAULT: 0,
      UNKNOWN: 0,
    };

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
    const networkStatus = totalDevices === 0
      ? 'unknown'
      : healthPercentage >= 90
        ? 'healthy'
        : healthPercentage >= 50
          ? 'degraded'
          : 'critical';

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
      latestHeartbeatAt: state.heartbeats
        .map((heartbeat) => getHeartbeatTimeMs(heartbeat))
        .filter(Number.isFinite)
        .sort((a, b) => a - b)
        .at(-1),
    };
  }, [state.alerts, state.devices, state.heartbeats, state.summary]);

  return (
    // Applied solid background for light/dark mode transitioning
    <div className="h-full overflow-y-auto bg-slate-50 p-6 transition-colors duration-300 dark:bg-[#0B1120] sm:p-8 custom-scrollbar">
      
      {/* HEADER */}
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-2xl md:text-3xl font-black tracking-tight text-slate-900 dark:text-white">System Dashboard</h1>
          <p className="mt-2 text-sm font-medium text-slate-500 dark:text-slate-400">Read-only monitoring for lanterns, heartbeats, alerts, and network health.</p>
        </div>
        <div className="rounded-lg border border-slate-200 bg-white px-4 py-2 text-xs font-medium text-slate-500 shadow-sm transition-colors dark:border-slate-800 dark:bg-[#111827] dark:text-slate-400">
          Last update: <span className="font-bold text-slate-900 dark:text-slate-200">{formatTime(state.lastUpdated)}</span>
        </div>
      </div>

      {state.loading && <LoadingState message="Loading dashboard summary..." />}

      {!state.loading && state.error && (
        <div className="mb-6">
          <ErrorState message={state.error} onRetry={loadDashboard} />
        </div>
      )}

      {!state.loading && !state.error && metrics.totalDevices === 0 && (
        <EmptyState
          title="No monitoring data yet"
          message="The dashboard API responded, but no devices or heartbeat records were returned."
        />
      )}

      {!state.loading && metrics.totalDevices > 0 && (
        <>
          <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-4">
            <StatusCard
              icon={<Lightbulb className="h-5 w-5" />}
              title="Total Lanterns"
              value={metrics.totalDevices}
              subtitle="registered"
              tone="cyan"
            />
            <StatusCard
              icon={<Zap className="h-5 w-5" />}
              title="Active (ON + DIM)"
              value={metrics.activeCount}
              subtitle={`${metrics.ON} on, ${metrics.DIM} dim`}
              tone="green"
            />
            <StatusCard
              icon={<AlertTriangle className="h-5 w-5" />}
              title="Issues (FAULT + UNKNOWN)"
              value={metrics.FAULT + metrics.UNKNOWN}
              subtitle={`${metrics.FAULT} fault, ${metrics.UNKNOWN} unknown`}
              tone={metrics.FAULT + metrics.UNKNOWN > 0 ? 'red' : 'slate'}
            />
            <StatusCard
              icon={<RadioTower className="h-5 w-5" />}
              title="OFF (Confirmed)"
              value={metrics.OFF}
              subtitle="intentional"
              tone="amber"
            />
          </div>

          {/* MORNING ANALYTICS REPORT */}
          <div className="mb-8">
            <MorningAnalyticsPanel heartbeatHistory={state.heartbeats} />
          </div>

          {/* API STATUS PANEL */}
          <div className="overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm transition-colors duration-300 dark:border-slate-800 dark:bg-[#111827]">
            <div className="flex items-center gap-2 border-b border-slate-200 bg-slate-50 px-6 py-4 dark:border-slate-800 dark:bg-[#0f172a]">
              <h2 className="text-sm font-bold uppercase tracking-widest text-slate-800 dark:text-slate-300">API Status</h2>
            </div>
            <div className="grid gap-6 p-6 md:grid-cols-3">
              <div className="border-l-[3px] border-amber-500 pl-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Network Health</p>
                <p className="text-base font-black text-slate-900 dark:text-white">
                  {metrics.networkStatus}
                  {metrics.totalDevices > 0 ? ` (${metrics.healthPercentage}%)` : ''}
                </p>
              </div>
              <div className="border-l-[3px] border-cyan-500 pl-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Heartbeat Rows</p>
                <p className="text-base font-black text-slate-900 dark:text-white">{state.heartbeats.length}</p>
              </div>
              <div className="border-l-[3px] border-emerald-500 pl-4">
                <p className="mb-1 text-[11px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">Power Draw</p>
                <p className="text-base font-black text-slate-900 dark:text-white">{metrics.totalPower ? `${metrics.totalPower.toFixed(0)} W` : '-'}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
