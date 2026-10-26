/* eslint-disable react/prop-types */
import { EMPTY_ARRAY } from '../mapViewSettings';
import LanternDetailsDrawer from '../../../components/map/LanternDetailsDrawer';
import { Suspense } from 'react';

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function MapDrawers({
  IncidentNightDetailsPanel,
  bottomDrawerOffset,
  focusIncidentNight,
  historicalDrawerContext,
  incidentDate,
  incidentNight,
  isHistoricalMode,
  isIncidentMode,
  isLanternDetailExpanded,
  lanternDetailsHelpers,
  mapTimelineMode,
  selectedHistoricalLantern,
  selectedNode,
  selectedNodeHistory,
  selectedNodeHistoryError,
  selectedNodeHistoryLoading,
  selectedNodeIsSelmos,
  selectedNodeProfile,
  selectedNodeProfileError,
  selectedNodeWithRuleState,
  setIsLanternDetailExpanded,
  setSelectedHistoricalLantern,
  setSelectedNode,
  showContextPanel,
  showZonesPanel,
}) {
  return (
    <>
      {/* ---------------------------------------------------------------
          BOTTOM = WHEN. The temporal scope for whichever mode has one.
          --------------------------------------------------------------- */}
      {/* ---------------------------------------------------------------
          BOTTOM = the selected object. No mode has a bottom control bar now:
          each one's WHEN lives in its right-hand panel, under that panel's
          filters, so the bottom of the map is reserved for the thing the
          operator selected.
          --------------------------------------------------------------- */}
      {mapTimelineMode === 'live' && selectedNode && (
        <LanternDetailsDrawer
          selectedNode={selectedNodeWithRuleState}
          selectedNodeProfile={selectedNodeProfile}
          selectedNodeProfileError={selectedNodeProfileError}
          selectedNodeHistory={selectedNodeHistory}
          selectedNodeHistoryLoading={selectedNodeHistoryLoading}
          selectedNodeHistoryError={selectedNodeHistoryError}
          isSelmosNode={selectedNodeIsSelmos}
          isExpanded={isLanternDetailExpanded}
          leftPanelOpen={showZonesPanel}
          rightPanelOpen={showContextPanel}
          bottomOffset={bottomDrawerOffset}
          helpers={lanternDetailsHelpers}
          onClose={() => {
            setSelectedNode(null);
            setIsLanternDetailExpanded(false);
          }}
        />
      )}

      {isHistoricalMode && selectedHistoricalLantern && (
        <LanternDetailsDrawer
          selectedNode={selectedHistoricalLantern}
          selectedNodeProfile={null}
          selectedNodeProfileError={null}
          selectedNodeHistory={EMPTY_ARRAY}
          historyContext={historicalDrawerContext}
          isExpanded={isLanternDetailExpanded}
          leftPanelOpen={showZonesPanel}
          rightPanelOpen={showContextPanel}
          bottomOffset={bottomDrawerOffset}
          helpers={lanternDetailsHelpers}
          onClose={() => {
            setSelectedHistoricalLantern(null);
            setIsLanternDetailExpanded(false);
          }}
        />
      )}

      {isIncidentMode && incidentNight.selectedIncident && (
        <Suspense fallback={null}>
          <IncidentNightDetailsPanel
            incident={incidentNight.selectedIncident}
            date={incidentDate}
            onClose={() => incidentNight.setSelectedId(null)}
            onFocusIncident={(incident) => focusIncidentNight([incident])}
            leftPanelOpen={showZonesPanel}
            rightPanelOpen={showContextPanel}
            bottomOffset={bottomDrawerOffset}
          />
        </Suspense>
      )}
    </>
  );
}
