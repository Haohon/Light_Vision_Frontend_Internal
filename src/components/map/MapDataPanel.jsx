/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import {
  CalendarClock,
  CarFront,
  CircleHelp,
  Construction,
  Hand,
  TriangleAlert,
} from 'lucide-react';
import GlowingBadge from '../common/GlowingBadge';
import MapSidePanel from './MapSidePanel';
import {
  ExpandableFilterRow,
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
  PANEL_HEADING,
  TEXT_MUTED,
} from './mapPanelStyles';
import {
  countSiteIssues,
  FAULT_ISSUE_STATES,
  ISSUE_STATUS_BUCKETS,
  LIVE_MAP_DIAGNOSTIC_STATES,
  SITE_ISSUE_COLOR,
  SITE_ISSUE_STATE,
} from '../../features/map/mapConstants';
import {
  OFF_REASON_LABELS,
  OFF_REASON_LIT_HOURS,
  OFF_REASON_MANUAL_OVERRIDE,
  OFF_REASON_OUT_OF_SERVICE,
  OFF_REASON_SCHEDULED,
} from '../../features/map/offReasons';
import { OUT_OF_SERVICE_COLOR } from '../../features/map/outOfServiceIcon';
import { isWithinDayBurnerWindow } from '../../utils/lanternStatus';
import {
  isBlackoutIncidentText,
  isCriticalIncidentText,
  isSupplyFaultIncidentText,
  normalizeIncidentText,
} from '../../utils/incidentSeverity';

const FAULT_SET = new Set(FAULT_ISSUE_STATES);

// This panel owns live status and issue filtering: every row below writes the
// same `selectedMapStatuses` array the map layers read, so the counts on screen
// and the lanterns left on the map are always the same set.
const sameStatusSet = (left = [], right = []) => (
  left.length === right.length && left.every((status) => right.includes(status))
);

const ISSUE_ROWS = [
  { status: SITE_ISSUE_STATE, label: 'Site issue', hint: 'Power loss, blackout or supply fault', color: SITE_ISSUE_COLOR, filterKey: 'siteIssue' },
  { status: 'LANTERN_FAULT', label: 'Lantern fault', hint: 'Commanded ON/DIM, drew 0.00W', color: '#ff4d61', filterKey: 'lanternFault' },
  { status: 'DAY_BURNER', label: 'Day burner', hint: 'Lit inside the 9AM-6PM window', color: '#fb923c', filterKey: 'dayBurner' },
];

// R10. Named here so the row, its count and the map filter cannot drift onto
// different rules.
const UNDER_VOLTAGE_RULE_ID = 'R10';

// The OFF row's breakdown: why a lantern the map shows as OFF is off. These
// four add up to the OFF figure; the lit-hours row is the remainder and only
// appears when there is one.
const OFF_REASON_ROWS = [
  { reason: OFF_REASON_SCHEDULED, icon: CalendarClock, color: '#3b82f6', tone: 'off', hint: 'Following the timetable' },
  { reason: OFF_REASON_MANUAL_OVERRIDE, icon: Hand, color: '#3b82f6', tone: 'off', hint: 'Switched off by hand while the timetable says ON' },
  { reason: OFF_REASON_LIT_HOURS, icon: CircleHelp, color: '#f59e0b', tone: 'warn', hint: 'Timetable says ON · not reporting, or a fault not confirmed yet' },
  // Lanterns the field team found broken, marked out of service by an
  // operator. Drawn with a grey X on the map.
  { reason: OFF_REASON_OUT_OF_SERVICE, icon: Construction, color: OUT_OF_SERVICE_COLOR, tone: 'off', hint: 'Out of service · marked from a field report' },
];

// Lanterns out because of a fault. Unlike the rows above they are not inside
// the OFF figure -- ON / OFF / issue partition the lanterns, and these are the
// issue side -- so the row is a pointer, not a slice. Day burners are left out
// because they are lit. Node and sensor faults are in, although the Active
// issues section leaves them out: this row answers "why is it off", and a
// controller fault is one answer.
const ACTIVE_ISSUE_OFF_STATUSES = [SITE_ISSUE_STATE, 'LANTERN_FAULT', ...LIVE_MAP_DIAGNOSTIC_STATES];

// Categories the operators track but nothing in the system records yet. Shown
// so the breakdown is the one they asked for, with a dash rather than a zero.
const UNTRACKED_OFF_ROWS = [
  { label: 'Accident pole', icon: CarFront, title: 'No record of poles damaged in an accident yet' },
];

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
        <span className="min-w-0 flex-1 break-words text-[15px] font-black leading-snug text-slate-900 dark:text-white">{key}</span>
        <GlowingBadge status={stateInfo.state} className={`shrink-0 ${getStateBadgeClass(stateInfo.state)}`}>
          {stateInfo.displayLabel}
        </GlowingBadge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[11px] font-semibold text-slate-600 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5 rounded bg-slate-100/50 px-2 py-1 dark:bg-[#111a2b]">
          <span className={`h-1.5 w-1.5 rounded-full ${getStateDotClass(stateInfo.state)}`} />
          {getIncidentAge(device)}
        </span>
        <span className="break-words rounded bg-slate-100/50 px-2 py-1 text-right leading-4 [overflow-wrap:anywhere] dark:bg-[#111a2b]">{getGroupName(device)}</span>
      </div>
    </button>
  );
});

function MapDataPanel({
  blackoutGroups,
  criticalAlerts,
  flyToPoint,
  focusDevices,
  formatRelativeTime,
  getGroupName,
  getIncidentAge,
  getIncidentTargetName,
  getIncidentTone,
  isDeviceInGroup,
  getLanternDisplayId,
  getLanternStateInfo,
  getStateBadgeClass,
  getStateDotClass,
  activeStatusFilterLabel = '',
  onClearStatusFilter,
  lanternListRows,
  onClearBlackoutSelection,
  onClearLanternSelection,
  onSelectAffectedParliament,
  onShowLanternList,
  onOpenLanternDetails,
  onHoverLantern,
  openDataSections,
  overviewSummary,
  roadImpacts,
  selectedAffectedRoad,
  selectedAffectedStatus,
  selectedGroup,
  selectedParliamentData,
  setOpenDataSections,
  setSelectedAffectedRoad,
  setSelectedAffectedStatus,
  setSelectedGroup,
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
  selectedWarning = null,
  setSelectedWarning,
  onIssueFilterChange,
  isLiveDataLoading = false,
  stats,
  visibleLanterns,
}) {
  const [lanternRowsRenderState, setLanternRowsRenderState] = useState({ source: null, count: 0 });
  const lanternRowsIdleRef = useRef(null);
  const lanternSectionOpen = Boolean(openDataSections.lanterns);
  const renderedLanternListRows = useMemo(() => {
    const committedCount = lanternRowsRenderState.source === lanternListRows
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

  const getIncidentStatus = (incident = {}) => {
    const normalized = normalizeIncidentText(
      incident.type,
      incident.alert_type,
      incident.status,
      incident.severity,
      incident.title,
      incident.name,
    );
    // 'critical' is part of CRITICAL_INCIDENT_TOKENS, so the separate
    // includes('critical') check this used to carry is now redundant.
    if (isCriticalIncidentText(normalized)) return 'CRITICAL';
    if (isSupplyFaultIncidentText(normalized)) return 'SUPPLY_FAULT';
    if (normalized.includes('node') || normalized.includes('controller') || normalized.includes('circuit')) return 'NODE_FAULT';
    if (normalized.includes('sensor') || normalized.includes('meter') || normalized.includes('measurement')) return 'SENSOR_FAULT';
    if (isBlackoutIncidentText(normalized)) return 'BLACKOUT';
    if (normalized.includes('fault')) return 'LANTERN_FAULT';
    return null;
  };

  const focusGroupByName = (groupName, center, duration = 900, stateFilter = null, fallbackParliamentName = '') => {
    const devices = groupName
      ? visibleLanterns.filter((device) => {
        const inGroup = isDeviceInGroup ? isDeviceInGroup(device, groupName) : getGroupName(device) === groupName;
        if (!inGroup) return false;
        return !stateFilter || getLanternStateInfo(device).state === stateFilter;
      })
      : [];
    onSelectAffectedParliament?.(devices, fallbackParliamentName);

    const faultyDevices = !stateFilter
      ? devices.filter((d) => FAULT_SET.has(getLanternStateInfo(d)?.state))
      : devices;
    const targetDevices = faultyDevices.length ? faultyDevices : devices;

    if (targetDevices.length) {
      focusDevices(targetDevices, duration);
      return;
    }
    const lat = Number(center?.lat);
    const lng = Number(center?.lng ?? center?.lon);
    if (Number.isFinite(lat) && Number.isFinite(lng)) flyToPoint(lng, lat);
  };

  // Node and sensor faults are deliberately absent: they are controller
  // diagnostics rather than something to dispatch on, and the statistics page
  // is where they are reported. See LIVE_MAP_DIAGNOSTIC_STATES.
  const siteIssueCount = countSiteIssues(stats);
  // Evaluated per render rather than on a timer: the panel re-renders on every
  // overview refresh, so the row appears and disappears within one cycle of
  // 9AM and 6PM.
  const showDayBurnerRow = isWithinDayBurnerWindow();
  // R04 is only assertable between 9AM and 6PM, so outside that window the day
  // burner row is not a zero — it does not apply, and the ALL ISSUES row must
  // not filter for a bucket that cannot be populated.
  const issueRows = ISSUE_ROWS.filter((row) => showDayBurnerRow || row.status !== 'DAY_BURNER');
  const issueStatuses = ISSUE_STATUS_BUCKETS.filter((status) => (
    showDayBurnerRow || status !== 'DAY_BURNER'
  ));
  const underVoltageCount = Number(stats.underVoltage || 0);
  const isUnderVoltageActive = selectedWarning === UNDER_VOLTAGE_RULE_ID;
  const issueCounts = {
    [SITE_ISSUE_STATE]: siteIssueCount,
    LANTERN_FAULT: Number(stats.lanternFault || 0),
    DAY_BURNER: Number(stats.dayBurner || 0),
  };
  // Counts what clicking will reveal — the three presented buckets, not
  // stats.issues, which still includes node and sensor diagnostics the live
  // map deliberately does not surface.
  const visibleIssueTotal = issueStatuses.reduce(
    (sum, status) => sum + Number(issueCounts[status] || 0),
    0
  );

  // Pressing the row a second time clears it, exactly as the freshness tiles
  // and the issue rows do.
  const applyWarningFilter = (ruleId) => {
    if (!setSelectedWarning) return;
    setSelectedWarning(selectedWarning === ruleId ? null : ruleId);
  };

  // Every status row also drops an OFF reason, so pressing OFF while one of
  // its breakdown rows is active widens back to every OFF lantern.
  const applyStatusFilter = (statuses, issueFilterKey = 'all') => {
    if (!setSelectedMapStatuses) return;
    const isActive = sameStatusSet(selectedMapStatuses, statuses) && !selectedOffReason;
    setSelectedMapStatuses(isActive ? [] : statuses);
    setSelectedOffReason?.(null);
    onIssueFilterChange?.(isActive ? 'all' : issueFilterKey);
  };

  const applyOffReasonFilter = (reason) => {
    if (!setSelectedMapStatuses || !setSelectedOffReason) return;
    const isActive = selectedOffReason === reason;
    setSelectedMapStatuses(isActive ? [] : ['OFF']);
    setSelectedOffReason(isActive ? null : reason);
    onIssueFilterChange?.('all');
  };

  // The map's three statuses, and nothing else. During 09:00-17:59, stale or
  // offline nodes are projected to OFF and fresh lit readings are eligible
  // only for the DAY_BURNER issue bucket, so this row cannot show a daytime ON.
  const operatingStateRows = [
    { label: 'All statuses', statuses: [], value: stats.total, dot: 'bg-sky-400', hint: 'Every lantern on the map' },
    // Still filters both states; DIM is folded into ON rather than listed.
    { label: 'ON', statuses: ['ON', 'DIM'], value: stats.on, dot: 'bg-[#e5a50a]', hint: 'Lit, including dimmed output' },
    {
      label: 'OFF',
      statuses: ['OFF'],
      value: stats.off,
      dot: 'bg-[#3b82f6]',
      hint: 'Not lit at the last reading',
      // Folds open into why: see OFF_REASON_ROWS.
      hasOffBreakdown: true,
    },
  ];
  const num = (value) => (isLiveDataLoading ? '—' : Number(value || 0));
  // Null until the overview carries the reason counts; the rows show a dash.
  const offBreakdown = isLiveDataLoading ? null : stats.offBreakdown;
  const offReasonRows = OFF_REASON_ROWS.filter((row) => (
    row.reason !== OFF_REASON_LIT_HOURS || Number(offBreakdown?.[row.reason] || 0) > 0
  ));
  const activeIssueOffParts = [
    ['Lantern', Number(stats.lanternFault || 0)],
    ['site', siteIssueCount],
    ['node', Number(stats.nodeFault || 0) + Number(stats.sensorFault || 0)],
  ];
  const activeIssueOffTotal = activeIssueOffParts.reduce((sum, [, value]) => sum + value, 0);
  const isActiveIssueOffActive = sameStatusSet(selectedMapStatuses, ACTIVE_ISSUE_OFF_STATUSES);
  const offBreakdownRows = (
    <>
      {offReasonRows.map(({ reason, icon, color, tone, hint }) => {
        const isActive = selectedOffReason === reason;
        const label = OFF_REASON_LABELS[reason];
        return (
          <FilterSubRow
            key={reason}
            icon={icon}
            color={color}
            label={label}
            hint={hint}
            count={offBreakdown ? offBreakdown[reason] : '—'}
            countTone={tone}
            isActive={isActive}
            onSelect={setSelectedOffReason && offBreakdown ? () => applyOffReasonFilter(reason) : undefined}
            title={`${isActive ? 'Clear' : 'Show only'} ${label.toLowerCase()} on the map`}
          />
        );
      })}
      <FilterSubRow
        icon={TriangleAlert}
        color="#f43f5e"
        label="Active issue OFF"
        badge="Not in OFF"
        hint={isLiveDataLoading
          ? 'Lantern, site or node fault'
          : activeIssueOffParts.map(([name, value]) => `${name} ${value.toLocaleString()}`).join(' · ')}
        count={num(activeIssueOffTotal)}
        countTone="affected"
        isActive={isActiveIssueOffActive}
        onSelect={() => applyStatusFilter(ACTIVE_ISSUE_OFF_STATUSES)}
        title={isActiveIssueOffActive
          ? 'Clear the filter'
          : 'Show lanterns out because of a lantern, site or node fault. They are counted under Active issues, not in OFF.'}
      />
      {UNTRACKED_OFF_ROWS.map(({ label, icon, title }) => (
        <FilterSubRow key={label} icon={icon} label={label} hint="Not tracked yet" count="—" title={title} />
      ))}
    </>
  );
  const staleTelemetryCount = Math.max(
    0,
    Number(stats.total || 0) - Number(stats.freshTelemetry || 0),
  );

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
      subtitle={`${selectedGroup || selectedParliamentData?.name || 'All Kuala Lumpur'} · updated ${formatRelativeTime(overviewSummary.last_updated)}`}
      openLabel="Show Map Data"
      closeLabel="Hide Map Data"
    >
        <div className={PANEL_BODY}>
          <p className="flex items-center gap-1.5 border-b border-slate-200 px-4 py-2 text-[10px] font-black uppercase tracking-[0.12em] text-emerald-600 dark:border-white/10 dark:text-emerald-400">
            <StatusDot className="bg-emerald-500" />
            Fault authority · Rule Engine V2
          </p>
          <PanelSection
            label="Operating state"
            accentClass="bg-sky-400"
            isOpen={openDataSections.summary}
            onToggle={() => toggleSection('summary')}
          >
            <div className="grid grid-cols-2 gap-2">
              <SummaryTile label="Registered" value={num(stats.total)} />
              <SummaryTile
                label="Fresh < 1h"
                value={num(stats.freshTelemetry)}
                tone="recovered"
                isActive={selectedFreshness === 'FRESH'}
                onClick={setSelectedFreshness ? () => applyFreshnessFilter('FRESH') : undefined}
                title={selectedFreshness === 'FRESH'
                  ? 'Clear the filter and show lanterns whatever their reading age'
                  : 'Show only lanterns that reported within the last hour'}
              />
            </div>
            {/* The freshness axis, stated next to the state rows below so the
                two are never read as one number. A lantern in here still
                appears in ON/OFF/FAULT under the state it last reported (the
                map draws it faded) until its reading ages past the 48h
                retention bound, after which there is nothing left to retain
                and it counts as OFF. */}
            <div className="grid grid-cols-1 gap-2">
              <SummaryTile
                label="Not reporting > 1h"
                value={num(staleTelemetryCount)}
                tone="warn"
                isActive={selectedFreshness === 'STALE'}
                onClick={setSelectedFreshness ? () => applyFreshnessFilter('STALE') : undefined}
                title={selectedFreshness === 'STALE'
                  ? 'Clear the filter and show lanterns whatever their reading age'
                  : 'Show only lanterns that have not reported for over an hour'}
              />
            </div>
            <div className="space-y-1.5">
              {operatingStateRows.map((row) => {
                const isActive = sameStatusSet(selectedMapStatuses, row.statuses) && !selectedOffReason;
                const rowProps = {
                  isActive,
                  onSelect: () => applyStatusFilter(row.statuses),
                  title: row.statuses.length
                    ? `${isActive ? 'Clear' : 'Show only'} ${row.label.toLowerCase()} on the map`
                    : 'Show every lantern on the map',
                  swatch: <StatusDot className={`${row.dot} h-2.5 w-2.5`} />,
                  label: row.label,
                  hint: row.hint,
                  count: num(row.value),
                  countTone: isActive ? 'info' : 'neutral',
                };
                if (!row.hasOffBreakdown) return <FilterRow key={row.label} {...rowProps} />;
                return (
                  <ExpandableFilterRow
                    key={row.label}
                    {...rowProps}
                    isExpanded={Boolean(openDataSections.offReasons)}
                    onToggleExpanded={() => toggleSection('offReasons')}
                    expandTitle={openDataSections.offReasons ? 'Hide why lanterns are off' : 'Show why lanterns are off'}
                  >
                    {offBreakdownRows}
                  </ExpandableFilterRow>
                );
              })}
            </div>
          </PanelSection>

          <PanelSection
            label="Active issues"
            accentClass={visibleIssueTotal ? 'bg-rose-500' : 'bg-slate-400'}
            count={isLiveDataLoading ? null : visibleIssueTotal}
            isOpen={openDataSections.issues}
            onToggle={() => toggleSection('issues')}
          >
            <FilterRow
              isActive={sameStatusSet(selectedMapStatuses, issueStatuses)}
              onSelect={() => applyStatusFilter(issueStatuses)}
              title="Show every issue lantern on the map"
              swatch={<StatusDot className="h-2.5 w-2.5 bg-rose-500" />}
              label="All issues"
              count={num(visibleIssueTotal)}
              countTone="affected"
            />
            {issueRows.map((row) => {
              const isActive = sameStatusSet(selectedMapStatuses, [row.status]);
              return (
                <FilterRow
                  key={row.status}
                  isActive={isActive}
                  onSelect={() => applyStatusFilter([row.status], row.filterKey)}
                  title={`${isActive ? 'Show all issues' : `Show only ${row.label.toLowerCase()}`} on the map`}
                  swatch={<StatusDot className="h-2.5 w-2.5" color={row.color} />}
                  label={row.label}
                  hint={row.hint}
                  count={num(issueCounts[row.status])}
                  countTone="affected"
                />
              );
            })}
            {/* Warnings sit below the issue rows and outside their total.
                Under-voltage is not a dispatchable condition: the lantern is
                still lit and still counted under ON above, so folding it into
                the issue total would put it back among the faults it just
                left. It does filter, though -- on its own axis rather than as
                a status, so pressing it narrows whatever ON/OFF/Fresh is
                already showing instead of replacing it. */}
            {underVoltageCount > 0 && (
              <div className="mt-1">
                <FilterRow
                  isActive={isUnderVoltageActive}
                  onSelect={setSelectedWarning ? () => applyWarningFilter(UNDER_VOLTAGE_RULE_ID) : undefined}
                  title={isUnderVoltageActive
                    ? 'Show lanterns at every supply voltage again'
                    : 'Show only lanterns warning on supply voltage'}
                  swatch={<StatusDot className="h-2.5 w-2.5 shrink-0 bg-amber-500" />}
                  label="Under-voltage"
                  hint="Warning · supply below 206V, lantern still lit"
                  count={num(underVoltageCount)}
                  countTone="warn"
                />
              </div>
            )}
            {!selectedGroup && !selectedAffectedRoad && (
              // Sentence case on purpose: field titles are now bright uppercase,
              // so an uppercase footnote here read as another section title.
              <p className={`px-0.5 text-[11px] font-medium ${TEXT_MUTED}`}>
                {blackoutGroups.length}
                {blackoutGroups.length === 1 ? ' blackout group' : ' blackout groups'} city-wide
              </p>
            )}
          </PanelSection>

          <PanelSection
            label="Live Incidents"
            accentClass={criticalAlerts.length ? 'bg-rose-500' : 'bg-slate-400'}
            count={criticalAlerts.length}
            isOpen={openDataSections.alerts}
            onToggle={() => toggleSection('alerts')}
          >
                <div className="custom-scrollbar max-h-72 overflow-y-auto space-y-2 pr-1">
                  {criticalAlerts.length ? criticalAlerts.map((incident) => {
                    const tone = getIncidentTone(incident.type);
                    const targetName = getIncidentTargetName(incident);
                    const incidentStatus = getIncidentStatus(incident);
                    const isSelected = targetName && selectedAffectedRoad === targetName && selectedAffectedStatus === incidentStatus;
                    return (
                      <button
                        key={incident.id || `${incident.zone}-${incident.type}`}
                        onClick={() => {
                          const center = Number.isFinite(Number(incident.lat)) && Number.isFinite(Number(incident.lng))
                            ? { lat: Number(incident.lat), lng: Number(incident.lng) }
                            : null;
                          focusGroupByName(targetName, center, 760, incidentStatus, incident.parlimen || incident.parliament);
                          onClearLanternSelection?.();
                          setSelectedAffectedRoad(isSelected ? null : targetName);
                          setSelectedAffectedStatus(isSelected ? null : incidentStatus);
                          setSelectedGroup(null);
                        }}
                        className={`map-list-row flex w-full items-start justify-between gap-3 rounded-xl border-l-4 px-3 py-3 text-left text-[12px] font-bold shadow-sm transition-all active:scale-[0.98] ${tone.accent} ${tone.card} ${isSelected ? tone.selected : ''}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block break-words leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">{incident.title || incident.zone || 'Incident'}</span>
                          <span className="mt-1 block break-words text-[11px] font-semibold leading-4 text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
                            {targetName || incident.parlimen || 'Unknown'} | {Number(incident.count || 0)} affected | {Number(incident.duration_minutes || 0)} min
                          </span>
                        </span>
                        <GlowingBadge
                          status={incidentStatus || tone.label}
                          className={`shrink-0 ${tone.badge}`}
                        >
                          {incidentStatus === 'SUPPLY_FAULT'
                            ? 'Supply Fault'
                            : incidentStatus === 'BLACKOUT'
                              ? 'Blackout'
                              : incidentStatus === 'LANTERN_FAULT'
                                ? 'Lantern Fault'
                                : incidentStatus === 'NODE_FAULT'
                                  ? 'Node Fault'
                                  : incidentStatus === 'SENSOR_FAULT'
                                    ? 'Sensor Fault'
                                    : tone.label}
                        </GlowingBadge>
                      </button>
                    );
                  }) : (
                    <PanelEmptyState>No live incidents.</PanelEmptyState>
                  )}
                </div>
          </PanelSection>

          <PanelSection
            label="Blackout Groups"
            accentClass={blackoutGroups.length ? 'bg-rose-500' : 'bg-slate-400'}
            count={blackoutGroups.length}
            isOpen={openDataSections.blackout}
            onToggle={() => toggleSection('blackout')}
          >
                <div className="custom-scrollbar max-h-72 overflow-y-auto space-y-2 pr-1">
                {blackoutGroups.length ? blackoutGroups.map((group) => {
                  const percentage = group.total ? Math.round((group.blackoutAffected / group.total) * 100) : 0;
                  const isSelected = selectedAffectedRoad === group.name && selectedAffectedStatus === null;
                  return (
                    <button
                      key={`${group.parlimen}-${group.name}`}
                      aria-pressed={isSelected}
                      onClick={() => {
                        if (isSelected) {
                          onClearBlackoutSelection?.();
                          return;
                        }
                        focusGroupByName(group.name, group.center, 900, null, group.parlimen);
                        onClearLanternSelection?.();
                        setSelectedAffectedRoad(group.name);
                        setSelectedAffectedStatus(null);
                        setSelectedGroup(null);
                      }}
                      className={`map-list-row w-full px-3 py-2.5 text-left transition-all active:scale-[0.98] ${isSelected ? CARD_SELECTED : CARD_INTERACTIVE} ${isSelected
                        ? 'border-rose-500 ring-1 ring-rose-500/50 dark:border-rose-400'
                        : ''
                        }`}
                    >
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block break-words text-[13px] font-black leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">{group.name}</span>
                          <span className="mt-0.5 block break-words text-[11px] font-semibold leading-4 text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                            {group.parlimen}{group.jalan && group.jalan !== group.name ? ` | ${group.jalan}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 rounded bg-rose-600 px-2 py-1 text-[10px] font-black uppercase text-white">BO-01</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-black">
                        <span className="rounded bg-rose-50 px-2 py-1 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{group.blackout}<small className="ml-1 font-bold">group</small></span>
                        <span className="rounded bg-slate-100 px-2 py-1 text-slate-700 dark:bg-[#111a2b] dark:text-slate-300">{group.total}<small className="ml-1 font-bold">total</small></span>
                        <span className="rounded bg-slate-100 px-2 py-1 text-slate-700 dark:bg-[#111a2b] dark:text-slate-300">{group.blackoutAffected}/{group.blackoutRequired}<small className="ml-1 font-bold">issue</small></span>
                      </div>
                      <div className="mt-2 text-[10px] font-semibold text-slate-500 dark:text-slate-400">
                        {percentage}% affected · largest continuous cluster {group.blackoutLargestCluster}
                      </div>
                    </button>
                  );
                }) : (
                  <PanelEmptyState>No blackout groups.</PanelEmptyState>
                )}
                </div>
          </PanelSection>

          <PanelSection
            label="Affected Zones"
            accentClass={roadImpacts.length ? 'bg-amber-500' : 'bg-slate-400'}
            count={roadImpacts.length}
            isOpen={openDataSections.affected}
            onToggle={() => toggleSection('affected')}
          >
                <div className={`grid grid-cols-[1fr_50px_90px] gap-2 px-2 pb-1 ${PANEL_HEADING}`}>
                  <span>Zone / Group</span>
                  <span className="text-right">Affected</span>
                  <span className="text-right">% Affected</span>
                </div>
                <div className="custom-scrollbar max-h-52 overflow-y-auto space-y-1 pr-1">
                  {roadImpacts.length ? roadImpacts.map((road) => {
                    const percentageValue = road.total
                      ? Math.min(100, Math.max(0, (road.affected / road.total) * 100))
                      : 0;
                    const percentage = percentageValue.toFixed(2);
                    const isSelected = selectedAffectedRoad === road.name;
                    return (
                      <button
                        key={road.name}
                        onClick={() => {
                          focusGroupByName(road.name, road.center, 900, null, road.parlimen);
                          onClearLanternSelection?.();
                          if (isSelected) {
                            setSelectedAffectedRoad(null);
                            setSelectedAffectedStatus(null);
                          }
                          else {
                            setSelectedAffectedRoad(road.name);
                            setSelectedAffectedStatus(null);
                            setSelectedGroup(null);
                          }
                        }}
                        className={`map-list-row grid w-full grid-cols-[1fr_50px_90px] items-center gap-2 rounded-lg border px-2 py-2 text-left text-[12px] font-bold transition-all active:scale-[0.98] ${isSelected
                          ? 'border-rose-400 bg-rose-50/80 dark:border-rose-500 dark:bg-[#3a2835]'
                          : CARD_INTERACTIVE
                          }`}
                      >
                        <span className="break-words leading-4 text-slate-700 [overflow-wrap:anywhere] dark:text-slate-200">{road.name}</span>
                        <span className="text-right text-rose-500">{road.affected}</span>
                        <span className="flex items-center justify-end gap-2">
                          <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-slate-200/50 dark:bg-[#111a2b]">
                            <span
                              className="block h-full rounded-full bg-rose-500"
                              style={{ width: `${road.affected ? Math.max(4, Math.round(percentageValue)) : 0}%` }}
                            />
                          </span>
                          <span className="w-10 text-right text-[11px] text-slate-500 dark:text-slate-400">{percentage}%</span>
                        </span>
                      </button>
                    );
                  }) : (
                    <PanelEmptyState>No affected zones.</PanelEmptyState>
                  )}
                </div>
          </PanelSection>

          <PanelSection
            label="Lantern List"
            accentClass={'bg-sky-400'}
            count={lanternListRows.length}
            isOpen={openDataSections.lanterns}
            onToggle={() => toggleSection('lanterns')}
          >
                {selectedParliamentData && activeStatusFilterLabel && (
                  <div className="flex items-center justify-between gap-2 rounded-xl border border-sky-400/50 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-200">
                    <span className="min-w-0 truncate">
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
                ) : lanternListRows.length ? renderedLanternListRows.map((device) => (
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
                )) : (
                  <PanelEmptyState>{activeStatusFilterLabel
                      ? `No ${activeStatusFilterLabel.toLowerCase()} lanterns in this area.`
                      : 'No lanterns found for selected parliament.'}</PanelEmptyState>
                )}
          </PanelSection>
        </div>
    </MapSidePanel>
  );
}

export default memo(MapDataPanel);
