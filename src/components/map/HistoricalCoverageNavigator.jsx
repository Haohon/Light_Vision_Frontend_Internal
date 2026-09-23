/* eslint-disable react/prop-types */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Minus,
} from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';
import HistoricalTimeControls from './HistoricalTimeControls';

const HistoricalTrendChart = lazy(() => import('./HistoricalTrendChart'));

// Holds the chart's exact height so the panel does not reflow when it arrives.
const TrendChartPlaceholder = ({ label }) => (
  <div className="absolute inset-0 flex items-center justify-center text-[12px] text-slate-500 dark:text-slate-400">
    {label}
  </div>
);
import {
  CountLegend,
  FilterRow,
  PanelEmptyState,
  PanelHeading,
  PanelListRow,
  StatusDot,
} from './MapPanelPrimitives';
import {
  PANEL_BODY,
  PANEL_STRIP,
  TEXT_MUTED,
  TEXT_STRONG,
  WELL,
} from './mapPanelStyles';

import { useHistoricalTrend, getPointFaultCount } from '../../features/map/hooks/useHistoricalTrend';
import { getHistoricalTrendPoint } from '../../features/map/historicalNight';

const HISTORICAL_FAULT_OPTIONS = [
  { key: 'ALL_FAULTS', label: 'All Faults', color: '#06b6d4', badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40', activeBg: 'bg-cyan-500 text-white shadow-[0_0_12px_rgba(6,182,212,0.7)]', dot: 'bg-cyan-400' },
  { key: 'CRITICAL', label: 'Critical Fault', color: '#ef4444', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40', activeBg: 'bg-rose-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.7)]', dot: 'bg-rose-500' },
  { key: 'BLACKOUT', label: 'Blackout', color: '#8b5cf6', badge: 'bg-violet-500/15 text-violet-300 border-violet-500/40', activeBg: 'bg-violet-500 text-white shadow-[0_0_12px_rgba(139,92,246,0.7)]', dot: 'bg-violet-400' },
  { key: 'SUPPLY_FAULT', label: 'Supply Fault', color: '#3b82f6', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/40', activeBg: 'bg-blue-500 text-white shadow-[0_0_12px_rgba(59,130,246,0.7)]', dot: 'bg-blue-500' },
  { key: 'LANTERN_FAULT', label: 'Lantern Fault', color: '#f43f5e', badge: 'bg-pink-500/15 text-pink-300 border-pink-500/40', activeBg: 'bg-pink-500 text-white shadow-[0_0_12px_rgba(244,63,94,0.7)]', dot: 'bg-pink-500' },
  { key: 'DAY_BURNER', label: 'Day Burner', color: '#f97316', badge: 'bg-orange-500/15 text-orange-300 border-orange-500/40', activeBg: 'bg-orange-500 text-white shadow-[0_0_12px_rgba(249,115,22,0.7)]', dot: 'bg-orange-500' },
  { key: 'SENSOR_FAULT', label: 'Sensor Fault', color: '#facc15', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40', activeBg: 'bg-amber-400 text-slate-950 shadow-[0_0_12px_rgba(250,204,21,0.7)]', dot: 'bg-amber-400' },
  { key: 'NODE_FAULT', label: 'Node Fault', color: '#c084fc', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/40', activeBg: 'bg-purple-500 text-white shadow-[0_0_12px_rgba(192,132,252,0.7)]', dot: 'bg-purple-400' },
  { key: 'ASSET_FAULT', label: 'Asset Event', color: '#ec4899', badge: 'bg-pink-500/15 text-pink-300 border-pink-500/40', activeBg: 'bg-pink-500 text-white shadow-[0_0_12px_rgba(236,72,153,0.7)]', dot: 'bg-pink-400' },
];

export default function HistoricalCoverageNavigator({
  historicalDate,
  historicalHour,
  historicalMinute,
  commitHistoricalHour,
  historicalMapBaseParams,
  isSnapshotPending,
  isSnapshotFetching,
  affectedLanterns,
  areaBars,
  snapshotMode,
  parliaments,
  selectedParliament,
  selectParliament,
  groupHierarchy,
  selectedGroup,
  selectGroup,
  showZonesPanel,
  setShowZonesPanel,
  showContextPanel,
  setShowContextPanel,
  selectedFaultType,
  setSelectedFaultType,
  bottomInset,
}) {
  const listScrollRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const selectedParliamentData = parliaments.find(p => p.key === selectedParliament);

  const filteredParliaments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return parliaments;
    return parliaments.filter(p => p.name.toLowerCase().includes(q));
  }, [parliaments, searchQuery]);

  const {
    trendData,
    previousTrendData,
    isFetching,
    isPreviousFetching,
    hasCurrentData,
    maxFaultHour,
    authority,
  } = useHistoricalTrend(
    historicalDate,
    historicalMapBaseParams,
    selectedParliamentData?.name,
    selectedFaultType
  );

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [selectedParliament]);

  const handleChartClick = (state) => {
    if (state && state.activePayload && state.activePayload.length > 0) {
      const payload = state.activePayload[0].payload;
      if (payload && payload.hour !== undefined && payload.all_faults !== null) {
        commitHistoricalHour(payload.hour);
      }
    }
  };

  const formattedDate = historicalDate
    ? new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(historicalDate))
    : 'Unknown Date';

  const activeOption = HISTORICAL_FAULT_OPTIONS.find(o => o.key === selectedFaultType) || null;
  const activeFaultLabel = activeOption?.label || 'Fault';
  const activeColor = activeOption?.color || '#06b6d4';

  const latestNonFuturePoint = useMemo(() => {
    if (!trendData || trendData.length === 0) return null;
    for (let i = trendData.length - 1; i >= 0; i -= 1) {
      if (trendData[i]?.all_faults !== null && trendData[i]?.all_faults !== undefined) {
        return trendData[i];
      }
    }
    return null;
  }, [trendData]);

  // The trend and map both use the persisted V2 replay.
  // Declared above dailyChange, which reads it: a component-body const
  // referenced before its declaration is a render-time crash (and a blank
  // map), not a lint warning.
  const hourLabel = `${String(historicalHour ?? 0).padStart(2, '0')}:00`;

  const reviewedHourPoint = historicalHour !== undefined && historicalHour !== null
    ? getHistoricalTrendPoint(trendData, historicalHour)
    : null;
  // Falls back to the newest resolved hour so a future/unresolved hour shows
  // the last real reading rather than a confident zero.
  const detectedPoint = reviewedHourPoint || latestNonFuturePoint;
  const detectedCount = Math.max(
    0,
    Number(getPointFaultCount(detectedPoint, selectedFaultType) || 0)
  );

  // Compare the V2-confirmed count with the same hour on the previous day.
  const previousHourPoint = historicalHour !== undefined && historicalHour !== null
    ? getHistoricalTrendPoint(previousTrendData, historicalHour)
    : null;
  const previousDetectedCount = previousHourPoint
    ? Math.max(0, Number(getPointFaultCount(previousHourPoint, selectedFaultType) || 0))
    : null;

  const dailyChange = (() => {
    const sameHourLabel = `vs ${hourLabel} yesterday`;
    if (!Number.isFinite(previousDetectedCount)) {
      return { direction: 'pending', label: '—', detail: 'Loading previous day' };
    }
    if (previousDetectedCount === 0) {
      if (detectedCount === 0) {
        return { direction: 'flat', label: '0%', detail: sameHourLabel };
      }
      return { direction: 'up', label: 'New', detail: `${hourLabel} yesterday was zero` };
    }
    const percentage = (
      (detectedCount - previousDetectedCount)
      / previousDetectedCount
    ) * 100;
    if (Math.abs(percentage) < 0.05) {
      return { direction: 'flat', label: '0%', detail: sameHourLabel };
    }
    return {
      direction: percentage > 0 ? 'up' : 'down',
      label: `${Math.abs(percentage).toFixed(1)}%`,
      detail: sameHourLabel,
    };
  })();
  const DailyChangeIcon = dailyChange.direction === 'up'
    ? ArrowUp
    : dailyChange.direction === 'down'
      ? ArrowDown
      : Minus;
  const dailyChangeClass = dailyChange.direction === 'up'
    ? 'text-emerald-300'
    : dailyChange.direction === 'down'
      ? 'text-rose-300'
      : 'text-slate-400';

  const onBackToAreas = () => {
    selectParliament(null);
  };

  const chartDataKey = selectedFaultType
    ? (selectedFaultType === 'ALL_FAULTS' ? 'all_faults' : selectedFaultType.toLowerCase())
    : 'total';

  const currentHourPoint = reviewedHourPoint;
  const currentHourCount = currentHourPoint ? getPointFaultCount(currentHourPoint, selectedFaultType) : null;
  const maxHourValue = maxFaultHour ? Math.max(0, Number(getPointFaultCount(maxFaultHour, selectedFaultType) || 0)) : 0;

  const affectedGroups = groupHierarchy?.groups || [];
  const affectedGroupCount = affectedGroups.length;
  const selectedGroupData = selectedGroup
    ? affectedGroups.find((group) => group.groupId === selectedGroup)
      // The group can drop out of the hour's list when the hour or the fault
      // filter moves. Keep the drill-down open and say so, rather than
      // silently bouncing the operator back to the area list.
      || { groupId: selectedGroup, issues: 0, states: [], bounds: null }
    : null;

  return (
    <>
      {/* LEFT = WHERE: area -> group, the same drill-down the live and incident
          tabs use. Here the group tier is built from the hour's faults, so only
          groups that actually broke during the reviewed hour are listed. */}
      <MapSidePanel
        side="left"
        isOpen={showZonesPanel}
        onOpen={() => setShowZonesPanel(true)}
        onClose={() => setShowZonesPanel(false)}
        bottomInset={bottomInset}
        onBack={selectedGroupData
          ? () => selectGroup?.(null)
          : (selectedParliamentData ? onBackToAreas : null)}
        title={selectedGroupData
          ? selectedGroupData.groupId
          : (selectedParliamentData ? selectedParliamentData.name : 'Select Area')}
        subtitle={selectedGroupData
          ? `${selectedGroupData.issues} affected · ${hourLabel}`
          : (selectedParliamentData
            ? `${affectedGroupCount} ${affectedGroupCount === 1 ? 'group' : 'groups'} affected · ${hourLabel}`
            : `${parliaments.length} areas · Historical`)}
        openLabel="Show Areas"
        closeLabel="Hide Areas"
      >
        {!selectedParliamentData && (
          <div className={`${PANEL_STRIP} border-b p-3`}>
            <SidebarSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search area..."
            />
          </div>
        )}

        {selectedParliamentData && !selectedGroupData && (
          <div className={`${PANEL_STRIP} border-b px-3 pb-2.5 pt-3`}>
            <PanelHeading>Groups with faults at {hourLabel}</PanelHeading>
            <CountLegend items={[['Affected lanterns', 'affected']]} />
          </div>
        )}

        <div ref={listScrollRef} className={`${PANEL_BODY} p-2`}>
          {/* Level 1 — areas */}
          {!selectedParliamentData && filteredParliaments.map((parliament) => (
            <ParliamentListRow
              key={parliament.key}
              parliament={parliament}
              isActive={selectedParliament === parliament.key}
              onSelect={() => selectParliament(parliament)}
            />
          ))}

          {/* Level 2 — groups that had a fault in this hour */}
          {selectedParliamentData && !selectedGroupData && (
            affectedGroups.length ? affectedGroups.map((group) => (
              <PanelListRow
                key={group.groupId}
                onSelect={() => selectGroup?.(group.groupId)}
                label={`${group.groupId}, ${group.issues} affected`}
                hint={`${group.groupId} — ${group.states.map((entry) => `${entry.count} ${entry.label.toLowerCase()}`).join(', ')}`}
                lead={<StatusDot className="h-2.5 w-2.5" color={group.states[0]?.color} />}
                title={group.groupId}
                subtitle={group.states.map((entry) => `${entry.count} ${entry.label.toLowerCase()}`).join(' · ')}
                trailing={(
                  <span className="shrink-0 text-[13px] font-black tabular-nums text-rose-600 dark:text-rose-400">
                    {group.issues}
                  </span>
                )}
              />
            )) : (
              <PanelEmptyState>
                {isFetching
                  ? 'Loading this hour…'
                  : `No group in ${selectedParliamentData.name} had a fault at ${hourLabel}.`}
              </PanelEmptyState>
            )
          )}

          {/* Level 3 — the selected group's faults, by type */}
          {selectedGroupData && (
            <>
              {selectedGroupData.states.map((entry) => (
                <FilterRow
                  key={entry.state}
                  isActive={selectedFaultType === entry.state}
                  onSelect={() => setSelectedFaultType?.(
                    selectedFaultType === entry.state ? 'ALL_FAULTS' : entry.state
                  )}
                  title={`Show only ${entry.label.toLowerCase()} in this group`}
                  swatch={<StatusDot className="h-2.5 w-2.5" color={entry.color} />}
                  label={entry.label}
                  count={entry.count}
                  countTone="affected"
                />
              ))}
              <p className={`mt-2 px-1 text-[10px] font-bold uppercase tracking-wider ${TEXT_MUTED}`}>
                Only faulty lanterns are drawn. Click one on the map for its detail.
              </p>
            </>
          )}

          {selectedGroupData && !selectedGroupData.issues && (
            <PanelEmptyState>
              {selectedGroupData.groupId} had no fault at {hourLabel}.
            </PanelEmptyState>
          )}
        </div>
      </MapSidePanel>

      {/* Right Sidebar: Historical Trend & Overview */}
      <MapSidePanel
        side="right"
        isOpen={showContextPanel}
        onOpen={() => setShowContextPanel(true)}
        onClose={() => setShowContextPanel(false)}
        bottomInset={bottomInset}
        onBack={selectedParliamentData ? onBackToAreas : null}
        title={selectedParliamentData ? selectedParliamentData.name : 'Historical Filters'}
        subtitle={formattedDate}
        openLabel="Show Trend"
        closeLabel="Hide Trend"
      >
          <div className={`${PANEL_BODY} space-y-4 p-3`}>
            <div className={`relative overflow-hidden px-3.5 py-3 ${WELL}`}>
              <span
                aria-hidden="true"
                className="absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full"
                style={{ backgroundColor: activeColor }}
              />
              <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
                {`${activeFaultLabel} · V2 heartbeat issues · ${hourLabel}`}
              </div>
              <div className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-1">
                <strong className={`text-[25px] font-black leading-none tracking-tight tabular-nums ${TEXT_STRONG}`}>
                  {/* An unresolved hour must not render as a confident 0. */}
                  {hasCurrentData ? detectedCount.toLocaleString('en-MY') : '—'}
                </strong>
                <span className={`inline-flex items-center gap-0.5 text-[11px] font-black ${dailyChangeClass}`}>
                  <DailyChangeIcon className="h-3 w-3 stroke-[2.5]" />
                  {dailyChange.label}
                </span>
                <span className={`pb-px text-[10px] font-medium ${TEXT_MUTED}`}>
                  {dailyChange.detail}
                </span>
              </div>
              <div className={`mt-1.5 text-[10px] font-medium ${TEXT_MUTED}`}>
                Classified by Streetlight Rule Engine V2
                {authority === 'streetlight_rule_engine_v2' ? ' · Rule Engine V2' : ''}
              </div>
            </div>

            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <PanelHeading>
                  {selectedFaultType
                    ? `${activeFaultLabel} / V2 heartbeat issues / hour`
                    : 'V2 heartbeat issues / hour'}
                </PanelHeading>
                {(isFetching || isPreviousFetching) && (
                  <span className="flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-500"></span>
                    Syncing
                  </span>
                )}
              </div>
              <div className="flex gap-2 text-[11px] font-bold">
                <span className="flex items-center gap-1">
                  <div className="h-2 w-2 rounded-full" style={{ backgroundColor: activeColor }} />
                  <span style={{ color: activeColor }}>{activeFaultLabel}</span>
                </span>
              </div>
            </div>

            <div className="relative h-[160px] w-full">
              {trendData && trendData.length > 0 ? (
                <Suspense fallback={<TrendChartPlaceholder label="Drawing trend…" />}>
                  <HistoricalTrendChart
                    trendData={trendData}
                    chartDataKey={chartDataKey}
                    activeFaultLabel={activeFaultLabel}
                    activeColor={activeColor}
                    handleChartClick={handleChartClick}
                    maxFaultHour={maxFaultHour}
                    maxHourValue={maxHourValue}
                    historicalHour={historicalHour}
                    currentHourCount={currentHourCount}
                  />
                </Suspense>
              ) : (
                <TrendChartPlaceholder label="Loading trend data…" />
              )}
            </div>
            {maxFaultHour && maxHourValue > 0 && (
              <div className={`mt-2 flex items-center gap-2 px-2.5 py-1.5 text-[12px] font-bold ${TEXT_STRONG} ${WELL}`}>
                <AlertTriangle className="h-3.5 w-3.5" style={{ color: activeColor }} />
                <span>Peak V2 heartbeat issues at {maxFaultHour.time}: {maxHourValue.toLocaleString()} {activeFaultLabel.toLowerCase()}</span>
              </div>
            )}
            {!selectedFaultType && (
              <div className="mt-2 flex items-center gap-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-bold text-sky-700 dark:text-sky-300">
                <StatusDot className="bg-sky-400" />
                <span>Pick a fault type below to raise its 3D hexagon bars.</span>
              </div>
            )}

            <section className="border-t border-slate-200 pt-3 dark:border-white/10">
              <PanelHeading
                action={selectedFaultType ? (
                  <button
                    type="button"
                    onClick={() => setSelectedFaultType?.(null)}
                    className={`rounded px-1.5 py-0.5 text-[10px] font-bold transition hover:bg-slate-100 hover:text-slate-900 dark:hover:bg-white/10 dark:hover:text-white ${TEXT_MUTED}`}
                    title="Clear the 3D hexagon bars"
                  >
                    Clear
                  </button>
                ) : null}
              >
                Fault type
              </PanelHeading>

              <div className="mt-2 space-y-1.5">
                {HISTORICAL_FAULT_OPTIONS.map((opt) => {
                  const isSelected = selectedFaultType === opt.key;
                  // These are the same V2-confirmed rows the map filters.
                  const count = getPointFaultCount(detectedPoint, opt.key);
                  return (
                    <FilterRow
                      key={opt.key}
                      isActive={isSelected}
                      onSelect={() => setSelectedFaultType?.(isSelected ? null : opt.key)}
                      title={`${isSelected ? 'Clear' : 'Raise'} 3D hexagon bars for ${opt.label}`}
                      swatch={<StatusDot className="h-2.5 w-2.5" color={opt.color} />}
                      label={opt.label}
                      count={count === null || count === undefined ? '—' : Math.max(0, Number(count))}
                      countTone={isSelected ? 'info' : 'neutral'}
                    />
                  );
                })}
              </div>
            </section>

            <HistoricalTimeControls
              historicalDate={historicalDate}
              historicalHour={historicalHour}
              historicalMinute={historicalMinute}
              detectedOnTrend={currentHourCount}
              isPending={isSnapshotPending}
              isFetching={isSnapshotFetching}
              affectedLanterns={affectedLanterns}
              areaBars={areaBars}
              mode={snapshotMode}
              selectedFaultType={selectedFaultType}
            />
        </div>
      </MapSidePanel>
    </>
  );
}
