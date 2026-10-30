/* eslint-disable react/prop-types */
import { memo } from 'react';
import { ChevronLeft, ChevronRight } from 'lucide-react';
import {
  HISTORICAL_RAIL_MINUTES,
  HISTORICAL_STEP_OPTIONS,
  getHistoricalMaxOffset,
  getHistoricalPositionAtOffset,
  getHistoricalRailOffset,
} from '../../features/map/historicalNight';

/*
|--------------------------------------------------------------------------
| Historical step navigation
|--------------------------------------------------------------------------
| Docked against the right edge of the map, immediately before the
| information panel, at the vertical middle -- next to the counts and the
| trend it moves, and within reach of the cursor without crossing the map.
|
| The interval it is set to is not only how far a press moves: it is also the
| grid the rail snaps a drag to. One control, so stepping and scrubbing can
| never reach positions the other cannot.
|--------------------------------------------------------------------------
*/

function HistoricalStepNav({
  historicalDate,
  historicalHour,
  historicalMinute,
  stepMinutes,
  onStepMinutesChange,
  onCommit,
  onPrefetch,
  className = '',
}) {
  const offset = getHistoricalRailOffset(historicalHour, historicalMinute);
  const maxOffset = getHistoricalMaxOffset(historicalDate, new Date());

  const move = (direction) => {
    const target = Math.max(
      0,
      Math.min(maxOffset, HISTORICAL_RAIL_MINUTES, offset + direction * stepMinutes),
    );
    if (target === offset) return;
    const { hour, minute } = getHistoricalPositionAtOffset(target);
    onCommit?.(hour, minute);
    onPrefetch?.(hour);
  };

  const atStart = offset <= 0;
  const atEnd = offset >= Math.min(maxOffset, HISTORICAL_RAIL_MINUTES);

  const button =
    'flex h-9 w-full items-center justify-center gap-1 rounded-lg border border-slate-200 bg-white/90 text-[10px] font-black uppercase tracking-wide text-slate-700 transition hover:bg-slate-100 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40 dark:border-white/10 dark:bg-white/[0.06] dark:text-slate-200 dark:hover:bg-white/[0.12]';

  return (
    <div
      role="group"
      aria-label="Historical time navigation"
      className={`w-[104px] rounded-2xl border border-slate-200 bg-white/95 p-2 shadow-xl backdrop-blur dark:border-white/10 dark:bg-slate-950/90 ${className}`}
    >
      <button
        type="button"
        onClick={() => move(-1)}
        disabled={atStart}
        title={`Back ${stepMinutes} minutes`}
        className={button}
      >
        <ChevronLeft className="h-3.5 w-3.5" />
        Prev
      </button>

      <button
        type="button"
        onClick={() => move(1)}
        disabled={atEnd}
        title={`Forward ${stepMinutes} minutes`}
        className={`${button} mt-1.5`}
      >
        Next
        <ChevronRight className="h-3.5 w-3.5" />
      </button>

      <div className="mt-2 border-t border-slate-200 pt-2 dark:border-white/10">
        <div className="mb-1 text-center text-[8px] font-black uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
          Step
        </div>
        {/* Stacked rather than a horizontal segmented control: at this width
            three horizontal segments cannot hold a legible label. */}
        <div className="space-y-1">
          {HISTORICAL_STEP_OPTIONS.map((option) => {
            const isOn = stepMinutes === option.minutes;
            return (
              <button
                key={option.minutes}
                type="button"
                aria-pressed={isOn}
                onClick={() => onStepMinutesChange?.(option.minutes)}
                title={`Move ${option.label} per step`}
                className={`h-7 w-full rounded-lg text-[10px] font-black uppercase tracking-wide transition ${
                  isOn
                    ? 'bg-sky-500 text-white shadow-[inset_0_0_0_1px_rgba(56,189,248,0.45)] dark:bg-sky-400/25 dark:text-sky-100'
                    : 'text-slate-500 hover:bg-slate-100 hover:text-slate-900 dark:text-slate-400 dark:hover:bg-white/10 dark:hover:text-white'
                }`}
              >
                {option.label}
              </button>
            );
          })}
        </div>
      </div>
    </div>
  );
}

export default memo(HistoricalStepNav);
