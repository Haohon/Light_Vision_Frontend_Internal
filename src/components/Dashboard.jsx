// src/components/Dashboard.jsx
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock3, Lightbulb, MapPin, RadioTower, Zap } from 'lucide-react';
import { asArray } from '../api/client';
import { getDashboardSummary } from '../api/analytics';
import { getLatestHeartbeats, listDevices } from '../api/devices';
import { listActiveAlerts } from '../api/alerts';
import StatusCard from './common/StatusCard';
import LoadingState from './common/LoadingState';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import MorningAnalyticsPanel from './MorningAnalyticsPanel';
import { calculateLanternState, isHeartbeatRecent } from '../utils/lanternStatus';

const OFFLINE_THRESHOLD_MS = 30 * 60 * 1000;

const getUpdatedAt = (row) => (
  row?.updated_at ||
  row?.updatedAt ||
  row?.created_at ||
  row?.createdAt ||
  row?.last_seen ||
  row?.last_heartbeat ||
  row?.registered_at
);

const isRecent = (row) => {
  const timestamp = Date.parse(getUpdatedAt(row));
  return Number.isFinite(timestamp) && Date.now() - timestamp <= OFFLINE_THRESHOLD_MS;
};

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
    setState((current) => ({ ...current, loading: true, error: null }));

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
  }, [loadDashboard]);

  const metrics = useMemo(() => {
    const totalDevices = getSummaryValue(state.summary, ['total_lanterns', 'total_devices', 'total'], state.devices.length);

    // Calculate state counts from heartbeats using proper priority logic
    const stateCounts = {
      ON: 0,
      DIM: 0,
      OFF: 0,
      FAULT: 0,
      UNKNOWN: 0,
    };

    // Deduplicate heartbeats by device to count each lantern only once
    const seenDevices = new Set();

    state.heartbeats.forEach((heartbeat) => {
      const deviceId = heartbeat.node_id || heartbeat.eui64 || heartbeat.lantern_id || heartbeat.id;

      // Skip if we've already processed this device
      if (seenDevices.has(deviceId)) {
        return;
      }
      seenDevices.add(deviceId);

      const stateInfo = calculateLanternState(heartbeat);
      stateCounts[stateInfo.state] = (stateCounts[stateInfo.state] || 0) + 1;
    });

    const activeCount = stateCounts.ON + stateCounts.DIM;
    const countedDevices = stateCounts.ON + stateCounts.DIM + stateCounts.OFF + stateCounts.FAULT + stateCounts.UNKNOWN;
    const missingDevices = Math.max(0, totalDevices - countedDevices);
    const unhealthyCount = stateCounts.FAULT + stateCounts.UNKNOWN + missingDevices;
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
      latestHeartbeatAt: state.heartbeats.map(getUpdatedAt).filter(Boolean).sort().at(-1),
    };
  }, [state.alerts, state.devices.length, state.heartbeats, state.summary]);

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