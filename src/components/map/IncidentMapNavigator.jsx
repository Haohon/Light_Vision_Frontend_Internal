/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import {
  AlertTriangle,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock3,
  ExternalLink,
  HelpCircle,
  History,
  Landmark,
  Layers3,
  Lightbulb,
  MapPin,
  Maximize2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Search,
  ShieldAlert,
  Wrench,
  X,
} from 'lucide-react';
import { listBlackoutIncidentEpisodes, listDeviceFaultEpisodes } from '../../api/alerts';
import { listStreetlightAreaEpisodes } from '../../api/streetlightHealth';
import { INCIDENT_TYPE_OPTIONS } from '../../features/incidents/incidentMap';
import IncidentSymbolLegend from './IncidentSymbolLegend';

const formatDate = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  return Number.isNaN(date.getTime())
    ? 'Not recorded'
    : date.toLocaleString('en-MY', {
      timeZone: 'Asia/Kuala_Lumpur',
      day: 'numeric',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    });
};

const formatSeconds = (value) => {
  const seconds = Math.max(0, Number(value) || 0);
  const minutes = Math.max(1, Math.round(seconds / 60));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (hours < 24) return `${hours}h ${remMinutes}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

const formatDuration = (startValue, endValue) => {
  if (!startValue) return null;
  const start = new Date(startValue).getTime();
  const end = endValue ? new Date(endValue).getTime() : Date.now();
  if (!Number.isFinite(start)) return null;
  const diffSec = Math.max(0, Math.round((end - start) / 1000));
  return formatSeconds(diffSec);
};

const readable = (value) => String(value || '').replace(/_/g, ' ');
const identity = (value) => String(value || '')
  .trim()
  .replace(/^parlimen\s+/i, '')
  .toLowerCase();
const text = (value, fallback = '') => String(value ?? '').trim() || fallback;
const asArray = (value) => (Array.isArray(value) ? value : []);

const incidentAssets = (incident) => asArray(incident?.assets);
const incidentAssetIds = (incident) => {
  const ids = asArray(incident?.assetIds).map(text).filter(Boolean);
  return ids.length ? ids : incidentAssets(incident).map((asset) => text(asset?.id)).filter(Boolean);
};
const incidentTypes = (incident) => {
  const values = [...asArray(incident?.types), incident?.type]
    .map((value) => text(value).toLowerCase())
    .filter(Boolean);
  return [...new Set(values)];
};
const incidentState = (incident) => text(
  incident?.state || incident?.currentState || incident?.current_status || incident?.status,
  'continuing'
).toLowerCase();

const matchesState = (incident, filterState) => {
  if (filterState === 'all') return true;
  const value = incidentState(incident);
  if (filterState === 'continuing') {
    return ['new', 'continuing', 'active', 'acknowledged', 'fault'].includes(value);
  }
  if (filterState === 'recovered') return ['recovered', 'resolved', 'closed'].includes(value);
  return value === filterState;
};

const incidentMatchesQuery = (incident, search) => {
  if (!search) return true;
  return [
    incident?.parliament,
    incident?.groupId,
    incident?.blackout_group,
    incident?.type,
    incident?.typeLabel,
    ...asArray(incident?.types),
    ...asArray(incident?.warningTypes),
    ...incidentAssetIds(incident),
    ...incidentAssets(incident).flatMap((asset) => [asset?.id, asset?.warningType]),
  ].some((value) => text(value).toLowerCase().includes(search));
};

const safePayload = (value) => {
  if (value && typeof value === 'object' && !Array.isArray(value)) return value;
  if (typeof value !== 'string') return {};
  try {
    const parsed = JSON.parse(value);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed : {};
  } catch {
    return {};
  }
};

const malaysiaOperationNight = (value) => {
  const date = new Date(value || '');
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Kuala_Lumpur',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(date).reduce((result, part) => {
    if (part.type !== 'literal') result[part.type] = Number(part.value);
    return result;
  }, {});
  if (parts.hour >= 7 && parts.hour < 19) return null;
  const endingDate = new Date(Date.UTC(parts.year, parts.month - 1, parts.day));
  if (parts.hour >= 19) endingDate.setUTCDate(endingDate.getUTCDate() + 1);
  return endingDate.toISOString().slice(0, 10);
};

const malaysiaToday = () => new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Kuala_Lumpur',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
}).format(new Date());

const shiftDate = (dateKey, days) => {
  const date = new Date(`${dateKey}T12:00:00.000Z`);
  if (Number.isNaN(date.getTime())) return dateKey;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
};

const formatNight = (dateKey) => {
  if (!dateKey) return 'Unknown operation night';
  const date = new Date(`${dateKey}T12:00:00.000+08:00`);
  return `Night ending ${date.toLocaleDateString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })}`;
};

const normalizeScopePart = (value) => text(value, 'UNKNOWN')
  .toUpperCase()
  .replace(/[^A-Z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '') || 'UNKNOWN';

const recurringScopeFor = (incident) => {
  const direct = text(
    incident?.scopeKey
      || incident?.scope_key
      || incident?.recurrence?.scopeKey
      || incident?.recurrence?.scope_key
  );
  if (direct) {
    const parts = direct.split(':').filter(Boolean);
    return parts.length > 2 ? parts.slice(-2).join(':') : direct;
  }
  const parliament = incident?.parliament;
  const group = incident?.groupId || incident?.blackout_group;
  return parliament && group
    ? `${normalizeScopePart(parliament)}:${normalizeScopePart(group)}`
    : null;
};

const numberFrom = (source, fields, fallback = 0) => {
  const value = fields.map((field) => source?.[field]).find((candidate) => (
    candidate !== null && candidate !== undefined && candidate !== ''
  ));
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const desktopPanelDefault = () => (
  typeof window === 'undefined'
  || typeof window.matchMedia !== 'function'
  || window.matchMedia('(min-width: 1024px)').matches
);

const stateMeta = {
  new: { label: 'New incident', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  continuing: { label: 'Still affected', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  active: { label: 'Still affected', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  acknowledged: { label: 'Still affected', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  fault: { label: 'Still affected', className: 'bg-red-500/15 text-red-300 border-red-400/30' },
  partially_recovered: { label: 'Partial recovery', className: 'bg-amber-500/15 text-amber-300 border-amber-400/30' },
  recovered: { label: 'Recovered', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
  resolved: { label: 'Recovered', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
  closed: { label: 'Recovered', className: 'bg-emerald-500/15 text-emerald-300 border-emerald-400/30' },
};

function Stat({ label, value, tone = 'text-white' }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.04] p-3">
      <span className="block text-[9px] font-black uppercase tracking-wider text-slate-500">{label}</span>
      <strong className={`mt-1 block text-lg ${tone}`}>{value}</strong>
    </div>
  );
}

const averagePosition = (incidents) => {
  const located = incidents.filter((incident) => (
    Number.isFinite(Number(incident.longitude))
    && Number.isFinite(Number(incident.latitude))
  ));
  if (!located.length) return { longitude: null, latitude: null };
  return {
    longitude: located.reduce((sum, incident) => sum + Number(incident.longitude), 0) / located.length,
    latitude: located.reduce((sum, incident) => sum + Number(incident.latitude), 0) / located.length,
  };
};

const buildHierarchy = (incidents) => {
  const parliaments = new Map();
  incidents.forEach((incident) => {
    const parliamentKey = identity(incident.parliament);
    const groupName = text(incident.groupId || incident.blackout_group, 'Ungrouped');
    const groupKey = identity(groupName);
    if (!parliaments.has(parliamentKey)) {
      parliaments.set(parliamentKey, {
        key: parliamentKey,
        name: text(incident.parliament, 'Unknown parliament'),
        incidents: [],
        groups: new Map(),
      });
    }
    const parliament = parliaments.get(parliamentKey);
    parliament.incidents.push(incident);
    if (!parliament.groups.has(groupKey)) {
      parliament.groups.set(groupKey, {
        key: groupKey,
        name: groupName,
        incidents: [],
      });
    }
    parliament.groups.get(groupKey).incidents.push(incident);
  });

  return [...parliaments.values()]
    .map((parliament) => ({
      ...parliament,
      groups: [...parliament.groups.values()]
        .map((group) => ({
          ...group,
          assets: group.incidents.flatMap((incident) => (
            incidentAssets(incident).map((asset) => ({ ...asset, incident }))
          )),
          primaryIncident: [...group.incidents].sort((left, right) => (
            numberFrom(right, ['windowEpisodeCount', 'window_episode_count', 'recurrenceCount', 'recurrence_count', 'episodes_7d', 'episodes7d', 'repeatCycles', 'affectedCount'])
            - numberFrom(left, ['windowEpisodeCount', 'window_episode_count', 'recurrenceCount', 'recurrence_count', 'episodes_7d', 'episodes7d', 'repeatCycles', 'affectedCount'])
          ))[0] || null,
          ...averagePosition(group.incidents),
        }))
        .sort((left, right) => text(left.name).localeCompare(text(right.name))),
      ...averagePosition(parliament.incidents),
    }))
    .sort((left, right) => text(left.name).localeCompare(text(right.name)));
};

const uniqueAssetCount = (incidents) => new Set(
  incidents.flatMap(incidentAssetIds)
).size;

const recoveredAssetCount = (incidents) => new Set(
  incidents.flatMap((incident) => (
    incidentAssets(incident).filter((asset) => asset.recovered).map((asset) => asset.id)
  ))
).size;

const issueTypeCount = (incidents) => new Set(
  incidents.flatMap(incidentTypes)
).size;

const sourceSummary = (incidents) => {
  const values = new Set(incidents.flatMap((incident) => (
    asArray(incident.sources).length ? incident.sources : [incident.source]
  )).filter(Boolean));
  const labels = [];
  if ([...values].some((value) => String(value).toLowerCase().includes('selmos'))) labels.push('SELMOS');
  if ([...values].some((value) => !String(value).toLowerCase().includes('selmos'))) labels.push('S5');
  return labels.join(' + ') || 'Unknown source';
};

const normalizeEpisode = (episode, index) => {
  const payload = safePayload(episode?.latest_payload || episode?.latestPayload);
  const startedAt = episode?.first_seen_at
    || episode?.firstSeenAt
    || episode?.createdAt
    || episode?.created_at
    || null;
  const resolvedAt = episode?.resolved_at || episode?.resolvedAt || null;
  const status = text(episode?.status, resolvedAt ? 'resolved' : 'active').toLowerCase();
  const isActive = !resolvedAt && ['active', 'acknowledged', 'continuing', 'fault'].includes(status);
  return {
    ...episode,
    id: text(episode?.id || episode?.alert_key, `episode-${index}`),
    payload,
    startedAt,
    resolvedAt,
    status,
    isActive,
    night: malaysiaOperationNight(startedAt),
    isMerged: Boolean(episode?.merged_into_id || episode?.mergedIntoId),
  };
};

function RecurringHistory({ incident, windowDays, anchorDate, enabled }) {
  const scopeKey = recurringScopeFor(incident);
  const groupId = incident?.groupId || incident?.blackout_group;
  const usesV2Authority = String(incident?.source || '').toLowerCase()
    .split(',')
    .map((value) => value.trim())
    .includes('streetlight_v2');
  const episodeQuery = useQuery({
    queryKey: ['alerts', 'blackout-groups', scopeKey, usesV2Authority, 'navigator-episodes'],
    queryFn: ({ signal }) => (usesV2Authority
      ? listStreetlightAreaEpisodes(groupId, { limit: 100 }, { signal })
      : listBlackoutIncidentEpisodes(scopeKey, { page: 1, limit: 100 }, { signal })),
    enabled: Boolean(enabled && scopeKey && (!usesV2Authority || groupId)),
    staleTime: 20_000,
  });
  const episodes = useMemo(() => asArray(episodeQuery.data?.items)
    .map(normalizeEpisode)
    .filter((episode) => !episode.isMerged)
    .sort((left, right) => (
      new Date(right.startedAt || 0).getTime() - new Date(left.startedAt || 0).getTime()
    )), [episodeQuery.data]);
  const safeWindowDays = Math.max(1, Number(windowDays) || 7);
  const anchor = /^\d{4}-\d{2}-\d{2}$/.test(text(anchorDate)) ? anchorDate : malaysiaToday();
  const firstNight = shiftDate(anchor, -(safeWindowDays - 1));
  const windowEpisodes = useMemo(() => episodes.filter((episode) => (
    episode.night && episode.night >= firstNight && episode.night <= anchor
  )), [anchor, episodes, firstNight]);
  const operationNights = new Set(windowEpisodes.map((episode) => episode.night)).size;
  const suppliedWindowCycles = Number(
    incident?.[`episodes_${safeWindowDays}d`]
      ?? incident?.windowEpisodeCount
      ?? incident?.window_episode_count
      ?? incident?.episodes7d
      ?? incident?.episodes_7d
      ?? incident?.recurrenceCount
      ?? incident?.recurrence_count
      ?? incident?.repeatCycles
      ?? incident?.repeat_cycles
  );
  const repeatCycles = episodeQuery.isSuccess
    ? Math.max(windowEpisodes.length, Number.isFinite(suppliedWindowCycles) ? suppliedWindowCycles : 0)
    : (Number.isFinite(suppliedWindowCycles) ? suppliedWindowCycles : 0);
  const currentStateValue = incidentState(incident);
  const currentMeta = stateMeta[currentStateValue] || stateMeta.continuing;
  const isRecoveredNow = ['recovered', 'resolved', 'closed'].includes(currentStateValue);
  const lastRecovery = [
    ...episodes.map((episode) => episode.resolvedAt),
    incident?.lastRecovery,
    incident?.last_recovery,
    incident?.lastRecoveredAt,
    incident?.last_recovered_at,
    incident?.lastResolvedAt,
    incident?.last_resolved_at,
  ].filter(Boolean).sort((left, right) => (
    new Date(right).getTime() - new Date(left).getTime()
  ))[0] || null;

  return (
    <section className="space-y-3">
      <div>
        <h3 className="flex items-center gap-2 text-xs font-black"><History className="h-4 w-4 text-violet-400" />Recurring hotspot</h3>
        <p className="mt-1 text-[10px] leading-4 text-slate-500">The same parliament and group faulted again after recovery. Repeat cycles are distinct episodes; operation nights count only episode starts inside the 19:00–07:00 Malaysia operating window.</p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Stat label={`Repeat cycles · ${safeWindowDays}d`} value={episodeQuery.isFetching ? '…' : repeatCycles} tone="text-violet-300" />
        <Stat label="Operation nights" value={episodeQuery.isFetching ? '…' : operationNights} tone="text-cyan-300" />
        <Stat label="Current state" value={currentMeta.label} tone={isRecoveredNow ? 'text-emerald-300' : 'text-rose-300'} />
        <Stat label="Last recovery" value={formatDate(lastRecovery)} tone="text-emerald-300" />
      </div>

      <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
        <div className="flex items-start justify-between gap-3">
          <div>
            <h4 className="text-[10px] font-black uppercase tracking-wider text-slate-400">Fault → recovery timeline</h4>
            <p className="mt-1 text-[9px] leading-4 text-slate-600">Newest canonical episodes first · maximum 100 loaded</p>
          </div>
          {episodeQuery.isFetching && <span className="text-[9px] font-bold text-cyan-400">Loading…</span>}
        </div>

        {!scopeKey && <p className="mt-3 rounded-lg border border-dashed border-white/10 p-3 text-[10px] text-slate-500">Episode history is unavailable because this record has no parliament/group scope key.</p>}
        {episodeQuery.isError && <p role="alert" className="mt-3 rounded-lg border border-rose-400/20 bg-rose-400/[0.06] p-3 text-[10px] text-rose-300">Could not load recurrence episodes. The group remains selectable on the map.</p>}
        {episodeQuery.isSuccess && !episodes.length && <p className="mt-3 rounded-lg border border-dashed border-white/10 p-3 text-[10px] text-slate-500">No canonical fault episodes were returned for this group.</p>}

        {!!episodes.length && (
          <ol className="mt-3 space-y-2">
            {episodes.map((episode) => {
              const affected = episode.payload.peak_affected_count ?? episode.payload.affected_count;
              const denominator = episode.payload.denominator_count;
              return (
                <li key={episode.id} className="rounded-lg border border-white/10 bg-black/20 p-3">
                  <div className="flex items-center justify-between gap-2">
                    <strong className="text-[10px] text-slate-200">{formatNight(episode.night)}</strong>
                    <span className={`rounded-full border px-2 py-1 text-[8px] font-black uppercase ${episode.isActive ? stateMeta.active.className : stateMeta.recovered.className}`}>{episode.isActive ? 'Active episode' : 'Recovered episode'}</span>
                  </div>
                  <div className="mt-3 grid grid-cols-[10px_1fr] gap-x-2 gap-y-2 text-[10px]">
                    <span className="mt-1 h-2 w-2 rounded-full bg-rose-400" />
                    <span><strong className="text-rose-300">Fault detected</strong><span className="ml-2 text-slate-500">{formatDate(episode.startedAt)}</span></span>
                    <span className={`mt-1 h-2 w-2 rounded-full ${episode.isActive ? 'bg-rose-400' : 'bg-emerald-400'}`} />
                    <span><strong className={episode.isActive ? 'text-rose-300' : 'text-emerald-300'}>{episode.isActive ? 'Still active' : 'Recovered'}</strong><span className="ml-2 text-slate-500">{episode.isActive ? 'No recovery recorded' : formatDate(episode.resolvedAt)}</span></span>
                  </div>
                  {(affected != null || denominator != null) && <p className="mt-2 text-[9px] text-slate-500">Peak impact {affected ?? '—'} / {denominator || '—'} lanterns</p>}
                </li>
              );
            })}
          </ol>
        )}
      </div>
    </section>
  );
}

const buildLanternTransitions = (asset, incident, episodes = []) => {
  const transitions = [];

  // 1. Process historical episodes from the backend (if any)
  if (Array.isArray(episodes) && episodes.length > 0) {
    episodes.forEach((episode, index) => {
      const episodeId = episode.incident_id || episode.alert_id || episode.id || `EP-${asset?.id}-${index + 1}`;
      const ruleLabel = episode.fault_label || episode.rule_id || asset?.warningType || incident?.typeLabel || 'Operational fault';
      const epPower = episode.power_w ?? episode.power ?? episode.payload?.power ?? episode.telemetry?.power;
      const epVoltage = episode.voltage_v ?? episode.voltage ?? episode.payload?.voltage ?? episode.telemetry?.voltage;
      const epTelemetry = (epPower != null || epVoltage != null)
        ? `${epPower != null ? `${Number(epPower).toFixed(1)} W` : ''}${epVoltage != null ? ` / ${Number(epVoltage).toFixed(1)} V` : ''}`
        : 'Telemetry recorded';

      const isEpRecovered = Boolean(episode.recovered_at || episode.status === 'recovered' || episode.status === 'resolved');

      if (isEpRecovered && episode.recovered_at) {
        const duration = episode.recovery_seconds
          ? formatSeconds(episode.recovery_seconds)
          : formatDuration(episode.started_at, episode.recovered_at);
        transitions.push({
          key: `rec-${episode.id || index}`,
          at: episode.recovered_at,
          transition: 'recovered',
          label: 'RECOVERED',
          icon: CheckCircle2,
          badgeClass: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300',
          affected: '0/1',
          telemetry: '0.0 W (Normal)',
          duration: duration || '1 min',
          incidentId: episodeId,
          details: 'Fault episode ended. Lantern recovered to normal scheduled operation.',
        });
      }

      if (episode.started_at) {
        transitions.push({
          key: `fault-${episode.id || index}`,
          at: episode.started_at,
          transition: 'fault_detected',
          label: 'FAULT DETECTED',
          icon: AlertTriangle,
          badgeClass: 'border-rose-500/50 bg-rose-500/10 text-rose-300',
          affected: '1/1',
          telemetry: epTelemetry,
          duration: isEpRecovered ? (formatDuration(episode.started_at, episode.recovered_at) || 'Resolved') : '—',
          incidentId: episodeId,
          details: `Lantern entered ${ruleLabel} state. Observed ${epTelemetry}.`,
        });
      }
    });
  }

  // 2. ALWAYS incorporate the current selected operation night / active incident
  if (asset) {
    const currentNightTime = asset.sampledAt
      || asset.firstStartedAt
      || asset.currentStartedAt
      || asset.lastStartedAt
      || asset.lastEvidenceAt
      || incident?.latestAt
      || incident?.startedAt;
    const currentNightMs = currentNightTime ? new Date(currentNightTime).getTime() : 0;

    // Check if an existing transition already represents this exact event timestamp
    const alreadyHasCurrentEvent = currentNightMs > 0 && transitions.some((t) => {
      const tMs = new Date(t.at).getTime();
      return Math.abs(tMs - currentNightMs) < 60000;
    });

    if (!alreadyHasCurrentEvent && currentNightMs > 0) {
      const incidentId = asset.linkedAlertId || incident?.incident_id || incident?.id || `INC-${asset.id}`;
      const ruleLabel = asset.warningType || incident?.typeLabel || 'Operational fault';
      const telemetryStr = asset.power != null || asset.voltage != null
        ? `${asset.power != null ? `${Number(asset.power).toFixed(1)} W` : ''}${asset.voltage != null ? ` / ${Number(asset.voltage).toFixed(1)} V` : ''}`
        : 'Telemetry anomaly';

      const isCurrentRecovered = Boolean(asset.recovered || asset.status === 'resolved' || asset.status === 'recovered');

      if (isCurrentRecovered) {
        const recoveryTime = asset.lastRecoveredAt || asset.resolvedAt || currentNightTime;
        const duration = formatDuration(currentNightTime, recoveryTime);
        transitions.push({
          key: `rec-curr-${asset.id}`,
          at: recoveryTime,
          transition: 'recovered',
          label: 'RECOVERED',
          icon: CheckCircle2,
          badgeClass: 'border-emerald-500/50 bg-emerald-500/10 text-emerald-300',
          affected: '0/1',
          telemetry: '0.0 W (Normal)',
          duration: duration || '1 min',
          incidentId,
          details: 'Fault episode ended. Lantern recovered to normal scheduled operation.',
        });
      }

      transitions.push({
        key: `fault-curr-${asset.id}`,
        at: currentNightTime,
        transition: 'fault_detected',
        label: 'FAULT DETECTED',
        icon: AlertTriangle,
        badgeClass: 'border-rose-500/50 bg-rose-500/10 text-rose-300',
        affected: '1/1',
        telemetry: telemetryStr,
        duration: isCurrentRecovered ? (formatDuration(currentNightTime, asset.lastRecoveredAt) || '1 min') : 'Ongoing',
        incidentId,
        details: `Lantern entered ${ruleLabel} state. Observed ${telemetryStr}.`,
      });
    }
  }

  return transitions.sort((a, b) => new Date(b.at).getTime() - new Date(a.at).getTime());
};

function LanternIncidentTimeline({ asset, incident }) {
  const [isModalOpen, setIsModalOpen] = useState(false);

  const { data: episodeData, isFetching: isEpisodesLoading } = useQuery({
    queryKey: ['alerts', 'fault-history', asset?.id, 'episodes'],
    queryFn: ({ signal }) => listDeviceFaultEpisodes(
      asset.id,
      { limit: 25 },
      { signal }
    ),
    enabled: Boolean(asset?.id),
    staleTime: 30_000,
  });

  const episodes = asArray(episodeData?.items);
  const transitions = useMemo(
    () => buildLanternTransitions(asset, incident, episodes),
    [asset, incident, episodes]
  );

  const isRecovered = Boolean(
    asset.recovered
    || asset.status === 'resolved'
    || asset.status === 'recovered'
    || transitions.some((t) => t.transition === 'recovered')
  );

  return (
    <>
      <section className="rounded-xl border border-cyan-400/25 bg-slate-950/80 p-3" aria-label="Lantern incident status-change timeline">
        <div className="flex items-center justify-between gap-2 border-b border-white/10 pb-2">
          <div className="flex items-center gap-1.5">
            <Clock3 className="h-3.5 w-3.5 text-cyan-400" />
            <strong className="text-[10px] font-black uppercase tracking-wider text-cyan-400">
              Status Change Timeline
            </strong>
          </div>
          <div className="flex items-center gap-1.5">
            <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[8px] font-black uppercase ${isRecovered ? 'border-emerald-500/40 bg-emerald-500/10 text-emerald-300' : 'border-rose-500/40 bg-rose-500/10 text-rose-300'}`}>
              {isRecovered ? <CheckCircle2 className="h-2.5 w-2.5" /> : <AlertTriangle className="h-2.5 w-2.5" />}
              {isRecovered ? 'Recovered' : 'Still Active'}
            </span>
            <button
              type="button"
              onClick={() => setIsModalOpen(true)}
              title="Expand full timeline table"
              className="grid h-6 w-6 place-items-center rounded bg-white/5 text-slate-400 hover:bg-white/15 hover:text-white transition"
            >
              <Maximize2 className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* Status Change Table */}
        <div className="mt-3 overflow-x-auto custom-scrollbar">
          <table className="w-full min-w-[480px] text-left text-xs">
            <thead className="border-b border-white/10 text-[8.5px] font-black uppercase tracking-wider text-slate-400">
              <tr>
                <th className="pb-2 pr-2">Changed At</th>
                <th className="pb-2 px-2">Status Change</th>
                <th className="pb-2 px-2">Telemetry</th>
                <th className="pb-2 px-2">Episode Duration</th>
                <th className="pb-2 pl-2">Incident ID</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-white/5 text-[9.5px]">
              {transitions.map((row) => {
                const Icon = row.icon;
                return (
                  <tr key={row.key} className="transition hover:bg-white/[0.03]">
                    <td className="py-2.5 pr-2 font-semibold text-slate-200 whitespace-nowrap">
                      {formatDate(row.at)}
                    </td>
                    <td className="py-2.5 px-2 whitespace-nowrap">
                      <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-[8px] font-black uppercase ${row.badgeClass}`}>
                        <Icon className="h-2.5 w-2.5" />
                        {row.label}
                      </span>
                    </td>
                    <td className="py-2.5 px-2 font-mono font-bold text-slate-300 whitespace-nowrap">
                      {row.telemetry}
                    </td>
                    <td className="py-2.5 px-2 font-bold text-slate-300 whitespace-nowrap">
                      {row.duration}
                    </td>
                    <td className="py-2.5 pl-2 font-mono font-semibold text-cyan-400 whitespace-nowrap">
                      {row.incidentId}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>

        <div className="mt-2.5 border-t border-white/10 pt-2 flex items-center justify-between text-[9px] text-slate-400">
          <span>{transitions.length} status change event{transitions.length === 1 ? '' : 's'}</span>
          <button
            type="button"
            onClick={() => setIsModalOpen(true)}
            className="font-bold text-cyan-400 hover:text-cyan-300 flex items-center gap-1"
          >
            <span>View Full Details</span>
            <ExternalLink className="h-2.5 w-2.5" />
          </button>
        </div>
      </section>

      {/* Expanded Modal Table matching user screenshot */}
      {isModalOpen && (
        <div
          className="fixed inset-0 z-[120] grid place-items-center bg-slate-950/80 p-4 backdrop-blur-md"
          onMouseDown={(e) => e.target === e.currentTarget && setIsModalOpen(false)}
        >
          <section className="flex max-h-[88vh] w-full max-w-5xl flex-col overflow-hidden rounded-2xl border border-cyan-500/30 bg-[#080d18] text-white shadow-2xl">
            <header className="flex items-start justify-between border-b border-white/10 px-5 py-4">
              <div className="flex gap-3">
                <History className="mt-0.5 h-5 w-5 text-cyan-400" />
                <div>
                  <h3 className="text-base font-black text-white">
                    Lantern {asset.id} · Status Change Timeline
                  </h3>
                  <p className="mt-0.5 text-[10px] font-semibold text-slate-400">
                    Chronological lifecycle of fault detections, telemetry states, and recoveries
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10 hover:text-white"
              >
                <X className="h-4 w-4" />
              </button>
            </header>

            <div className="custom-scrollbar overflow-auto p-4">
              <table className="w-full min-w-[850px] text-left text-xs border-collapse">
                <thead className="sticky top-0 bg-[#0c1524] text-[9px] font-black uppercase tracking-wider text-slate-400">
                  <tr className="border-b border-white/10">
                    <th className="p-3">Changed At</th>
                    <th className="p-3">Status Change</th>
                    <th className="p-3">Telemetry / State</th>
                    <th className="p-3">Episode Duration</th>
                    <th className="p-3">Technical Incident ID</th>
                    <th className="p-3">Details</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/10">
                  {transitions.map((row) => {
                    const Icon = row.icon;
                    return (
                      <tr key={row.key} className="transition hover:bg-white/[0.03]">
                        <td className="p-3 font-semibold text-slate-200 whitespace-nowrap">
                          {formatDate(row.at)}
                        </td>
                        <td className="p-3 whitespace-nowrap">
                          <span className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[9px] font-black uppercase ${row.badgeClass}`}>
                            <Icon className="h-3 w-3" />
                            {row.label}
                          </span>
                        </td>
                        <td className="p-3 font-mono font-bold text-slate-200 whitespace-nowrap">
                          {row.telemetry}
                        </td>
                        <td className="p-3 font-bold text-slate-200 whitespace-nowrap">
                          {row.duration}
                        </td>
                        <td className="p-3 font-mono text-[10px] font-semibold text-cyan-400 whitespace-nowrap">
                          {row.incidentId}
                        </td>
                        <td className="p-3 text-slate-400 text-[11px] leading-relaxed">
                          {row.details}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
              {isEpisodesLoading && (
                <div className="p-4 text-center text-xs text-slate-400">Loading episode records…</div>
              )}
            </div>

            <footer className="flex items-center justify-between border-t border-white/10 px-5 py-3 text-xs text-slate-400">
              <span>{transitions.length} status change records for lantern {asset.id}</span>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="rounded-lg bg-cyan-500 px-4 py-1.5 text-xs font-black text-slate-950 hover:bg-cyan-400 transition"
              >
                Close
              </button>
            </footer>
          </section>
        </div>
      )}
    </>
  );
}

function IncidentMapNavigator({
  incidents = [],
  selectedIncident,
  onSelectIncident,
  onFocusIncident,
  onScopeChange,
  isLoading,
  historicalDate,
  lens = 'night',
  onLensChange,
  filters,
  onFilterChange,
  selectedAssetId,
  onSelectAsset,
  onFocusScope,
  recurringWindowDays = 7,
}) {
  const [showList, setShowList] = useState(desktopPanelDefault);
  const [showDetails, setShowDetails] = useState(desktopPanelDefault);
  const [showGuide, setShowGuide] = useState(false);
  const [localFilters, setLocalFilters] = useState({ query: '', type: 'all', state: 'all' });
  const [level, setLevel] = useState('parliament');
  const [selectedParliamentKey, setSelectedParliamentKey] = useState(null);
  const [selectedGroupKey, setSelectedGroupKey] = useState(null);
  const isRecurring = lens === 'recurring';
  const activeFilters = filters == null ? localFilters : filters;
  const query = text(activeFilters?.query);
  const type = text(activeFilters?.type, 'all');
  const state = text(activeFilters?.state, 'all');
  const search = query.toLowerCase();

  const updateFilters = (patch) => {
    const next = {
      ...(filters == null ? localFilters : filters),
      query,
      type,
      state,
      ...patch,
    };
    if (filters == null) setLocalFilters(next);
    onFilterChange?.(next);
  };

  const filteredIncidents = useMemo(() => asArray(incidents).filter((incident) => {
    const types = incidentTypes(incident);
    const matchesType = type === 'all'
      || types.includes(type.toLowerCase())
      || (isRecurring && type === 'blackout' && !types.length);
    return matchesType
      && matchesState(incident, state)
      && incidentMatchesQuery(incident, search);
  }), [incidents, isRecurring, search, state, type]);
  const hierarchy = useMemo(() => buildHierarchy(filteredIncidents), [filteredIncidents]);
  const selectedParliament = hierarchy.find((item) => item.key === selectedParliamentKey) || null;
  const selectedGroup = selectedParliament?.groups.find((item) => item.key === selectedGroupKey) || null;
  const selectedState = selectedIncident
    ? stateMeta[incidentState(selectedIncident)] || stateMeta.continuing
    : null;
  const recoveredTotal = recoveredAssetCount(filteredIncidents);
  const activeTotal = Math.max(0, uniqueAssetCount(filteredIncidents) - recoveredTotal);
  const recurringRecoveredTotal = filteredIncidents.filter((incident) => (
    ['recovered', 'resolved', 'closed'].includes(incidentState(incident))
  )).length;
  const recurringActiveTotal = filteredIncidents.length - recurringRecoveredTotal;

  useEffect(() => {
    if (!selectedIncident) return;
    setSelectedParliamentKey(identity(selectedIncident.parliament));
    setSelectedGroupKey(identity(selectedIncident.groupId || selectedIncident.blackout_group));
    setLevel(incidentAssets(selectedIncident).length ? 'lantern' : 'group');
    setShowDetails(true);
  }, [selectedIncident]);

  useEffect(() => {
    if (selectedParliamentKey && !selectedParliament) {
      setSelectedParliamentKey(null);
      setSelectedGroupKey(null);
      setLevel('parliament');
    } else if (selectedGroupKey && !selectedGroup) {
      setSelectedGroupKey(null);
      setLevel('group');
    }
  }, [selectedGroup, selectedGroupKey, selectedParliament, selectedParliamentKey]);

  useEffect(() => {
    setSelectedParliamentKey(null);
    setSelectedGroupKey(null);
    setLevel('parliament');
  }, [lens]);

  const goBack = () => {
    updateFilters({ query: '' });
    onSelectIncident?.(null);
    onSelectAsset?.(null, null);
    if (level === 'lantern') {
      setSelectedGroupKey(null);
      setLevel('group');
      onScopeChange?.({ parliament: selectedParliament?.name || null });
    } else if (level === 'group') {
      setSelectedParliamentKey(null);
      setLevel('parliament');
      onScopeChange?.(null);
    }
  };

  const selectParliament = (parliament) => {
    onSelectIncident?.(null);
    onSelectAsset?.(null, null);
    setSelectedParliamentKey(parliament.key);
    setSelectedGroupKey(null);
    setLevel('group');
    updateFilters({ query: '' });
    onScopeChange?.({ parliament: parliament.name });
    onFocusScope?.(parliament.incidents);
  };

  const selectGroup = (group) => {
    onSelectIncident?.(null);
    onSelectAsset?.(null, null);
    setSelectedGroupKey(group.key);
    setLevel(group.assets.length ? 'lantern' : 'group');
    updateFilters({ query: '' });
    onScopeChange?.({ parliament: selectedParliament?.name, groupId: group.name });
    onFocusScope?.(group.incidents);
    if (!group.assets.length && isRecurring && group.primaryIncident) {
      onSelectIncident?.(group.primaryIncident);
      setShowDetails(true);
    }
  };

  const selectLantern = (asset, incident) => {
    const focusTarget = {
      ...incident,
      assetId: asset.id,
      asset,
      assets: [asset],
      assetIds: [asset.id],
      longitude: Number.isFinite(Number(asset.longitude)) ? Number(asset.longitude) : incident.longitude,
      latitude: Number.isFinite(Number(asset.latitude)) ? Number(asset.latitude) : incident.latitude,
    };
    onSelectIncident?.(incident);
    onSelectAsset?.(asset, incident);
    onScopeChange?.({ parliament: incident.parliament, groupId: incident.groupId, assetId: asset.id });
    if (onFocusIncident) onFocusIncident(focusTarget);
    else onFocusScope?.([focusTarget]);
    setShowDetails(true);
  };

  const focusSelectedIncident = () => {
    if (!selectedIncident) return;
    if (onFocusIncident) onFocusIncident(selectedIncident);
    else onFocusScope?.([selectedIncident]);
  };

  const selectedAsset = selectedIncident && selectedAssetId
    ? incidentAssets(selectedIncident).find((asset) => (
      identity(asset.id) === identity(selectedAssetId)
    )) || null
    : null;

  const levelTitle = level === 'parliament'
    ? 'Select Parliament'
    : level === 'group'
      ? selectedParliament?.name || 'Select Group'
      : selectedGroup?.name || 'Select Lantern';
  const LevelIcon = level === 'parliament' ? Landmark : level === 'group' ? Layers3 : Lightbulb;

  const parliamentRows = hierarchy;
  const groupRows = selectedParliament?.groups || [];
  const lanternRows = (selectedGroup?.assets || []).filter(({ incident, id, warningType }) => {
    if (!search) return true;
    const incidentContext = [
      incident.parliament,
      incident.groupId,
      incident.typeLabel,
      ...incidentTypes(incident),
      ...asArray(incident.warningTypes),
    ].join(' ').toLowerCase();
    return incidentContext.includes(search) || `${id} ${warningType}`.toLowerCase().includes(search);
  });

  return (
    <>
      <IncidentSymbolLegend showList={showList} />

      <div className="pointer-events-none absolute bottom-[56px] left-2 right-2 z-20 h-[min(68vh,620px)] sm:right-auto sm:w-[340px] lg:left-3 lg:right-auto lg:top-3 lg:h-auto">
        <button type="button" onClick={() => setShowList(true)} title="Show incident hierarchy" aria-label="Browse incidents" aria-expanded={showList} className={`pointer-events-auto absolute bottom-0 left-0 flex h-11 items-center justify-center gap-2 rounded-xl border border-slate-500/40 bg-[#1e293b] px-3 text-slate-200 shadow-xl transition lg:bottom-auto lg:top-0 lg:h-12 lg:w-12 lg:px-0 ${showList ? '-translate-x-5 scale-75 opacity-0 pointer-events-none' : ''}`}>
          <PanelLeftOpen className="h-5 w-5" />
          <span className="text-[10px] font-black uppercase lg:hidden">Browse incidents</span>
        </button>

        <section aria-label="Incident hierarchy" className={`pointer-events-auto absolute inset-0 flex origin-bottom flex-col overflow-hidden rounded-xl border border-slate-500/50 bg-[#080b10] text-slate-100 shadow-2xl transition duration-500 lg:origin-left ${showList ? '' : 'translate-y-[105%] scale-y-95 opacity-0 pointer-events-none lg:translate-y-0 lg:-translate-x-[105%] lg:scale-x-95 lg:scale-y-100'}`}>
          <header className="border-b border-white/10 px-3 py-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <strong className="flex items-center gap-2 text-sm"><ShieldAlert className="h-4 w-4 text-rose-400" />Incident hierarchy</strong>
                <span className="mt-1 block text-[9px] font-semibold uppercase tracking-wider text-slate-500">{isRecurring ? `${recurringWindowDays}-day recurring hotspots` : `${historicalDate} · whole operation night`}</span>
              </div>
              <button type="button" onClick={() => setShowList(false)} aria-label="Hide incident hierarchy" aria-expanded={showList} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10"><PanelLeftClose className="h-4 w-4" /></button>
            </div>
            <div className="mt-3 flex items-center gap-1 text-[8px] font-black uppercase tracking-wider">
              {['Parliament', 'Group', 'Lantern'].map((item, index) => {
                const activeIndex = level === 'parliament' ? 0 : level === 'group' ? 1 : 2;
                return (
                  <span key={item} className="flex items-center gap-1">
                    {index > 0 && <ChevronRight className="h-3 w-3 text-slate-700" />}
                    <span className={index === activeIndex ? 'text-cyan-300' : index < activeIndex ? 'text-slate-400' : 'text-slate-700'}>{item}</span>
                  </span>
                );
              })}
            </div>
          </header>

          <div className="space-y-2 border-b border-white/10 p-3">
            <div className="grid grid-cols-2 rounded-lg border border-white/10 bg-white/[0.03] p-1" aria-label="Incident analysis lens">
              <button type="button" aria-pressed={!isRecurring} disabled={!onLensChange} onClick={() => onLensChange?.('night')} className={`rounded-md px-2 py-2 text-[9px] font-black uppercase transition disabled:cursor-default ${!isRecurring ? 'bg-cyan-400 text-slate-950' : 'text-slate-500 hover:text-slate-200'}`}>Selected night</button>
              <button type="button" aria-pressed={isRecurring} disabled={!onLensChange} onClick={() => onLensChange?.('recurring')} className={`rounded-md px-2 py-2 text-[9px] font-black uppercase transition disabled:cursor-default ${isRecurring ? 'bg-violet-400 text-slate-950' : 'text-slate-500 hover:text-slate-200'}`}>Recurring {recurringWindowDays}d</button>
            </div>
            <div className="flex items-center gap-2">
              {level !== 'parliament' && <button type="button" onClick={goBack} aria-label={`Back to ${level === 'lantern' ? 'groups' : 'parliaments'}`} className="grid h-9 w-9 shrink-0 place-items-center rounded-lg border border-white/10 bg-white/5 hover:bg-white/10"><ChevronLeft className="h-4 w-4" /></button>}
              <div className="min-w-0 flex-1">
                <span className="flex items-center gap-2 text-[10px] font-black uppercase tracking-wider text-cyan-300"><LevelIcon className="h-3.5 w-3.5" />{levelTitle}</span>
              </div>
            </div>
            <div className="relative">
              <Search className="pointer-events-none absolute left-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-500" />
              <input value={query} onChange={(event) => updateFilters({ query: event.target.value })} aria-label="Search incidents, groups, types, or lantern IDs" placeholder="Search group, type, or lantern" className="h-10 w-full rounded-xl border border-white/10 bg-white/5 pl-9 pr-3 text-xs outline-none focus:border-cyan-400" />
            </div>
            <div className="grid grid-cols-2 gap-2">
              <select value={type} onChange={(event) => updateFilters({ type: event.target.value, query: '' })} aria-label="Filter by incident type" className="h-9 min-w-0 rounded-lg border border-white/10 bg-[#182232] px-2 text-[10px] font-bold outline-none">
                {INCIDENT_TYPE_OPTIONS.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
              <select value={state} onChange={(event) => updateFilters({ state: event.target.value, query: '' })} aria-label="Filter by current recovery state" className="h-9 min-w-0 rounded-lg border border-white/10 bg-[#182232] px-2 text-[10px] font-bold outline-none">
                <option value="all">All recovery states</option>
                <option value="continuing">Still affected</option>
                <option value="partially_recovered">Partial recovery</option>
                <option value="recovered">Recovered</option>
              </select>
            </div>
            {level === 'parliament' && <div className="grid grid-cols-2 gap-2"><Stat label={isRecurring ? 'Active hotspot groups' : 'Still affected'} value={isRecurring ? recurringActiveTotal : activeTotal} tone="text-rose-300" /><Stat label={isRecurring ? 'Recovered hotspot groups' : 'Recovered'} value={isRecurring ? recurringRecoveredTotal : recoveredTotal} tone="text-emerald-300" /></div>}
            <div className="rounded-xl border border-white/10 bg-white/[0.025]">
              <button type="button" onClick={() => setShowGuide((value) => !value)} aria-expanded={showGuide} className="flex w-full items-center justify-between gap-2 px-3 py-2 text-left text-[10px] font-black text-slate-300 hover:bg-white/[0.04]">
                <span className="flex items-center gap-2"><HelpCircle className="h-3.5 w-3.5 text-cyan-400" />What the map symbols mean</span>
                <ChevronRight className={`h-3.5 w-3.5 text-slate-500 transition ${showGuide ? 'rotate-90' : ''}`} />
              </button>
              {showGuide && (
                <div className="space-y-2 border-t border-white/10 px-3 py-3 text-[9px] leading-4 text-slate-500">
                  <p><strong className="text-slate-300">Red/green number = lanterns</strong> in that status, not incident records. <strong className="text-slate-300">! number = active groups</strong> whose lantern count was not reported. <strong className="text-violet-300">number× = fault episodes.</strong></p>
                  <p><strong className="text-slate-300">Zoomed out:</strong> nearby group badges cluster; click a badge to expand the area. <strong className="text-slate-300">Group level:</strong> a row focuses all incidents in that scope. <strong className="text-slate-300">Zoomed in:</strong> individual lantern symbols replace the group view; click one for its exact reading and location.</p>
                  <p><strong className="text-yellow-300">Yellow highlighted area:</strong> the footprint derived from that group’s exact lantern coordinates. It shows which mapped lanterns belong together; it is not a surveyed land or administrative boundary.</p>
                  {isRecurring && <p><strong className="text-violet-300">Recurring {recurringWindowDays}d:</strong> the same parliament + group faulted in repeated cycles, even if it recovered between them. Green means recovered now; it does not erase earlier repeat faults.</p>}
                </div>
              )}
            </div>
          </div>

          <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto p-2">
            {level === 'parliament' && parliamentRows.map((parliament) => (
              <button key={parliament.key} type="button" onClick={() => selectParliament(parliament)} aria-label={`Focus ${parliament.name} and show its incident groups`} className="mb-2 w-full rounded-xl border border-white/10 bg-white/[0.04] p-3 text-left transition hover:border-cyan-400/50 hover:bg-cyan-500/[0.07]">
                <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{parliament.name}</strong><ChevronRight className="h-4 w-4 text-slate-500" /></span>
                <span className="mt-2 flex flex-wrap gap-3 text-[9px] font-bold text-slate-500"><span>{parliament.groups.length} {isRecurring ? 'hotspot groups' : 'incident groups'}</span><span>{uniqueAssetCount(parliament.incidents)} known lanterns</span><span className="text-cyan-500">{sourceSummary(parliament.incidents)}</span></span>
              </button>
            ))}

            {level === 'group' && groupRows.map((group) => (
              <button key={group.key} type="button" onClick={() => selectGroup(group)} aria-label={`${group.assets.length ? 'Focus and inspect' : 'Open group history for'} ${group.name}`} className={`mb-2 w-full rounded-xl border p-3 text-left transition hover:border-cyan-400/50 hover:bg-cyan-500/[0.07] ${selectedGroupKey === group.key ? 'border-cyan-400/60 bg-cyan-500/[0.08]' : 'border-white/10 bg-white/[0.04]'}`}>
                <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{group.name}</strong>{group.assets.length ? <ChevronRight className="h-4 w-4 text-slate-500" /> : <History className="h-4 w-4 text-violet-400" />}</span>
                <span className="mt-2 flex flex-wrap gap-3 text-[9px] font-bold text-slate-500">
                  <span>{uniqueAssetCount(group.incidents)} known lanterns</span>
                  <span>{issueTypeCount(group.incidents)} issue {issueTypeCount(group.incidents) === 1 ? 'type' : 'types'}</span>
                  {isRecurring
                    ? <span className="text-violet-300">{numberFrom(group.primaryIncident, ['windowEpisodeCount', 'window_episode_count', 'episodes_7d', 'episodes7d', 'recurrenceCount', 'recurrence_count', 'repeatCycles', 'repeat_cycles'], group.incidents.length)} repeat cycles</span>
                    : <span>{recoveredAssetCount(group.incidents)} recovered</span>}
                  <span className="text-cyan-500">{sourceSummary(group.incidents)}</span>
                </span>
                {!group.assets.length && <span className="mt-2 block text-[9px] font-semibold text-slate-400">Group-level record · open recurrence details</span>}
              </button>
            ))}

            {level === 'lantern' && lanternRows.map(({ incident, ...asset }) => {
              const meta = stateMeta[incidentState(incident)] || stateMeta.continuing;
              const isSelectedAsset = selectedAssetId
                ? identity(selectedAssetId) === identity(asset.id)
                : selectedIncident?.id === incident.id;
              return (
                <button key={`${incident.id}:${asset.id}:${asset.warningType}`} type="button" onClick={() => selectLantern(asset, incident)} aria-pressed={isSelectedAsset} aria-label={`Select lantern ${asset.id} and focus its exact location`} className={`mb-2 w-full rounded-xl border p-3 text-left transition ${isSelectedAsset ? 'border-cyan-400 bg-cyan-500/10' : 'border-white/10 bg-white/[0.04] hover:border-white/25'}`}>
                  <span className="flex items-center justify-between gap-2"><strong className="truncate font-mono text-xs">{asset.id}</strong><ChevronRight className="h-4 w-4 text-slate-500" /></span>
                  <span className="mt-1 block truncate text-[9px] text-slate-500">{readable(asset.warningType)}</span>
                  <span className={`mt-2 inline-flex rounded-full border px-2 py-1 text-[8px] font-black uppercase ${asset.recovered ? stateMeta.recovered.className : meta.className}`}>{asset.recovered ? 'Recovered' : meta.label}</span>
                </button>
              );
            })}

            {isLoading && <div className="p-5 text-center text-xs text-slate-400">Loading {isRecurring ? 'recurring hotspots' : 'whole-night incidents'}…</div>}
            {!isLoading && ((level === 'parliament' && !parliamentRows.length) || (level === 'group' && !groupRows.length) || (level === 'lantern' && !lanternRows.length)) && (
              <div className="p-7 text-center"><AlertTriangle className="mx-auto h-6 w-6 text-slate-600" /><strong className="mt-3 block text-xs">No incidents at this level</strong><span className="mt-1 block text-[10px] text-slate-500">Try another incident type, recovery state, or search.</span></div>
            )}
          </div>
        </section>
      </div>

      <div className={`pointer-events-none absolute bottom-[56px] left-2 right-2 top-[72px] z-30 sm:left-auto sm:w-[360px] lg:bottom-[56px] lg:right-3 lg:top-3 ${selectedIncident ? '' : 'hidden lg:block'}`}>
        <button type="button" onClick={() => setShowDetails(true)} title="Show incident details" aria-label="Show incident details" aria-expanded={showDetails} className={`pointer-events-auto absolute bottom-0 right-0 grid h-12 w-12 place-items-center rounded-xl border border-slate-500/40 bg-[#1e293b] text-slate-200 shadow-xl transition lg:bottom-auto lg:top-0 ${showDetails ? 'translate-x-5 scale-75 opacity-0 pointer-events-none' : ''}`}>
          <PanelRightOpen className="h-5 w-5" />
        </button>

        <section aria-label="Incident details" className={`pointer-events-auto absolute inset-0 flex origin-bottom flex-col overflow-hidden rounded-xl border border-slate-500/50 bg-[#080b10] text-slate-100 shadow-2xl transition duration-500 lg:origin-right ${showDetails ? '' : 'translate-y-[105%] scale-y-95 opacity-0 pointer-events-none lg:translate-y-0 lg:translate-x-[105%] lg:scale-x-95 lg:scale-y-100'}`}>
          <header className="flex items-center justify-between border-b border-white/10 px-3 py-3">
            <div><strong className="text-sm">Incident details</strong><span className="mt-1 block text-[9px] uppercase tracking-wider text-slate-500">{isRecurring ? 'Repeat cycles · current state · timeline' : 'Impact · recovery · maintenance'}</span></div>
            <button type="button" onClick={() => setShowDetails(false)} aria-label="Hide incident details" aria-expanded={showDetails} className="grid h-8 w-8 place-items-center rounded-lg bg-white/5 text-slate-400 hover:bg-white/10"><PanelRightClose className="h-4 w-4" /></button>
          </header>

          {!selectedIncident ? (
            <div className="grid flex-1 place-items-center p-8 text-center"><div><MapPin className="mx-auto h-8 w-8 text-cyan-500/70" /><strong className="mt-4 block text-sm">{isRecurring ? 'Select a recurring group' : 'Select a lantern incident'}</strong><p className="mt-2 text-xs leading-5 text-slate-500">{isRecurring ? 'Choose a hotspot group—even one without mapped lanterns—to inspect repeat fault cycles, current state, and recovery history.' : 'Drill down through Parliament, group, and lantern, or click a map marker to inspect its impact, recovery, and maintenance work.'}</p></div></div>
          ) : (
            <div className="custom-scrollbar min-h-0 flex-1 space-y-5 overflow-y-auto p-4">
              <section>
                <span className={`inline-flex rounded-full border px-2 py-1 text-[8px] font-black uppercase ${selectedState.className}`}>{selectedState.label}</span>
                <h2 className="mt-3 text-lg font-black">{selectedIncident.typeLabel || (isRecurring ? 'Recurring fault hotspot' : readable(selectedIncident.type))}</h2>
                <p className="mt-1 text-xs text-slate-400">{selectedIncident.parliament} · {selectedIncident.groupId || selectedIncident.blackout_group}</p>
                <button type="button" onClick={focusSelectedIncident} className="mt-3 flex h-9 items-center gap-2 rounded-lg bg-cyan-400 px-3 text-[10px] font-black uppercase text-slate-950 hover:bg-cyan-300"><MapPin className="h-3.5 w-3.5" />Focus on map</button>
              </section>

              {selectedAsset && (
                <>
                  <section className="rounded-xl border border-cyan-400/25 bg-cyan-400/[0.06] p-3" aria-label={`Selected lantern ${selectedAsset.id} evidence`}>
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <span className="text-[8px] font-black uppercase tracking-wider text-cyan-400">Selected lantern</span>
                        <strong className="mt-1 block truncate font-mono text-sm text-white">{selectedAsset.id}</strong>
                      </div>
                      <span className={`shrink-0 rounded-full border px-2 py-1 text-[8px] font-black uppercase ${selectedAsset.recovered ? stateMeta.recovered.className : stateMeta.continuing.className}`}>{selectedAsset.recovered ? 'Recovered' : 'Affected'}</span>
                    </div>
                    <dl className="mt-3 grid grid-cols-2 gap-x-3 gap-y-2 text-[10px]">
                      <div><dt className="text-slate-500">Fault type</dt><dd className="mt-0.5 font-bold text-slate-200">{readable(selectedAsset.warningType || selectedIncident.typeLabel) || 'Operational warning'}</dd></div>
                      <div><dt className="text-slate-500">Last evidence</dt><dd className="mt-0.5 font-bold text-slate-200">{formatDate(selectedAsset.sampledAt || selectedIncident.latestAt)}</dd></div>
                      <div><dt className="text-slate-500">Voltage</dt><dd className="mt-0.5 font-bold text-slate-200">{selectedAsset.voltage == null ? 'Not recorded' : `${Number(selectedAsset.voltage).toFixed(1)} V`}</dd></div>
                      <div><dt className="text-slate-500">Power</dt><dd className="mt-0.5 font-bold text-slate-200">{selectedAsset.power == null ? 'Not recorded' : `${Number(selectedAsset.power).toFixed(1)} W`}</dd></div>
                      <div className="col-span-2"><dt className="text-slate-500">Map coordinates</dt><dd className="mt-0.5 font-mono font-bold text-slate-200">{Number.isFinite(Number(selectedAsset.latitude)) && Number.isFinite(Number(selectedAsset.longitude)) ? `${Number(selectedAsset.latitude).toFixed(6)}, ${Number(selectedAsset.longitude).toFixed(6)}` : 'Exact coordinate not recorded; using group position'}</dd></div>
                    </dl>
                  </section>

                  <LanternIncidentTimeline asset={selectedAsset} incident={selectedIncident} />
                </>
              )}

              {!isRecurring && <section>
                <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">Whole-night result</h3>
                <div className="mt-2 grid grid-cols-2 gap-2">
                  <Stat label="Affected" value={numberFrom(selectedIncident, ['affectedCount', 'affected_count'])} tone="text-rose-300" />
                  <Stat label="Recovered" value={numberFrom(selectedIncident, ['recoveredCount', 'recovered_count'])} tone="text-emerald-300" />
                  <Stat label="Remaining" value={numberFrom(selectedIncident, ['remainingCount', 'remaining_count', 'affectedCount', 'affected_count'])} tone="text-amber-300" />
                  <Stat label="Severity" value={readable(selectedIncident.severity) || 'Not set'} />
                </div>
              </section>}

              {isRecurring && (
                <RecurringHistory
                  incident={selectedIncident}
                  windowDays={recurringWindowDays}
                  anchorDate={historicalDate}
                  enabled={showDetails}
                />
              )}

              {!isRecurring && <section className="rounded-xl border border-white/10 bg-white/[0.03] p-3">
                <h3 className="flex items-center gap-2 text-xs font-black"><CheckCircle2 className="h-4 w-4 text-emerald-400" />Recovery determination</h3>
                <dl className="mt-3 space-y-2 text-[10px]">
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Method</dt><dd className="text-right font-bold">{selectedIncident.recoveryType || 'Not recovered'}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Evidence</dt><dd className="text-right font-bold">{numberFrom(selectedIncident, ['recoveredCount', 'recovered_count']) ? 'Linked alert resolved during selected operation night' : 'Warning remains unresolved'}</dd></div>
                  <div className="flex justify-between gap-3"><dt className="text-slate-500">Last evidence</dt><dd className="text-right font-bold">{formatDate(selectedIncident.latestAt)}</dd></div>
                </dl>
              </section>}

              {!isRecurring && <section>
                <h3 className="flex items-center gap-2 text-xs font-black"><Wrench className="h-4 w-4 text-amber-400" />Maintenance</h3>
                <div className="mt-2 space-y-2">
                  {asArray(selectedIncident.maintenance).map((issue) => (
                    <article key={issue.id || issue.issueNumber} className="rounded-xl border border-amber-400/20 bg-amber-400/[0.06] p-3">
                      <span className="flex items-center justify-between gap-2"><strong className="truncate text-xs">{issue.issueNumber || issue.title}</strong><span className="rounded-full bg-amber-400/15 px-2 py-1 text-[8px] font-black uppercase text-amber-300">{readable(issue.status)}</span></span>
                      <p className="mt-2 text-[10px] leading-4 text-slate-400">{issue.actionNote && issue.actionNote !== 'undefined' ? issue.actionNote : (issue.description && issue.description !== 'undefined' ? issue.description : 'No maintenance action note recorded.')}</p>
                      <span className="mt-2 flex items-center gap-1 text-[9px] text-slate-500"><Clock3 className="h-3 w-3" />{formatDate(issue.updatedAt || issue.createdAt)} · {issue.assignedTo || 'Unassigned'}</span>
                    </article>
                  ))}
                  {!asArray(selectedIncident.maintenance).length && <div className="rounded-xl border border-dashed border-white/10 p-4 text-center text-[10px] text-slate-500">No maintenance ticket is linked by asset or group identity.</div>}
                </div>
              </section>}

              {!!incidentAssets(selectedIncident).length && <section>
                <h3 className="text-[10px] font-black uppercase tracking-wider text-slate-500">Lanterns in this incident</h3>
                <div className="mt-2 max-h-48 space-y-1 overflow-y-auto">
                  {incidentAssets(selectedIncident).map((asset) => (
                    <button key={`${asset.id}:${asset.warningType}`} type="button" onClick={() => selectLantern(asset, selectedIncident)} aria-pressed={selectedAssetId ? identity(selectedAssetId) === identity(asset.id) : false} className={`w-full rounded-lg border px-3 py-2 text-left text-[10px] transition hover:border-cyan-400/40 hover:bg-cyan-500/[0.06] ${selectedAssetId && identity(selectedAssetId) === identity(asset.id) ? 'border-cyan-400 bg-cyan-500/10' : 'border-transparent bg-white/[0.04]'}`}>
                      <span className="flex items-center justify-between gap-2"><strong className="truncate font-mono">{asset.id}</strong><span className={asset.recovered ? 'text-emerald-300' : 'text-rose-300'}>{asset.recovered ? 'Recovered' : 'Affected'}</span></span>
                      <span className="mt-1 block truncate text-slate-500">{readable(asset.warningType)} · {asset.voltage == null ? 'No voltage reading' : `${Number(asset.voltage).toFixed(1)} V`}</span>
                    </button>
                  ))}
                </div>
              </section>}
            </div>
          )}
        </section>
      </div>
    </>
  );
}

export default memo(IncidentMapNavigator);
