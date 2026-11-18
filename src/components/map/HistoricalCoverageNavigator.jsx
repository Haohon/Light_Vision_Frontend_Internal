/* eslint-disable react/prop-types */
import { lazy, Suspense, useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { searchHistoricalLanterns } from '../../api/analytics';
import { AlertTriangle, ArrowDown, ArrowUp, Minus } from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';
import HistoricalTimeControls from './HistoricalTimeControls';
import {
  CountLegend,
  FilterRow,
  PanelEmptyState,
  PanelHeading,
  PanelListRow,
  StatusDot,
} from './MapPanelPrimitives';
import { PANEL_BODY, PANEL_STRIP, TEXT_MUTED, TEXT_STRONG, WELL } from './mapPanelStyles';

import {
  useHistoricalTrend,
  getPointFaultCount,
} from '../../features/map/hooks/useHistoricalTrend';
import useHistoricalRowSeries from '../../features/map/hooks/useHistoricalRowSeries';
import { getHistoricalTrendPoint } from '../../features/map/historicalNight';

const HistoricalTrendChart = lazy(() => import('./HistoricalTrendChart'));

// Holds the chart's exact height so the panel does not reflow when it arrives.
const TrendChartPlaceholder = ({ label }) => (
  <div className="absolute inset-0 flex items-center justify-center text-[12px] text-slate-500 dark:text-slate-400">
    {label}
  </div>
);

// The hex bars always stand for every fault (user spec 2026-10-20: the right
// panel is now the live one, so the per-type bar selector went with the old
// layout).
const ALL_FAULTS = { key: 'ALL_FAULTS', label: 'All Faults', color: '#06b6d4' };

/*
 * The faults-per-hour section of the Historical right panel: the hour's fault
 * count against the day before, the trend chart (a click moves to that
 * hour), the peak hour and the snapshot's own controls. It sits under the
 * live panel's sections, which MapView renders for the reviewed hour.
 */
export function HistoricalTrendSection({
  historicalDate,
  historicalHour,
  historicalMinute,
  commitHistoricalHour,
  historicalMapBaseParams,
  parliamentName = null,
  isSnapshotPending,
  isSnapshotFetching,
  affectedLanterns,
  areaBars,
  snapshotMode,
  // The panel rows picked, and their name: the chart then plots that row's
  // figure hour by hour (user, 2026-10-20), from the same classification.
  rowTokens = [],
  rowLabel = null,
  groupName = null,
}) {
  const selectedFaultType = ALL_FAULTS.key;
  const allFaults = useHistoricalTrend(
    historicalDate,
    historicalMapBaseParams,
    parliamentName,
    selectedFaultType,
  );
  const row = useHistoricalRowSeries({
    enabled: rowTokens.length > 0,
    date: historicalDate,
    parliament: parliamentName,
    group: groupName,
    tokens: rowTokens,
  });
  const forRow = row.active;
  const trendData = forRow ? row.trendData : allFaults.trendData;
  const previousTrendData = forRow ? row.previousTrendData : allFaults.previousTrendData;
  const isFetching = forRow ? row.isFetching : allFaults.isFetching;
  const isPreviousFetching = forRow ? row.isPreviousFetching : allFaults.isPreviousFetching;
  const { authority } = allFaults;
  // A row's point is its figure; the all-faults series keeps its own reader.
  const pointCount = (point) =>
    point ? (forRow ? point.value : getPointFaultCount(point, selectedFaultType)) : null;
  const maxFaultHour = forRow
    ? trendData.reduce(
        (best, point) =>
          point.value !== null && (best === null || point.value > best.value) ? point : best,
        null,
      )
    : allFaults.maxFaultHour;
  const hasCurrentData = forRow
    ? trendData.some((point) => point.value !== null)
    : allFaults.hasCurrentData;
  const seriesLabel = forRow ? rowLabel || 'Selected row' : 'V2 heartbeat issues';
  const seriesColor = forRow ? '#f59e0b' : ALL_FAULTS.color;

  const handleChartClick = (state) => {
    if (state && state.activePayload && state.activePayload.length > 0) {
      const payload = state.activePayload[0].payload;
      const value = forRow ? payload?.value : payload?.all_faults;
      if (payload && payload.hour !== undefined && value !== null && value !== undefined) {
        commitHistoricalHour(payload.hour);
      }
    }
  };

  const latestNonFuturePoint = useMemo(() => {
    if (!trendData || trendData.length === 0) return null;
    for (let i = trendData.length - 1; i >= 0; i -= 1) {
      const value = forRow ? trendData[i]?.value : trendData[i]?.all_faults;
      if (value !== null && value !== undefined) return trendData[i];
    }
    return null;
  }, [forRow, trendData]);

  const hourLabel = `${String(historicalHour ?? 0).padStart(2, '0')}:00`;
  const reviewedHourPoint =
    historicalHour !== undefined && historicalHour !== null
      ? getHistoricalTrendPoint(trendData, historicalHour)
      : null;
  // Falls back to the newest resolved hour so a future/unresolved hour shows
  // the last real reading rather than a confident zero.
  const detectedPoint = reviewedHourPoint || latestNonFuturePoint;
  const detectedCount = Math.max(0, Number(pointCount(detectedPoint) || 0));
  const previousHourPoint =
    historicalHour !== undefined && historicalHour !== null
      ? getHistoricalTrendPoint(previousTrendData, historicalHour)
      : null;
  const previousDetectedCount = previousHourPoint
    ? Math.max(0, Number(pointCount(previousHourPoint) || 0))
    : null;

  const dailyChange = (() => {
    const sameHourLabel = `vs ${hourLabel} yesterday`;
    if (!Number.isFinite(previousDetectedCount))
      return { direction: 'pending', label: '—', detail: 'Loading previous day' };
    if (previousDetectedCount === 0) {
      return detectedCount === 0
        ? { direction: 'flat', label: '0%', detail: sameHourLabel }
        : { direction: 'up', label: 'New', detail: `${hourLabel} yesterday was zero` };
    }
    const percentage = ((detectedCount - previousDetectedCount) / previousDetectedCount) * 100;
    if (Math.abs(percentage) < 0.05)
      return { direction: 'flat', label: '0%', detail: sameHourLabel };
    return {
      direction: percentage > 0 ? 'up' : 'down',
      label: `${Math.abs(percentage).toFixed(1)}%`,
      detail: sameHourLabel,
    };
  })();
  const DailyChangeIcon =
    dailyChange.direction === 'up' ? ArrowUp : dailyChange.direction === 'down' ? ArrowDown : Minus;
  const dailyChangeClass =
    dailyChange.direction === 'up'
      ? 'text-emerald-300'
      : dailyChange.direction === 'down'
        ? 'text-rose-300'
        : 'text-slate-400';

  const currentHourCount = reviewedHourPoint ? pointCount(reviewedHourPoint) : null;
  // What the map should be showing this hour. Blackout's trend count is
  // groups, while the map shows the critical faults inside them.
  const reviewedTrendCount =
    selectedFaultType === 'BLACKOUT'
      ? (reviewedHourPoint?.blackout_lanterns ?? null)
      : currentHourCount;
  const maxHourValue = maxFaultHour ? Math.max(0, Number(pointCount(maxFaultHour) || 0)) : 0;

  return (
    <div className="space-y-3">
      <div className={`relative overflow-hidden px-3.5 py-3 ${WELL}`}>
        <span
          aria-hidden="true"
          className="absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full"
          style={{ backgroundColor: seriesColor }}
        />
        <div className="text-[10px] font-black uppercase tracking-[0.16em] text-slate-500">
          {forRow
            ? `${seriesLabel} · ${hourLabel}`
            : `All faults · V2 heartbeat issues · ${hourLabel}`}
        </div>
        <div className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-1">
          <strong
            className={`text-[25px] font-black leading-none tracking-tight tabular-nums ${TEXT_STRONG}`}
          >
            {/* An unresolved hour must not render as a confident 0. */}
            {hasCurrentData ? detectedCount.toLocaleString('en-MY') : '—'}
          </strong>
          <span
            className={`inline-flex items-center gap-0.5 text-[11px] font-black ${dailyChangeClass}`}
          >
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

      <div className="flex items-center justify-between">
        <PanelHeading>
          {forRow
            ? `${seriesLabel} / hour · click to jump`
            : 'V2 heartbeat issues / hour · click to jump'}
        </PanelHeading>
        {(isFetching || isPreviousFetching) && (
          <span className="flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
            <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-500" />
            Syncing
          </span>
        )}
      </div>
      <div className="relative h-[150px] w-full">
        {trendData && trendData.length > 0 ? (
          <Suspense fallback={<TrendChartPlaceholder label="Drawing trend…" />}>
            <HistoricalTrendChart
              trendData={trendData}
              chartDataKey={forRow ? 'value' : 'all_faults'}
              activeFaultLabel={forRow ? seriesLabel : ALL_FAULTS.label}
              activeColor={seriesColor}
              handleChartClick={handleChartClick}
              maxFaultHour={maxFaultHour}
              maxHourValue={maxHourValue}
              historicalHour={historicalHour}
              currentHourCount={currentHourCount}
            />
          </Suspense>
        ) : (
          <TrendChartPlaceholder
            label={forRow ? `Loading ${seriesLabel} for each hour…` : 'Loading trend data…'}
          />
        )}
      </div>
      {maxFaultHour && maxHourValue > 0 && (
        <div
          className={`flex items-center gap-2 px-2.5 py-1.5 text-[12px] font-bold ${TEXT_STRONG} ${WELL}`}
        >
          <AlertTriangle className="h-3.5 w-3.5" style={{ color: seriesColor }} />
          <span>
            {forRow ? (
              `Peak at ${maxFaultHour.time}: ${maxHourValue.toLocaleString()} · ${seriesLabel}`
            ) : (
              <>
                Peak V2 heartbeat issues at {maxFaultHour.time}: {maxHourValue.toLocaleString()} all
                faults
              </>
            )}
          </span>
        </div>
      )}

      <HistoricalTimeControls
        historicalDate={historicalDate}
        historicalHour={historicalHour}
        historicalMinute={historicalMinute}
        detectedOnTrend={reviewedTrendCount}
        isPending={isSnapshotPending}
        isFetching={isSnapshotFetching}
        affectedLanterns={affectedLanterns}
        areaBars={areaBars}
        mode={snapshotMode}
        selectedFaultType={selectedFaultType}
      />
    </div>
  );
}

/*
 * The Historical left panel: WHERE. Area -> group, the same drill-down the
 * live and incident tabs use; the group tier is built from the hour's faults,
 * so only groups that actually broke during the reviewed hour are listed.
 */
export default function HistoricalCoverageNavigator({
  historicalHour,
  // The window's start inside the hour on 15- / 30-minute steps (23 Oct).
  historicalWindowMinute = 0,
  isSnapshotFetching,
  parliaments,
  selectedParliament,
  selectParliament,
  groupHierarchy,
  selectedGroup,
  selectGroup,
  showZonesPanel,
  setShowZonesPanel,
  selectedFaultType,
  setSelectedFaultType,
  bottomInset,
  onPickSearchGroup,
  onPickSearchLantern,
}) {
  const listScrollRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  // Groups and lanterns (user, 10 Nov 2026): asked of the API a moment after
  // typing stops, from two letters. Areas are matched here.
  const [searchTerm, setSearchTerm] = useState('');
  useEffect(() => {
    const timer = window.setTimeout(() => setSearchTerm(searchQuery.trim()), 250);
    return () => window.clearTimeout(timer);
  }, [searchQuery]);
  const searchEnabled = searchTerm.length >= 2;
  const lanternSearch = useQuery({
    queryKey: ['analytics', 'historical-lantern-search', searchTerm.toLowerCase()],
    queryFn: ({ signal }) => searchHistoricalLanterns({ q: searchTerm, signal }),
    enabled: searchEnabled,
    staleTime: 5 * 60_000,
    refetchOnWindowFocus: false,
  });
  const searchGroups = searchEnabled ? lanternSearch.data?.groups || [] : [];
  const searchLanterns = searchEnabled ? lanternSearch.data?.lanterns || [] : [];
  const pickResult = (pick, item) => {
    setSearchQuery('');
    pick?.(item);
  };
  const selectedParliamentData = parliaments.find((p) => p.key === selectedParliament);

  const filteredParliaments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return parliaments;
    return parliaments.filter((p) => p.name.toLowerCase().includes(q));
  }, [parliaments, searchQuery]);

  useEffect(() => {
    if (listScrollRef.current) listScrollRef.current.scrollTop = 0;
  }, [selectedParliament]);

  const hourLabel = `${String(historicalHour ?? 0).padStart(2, '0')}:${String(historicalWindowMinute || 0).padStart(2, '0')}`;
  const onBackToAreas = () => selectParliament(null);

  const affectedGroups = groupHierarchy?.groups || [];
  const affectedGroupCount = affectedGroups.length;
  const selectedGroupData = selectedGroup
    ? affectedGroups.find((group) => group.groupId === selectedGroup) || {
        // operator back to the area list. // the drill-down open and say so, rather than silently bouncing the // The group can drop out of the hour's list when the hour moves. Keep
        groupId: selectedGroup,
        issues: 0,
        states: [],
        bounds: null,
      }
    : null;

  return (
    <MapSidePanel
      side="left"
      isOpen={showZonesPanel}
      onOpen={() => setShowZonesPanel(true)}
      onClose={() => setShowZonesPanel(false)}
      bottomInset={bottomInset}
      onBack={
        selectedGroupData
          ? () => selectGroup?.(null)
          : selectedParliamentData
            ? onBackToAreas
            : null
      }
      title={
        selectedGroupData
          ? selectedGroupData.groupId
          : selectedParliamentData
            ? selectedParliamentData.name
            : 'Select Area'
      }
      subtitle={
        selectedGroupData
          ? `${selectedGroupData.issues} affected · ${hourLabel}`
          : selectedParliamentData
            ? `${affectedGroupCount} ${affectedGroupCount === 1 ? 'group' : 'groups'} affected · ${hourLabel}`
            : `${parliaments.length} areas · Historical`
      }
      openLabel="Show Areas"
      closeLabel="Hide Areas"
    >
      {!selectedParliamentData && (
        <div className={`${PANEL_STRIP} border-b p-3`}>
          <SidebarSearchInput
            value={searchQuery}
            onChange={setSearchQuery}
            placeholder="Search area, group, or lantern..."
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
        {/* Search results: groups and lanterns, under the matching areas */}
        {!selectedParliamentData && searchQuery.trim() && (
          <div className="mb-2 space-y-2">
            {[
              ['Groups', searchGroups],
              ['Lanterns', searchLanterns],
            ].map(([label, rows]) => (
              <div key={label}>
                <PanelHeading>{label}</PanelHeading>
                {rows.length ? (
                  rows.map((row) =>
                    label === 'Groups' ? (
                      <PanelListRow
                        key={`${row.parlimen}-${row.group_id}`}
                        onSelect={() => pickResult(onPickSearchGroup, row)}
                        label={`Group ${row.group_id} in ${row.parlimen}`}
                        title={row.group_id}
                        subtitle={`${row.parlimen} · ${row.lanterns} ${row.lanterns === 1 ? 'lantern' : 'lanterns'}`}
                      />
                    ) : (
                      <PanelListRow
                        key={row.identity_key}
                        onSelect={() => pickResult(onPickSearchLantern, row)}
                        label={`Lantern ${row.lantern_id} in ${row.group_id || row.parlimen}`}
                        title={row.lantern_id}
                        subtitle={[row.group_id, row.parlimen].filter(Boolean).join(' · ')}
                      />
                    ),
                  )
                ) : (
                  <p className={`px-1 py-1 text-[11px] font-semibold ${TEXT_MUTED}`}>
                    {!searchEnabled
                      ? 'Type at least 2 letters'
                      : lanternSearch.isFetching
                        ? 'Searching…'
                        : lanternSearch.isError
                          ? 'Search is unavailable right now'
                          : `No ${label.toLowerCase()} match`}
                  </p>
                )}
              </div>
            ))}
            <PanelHeading>Areas</PanelHeading>
            {!filteredParliaments.length && (
              <p className={`px-1 py-1 text-[11px] font-semibold ${TEXT_MUTED}`}>No areas match</p>
            )}
          </div>
        )}

        {/* Level 1 — areas */}
        {!selectedParliamentData &&
          filteredParliaments.map((parliament) => (
            <ParliamentListRow
              key={parliament.key}
              parliament={parliament}
              isActive={selectedParliament === parliament.key}
              onSelect={() => selectParliament(parliament)}
            />
          ))}

        {/* Level 2 — groups that had a fault in this hour */}
        {selectedParliamentData &&
          !selectedGroupData &&
          (affectedGroups.length ? (
            affectedGroups.map((group) => (
              <PanelListRow
                key={group.groupId}
                onSelect={() => selectGroup?.(group.groupId)}
                label={`${group.groupId}, ${group.issues} affected`}
                hint={`${group.groupId} — ${group.states.map((entry) => `${entry.count} ${entry.label.toLowerCase()}`).join(', ')}`}
                lead={<StatusDot className="h-2.5 w-2.5" color={group.states[0]?.color} />}
                title={group.groupId}
                subtitle={group.states
                  .map((entry) => `${entry.count} ${entry.label.toLowerCase()}`)
                  .join(' · ')}
                trailing={
                  <span className="shrink-0 text-[13px] font-black tabular-nums text-rose-600 dark:text-rose-400">
                    {group.issues}
                  </span>
                }
              />
            ))
          ) : (
            <PanelEmptyState>
              {isSnapshotFetching
                ? 'Loading this hour…'
                : `No group in ${selectedParliamentData.name} had a fault at ${hourLabel}.`}
            </PanelEmptyState>
          ))}

        {/* Level 3 — the selected group's faults, by type */}
        {selectedGroupData && (
          <>
            {selectedGroupData.states.map((entry) => (
              <FilterRow
                key={entry.state}
                isActive={selectedFaultType === entry.state}
                onSelect={() =>
                  setSelectedFaultType?.(
                    selectedFaultType === entry.state ? 'ALL_FAULTS' : entry.state,
                  )
                }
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
  );
}
