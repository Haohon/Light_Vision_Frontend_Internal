/* eslint-disable react/prop-types */
import CoverageNavigator from '../../../components/map/CoverageNavigator';
import IncidentNightSummaryPanel from '../../../components/map/IncidentNightSummaryPanel';
import MapDataPanel from '../../../components/map/MapDataPanel';
import { MapPanelSkeleton, PanelSection } from '../../../components/map/MapPanelPrimitives';
import { STATE_FILTER_LABELS, issueAxisTokens, isStackedFilter } from '../stateDimensions';
import { Suspense, startTransition } from 'react';
import { formatMalaysiaDateInput } from '../historicalNight';
import { formatRelativeTime } from '../lanternDetailsFormat';
import { getGroupName, getLanternDisplayId } from '../lanternIdentity';
import { getStateBadgeClass } from '../lanternStateInfo';

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function MapSidePanels({
  pickSearchGroup,
  pickSearchLantern,
  HistoricalCoverageNavigator,
  HistoricalTrendSection,
  IncidentNightNavigator,
  activeIssueColorFilter,
  activeOffReason,
  changeIssueFilter,
  changeMapType,
  clearIncidentMapHover,
  commitHistoricalHour,
  filteredParliaments,
  focusIncidentNight,
  fullMapLanternDisplayMode,
  getListedLanternStateInfo,
  historicalAffectedLanterns,
  historicalArea,
  historicalDate,
  historicalGroupHierarchy,
  historicalHour,
  historicalIssueAreaGeoJson,
  historicalLanternView,
  historicalMapBaseParams,
  historicalMapQuery,
  historicalMapStatuses,
  historicalMinute,
  historicalPanelDateLabel,
  historicalWindow,
  incidentDate,
  incidentNight,
  isFullMapLanternDetailScope,
  isHistoricalMode,
  isIncidentMode,
  isLiveOverviewFetching,
  isLiveOverviewPending,
  liveDataStatus,
  mapType,
  openDataSections,
  openLanternDetails,
  overviewSummary,
  parliaments,
  prefetchParliament,
  resetSelection,
  resetToDefaultCamera,
  returnToAllAreas,
  searchQuery,
  searchResults,
  selectGroup,
  selectHistoricalGroup,
  selectParliament,
  selectedFreshness,
  selectedGroup,
  selectedHistoricalFaultType,
  selectedHistoricalGroup,
  selectedMapStatuses,
  selectedParliament,
  selectedParliamentData,
  selectedParliamentGroups,
  setActiveIssueColorFilter,
  setFullMapLanternDisplayMode,
  setHistoricalLanternView,
  setHistoricalMapStatuses,
  setIncidentDate,
  setOpenDataSections,
  setSearchQuery,
  setSelectedFreshness,
  setSelectedHistoricalFaultType,
  setSelectedMapStatuses,
  setSelectedOffReason,
  setSelectedWarning,
  setShowContextPanel,
  setShowZonesPanel,
  showContextPanel,
  showZonesPanel,
  showsHistoricalLanternToggle,
  showsHistoricalLanterns,
  sidePanelBottomInset,
  stackedFilterCount = null,
  stackedMarkedCount = null,
  stateCounts,
  usesHistoricalSnapshot,
}) {
  const historicalTrendTokens = isStackedFilter(historicalMapStatuses)
    ? issueAxisTokens(historicalMapStatuses)
    : historicalMapStatuses;
  return (
    <>
      {/* ---------------------------------------------------------------
          LEFT = WHERE. One geographic navigator per mode, same shell.
          --------------------------------------------------------------- */}
      {!usesHistoricalSnapshot && (
        <CoverageNavigator
          activeIssueColorFilter={activeIssueColorFilter}
          bottomInset={sidePanelBottomInset}
          isLiveDataLoading={isLiveOverviewPending}
          isLiveDataUnavailable={!usesHistoricalSnapshot && liveDataStatus.unavailable}
          changeMapType={changeMapType}
          fullMapLanternDisplayMode={fullMapLanternDisplayMode}
          fullMapLanternModeVisible={!usesHistoricalSnapshot && isFullMapLanternDetailScope}
          onFullMapLanternModeToggle={() => {
            startTransition(() => {
              setFullMapLanternDisplayMode((current) => (current === 'issues' ? 'all' : 'issues'));
              setSelectedMapStatuses([]);
              setSelectedFreshness(null);
              setSelectedWarning(null);
            });
          }}
          resetSelection={resetSelection}
          setActiveIssueColorFilter={setActiveIssueColorFilter}
          mapType={mapType}
          filteredParliaments={filteredParliaments}
          getGroupName={getGroupName}
          getLanternDisplayId={getLanternDisplayId}
          getLanternStateInfo={getListedLanternStateInfo}
          getStateBadgeClass={getStateBadgeClass}
          onBackToAreas={returnToAllAreas}
          onOpenLanternDetails={openLanternDetails}
          parliaments={parliaments}
          prefetchParliament={prefetchParliament}
          isLiveDataRefreshing={isLiveOverviewFetching && !isLiveOverviewPending}
          liveSnapshotAt={overviewSummary.evaluated_at || null}
          searchQuery={searchQuery}
          searchResults={searchResults}
          selectedGroup={selectedGroup}
          selectedParliament={selectedParliament}
          selectedParliamentData={selectedParliamentData}
          selectedParliamentGroups={selectedParliamentGroups}
          selectGroup={selectGroup}
          selectParliament={selectParliament}
          setSearchQuery={setSearchQuery}
          setShowZonesPanel={setShowZonesPanel}
          showZonesPanel={showZonesPanel}
        />
      )}

      {/* ---------------------------------------------------------------
          RIGHT = WHAT'S HAPPENING. Summary, legend and filters.
          --------------------------------------------------------------- */}
      {!usesHistoricalSnapshot && (
        <MapDataPanel
          bottomInset={sidePanelBottomInset}
          formatRelativeTime={formatRelativeTime}
          openDataSections={openDataSections}
          overviewSummary={overviewSummary}
          selectedGroup={selectedGroup}
          selectedParliamentData={selectedParliamentData}
          setOpenDataSections={setOpenDataSections}
          selectedMapStatuses={selectedMapStatuses}
          setSelectedMapStatuses={setSelectedMapStatuses}
          selectedOffReason={activeOffReason}
          setSelectedOffReason={setSelectedOffReason}
          selectedFreshness={selectedFreshness}
          setSelectedWarning={setSelectedWarning}
          setSelectedFreshness={setSelectedFreshness}
          onIssueFilterChange={changeIssueFilter}
          isLiveDataLoading={isLiveOverviewPending}
          isLiveDataUnavailable={!usesHistoricalSnapshot && liveDataStatus.unavailable}
          isOpen={showContextPanel}
          onOpen={() => setShowContextPanel(true)}
          onClose={() => setShowContextPanel(false)}
          stateCounts={stateCounts}
          stackedFilterCount={stackedFilterCount}
          stackedMarkedCount={stackedMarkedCount}
        />
      )}

      {isHistoricalMode && (
        <Suspense
          fallback={
            <>
              <MapPanelSkeleton
                side="left"
                title="Select Area"
                bottomInset={sidePanelBottomInset}
              />
            </>
          }
        >
          <HistoricalCoverageNavigator
            historicalHour={historicalHour}
            historicalWindowMinute={historicalWindow.minute || 0}
            isSnapshotFetching={historicalMapQuery.isFetching}
            parliaments={parliaments}
            selectedParliament={selectedParliament}
            selectParliament={selectParliament}
            groupHierarchy={historicalGroupHierarchy}
            selectedGroup={selectedHistoricalGroup}
            selectGroup={selectHistoricalGroup}
            showZonesPanel={showZonesPanel}
            setShowZonesPanel={setShowZonesPanel}
            bottomInset={sidePanelBottomInset}
            selectedFaultType={selectedHistoricalFaultType}
            setSelectedFaultType={setSelectedHistoricalFaultType}
            onPickSearchGroup={pickSearchGroup}
            onPickSearchLantern={pickSearchLantern}
          />
        </Suspense>
      )}

      {/* RIGHT for Historical = the live panel's sections for the reviewed
          hour (user spec 2026-10-20). Its rows filter only in an area's
          lantern view; in the city and over the hex bars they are counts. */}
      {isHistoricalMode && (
        <MapDataPanel
          bottomInset={sidePanelBottomInset}
          formatRelativeTime={formatRelativeTime}
          openDataSections={openDataSections}
          overviewSummary={{}}
          selectedGroup={selectedHistoricalGroup}
          selectedParliamentData={selectedParliamentData}
          setOpenDataSections={setOpenDataSections}
          selectedMapStatuses={historicalMapStatuses}
          setSelectedMapStatuses={setHistoricalMapStatuses}
          isLiveDataLoading={historicalArea.isLoading}
          isLiveDataUnavailable={historicalArea.isError}
          loadingNote={
            historicalArea.isPreparing
              ? 'Preparing this night. The first visit after a restart can take a few minutes; the panel fills in by itself.'
              : null
          }
          isOpen={showContextPanel}
          onOpen={() => setShowContextPanel(true)}
          onClose={() => setShowContextPanel(false)}
          stateCounts={historicalArea.counts}
          stackedFilterCount={
            showsHistoricalLanterns && Number.isFinite(historicalArea.stackedShown)
              ? historicalArea.stackedShown
              : historicalArea.matches
                ? historicalArea.matches.length
                : null
          }
          stackedMarkedCount={
            showsHistoricalLanterns &&
            Number.isFinite(historicalArea.stackedShown) &&
            historicalArea.matches
              ? historicalArea.matches.length
              : null
          }
          subtitleOverride={`${selectedHistoricalGroup || selectedParliamentData?.name || 'All Kuala Lumpur'} · ${historicalPanelDateLabel} · ${String(historicalHour).padStart(2, '0')}:00`}
          latePowerEveningLabelOverride="that night"
          filtersHint={
            historicalMapStatuses.length && !showsHistoricalLanterns
              ? `Bars show only: ${historicalMapStatuses.map((token) => STATE_FILTER_LABELS[token] || token).join(' + ')}. Press the row again for all faults.`
              : null
          }
          extraSection={
            <PanelSection
              label="Faults per hour"
              iconClassName="text-cyan-400"
              accentClass="bg-cyan-400"
              isOpen={openDataSections.trend}
              onToggle={() =>
                setOpenDataSections((current) => ({ ...current, trend: !current.trend }))
              }
            >
              <Suspense fallback={<div className="h-[150px]" />}>
                <HistoricalTrendSection
                  historicalDate={historicalDate}
                  historicalHour={historicalHour}
                  historicalMinute={historicalMinute}
                  commitHistoricalHour={commitHistoricalHour}
                  historicalMapBaseParams={historicalMapBaseParams}
                  parliamentName={selectedParliamentData?.name || null}
                  isSnapshotPending={historicalMapQuery.isPending}
                  isSnapshotFetching={historicalMapQuery.isFetching}
                  affectedLanterns={historicalAffectedLanterns}
                  areaBars={historicalIssueAreaGeoJson.features.length}
                  snapshotMode={historicalMapQuery.data?.mode}
                  // The chart sums its rows' hourly counts, which cannot
                  // give "OFF and Lantern fault": with rows stacked it plots
                  // the fault / issue row alone.
                  rowTokens={historicalTrendTokens}
                  rowLabel={
                    historicalTrendTokens
                      .map((token) => STATE_FILTER_LABELS[token] || token)
                      .join(' + ') || null
                  }
                  groupName={selectedParliamentData ? selectedHistoricalGroup : null}
                />
              </Suspense>
            </PanelSection>
          }
        />
      )}

      {/* The lantern view's switch: inside an area only. */}
      {showsHistoricalLanternToggle && (
        <button
          type="button"
          onClick={() => setHistoricalLanternView((current) => !current)}
          aria-pressed={historicalLanternView}
          title={
            historicalLanternView
              ? 'Show the 3D fault bars again'
              : 'Show every lantern as it was at this hour, and filter them from the right panel'
          }
          className={`absolute left-1/2 top-[150px] z-30 -translate-x-1/2 rounded-full border px-3.5 py-1.5 text-[11px] font-black uppercase tracking-[0.08em] shadow-lg backdrop-blur-md transition active:scale-95 ${
            historicalLanternView
              ? 'border-amber-300/60 bg-amber-400 text-slate-950'
              : 'border-white/15 bg-slate-950/85 text-slate-100 hover:bg-slate-900'
          }`}
        >
          {historicalLanternView ? 'Show fault bars' : 'Show lanterns'}
        </button>
      )}

      {isIncidentMode && (
        <>
          <Suspense
            fallback={
              <MapPanelSkeleton
                side="left"
                title="Select Area"
                bottomInset={sidePanelBottomInset}
              />
            }
          >
            <IncidentNightNavigator
              date={incidentDate}
              hierarchy={incidentNight.hierarchy}
              filters={incidentNight.filters}
              onFilterChange={(nextFilters) => {
                startTransition(() => incidentNight.setFilters(nextFilters));
                clearIncidentMapHover();
              }}
              selection={incidentNight.selection}
              onSelectParliament={(parliament) => {
                startTransition(() => incidentNight.selectParliament(parliament));
                clearIncidentMapHover();
                if (!parliament) {
                  // The same default camera every mode switch lands on, and
                  // the one the live map's own deselect uses. fitToAllLanterns
                  // fits KL_DEFAULT_BOUNDS instead -- about z11.35 against
                  // z12.18 -- and it fits against the live padding, so with
                  // both side panels open it pulled back further still. That
                  // is why leaving an area here dropped the city to a speck
                  // while leaving one in Live did not.
                  resetToDefaultCamera(650);
                  return;
                }
                focusIncidentNight(
                  incidentNight.night.records.filter((record) => record.parliament === parliament),
                );
              }}
              onSelectGroup={(groupId) => {
                startTransition(() => incidentNight.selectGroup(groupId));
                clearIncidentMapHover();
                if (!groupId) return;
                focusIncidentNight(
                  incidentNight.night.records.filter(
                    (record) =>
                      record.group_id === groupId &&
                      record.parliament === incidentNight.selection.parliament,
                  ),
                );
              }}
              isLoading={incidentNight.isLoading}
              isOpen={showZonesPanel}
              onOpen={() => setShowZonesPanel(true)}
              onClose={() => setShowZonesPanel(false)}
              bottomInset={sidePanelBottomInset}
            />
          </Suspense>

          <IncidentNightSummaryPanel
            date={incidentDate}
            setDate={(date) => {
              setIncidentDate(date);
              incidentNight.reset();
            }}
            maxDate={formatMalaysiaDateInput(new Date())}
            lens={incidentNight.lens}
            onLensChange={(nextLens) => {
              if (nextLens === incidentNight.lens) return;
              startTransition(() => incidentNight.changeLens(nextLens));
              clearIncidentMapHover();
            }}
            summary={incidentNight.summary}
            typeTotals={incidentNight.typeTotals}
            stateTotals={incidentNight.stateTotals}
            filters={incidentNight.filters}
            onFilterChange={(nextFilters) => {
              startTransition(() => incidentNight.setFilters(nextFilters));
              clearIncidentMapHover();
            }}
            isFetching={incidentNight.isFetching}
            hasSelection={Boolean(incidentNight.selectedIncident)}
            isOpen={showContextPanel}
            onOpen={() => setShowContextPanel(true)}
            onClose={() => setShowContextPanel(false)}
            bottomInset={sidePanelBottomInset}
          />
        </>
      )}
    </>
  );
}
