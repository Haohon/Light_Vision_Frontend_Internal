/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  Archive,
  CalendarClock,
  CarFront,
  Clock,
  ClockAlert,
  Construction,
  Cpu,
  Gauge,
  Hand,
  HardHat,
  Layers,
  LightbulbOff,
  PlugZap,
  SlidersHorizontal,
  Sparkles,
  Unplug,
  Wrench,
  ZapOff,
} from 'lucide-react';
import GlowingBadge from '../common/GlowingBadge';
import MapSidePanel from './MapSidePanel';
import {
  FilterRow,
  FilterSubRow,
  PanelEmptyState,
  PanelSection,
  StatusDot,
  SummaryTile,
} from './MapPanelPrimitives';
import {
  CARD_INTERACTIVE,
  CARD_SELECTED,
  PANEL_BODY,
  TEXT_MUTED,
  TEXT_STRONG,
} from './mapPanelStyles';
import { SITE_ISSUE_COLOR } from '../../features/map/mapConstants';
import { OUT_OF_SERVICE_COLOR } from '../../features/map/outOfServiceIcon';
import { STATE_FILTER, supplyLossCount } from '../../features/map/stateDimensions';
import { isInferredStatusVisible } from '../../utils/mapAudience';

// This panel owns live status and issue filtering: every row below writes the
// same `selectedMapStatuses` array the map layers read, so the counts on screen
// and the lanterns left on the map are always the same set.
const sameStatusSet = (left = [], right = []) =>
  left.length === right.length && left.every((status) => right.includes(status));

// Asset conditions: one row per field report type. Project /
// Construction and Accident pole run for the period set in Settings and are
// then pending review (the Pending Review row at the foot of the section).
const LIFECYCLE_ROWS = [
  {
    key: 'PROJECT',
    token: STATE_FILTER.LIFECYCLE_PROJECT,
    label: 'Project / Construction',
    icon: Construction,
    hint: 'Out of service for works on site · marked from a field report',
  },
  {
    key: 'ACCIDENT',
    token: STATE_FILTER.LIFECYCLE_ACCIDENT,
    label: 'Accident pole',
    icon: CarFront,
    hint: 'Pole hit or damaged · marked from a field report',
  },
  {
    key: 'DECOMMISSIONED',
    token: STATE_FILTER.LIFECYCLE_DECOMMISSIONED,
    label: 'Decommissioned',
    icon: Archive,
    hint: 'Retired from service · still on the register',
  },
];

// The Control Profile section (user spec 2026-10-20): the target each lantern
// should be at now, and what set it. Every tile is a map filter.
const CONTROL_TARGET_TILES = [
  {
    key: 'ON',
    token: STATE_FILTER.CONTROL_ON,
    label: 'ON',
    dot: 'bg-[#eab308]',
    filterLabel: 'lanterns the timetable has ON now',
  },
  {
    key: 'DIM',
    token: STATE_FILTER.CONTROL_DIM,
    label: 'DIM',
    dot: 'bg-sky-400',
    filterLabel: 'lanterns the timetable has dimmed now',
  },
  {
    key: 'OFF',
    token: STATE_FILTER.CONTROL_OFF,
    label: 'OFF',
    dot: 'bg-slate-400',
    filterLabel: 'lanterns the timetable has OFF now',
  },
];
const CONTROL_SOURCE_TILES = [
  {
    key: 'TIMETABLE',
    token: STATE_FILTER.CONTROL_TIMETABLE,
    label: 'Timetable / Auto',
    icon: CalendarClock,
    iconClass: 'text-sky-400',
    hint: 'Following their profile',
    filterLabel: 'lanterns following their timetable',
  },
  {
    key: 'MANUAL',
    token: STATE_FILTER.CONTROL_MANUAL,
    label: 'Manual Override',
    icon: Hand,
    iconClass: 'text-amber-500',
    hint: 'Held by a manual command',
    filterLabel: 'lanterns held by a manual command',
  },
];

// One Control Profile tile: a count that filters the map when pressed.
function ControlTile({ isActive, onSelect, title, children }) {
  return (
    <button
      type="button"
      onClick={onSelect}
      disabled={!onSelect}
      aria-pressed={isActive}
      title={title}
      className={`${isActive ? CARD_SELECTED : CARD_INTERACTIVE} flex min-h-[64px] w-full flex-col gap-1.5 px-2.5 py-2 active:scale-[0.98] disabled:cursor-default`}
    >
      {children}
    </button>
  );
}

const INITIAL_LANTERN_ROWS = 24;
const LANTERN_ROW_BATCH_SIZE = 48;

const LanternListRow = memo(function LanternListRow({
  device,
  getGroupName,
  getIncidentAge,
  getLanternDisplayId,
  getLanternStateInfo,
  getStateBadgeClass,
  getStateDotClass,
  onHoverLantern,
  onOpenLanternDetails,
}) {
  const stateInfo = getLanternStateInfo(device);
  const key = getLanternDisplayId(device);
  return (
    <button
      onClick={() => onOpenLanternDetails(device)}
      onMouseEnter={() => onHoverLantern(device)}
      onMouseLeave={() => onHoverLantern(null)}
      className={`map-list-row relative w-full p-3 text-left transition-all active:scale-[0.98] ${CARD_INTERACTIVE}`}
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1 break-words text-[15px] font-black leading-snug text-slate-900 dark:text-white">
          {key}
        </span>
        <GlowingBadge
          status={stateInfo.state}
          className={`shrink-0 ${getStateBadgeClass(stateInfo.state)}`}
        >
          {stateInfo.displayLabel}
        </GlowingBadge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5 rounded bg-slate-100/50 px-2 py-1 dark:bg-[#111a2b]">
          <span className={`h-1.5 w-1.5 rounded-full ${getStateDotClass(stateInfo.state)}`} />
          {getIncidentAge(device)}
        </span>
        <span className="break-words rounded bg-slate-100/50 px-2 py-1 text-right leading-4 [overflow-wrap:anywhere] dark:bg-[#111a2b]">
          {getGroupName(device)}
        </span>
      </div>
    </button>
  );
});

function MapDataPanel({
  formatRelativeTime,
  getGroupName,
  getIncidentAge,
  getLanternDisplayId,
  getLanternStateInfo,
  getStateBadgeClass,
  getStateDotClass,
  activeStatusFilterLabel = '',
  onClearStatusFilter,
  lanternListRows,
  onShowLanternList,
  onOpenLanternDetails,
  onHoverLantern,
  openDataSections,
  overviewSummary,
  selectedGroup,
  selectedParliamentData,
  setOpenDataSections,
  isOpen,
  onOpen,
  onClose,
  bottomInset,
  selectedMapStatuses = [],
  setSelectedMapStatuses,
  selectedOffReason = null,
  setSelectedOffReason,
  selectedFreshness = null,
  setSelectedFreshness,
  setSelectedWarning,
  onIssueFilterChange,
  isLiveDataLoading = false,
  // Nothing has loaded: every count is unknown and shown as a dash, never 0.
  isLiveDataUnavailable = false,
  stateCounts = null,
  // The Historical map renders this same panel for the reviewed hour (user
  // spec 2026-10-20): its own subtitle ("SEPUTEH · 19 Oct 2026 · 21:00"), the
  // evening its late power ON row is about, a note when its rows cannot be
  // pressed, and its faults-per-hour section under the others.
  subtitleOverride = null,
  latePowerEveningLabelOverride = null,
  filtersHint = null,
  extraSection = null,
}) {
  const [lanternRowsRenderState, setLanternRowsRenderState] = useState({ source: null, count: 0 });
  const lanternRowsIdleRef = useRef(null);
  const lanternSectionOpen = Boolean(openDataSections.lanterns);
  const renderedLanternListRows = useMemo(() => {
    const committedCount =
      lanternRowsRenderState.source === lanternListRows
        ? lanternRowsRenderState.count
        : INITIAL_LANTERN_ROWS;
    return lanternListRows.slice(0, Math.min(lanternListRows.length, committedCount));
  }, [lanternListRows, lanternRowsRenderState]);

  useEffect(() => {
    const cancelPendingBatch = () => {
      const pending = lanternRowsIdleRef.current;
      if (!pending) return;
      if (pending.type === 'idle') window.cancelIdleCallback(pending.id);
      else window.clearTimeout(pending.id);
      lanternRowsIdleRef.current = null;
    };
    cancelPendingBatch();
    if (!lanternSectionOpen || lanternListRows.length <= INITIAL_LANTERN_ROWS) {
      setLanternRowsRenderState({ source: lanternListRows, count: lanternListRows.length });
      return undefined;
    }

    let cancelled = false;
    let count = INITIAL_LANTERN_ROWS;
    setLanternRowsRenderState({ source: lanternListRows, count });
    const scheduleNextBatch = () => {
      const commitBatch = () => {
        lanternRowsIdleRef.current = null;
        if (cancelled) return;
        count = Math.min(lanternListRows.length, count + LANTERN_ROW_BATCH_SIZE);
        setLanternRowsRenderState({ source: lanternListRows, count });
        if (count < lanternListRows.length) scheduleNextBatch();
      };
      if ('requestIdleCallback' in window) {
        lanternRowsIdleRef.current = {
          type: 'idle',
          id: window.requestIdleCallback(commitBatch, { timeout: 400 }),
        };
      } else {
        lanternRowsIdleRef.current = {
          type: 'timer',
          id: window.setTimeout(commitBatch, 32),
        };
      }
    };
    scheduleNextBatch();
    return () => {
      cancelled = true;
      cancelPendingBatch();
    };
  }, [lanternListRows, lanternSectionOpen]);

  const toggleSection = (section) => {
    setOpenDataSections((current) => {
      const willOpen = !current[section];
      if (section === 'lanterns' && willOpen) onShowLanternList?.();
      return { ...current, [section]: willOpen };
    });
  };

  /*
   * The four sections (user rule 2026-10-13): Operating state, Device faults,
   * Site issues and Asset conditions. Every number is the set of
   * lanterns its row shows on the map: MapView counts them with the same
   * classification the filter runs (stateDimensions.js, stateCounts). A dash
   * means the area's network is still loading -- or, for Late power ON, that
   * nothing detects it yet.
   */
  const counts = stateCounts;
  const countsPending =
    isLiveDataLoading || isLiveDataUnavailable || !counts || counts.loading === true;
  const count = (value) =>
    countsPending || value === null || value === undefined ? '—' : Number(value);
  // With thousands separators, as the rows' counts are.
  const controlCount = (value) => {
    const shown = count(value);
    return typeof shown === 'number' ? shown.toLocaleString() : shown;
  };
  const isFilterActive = (token) =>
    sameStatusSet(selectedMapStatuses, [token]) && !selectedOffReason;
  // Pressing a row shows only its lanterns; pressing it again shows them all.
  const applyStateFilter = (token) => {
    if (!setSelectedMapStatuses) return;
    const isActive = isFilterActive(token);
    setSelectedMapStatuses(isActive ? [] : [token]);
    setSelectedOffReason?.(null);
    setSelectedWarning?.(null);
    onIssueFilterChange?.('all');
  };
  const deviceFaultTotal =
    countsPending || counts?.device?.LANTERN === null || counts?.device?.LANTERN === undefined
      ? null
      : // Node degraded is a warning but listed in this section, as Site issues
        // counts its under-voltage warnings.
        Number(counts.device.LANTERN || 0) +
        Number(counts.device.NODE || 0) +
        Number(counts.device.NODE_DEGRADED || 0);
  // Lanterns with a site issue: each has at most one (the rows' precedence),
  // so the rows' lantern counts add up. Group power loss is counted by its
  // lanterns here, though its row counts groups.
  const siteIssueTotal =
    countsPending || !counts?.site
      ? null
      : Object.values(counts.site).reduce((sum, value) => sum + Number(value || 0), 0);
  /*
   * A device fault row by how fresh its faults are (lanternStateService):
   * "12 new · 40 re-confirmed · 18 carried over". Carried over is a fault
   * kept from an earlier night that no reading has tested in this one.
   */
  const faultFreshnessHint = (freshness, base) => {
    if (countsPending || !freshness) return base;
    const parts = [
      ['NEW', 'new'],
      ['RECONFIRMED', 're-confirmed'],
      ['CARRIED_OVER', 'carried over'],
      ['UNVERIFIED', 'unverified'],
    ]
      .filter(([key]) => Number(freshness[key] || 0) > 0)
      .map(([key, word]) => `${Number(freshness[key]).toLocaleString()} ${word}`);
    return parts.length ? parts.join(' · ') : base;
  };
  // "Switched on · 412 not yet confirmed by a heartbeat" (set at switch-on).
  const inferredHint = (inferred, base) => {
    const n = Number(inferred || 0);
    if (countsPending || n <= 0 || !isInferredStatusVisible()) return base;
    return `${base} · ${n.toLocaleString()} not yet confirmed by a heartbeat`;
  };
  const rowFilterProps = (token, label) => {
    const isActive = isFilterActive(token);
    return {
      isActive,
      onSelect: setSelectedMapStatuses ? () => applyStateFilter(token) : undefined,
      title: isActive ? 'Show every lantern again' : `Show only ${label} on the map`,
    };
  };
  const latePowerStreets = counts?.latePowerOnStreets;
  // Groups of late lanterns that came on together (latePowerOnGroups.js),
  // the ones the map outlines while this row is the filter.
  const latePowerGroups = Number(counts?.latePowerOnGroups);
  const latePowerGroupsLabel =
    Number.isFinite(latePowerGroups) && latePowerGroups > 0
      ? `${latePowerGroups.toLocaleString()} ${latePowerGroups === 1 ? 'group' : 'groups'} `
      : '';
  // The evening the API judged: tonight once its switch-on has passed, else
  // last night (latePowerOnService.displayEvening).
  const todayMyt = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Kuala_Lumpur' }).format(
    new Date(),
  );
  const latePowerEveningLabel =
    latePowerEveningLabelOverride ||
    (counts?.latePowerOnEvening === todayMyt ? 'tonight' : 'last night');
  const underVoltage = Number(counts?.site?.UNDER_VOLTAGE || 0);
  const overVoltage = Number(counts?.site?.OVER_VOLTAGE || 0);
  const groupPowerLossLanterns = Number(counts?.site?.GROUP_POWER_LOSS || 0);

  // Freshness filters the map on its own axis, so it composes with the
  // ON/OFF/FAULT rows below rather than replacing them: picking ON and then
  // Fresh leaves the lanterns that are both. Pressing an active tile clears
  // just that axis.
  const applyFreshnessFilter = (freshness) => {
    if (!setSelectedFreshness) return;
    setSelectedFreshness(selectedFreshness === freshness ? null : freshness);
  };

  return (
    <MapSidePanel
      side="right"
      isOpen={isOpen}
      onOpen={onOpen}
      onClose={onClose}
      bottomInset={bottomInset}
      title="Status & Issues"
      subtitle={
        subtitleOverride ||
        (isLiveDataUnavailable
          ? `${selectedGroup || selectedParliamentData?.name || 'All Kuala Lumpur'} · live data unavailable`
          : `${selectedGroup || selectedParliamentData?.name || 'All Kuala Lumpur'} · updated ${formatRelativeTime(overviewSummary.last_updated)}`)
      }
      openLabel="Show Map Data"
      closeLabel="Hide Map Data"
    >
      <div className={PANEL_BODY}>
        <p className="flex items-center gap-1.5 border-b border-slate-200 px-4 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-emerald-600 dark:border-white/10 dark:text-emerald-400">
          <StatusDot className="bg-emerald-500" />
          {/* The engine the API judged every fault by (its ruleset fingerprint). */}
          Fault authority · Workbook rule engine
          {overviewSummary?.ruleset
            ? ` · ${String(overviewSummary.ruleset).split('+')[1] || ''}`
            : ''}
        </p>
        {filtersHint && (
          <p className="border-b border-slate-200 px-4 py-2 text-[11px] font-semibold text-sky-700 dark:border-white/10 dark:text-sky-300">
            {filtersHint}
          </p>
        )}
        <PanelSection
          label="Operating state"
          iconClassName="text-sky-400"
          icon={Layers}
          accentClass="bg-sky-400"
          isOpen={openDataSections.summary}
          onToggle={() => toggleSection('summary')}
        >
          <div className="grid grid-cols-2 gap-2">
            <SummaryTile label="Registered assets" value={count(counts?.total)} />
            <SummaryTile
              label="Fresh telemetry"
              value={count(counts?.fresh)}
              tone="recovered"
              isActive={selectedFreshness === 'FRESH'}
              onClick={setSelectedFreshness ? () => applyFreshnessFilter('FRESH') : undefined}
              title={
                selectedFreshness === 'FRESH'
                  ? 'Clear the filter and show lanterns whatever their reading age'
                  : 'Show only lanterns that reported within the last hour'
              }
            />
          </div>
          {/* ON + OFF + Project / Construction / Accident + UNKNOWN is every
                registered lantern, each drawn in its own colour (user rule
                2026-10-14). The operating state is the API's stored one
                (lanternStateService): switched on or off by a heartbeat, or
                by the lantern's own lit cycle starting or ending -- inferred,
                and ringed on the map, until a heartbeat confirms it. A fault
                does not change it; faults are in the sections below. */}
          <div className="space-y-1.5">
            <FilterRow
              {...rowFilterProps(STATE_FILTER.ON, 'lanterns switched on')}
              swatch={<StatusDot className="h-2.5 w-2.5 bg-[#eab308]" />}
              label="ON"
              hint={inferredHint(counts?.inferred?.ON, 'Switched on')}
              count={count(counts?.operating?.ON)}
              countTone={isFilterActive(STATE_FILTER.ON) ? 'info' : 'neutral'}
            />
            <FilterRow
              {...rowFilterProps(STATE_FILTER.OFF, 'lanterns switched off')}
              swatch={<StatusDot className="h-2.5 w-2.5 bg-[#3b82f6]" />}
              label="OFF"
              // Switched off, or switched on but not operating (an open lamp or
              // controller fault; user rule, 22 Oct).
              hint={inferredHint(counts?.inferred?.OFF, 'Switched off')}
              count={count(counts?.operating?.OFF)}
              countTone={isFilterActive(STATE_FILTER.OFF) ? 'info' : 'neutral'}
            />
            <FilterRow
              {...rowFilterProps(STATE_FILTER.OUT_OF_SERVICE, 'lanterns out of service')}
              swatch={<StatusDot className="h-2.5 w-2.5 bg-[#a855f7]" />}
              label="Project / Construction / Accident"
              hint="Out of service under a field report"
              count={count(counts?.operating?.LIFECYCLE)}
              countTone={isFilterActive(STATE_FILTER.OUT_OF_SERVICE) ? 'info' : 'neutral'}
            />
            <FilterRow
              {...rowFilterProps(STATE_FILTER.UNKNOWN, 'lanterns with no recent reading')}
              swatch={<StatusDot className="h-2.5 w-2.5 bg-[#92400e]" />}
              label="UNKNOWN / OFFLINE"
              hint="No valid heartbeat for 48 hours, or its lighting cannot be verified"
              count={count(counts?.operating?.UNKNOWN)}
              countTone={isFilterActive(STATE_FILTER.UNKNOWN) ? 'info' : 'neutral'}
            />
          </div>
        </PanelSection>

        {/* What should happen (the timetable, or a manual command), apart
              from what is happening (Operating state above) and why the two
              may differ (the sections below). No compliance check. */}
        <PanelSection
          label="Control profile"
          iconClassName="text-sky-400"
          icon={SlidersHorizontal}
          accentClass="bg-sky-400"
          isOpen={openDataSections.control}
          onToggle={() => toggleSection('control')}
        >
          {counts?.controlLine && (
            <p className={`text-[11px] font-semibold ${TEXT_MUTED}`}>{counts.controlLine}</p>
          )}
          <p className={`text-[10px] font-bold uppercase tracking-wide ${TEXT_MUTED}`}>
            Effective control target
          </p>
          <div className="grid grid-cols-3 gap-2">
            {CONTROL_TARGET_TILES.map((tile) => (
              <ControlTile key={tile.key} {...rowFilterProps(tile.token, tile.filterLabel)}>
                <span
                  className={`flex items-center justify-center gap-1.5 text-[12px] font-bold ${TEXT_STRONG}`}
                >
                  <StatusDot className={`h-2 w-2 ${tile.dot}`} />
                  {tile.label}
                </span>
                <strong
                  className={`block text-center text-lg font-black leading-none tabular-nums ${TEXT_STRONG}`}
                >
                  {controlCount(counts?.control?.[tile.key])}
                </strong>
              </ControlTile>
            ))}
          </div>
          <p className={`text-[10px] font-bold uppercase tracking-wide ${TEXT_MUTED}`}>
            Control source
          </p>
          <div className="grid grid-cols-2 gap-2">
            {CONTROL_SOURCE_TILES.map((tile) => {
              const Icon = tile.icon;
              return (
                <ControlTile key={tile.key} {...rowFilterProps(tile.token, tile.filterLabel)}>
                  <span
                    className={`flex items-center gap-1.5 text-left text-[12px] font-bold ${TEXT_STRONG}`}
                  >
                    <Icon className={`h-3.5 w-3.5 shrink-0 ${tile.iconClass}`} aria-hidden="true" />
                    {tile.label}
                  </span>
                  <strong
                    className={`block text-left text-lg font-black leading-none tabular-nums ${TEXT_STRONG}`}
                  >
                    {controlCount(counts?.control?.[tile.key])}
                  </strong>
                  <span className={`block text-left text-[10px] ${TEXT_MUTED}`}>{tile.hint}</span>
                </ControlTile>
              );
            })}
          </div>
        </PanelSection>

        <PanelSection
          label="Device faults"
          iconClassName="text-rose-500"
          icon={Wrench}
          accentClass="bg-rose-500"
          isOpen={openDataSections.device}
          onToggle={() => toggleSection('device')}
          count={deviceFaultTotal}
        >
          {/* The lantern or its controller is broken. Split by the
                controller's own outputs: a dark lamp it switched on is the
                lamp's fault; one it holds off is the controller's. */}
          <div className="space-y-1">
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.DEVICE_LANTERN, 'lantern faults')}
              icon={LightbulbOff}
              color="#ff4d61"
              label="Lantern fault"
              hint={faultFreshnessHint(
                counts?.deviceFreshness?.LANTERN,
                'Told ON with power, the driver draws 5-15 W, but the lamp is not lighting',
              )}
              count={count(counts?.device?.LANTERN)}
              countTone="affected"
            />
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.DEVICE_NODE, 'node faults')}
              icon={Cpu}
              color="#fb923c"
              label="Node fault"
              hint={faultFreshnessHint(
                counts?.deviceFreshness?.NODE,
                'Told ON with power, but the lamp drew no current: it failed to turn on',
              )}
              count={count(counts?.device?.NODE)}
              countTone="affected"
            />
            {/* A warning (user, 29 Oct): the voltage sensor reads 0 V while
                  the zero-cross sees mains. */}
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.DEVICE_NODE_DEGRADED, 'degraded nodes')}
              icon={Cpu}
              color="#f59e0b"
              label="Node degraded"
              hint={faultFreshnessHint(
                counts?.deviceFreshness?.NODE_DEGRADED,
                'Voltage sensor reads 0 V while the supply is on',
              )}
              count={count(counts?.device?.NODE_DEGRADED)}
              countTone="warn"
            />
          </div>
        </PanelSection>

        <PanelSection
          label="Site issues"
          iconClassName="text-orange-500"
          icon={PlugZap}
          accentClass="bg-orange-500"
          isOpen={openDataSections.site}
          onToggle={() => toggleSection('site')}
          count={siteIssueTotal}
        >
          {/* The supply, not the lantern: power missing, late or out of range. */}
          <div className="space-y-1">
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.SITE_GROUP_POWER_LOSS, 'blackout lanterns')}
              icon={ZapOff}
              color="#8b5cf6"
              label="Group power loss / Blackout"
              hint={
                countsPending
                  ? 'Lanterns on one street that lost power together'
                  : `${groupPowerLossLanterns.toLocaleString()} ${groupPowerLossLanterns === 1 ? 'lantern' : 'lanterns'} lost power together · counted by group`
              }
              count={count(counts?.blackoutGroups)}
              countTone="affected"
            />
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.SITE_POWER_LOSS, 'lanterns that lost power')}
              icon={Unplug}
              color={SITE_ISSUE_COLOR}
              label="Individual supply loss"
              hint={
                !countsPending && groupPowerLossLanterns > 0
                  ? `Each lantern that lost power (power cut / E2) · ${groupPowerLossLanterns.toLocaleString()} of them in a group`
                  : 'Each lantern that lost power (power cut / E2)'
              }
              count={count(countsPending || !counts?.site ? null : supplyLossCount(counts.site))}
              countTone="affected"
            />
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.SITE_LATE_POWER_ON, 'lanterns whose power came late')}
              icon={Clock}
              color="#f59e0b"
              label="Late power ON"
              hint={
                countsPending || latePowerStreets === null || latePowerStreets === undefined
                  ? 'Power came after the timetable switch-on'
                  : `${latePowerEveningLabel.charAt(0).toUpperCase()}${latePowerEveningLabel.slice(1)} · ${latePowerGroupsLabel}on ${Number(latePowerStreets).toLocaleString()} ${Number(latePowerStreets) === 1 ? 'street' : 'streets'} · power came after each lantern's timetable switch-on`
              }
              count={count(counts?.site?.LATE_POWER_ON)}
              countTone="affected"
            />
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.SITE_VOLTAGE, 'lanterns on a bad supply voltage')}
              icon={Gauge}
              color="#f59e0b"
              label="Under-voltage / Over-voltage"
              hint={
                countsPending
                  ? 'Supply below 206 V or above 260 V'
                  : `Below 206 V: ${underVoltage.toLocaleString()} · above 260 V: ${overVoltage.toLocaleString()}`
              }
              count={count(countsPending ? null : underVoltage + overVoltage)}
              countTone="warn"
            />
          </div>
        </PanelSection>

        <PanelSection
          label="Asset conditions"
          iconClassName="text-slate-400"
          icon={HardHat}
          accentClass="bg-slate-400"
          isOpen={openDataSections.lifecycle}
          onToggle={() => toggleSection('lifecycle')}
        >
          {/* Newly Installed first (user, 2026-10-15): in service, drawn in
                its usual colour with a green ring and badge. Then the lanterns
                not expected to work, marked from a field report on the
                lantern's card; they raise no fault and no site issue. */}
          <div className="space-y-1">
            <FilterSubRow
              {...rowFilterProps(STATE_FILTER.NEWLY_INSTALLED, 'newly installed lanterns')}
              icon={Sparkles}
              color="#22c55e"
              label="Newly Installed"
              hint={`Installed within the last ${counts?.newlyInstalledDays || 90} days`}
              count={count(counts?.newlyInstalled)}
              countTone="muted"
            />
            {LIFECYCLE_ROWS.map((row) => (
              <FilterSubRow
                key={row.token}
                {...rowFilterProps(row.token, row.label.toLowerCase())}
                icon={row.icon}
                color={OUT_OF_SERVICE_COLOR}
                label={row.label}
                hint={
                  row.key === 'DECOMMISSIONED' && Number(counts?.hiddenFromMap) > 0
                    ? `${row.hint} · ${Number(counts.hiddenFromMap).toLocaleString()} hidden from the map`
                    : row.hint
                }
                count={count(counts?.lifecycle?.[row.key])}
                countTone="muted"
              />
            ))}
          </div>
          {/* Pending Review (user, 2026-10-15): the project / construction
                and accident pole lanterns whose lifecycle period has ended,
                still out of service as they were until an operator reviews
                them. The last row of the section, under a divider. Pressing
                it shows only them on the map. */}
          {(() => {
            const pending = rowFilterProps(
              STATE_FILTER.LIFECYCLE_REVIEW_DUE,
              'lanterns pending a lifecycle review',
            );
            return (
              <div className="border-t border-slate-200 pt-2 dark:border-white/[0.07]">
                <button
                  type="button"
                  onClick={pending.onSelect}
                  aria-pressed={pending.isActive}
                  title={
                    pending.isActive
                      ? pending.title
                      : 'Project / construction and accident pole lanterns whose period has ended. Open one to update, extend, decommission or replace it.'
                  }
                  className={`flex w-full items-center gap-3 rounded-lg px-2 py-2 text-left transition-colors hover:bg-black/[0.03] dark:hover:bg-white/[0.04] ${pending.isActive ? 'bg-amber-500/[0.06] ring-1 ring-inset ring-amber-400/50' : ''}`}
                >
                  <ClockAlert
                    className="h-5 w-5 shrink-0 text-amber-500 dark:text-amber-400"
                    aria-hidden="true"
                  />
                  <span className="min-w-0 flex-1 text-[13px] font-semibold text-slate-800 dark:text-slate-100">
                    Pending Review
                  </span>
                  <span className="grid h-7 min-w-[1.75rem] place-items-center rounded-full bg-orange-500/15 px-2 text-[12px] font-black tabular-nums text-orange-600 dark:bg-orange-500/20 dark:text-orange-400">
                    {count(counts?.lifecycleReviewDue)}
                  </span>
                </button>
              </div>
            );
          })()}
        </PanelSection>

        <PanelSection
          label="Lantern List"
          accentClass={'bg-sky-400'}
          count={isLiveDataUnavailable ? null : lanternListRows.length}
          isOpen={openDataSections.lanterns}
          onToggle={() => toggleSection('lanterns')}
        >
          {selectedParliamentData && activeStatusFilterLabel && (
            <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/50 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-200">
              <span className="min-w-0 break-words">
                {activeStatusFilterLabel} · {lanternListRows.length}
              </span>
              <button
                type="button"
                onClick={() => onClearStatusFilter?.()}
                className="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-black uppercase tracking-wide text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-200"
              >
                Clear
              </button>
            </div>
          )}
          {!selectedParliamentData ? (
            <PanelEmptyState>Select a parliament to view lanterns.</PanelEmptyState>
          ) : lanternListRows.length ? (
            renderedLanternListRows.map((device) => (
              <LanternListRow
                key={getLanternDisplayId(device)}
                device={device}
                getGroupName={getGroupName}
                getIncidentAge={getIncidentAge}
                getLanternDisplayId={getLanternDisplayId}
                getLanternStateInfo={getLanternStateInfo}
                getStateBadgeClass={getStateBadgeClass}
                getStateDotClass={getStateDotClass}
                onHoverLantern={onHoverLantern}
                onOpenLanternDetails={onOpenLanternDetails}
              />
            ))
          ) : (
            <PanelEmptyState>
              {activeStatusFilterLabel
                ? `No ${activeStatusFilterLabel.toLowerCase()} lanterns in this area.`
                : 'No lanterns found for selected parliament.'}
            </PanelEmptyState>
          )}
        </PanelSection>
        {extraSection}
      </div>
    </MapSidePanel>
  );
}

export default memo(MapDataPanel);
