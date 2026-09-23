/* eslint-disable react/prop-types */
import { memo } from 'react';
import { TEXT_MUTED, TEXT_STRONG, WELL } from './mapPanelStyles';
import { PanelHeading } from './MapPanelPrimitives';
import {
  HISTORICAL_HEARTBEAT_HINT,
  HISTORICAL_HEARTBEAT_LABEL,
  formatHistoricalStamp,
  isWithinOperationalWindow,
} from '../../features/map/historicalNight';

/*
|--------------------------------------------------------------------------
| Historical snapshot readout
|--------------------------------------------------------------------------
| What the map is currently showing, in words, beside the filters that scope
| it. The controls that MOVE the review no longer live here: the date sits
| under the mode bar, the rail spans the bottom of the map and the stepper
| docks against the right edge (see HistoricalDateBar, HistoricalTimelineRail
| and HistoricalStepNav). This panel answers "what am I looking at", which is
| the question the rest of the panel is already about.
|--------------------------------------------------------------------------
*/

function HistoricalTimeControls({
  historicalDate,
  historicalHour,
  historicalMinute,
  isPending,
  isFetching,
  affectedLanterns,
  areaBars,
  detectedOnTrend,
  mode,
  selectedFaultType,
}) {
  const stamp = formatHistoricalStamp(historicalDate, historicalHour, historicalMinute || 0);
  const inLitWindow = isWithinOperationalWindow(historicalHour, historicalMinute || 0);

  return (
    <section
      role="group"
      aria-label="Historical snapshot"
      className="border-t border-slate-200 pt-3 dark:border-white/10"
    >
      <PanelHeading
        action={(
          <span
            aria-live="polite"
            className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-black tabular-nums text-sky-700 dark:text-sky-200"
          >
            {stamp}
          </span>
        )}
      >
        Reviewing
      </PanelHeading>

      <div className={`mt-2 px-2.5 py-2 ${WELL}`}>
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-sky-700 dark:text-sky-300">
          Rule Engine V2 · {selectedFaultType ? selectedFaultType.replace(/_/g, ' ') : (mode || 'History')}
          {isFetching && !isPending ? ' · Updating' : ''}
        </div>
        <div className={`mt-0.5 text-[10px] font-medium leading-tight ${TEXT_MUTED}`}>
          {isPending
            ? 'Loading…'
            : selectedFaultType
              ? `${Number(areaBars || 0).toLocaleString()} areas on the map`
              : 'Base view · pick a fault type above to show 3D bars'}
        </div>
        <div className={`mt-1 text-[10px] font-bold leading-tight ${TEXT_MUTED}`}>
          {inLitWindow
            ? 'Inside the 18:00–07:00 lit window'
            : 'Daytime hour · lanterns are not expected to be lit'}
        </div>
      </div>

      {/* The map and trend both use the persisted V2 classification. */}
      <dl className="mt-2">
        <div className={`px-2 py-1.5 ${WELL}`} title={HISTORICAL_HEARTBEAT_HINT}>
          <dt className="text-[9px] font-black uppercase leading-tight tracking-[0.1em] text-sky-700 dark:text-sky-300">
            {HISTORICAL_HEARTBEAT_LABEL}
          </dt>
          <dd className={`mt-0.5 text-base font-black tabular-nums leading-none ${TEXT_STRONG}`}>
            {isPending ? '—' : Number(affectedLanterns || 0).toLocaleString()}
          </dd>
          <dd className={`mt-0.5 text-[9px] font-medium leading-tight ${TEXT_MUTED}`}>
            {detectedOnTrend !== null
              && detectedOnTrend !== undefined
              && Number(detectedOnTrend) !== Number(affectedLanterns || 0)
              ? `On the map · trend says ${Number(detectedOnTrend).toLocaleString()}`
              : 'V2 heartbeat-classified issues in this hour'}
          </dd>
        </div>
      </dl>

      <p className={`mt-1.5 text-[9px] font-medium leading-snug ${TEXT_MUTED}`}>
        This number comes from the persisted Streetlight Rule Engine V2
        classification. Raw heartbeat voltage or status fields are evidence,
        not a fault category by themselves.
      </p>
    </section>
  );
}

export default memo(HistoricalTimeControls);
