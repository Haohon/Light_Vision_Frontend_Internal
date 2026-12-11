/* eslint-disable react/prop-types */
import { useMemo } from 'react';
import { Activity, Radio, ShieldAlert, ShieldCheck } from 'lucide-react';
import GlowingCard from '../../../components/common/GlowingCard';
import { Section } from './StatisticsPrimitives';
import { formatNumber, formatPercent } from '../statisticsFormatters';
import useLiveAreaSections from '../hooks/useLiveAreaSections';
import { LIVE_SECTIONS, sumLiveAreaRows } from '../liveAreaSections';
import {
  DEVICE_LANTERN,
  DEVICE_NODE,
  DEVICE_NODE_DEGRADED,
  OPERATING_LIFECYCLE,
  OPERATING_OFF,
  OPERATING_ON,
  OPERATING_UNKNOWN,
  SITE_GROUP_POWER_LOSS,
  SITE_LATE_POWER_ON,
  SITE_OVER_VOLTAGE,
  SITE_POWER_LOSS,
  SITE_UNDER_VOLTAGE,
} from '../../map/stateDimensions';

const OPERATING_SECTION = LIVE_SECTIONS.find((section) => section.key === 'operating');
const colorOf = (key) =>
  LIVE_SECTIONS.flatMap((section) => section.rows).find((row) => row.key === key)?.color ||
  '#94a3b8';

// The operating rows' hints, as the Live map's right panel words them.
const OPERATING_HINTS = {
  [`operating_${OPERATING_ON}`]: 'Switched on',
  [`operating_${OPERATING_OFF}`]: 'Switched off',
  [`operating_${OPERATING_LIFECYCLE}`]: 'Out of service under a field report',
  [`operating_${OPERATING_UNKNOWN}`]: 'No valid heartbeat for 48 hours',
};

// Hours and minutes, Malaysia time: when the figures on screen were counted.
const formatClock = (value) =>
  new Date(value).toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });

const TONE = {
  affected: 'text-rose-600 dark:text-rose-400',
  warn: 'text-amber-600 dark:text-amber-400',
};

function IssueRow({ label, hint, value, color, tone }) {
  const empty = value === null;
  return (
    <div className="flex items-center justify-between gap-3 py-2.5">
      <div className="flex min-w-0 items-center gap-3">
        <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: color }} />
        <div className="min-w-0">
          <div className="truncate text-xs font-bold text-slate-800 dark:text-slate-200">
            {label}
          </div>
          <div className="truncate text-[10px] text-slate-400" title={hint}>
            {hint}
          </div>
        </div>
      </div>
      <span
        className={`text-lg font-black tabular-nums ${empty || Number(value) === 0 ? 'text-slate-400' : TONE[tone]}`}
      >
        {empty ? '—' : formatNumber(value)}
      </span>
    </div>
  );
}

function IssueGroup({ title, total, children }) {
  return (
    <div>
      <div className="flex items-baseline justify-between border-b border-slate-200 pb-1.5 dark:border-slate-800">
        <span className="text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
          {title}
        </span>
        <span className="text-[10px] font-bold text-slate-400">{formatNumber(total)} lanterns</span>
      </div>
      <div className="divide-y divide-slate-200 dark:divide-slate-800">{children}</div>
    </div>
  );
}

/*
 * Today's live figures, counted exactly as the Live map's right panel counts
 * them (user, 23 Nov 2026: "we dont call sensor fault or supply fault
 * already ... please update to use current name and data"). Each area's
 * payload is the one the Live map and Parliament Health load
 * (useLiveAreaSections, a shared query cache), so the three agree. The old
 * single-state categories (Critical, Supply Fault, Sensor Fault, Offline,
 * Day burner) are gone from here: a detected node fault counts as a Lantern
 * fault since 6 Nov, and ON / OFF / out of service / unknown add up to every
 * lantern.
 */
export default function LiveLanternStateSection({
  areaNames = [],
  displayScope,
  selectedParliament,
}) {
  // Every area at once -- the API answers each from its warm cache in
  // milliseconds and the payloads travel compressed (3 Dec 2026; three at a
  // time since 26 Nov) -- and the last visit's figures on screen until this
  // visit's are all in (26 Nov 2026: the section waited ~7 s on every visit).
  const { rows, loading, failed, provisionalAt } = useLiveAreaSections(areaNames, {
    enabled: true,
    concurrency: Math.max(3, areaNames.length),
    firstPaint: true,
  });
  const live = useMemo(() => sumLiveAreaRows(rows), [rows]);
  const areaCount = areaNames.length;
  const provisional = provisionalAt !== null;
  const ready = rows.length > 0 && (!loading || provisional);
  const progressLabel = provisional
    ? `Figures from ${formatClock(provisionalAt)} · updating`
    : areaCount > 1
      ? ready
        ? `${formatNumber(rows.length)} of ${formatNumber(areaCount)} areas`
        : `Counting area ${formatNumber(Math.min(rows.length + 1, areaCount))} of ${formatNumber(areaCount)}`
      : ready
        ? 'Live'
        : 'Counting';
  const figure = (value) => (ready ? Number(value) || 0 : null);

  const total = Number(live.total) || 0;
  const unknown = Number(live[`operating_${OPERATING_UNKNOWN}`]) || 0;
  const reporting = Math.max(0, total - unknown);
  const avail = ready && total > 0 ? Math.round((reporting / total) * 100) : 0;
  const isHealthyAvail = avail >= 90;
  const isWarningAvail = avail >= 70 && avail < 90;
  const availabilityLabel = !ready
    ? 'Counting'
    : isHealthyAvail
      ? 'Healthy'
      : isWarningAvail
        ? 'Needs attention'
        : 'Degraded';
  const availabilityColor = !ready
    ? 'text-slate-400'
    : isHealthyAvail
      ? 'text-emerald-600 dark:text-emerald-400'
      : isWarningAvail
        ? 'text-amber-600 dark:text-amber-400'
        : 'text-rose-600 dark:text-rose-400';

  const lanternFault = Number(live[`device_${DEVICE_LANTERN}`]) || 0;
  const nodeFault = Number(live[`device_${DEVICE_NODE}`]) || 0;
  const nodeDegraded = Number(live[`device_${DEVICE_NODE_DEGRADED}`]) || 0;
  const deviceTotal = lanternFault + nodeFault + nodeDegraded;
  const groupLanterns = Number(live[`site_${SITE_GROUP_POWER_LOSS}`]) || 0;
  const supplyLoss = groupLanterns + (Number(live[`site_${SITE_POWER_LOSS}`]) || 0);
  const latePowerOn = Number(live[`site_${SITE_LATE_POWER_ON}`]) || 0;
  const underVoltage = Number(live[`site_${SITE_UNDER_VOLTAGE}`]) || 0;
  const overVoltage = Number(live[`site_${SITE_OVER_VOLTAGE}`]) || 0;
  const siteTotal =
    supplyLoss + latePowerOn * (live.latePowerOnJudged ? 1 : 0) + underVoltage + overVoltage;
  // ON / OFF inferred from the lit cycle, still waiting for a heartbeat.
  const unconfirmed = {
    [`operating_${OPERATING_ON}`]: live.inferred_ON,
    [`operating_${OPERATING_OFF}`]: live.inferred_OFF,
  };
  // The Live map's four operating states, which add up to every lantern: the
  // bar draws them end to end and the tiles below name them (user, 2 Dec
  // 2026: the separate Operating state card and its donut showed the same).
  const operatingStates = OPERATING_SECTION.rows.map((row) => ({
    key: row.key,
    label: row.label,
    color: row.color,
    value: Number(live[row.key]) || 0,
    hint:
      ready && Number(unconfirmed[row.key]) > 0
        ? `${OPERATING_HINTS[row.key]} · ${formatNumber(unconfirmed[row.key])} not yet confirmed by a heartbeat`
        : OPERATING_HINTS[row.key],
  }));

  return (
    <Section
      id="live-lantern-state"
      title="Live Lantern State"
      subtitle={`${displayScope}: counted as the Live map counts it -- operating state, device faults and site issues`}
      icon={Activity}
    >
      <div className="space-y-4">
        {/* A single reading order: network health first, then issues requiring action. */}
        <div className="grid items-start gap-4 xl:grid-cols-[minmax(0,1.45fr)_minmax(340px,0.75fr)]">
          <GlowingCard
            glowColor={
              !ready
                ? '148 163 184'
                : isHealthyAvail
                  ? '52 211 153'
                  : isWarningAvail
                    ? '251 191 36'
                    : '251 113 133'
            }
            className="overflow-hidden rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70"
          >
            <div className="flex flex-col gap-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="relative flex h-2.5 w-2.5">
                      <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-emerald-400 opacity-60" />
                      <span className="relative inline-flex h-2.5 w-2.5 rounded-full bg-emerald-500" />
                    </span>
                    <span className="text-[11px] font-black uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                      Live network health
                    </span>
                  </div>
                  <h4 className="mt-2 text-lg font-black text-slate-900 dark:text-white">
                    Lanterns reporting
                  </h4>
                  <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                    {selectedParliament ? 'Selected parliament zone' : 'All parliament zones'} ·{' '}
                    {progressLabel}
                    {failed.length ? ` · ${failed.length} could not be read` : ''}
                  </p>
                </div>
                <div
                  className={`flex items-center gap-1.5 rounded-full border px-3 py-1 text-xs font-extrabold ${
                    !ready
                      ? 'border-slate-300 bg-slate-100 text-slate-500 dark:border-slate-700 dark:bg-slate-800 dark:text-slate-400'
                      : isHealthyAvail
                        ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                        : isWarningAvail
                          ? 'border-amber-500/25 bg-amber-500/10 text-amber-600 dark:text-amber-400'
                          : 'border-rose-500/25 bg-rose-500/10 text-rose-600 dark:text-rose-400'
                  }`}
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  {availabilityLabel}
                </div>
              </div>

              <div>
                <div className="flex flex-wrap items-end justify-between gap-3">
                  <div className="flex items-end gap-3">
                    <span
                      className={`text-5xl font-black leading-none tracking-tight ${availabilityColor}`}
                    >
                      {ready ? `${avail}%` : '—'}
                    </span>
                    <span className="pb-1 text-xs font-semibold text-slate-500 dark:text-slate-400">
                      {ready
                        ? `${formatNumber(reporting)} of ${formatNumber(total)} registered lanterns with a valid heartbeat in 48 hours`
                        : ''}
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                    <Radio className="h-3.5 w-3.5 text-cyan-500" />
                    Same figures as the Live map
                  </div>
                </div>
                {/* Every lantern in one bar: ON, OFF, out of service, then
                    unknown. Everything before UNKNOWN is reporting. */}
                <div
                  className="mt-4 flex h-3 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800"
                  role="img"
                  aria-label={
                    ready
                      ? operatingStates
                          .map((state) => `${state.label}: ${formatNumber(state.value)}`)
                          .join(', ')
                      : 'Counting'
                  }
                >
                  {ready &&
                    total > 0 &&
                    operatingStates
                      .filter((state) => state.value > 0)
                      .map((state) => (
                        <div
                          key={state.key}
                          className="h-full transition-[width] duration-500"
                          style={{
                            width: `${(state.value / total) * 100}%`,
                            backgroundColor: state.color,
                          }}
                          title={`${state.label}: ${formatNumber(state.value)} (${formatPercent(state.value, total)})`}
                        />
                      ))}
                </div>
                <div className="mt-2 flex justify-between text-[11px] font-medium text-slate-400">
                  <span>{ready ? `Reporting · ${formatNumber(reporting)}` : 'Reporting'}</span>
                  <span>{ready ? `${formatNumber(unknown)} unknown / offline` : ''}</span>
                </div>
              </div>

              <div className="grid grid-cols-2 rounded-xl border border-slate-200 bg-slate-50/80 dark:border-slate-800 dark:bg-slate-950/35 sm:grid-cols-4 sm:divide-x sm:divide-slate-200 sm:dark:divide-slate-800">
                {operatingStates.map((state) => (
                  <div key={state.key} className="min-w-0 p-3.5">
                    <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                      <span
                        className="h-2 w-2 shrink-0 rounded-full"
                        style={{ backgroundColor: state.color }}
                      />
                      <span className="truncate">{state.label}</span>
                    </div>
                    <div className="mt-1 flex items-baseline gap-1.5">
                      <span className="text-xl font-black tabular-nums text-slate-900 dark:text-white">
                        {ready ? formatNumber(state.value) : '—'}
                      </span>
                      <span className="text-[11px] font-semibold tabular-nums text-slate-400">
                        {ready ? formatPercent(state.value, total) : ''}
                      </span>
                    </div>
                    <div className="mt-0.5 text-[10px] leading-snug text-slate-500">
                      {state.hint}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </GlowingCard>

          <div className="rounded-2xl border border-slate-200 bg-white/90 p-5 shadow-sm dark:border-slate-800 dark:bg-slate-900/70">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="flex items-center gap-2 text-rose-600 dark:text-rose-400">
                  <ShieldAlert className="h-4 w-4" />
                  <span className="text-[11px] font-black uppercase tracking-[0.16em]">
                    Attention required
                  </span>
                </div>
                <h4 className="mt-2 text-lg font-black text-slate-900 dark:text-white">
                  Current issues
                </h4>
                <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
                  The Live map&apos;s Device faults and Site issues
                </p>
              </div>
              <span className="shrink-0 whitespace-nowrap rounded-lg bg-rose-500/10 px-2.5 py-1 text-xs font-black text-rose-600 dark:text-rose-400">
                {ready ? `${formatNumber(deviceTotal)} device faults` : progressLabel}
              </span>
            </div>

            <div className="mt-4 space-y-4">
              <IssueGroup title="Device faults" total={ready ? deviceTotal : 0}>
                <IssueRow
                  label="Lantern fault"
                  hint="Lamp not lighting when told ON, or a fault found on its node"
                  value={figure(lanternFault)}
                  color={colorOf(`device_${DEVICE_LANTERN}`)}
                  tone="affected"
                />
                <IssueRow
                  label="Node fault"
                  hint="Reported from the field (Field report tab)"
                  value={figure(nodeFault)}
                  color={colorOf(`device_${DEVICE_NODE}`)}
                  tone="warn"
                />
                <IssueRow
                  label="Node degraded"
                  hint="Voltage sensor reads 0 V while the supply is on"
                  value={figure(nodeDegraded)}
                  color={colorOf(`device_${DEVICE_NODE_DEGRADED}`)}
                  tone="warn"
                />
              </IssueGroup>

              <IssueGroup title="Site issues" total={ready ? siteTotal : 0}>
                <IssueRow
                  label="Group power loss / Blackout"
                  hint={
                    ready
                      ? `${formatNumber(groupLanterns)} ${groupLanterns === 1 ? 'lantern' : 'lanterns'} lost power together · counted by group`
                      : 'Lanterns on one street that lost power together'
                  }
                  value={figure(live.blackout_groups)}
                  color={colorOf(`site_${SITE_GROUP_POWER_LOSS}`)}
                  tone="affected"
                />
                <IssueRow
                  label="Individual supply loss"
                  hint="Each lantern that lost power (power cut / E2)"
                  value={figure(supplyLoss)}
                  color={colorOf(`site_${SITE_POWER_LOSS}`)}
                  tone="affected"
                />
                <IssueRow
                  label="Late power ON"
                  hint={
                    ready && !live.latePowerOnJudged
                      ? 'Counted from 20:00, once tonight is judged'
                      : 'Power came after the timetable switch-on'
                  }
                  value={ready && live.latePowerOnJudged ? latePowerOn : null}
                  color={colorOf(`site_${SITE_LATE_POWER_ON}`)}
                  tone="warn"
                />
                <IssueRow
                  label="Under-voltage / Over-voltage"
                  hint={
                    ready
                      ? `Below 206 V: ${formatNumber(underVoltage)} · above 260 V: ${formatNumber(overVoltage)}`
                      : 'Supply below 206 V or above 260 V'
                  }
                  value={figure(underVoltage + overVoltage)}
                  color={colorOf(`site_${SITE_UNDER_VOLTAGE}`)}
                  tone="warn"
                />
              </IssueGroup>
            </div>
          </div>
        </div>
      </div>
    </Section>
  );
}
