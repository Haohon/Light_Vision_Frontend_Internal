/* eslint-disable react/prop-types */
import { forwardRef, memo, useImperativeHandle, useState } from 'react';

const asNumber = (value, fallback = 0) => {
  const number = Number(value);
  return Number.isFinite(number) ? number : fallback;
};

const firstValue = (properties, keys, fallback = null) => {
  for (const key of keys) {
    const value = properties?.[key];
    if (value !== undefined && value !== null && value !== '') return value;
  }
  return fallback;
};

const readable = (value, fallback) => {
  const text = String(value ?? '').trim();
  if (!text) return fallback;
  return text.replace(/[_-]+/g, ' ').replace(/\b\w/g, (letter) => letter.toUpperCase());
};

const formatDateTime = (value) => {
  if (!value) return 'Not recorded';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
};

const formatVoltage = (value) => {
  if (value === undefined || value === null || value === '') return 'No voltage reading';
  const voltage = Number(value);
  return Number.isFinite(voltage) ? `${voltage.toFixed(1)} V` : String(value);
};

const isTrue = (value) => value === true || value === 1 || value === '1' || value === 'true';

const featureKind = (properties) => {
  if (isTrue(properties?.cluster)) return 'cluster';
  const kind = String(properties?.kind || properties?.marker_kind || '')
    .toLowerCase()
    .replace(/-/g, '_');
  if (kind === 'cluster' || kind === 'incident_group' || kind === 'incident_lantern') return kind;
  if (properties?.asset_id || properties?.lantern_id) return 'incident_lantern';
  if (properties?.incident_id || properties?.group_id) return 'incident_group';
  return null;
};

const statusClasses = (state) => {
  const normalized = String(state || '').toLowerCase();
  if (normalized.includes('recover') || normalized === 'resolved') {
    return 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300';
  }
  if (normalized.includes('partial') || normalized.includes('monitor')) {
    return 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300';
  }
  return 'border-rose-500/30 bg-rose-500/10 text-rose-700 dark:text-rose-300';
};

const IncidentMapTooltip = forwardRef(({ offset = 18 }, ref) => {
  const [feature, setFeature] = useState(null);
  const [point, setPoint] = useState(null);

  useImperativeHandle(ref, () => ({
    update: (newFeature, newPoint) => {
      setFeature(newFeature);
      setPoint(newPoint);
    },
  }));

  const properties = feature?.properties;
  const kind = featureKind(properties);
  if (!properties || !point || !kind) return null;

  let content = null;

  if (kind === 'cluster') {
    const pointCount = asNumber(properties.point_count);
    const groupTotal = asNumber(properties.group_total, pointCount);
    const openGroupTotal = asNumber(properties.open_group_total);
    const recurrenceTotal = asNumber(properties.recurrence_total);
    const recoveredGroupTotal = Math.max(0, groupTotal - openGroupTotal);
    // This layer only aggregates group markers. A cluster is recurring when
    // every represented group has at least two persisted fault episodes.
    const isRecurringCluster = groupTotal > 0 && recurrenceTotal >= groupTotal * 2;

    content = (
      <>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-[0.15em] text-cyan-700 dark:text-cyan-300">
              {isRecurringCluster ? 'Recurring hotspot cluster' : 'Incident cluster'}
            </div>
            <div className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
              {pointCount} mapped {pointCount === 1 ? 'point' : 'points'} in this area
            </div>
          </div>
          <div className="rounded-md bg-cyan-500/10 px-2 py-1 text-right">
            <strong className="block text-lg leading-none text-cyan-700 dark:text-cyan-200">
              {groupTotal}
            </strong>
            <span className="text-[10px] font-bold text-cyan-800/70 dark:text-cyan-100/70">
              {groupTotal === 1 ? 'group' : 'groups'}
            </span>
          </div>
        </div>
        {!isRecurringCluster && (
          <div className="mt-2 grid grid-cols-2 gap-1.5">
            <div className="rounded-md bg-rose-500/[0.08] px-2 py-1.5">
              <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Affected groups
              </span>
              <strong className="mt-0.5 block text-sm tabular-nums text-rose-700 dark:text-rose-300">
                {openGroupTotal}
              </strong>
            </div>
            <div className="rounded-md bg-emerald-500/[0.08] px-2 py-1.5">
              <span className="block text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                Recovered groups
              </span>
              <strong className="mt-0.5 block text-sm tabular-nums text-emerald-700 dark:text-emerald-300">
                {recoveredGroupTotal}
              </strong>
            </div>
          </div>
        )}
        <div className="mt-2 text-[10px] font-semibold text-slate-600 dark:text-slate-300">
          {openGroupTotal > 0
            ? `${openGroupTotal} of ${groupTotal} ${groupTotal === 1 ? 'group is' : 'groups are'} still affected`
            : `All ${groupTotal} ${groupTotal === 1 ? 'group is' : 'groups are'} recovered now`}
        </div>
        <div
          className={`text-[10px] font-semibold text-slate-600 dark:text-slate-300 ${isRecurringCluster ? 'mt-2 rounded-md bg-violet-500/[0.08] px-2 py-1.5' : 'mt-1'}`}
        >
          {recurrenceTotal > 0
            ? `${recurrenceTotal} fault ${recurrenceTotal === 1 ? 'cycle' : 'cycles'} in this cluster`
            : 'No repeat fault cycles recorded'}
        </div>
        <div className="mt-2 border-t border-slate-200 pt-1.5 text-[10px] font-black uppercase tracking-wide text-cyan-700 dark:border-white/10 dark:text-cyan-300">
          Click to zoom
        </div>
      </>
    );
  }

  if (kind === 'incident_group') {
    const parliament = firstValue(properties, ['parliament', 'parlimen'], 'Unknown parliament');
    const group = firstValue(properties, ['group', 'group_id'], 'Ungrouped');
    const type = readable(
      firstValue(properties, ['type_label', 'type', 'warning_type']),
      'Incident group',
    );
    const affected = asNumber(firstValue(properties, ['affected', 'affected_count']));
    const recovered = asNumber(firstValue(properties, ['recovered', 'recovered_count']));
    const remaining = asNumber(
      firstValue(properties, ['remaining', 'remaining_count']),
      Math.max(0, affected - recovered),
    );
    const latest = firstValue(properties, ['latest', 'latest_at', 'sampled_at']);
    const ruleIds = firstValue(properties, ['rule_ids']);
    const recurrentCycles = asNumber(
      firstValue(properties, [
        'recurrent_cycles',
        'recurrence_cycles',
        'recurrence_total',
        'recurrence_count',
      ]),
    );
    const recurrent = isTrue(properties.recurrent) || recurrentCycles >= 2;
    const rawState = firstValue(properties, ['state', 'status', 'map_status'], 'Affected');
    const normalizedState = String(rawState).toLowerCase();
    const partial = normalizedState.includes('partial') || normalizedState.includes('monitor');
    const openGroup =
      isTrue(properties.open_group) ||
      properties.map_status === 'affected' ||
      ['new', 'continuing', 'active', 'acknowledged', 'open', 'fault'].includes(normalizedState);
    const recoveredNow =
      !openGroup &&
      (properties.map_status === 'recovered' ||
        ['recovered', 'resolved', 'closed'].includes(normalizedState));
    const stateLabel = partial
      ? 'Partial recovery'
      : openGroup
        ? 'Still affected'
        : recoveredNow
          ? 'Recovered now'
          : readable(rawState, 'Status unavailable');
    const hasNoImpactCount = affected === 0 && recovered === 0 && remaining === 0;
    const affectedDisplay = hasNoImpactCount ? '—' : affected;
    const recoveredDisplay = hasNoImpactCount ? '—' : recovered;
    const remainingDisplay = openGroup && hasNoImpactCount ? '—' : remaining;

    content = (
      <>
        <div className="flex items-center justify-between gap-2">
          <div className="text-[10px] font-black uppercase tracking-[0.15em] text-cyan-700 dark:text-cyan-300">
            {recurrent ? 'Recurring hotspot' : 'Incident group'}
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-black ${statusClasses(partial ? 'partial' : openGroup ? 'active' : recoveredNow ? 'recovered' : rawState)}`}
          >
            {stateLabel}
          </span>
        </div>
        <div className="mt-1 break-words text-sm font-black leading-snug text-slate-950 dark:text-white">
          {type}
        </div>
        <div className="mt-0.5 break-words text-[10px] font-semibold leading-snug text-slate-500 dark:text-slate-400">
          {parliament} · {group}
        </div>
        <div className="mt-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
          {ruleIds ? `Rule Engine V2 · ${ruleIds}` : 'Rule Engine V2'}
        </div>
        {!recurrent && (
          <div className="mt-2 grid grid-cols-3 gap-1 text-center">
            <div className="rounded-md bg-rose-500/[0.08] px-1 py-1.5">
              <strong className="block text-sm tabular-nums text-rose-700 dark:text-rose-300">
                {affectedDisplay}
              </strong>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                affected
              </span>
            </div>
            <div className="rounded-md bg-emerald-500/[0.08] px-1 py-1.5">
              <strong className="block text-sm tabular-nums text-emerald-700 dark:text-emerald-300">
                {recoveredDisplay}
              </strong>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                recovered
              </span>
            </div>
            <div className="rounded-md bg-amber-500/[0.08] px-1 py-1.5">
              <strong className="block text-sm tabular-nums text-amber-700 dark:text-amber-300">
                {remainingDisplay}
              </strong>
              <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                remaining
              </span>
            </div>
          </div>
        )}
        {!recurrent && hasNoImpactCount && (
          <div
            className={`mt-1.5 text-[10px] font-semibold ${openGroup ? 'text-amber-700 dark:text-amber-300' : 'text-slate-500 dark:text-slate-400'}`}
          >
            {openGroup
              ? 'Group is active; affected-lantern count is not reported'
              : 'Current lantern impact count is not reported'}
          </div>
        )}
        <dl className="mt-2 space-y-1 text-[10px]">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500 dark:text-slate-400">Latest evidence</dt>
            <dd className="truncate text-right font-bold text-slate-700 dark:text-slate-200">
              {formatDateTime(latest)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500 dark:text-slate-400">Fault cycles</dt>
            <dd
              className={`font-black ${recurrentCycles > 0 ? 'text-amber-700 dark:text-amber-300' : 'text-slate-700 dark:text-slate-200'}`}
            >
              {recurrentCycles}
            </dd>
          </div>
        </dl>
        <div className="mt-2 border-t border-slate-200 pt-1.5 text-[10px] font-black uppercase tracking-wide text-cyan-700 dark:border-white/10 dark:text-cyan-300">
          Click to inspect
        </div>
      </>
    );
  }

  if (kind === 'incident_lantern') {
    const assetId = firstValue(
      properties,
      ['asset_id', 'lantern_id', 'node_id', 'eui64', 'id'],
      'Unknown lantern',
    );
    const warning = readable(
      firstValue(properties, ['warning', 'warning_type', 'type_label', 'type']),
      'Operational warning',
    );
    const state = firstValue(properties, ['state', 'status'], 'Affected');
    const voltage = firstValue(properties, ['voltage', 'vrms']);
    const sampledAt = firstValue(properties, ['sampled_at', 'sampled', 'latest_at', 'latest']);
    const ruleId = firstValue(properties, ['rule_id']);

    content = (
      <>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="text-[10px] font-black uppercase tracking-[0.15em] text-cyan-700 dark:text-cyan-300">
              Incident lantern
            </div>
            <div className="mt-1 truncate font-mono text-sm font-black text-slate-950 dark:text-white">
              {assetId}
            </div>
          </div>
          <span
            className={`shrink-0 rounded-full border px-2 py-1 text-[10px] font-black ${statusClasses(state)}`}
          >
            {readable(state, 'Affected')}
          </span>
        </div>
        <div className="mt-2 rounded-md bg-slate-100/80 px-2 py-1.5 text-[11px] font-bold text-slate-700 dark:bg-white/[0.06] dark:text-slate-200">
          {warning}
        </div>
        <div className="mt-1 text-[10px] font-bold text-slate-500 dark:text-slate-400">
          {ruleId ? `Rule Engine V2 · ${ruleId}` : 'Rule Engine V2'}
        </div>
        <dl className="mt-2 space-y-1 text-[10px]">
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500 dark:text-slate-400">Voltage</dt>
            <dd className="font-black text-slate-800 dark:text-slate-100">
              {formatVoltage(voltage)}
            </dd>
          </div>
          <div className="flex items-center justify-between gap-3">
            <dt className="text-slate-500 dark:text-slate-400">Sampled</dt>
            <dd className="truncate text-right font-bold text-slate-700 dark:text-slate-200">
              {formatDateTime(sampledAt)}
            </dd>
          </div>
        </dl>
        <div className="mt-2 border-t border-slate-200 pt-1.5 text-[10px] font-black uppercase tracking-wide text-cyan-700 dark:border-white/10 dark:text-cyan-300">
          Click to inspect
        </div>
      </>
    );
  }

  return (
    <div
      className="pointer-events-none absolute z-[35]"
      style={{
        left: 0,
        top: 0,
        transform: `translate3d(var(--map-tooltip-x, ${point.x + offset}px), var(--map-tooltip-y, ${point.y + offset}px), 0)`,
        willChange: 'transform',
      }}
    >
      <div className="w-[246px] rounded-lg border border-slate-300/80 bg-white/95 px-3 py-2.5 text-slate-900 shadow-2xl backdrop-blur-md dark:border-cyan-300/20 dark:bg-[#071421]/95 dark:text-white">
        {content}
      </div>
    </div>
  );
});

IncidentMapTooltip.displayName = 'IncidentMapTooltip';

export default memo(IncidentMapTooltip);
