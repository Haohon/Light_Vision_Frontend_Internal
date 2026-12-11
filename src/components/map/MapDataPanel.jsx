/* eslint-disable react/prop-types */
import { memo } from 'react';
import {
  CalendarClock,
  ClockAlert,
  Hand,
  HardHat,
  Layers,
  PlugZap,
  SlidersHorizontal,
  Wrench,
} from 'lucide-react';
import MapSidePanel from './MapSidePanel';
import {
  FilterRow,
  FilterSubRow,
  PanelSection,
  StatusDot,
  SummaryTile,
} from './MapPanelPrimitives';
import { HINTS_AS_HOVER, PanelHintsContext, hintTitle } from './panelHintsContext';
import {
  CARD_INTERACTIVE,
  CARD_SELECTED,
  PANEL_BODY,
  TEXT_MUTED,
  TEXT_STRONG,
} from './mapPanelStyles';
import {
  STATE_FILTER,
  FILTER_AXIS,
  STATE_FILTER_LABELS,
  filterAxisOf,
  isStackedFilter,
  supplyLossCount,
  toggleStackedFilter,
} from '../../features/map/stateDimensions';
import { arePanelHintsVisible, isInferredStatusVisible } from '../../utils/mapAudience';

// This panel owns live status and issue filtering: every row below writes the
// same `selectedMapStatuses` array the map layers read. One Operating state
// row and one Device fault / Site issue / Asset condition row stack (user,
// 17 Nov 2026): OFF then Lantern fault shows the lanterns that are both
// (stateDimensions.js toggleStackedFilter).

// Asset conditions: one row per field report type. Project /
// Construction and Accident pole run for the period set in Settings and are
// then pending review (the Pending Review row at the foot of the section).
const LIFECYCLE_ROWS = [
  {
    key: 'PROJECT',
    token: STATE_FILTER.LIFECYCLE_PROJECT,
    label: 'Project / Construction',
    hint: 'Out of service for works on site · marked from a field report',
  },
  {
    key: 'ACCIDENT',
    token: STATE_FILTER.LIFECYCLE_ACCIDENT,
    label: 'Accident pole',
    hint: 'Pole hit or damaged · marked from a field report',
  },
  {
    key: 'DECOMMISSIONED',
    token: STATE_FILTER.LIFECYCLE_DECOMMISSIONED,
    label: 'Decommissioned',
    hint: 'Retired from service · still on the register',
  },
];

// The Control Profile section (user spec 2026-10-20): the target each lantern
// should be at now, and what set it. Every tile is a map filter.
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

function MapDataPanel({
  formatRelativeTime,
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
  // Shown at the top while the data is slow to come (Historical's first build
  // of a night): what is happening, so the dashes are not read as broken.
  loadingNote = null,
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
  // How many lanterns the map shows for stacked rows, or null when unknown
  // (the city view, or still loading).
  stackedFilterCount = null,
  // Of those, how many carry the second row's mark (inside an area, the
  // Operating state row filters and the other row marks; user, 18 Nov 2026).
  stackedMarkedCount = null,
}) {
  const toggleSection = (section) => {
    setOpenDataSections((current) => ({ ...current, [section]: !current[section] }));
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
  // The rows' explanations are hover tooltips, not lines under the labels
  // (8 Dec 2026, user: "remove all this sub word from the live map right side
  // bar for every role"). DBKL gets neither (user, 3 Nov).
  const hintMode = arePanelHintsVisible() ? HINTS_AS_HOVER : false;
  const countsPending =
    isLiveDataLoading || isLiveDataUnavailable || !counts || counts.loading === true;
  const count = (value) =>
    countsPending || value === null || value === undefined ? '—' : Number(value);
  // With thousands separators, as the rows' counts are.
  const controlCount = (value) => {
    const shown = count(value);
    return typeof shown === 'number' ? shown.toLocaleString() : shown;
  };
  const isFilterActive = (token) => selectedMapStatuses.includes(token) && !selectedOffReason;
  // Pressing a row shows only its lanterns; pressing it again takes it off.
  // An Operating state row and an issue row stack; a row replaces the one
  // picked in its own group.
  const applyStateFilter = (token) => {
    if (!setSelectedMapStatuses) return;
    const base = selectedOffReason ? [] : selectedMapStatuses;
    setSelectedMapStatuses(toggleStackedFilter(base, token));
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
  const isStacked = !selectedOffReason && isStackedFilter(selectedMapStatuses);
  const stackedLabel = selectedMapStatuses
    .map((token) => STATE_FILTER_LABELS[token] || token)
    .join(' + ');
  const lanternsWord = (n) => `${n.toLocaleString()} ${n === 1 ? 'lantern' : 'lanterns'}`;
  const operatingLabel = selectedMapStatuses
    .filter((token) => filterAxisOf(token) === FILTER_AXIS.OPERATING)
    .map((token) => STATE_FILTER_LABELS[token] || token)
    .join(' + ');
  const markedLabel = selectedMapStatuses
    .filter((token) => filterAxisOf(token) !== FILTER_AXIS.OPERATING)
    .map((token) => STATE_FILTER_LABELS[token] || token)
    .join(' + ');
  const marksRow = !countsPending && Number.isFinite(stackedMarkedCount);
  const stackedText = marksRow
    ? `Map shows ${operatingLabel}${Number.isFinite(stackedFilterCount) ? ` · ${lanternsWord(stackedFilterCount)}` : ''} · ${markedLabel} marked on ${stackedMarkedCount.toLocaleString()}`
    : `Map shows ${stackedLabel}${!countsPending && Number.isFinite(stackedFilterCount) ? ` · ${lanternsWord(stackedFilterCount)}` : ''}`;
  const clearFilters = () => {
    setSelectedMapStatuses?.([]);
    setSelectedOffReason?.(null);
    setSelectedWarning?.(null);
    onIssueFilterChange?.('all');
  };
  const rowFilterProps = (token, label) => {
    const isActive = isFilterActive(token);
    return {
      isActive,
      onSelect: setSelectedMapStatuses ? () => applyStateFilter(token) : undefined,
      title: isActive
        ? isStacked
          ? 'Take this filter off'
          : 'Show every lantern again'
        : `Show only ${label} on the map`,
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
      <PanelHintsContext.Provider value={hintMode}>
        <div className={PANEL_BODY}>
          {loadingNote && (
            <p
              role="status"
              className="flex items-start gap-2 border-b border-slate-200 bg-amber-50 px-4 py-2 text-[11px] font-semibold text-amber-800 dark:border-white/10 dark:bg-amber-400/10 dark:text-amber-200"
            >
              <span className="mt-0.5 inline-block h-2.5 w-2.5 shrink-0 animate-spin rounded-full border-2 border-current border-t-transparent" />
              {loadingNote}
            </p>
          )}
          {filtersHint && (
            <p className="border-b border-slate-200 px-4 py-2 text-[11px] font-semibold text-sky-700 dark:border-white/10 dark:text-sky-300">
              {filtersHint}
            </p>
          )}
          {isStacked && !filtersHint && (
            <div
              role="status"
              className="flex items-center gap-2 border-b border-slate-200 bg-sky-50 px-4 py-2 dark:border-white/10 dark:bg-sky-400/10"
            >
              <span className="min-w-0 flex-1 text-[11px] font-semibold text-sky-700 dark:text-sky-300">
                {stackedText}
              </span>
              {setSelectedMapStatuses && (
                <button
                  type="button"
                  onClick={clearFilters}
                  title="Show every lantern again"
                  className="shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold text-sky-700 hover:bg-sky-500/10 dark:text-sky-300 dark:hover:bg-sky-400/15"
                >
                  Clear
                </button>
              )}
            </div>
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
                    : 'Show only lanterns that reported in the last 60 minutes'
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
            <div className="space-y-1">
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

          {/* Where each lantern's control comes from: its timetable, or a
              manual command. The ON / DIM / OFF target tiles were taken out
              (user, 4 Nov). No compliance check. */}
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
              Control source
            </p>
            <div className="grid grid-cols-2 gap-2">
              {CONTROL_SOURCE_TILES.map((tile) => {
                const Icon = tile.icon;
                const filterProps = rowFilterProps(tile.token, tile.filterLabel);
                return (
                  <ControlTile
                    key={tile.key}
                    {...filterProps}
                    title={hintTitle(hintMode, filterProps.title, tile.hint)}
                  >
                    <span
                      className={`flex items-center gap-1.5 text-left text-[12px] font-bold ${TEXT_STRONG}`}
                    >
                      <Icon
                        className={`h-3.5 w-3.5 shrink-0 ${tile.iconClass}`}
                        aria-hidden="true"
                      />
                      {tile.label}
                    </span>
                    <strong
                      className={`block text-left text-lg font-black leading-none tabular-nums ${TEXT_STRONG}`}
                    >
                      {controlCount(counts?.control?.[tile.key])}
                    </strong>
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
            {/* User rule 6 Nov 2026: every fault the system detects, on the
                lamp or on its node, counts as a Lantern fault. Node fault is
                only what an operator reports from a lantern's Field report
                tab; any row here or under Site issues can be reported so. */}
            <div className="space-y-1">
              <FilterSubRow
                {...rowFilterProps(STATE_FILTER.DEVICE_LANTERN, 'lantern faults')}
                label="Lantern fault"
                hint={faultFreshnessHint(
                  counts?.deviceFreshness?.LANTERN,
                  'Lamp not lighting when told ON, or a fault found on its node',
                )}
                count={count(counts?.device?.LANTERN)}
                countTone="affected"
              />
              <FilterSubRow
                {...rowFilterProps(STATE_FILTER.DEVICE_NODE, 'node faults')}
                label="Node fault"
                hint="Reported from the field (Field report tab)"
                count={count(counts?.device?.NODE)}
                countTone="warn"
              />
              {/* A warning (user, 29 Oct): the voltage sensor reads 0 V while
                  the zero-cross sees mains. */}
              <FilterSubRow
                {...rowFilterProps(STATE_FILTER.DEVICE_NODE_DEGRADED, 'degraded nodes')}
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
                {...rowFilterProps(
                  STATE_FILTER.SITE_LATE_POWER_ON,
                  'lanterns whose power came late',
                )}
                label="Late power ON"
                hint={
                  countsPending || latePowerStreets === null || latePowerStreets === undefined
                    ? 'Power came after the timetable switch-on'
                    : `${latePowerEveningLabel.charAt(0).toUpperCase()}${latePowerEveningLabel.slice(1)} · ${latePowerGroupsLabel}on ${Number(latePowerStreets).toLocaleString()} ${Number(latePowerStreets) === 1 ? 'street' : 'streets'} · power came after each lantern's timetable switch-on`
                }
                count={count(counts?.site?.LATE_POWER_ON)}
                countTone="warn"
              />
              <FilterSubRow
                {...rowFilterProps(STATE_FILTER.SITE_VOLTAGE, 'lanterns on a bad supply voltage')}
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
                label="Newly Installed"
                hint={`Installed within the last ${counts?.newlyInstalledDays || 90} days`}
                count={count(counts?.newlyInstalled)}
                countTone="muted"
              />
              {LIFECYCLE_ROWS.map((row) => (
                <FilterSubRow
                  key={row.token}
                  {...rowFilterProps(row.token, row.label.toLowerCase())}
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

          {extraSection}
        </div>
      </PanelHintsContext.Provider>
    </MapSidePanel>
  );
}

export default memo(MapDataPanel);
