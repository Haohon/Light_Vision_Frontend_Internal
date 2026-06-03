/* eslint-disable react/prop-types */
import { useCallback, useEffect, useMemo, useState } from 'react';
import { AlertTriangle, Clock3, RadioTower, Search, X, Zap } from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats, listDevices } from '../api/devices';
import { listActiveAlerts } from '../api/alerts';
import LoadingState from './common/LoadingState';
import EmptyState from './common/EmptyState';
import ErrorState from './common/ErrorState';
import StatusCard from './common/StatusCard';
import { formatCurrent, formatPower, formatVoltage, shortenEui64, timeAgo } from '../utils/formatters';
import {
  deriveLanternStatus,
  formatStatusLabel,
  getHeartbeatTimestamp,
  getLampState,
  getStatusTone,
  isHeartbeatRecent,
} from '../utils/lanternStatus';

const getNodeKey = (row) => row?.node_id || row?.eui64 || row?.device_eui64 || row?.id;

const numberOrNull = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : null;
};

const buildRows = (devices, heartbeats, alerts) => {
  const heartbeatByNode = new Map(asArray(heartbeats).map((heartbeat) => [getNodeKey(heartbeat), heartbeat]));
  const alertByNode = new Map(
    asArray(alerts).map((alert) => [
      alert.node_id || alert.eui64 || alert.device_eui64 || alert.device_id,
      alert,
    ])
  );

  return asArray(devices).map((device) => {
    const key = getNodeKey(device);
    const heartbeat = heartbeatByNode.get(key) || heartbeatByNode.get(device.eui64);
    const alert = alertByNode.get(key) || alertByNode.get(device.eui64);
    const status = deriveLanternStatus(heartbeat, alert);

    return {
      ...device,
      key,
      displayName: device.lantern_id || device.node_id || shortenEui64(device.eui64),
      heartbeat,
      alert,
      operatorStatus: status,
      lampState: getLampState(heartbeat),
      online: isHeartbeatRecent(heartbeat),
      lastSeen: getHeartbeatTimestamp(heartbeat) || device.updatedAt || device.registered_at,
      brightness: numberOrNull(heartbeat?.brightness),
      power: numberOrNull(heartbeat?.pwr ?? heartbeat?.power ?? heartbeat?.powerW),
      voltage: numberOrNull(heartbeat?.vrms ?? heartbeat?.voltage),
      current: numberOrNull(heartbeat?.irms ?? heartbeat?.current),
      ackCode: heartbeat?.ack_code || heartbeat?.status || '-',
      otbrId: device.otbr_id || heartbeat?.otbr_id || '-',
    };
  });
};

function StatusBadge({ status }) {
  return (
    <span className={`inline-flex whitespace-nowrap rounded-full border px-2.5 py-1 text-xs font-semibold ${getStatusTone(status)}`}>
      {formatStatusLabel(status)}
    </span>
  );
}

function DetailModal({ row, onClose }) {
  if (!row) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/60 p-4">
      <div className="max-h-[88vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-white/10 bg-slate-950 shadow-2xl">
        <div className="sticky top-0 flex items-start justify-between gap-4 border-b border-white/10 bg-slate-950 p-5">
          <div>
            <h2 className="text-xl font-bold text-white">{row.displayName}</h2>
            <p className="mt-1 text-sm text-slate-400">{row.eui64 || row.node_id || '-'}</p>
          </div>
          <button onClick={onClose} className="grid h-9 w-9 place-items-center rounded-xl border border-white/10 text-slate-300 transition hover:bg-white/10">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-5 p-5">
          <div className="grid gap-3 sm:grid-cols-3">
            <InfoTile label="Status" value={<StatusBadge status={row.operatorStatus} />} />
            <InfoTile label="Lamp" value={row.lampState} />
            <InfoTile label="Last Seen" value={timeAgo(row.lastSeen)} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <InfoTile label="Voltage" value={formatVoltage(row.voltage)} />
            <InfoTile label="Current" value={formatCurrent(row.current)} />
            <InfoTile label="Power" value={formatPower(row.power)} />
            <InfoTile label="Brightness" value={row.brightness == null ? '-' : `${row.brightness}%`} />
          </div>

          <div className="grid gap-3 sm:grid-cols-2">
            <InfoTile label="Node ID" value={row.node_id || '-'} />
            <InfoTile label="OTBR" value={row.otbrId} />
            <InfoTile label="Ack Code" value={row.ackCode} />
            <InfoTile label="Alert" value={row.alert?.type || row.alert?.alert_type || '-'} />
          </div>
        </div>
      </div>
    </div>
  );
}

function InfoTile({ label, value }) {
  return (
    <div className="rounded-xl border border-white/10 bg-slate-900/70 p-4">
      <p className="text-xs uppercase tracking-wide text-slate-500">{label}</p>
      <div className="mt-2 text-sm font-semibold text-slate-100">{value}</div>
    </div>
  );
}

export default function LanternManagement() {
  const [state, setState] = useState({
    loading: true,
    error: null,
    rows: [],
    lastUpdated: null,
  });
  const [query, setQuery] = useState('');
  const [filter, setFilter] = useState('all');
  const [selectedRow, setSelectedRow] = useState(null);

  const loadData = useCallback(async () => {
    setState((current) => ({ ...current, loading: true, error: null }));

    const [devicesResult, heartbeatsResult, alertsResult] = await Promise.allSettled([
      listDevices(),
      getLatestHeartbeats(),
      listActiveAlerts(),
    ]);

    if (devicesResult.status === 'rejected') {
      setState({
        loading: false,
        error: devicesResult.reason?.message || 'Unable to load lantern devices.',
        rows: [],
        lastUpdated: new Date().toISOString(),
      });
      return;
    }

    setState({
      loading: false,
      error: null,
      rows: buildRows(
        devicesResult.value,
        heartbeatsResult.status === 'fulfilled' ? heartbeatsResult.value : [],
        alertsResult.status === 'fulfilled' ? alertsResult.value : []
      ),
      lastUpdated: new Date().toISOString(),
    });
  }, []);

  useEffect(() => {
    loadData();
    const interval = window.setInterval(loadData, 30000);
    return () => window.clearInterval(interval);
  }, [loadData]);

  const filteredRows = useMemo(() => {
    const text = query.trim().toLowerCase();
    return state.rows
      .filter((row) => {
        if (filter === 'online') return row.online;
        if (filter === 'offline') return !row.online;
        if (filter === 'alert') return Boolean(row.alert) || row.operatorStatus === 'ALERT';
        return true;
      })
      .filter((row) => {
        if (!text) return true;
        return [row.displayName, row.node_id, row.eui64, row.otbrId, row.operatorStatus]
          .filter(Boolean)
          .some((value) => String(value).toLowerCase().includes(text));
      })
      .sort((a, b) => a.displayName.localeCompare(b.displayName));
  }, [filter, query, state.rows]);

  const counts = useMemo(() => ({
    total: state.rows.length,
    online: state.rows.filter((row) => row.online).length,
    alerts: state.rows.filter((row) => row.alert || row.operatorStatus === 'ALERT').length,
  }), [state.rows]);

  return (
    <div className="h-full overflow-auto bg-slate-950 p-6 text-white sm:p-8">
      <div className="mb-8 flex flex-col gap-4 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <h1 className="text-3xl font-bold text-white">Lantern Status</h1>
          <p className="mt-2 text-slate-400">Latest heartbeat, lamp state, active alert, and OTBR relationship.</p>
        </div>
        <div className="rounded-xl border border-white/10 bg-slate-900/80 px-4 py-3 text-sm text-slate-400">
          Last update: <span className="text-slate-100">{state.lastUpdated ? new Date(state.lastUpdated).toLocaleString() : '-'}</span>
        </div>
      </div>

      {state.loading && <LoadingState message="Loading lantern status..." />}

      {!state.loading && state.error && (
        <div className="mb-6">
          <ErrorState message={state.error} onRetry={loadData} />
        </div>
      )}

      {!state.loading && !state.error && state.rows.length === 0 && (
        <EmptyState title="No lanterns found" message="The devices endpoint returned no rows." />
      )}

      {!state.loading && state.rows.length > 0 && (
        <>
          <div className="mb-6 grid gap-4 md:grid-cols-3">
            <StatusCard icon={<RadioTower className="h-5 w-5" />} title="Total Lanterns" value={counts.total} tone="cyan" />
            <StatusCard icon={<Zap className="h-5 w-5" />} title="Online" value={counts.online} tone="green" />
            <StatusCard icon={<AlertTriangle className="h-5 w-5" />} title="Alerts" value={counts.alerts} tone={counts.alerts ? 'red' : 'slate'} />
          </div>

          <div className="mb-4 flex flex-col gap-3 lg:flex-row">
            <div className="relative flex-1">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input
                value={query}
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search lantern, EUI64, OTBR, status"
                className="h-11 w-full rounded-xl border border-white/10 bg-slate-900/80 pl-10 pr-3 text-sm text-white outline-none transition placeholder:text-slate-500 focus:border-cyan-400/60"
              />
            </div>
            <select
              value={filter}
              onChange={(event) => setFilter(event.target.value)}
              className="h-11 rounded-xl border border-white/10 bg-slate-900/80 px-3 text-sm text-white outline-none focus:border-cyan-400/60"
            >
              <option value="all">All statuses</option>
              <option value="online">Online only</option>
              <option value="offline">Offline only</option>
              <option value="alert">Alerts only</option>
            </select>
          </div>

          <div className="overflow-hidden rounded-2xl border border-white/10 bg-slate-900/80">
            <div className="overflow-x-auto">
              <table className="w-full min-w-[980px] text-left text-sm">
                <thead className="border-b border-white/10 bg-slate-950/70 text-xs uppercase tracking-wide text-slate-500">
                  <tr>
                    <th className="px-4 py-3">Lantern / Node</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Lamp</th>
                    <th className="px-4 py-3">Heartbeat</th>
                    <th className="px-4 py-3">Power</th>
                    <th className="px-4 py-3">Voltage</th>
                    <th className="px-4 py-3">OTBR</th>
                    <th className="px-4 py-3">Alert</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {filteredRows.map((row) => (
                    <tr key={row.key || row.id} className="transition hover:bg-white/[0.04]">
                      <td className="px-4 py-3">
                        <button onClick={() => setSelectedRow(row)} className="text-left font-semibold text-cyan-200 hover:text-cyan-100">
                          {row.displayName}
                        </button>
                        <div className="mt-1 text-xs text-slate-500">{row.eui64 || row.node_id || '-'}</div>
                      </td>
                      <td className="px-4 py-3"><StatusBadge status={row.operatorStatus} /></td>
                      <td className="px-4 py-3 text-slate-200">{row.lampState}</td>
                      <td className="px-4 py-3">
                        <div className="flex items-center gap-2 text-slate-200">
                          <Clock3 className="h-3.5 w-3.5 text-slate-500" />
                          {timeAgo(row.lastSeen)}
                        </div>
                        <div className="mt-1 text-xs text-slate-500">Ack {row.ackCode}</div>
                      </td>
                      <td className="px-4 py-3 text-slate-200">{formatPower(row.power)}</td>
                      <td className="px-4 py-3 text-slate-200">{formatVoltage(row.voltage)}</td>
                      <td className="px-4 py-3 font-mono text-xs text-slate-300">{row.otbrId}</td>
                      <td className="px-4 py-3 text-slate-300">{row.alert?.type || row.alert?.alert_type || '-'}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        </>
      )}

      {selectedRow && <DetailModal row={selectedRow} onClose={() => setSelectedRow(null)} />}
    </div>
  );
}
