/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { CalendarDays, ChevronLeft, ChevronRight } from 'lucide-react';
import { getNightOperationDates } from '../../../api/analytics';
import { queryKeys } from '../../../query/queryKeys';
import {
  eveningOfOperationDate,
  eveningsWithReports,
  monthGrid,
  monthOfKey,
  monthTitle,
  nightTitle,
  operationDateOfEvening,
  shiftMonth,
} from '../nightCalendar';

const WEEKDAYS = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];

/*
 * Pick one stored night for the night report. `value` is the picked operation
 * date (null = the latest night, i.e. "Last Night"); `onPick` receives an
 * operation date. `showingNight` is true while the night report is on screen. Dates without a stored report are greyed out and cannot be
 * picked, because the API rebuilds those live from raw heartbeats.
 */
export default function NightCalendar({ value, showingNight, onPick, buttonClassName }) {
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(null);
  const rootRef = useRef(null);

  const datesQuery = useQuery({
    queryKey: queryKeys.analytics.nightDates,
    queryFn: ({ signal }) => getNightOperationDates({ signal }),
    staleTime: 2 * 60_000,
  });
  const operationDates = useMemo(
    () => (Array.isArray(datesQuery.data?.dates) ? datesQuery.data.dates : []),
    [datesQuery.data],
  );
  const evenings = useMemo(() => eveningsWithReports(operationDates), [operationDates]);
  const firstEvening = eveningOfOperationDate(operationDates[0]);
  const lastEvening = eveningOfOperationDate(operationDates.at(-1));
  // "Last Night" is the latest stored night, so it is marked as picked too.
  const selectedEvening = eveningOfOperationDate(value) || (showingNight ? lastEvening : null);

  // Open on the month of the night on screen, else the latest night's.
  useEffect(() => {
    if (open) setMonth(monthOfKey(selectedEvening || lastEvening));
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return undefined;
    const closeOutside = (event) => {
      if (rootRef.current && !rootRef.current.contains(event.target)) setOpen(false);
    };
    const closeOnEscape = (event) => {
      if (event.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', closeOutside);
    document.addEventListener('keydown', closeOnEscape);
    return () => {
      document.removeEventListener('mousedown', closeOutside);
      document.removeEventListener('keydown', closeOnEscape);
    };
  }, [open]);

  const shownMonth = month || monthOfKey(lastEvening);
  const canGoBack = Boolean(shownMonth && firstEvening && shownMonth > monthOfKey(firstEvening));
  const canGoForward = Boolean(shownMonth && lastEvening && shownMonth < monthOfKey(lastEvening));
  const failed = !datesQuery.isPending && !operationDates.length;

  // The latest night is "Last Night": same report, same cache entry.
  const pick = (evening) => {
    const operationDate = operationDateOfEvening(evening);
    onPick(operationDate === operationDates.at(-1) ? null : operationDate);
    setOpen(false);
  };

  return (
    <div ref={rootRef} className="relative">
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`${buttonClassName} inline-flex items-center gap-2`}
      >
        <CalendarDays className="relative z-10 h-4 w-4" aria-hidden="true" />
        <span className="relative z-10 whitespace-nowrap">
          {value ? nightTitle(value) : 'Pick a night'}
        </span>
      </button>

      {open && (
        <div
          role="dialog"
          aria-label="Pick a night"
          className="absolute left-0 top-full z-20 mt-2 w-[min(19rem,calc(100vw-2rem))] rounded-xl border border-slate-200 bg-white p-3 text-slate-700 shadow-2xl shadow-slate-900/15 dark:border-slate-700 dark:bg-slate-900 dark:text-slate-200 dark:shadow-slate-950/60"
        >
          {datesQuery.isPending ? (
            <div className="px-2 py-6 text-center text-xs font-semibold text-slate-500">
              Loading nights…
            </div>
          ) : failed ? (
            <div className="px-2 py-6 text-center text-xs font-semibold text-slate-500">
              Could not load the list of nights. Try again in a moment.
            </div>
          ) : (
            <>
              <div className="mb-2 flex items-center justify-between">
                <button
                  type="button"
                  aria-label="Previous month"
                  disabled={!canGoBack}
                  onClick={() => setMonth(shiftMonth(shownMonth, -1))}
                  className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <ChevronLeft className="h-4 w-4" />
                </button>
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  {monthTitle(shownMonth)}
                </div>
                <button
                  type="button"
                  aria-label="Next month"
                  disabled={!canGoForward}
                  onClick={() => setMonth(shiftMonth(shownMonth, 1))}
                  className="rounded-md p-1.5 text-slate-500 transition hover:bg-slate-100 disabled:cursor-not-allowed disabled:opacity-30 dark:hover:bg-slate-800"
                >
                  <ChevronRight className="h-4 w-4" />
                </button>
              </div>

              <div className="grid grid-cols-7 gap-1 text-center text-[10px] font-black uppercase tracking-wide text-slate-400 dark:text-slate-500">
                {WEEKDAYS.map((day) => (
                  <div key={day} className="py-1">
                    {day}
                  </div>
                ))}
              </div>
              <div className="grid grid-cols-7 gap-1">
                {monthGrid(shownMonth)
                  .flat()
                  .map((evening, index) => {
                    if (!evening) return <div key={`blank-${index}`} />;
                    const hasReport = evenings.has(evening);
                    const isSelected = evening === selectedEvening;
                    const isLatest = evening === lastEvening;
                    return (
                      <button
                        key={evening}
                        type="button"
                        disabled={!hasReport}
                        onClick={() => pick(evening)}
                        // Not text-slate-300: index.css repaints that class in the light theme
                        // as a mid grey that reads like a pickable date.
                        title={hasReport ? undefined : 'No stored report for this night'}
                        className={`relative h-9 rounded-md text-xs font-bold transition ${
                          isSelected
                            ? 'bg-amber-400 text-slate-950 shadow-md shadow-amber-500/25'
                            : hasReport
                              ? 'text-slate-700 hover:bg-amber-400/15 hover:text-amber-700 dark:text-slate-200 dark:hover:text-amber-200'
                              : 'cursor-not-allowed text-slate-400/70 line-through decoration-slate-400/70 dark:text-slate-600 dark:decoration-slate-600/70'
                        }`}
                      >
                        {Number(evening.slice(8))}
                        {isLatest && !isSelected && (
                          <span
                            className="absolute bottom-1 left-1/2 h-1 w-1 -translate-x-1/2 rounded-full bg-amber-400"
                            aria-hidden="true"
                          />
                        )}
                      </button>
                    );
                  })}
              </div>

              <div className="mt-3 border-t border-slate-200 pt-2 text-[11px] font-semibold leading-snug text-slate-500 dark:border-slate-800 dark:text-slate-400">
                Each date is the evening the night began (19:00 to 07:00 the next morning).
                Crossed-out dates have no stored report.
              </div>
            </>
          )}
        </div>
      )}
    </div>
  );
}
