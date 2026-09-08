/* eslint-disable react/prop-types */
import { memo, useEffect, useMemo, useState } from 'react';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import {
  HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES,
  HISTORICAL_STEP_OPTIONS,
  buildHistoricalTimeSteps,
  findHistoricalStepIndex,
  formatMalaysiaDateInput,
  getHistoricalMaxStepIndex,
} from '../../features/map/historicalNight';
import { PanelHeading, SegmentedControl } from './MapPanelPrimitives';
import { PANEL_BUTTON, TEXT_MUTED, TEXT_STRONG, WELL } from './mapPanelStyles';

// The WHEN control for the historical map. It lives in the right-hand panel
// under Perspective, and it is deliberately step-only: the track is a readout,
// never a drag target, so a snapshot is never fetched mid-scrub.

function HistoricalTimeControls({
  historicalDate,
  setHistoricalDate,
  historicalHour,
  commitHistoricalHour,
  prefetchHistoricalHours,
  isPending,
  isFetching,
  affectedLanterns,
  areaBars,
  mode,
  selectedFaultType,
}) {
  const [gapMinutes, setGapMinutes] = useState(60);
  const todayDateStr = formatMalaysiaDateInput(new Date());

  const steps = useMemo(
    () => buildHistoricalTimeSteps(historicalDate, gapMinutes),
    [historicalDate, gapMinutes]
  );

  const maxIndex = useMemo(
    () => (historicalDate === todayDateStr
      ? getHistoricalMaxStepIndex(steps, new Date())
      : steps.length - 1),
    [historicalDate, steps, todayDateStr]
  );

  const [index, setIndex] = useState(() => findHistoricalStepIndex(steps, historicalHour));

  // Follow the committed hour (a trend-chart click also moves it) and re-seat
  // the index whenever the gap changes the position list underneath it.
  useEffect(() => {
    setIndex(Math.min(findHistoricalStepIndex(steps, historicalHour), maxIndex));
  }, [historicalHour, maxIndex, steps]);

  // A future hour can only be selected by changing the date to today.
  useEffect(() => {
    const currentIndex = findHistoricalStepIndex(steps, historicalHour);
    if (currentIndex > maxIndex && steps[maxIndex]) {
      commitHistoricalHour(steps[maxIndex].snapshotHour);
    }
  }, [commitHistoricalHour, historicalHour, maxIndex, steps]);

  const clampedIndex = Math.max(0, Math.min(maxIndex, index));
  const activeStep = steps[clampedIndex] || steps[0];
  const progress = maxIndex > 0 ? (clampedIndex / maxIndex) * 100 : 0;

  // A coarse gap has no position for every hour, and the hour can also be set
  // from outside (a click on the trend chart). When the cursor's position does
  // not resolve to the committed hour, the readout follows the hour that is
  // actually on the map rather than the snapped cursor.
  const isCursorOnCommittedHour = Number(activeStep?.snapshotHour) === Number(historicalHour);
  const displayLabel = isCursorOnCommittedHour
    ? activeStep?.label
    : `${String(historicalHour).padStart(2, '0')}:00`;

  const goToIndex = (nextIndex) => {
    const target = Math.max(0, Math.min(maxIndex, nextIndex));
    const step = steps[target];
    if (!step) return;
    setIndex(target);
    commitHistoricalHour(step.snapshotHour);
    prefetchHistoricalHours?.(step.snapshotHour);
  };

  // 30-minute stepping moves the cursor, but the map snapshot is an hourly
  // bucket on the API side, so say which hour the position resolved to.
  const showsSubHourNote = gapMinutes < HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES
    && isCursorOnCommittedHour
    && Number(activeStep?.minute) !== 0;

  // Changing the gap re-seats the cursor on a different position list, so
  // commit whatever hour it lands on and keep readout and map in step.
  const changeGap = (minutes) => {
    if (minutes === gapMinutes) return;
    const nextSteps = buildHistoricalTimeSteps(historicalDate, minutes);
    const nextMax = historicalDate === todayDateStr
      ? getHistoricalMaxStepIndex(nextSteps, new Date())
      : nextSteps.length - 1;
    const nextIndex = Math.min(findHistoricalStepIndex(nextSteps, historicalHour), nextMax);
    setGapMinutes(minutes);
    setIndex(nextIndex);
    const step = nextSteps[nextIndex];
    if (step && step.snapshotHour !== historicalHour) {
      commitHistoricalHour(step.snapshotHour);
      prefetchHistoricalHours?.(step.snapshotHour);
    }
  };

  return (
    <section
      role="group"
      aria-label="Historical time"
      className="border-t border-slate-200 pt-3 dark:border-white/10"
    >
      <PanelHeading
        action={(
          <span
            aria-live="polite"
            className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[11px] font-black tabular-nums text-sky-700 dark:text-sky-200"
          >
            {displayLabel || '--:--'}
          </span>
        )}
      >
        Historical time
      </PanelHeading>

      <label className={`relative mt-2 block h-12 px-2.5 pt-[19px] ${WELL}`}>
        <span className={`pointer-events-none absolute left-2.5 top-2 flex items-center gap-1 text-[9px] font-black uppercase tracking-[0.16em] ${TEXT_MUTED}`}>
          <CalendarDays className="h-2.5 w-2.5" />
          Date
        </span>
        <input
          type="date"
          value={historicalDate}
          max={todayDateStr}
          onChange={(event) => {
            const nextDate = event.target.value;
            if (nextDate && nextDate <= todayDateStr) setHistoricalDate(nextDate);
          }}
          className={`h-5 w-full bg-transparent text-[12px] font-black [color-scheme:light] outline-none dark:[color-scheme:dark] ${TEXT_STRONG}`}
        />
      </label>

      <div className="mt-2">
        <PanelHeading>Step gap</PanelHeading>
        <SegmentedControl
          className="mt-1.5"
          ariaLabel="Step gap"
          value={gapMinutes}
          onChange={changeGap}
          options={HISTORICAL_STEP_OPTIONS.map((option) => ({
            value: option.minutes,
            label: option.label,
            title: `Move ${option.label} per step`,
          }))}
        />
      </div>

      <div className="mt-2.5 flex items-center gap-2">
        <button
          type="button"
          onClick={() => goToIndex(clampedIndex - 1)}
          disabled={clampedIndex <= 0}
          aria-label="Previous time step"
          className={`${PANEL_BUTTON} h-8 w-8 shrink-0 px-0`}
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {/* Readout, not a control: stepping is the only way to move. */}
        <div className="relative h-5 min-w-0 flex-1" role="presentation">
          <div className="absolute inset-x-0 top-2 h-1 rounded-full bg-slate-200 dark:bg-white/10" />
          <div
            className="absolute left-0 top-2 h-1 rounded-full bg-sky-400"
            style={{ width: `${progress}%` }}
          />
          <span
            className="absolute top-0 h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-sky-500 shadow-[0_0_10px_rgba(56,189,248,0.6)] dark:border-sky-200 dark:bg-sky-400"
            style={{ left: `${progress}%` }}
          />
        </div>

        <button
          type="button"
          onClick={() => goToIndex(clampedIndex + 1)}
          disabled={clampedIndex >= maxIndex}
          aria-label="Next time step"
          className={`${PANEL_BUTTON} h-8 w-8 shrink-0 px-0`}
        >
          <ChevronRight className="h-4 w-4" />
        </button>
      </div>

      <div className={`mt-1 flex justify-between px-10 text-[9px] font-bold tabular-nums ${TEXT_MUTED}`}>
        <span>{steps[0]?.label}</span>
        <span>{steps[maxIndex]?.label}</span>
      </div>

      {showsSubHourNote && (
        <p className="mt-2 rounded-xl border border-sky-400/25 bg-sky-500/10 px-2.5 py-1.5 text-[11px] font-medium text-sky-700 dark:text-sky-300">
          Map snapshot is the {String(activeStep.snapshotHour).padStart(2, '0')}:00 hour — stored telemetry is bucketed hourly.
        </p>
      )}

      <div className={`mt-2 px-2.5 py-2 ${WELL}`}>
        <div className="text-[10px] font-black uppercase tracking-[0.14em] text-sky-700 dark:text-sky-300">
          Rule Engine V2 · {selectedFaultType ? selectedFaultType.replace(/_/g, ' ') : (mode || 'History')}
          {isFetching && !isPending ? ' · Updating' : ''}
        </div>
        <div className={`mt-0.5 text-[13px] font-black leading-tight ${TEXT_STRONG}`}>
          {isPending
            ? 'Loading…'
            : selectedFaultType
              ? `${Number(affectedLanterns || 0).toLocaleString()} lanterns`
              : 'Base view (no filter)'}
        </div>
        {!isPending && (
          <div className={`mt-0.5 text-[10px] font-medium leading-tight ${TEXT_MUTED}`}>
            {selectedFaultType
              ? `${Number(areaBars || 0).toLocaleString()} areas · faults active at this hour`
              : 'Pick a fault type above to show 3D bars'}
          </div>
        )}
      </div>
    </section>
  );
}

export default memo(HistoricalTimeControls);
