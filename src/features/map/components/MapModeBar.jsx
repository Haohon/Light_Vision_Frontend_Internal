/* eslint-disable react/prop-types */
import { HISTORICAL_DEFAULT_STEP_MINUTES } from '../historicalNight';
import HistoricalDateBar from '../../../components/map/HistoricalDateBar';
import { mapPanelInsetClass } from '../../../components/map/mapPanelLayout';

const INCIDENT_NIGHT_SPAN = Object.freeze({ from: '19:00', to: '07:00' });

// Moved verbatim out of MapView.jsx; every prop is a MapView value of the same name.
export default function MapModeBar({
  alignHistoricalTimeToNow,
  carryHistoricalIntoLive,
  carryLiveIntoHistorical,
  historicalDate,
  incidentDate,
  incidentNight,
  isHistoricalMode,
  isIncidentMode,
  mapTimelineMode,
  parkForIncidents,
  resetToDefaultCamera,
  restoreFromIncidents,
  selectHistoricalDate,
  selectIncidentDate,
  setHistoricalStepMinutes,
  setIsLanternDetailExpanded,
  setMapTimelineMode,
  setParliamentVisualTarget,
  setSelectedAffectedRoad,
  setSelectedGroup,
  setSelectedNode,
  setSelectedParliament,
  showContextPanel,
  showZonesPanel,
  syncHistoricalViewport,
  warmTimelineMode,
}) {
  return (
    <>
      {/* ---------------------------------------------------------------
          TOP = mode bar. Identical in all three modes.
          --------------------------------------------------------------- */}
      <div
        className={`pointer-events-none absolute top-3 z-20 flex justify-center text-white ${mapPanelInsetClass(showZonesPanel, showContextPanel)}`}
      >
        {/*
            A centred column, not just a shrink-wrapped box.

            `w-auto` sizes this to its WIDEST child, which in Historical is the
            date bar. The mode bar is an inline-flex with no alignment of its
            own, so it sat against the left edge of that wider box while the
            date bar centred itself -- two different centre axes, which is what
            read as the date being off-centre. items-center puts both on the
            same one whatever their widths.
        */}
        <div className="pointer-events-auto flex min-w-0 w-auto flex-col items-center">
          <div className="inline-flex h-10 shrink-0 rounded-xl border border-slate-700 bg-slate-900 p-1">
            {[
              ['live', 'Live'],
              ['history', 'Historical'],
              ['incidents', 'Incidents'],
            ].map(([key, label]) => (
              <button
                key={key}
                type="button"
                onPointerEnter={() => warmTimelineMode(key)}
                onFocus={() => warmTimelineMode(key)}
                onClick={() => {
                  if (mapTimelineMode !== key) {
                    // Live -> Historical while Live is looking at lanterns (a
                    // lantern open, an area open, or zoomed in to the poles)
                    // keeps the place: same camera, same area with its
                    // lanterns, same lantern (liveHistoricalCarry.js, user
                    // 27 Nov 2026). Historical -> Live keeps it the same way
                    // (user, 30 Nov 2026: the lanterns must not disappear).
                    // Run before the mode changes: each reads the selection
                    // and camera of the mode being left.
                    //
                    // Through Incidents the place is parked on the way in and
                    // brought back on the way out, to Live or Historical
                    // (user, 3 Dec 2026: the lantern must not disappear).
                    if (key === 'incidents') parkForIncidents?.();
                    const keepsPlace =
                      (key === 'history' &&
                        mapTimelineMode === 'live' &&
                        Boolean(carryLiveIntoHistorical?.())) ||
                      (key === 'live' &&
                        mapTimelineMode === 'history' &&
                        Boolean(carryHistoricalIntoLive?.())) ||
                      (key !== 'incidents' &&
                        mapTimelineMode === 'incidents' &&
                        Boolean(restoreFromIncidents?.(key)));
                    setSelectedNode(null);
                    setIsLanternDetailExpanded(false);
                    if (key === 'incidents') incidentNight.reset();
                    setMapTimelineMode(key);
                    setParliamentVisualTarget(null);
                    if (!keepsPlace) setSelectedParliament(null);
                    setSelectedGroup(null);
                    setSelectedAffectedRoad(null);
                    /*
                     * Every other mode switch lands on the same default
                     * full-map camera: getFullMapCameraOptions, the KL outline
                     * fitted to the open panels, which first load jumps to and
                     * resetSelection returns to. Live,
                     * Historical and Incidents are three views of one city, so
                     * switching between them must not move the ground -- and a
                     * kept place does not move it at all.
                     *
                     * Two earlier attempts got this wrong and are worth not
                     * repeating. fitToAllLanterns fits the KL_DEFAULT_BOUNDS
                     * box, which reaches well past the city on every side --
                     * whichever modes used it opened visibly wider than the
                     * others. Fitting the incident records instead was worse:
                     * two of 4,470 carry (0, 0), so the bounds ran from null
                     * island to Kuala Lumpur and the camera pulled back to the
                     * whole globe.
                     */
                    if (!keepsPlace) resetToDefaultCamera(750);
                    if (key === 'history' || key === 'incidents') {
                      syncHistoricalViewport();
                    }
                    // Hourly steps on entry: the granularity the snapshot
                    // itself has, so a press always changes the map. Until the
                    // operator picks a time, the hour under way (21:15 opens
                    // 21:00-22:00, user 27 Nov 2026).
                    if (key === 'history') {
                      setHistoricalStepMinutes(HISTORICAL_DEFAULT_STEP_MINUTES);
                      alignHistoricalTimeToNow?.();
                    }
                  }
                }}
                // Active mode carries the same amber the header's active nav
                // item uses, so "where am I" reads the same in both bars.
                className={`rounded-lg px-4 text-[10px] font-black uppercase tracking-wide transition-all duration-200 ${
                  mapTimelineMode === key
                    ? 'bg-amber-400 text-slate-950 shadow-[0_0_18px_rgba(251,191,36,0.32)]'
                    : 'text-slate-300 hover:bg-white/10 hover:text-white'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Directly below the Historical tab, as the date is the first
              choice made in this mode. */}
          {isHistoricalMode && (
            <div className="mt-2">
              <HistoricalDateBar
                historicalDate={historicalDate}
                onSelectDate={selectHistoricalDate}
              />
            </div>
          )}
          {/* The Incidents tab picks its operation night the same way and in
              the same place (user, 3 Dec 2026), not in the right panel. */}
          {isIncidentMode && (
            <div className="mt-2">
              <HistoricalDateBar
                historicalDate={incidentDate}
                onSelectDate={selectIncidentDate}
                span={INCIDENT_NIGHT_SPAN}
              />
            </div>
          )}
        </div>
      </div>
    </>
  );
}
