import { useEffect, useMemo, useState } from 'react';
import {
  ResponsiveContainer,
  AreaChart,
  Area,
  BarChart,
  Bar,
  XAxis,
  YAxis,
  Tooltip,
  PieChart,
  Pie,
  Cell,
  Legend,
} from 'recharts';
import { Clock, Activity, Zap, PieChart as PieIcon } from 'lucide-react';
import { getLatestHeartbeats } from '../api/devices';
import { getDashboardSummary, getNetworkHealth } from '../api/analytics';
import { listActiveAlerts } from '../api/alerts';
import { generateMorningReport, getLastNightStart, getLastNightEnd } from '../utils/analyticsInterpreter';

const COLORS = ['#f59e0b', '#ef4444', '#64748b', '#10b981', '#94a3b8'];
const RADIAN = Math.PI / 180;
const renderCustomizedLabel = ({ cx, cy, midAngle, innerRadius, outerRadius, percent, index, payload }) => {
  const radius = innerRadius + (outerRadius - innerRadius) * 0.5;
  const x = cx + radius * Math.cos(-midAngle * RADIAN);
  const y = cy + radius * Math.sin(-midAngle * RADIAN);

  return (
    <text x={x} y={y} fill="white" textAnchor={x > cx ? 'start' : 'end'} dominantBaseline="central">
      {`${payload.name}: ${(percent * 100).toFixed(0)}%`}
    </text>
  );
};

function groupByHour(heartbeats, start, end) {
  const buckets = [];
  const c = new Date(start);
  while (c <= end) {
    buckets.push({ ts: new Date(c), label: c.getHours() + ':00', ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0 });
    c.setHours(c.getHours() + 1);
  }

  heartbeats.forEach((hb) => {
    const time = new Date(hb.ts_ms || hb.reported_time || hb.ts || hb.time);
    if (!time || Number.isNaN(time.getTime())) return;
    if (time < start || time > end) return;
    const hour = time.getHours();
    const bucket = buckets.find((b) => b.ts.getHours() === hour && b.ts.getDate() === time.getDate());
    if (!bucket) return;

    const state = (hb.state || hb.lamp_state || hb.status) ? String(hb.state || hb.lamp_state || hb.status).toUpperCase() : null;
    // Fallback: use brightness/power heuristics
    if (!state) {
      const power = Number(hb.active_power || hb.power || hb.pw || 0);
      if (power > 10) bucket.ON++;
      else if (power > 0) bucket.DIM++;
      else bucket.OFF++;
      return;
    }

    if (bucket[state] !== undefined) bucket[state]++;
  });

  return buckets.map((b) => ({ ...b, totalActive: b.ON + b.DIM }));
}

export default function Statistics() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState(null);
  const [heartbeats, setHeartbeats] = useState([]);
  const [summary, setSummary] = useState(null);
  const [alerts, setAlerts] = useState([]);
  const [network, setNetwork] = useState(null);

  useEffect(() => {
    let mounted = true;
    setLoading(true);
    setError(null);

    Promise.allSettled([getLatestHeartbeats(), getDashboardSummary(), listActiveAlerts(), getNetworkHealth()])
      .then((results) => {
        if (!mounted) return;
        const [hbRes, sumRes, alertsRes, netRes] = results;

        // Heartbeats and summary are critical — show error if they fail
        if (hbRes.status === 'fulfilled') {
          setHeartbeats(Array.isArray(hbRes.value) ? hbRes.value : (hbRes.value?.heartbeats || []));
        } else {
          setError(hbRes.reason?.message || 'Failed to load heartbeats');
        }

        if (sumRes.status === 'fulfilled') {
          setSummary(sumRes.value);
        } else {
          // summary missing is important but still allow partial rendering
          console.warn('Dashboard summary fetch failed:', sumRes.reason);
          if (!hbRes || hbRes.status === 'rejected') {
            setError(sumRes.reason?.message || 'Failed to load dashboard summary');
          }
        }

        // Alerts and network are optional; handle errors gracefully
        if (alertsRes.status === 'fulfilled') {
          setAlerts(Array.isArray(alertsRes.value) ? alertsRes.value : (alertsRes.value?.alerts || []));
        } else {
          console.warn('Alerts fetch failed:', alertsRes.reason);
        }

        if (netRes.status === 'fulfilled') {
          setNetwork(netRes.value);
        } else {
          // Ignore 404 / missing endpoint for network health; log only
          console.info('Network health not available:', netRes.reason?.message || netRes.reason);
        }
      })
      .catch((err) => { if (mounted) setError(err.message || String(err)); })
      .finally(() => { if (mounted) setLoading(false); });

    return () => { mounted = false; };
  }, []);

  const nightStart = getLastNightStart();
  const nightEnd = getLastNightEnd();

  const report = useMemo(() => generateMorningReport(heartbeats || []), [heartbeats]);

  const buckets = useMemo(() => groupByHour(heartbeats || [], nightStart, nightEnd), [heartbeats, nightStart, nightEnd]);

  const stateDistribution = useMemo(() => {
    const states = { ON: 0, DIM: 0, OFF: 0, FAULT: 0, UNKNOWN: 0 };
    report.metrics.forEach(m => {
      if (states[m.state] !== undefined) {
        states[m.state] += m.count;
      }
    });
    return Object.entries(states).map(([name, value]) => ({ name, value }));
  }, [report]);

  const topAlerts = useMemo(() => (alerts || []).slice(0, 5), [alerts]);

  if (loading) {
    return (
      <div className="rounded-lg border border-slate-200 bg-white p-6 dark:border-slate-800 dark:bg-slate-950">
        <p className="text-sm text-slate-500 dark:text-slate-400">Loading statistics...</p>
      </div>
    );
  }

  if (error) {
    return (
      <div className="rounded-lg border border-rose-200 bg-rose-50 p-4 dark:border-rose-900/30 dark:bg-rose-950/20">
        <p className="font-bold text-rose-800">Statistics error</p>
        <p className="text-sm text-rose-700 mt-1">{error}</p>
      </div>
    );
  }

  return (
    <div className="space-y-4">
      <div className="rounded-lg border border-slate-200 bg-white p-4 dark:border-slate-800 dark:bg-slate-950">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-3">
            <Clock className="h-5 w-5 text-slate-700 dark:text-slate-300" />
            <div>
              <h3 className="font-bold text-slate-900 dark:text-white">Last Night Overview</h3>
              <p className="text-sm text-slate-500 dark:text-slate-400">{`${nightStart.toLocaleString()} — ${nightEnd.toLocaleString()}`}</p>
            </div>
          </div>
          <div className="text-sm text-slate-600 dark:text-slate-300">Success Rate: <strong className="ml-2">{successRate}%</strong></div>
        </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
          <div className="rounded-lg border border-slate-100 p-3 dark:border-slate-800">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">Hourly Distribution</h4>
            <div style={{ height: 200 }}>
              <ResponsiveContainer>
                <BarChart data={buckets} margin={{ top: 5, right: 20, left: -10, bottom: 0 }}>
                  <XAxis dataKey="label" tick={{ fontSize: 11 }} />
                  <YAxis allowDecimals={false} />
                  <Tooltip
                    contentStyle={{
                      backgroundColor: 'rgba(51, 65, 85, 0.8)',
                      borderColor: 'rgba(51, 65, 85, 0.8)',
                      color: '#fff',
                      borderRadius: '0.5rem',
                      fontSize: '12px',
                    }}
                    labelStyle={{ fontWeight: 'bold' }}
                  />
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                  <Bar dataKey="DIM" stackId="a" fill={COLORS[0]} name="DIM" />
                  <Bar dataKey="FAULT" stackId="a" fill={COLORS[1]} name="FAULT" />
                  <Bar dataKey="OFF" stackId="a" fill={COLORS[2]} name="OFF" />
                  <Bar dataKey="ON" stackId="a" fill={COLORS[3]} name="ON" />
                  <Bar dataKey="UNKNOWN" stackId="a" fill={COLORS[4]} name="UNKNOWN" />
                </BarChart>
              </ResponsiveContainer>
            </div>
          </div>

          <div className="rounded-lg border border-slate-100 p-3 dark:border-slate-800">
            <h4 className="text-sm font-bold text-slate-900 dark:text-white mb-2">State Distribution</h4>
            <div style={{ height: 200 }}>
              <ResponsiveContainer>
                <PieChart>
                  <Pie
                    data={stateDistribution}
                    cx="50%"
                    cy="50%"
                    labelLine={false}
                    label={renderCustomizedLabel}
                    outerRadius={80}
                    fill="#8884d8"
                    dataKey="value"
                  >
                    {stateDistribution.map((entry, index) => (
                      <Cell key={`cell-${index}`} fill={COLORS[index % COLORS.length]} />
                    ))}
                  </Pie>
                  <Legend wrapperStyle={{ fontSize: '12px' }} />
                </PieChart>
              </ResponsiveContainer>
            </div>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-1 gap-4 md:grid-cols-3">
          <div className="rounded-lg border border-slate-100 p-3">
            <h5 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Energy Usage</h5>
            <p className="text-xs text-slate-500 dark:text-slate-400">Last night consumption</p>
            <div className="mt-2 text-2xl font-black text-slate-900 dark:text-white">{report?.energyUsed?.kWh ?? '-'} kWh</div>
          </div>

          <div className="rounded-lg border border-slate-100 p-3">
            <h5 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Top Failures</h5>
            <ul className="mt-2 text-sm text-slate-700 dark:text-slate-300 space-y-2">
              {topAlerts.length === 0 && <li className="text-xs text-slate-500">No failures recorded</li>}
              {topAlerts.map((a) => (
                <li key={a.id || a.alert_id || Math.random()} className="flex items-start justify-between">
                  <div>
                    <div className="font-semibold">{a.lantern_id || a.node_id || a.name || 'Unknown'}</div>
                    <div className="text-xs text-slate-500">{a.message || a.summary || a.type || ''}</div>
                  </div>
                  <div className="text-xs text-rose-600 font-bold">{(a.status || a.state) || 'Active'}</div>
                </li>
              ))}
            </ul>
          </div>

          <div className="rounded-lg border border-slate-100 p-3">
            <h5 className="text-sm font-semibold text-slate-800 dark:text-slate-200">Zone Performance</h5>
            <p className="text-xs text-slate-500">Based on dashboard zones</p>
            <div className="mt-2 space-y-2">
              {(summary?.zones || []).slice?.(0,4).map((z, i) => (
                <div key={z.name || i} className="flex items-center justify-between">
                  <div className="text-sm font-medium text-slate-700 dark:text-slate-300">{z.name || `Zone ${i+1}`}</div>
                  <div className="text-sm font-bold text-slate-900 dark:text-white">{Math.round((z.success_rate || z.success || 0) * 100)}%</div>
                </div>
              ))}
              {(!summary?.zones || summary.zones.length === 0) && <div className="text-xs text-slate-500">No zone data available</div>}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}