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
} from 'lucide-react';
import { asArray } from '../api/client';
import { getLatestHeartbeats } from '../api/devices';
import { listOtbrs } from '../api/otbr';
import { getPopupSummary } from '../api/timeProfiles';
import { getLampState } from '../utils/lanternStatus';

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
    const type = profile.node_class || heartbeat.node_class || (otbr.otbr_type ? 'Node-OTBR' : 'Node-FTD');
    const lampState = heartbeat ? getLampState(heartbeat) : '-';

    return {
      title: node.lantern_id || otbr.lantern_id || node.node_id || node.eui64 || node.id,
      type,
      status: heartbeat.ack_code || heartbeat.status || node.status || otbr.status || 'unknown',
      eui64: node.eui64 || heartbeat.eui64 || otbr.eui64,
      nodeId: node.node_id || heartbeat.node_id || profile.node_id || otbr.eui64,
      parlimen: node.parlimen || node.parliament || otbr.parlimen || profile.parlimen,
      groupId: node.group_id || heartbeat.group_id || otbr.group_id || profile.group_id,
      otbrId: node.otbr_id || heartbeat.otbr_id || otbr.otbr_id || profile.otbr_id,
      lanternId: node.lantern_id || otbr.lantern_id || profile.lantern_id,
      lanternStatus: heartbeat.lantern_status || 'HEALTHY',
      gpsState: Number(heartbeat.gps_timefix ?? 0) > 0 ? 'GPS OK' : 'No GPS',
      nodeClass: profile.node_class || heartbeat.node_class || otbr.dataset?.node_class || '-',
      lastStatus: formatAge(getHeartbeatTime(heartbeat) || otbr.last_seen_at || node.updatedAt),
      measuredLamp: lampState,
      mains: heartbeat.ac_status === 0 ? 'Unavailable' : 'Available',
      expected: profile.expected_on == null ? '-' : (profile.expected_on ? 'ON' : 'OFF'),
      reason: profile.reason || '-',
      vrms: heartbeat.vrms ?? node.vrms ?? node.voltage,
      irms: heartbeat.irms ?? node.irms ?? node.current,
      pwr: heartbeat.pwr ?? node.powerW ?? node.power_consumption,
      pf: heartbeat.pf ?? node.pf,
      brightness: heartbeat.brightness ?? profile.expected_brightness ?? node.brightness,
      profile,
      lastUpdate: getHeartbeatTime(heartbeat) || profile.updated_at || node.updatedAt || node.registered_at || node.createdAt,
    };
  }, [extra, node]);

  const statusTone = String(details.status).startsWith('H') || details.status === 'commissioned'
    ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
    : 'bg-slate-100 text-slate-700 border-slate-200';

  const lampTone = details.measuredLamp === 'ON'
    ? 'bg-amber-50 text-amber-700 border-amber-200'
    : 'bg-slate-100 text-slate-700 border-slate-200';

  const profile = details.profile?.profile;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/70 p-4 backdrop-blur-sm">
      <div className="max-h-[92vh] w-full max-w-5xl overflow-hidden rounded-2xl border border-white/20 bg-slate-50 text-slate-950 shadow-2xl">
        <div className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 p-5 backdrop-blur">
          <div className="flex items-start justify-between gap-4">
            <div className="min-w-0">
              <div className="mb-2 flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-2 rounded-full border border-cyan-200 bg-cyan-50 px-3 py-1 text-xs font-black uppercase tracking-wide text-cyan-700">
                  <Radio className="h-3.5 w-3.5" />
                  {details.type}
                </span>
                <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1 text-xs font-black uppercase tracking-wide ${lampTone}`}>
                  <Zap className="h-3.5 w-3.5" />
                  Lamp {details.measuredLamp}
                </span>
              </div>
              <h2 className="break-all text-2xl font-black tracking-tight text-slate-950">{details.title}</h2>
              <p className="mt-1 text-sm font-medium text-slate-500">OTBR {details.otbrId || '-'} · Last status {details.lastStatus}</p>
            </div>
            <div className="flex items-center gap-3">
              <span className={`inline-flex items-center gap-2 rounded-full border px-3 py-1.5 text-sm font-black ${statusTone}`}>
                <ShieldCheck className="h-4 w-4" />
                {details.status}
              </span>
              <button onClick={onClose} className="grid h-10 w-10 place-items-center rounded-full border border-slate-200 bg-white text-slate-600 shadow-sm transition hover:bg-slate-100 hover:text-slate-950" aria-label="Close node details">
                <X className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>

        <div className="max-h-[calc(92vh-110px)] space-y-5 overflow-y-auto p-5">
          {extra.loading && <div className="rounded-lg bg-slate-50 p-3 text-sm text-slate-500">Loading live node details...</div>}
          {extra.error && <div className="rounded-lg bg-amber-50 p-3 text-sm text-amber-700">Some live detail endpoints failed: {extra.error}</div>}

          <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-emerald-700">Lantern Health</p>
              <p className="mt-2 text-2xl font-black text-emerald-800">{details.lanternStatus}</p>
            </div>
            <div className="rounded-xl border border-cyan-200 bg-cyan-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-cyan-700">Measured Lamp</p>
              <p className="mt-2 text-2xl font-black text-cyan-900">{details.measuredLamp}</p>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-amber-700">Expected</p>
              <p className="mt-2 text-2xl font-black text-amber-900">{details.expected}</p>
            </div>
            <div className="rounded-xl border border-slate-200 bg-white p-4">
              <p className="text-xs font-bold uppercase tracking-wide text-slate-500">Mains</p>
              <p className="mt-2 text-2xl font-black text-slate-950">{details.mains}</p>
            </div>
          </div>

          <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm">
            <SectionTitle icon={MapPin}>Node Identity</SectionTitle>
            <div className="grid gap-3 md:grid-cols-2">
              <Field label="Type" value={details.type} tone="text-cyan-700" />
            <Field label="Node ID" value={details.nodeId} />
            <Field label="EUI-64" value={details.eui64} />
            <Field label="Parlimen" value={details.parlimen} />
            <Field label="Group" value={details.groupId} />
            <Field label="OTBR" value={details.otbrId} />
            <Field label="Pole ID" value={node.pole_id} />
            <Field label="Arm" value={node.arm} />
            <Field label="Lantern ID" value={details.lanternId} />
            <Field label="Node Class" value={details.nodeClass} />
            <Field label="Lantern" value={details.lanternStatus} tone="text-emerald-600" />
            <Field label="Last Status" value={details.lastStatus} />
            <Field label="GPS State" value={details.gpsState} tone={details.gpsState === 'GPS OK' ? 'text-emerald-600' : 'text-red-600'} />
            <Field label="Measured Lamp" value={details.measuredLamp} />
            <Field label="Expected" value={details.expected} />
            <Field label="Mains" value={details.mains} />
            <Field label="Reason" value={details.reason} />
            </div>
          </section>

          <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm">
            <SectionTitle icon={Activity}>Real Time Data</SectionTitle>
            <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              <Metric label="Voltage (V)" value={formatNumber(details.vrms, 2)} icon={Zap} accent="text-amber-600" />
              <Metric label="Current (A)" value={formatNumber(details.irms, 3)} icon={Activity} accent="text-cyan-600" />
              <Metric label="Power (W)" value={formatNumber(details.pwr, 2)} icon={Zap} accent="text-emerald-600" />
              <Metric label="Power Factor" value={formatNumber(details.pf, 2)} icon={Signal} accent="text-indigo-600" />
              <Metric label="Dimming" value={details.brightness == null ? '-' : `${details.brightness}%`} icon={Activity} accent="text-violet-600" />
            </div>
          </section>

          {profile && (
            <section className="rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm">
              <SectionTitle icon={Clock3}>Time Profile: P{profile.p_id ?? details.profile.active_profile ?? '-'}</SectionTitle>
              <div className="overflow-x-auto rounded-xl border border-slate-200">
                <table className="w-full min-w-[720px] border-collapse text-center text-sm">
                  <thead className="bg-slate-100 text-xs uppercase tracking-wide text-slate-600">
                    <tr>
                      <th className="border border-slate-200 p-3 text-left">Profile</th>
                      <th className="border border-slate-200 p-3">T ON</th>
                      <th className="border border-slate-200 p-3">T1</th>
                      <th className="border border-slate-200 p-3">T2</th>
                      <th className="border border-slate-200 p-3">T3</th>
                      <th className="border border-slate-200 p-3">T4</th>
                      <th className="border border-slate-200 p-3">T5</th>
                      <th className="border border-slate-200 p-3">T OFF</th>
                    </tr>
                  </thead>
                  <tbody className="bg-white">
                    <tr>
                      <th className="border border-slate-200 p-3 text-left font-black text-slate-950">P{profile.p_id ?? '-'}</th>
                      {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                        <td key={key} className="border border-slate-200 p-3 font-semibold text-slate-800">
                          {profile[key] ? `${String(profile[key].h).padStart(2, '0')}:${String(profile[key].m).padStart(2, '0')}` : '-'}
                        </td>
                      ))}
                    </tr>
                    <tr>
                      <th className="border border-slate-200 p-3 text-left font-black text-slate-950">Dimming</th>
                      {['t_on', 't1', 't2', 't3', 't4', 't5', 't_off'].map((key) => (
                        <td key={key} className="border border-slate-200 p-3 font-semibold text-slate-800">{profile[key]?.d ?? '-'}</td>
                      ))}
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-slate-200 bg-white p-3 text-sm text-slate-500 shadow-sm">
            <span>Last update</span>
            <span className="font-bold text-slate-800">{formatDate(details.lastUpdate)}</span>
          </div>
        </div>
      </div>
    </div>
  );
}
