/* eslint-disable react/prop-types */
import { memo, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Clock3, Loader2 } from 'lucide-react';
import {
  HISTORICAL_OPERATIONAL_WINDOW_MINUTES,
  HISTORICAL_RAIL_MINUTES,
  HISTORICAL_TICK_MAJOR_MINUTES,
  HISTORICAL_TICK_MID_MINUTES,
  HISTORICAL_TICK_MINOR_MINUTES,
  formatHistoricalDateLabel,
  formatHistoricalOffsetLabel,
  formatHistoricalStamp,
  getHistoricalMaxOffset,
  getHistoricalPositionAtOffset,
  getHistoricalRailOffset,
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
| A drag moves the map while the pointer is still down (user, 4 Dec 2026):
| every new position goes to onScrub, which shows a cached hour at once and
| paces the ones that need a request (historicalScrub.js), so a fast sweep
| does not queue one per hour crossed. Release commits the final position.
|--------------------------------------------------------------------------
*/

const MIDNIGHT_OFFSET = HISTORICAL_OPERATIONAL_WINDOW_MINUTES - 7 * 60;

const percent = (offsetMinutes) => (offsetMinutes / HISTORICAL_RAIL_MINUTES) * 100;

// Ticks stay hourly, but only every SECOND hour carries a label.
//
// All 25 hours used to be labelled at 8px. Across a rail that is often under
// 1000px that is ~40px per label for a 5-character stamp, so they touched --
// and the labels were too small to read even where they did not. Thirteen
// labels at a legible size is enough to place any point on a 24-hour rail,
// and the unlabelled hour ticks still let the eye count the gaps.
const LABEL_EVERY_MINUTES = 2 * HISTORICAL_TICK_MAJOR_MINUTES;

const TICKS = Object.freeze(
  Array.from(
    { length: HISTORICAL_RAIL_MINUTES / HISTORICAL_TICK_MINOR_MINUTES + 1 },
    (_, index) => {
      const offsetMinutes = index * HISTORICAL_TICK_MINOR_MINUTES;
      const isMajor = offsetMinutes % HISTORICAL_TICK_MAJOR_MINUTES === 0;
      const isMid = !isMajor && offsetMinutes % HISTORICAL_TICK_MID_MINUTES === 0;
      const isLabelled = offsetMinutes % LABEL_EVERY_MINUTES === 0;
      return {
        offsetMinutes,
        isMajor,
        isMid,
        label: isLabelled ? formatHistoricalOffsetLabel(offsetMinutes) : null,
      };
    },
  ),
);

const LABELLED_TICKS = Object.freeze(TICKS.filter((tick) => tick.label));

/*
 * Edge labels anchor to the edge instead of centring on it.
 *
 * A centred label at 0% or 100% has half its width outside the rail, so the
 * first and last stamps were clipped by the rounded border.
 */
const labelAnchor = (offsetMinutes) => {
  if (offsetMinutes === 0) return { style: { left: '0%' }, className: 'text-left' };
  if (offsetMinutes >= HISTORICAL_RAIL_MINUTES) {
    return { style: { right: '0%' }, className: 'text-right' };
  }
  return {
    style: { left: `${percent(offsetMinutes)}%` },
    className: '-translate-x-1/2 text-center',
  };
};

function HistoricalTimelineRail({
  historicalDate,
  historicalHour,
  historicalMinute,
  stepMinutes,
  onCommit,
  onScrub,
  onPrefetch,
  isFetching,
  className = '',
}) {
  const trackRef = useRef(null);
  // Non-null only while scrubbing. The cursor follows the pointer exactly;
  // the map follows through onScrub, a little behind when an hour still has
  // to be fetched.
  const [dragOffset, setDragOffset] = useState(null);
  // The last position handed to onScrub in this drag, so each is sent once.
  const scrubbedOffsetRef = useRef(null);

  const committedOffset = getHistoricalRailOffset(historicalHour, historicalMinute);
  const maxOffset = useMemo(
    () => getHistoricalMaxOffset(historicalDate, new Date()),
    [historicalDate],
  );

  const cursorOffset = dragOffset ?? committedOffset;
  const cursorPosition = getHistoricalPositionAtOffset(cursorOffset);
  const nextDayLabel = formatHistoricalDateLabel(shiftIsoDate(historicalDate, 1));

  const offsetFromEvent = useCallback(
    (event) => {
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
    },
    [maxOffset, stepMinutes],
  );

  const commitOffset = useCallback(
    (offsetMinutes) => {
      const { hour, minute } = getHistoricalPositionAtOffset(offsetMinutes);
      onCommit?.(hour, minute);
      onPrefetch?.(hour);
    },
    [onCommit, onPrefetch],
  );

  const scrubTo = (offsetMinutes) => {
    if (!onScrub || offsetMinutes === scrubbedOffsetRef.current) return;
    scrubbedOffsetRef.current = offsetMinutes;
    const { hour, minute } = getHistoricalPositionAtOffset(offsetMinutes);
    onScrub(hour, minute);
  };

  const handlePointerDown = (event) => {
    if (event.button !== 0 && event.pointerType === 'mouse') return;
    const offset = offsetFromEvent(event);
    if (offset === null) return;
    event.currentTarget.setPointerCapture?.(event.pointerId);
    setDragOffset(offset);
    // Pressing on the position already shown is not a move.
    scrubbedOffsetRef.current = committedOffset;
    scrubTo(offset);
  };

  const handlePointerMove = (event) => {
    if (dragOffset === null) return;
    const offset = offsetFromEvent(event);
    if (offset === null) return;
    setDragOffset(offset);
    scrubTo(offset);
  };

  const endDrag = (event) => {
    if (dragOffset === null) return;
    const offset = offsetFromEvent(event) ?? dragOffset;
    setDragOffset(null);
    scrubbedOffsetRef.current = null;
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

  return (
    <div
      className={`rounded-2xl border border-slate-200 bg-white/95 px-4 py-3 shadow-xl backdrop-blur dark:border-white/10 dark:bg-slate-950/90 ${className}`}
    >
      <div className="mb-3 flex flex-wrap items-center justify-between gap-x-4 gap-y-2">
        <div className="flex min-w-0 items-center gap-2.5">
          <Clock3 className="h-4 w-4 shrink-0 text-sky-500 dark:text-sky-400" />
          <span
            aria-live="polite"
            className="rounded-lg border border-sky-400/30 bg-sky-500/10 px-2.5 py-1 text-[15px] font-black tabular-nums text-sky-700 dark:text-sky-200"
          >
            {formatHistoricalStamp(historicalDate, cursorPosition.hour, cursorPosition.minute)}
          </span>
          {isFetching && (
            <Loader2
              className="h-4 w-4 shrink-0 animate-spin text-slate-400"
              aria-label="Loading snapshot"
            />
          )}
        </div>

        <div className="flex items-center gap-4 text-[11px] font-bold text-slate-600 dark:text-slate-300">
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-sm bg-sky-500/60 dark:bg-sky-400/50" />
            Lit 18:00–07:00
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-sm bg-slate-400/35" />
            Daytime 07:00–18:00
          </span>
          <span className="flex items-center gap-2">
            <span className="h-2.5 w-4 rounded-sm bg-[repeating-linear-gradient(135deg,rgba(100,116,139,0.5)_0_3px,transparent_3px_6px)]" />
            No data yet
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
        aria-valuetext={formatHistoricalStamp(
          historicalDate,
          cursorPosition.hour,
          cursorPosition.minute,
        )}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={endDrag}
        onKeyDown={handleKeyDown}
        className="relative h-12 cursor-pointer touch-none select-none rounded-lg outline-none focus-visible:ring-2 focus-visible:ring-sky-400/60"
      >
        {/* Daytime tail: present and interactive, just not emphasised. */}
        <div className="absolute inset-x-0 top-4 h-4 overflow-hidden rounded-full bg-slate-300/40 dark:bg-white/[0.07]">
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

        {/* Ticks below the bar, so nothing is drawn over the fill. Hourly marks
            are taller than the quarter-hours, which is what lets the eye count
            the gaps now that only every second hour is labelled. */}
        {TICKS.map((tick) => (
          <span
            key={tick.offsetMinutes}
            aria-hidden="true"
            className={`absolute -translate-x-1/2 ${
              tick.isMajor
                ? 'top-[34px] h-[7px] w-px bg-slate-500/70 dark:bg-white/50'
                : tick.isMid
                  ? 'top-[34px] h-[5px] w-px bg-slate-500/45 dark:bg-white/30'
                  : 'top-[34px] h-[3px] w-px bg-slate-500/25 dark:bg-white/20'
            }`}
            style={{ left: `${percent(tick.offsetMinutes)}%` }}
          />
        ))}

        {/* Midnight: only the line lives on the track. Its date label used to
            sit here too, at 8px, and overlapped both the ticks and whichever
            hour stamp was nearest -- it is now its own row below. */}
        <span
          aria-hidden="true"
          className="absolute top-3 h-6 w-px bg-amber-400/80"
          style={{ left: `${percent(MIDNIGHT_OFFSET)}%` }}
        />

        <span
          aria-hidden="true"
          className="absolute top-[10px] h-6 w-6 -translate-x-1/2 rounded-full border-2 border-white bg-sky-500 shadow-[0_0_12px_rgba(56,189,248,0.65)] transition-transform dark:border-sky-100 dark:bg-sky-400"
          style={{
            left: `${percent(cursorOffset)}%`,
            transform: `translateX(-50%) scale(${dragOffset === null ? 1 : 1.15})`,
          }}
        />
      </div>

      {/* Hour stamps: every second hour, at a size that can actually be read.
          The two edge stamps anchor to the rail edge instead of centring on it,
          so neither is clipped by the rounded border. */}
      <div className="relative mt-1.5 h-4">
        {LABELLED_TICKS.map((tick) => {
          const anchor = labelAnchor(tick.offsetMinutes);
          return (
            <span
              key={tick.offsetMinutes}
              aria-hidden="true"
              className={`absolute text-[12px] font-bold tabular-nums text-slate-600 dark:text-slate-300 ${anchor.className}`}
              style={anchor.style}
            >
              {tick.label}
            </span>
          );
        })}
      </div>

      {/* Which calendar day each stretch belongs to. The rail crosses midnight,
          so "02:00" alone does not say which date it is. Two labels are enough:
          the start date, and the date the remainder of the rail belongs to. A
          third at the right edge repeated the midnight badge verbatim. */}
      <div className="relative mt-1 h-4">
        <span className="absolute left-0 whitespace-nowrap text-[11px] font-bold uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {formatHistoricalDateLabel(historicalDate)}
        </span>
        <span
          className="absolute whitespace-nowrap rounded bg-amber-400/15 px-1.5 py-0.5 text-[11px] font-bold uppercase tracking-wide text-amber-700 dark:text-amber-300"
          style={{ left: `${percent(MIDNIGHT_OFFSET)}%`, transform: 'translateX(-50%)' }}
        >
          {nextDayLabel}
        </span>
      </div>
    </div>
  );
}

export default memo(HistoricalTimelineRail);
