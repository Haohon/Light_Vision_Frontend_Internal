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
    const onlineHeartbeats = state.heartbeats.filter(isRecent).length;
    const online = getSummaryValue(state.summary, ['online_count', 'online'], onlineHeartbeats);
    const offline = getSummaryValue(state.summary, ['offline_count', 'offline'], Math.max(totalDevices - online, 0));
    const faultAlerts = getSummaryValue(state.summary, ['fault_count', 'active_faults'], state.alerts.length);
    const totalPower = getSummaryValue(state.summary, ['total_power', 'total_power_w', 'active_power'], 0);
    const healthPercentage = totalDevices > 0 ? Math.round((online / totalDevices) * 100) : 0;
    const networkStatus = totalDevices === 0
      ? 'unknown'
      : healthPercentage >= 90
        ? 'healthy'
        : healthPercentage >= 50
          ? 'degraded'
          : 'critical';

    return {
      totalDevices,
      online,
      offline,
      faultAlerts,
      activeAlerts: state.alerts.length,
      totalPower,
      networkStatus,
      healthPercentage,
      latestHeartbeatAt: state.heartbeats.map(getUpdatedAt).filter(Boolean).sort().at(-1),
    };
  }, [state.alerts, state.devices.length, state.heartbeats, state.summary]);

  return (
    <div className="h-full overflow-auto bg-slate-950 p-6 text-white sm:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">System Dashboard</h1>
          <p className="mt-2 text-slate-400">Read-only monitoring for lanterns, heartbeats, alerts, and network health.</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-slate-400">
          Last update: <span className="text-slate-100">{formatTime(state.lastUpdated)}</span>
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
          <div className="mb-8 grid grid-cols-1 gap-4 md:grid-cols-2 xl:grid-cols-3">
            <StatusCard
              icon={<Lightbulb className="h-5 w-5" />}
              title="Total Lanterns"
              value={metrics.totalDevices}
              subtitle="registered"
              tone="cyan"
            />
            <StatusCard
              icon={<Zap className="h-5 w-5" />}
              title="Online"
              value={metrics.online}
              subtitle="heartbeat"
              tone="green"
            />
            <StatusCard
              icon={<RadioTower className="h-5 w-5" />}
              title="Offline"
              value={metrics.offline}
              subtitle="threshold"
              tone="slate"
            />
            <StatusCard
              icon={<AlertTriangle className="h-5 w-5" />}
              title="Active Alerts"
              value={metrics.activeAlerts}
              subtitle={`${metrics.faultAlerts} faults`}
              tone={metrics.activeAlerts > 0 ? 'red' : 'slate'}
            />
            <StatusCard
              icon={<MapPin className="h-5 w-5" />}
              title="Known Locations"
              value={state.devices.filter((device) => device.lat != null && device.lon != null).length}
              subtitle="map-ready"
              tone="amber"
            />
            <StatusCard
              icon={<Clock3 className="h-5 w-5" />}
              title="Latest Heartbeat"
              value={formatTime(metrics.latestHeartbeatAt)}
              tone="slate"
            />
          </div>

          <div className="rounded-2xl border border-white/10 bg-slate-900/80 shadow-xl">
            <div className="border-b border-white/10 px-5 py-4">
              <h2 className="font-semibold text-slate-100">API Status</h2>
            </div>
            <div className="grid gap-4 p-5 text-sm text-slate-400 md:grid-cols-3">
              <div>
                <p className="text-slate-500">Network Health</p>
                <p className="mt-1 font-medium text-slate-100">
                  {metrics.networkStatus}
                  {metrics.totalDevices > 0 ? ` (${metrics.healthPercentage}%)` : ''}
                </p>
              </div>
              <div>
                <p className="text-slate-500">Heartbeat Rows</p>
                <p className="mt-1 font-medium text-slate-100">{state.heartbeats.length}</p>
              </div>
              <div>
                <p className="text-slate-500">Power Draw</p>
                <p className="mt-1 font-medium text-slate-100">{metrics.totalPower ? `${metrics.totalPower.toFixed(0)} W` : '-'}</p>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
