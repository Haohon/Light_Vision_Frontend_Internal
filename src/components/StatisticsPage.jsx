import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  BarChart,
  Bar,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  Legend,
  PieChart,
  Pie,
  Cell,
  ResponsiveContainer,
  LineChart,
  Line,
} from 'recharts';
import { AlertTriangle, TrendingDown, Clock, Activity, RefreshCw, Calendar } from 'lucide-react';
import { asArray } from '../api/client';
import { getDashboardSummary } from '../api/analytics';
import { getLatestHeartbeats, listDevices } from '../api/devices';
import { listActiveAlerts } from '../api/alerts';
import { getLastNightStart, getLastNightEnd, generateMorningReport } from '../utils/analyticsInterpreter';
import { calculateLanternState, getHeartbeatTimeMs } from '../utils/lanternStatus';
import LoadingState from './common/LoadingState';
import ErrorState from './common/ErrorState';

/**
 * Calculate time range based on period
 */
function getTimeRange(period) {
  const end = new Date();
  end.setHours(23, 59, 59, 999);
  
  const start = new Date(end);
  
  if (period === 'today') {
    start.setHours(0, 0, 0, 0);
  } else if (period === '7days') {
    start.setDate(start.getDate() - 6);
    start.setHours(0, 0, 0, 0);
  } else if (period === '30days') {
    start.setDate(start.getDate() - 29);
    start.setHours(0, 0, 0, 0);
  } else if (period === 'night') {
    return { start: getLastNightStart(), end: getLastNightEnd() };
  }
  
  return { start, end };
}

/**
 * Index heartbeats by all possible key variations (matches Dashboard working logic)
 */
function indexLatestHeartbeatByNodeKey(rows = []) {
  return rows.reduce((acc, row) => {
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
}

/**
 * Calculate LIVE/CURRENT metrics (matches Dashboard working logic)
 */
function calculateLiveMetrics(heartbeats = [], devices = [], summary = null) {
  const stateCounts = { ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0 };

  // Index heartbeats by all key variations
  const heartbeatByKey = indexLatestHeartbeatByNodeKey(heartbeats);

  // Use devices if available, otherwise use heartbeats
  const lanternsList = devices.length ? devices : Array.from(heartbeatByKey.values());

  // Count each device's state
  lanternsList.forEach((device) => {
    const nodeKey = device?.node_id || device?.eui64 || device?.lantern_id || device?.id;
    const heartbeat = heartbeatByKey.get(String(nodeKey)) || heartbeatByKey.get(String(device.eui64));
    const stateInfo = calculateLanternState(heartbeat);
    stateCounts[stateInfo.state] = (stateCounts[stateInfo.state] || 0) + 1;
  });

  // Get total from summary or fallback to count
  const totalDevices = summary?.total_lanterns || summary?.total_devices || summary?.total || lanternsList.length;
  
  // Add missing devices to UNKNOWN
  const countedDevices = stateCounts.ON + stateCounts.DIM + stateCounts.OFF + stateCounts.FAULT + stateCounts.UNKNOWN;
  const missingDevices = Math.max(0, totalDevices - countedDevices);
  stateCounts.UNKNOWN += missingDevices;

  const active = stateCounts.ON + stateCounts.DIM;
  const healthPercent = totalDevices > 0 ? Math.round((active / totalDevices) * 100) : 0;

  return { total: totalDevices, ...stateCounts, active, healthPercent };
}

/**
 * Group heartbeats by hour and count lanterns per state
 */
function groupByHour(heartbeats, start, end) {
  const buckets = [];
  const c = new Date(start);
  
  while (c <= end) {
    const nextHour = new Date(c);
    nextHour.setHours(nextHour.getHours() + 1);
    
    const label = `${String(c.getHours()).padStart(2, '0')}:00`;
    let ON = 0, DIM = 0, OFF = 0, FAULT = 0, UNKNOWN = 0;

    (heartbeats || []).forEach((hb) => {
      const hbTime = new Date(hb.ts_ms || hb.reported_time || hb.ts || Date.now());
      if (hbTime >= c && hbTime < nextHour) {
        const state = calculateLanternState(hb).state;
        switch (state) {
          case 'ON': ON++; break;
          case 'DIM': DIM++; break;
          case 'OFF': OFF++; break;
          case 'FAULT': FAULT++; break;
          case 'UNKNOWN': UNKNOWN++; break;
        }
      }
    });

    buckets.push({ label, ON, DIM, OFF, FAULT, UNKNOWN });
    c.setHours(c.getHours() + 1);
  }

  return buckets;
}

/**
 * Calculate zone/area metrics with proper grouping
 */
function getZoneMetrics(heartbeats, devices) {
  const zones = {};
  const heartbeatByKey = indexLatestHeartbeatByNodeKey(heartbeats);

  (devices || []).forEach((d) => {
    // Try multiple field names for zone/parliament/area grouping
    const zone = d.parliament || d.parliament_id || d.area || d.constituency || d.district || d.jalan_id || d.group_id || d.zone || 'Unknown';
    if (!zones[zone]) zones[zone] = { total: 0, active: 0, faults: 0 };
    zones[zone].total++;
  });

  (heartbeats || []).forEach((hb) => {
    const device = (devices || []).find((d) => {
      const keys = [d.lantern_id, d.node_id, d.eui64, d.id].filter(Boolean).map(String);
      const hbKeys = [hb.lantern_id, hb.node_id, hb.eui64, hb.id].filter(Boolean).map(String);
      return keys.some((k) => hbKeys.includes(k));
    });
    
    if (!device) return;
    const zone = device.parliament || device.parliament_id || device.area || device.constituency || device.district || device.jalan_id || device.group_id || device.zone || 'Unknown';
    const state = calculateLanternState(hb).state;

    if (!zones[zone]) zones[zone] = { total: 0, active: 0, faults: 0 };
    if (state === 'ON' || state === 'DIM') zones[zone].active++;
    else if (state === 'FAULT') zones[zone].faults++;
  });

  return Object.entries(zones)
    .map(([zone, m]) => ({ 
      zone, 
      total: m.total, 
      active: m.active, 
      faults: m.faults, 
      rate: m.total > 0 ? Math.round((m.active / m.total) * 100) : 0 
    }))
    .sort((a, b) => b.rate - a.rate); // Sort by success rate descending
}

/**
 * Calculate parliament-level statistics
 */
function getParliamentStats(heartbeats, devices) {
  const parliaments = {};
  const heartbeatByKey = indexLatestHeartbeatByNodeKey(heartbeats);

  (devices || []).forEach((d) => {
    const parliament = d.parliament || d.parliament_id || d.area || d.constituency || d.district || 'Unknown';
    if (!parliaments[parliament]) {
      parliaments[parliament] = { total: 0, ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0, energy: 0 };
    }
    parliaments[parliament].total++;
  });

  (heartbeats || []).forEach((hb) => {
    const device = (devices || []).find((d) => {
      const keys = [d.lantern_id, d.node_id, d.eui64, d.id].filter(Boolean).map(String);
      const hbKeys = [hb.lantern_id, hb.node_id, hb.eui64, hb.id].filter(Boolean).map(String);
      return keys.some((k) => hbKeys.includes(k));
    });
    
    if (!device) return;
    const parliament = device.parliament || device.parliament_id || device.area || device.constituency || device.district || 'Unknown';
    const state = calculateLanternState(hb).state;
    const power = Number(hb.pwr ?? hb.power ?? hb.powerW ?? hb.power_consumption ?? 0);

    if (!parliaments[parliament]) parliaments[parliament] = { total: 0, ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0, energy: 0 };
    parliaments[parliament][state] = (parliaments[parliament][state] || 0) + 1;
    parliaments[parliament].energy += power / 1000; // Convert W to kW
  });

  return Object.entries(parliaments)
    .map(([name, stats]) => ({
      parliament: name,
      total: stats.total,
      ON: stats.ON,
      OFF: stats.OFF,
      FAULT: stats.FAULT,
      UNKNOWN: stats.UNKNOWN,
      powerCut: stats.OFF + stats.FAULT,
      energy: Math.round(stats.energy * 100) / 100,
      missingReports: stats.UNKNOWN,
    }))
    .sort((a, b) => b.energy - a.energy); // Sort by energy descending
}

/**
 * Get faulty lanterns
 */
function getFaultyLanterns(heartbeats, devices) {
  const heartbeatByKey = indexLatestHeartbeatByNodeKey(heartbeats);
  const faulty = [];

  (devices || []).forEach((d) => {
    const keys = [d.lantern_id, d.node_id, d.eui64, d.id].filter(Boolean).map(String);
    const hb = keys.map((k) => heartbeatByKey.get(k)).find(Boolean);
    
    if (!hb) return;
    const state = calculateLanternState(hb).state;
    
    if (state === 'FAULT' || state === 'OFF') {
      faulty.push({
        lanternId: d.lantern_id || d.node_id || d.id || '—',
        eui64: d.eui64 || '—',
        parliament: d.parliament || d.parliament_id || d.area || '—',
        group: d.jalan_id || d.group_id || d.zone || '—',
        status: state,
      });
    }
  });

  return faulty.slice(0, 10); // Return top 10 faulty lanterns
}

/**
 * Calculate energy usage by hour
 */
function calculateEnergyByHour(heartbeats, start, end) {
  const buckets = [];
  const c = new Date(start);
  
  while (c <= end) {
    const nextHour = new Date(c);
    nextHour.setHours(nextHour.getHours() + 1);
    
    const label = `${String(c.getHours()).padStart(2, '0')}:00`;
    let energy = 0;

    (heartbeats || []).forEach((hb) => {
      const hbTime = new Date(hb.ts_ms || hb.reported_time || hb.ts || Date.now());
      if (hbTime >= c && hbTime < nextHour) {
        const power = Number(hb.pwr ?? hb.power ?? hb.powerW ?? hb.power_consumption ?? 0);
        energy += power; // Simplified: sum power readings (1 per hour ~= W/hour)
      }
    });

    buckets.push({ label, energy: Math.round(energy / 1000) }); // Convert to kW
    c.setHours(c.getHours() + 1);
  }

  return buckets;
}

/**
 * Calculate total energy and metrics for a period
 */
function calculateEnergyMetrics(heartbeats, start, end) {
  let totalEnergy = 0;
  let maxPower = 0;
  let powerReadings = 0;
  
  (heartbeats || []).forEach((hb) => {
    const hbTime = new Date(hb.ts_ms || hb.reported_time || hb.ts || Date.now());
    if (hbTime >= start && hbTime <= end) {
      const power = Number(hb.pwr ?? hb.power ?? hb.powerW ?? hb.power_consumption ?? 0);
      totalEnergy += power;
      maxPower = Math.max(maxPower, power);
      powerReadings++;
    }
  });

  const avgPower = powerReadings > 0 ? totalEnergy / powerReadings : 0;
  const totalEnergyKwh = totalEnergy / 1000; // Simplified conversion
  const avgPowerMw = avgPower / 1000;
  const maxDemandMw = maxPower / 1000;

  return {
    totalEnergyKwh: Math.round(totalEnergyKwh * 100) / 100,
    avgPowerMw: Math.round(avgPowerMw * 100) / 100,
    maxDemandMw: Math.round(maxDemandMw * 100) / 100,
    efficiency: totalEnergyKwh > 0 ? Math.round((totalEnergyKwh / (heartbeats.length || 1)) * 100) / 100 : 0,
  };
}

/**
 * Create status overview chart data
 */
function createStatusOverviewData(liveMetrics) {
  return [
    { name: 'Total Lanterns', value: liveMetrics.total, fill: '#06b6d4' },
    { name: 'Lantern ON', value: liveMetrics.ON, fill: '#10b981' },
    { name: 'Lantern DIM', value: liveMetrics.DIM, fill: '#f59e0b' },
    { name: 'Lantern OFF', value: liveMetrics.OFF, fill: '#64748b' },
    { name: 'Lantern Faulty', value: liveMetrics.FAULT, fill: '#ef4444' },
    { name: 'Lantern Blackout', value: liveMetrics.UNKNOWN, fill: '#a1a5ab' },
  ];
}

export default function StatisticsPage() {
  const [state, setState] = useState({ loading: true, error: null, summary: null, devices: [], heartbeats: [], alerts: [], lastUpdated: null });
  const [period, setPeriod] = useState('night'); // 'today', '7days', '30days', 'night'

  const loadData = useCallback(async () => {
    setState((s) => ({ ...s, loading: !s.lastUpdated, error: null }));

    try {
      const [summaryRes, devicesRes, heartbeatRes, alertsRes] = await Promise.allSettled([
        getDashboardSummary(),
        listDevices(),
        getLatestHeartbeats(),
        listActiveAlerts(),
      ]);

      setState({
        loading: false,
        error: null,
        summary: summaryRes.status === 'fulfilled' ? summaryRes.value : null,
        devices: devicesRes.status === 'fulfilled' ? asArray(devicesRes.value) : [],
        heartbeats: heartbeatRes.status === 'fulfilled' ? asArray(heartbeatRes.value) : [],
        alerts: alertsRes.status === 'fulfilled' ? asArray(alertsRes.value) : [],
        lastUpdated: new Date().toISOString(),
      });
    } catch (err) {
      setState((s) => ({ ...s, loading: false, error: err.message || 'Failed to load data' }));
    }
  }, []);

  useEffect(() => {
    loadData();
    const interval = setInterval(loadData, 30000);
    return () => clearInterval(interval);
  }, [loadData]);

  // Current/Live metrics
  const liveMetrics = useMemo(() => calculateLiveMetrics(state.heartbeats, state.devices, state.summary), [state.heartbeats, state.devices, state.summary]);
  const statusOverviewData = useMemo(() => createStatusOverviewData(liveMetrics), [liveMetrics]);

  // Period metrics
  const timeRange = useMemo(() => getTimeRange(period), [period]);
  const nightStart = useMemo(() => timeRange.start, [timeRange]);
  const nightEnd = useMemo(() => timeRange.end, [timeRange]);
  const nightReport = useMemo(() => generateMorningReport(state.heartbeats), [state.heartbeats]);
  const timelineData = useMemo(() => groupByHour(state.heartbeats, nightStart, nightEnd), [state.heartbeats, nightStart, nightEnd]);
  const energyByHour = useMemo(() => calculateEnergyByHour(state.heartbeats, nightStart, nightEnd), [state.heartbeats, nightStart, nightEnd]);
  const energyMetrics = useMemo(() => calculateEnergyMetrics(state.heartbeats, nightStart, nightEnd), [state.heartbeats, nightStart, nightEnd]);
  const zoneMetrics = useMemo(() => getZoneMetrics(state.heartbeats, state.devices), [state.heartbeats, state.devices]);
  const parliamentStats = useMemo(() => getParliamentStats(state.heartbeats, state.devices), [state.heartbeats, state.devices]);
  const faultyLanterns = useMemo(() => getFaultyLanterns(state.heartbeats, state.devices), [state.heartbeats, state.devices]);

  const nightPieData = useMemo(() => {
    const m = nightReport?.metrics || {};
    const total = (m.ON || 0) + (m.DIM || 0) + (m.FAULT || 0) + (m.OFF || 0) + (m.UNKNOWN || 0);
    return [
      { name: 'Successfully ON', value: m.ON || 0, fill: '#10b981', percent: total > 0 ? Math.round((m.ON / total) * 100) : 0 },
      { name: 'Failed ON', value: m.FAULT || 0, fill: '#ef4444', percent: total > 0 ? Math.round((m.FAULT / total) * 100) : 0 },
      { name: 'Unexpected OFF', value: m.OFF || 0, fill: '#f59e0b', percent: total > 0 ? Math.round((m.OFF / total) * 100) : 0 },
      { name: 'DIM', value: m.DIM || 0, fill: '#8b5cf6', percent: total > 0 ? Math.round((m.DIM / total) * 100) : 0 },
      { name: 'Data Not Updated', value: m.UNKNOWN || 0, fill: '#a1a5ab', percent: total > 0 ? Math.round((m.UNKNOWN / total) * 100) : 0 },
    ].filter((d) => d.value > 0);
  }, [nightReport]);

  if (state.loading) return <LoadingState message="Loading statistics..." />;

  if (state.error) {
    return (
      <div className="h-full overflow-y-auto bg-slate-50 p-6 dark:bg-[#0B1120]">
        <ErrorState message={state.error} onRetry={loadData} />
      </div>
    );
  }

  return (
    <div className="h-full overflow-y-auto bg-slate-50 p-6 dark:bg-[#0B1120] custom-scrollbar">
      <div className="max-w-full space-y-6">
        {/* HEADER */}
        <div className="flex flex-col gap-2 lg:flex-row lg:items-center lg:justify-between">
          <div>
            <h1 className="text-3xl font-black text-slate-900 dark:text-white">Lighting Network Statistics</h1>
            <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">Real-time monitoring and historical analysis</p>
          </div>
          <div className="flex items-center gap-3">
            <button
              onClick={loadData}
              className="flex items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 transition hover:bg-slate-50 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-300 dark:hover:bg-slate-800"
            >
              <RefreshCw className="h-4 w-4" />
              Refresh
            </button>
            <div className="text-right text-sm font-medium text-slate-600 dark:text-slate-400">
              <div>Last updated</div>
              <div className="text-xs text-slate-500">{state.lastUpdated ? new Date(state.lastUpdated).toLocaleTimeString() : '—'}</div>
            </div>
          </div>
        </div>

        {/* ===== TIME PERIOD SELECTOR ===== */}
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Today', value: 'today' },
            { label: '7 Days', value: '7days' },
            { label: '30 Days', value: '30days' },
            { label: 'Last Night', value: 'night' },
          ].map((opt) => (
            <button
              key={opt.value}
              onClick={() => setPeriod(opt.value)}
              className={`px-4 py-2 rounded-lg font-semibold text-sm transition ${
                period === opt.value
                  ? 'bg-blue-600 text-white'
                  : 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-300 dark:hover:bg-slate-700'
              }`}
            >
              {opt.label}
            </button>
          ))}
        </div>

        {/* ===== STATUS OVERVIEW CHART ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="h-5 w-5 text-blue-500" />
            Lantern Status Overview
          </h2>
          <div style={{ height: 300 }}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={statusOverviewData}>
                <CartesianGrid strokeDasharray="3 3" />
                <XAxis dataKey="name" tick={{ fontSize: 11 }} angle={-45} textAnchor="end" height={100} />
                <YAxis label={{ value: 'Number of Lanterns', angle: -90, position: 'insideLeft' }} />
                <Tooltip />
                <Bar dataKey="value" fill="#3b82f6">
                  {statusOverviewData.map((entry, index) => (
                    <Cell key={`cell-${index}`} fill={entry.fill} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </div>
        </div>

        {/* ===== LIVE METRICS SECTION ===== */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="h-5 w-5 text-emerald-500" />
            Current Status (Live Data)
          </h2>

          {/* Live KPI Grid */}
          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-6">
            {[
              { label: 'Total', value: liveMetrics.total, color: 'cyan', icon: '💡' },
              { label: 'ON', value: liveMetrics.ON, color: 'emerald', icon: '✓' },
              { label: 'DIM', value: liveMetrics.DIM, color: 'amber', icon: '◐' },
              { label: 'OFF', value: liveMetrics.OFF, color: 'slate', icon: '○' },
              { label: 'FAULT', value: liveMetrics.FAULT, color: 'red', icon: '⚠' },
              { label: 'NO DATA', value: liveMetrics.UNKNOWN, color: 'slate', icon: '?' },
            ].map((kpi, i) => {
              const colorMap = {
                cyan: 'border-cyan-200 bg-cyan-50 dark:border-cyan-900/30 dark:bg-cyan-950/20 text-cyan-700 dark:text-cyan-400',
                emerald: 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/30 dark:bg-emerald-950/20 text-emerald-700 dark:text-emerald-400',
                amber: 'border-amber-200 bg-amber-50 dark:border-amber-900/30 dark:bg-amber-950/20 text-amber-700 dark:text-amber-400',
                red: 'border-red-200 bg-red-50 dark:border-red-900/30 dark:bg-red-950/20 text-red-700 dark:text-red-400',
                slate: 'border-slate-200 bg-slate-50 dark:border-slate-700 dark:bg-slate-800 text-slate-700 dark:text-slate-400',
              };
              return (
                <div key={i} className={`rounded-lg border p-3 ${colorMap[kpi.color]}`}>
                  <div className="flex items-center justify-between">
                    <div>
                      <p className="text-xs font-bold uppercase tracking-wider opacity-70">{kpi.label}</p>
                      <p className="mt-2 text-3xl font-black">{kpi.value}</p>
                    </div>
                    <div className="text-2xl opacity-50">{kpi.icon}</div>
                  </div>
                </div>
              );
            })}
          </div>

          {/* System Health */}
          <div className="rounded-lg bg-slate-100 p-4 dark:bg-slate-800">
            <div className="flex items-center justify-between mb-2">
              <span className="text-sm font-semibold text-slate-900 dark:text-white">System Health</span>
              <span className="text-sm font-bold text-slate-700 dark:text-slate-300">{liveMetrics.healthPercent}%</span>
            </div>
            <div className="h-3 bg-slate-300 rounded-full overflow-hidden dark:bg-slate-700">
              <div
                className={`h-full transition-all ${
                  liveMetrics.healthPercent >= 90
                    ? 'bg-emerald-500'
                    : liveMetrics.healthPercent >= 70
                    ? 'bg-amber-500'
                    : 'bg-red-500'
                }`}
                style={{ width: `${liveMetrics.healthPercent}%` }}
              />
            </div>
          </div>
        </div>

        {/* ===== PERIOD STATISTICS SECTION ===== */}
        <div className="space-y-4 rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Clock className="h-5 w-5 text-indigo-500" />
            {period === 'today' ? 'Today Statistics' : period === '7days' ? '7 Days Statistics' : period === '30days' ? '30 Days Statistics' : 'Last Night Statistics'}
          </h2>
          <p className="text-xs text-slate-500 dark:text-slate-400">
            {nightStart.toLocaleString()} — {nightEnd.toLocaleString()}
          </p>

          {/* Charts */}
          <div className="grid gap-6 lg:grid-cols-2">
            {/* Timeline */}
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Hourly Distribution</h3>
              <div style={{ height: 250 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <BarChart data={timelineData}>
                    <CartesianGrid strokeDasharray="3 3" />
                    <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                    <YAxis />
                    <Tooltip />
                    <Legend />
                    <Bar dataKey="ON" fill="#10b981" />
                    <Bar dataKey="DIM" fill="#f59e0b" />
                    <Bar dataKey="FAULT" fill="#ef4444" />
                    <Bar dataKey="UNKNOWN" fill="#a1a5ab" />
                    <Bar dataKey="OFF" fill="#64748b" />
                  </BarChart>
                </ResponsiveContainer>
              </div>
            </div>

            {/* Pie */}
            <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
              <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">State Distribution</h3>
              <div style={{ height: 250 }}>
                <ResponsiveContainer width="100%" height="100%">
                  <PieChart>
                    <Pie data={nightPieData} cx="50%" cy="50%" outerRadius={70} dataKey="value" label>
                      {nightPieData.map((d, i) => (
                        <Cell key={i} fill={d.fill} />
                      ))}
                    </Pie>
                    <Tooltip />
                  </PieChart>
                </ResponsiveContainer>
              </div>
            </div>
          </div>

          {/* Night KPIs */}
          <div className="grid gap-3 sm:grid-cols-3">
            {[
              { label: 'Active (ON+DIM)', value: (nightReport?.metrics?.ON || 0) + (nightReport?.metrics?.DIM || 0), color: 'emerald' },
              { label: 'Issues (FAULT+UNKNOWN)', value: (nightReport?.metrics?.FAULT || 0) + (nightReport?.metrics?.UNKNOWN || 0), color: 'red' },
              { label: 'Total Energy', value: `${energyMetrics.totalEnergyKwh.toLocaleString()} kWh`, color: 'amber' },
            ].map((m, i) => (
              <div
                key={i}
                className={`rounded-lg border ${
                  m.color === 'emerald'
                    ? 'border-emerald-200 bg-emerald-50 dark:border-emerald-900/30 dark:bg-emerald-950/20'
                    : m.color === 'red'
                    ? 'border-red-200 bg-red-50 dark:border-red-900/30 dark:bg-red-950/20'
                    : 'border-amber-200 bg-amber-50 dark:border-amber-900/30 dark:bg-amber-950/20'
                } p-4`}
              >
                <p
                  className={`text-xs font-bold uppercase tracking-wider ${
                    m.color === 'emerald'
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : m.color === 'red'
                      ? 'text-red-600 dark:text-red-400'
                      : 'text-amber-600 dark:text-amber-400'
                  }`}
                >
                  {m.label}
                </p>
                <p className="mt-2 text-2xl font-black text-slate-900 dark:text-white">{m.value}</p>
              </div>
            ))}
          </div>
        </div>

        {/* ===== ENERGY USAGE ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white">Energy Usage (Last Night)</h2>
          
          {/* Energy metrics cards */}
          <div className="grid gap-4 sm:grid-cols-4 mb-6">
            {[
              { label: 'Total Energy', value: `${energyMetrics.totalEnergyKwh.toLocaleString()}`, unit: 'kWh', color: 'cyan' },
              { label: 'Avg Power', value: `${energyMetrics.avgPowerMw.toLocaleString()}`, unit: 'MW', color: 'blue' },
              { label: 'Max Demand', value: `${energyMetrics.maxDemandMw.toLocaleString()}`, unit: 'MW', color: 'indigo' },
              { label: 'Efficiency', value: `${energyMetrics.efficiency.toLocaleString()}`, unit: 'kWh/lantern', color: 'violet' },
            ].map((m, i) => {
              const colorMap = {
                cyan: 'border-cyan-200 bg-cyan-50 dark:border-cyan-900/30 dark:bg-cyan-950/20 text-cyan-700 dark:text-cyan-400',
                blue: 'border-blue-200 bg-blue-50 dark:border-blue-900/30 dark:bg-blue-950/20 text-blue-700 dark:text-blue-400',
                indigo: 'border-indigo-200 bg-indigo-50 dark:border-indigo-900/30 dark:bg-indigo-950/20 text-indigo-700 dark:text-indigo-400',
                violet: 'border-violet-200 bg-violet-50 dark:border-violet-900/30 dark:bg-violet-950/20 text-violet-700 dark:text-violet-400',
              };
              return (
                <div key={i} className={`rounded-lg border p-3 ${colorMap[m.color]}`}>
                  <p className="text-xs font-bold uppercase tracking-wider opacity-70">{m.label}</p>
                  <div className="mt-2 flex items-baseline gap-1">
                    <p className="text-2xl font-black">{m.value}</p>
                    <p className="text-xs font-semibold opacity-70">{m.unit}</p>
                  </div>
                </div>
              );
            })}
          </div>

          {/* Energy timeline chart */}
          <div className="rounded-lg border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
            <h3 className="mb-3 text-sm font-bold text-slate-900 dark:text-white">Hourly Energy Consumption</h3>
            <div style={{ height: 250 }}>
              <ResponsiveContainer width="100%" height="100%">
                <BarChart data={energyByHour}>
                  <CartesianGrid strokeDasharray="3 3" />
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis label={{ value: 'Energy (kW)', angle: -90, position: 'insideLeft' }} />
                  <Tooltip />
                  <Bar dataKey="energy" fill="#3b82f6" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        {/* ===== ZONE PERFORMANCE ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white">Zone Performance</h2>
          <div className="space-y-3 max-h-96 overflow-y-auto">
            {zoneMetrics.length === 0 ? (
              <p className="text-sm text-slate-500">No zone data</p>
            ) : (
              zoneMetrics.map((zone, i) => (
                <div key={i} className="rounded-lg border border-slate-100 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900">
                  <div className="flex items-center justify-between mb-2">
                    <div>
                      <p className="font-semibold text-slate-900 dark:text-white">{zone.zone}</p>
                      <p className="text-xs text-slate-500">{zone.active} of {zone.total} active</p>
                    </div>
                    <p className={`text-lg font-black ${zone.rate >= 90 ? 'text-emerald-600' : zone.rate >= 70 ? 'text-amber-600' : 'text-red-600'}`}>
                      {zone.rate}%
                    </p>
                  </div>
                  <div className="h-2 bg-slate-300 rounded-full overflow-hidden dark:bg-slate-700">
                    <div
                      className={`h-full transition-all ${zone.rate >= 90 ? 'bg-emerald-500' : zone.rate >= 70 ? 'bg-amber-500' : 'bg-red-500'}`}
                      style={{ width: `${zone.rate}%` }}
                    />
                  </div>
                </div>
              ))
            )}
          </div>
        </div>

        {/* ===== RECENT ALERTS ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-orange-500" />
            Recent Alerts
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">#</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Lantern</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Issue</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Time</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Status</th>
                </tr>
              </thead>
              <tbody>
                {(state.alerts || []).length === 0 ? (
                  <tr>
                    <td colSpan="5" className="text-center px-3 py-4 text-slate-500">
                      No active alerts
                    </td>
                  </tr>
                ) : (
                  (state.alerts || []).slice(0, 10).map((alert, i) => {
                    const lanternId = alert.lantern_id || alert.node_id || alert.device_id || alert.eui64 || alert.id || '—';
                    const issue = alert.message || alert.description || alert.type || alert.alert_type || alert.reason || '—';
                    const time = alert.ts_ms || alert.timestamp || alert.created_at || alert.createdAt || alert.reportedTime || null;
                    const timeStr = time ? new Date(time).toLocaleTimeString() : '—';
                    
                    return (
                      <tr key={i} className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                        <td className="px-3 py-2 text-slate-600 dark:text-slate-400 text-xs">{i + 1}</td>
                        <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white text-sm">{lanternId}</td>
                        <td className="px-3 py-2 text-slate-700 dark:text-slate-300 text-sm">{issue}</td>
                        <td className="px-3 py-2 text-slate-500 dark:text-slate-400 text-xs">{timeStr}</td>
                        <td className="px-3 py-2">
                          <span className="inline-block rounded px-2 py-1 text-xs font-bold text-white bg-orange-500">Active</span>
                        </td>
                      </tr>
                    );
                  })
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ===== LANTERN FAULT LIST ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <AlertTriangle className="h-5 w-5 text-red-500" />
            Lantern Fault List
          </h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Lantern ID</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">EUI64</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Parliament</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Group</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Status</th>
                </tr>
              </thead>
              <tbody>
                {faultyLanterns.length === 0 ? (
                  <tr>
                    <td colSpan="5" className="text-center px-3 py-4 text-slate-500">
                      No active lantern faults detected
                    </td>
                  </tr>
                ) : (
                  faultyLanterns.map((lantern, i) => (
                    <tr key={i} className="border-b border-slate-100 dark:border-slate-800 hover:bg-red-50 dark:hover:bg-red-950/20">
                      <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{lantern.lanternId}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400 text-xs font-mono">{lantern.eui64}</td>
                      <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{lantern.parliament}</td>
                      <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{lantern.group}</td>
                      <td className="px-3 py-2">
                        <span className={`inline-block rounded px-2 py-1 text-xs font-bold text-white ${lantern.status === 'FAULT' ? 'bg-red-500' : 'bg-orange-500'}`}>
                          {lantern.status}
                        </span>
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>

        {/* ===== ENERGY BY PARLIAMENT ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white flex items-center gap-2">
            <Activity className="h-5 w-5 text-amber-500" />
            Energy by Parliament
          </h2>
          <div className="space-y-4">
            {parliamentStats.map((parliament, i) => (
              <div key={i} className="rounded-lg border border-slate-100 bg-slate-50 p-4 dark:border-slate-800 dark:bg-slate-900">
                <div className="flex items-center justify-between mb-2">
                  <span className="font-semibold text-slate-900 dark:text-white">{parliament.parliament}</span>
                  <span className="text-lg font-black text-blue-600 dark:text-blue-400">{parliament.energy.toLocaleString()} kWh</span>
                </div>
                <div className="h-2 bg-slate-300 rounded-full overflow-hidden dark:bg-slate-700">
                  <div
                    className="h-full bg-green-500 transition-all"
                    style={{ width: `${Math.min(100, (parliament.energy / (parliamentStats[0]?.energy || 1)) * 100)}%` }}
                  />
                </div>
                <p className="mt-2 text-xs text-slate-600 dark:text-slate-400">{parliament.total} lanterns • {parliament.ON} on</p>
              </div>
            ))}
          </div>
        </div>

        {/* ===== PARLIAMENT STATISTICS TABLE ===== */}
        <div className="rounded-xl border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
          <h2 className="mb-4 text-xl font-bold text-slate-900 dark:text-white">Parliament Statistics</h2>
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-200 dark:border-slate-700">
                <tr>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Parliament</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Total</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">ON</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">OFF</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Faulty</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Power Cut</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Energy (kWh)</th>
                  <th className="text-left px-3 py-2 font-bold text-slate-900 dark:text-white">Missing Reports</th>
                </tr>
              </thead>
              <tbody>
                {parliamentStats.map((parliament, i) => (
                  <tr key={i} className="border-b border-slate-100 dark:border-slate-800 hover:bg-slate-50 dark:hover:bg-slate-800/50">
                    <td className="px-3 py-2 font-semibold text-slate-900 dark:text-white">{parliament.parliament}</td>
                    <td className="px-3 py-2 text-slate-700 dark:text-slate-300">{parliament.total}</td>
                    <td className="px-3 py-2 text-green-600 dark:text-green-400 font-semibold">{parliament.ON}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{parliament.OFF}</td>
                    <td className="px-3 py-2 text-red-600 dark:text-red-400 font-semibold">{parliament.FAULT}</td>
                    <td className="px-3 py-2 text-orange-600 dark:text-orange-400 font-semibold">{parliament.powerCut}</td>
                    <td className="px-3 py-2 text-blue-600 dark:text-blue-400 font-semibold">{parliament.energy.toLocaleString()}</td>
                    <td className="px-3 py-2 text-slate-600 dark:text-slate-400">{parliament.missingReports}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </div>
    </div>
  );
}

