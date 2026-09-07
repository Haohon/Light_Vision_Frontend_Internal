/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { ChevronDown, PanelRightClose, PanelRightOpen } from 'lucide-react';
import GlowingBadge from '../common/GlowingBadge';
import { countSiteIssues, FAULT_ISSUE_STATES } from '../../features/map/mapConstants';
import { isWithinDayBurnerWindow } from '../../utils/lanternStatus';

const FAULT_SET = new Set(FAULT_ISSUE_STATES);

function AccordionButton({ accentClass, colorClass, count = null, isOpen, label, onClick }) {
  return (
    <button
      onClick={onClick}
      className={`group flex w-full items-center justify-between border-b border-l-4 border-b-slate-200/60 ${accentClass} bg-slate-100/75 px-4 py-3 text-left text-xs font-black uppercase tracking-wide text-slate-900 shadow-sm transition-colors hover:bg-slate-50 active:bg-slate-100/60 dark:border-b-slate-500/35 dark:bg-[#1e293b] dark:text-white dark:hover:bg-[#243044]`}
    >
      <span className="inline-flex items-center gap-2">
        <span className={`h-1.5 w-1.5 rounded-full ${colorClass}`} />
        {label}
      </span>
      <span className="inline-flex items-center gap-2">
        {/* How many rows are in there right now, readable while collapsed.
            A zero stays visible but muted: "none" is an answer too. */}
        {count !== null && (
          <span className={`rounded-full border px-2 py-0.5 text-[11px] font-black leading-none tabular-nums ${
            count > 0
              ? 'border-rose-400/40 bg-rose-500/15 text-rose-600 dark:text-rose-300'
              : 'border-slate-400/30 bg-slate-500/10 text-slate-500 dark:text-slate-400'
          }`}>
            {count}
          </span>
        )}
        <ChevronDown className={`h-4 w-4 transition-transform duration-300 ease-in-out ${isOpen ? 'rotate-180' : 'rotate-0'}`} />
      </span>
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
      className="map-list-row relative w-full rounded-lg border border-slate-300 bg-white p-3 text-left shadow-sm transition-all hover:border-slate-400 hover:bg-slate-50 active:scale-[0.98] dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70 dark:hover:bg-[#2b384d]"
    >
      <div className="mb-2 flex items-start justify-between gap-3">
        <span className="min-w-0 flex-1 break-words text-[14px] font-black leading-snug text-slate-900 dark:text-white">{key}</span>
        <GlowingBadge status={stateInfo.state} className={`shrink-0 ${getStateBadgeClass(stateInfo.state)}`}>
          {stateInfo.displayLabel}
        </GlowingBadge>
      </div>
      <div className="grid grid-cols-2 gap-2 text-[10px] font-semibold text-slate-600 dark:text-slate-400">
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
  setShowIncidentsPanel,
  showIncidentsPanel,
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
    const normalized = [
      incident.type,
      incident.alert_type,
      incident.status,
      incident.severity,
      incident.title,
      incident.name,
    ].filter(Boolean).join(' ').toLowerCase();
    if (['power_loss', 'power loss', 'power_cut', 'power cut', 'ac_loss', 'ac loss'].some((token) => normalized.includes(token))) {
      return 'CRITICAL';
    }
    if (normalized.includes('critical')) return 'CRITICAL';
    if (normalized.includes('supply') || normalized.includes('undervoltage') || normalized.includes('overvoltage')) return 'SUPPLY_FAULT';
    if (normalized.includes('node') || normalized.includes('controller') || normalized.includes('circuit')) return 'NODE_FAULT';
    if (normalized.includes('sensor') || normalized.includes('meter') || normalized.includes('measurement')) return 'SENSOR_FAULT';
    if (normalized.includes('blackout')) return 'BLACKOUT';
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

  return (
    <div className="absolute right-3 top-3 bottom-[56px] z-20 hidden w-[280px] max-w-[calc(100vw-1.5rem)] pointer-events-none lg:block">
      <button
        onClick={() => setShowIncidentsPanel(true)}
        className={`absolute right-0 top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/90 text-slate-800 shadow-xl backdrop-blur-md transition-[transform,opacity,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 hover:bg-white active:scale-95 dark:border-slate-500/40 dark:bg-[#1e293b] dark:text-slate-200 dark:hover:bg-[#243044]
          ${showIncidentsPanel ? 'translate-x-5 scale-75 opacity-0 pointer-events-none' : 'translate-x-0 scale-100 opacity-100 delay-150'}`}
        title="Show Map Data"
        aria-label="Show map data panel"
        aria-expanded={showIncidentsPanel}
      >
        <PanelRightOpen className="h-5 w-5 text-slate-500 dark:text-slate-300" />
      </button>

      <aside
        className={`absolute inset-0 pointer-events-auto flex origin-right flex-col overflow-hidden rounded-lg border border-slate-300 bg-slate-50 text-slate-900 shadow-2xl shadow-slate-950/35 transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-500/50 dark:bg-black dark:text-white dark:shadow-[-12px_0_32px_rgba(2,6,23,0.52)] dark:ring-1 dark:ring-white/[0.06]
          ${showIncidentsPanel ? 'translate-x-0 scale-x-100 opacity-100 blur-0' : 'translate-x-[105%] scale-x-95 opacity-0 blur-[2px] pointer-events-none'}`}
        aria-label="Map data panel"
        aria-hidden={!showIncidentsPanel}
      >
        <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-300 bg-white px-3 py-3 dark:border-slate-500/40 dark:bg-[#080b10]">
          <button
            onClick={() => setShowIncidentsPanel(false)}
            className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200/50 bg-slate-100/60 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-slate-500/35 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d] dark:hover:text-white"
            title="Hide Map Data"
            aria-label="Hide map data panel"
            aria-expanded={showIncidentsPanel}
          >
            <PanelRightClose className="h-4.5 w-4.5" />
          </button>
          <div className="flex min-w-0 items-center gap-2.5">
            <div className="min-w-0">
              <h2 className="text-base font-black leading-tight text-slate-900 dark:text-white">Map Data</h2>
              <p className="max-w-[178px] break-words text-[10px] font-semibold leading-4 text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                {selectedGroup || selectedParliamentData?.name || 'All Kuala Lumpur'} | Updated {formatRelativeTime(overviewSummary.last_updated)}
              </p>
              <p className="mt-0.5 text-[9px] font-black uppercase tracking-[0.08em] text-emerald-600 dark:text-emerald-300">
                Fault authority · Rule Engine V2
              </p>
            </div>
          </div>
        </div>

        <div className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-100 dark:bg-black">
          <AccordionButton
            accentClass="border-l-slate-400"
            colorClass="bg-slate-400"
            isOpen={openDataSections.summary}
            label="Status Summary"
            onClick={() => toggleSection('summary')}
          />
          <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.summary ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="overflow-hidden">
              <div className="space-y-2 border-b border-slate-300 bg-slate-50 p-3 dark:border-slate-500/35 dark:bg-black">
                {/* The count carries the meaning here; the old proportion bar
                    only compressed the label and the number to make room for
                    itself. The colour it used to carry stays on the dot. */}
                {[
                  ['ON', stats.on, 'bg-emerald-500'],
                  ['OFF', stats.off, 'bg-slate-400'],
                  ['OFFLINE', stats.noRecentHeartbeat, 'bg-slate-500'],
                ].map(([label, value, color]) => (
                  <div key={label} className="flex items-center justify-between gap-3 text-[12px] font-bold">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-300">{value}</span>
                  </div>
                ))}
                <div className="pt-2 text-[10px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
                  Fault categories
                </div>
                {[
                  // Power loss, blackout, asset event and supply fault are one
                  // dispatch category and one colour — see SITE_ISSUE_STATES.
                  ['SITE ISSUE', siteIssueCount, 'bg-[#ff334e]'],
                  ['LANTERN FAULT', stats.lanternFault, 'bg-[#ff4d61]'],
                  // R04 can only be asserted between 9AM and 6PM, so outside
                  // that window the row is not a zero — it is not applicable.
                  ...(showDayBurnerRow
                    ? [['DAY BURNER', stats.dayBurner, 'bg-[#fb923c]']]
                    : []),
                ].map(([label, value, color]) => (
                  <div key={label} className="flex items-center justify-between gap-3 text-[12px] font-bold">
                    <span className="inline-flex min-w-0 items-center gap-2">
                      <span className={`h-2 w-2 shrink-0 rounded-full ${color}`} />
                      <span className="truncate">{label}</span>
                    </span>
                    <span className="shrink-0 tabular-nums text-slate-600 dark:text-slate-300">{value || 0}</span>
                  </div>
                ))}
                <div className="flex flex-wrap items-center justify-end gap-x-4 gap-y-1 pt-1 text-[11px] font-black">
                  <span className="text-slate-500 dark:text-slate-400">
                    Registered <span className="text-slate-800 dark:text-slate-200">{stats.total}</span>
                  </span>
                  <span className="text-slate-500 dark:text-slate-400">
                    Fresh &lt;1h <span className="text-slate-800 dark:text-slate-200">{stats.freshTelemetry}</span>
                  </span>
                  {!selectedGroup && !selectedAffectedRoad && (
                    <span className={blackoutGroups.length ? 'text-rose-600 dark:text-rose-300' : 'text-slate-500 dark:text-slate-400'}>
                      Total Blackout Groups <span className={blackoutGroups.length ? 'text-rose-700 dark:text-rose-200' : 'text-slate-800 dark:text-slate-200'}>{blackoutGroups.length}</span>
                    </span>
                  )}
                </div>
              </div>
            </div>
          </div>

          <AccordionButton
            accentClass={criticalAlerts.length ? 'border-l-rose-500' : 'border-l-slate-400'}
            colorClass={criticalAlerts.length ? 'bg-rose-500' : 'bg-slate-400'}
            count={criticalAlerts.length}
            isOpen={openDataSections.alerts}
            label="Live Incidents"
            onClick={() => toggleSection('alerts')}
          />
          <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.alerts ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="overflow-hidden">
              <div className="space-y-2 border-b border-slate-300 bg-slate-50 p-3 dark:border-slate-500/35 dark:bg-black">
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
                        className={`map-list-row flex w-full items-start justify-between gap-3 rounded-xl border-l-4 px-3 py-3 text-left text-[11px] font-bold shadow-sm transition-all active:scale-[0.98] ${tone.accent} ${tone.card} ${isSelected ? tone.selected : ''}`}
                      >
                        <span className="min-w-0 flex-1">
                          <span className="block break-words leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">{incident.title || incident.zone || 'Incident'}</span>
                          <span className="mt-1 block break-words text-[10px] font-semibold leading-4 text-slate-600 [overflow-wrap:anywhere] dark:text-slate-400">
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
                    <div className="rounded-lg border border-slate-300 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">No live incidents.</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <AccordionButton accentClass="border-l-slate-400" colorClass="bg-slate-400" count={blackoutGroups.length} isOpen={openDataSections.blackout} label="Blackout Groups" onClick={() => toggleSection('blackout')} />
          <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.blackout ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="overflow-hidden">
              <div className="space-y-2 border-b border-slate-300 bg-slate-50 p-3 dark:border-slate-500/35 dark:bg-black">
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
                      className={`map-list-row w-full rounded-lg border bg-white px-3 py-2.5 text-left shadow-sm transition-all hover:border-rose-400 hover:bg-slate-50 active:scale-[0.98] dark:bg-[#243044] dark:hover:border-rose-500 dark:hover:bg-[#2b384d] ${isSelected
                        ? 'border-rose-500 ring-1 ring-rose-500/50 dark:border-rose-400'
                        : 'border-slate-300 dark:border-slate-500/45'
                        }`}
                    >
                      <div className="mb-2 flex items-start justify-between gap-3">
                        <span className="min-w-0">
                          <span className="block break-words text-[12px] font-black leading-4 text-slate-900 [overflow-wrap:anywhere] dark:text-white">{group.name}</span>
                          <span className="mt-0.5 block break-words text-[10px] font-semibold leading-4 text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                            {group.parlimen}{group.jalan && group.jalan !== group.name ? ` | ${group.jalan}` : ''}
                          </span>
                        </span>
                        <span className="shrink-0 rounded bg-rose-600 px-2 py-1 text-[9px] font-black uppercase text-white">BO-01</span>
                      </div>
                      <div className="grid grid-cols-3 gap-2 text-center text-[10px] font-black">
                        <span className="rounded bg-rose-50 px-2 py-1 text-rose-700 dark:bg-rose-500/10 dark:text-rose-300">{group.blackout}<small className="ml-1 font-bold">group</small></span>
                        <span className="rounded bg-slate-100 px-2 py-1 text-slate-700 dark:bg-[#111a2b] dark:text-slate-300">{group.total}<small className="ml-1 font-bold">total</small></span>
                        <span className="rounded bg-slate-100 px-2 py-1 text-slate-700 dark:bg-[#111a2b] dark:text-slate-300">{group.blackoutAffected}/{group.blackoutRequired}<small className="ml-1 font-bold">issue</small></span>
                      </div>
                      <div className="mt-2 text-[9px] font-semibold text-slate-500 dark:text-slate-400">
                        {percentage}% affected · largest continuous cluster {group.blackoutLargestCluster}
                      </div>
                    </button>
                  );
                }) : (
                  <div className="rounded-lg border border-slate-300 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">No blackout groups.</div>
                )}
                </div>
              </div>
            </div>
          </div>

          <AccordionButton accentClass="border-l-slate-400" colorClass="bg-slate-400" count={roadImpacts.length} isOpen={openDataSections.affected} label="Affected Zones" onClick={() => toggleSection('affected')} />
          <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.affected ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="overflow-hidden">
              <div className="space-y-1 border-b border-slate-300 bg-slate-50 p-3 dark:border-slate-500/35 dark:bg-black">
                <div className="grid grid-cols-[1fr_50px_90px] gap-2 px-2 pb-1 text-[9px] font-bold uppercase tracking-wider text-slate-500 dark:text-slate-400">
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
                        className={`map-list-row grid w-full grid-cols-[1fr_50px_90px] items-center gap-2 rounded-lg border px-2 py-2 text-left text-[11px] font-bold transition-all active:scale-[0.98] ${isSelected
                          ? 'border-rose-400 bg-rose-50/80 dark:border-rose-500 dark:bg-[#3a2835]'
                          : 'border-slate-300 bg-white hover:border-slate-400 dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70'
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
                          <span className="w-10 text-right text-[10px] text-slate-500 dark:text-slate-400">{percentage}%</span>
                        </span>
                      </button>
                    );
                  }) : (
                    <div className="rounded-lg border border-slate-300 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">No affected zones.</div>
                  )}
                </div>
              </div>
            </div>
          </div>

          <AccordionButton accentClass="border-l-slate-400" colorClass="bg-slate-400" count={lanternListRows.length} isOpen={openDataSections.lanterns} label="Lantern List" onClick={() => toggleSection('lanterns')} />
          <div className={`grid transition-all duration-300 ease-in-out ${openDataSections.lanterns ? 'grid-rows-[1fr] opacity-100' : 'grid-rows-[0fr] opacity-0'}`}>
            <div className="overflow-hidden">
              <div className="space-y-2 bg-slate-50 p-3 dark:bg-black">
                {selectedParliamentData && activeStatusFilterLabel && (
                  <div className="flex items-center justify-between gap-2 rounded-md border border-cyan-400/40 bg-cyan-500/10 px-2 py-1 text-[10px] font-bold text-cyan-700 dark:text-cyan-200">
                    <span className="min-w-0 truncate">
                      {activeStatusFilterLabel} · {lanternListRows.length}
                    </span>
                    <button
                      type="button"
                      onClick={() => onClearStatusFilter?.()}
                      className="shrink-0 rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-cyan-700 transition hover:bg-cyan-500/20 dark:text-cyan-200"
                    >
                      Clear
                    </button>
                  </div>
                )}
                {!selectedParliamentData ? (
                  <div className="rounded-lg border border-slate-300 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">Select a parliament to view lanterns.</div>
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
                  <div className="rounded-lg border border-slate-300 bg-white px-3 py-5 text-center text-xs font-semibold text-slate-500 dark:border-slate-500/45 dark:bg-[#243044] dark:text-slate-400">
                    {activeStatusFilterLabel
                      ? `No ${activeStatusFilterLabel.toLowerCase()} lanterns in this area.`
                      : 'No lanterns found for selected parliament.'}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

      </aside>
    </div>
  );
}

export default memo(MapDataPanel);
