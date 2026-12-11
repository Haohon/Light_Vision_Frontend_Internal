/* eslint-disable react/prop-types */
import { memo } from 'react';
import { CalendarDays } from 'lucide-react';
import {
  formatHistoricalDateLabel,
  formatMalaysiaDateInput,
  shiftIsoDate,
} from '../../features/map/historicalNight';

/*
|--------------------------------------------------------------------------
| Historical date selector
|--------------------------------------------------------------------------
| Directly under the mode bar, because the date is the first thing chosen in
| this mode and the last thing the operator wants to hunt for in a side panel.
| It names the operational day, not a calendar day, so the label spells out
| both ends of the span it selects -- otherwise "08 Sep" is ambiguous about
| whether the small hours belong to it.
|--------------------------------------------------------------------------
*/

// `span` names the hours the date selects; the Incidents tab passes its
// operation night, 19:00 -> 07:00 (user, 3 Dec 2026).
function HistoricalDateBar({
  historicalDate,
  onSelectDate,
  span = { from: '18:00', to: '18:00' },
}) {
  const today = formatMalaysiaDateInput(new Date());
  const nextDayLabel = formatHistoricalDateLabel(shiftIsoDate(historicalDate, 1));

  /*
   * Laid out as three centred parts: icon, the date, then the span it covers.
   *
   * The date input previously sat on its natural width. A native date field
   * reserves room for its own picker indicator and for the widest rendering of
   * the locale's format, which left a gap before the divider that read as the
   * pill being left-heavy. It is given an explicit width and centred text
   * instead, so the two halves balance around the divider.
   *
   * The span text was 9px against the date's 12px, small enough to read as an
   * afterthought rather than the other half of one control. It now sits at the
   * same 11px floor the timeline rail below it uses.
   */
  return (
    <div className="flex items-center justify-center gap-2.5 rounded-xl border border-slate-700 bg-slate-900/95 px-3 py-2 shadow-xl backdrop-blur">
      <CalendarDays className="h-4 w-4 shrink-0 text-amber-300" aria-hidden="true" />
      <label className="flex shrink-0 items-center">
        <span className="sr-only">Operational day</span>
        <input
          type="date"
          value={historicalDate}
          max={today}
          onChange={(event) => {
            const next = event.target.value;
            if (next && next <= today) onSelectDate?.(next);
          }}
          className="h-6 w-[7.75rem] bg-transparent text-center text-[13px] font-black tabular-nums text-white [color-scheme:dark] outline-none focus-visible:rounded focus-visible:ring-2 focus-visible:ring-amber-400/60"
        />
      </label>
      <span className="hidden shrink-0 whitespace-nowrap border-l border-white/15 pl-2.5 text-[11px] font-bold uppercase tracking-wide text-slate-300 sm:block">
        {span.from} → {nextDayLabel} {span.to}
      </span>
    </div>
  );
}

export default memo(HistoricalDateBar);
