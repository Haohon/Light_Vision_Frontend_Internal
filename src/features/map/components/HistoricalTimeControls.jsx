/* eslint-disable react/prop-types */
import HistoricalStepNav from '../../../components/map/HistoricalStepNav';
import HistoricalTimelineRail from '../../../components/map/HistoricalTimelineRail';
import { MAP_BOTTOM_GUTTER, mapPanelInsetClass } from '../../../components/map/mapPanelLayout';

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function HistoricalTimeControls({
  commitHistoricalPosition,
  historicalDate,
  historicalHour,
  historicalMapQuery,
  historicalMinute,
  historicalStepMinutes,
  isHistoricalMode,
  prefetchHistoricalHours,
  scrubHistoricalPosition,
  setHistoricalStepMinutes,
  showContextPanel,
  showZonesPanel,
}) {
  return (
    <>
      {/* ---------------------------------------------------------------
          HISTORICAL = the WHEN controls. The rail spans the bottom of the map
          and the stepper docks against the right edge, immediately before the
          information panel, so the timeline never competes with the left-hand
          geography or the right-hand counts for space.
          --------------------------------------------------------------- */}
      {isHistoricalMode && (
        <>
          <div
            className={`pointer-events-none absolute z-20 ${mapPanelInsetClass(showZonesPanel, showContextPanel)}`}
            style={{ bottom: MAP_BOTTOM_GUTTER }}
            data-map-bottom-bar="open"
          >
            <div className="pointer-events-auto">
              <HistoricalTimelineRail
                historicalDate={historicalDate}
                historicalHour={historicalHour}
                historicalMinute={historicalMinute}
                stepMinutes={historicalStepMinutes}
                onCommit={commitHistoricalPosition}
                onScrub={scrubHistoricalPosition}
                onPrefetch={prefetchHistoricalHours}
                isFetching={historicalMapQuery.isFetching}
              />
            </div>
          </div>

          <div
            className={`pointer-events-none absolute top-1/2 z-20 -translate-y-1/2 ${
              showContextPanel
                ? 'lg:right-[316px] xl:right-[328px] right-3 sm:right-4'
                : 'lg:right-[68px] xl:right-[72px] right-3 sm:right-4'
            }`}
          >
            <div className="pointer-events-auto">
              <HistoricalStepNav
                historicalDate={historicalDate}
                historicalHour={historicalHour}
                historicalMinute={historicalMinute}
                stepMinutes={historicalStepMinutes}
                onStepMinutesChange={setHistoricalStepMinutes}
                onCommit={commitHistoricalPosition}
                onPrefetch={prefetchHistoricalHours}
              />
            </div>
          </div>
        </>
      )}
    </>
  );
}
