/* eslint-disable react/prop-types */
import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  Clock3,
  MapPin,
  Radio,
  ShieldCheck,
  Signal,
  X,
  Zap,
  AlertTriangle,
  CheckCircle,
} from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats } from '../api/devices';
import { listOtbrs } from '../api/otbr';
import { getPopupSummary } from '../api/timeProfiles';
import { calculateLanternState, getHeartbeatTimestamp, getHeartbeatAgeSeconds, isHeartbeatRecent } from '../utils/lanternStatus';

const formatNumber = (value, digits = 2) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toFixed(digits) : '-';
};

const formatDate = (dateStr) => {
  if (!dateStr) return '-';
  const date = new Date(dateStr);
  return Number.isNaN(date.getTime()) ? String(dateStr) : date.toLocaleString();
};

const formatAge = (dateStr) => {
  if (!dateStr) return '-';
  const time = Date.parse(dateStr);
  if (!Number.isFinite(time)) return String(dateStr);
  const minutes = Math.max(0, Math.floor((Date.now() - time) / 60000));
  if (minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes} min ago`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} hr ago`;
  return `${Math.floor(hours / 24)} day ago`;
};

const getNodeKey = (node) => node?.node_id || node?.eui64 || node?.id;

const getHeartbeatTime = (heartbeat) => (
  heartbeat?.updated_at ||
  heartbeat?.updatedAt ||
  heartbeat?.created_at ||
  heartbeat?.createdAt ||
  heartbeat?.last_seen ||
  heartbeat?.reported_time
);

function Field({ label, value, tone = 'text-slate-950' }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200 bg-white px-3 py-2 shadow-sm">
      <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
      <p className={`mt-1 truncate text-sm font-semibold ${tone}`} title={String(value || '-')}>{value || '-'}</p>
    </div>
  );
}

function Metric({ label, value, icon: Icon, accent = 'text-cyan-600' }) {
  return (
    <div className="min-w-[140px] rounded-xl border border-slate-200 bg-gradient-to-br from-white to-slate-50 p-4 shadow-sm">
      <div className="flex items-center justify-between gap-3">
        <p className="text-[11px] font-bold uppercase tracking-wide text-slate-500">{label}</p>
        {Icon && <Icon className={`h-4 w-4 ${accent}`} />}
      </div>
      <p className="mt-3 text-2xl font-black text-slate-950">{value}</p>
    </div>
  );
}

function SectionTitle({ children, icon: Icon }) {
  return (
    <div className="mb-3 flex items-center gap-2">
      {Icon && (
        <span className="grid h-8 w-8 place-items-center rounded-lg bg-cyan-50 text-cyan-700">
          <Icon className="h-4 w-4" />
        </span>
      )}
      <h3 className="text-base font-black text-slate-950">{children}</h3>
    </div>
  );
}

export default function NodeDetails({ node, onClose }) {
  const [extra, setExtra] = useState({
    loading: true,
    heartbeat: null,
    otbr: null,
    profile: null,
    error: null,
  });

  const nodeKey = getNodeKey(node);

  useEffect(() => {
    let cancelled = false;

    const loadExtra = async () => {
      setExtra((current) => ({ ...current, loading: true, error: null }));

      const [heartbeatsResult, otbrResult, profileResult] = await Promise.allSettled([
        getLatestHeartbeats(),
        listOtbrs(),
        getPopupSummary({ node_id: node.node_id || node.eui64 || node.id }),
      ]);

      if (cancelled) return;

      const heartbeatRows = heartbeatsResult.status === 'fulfilled' ? asArray(heartbeatsResult.value) : [];
      const otbrRows = otbrResult.status === 'fulfilled' ? asArray(otbrResult.value) : [];
      const heartbeat = heartbeatRows.find((row) => getNodeKey(row) === nodeKey || row.eui64 === node.eui64);
      const otbr = otbrRows.find((row) => row.otbr_id === (node.otbr_id || heartbeat?.otbr_id) || row.eui64 === node.eui64);

      setExtra({
        loading: false,
        heartbeat,
        otbr,
        profile: profileResult.status === 'fulfilled' ? profileResult.value : null,
        error: [heartbeatsResult, otbrResult, profileResult].find((result) => result.status === 'rejected')?.reason?.message || null,
      });
    };

    loadExtra();

    return () => {
      cancelled = true;
    };
  }, [node, nodeKey]);

  const details = useMemo(() => {
    const heartbeat = extra.heartbeat || {};
    const profile = extra.profile || {};
    const otbr = extra.otbr || {};
    const stateInfo = calculateLanternState(heartbeat);
    
    // Get heartbeat age in seconds
    const heartbeatAge = getHeartbeatAgeSeconds(heartbeat);
    const isFresh = isHeartbeatRecent(heartbeat);

    // Identity fields - follow hierarchy: lantern_id → group_id → node_id/eui64 → otbr
    const lanternId = node.lantern_id || profile.lantern_id || otbr.lantern_id;
    const nodeId = node.node_id || heartbeat.node_id || profile.node_id || otbr.eui64;
    const eui64 = node.eui64 || heartbeat.eui64 || otbr.eui64;
    const groupId = node.group_id || node.jalan_id || heartbeat.group_id || profile.group_id;
    const otbrId = node.otbr_id || heartbeat.otbr_id || profile.otbr_id;
    const parlimen = node.parliament || node.parlimen || profile.parlimen;

    return {
      // OPERATOR-FACING IDENTITY (Primary)
      lanternId: lanternId || nodeId || eui64 || 'Unknown',
      groupId,
      parlimen,
      location: node.location_name || node.site_name || node.road_name || 'Unknown location',

      // CURRENT LANTERN STATE (Priority-based)
      currentState: stateInfo.state,
      displayLabel: stateInfo.displayLabel,
      isTrusted: stateInfo.isTrusted,
      brightness: stateInfo.brightness,
      statusCode: stateInfo.statusCode || heartbeat.status || heartbeat.ack_code || 'H1',

      // HEARTBEAT FRESHNESS INDICATORS
      heartbeatTimestamp: getHeartbeatTimestamp(heartbeat),
      heartbeatAge,
      heartbeatFresh: isFresh,
      heartbeatStatus: isFresh ? 'Fresh' : (heartbeatAge < 3600 ? 'Recent' : 'Stale'),

      // ELECTRICAL VALUES (only display if heartbeat is fresh)
      vrms: heartbeat.vrms ?? node.vrms ?? node.voltage ?? '-',
      irms: heartbeat.irms ?? node.irms ?? node.current ?? '-',
      pwr: heartbeat.pwr ?? node.powerW ?? node.power_consumption ?? '-',
      pf: heartbeat.pf ?? node.pf ?? '-',
      kwh: heartbeat.kwh ?? node.kwh ?? '-',

      // PROFILE INFO
      activeProfile: heartbeat.active_profile || profile.active_profile || '-',
      profile,

      // TECHNICAL IDENTITY (Secondary - for debug/backend use)
      nodeId,
      eui64,
      otbrId,
      type: profile.node_class || heartbeat.node_class || (otbr.otbr_type ? 'Node-OTBR' : 'Node-FTD'),
      gpsState: Number(heartbeat.gps_timefix ?? 0) > 0 ? 'GPS OK' : 'No GPS',
      mains: heartbeat.ac_status === 0 ? 'Unavailable' : 'Available',
    };
  }, [extra, node]);

  const statusTone = details.isTrusted && (details.currentState === 'ON' || details.currentState === 'DIM')
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : details.currentState === 'FAULT'
      ? 'bg-rose-50 text-rose-700 border-rose-200'
      : 'bg-slate-100 text-slate-700 border-slate-200';

  const stateColorMap = {
    ON: '#10b981',
    DIM: '#f59e0b',
    OFF: '#ef4444',
    FAULT: '#dc2626',
    UNKNOWN: '#a1a5ab',
  };

  const profile = details.profile?.profile;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-white/20 bg-slate-50 text-slate-950 shadow-2xl">
        {/* HEADER - Operator-facing title */}
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 p-5 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0 flex-1">
              <h2 className="break-all text-3xl font-black tracking-tight text-slate-950">
                {details.lanternId}
              </h2>
              <div className="mt-2 flex flex-wrap items-center gap-3">
                <span className="text-sm font-semibold text-slate-500">
                  {details.groupId ? `Group: ${details.groupId}` : 'No group assigned'}
                </span>
                {details.parlimen && (
                  <span className="text-sm font-semibold text-slate-500">
                    {details.parlimen}
                  </span>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-2 text-sm font-black ${statusTone}`}>
                <Zap className="h-4 w-4" />
                {details.currentState} {details.brightness ? `${details.brightness}%` : ''}
              </span>
              <button 
                onClick={onClose} 
                className="grid h-10 w-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-100 hover:text-slate-950" 
                aria-label="Close"
              >
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        <div className="max-h-[calc(92vh-120px)] space-y-4 overflow-y-auto p-5">
          {extra.loading && (
            <div className="rounded-lg bg-blue-50 p-3 text-sm text-blue-700 flex items-center gap-2">
              <Activity className="h-4 w-4 animate-spin" />
              Loading live data...
            </div>
          )}
          {extra.error && (
            <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-700 flex items-center gap-2">
              <AlertTriangle className="h-4 w-4" />
              Some endpoints failed: {extra.error}
            </div>
          )}

          {/* ASSET SECTION - Operator info first */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle icon={MapPin}>Asset Identity</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Lantern ID" value={details.lanternId} tone="text-slate-950 font-black" />
              <Field label="Group/Jalan ID" value={details.groupId || '-'} />
              <Field label="Location" value={details.location || '-'} />
              <Field label="Parliament/Zone" value={details.parlimen || '-'} />
            </div>
          </section>

          {/* CURRENT STATE SECTION - Freshness + State */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle icon={ShieldCheck}>Current Lantern State</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              <div className="rounded-lg border-2 p-4" style={{ borderColor: stateColorMap[details.currentState], backgroundColor: `${stateColorMap[details.currentState]}11` }}>
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Current State</div>
                <div className="mt-2 text-2xl font-black" style={{ color: stateColorMap[details.currentState] }}>
                  {details.displayLabel}
                </div>
                <div className="mt-1 text-xs text-slate-600">
                  {details.isTrusted ? '✓ Trusted from fresh heartbeat' : '⚠ Based on stale/missing data'}
                </div>
              </div>

              <div className="rounded-lg border border-slate-300 bg-slate-50 p-4">
                <div className="text-xs font-bold uppercase tracking-wide text-slate-500">Heartbeat Freshness</div>
                <div className="mt-2 flex items-center gap-2">
                  <span className={`h-3 w-3 rounded-full ${details.heartbeatFresh ? 'bg-emerald-500' : 'bg-slate-400'}`} />
                  <div>
                    <div className="font-black text-slate-900">{details.heartbeatStatus}</div>
                    <div className="text-xs text-slate-600">
                      {details.heartbeatAge < 60
                        ? `${details.heartbeatAge}s ago`
                        : details.heartbeatAge < 3600
                          ? `${Math.floor(details.heartbeatAge / 60)}m ago`
                          : details.heartbeatAge < 86400
                            ? `${Math.floor(details.heartbeatAge / 3600)}h ${String(Math.floor((details.heartbeatAge % 3600) / 60)).padStart(2, '0')}m ago`
                            : `${Math.floor(details.heartbeatAge / 86400)}d ${String(Math.floor((details.heartbeatAge % 86400) / 3600)).padStart(2, '0')}h ago`}
                    </div>
                  </div>
                </div>
                {details.heartbeatTimestamp && (
                  <div className="mt-2 text-xs text-slate-600">
                    Last: {formatDate(details.heartbeatTimestamp)}
                  </div>
                )}
              </div>
            </div>
          </section>

          {/* ELECTRICAL VALUES - Only if fresh */}
          <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
            <SectionTitle icon={Activity}>Electrical Measurements</SectionTitle>
            {!details.heartbeatFresh && (
              <div className="mb-3 rounded-lg bg-amber-50 p-2 text-xs text-amber-700 flex items-center gap-2">
                <AlertTriangle className="h-4 w-4" />
                Data is stale - values may be outdated
              </div>
            )}
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Metric label="Voltage (V)" value={formatNumber(details.vrms)} icon={Zap} accent="text-amber-600" />
              <Metric label="Current (A)" value={formatNumber(details.irms, 3)} icon={Activity} accent="text-cyan-600" />
              <Metric label="Power (W)" value={formatNumber(details.pwr)} icon={Zap} accent="text-emerald-600" />
              <Metric label="Power Factor" value={formatNumber(details.pf, 2)} icon={Signal} accent="text-indigo-600" />
              <Metric label="Energy (kWh)" value={formatNumber(details.kwh, 2)} icon={Activity} accent="text-violet-600" />
            </div>
          </section>

          {/* TIME PROFILE */}
          {profile && (
            <section className="rounded-xl border border-slate-200 bg-white p-4 shadow-sm">
              <SectionTitle icon={Clock3}>Active Time Profile: P{profile.p_id ?? details.activeProfile ?? '-'}</SectionTitle>
              <div className="overflow-x-auto rounded-lg border border-slate-200">
                <table className="w-full min-w-[600px] border-collapse text-center text-sm">
                  <thead className="bg-slate-100 text-xs font-bold uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="border border-slate-200 p-2 text-left">Profile</th>
                      <th className="border border-slate-200 p-2">T ON</th>
                      <th className="border border-slate-200 p-2">T1</th>
                      <th className="border border-slate-200 p-2">T2</th>
                      <th className="border border-slate-200 p-2">T3</th>
                      <th className="border border-slate-200 p-2">T4</th>
                      <th className="border border-slate-200 p-2">T5</th>
                      <th className="border border-slate-200 p-2">T OFF</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white">
                    <tr>
                      <th className="border border-slate-200 p-2 text-left font-black text-slate-950">Time</th>
                      {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                        <td key={key} className="border border-slate-200 p-2 font-semibold text-slate-800">
                          {profile[key] ? `${String(profile[key].h).padStart(2, '0')}:${String(profile[key].m).padStart(2, '0')}` : '-'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th className="border border-slate-200 p-2 text-left font-black text-slate-950">Dimming %</th>
                      {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                        <td key={key} className="border border-slate-200 p-2 font-semibold text-slate-800">{profile[key]?.d ?? '-'}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {/* TECHNICAL SECTION - Debug/Backend use only */}
          <section className="rounded-xl border border-slate-200 bg-slate-50 p-4 shadow-sm">
            <SectionTitle icon={Radio}>Technical Identity (Debug)</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Node ID / EUI-64" value={details.nodeId || details.eui64 || '-'} tone="text-slate-600 text-xs font-mono" />
              <Field label="Device Type" value={details.type} />
              <Field label="OTBR Gateway" value={details.otbrId || '-'} />
              <Field label="Status Code" value={details.statusCode} />
              <Field label="GPS State" value={details.gpsState} tone={details.gpsState === 'GPS OK' ? 'text-emerald-600' : 'text-slate-600'} />
              <Field label="Mains Power" value={details.mains} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
