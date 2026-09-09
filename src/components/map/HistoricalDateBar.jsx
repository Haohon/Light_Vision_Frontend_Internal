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

function HistoricalDateBar({ historicalDate, onSelectDate }) {
  const today = formatMalaysiaDateInput(new Date());
  const nextDayLabel = formatHistoricalDateLabel(shiftIsoDate(historicalDate, 1));

  return (
    <div className="flex items-center gap-2 rounded-xl border border-slate-700 bg-slate-900/95 px-2.5 py-1.5 shadow-xl backdrop-blur">
      <CalendarDays className="h-3.5 w-3.5 shrink-0 text-amber-300" />
      <label className="flex min-w-0 items-center gap-2">
        <span className="sr-only">Operational day</span>
        <input
          type="date"
          value={historicalDate}
          max={today}
          onChange={(event) => {
            const next = event.target.value;
            if (next && next <= today) onSelectDate?.(next);
          }}
          className="h-6 bg-transparent text-[12px] font-black text-white [color-scheme:dark] outline-none"
        />
      </label>
      <span className="hidden shrink-0 whitespace-nowrap border-l border-white/15 pl-2 text-[9px] font-black uppercase tracking-[0.12em] text-slate-400 sm:block">
        18:00 → {nextDayLabel} 18:00
      </span>
    </div>
  );
}

export default memo(HistoricalDateBar);
