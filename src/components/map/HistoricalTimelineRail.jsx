/* eslint-disable react/prop-types */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Loader2 } from 'lucide-react';
import {
  HISTORICAL_OPERATIONAL_WINDOW_MINUTES,
  HISTORICAL_RAIL_MINUTES,
  HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES,
  HISTORICAL_TICK_MAJOR_MINUTES,
  HISTORICAL_TICK_MID_MINUTES,
  HISTORICAL_TICK_MINOR_MINUTES,
  formatHistoricalDateLabel,
  formatHistoricalOffsetLabel,
  formatHistoricalStamp,
  getHistoricalMaxOffset,
  getHistoricalPositionAtOffset,
  getHistoricalRailOffset,
  resolveHistoricalCalendarDate,
  shiftIsoDate,
} from '../../features/map/historicalNight';

/*
|--------------------------------------------------------------------------
| Historical timeline rail
|--------------------------------------------------------------------------
| One operational day, laid out left to right in real time: 18:00 of the
| selected date through 18:00 the next. The night therefore sits contiguously
| in the left two thirds instead of being split across both ends of the rail,
| which is the whole reason the day is cut at 18:00 rather than at midnight.
|
| Three things are drawn on top of the track, in the order an operator needs
| them: which stretch is the lit window, where the calendar date changes, and
| where the cursor is. Everything past "now" is drawn as unavailable rather
| than hidden, so a partly-elapsed day reads as partly elapsed.
|
| A drag never fetches. The cursor follows the pointer locally and commits on
| release, so scrubbing across six hours is one request rather than six.
|--------------------------------------------------------------------------
*/

const MIDNIGHT_OFFSET = HISTORICAL_OPERATIONAL_WINDOW_MINUTES - 7 * 60;

const percent = (offsetMinutes) => (offsetMinutes / HISTORICAL_RAIL_MINUTES) * 100;

// Majors carry a label; the mid and minor marks are unlabelled and shorter, so
// the eye can count quarter hours without the rail turning into text.
const TICKS = Object.freeze(
  Array.from(
    { length: HISTORICAL_RAIL_MINUTES / HISTORICAL_TICK_MINOR_MINUTES + 1 },
    (_, index) => {
      const offsetMinutes = index * HISTORICAL_TICK_MINOR_MINUTES;
      const isMajor = offsetMinutes % HISTORICAL_TICK_MAJOR_MINUTES === 0;
      const isMid = !isMajor && offsetMinutes % HISTORICAL_TICK_MID_MINUTES === 0;
      return {
        offsetMinutes,
        isMajor,
        isMid,
        label: isMajor ? formatHistoricalOffsetLabel(offsetMinutes) : null,
      };
    }
  )
);

function HistoricalTimelineRail({
  historicalDate,
  historicalHour,
  historicalMinute,
  stepMinutes,
  onCommit,
  onPrefetch,
  isFetching,
  className = '',
}) {
  const trackRef = useRef(null);
  // Non-null only while scrubbing. Keeping the drag position out of the
  // committed state is what lets the map stay on the last committed hour
  // instead of thrashing through every hour the pointer crosses.
  const [dragOffset, setDragOffset] = useState(null);

  const committedOffset = getHistoricalRailOffset(historicalHour, historicalMinute);
  const maxOffset = useMemo(
    () => getHistoricalMaxOffset(historicalDate, new Date()),
    [historicalDate]
  );

  const cursorOffset = dragOffset ?? committedOffset;
  const cursorPosition = getHistoricalPositionAtOffset(cursorOffset);
  const nextDayLabel = formatHistoricalDateLabel(shiftIsoDate(historicalDate, 1));

  const offsetFromEvent = useCallback((event) => {
    const track = trackRef.current;
    if (!track) return null;
    const rect = track.getBoundingClientRect();
    if (!rect.width) return null;
    const ratio = Math.max(0, Math.min(1, (event.clientX - rect.left) / rect.width));
    const raw = ratio * HISTORICAL_RAIL_MINUTES;
    // The navigation interval is also the rail's grid, so dragging and
    // stepping can never land the cursor on positions the other cannot reach.
    const snapped = Math.round(raw / stepMinutes) * stepMinutes;
    return Math.max(0, Math.min(maxOffset, snapped));
  }, [maxOffset, stepMinutes]);

  const commitOffset = useCallback((offsetMinutes) => {
    const { hour, minute } = getHistoricalPositionAtOffset(offsetMinutes);
    onCommit?.(hour, minute);
    onPrefetch?.(hour);
  }, [onCommit, onPrefetch]);

  const handlePointerDown = (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const offset = offsetFromEvent(event);
    if (offset === null) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragOffset(offset);
  };

  const handlePointerMove = (event) => {
    if (dragOffset === null) return;
    const offset = offsetFromEvent(event);
    if (offset !== null) setDragOffset(offset);
  };

  const endDrag = (event) => {
    if (dragOffset === null) return;
    const offset = offsetFromEvent(event) ?? dragOffset;
    setDragOffset(null);
    commitOffset(offset);
  };

  // Arrow keys move by the same interval as prev/next, so the keyboard path is
  // the same walk rather than a second, finer one.
  const handleKeyDown = (event) => {
    const deltas = {
      ArrowLeft: -stepMinutes,
      ArrowRight: stepMinutes,
      ArrowDown: -stepMinutes,
      ArrowUp: stepMinutes,
      PageDown: -HISTORICAL_TICK_MAJOR_MINUTES,
      PageUp: HISTORICAL_TICK_MAJOR_MINUTES,
      Home: -HISTORICAL_RAIL_MINUTES,
      End: HISTORICAL_RAIL_MINUTES,
    };
    const delta = deltas[event.key];
    if (delta === undefined) return;
    event.preventDefault();
    commitOffset(Math.max(0, Math.min(maxOffset, committedOffset + delta)));
  };

  // A scrub that runs off the edge of the window still has to end.
  useEffect(() => {
    if (dragOffset === null) return undefined;
    const cancel = () => setDragOffset(null);
    window.addEventListener('pointercancel', cancel);
    return () => window.removeEventListener('pointercancel', cancel);
  }, [dragOffset]);

  // 15- and 30-minute positions move the cursor, but the snapshot behind them
  // is an hourly bucket on the API side, so the rail says which hour it is.
  const showsBucketNote = cursorPosition.minute !== 0
    && stepMinutes < HISTORICAL_SNAPSHOT_GRANULARITY_MINUTES;

  return (
    <div className={`rounded-2xl border border-slate-200 bg-white/95 px-3 py-2.5 shadow-xl backdrop-blur dark:border-white/10 dark:bg-slate-950/90 ${className}`}>
      <div className="mb-2 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <div className="flex min-w-0 items-center gap-2">
          <Clock3 className="h-3.5 w-3.5 shrink-0 text-sky-500 dark:text-sky-400" />
          <span
            aria-live="polite"
            className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2 py-0.5 text-[12px] font-black tabular-nums text-sky-700 dark:text-sky-200"
          >
            {formatHistoricalStamp(historicalDate, cursorPosition.hour, cursorPosition.minute)}
          </span>
          {isFetching && (
            <Loader2 className="h-3 w-3 shrink-0 animate-spin text-slate-400" aria-label="Loading snapshot" />
          )}
          {showsBucketNote && (
            <span className="truncate text-[10px] font-bold text-slate-500 dark:text-slate-400">
              snapshot = {String(cursorPosition.hour).padStart(2, '0')}:00 hour
            </span>
          )}
        </div>

        <div className="flex items-center gap-3 text-[9px] font-black uppercase tracking-[0.12em] text-slate-500 dark:text-slate-400">
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-sky-500/45" />
            Lit window 18:00–07:00
          </span>
          <span className="flex items-center gap-1.5">
            <span className="h-2 w-3 rounded-sm bg-slate-400/25" />
            Daytime 07:00–18:00
          </span>
        </div>
      </div>

      <div
        ref={trackRef}
        role="slider"
        tabIndex={0}
        aria-label="Historical timeline"
        aria-valuemin={0}
        aria-valuemax={HISTORICAL_RAIL_MINUTES}
        aria-valuenow={committedOffset}
        aria-valuetext={formatHistoricalStamp(historicalDate, cursorPosition.hour, cursorPosition.minute)}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onKeyDown={handleKeyDown}
        className="relative h-9 cursor-pointer touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
      >
        {/* Daytime tail: present and interactive, just not emphasised. */}
        <div className="absolute inset-x-0 top-3 h-3 overflow-hidden rounded-full bg-slate-300/40 dark:bg-white/[0.07]">
          {/* The lit window, which is what the review is normally about. */}
          <div
            className="absolute inset-y-0 left-0 bg-sky-500/30 dark:bg-sky-400/25"
            style={{ width: `${percent(HISTORICAL_OPERATIONAL_WINDOW_MINUTES)}%` }}
          />
          {/* Everything after "now" has no snapshot to show. */}
          {maxOffset < HISTORICAL_RAIL_MINUTES && (
            <div
              className="absolute inset-y-0 right-0 bg-[repeating-linear-gradient(135deg,rgba(100,116,139,0.35)_0_4px,transparent_4px_8px)]"
              style={{ width: `${100 - percent(maxOffset)}%` }}
            />
          )}
          <div
            className="absolute inset-y-0 left-0 bg-sky-500/70 dark:bg-sky-400/60"
            style={{ width: `${percent(cursorOffset)}%` }}
          />
        </div>

        {/* Ticks: 15m minor, 30m mid, 1h major with a label. */}
        {TICKS.map((tick) => (
          <span
            key={tick.offsetMinutes}
            aria-hidden="true"
            className={`absolute -translate-x-1/2 rounded-full ${tick.isMajor
              ? 'top-[7px] h-[5px] w-px bg-slate-500/70 dark:bg-white/45'
              : tick.isMid
                ? 'top-[8px] h-[3px] w-px bg-slate-500/50 dark:bg-white/30'
                : 'top-[9px] h-[2px] w-px bg-slate-500/30 dark:bg-white/20'}`}
            style={{ left: `${percent(tick.offsetMinutes)}%` }}
          />
        ))}

        {/* The date transition, called out because the cycle crosses into the
            next calendar day and a bare "02:00" would not say which. */}
        <span
          aria-hidden="true"
          className="absolute top-1.5 h-6 w-px bg-amber-400/80"
          style={{ left: `${percent(MIDNIGHT_OFFSET)}%` }}
        />
        <span
          aria-hidden="true"
          className="absolute top-0 -translate-x-1/2 whitespace-nowrap rounded bg-amber-400/15 px-1 text-[8px] font-black uppercase tracking-[0.1em] text-amber-600 dark:text-amber-300"
          style={{ left: `${percent(MIDNIGHT_OFFSET)}%` }}
        >
          {nextDayLabel}
        </span>

        <span
          aria-hidden="true"
          className="absolute top-[7px] h-5 w-5 -translate-x-1/2 rounded-full border-2 border-white bg-sky-500 shadow-[0_0_10px_rgba(56,189,248,0.6)] transition-transform dark:border-sky-100 dark:bg-sky-400"
          style={{ left: `${percent(cursorOffset)}%`, transform: `translateX(-50%) scale(${dragOffset === null ? 1 : 1.15})` }}
        />
      </div>

      <div className="relative mt-1 h-3">
        {TICKS.filter((tick) => tick.label).map((tick) => (
          <span
            key={tick.offsetMinutes}
            aria-hidden="true"
            className="absolute -translate-x-1/2 text-[8px] font-bold tabular-nums text-slate-500 dark:text-slate-400"
            style={{ left: `${percent(tick.offsetMinutes)}%` }}
          >
            {tick.label}
          </span>
        ))}
      </div>

      <div className="mt-0.5 flex justify-between text-[9px] font-black uppercase tracking-[0.1em] text-slate-500 dark:text-slate-400">
        <span>{formatHistoricalDateLabel(historicalDate)} 18:00</span>
        <span>
          {formatHistoricalDateLabel(resolveHistoricalCalendarDate(historicalDate, 0))} 18:00
        </span>
      </div>
    </div>
  );
}

export default memo(HistoricalTimelineRail);
