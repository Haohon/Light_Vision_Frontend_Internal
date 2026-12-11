/* eslint-disable react/prop-types */
import { useEffect, useState } from 'react';
import { Download, RefreshCw } from 'lucide-react';
import { formatDateTime } from '../statisticsFormatters';
import { nightTitle } from '../nightCalendar';
import NightCalendar from './NightCalendar';

const periodButtonClass = (isActive) =>
  `group relative h-11 overflow-hidden rounded-lg px-5 text-sm font-black transition-all duration-300 ease-out motion-safe:hover:-translate-y-0.5 motion-safe:active:translate-y-0 ${
    isActive
      ? 'bg-amber-400 text-slate-950 shadow-lg shadow-amber-500/25 ring-1 ring-amber-200/60'
      : 'border border-slate-200 bg-white text-slate-700 shadow-sm shadow-slate-900/5 hover:border-slate-300 hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900/95 dark:text-slate-200 dark:shadow-slate-950/20 dark:hover:border-slate-700 dark:hover:bg-slate-800'
  }`;

export default function StatisticsHeader({
  displayScope,
  exportHistoricalArchiveCsv,
  exportLastNightCsv,
  exportTodayCsv,
  historicalNightDays,
  isHistoricalNightPeriod,
  isNight,
  lastUpdated,
  nightDate,
  nightLanternsLoading = false,
  nightTotal,
  pendingNote = null,
  prefetchNight,
  period,
  periodTotal,
  periods,
  refetch,
  pickNight,
  setPeriod,
}) {
  const [isPeriodBarFloating, setIsPeriodBarFloating] = useState(false);

  const exportConfig = isNight
    ? {
        // The export lists every lantern: it waits for the rows, which load
        // after the summary (useStatisticsData).
        label: nightLanternsLoading
          ? 'Preparing export…'
          : nightDate
            ? `Export ${nightTitle(nightDate)} Excel`
            : 'Export Last Night Excel',
        onClick: exportLastNightCsv,
        disabled: !nightTotal || nightLanternsLoading,
      }
    : isHistoricalNightPeriod
      ? {
          label: `Export ${historicalNightDays}-Night Excel`,
          onClick: exportHistoricalArchiveCsv,
          disabled: false,
        }
      : period === 'today'
        ? {
            label: 'Export Excel (now)',
            onClick: exportTodayCsv,
            disabled: !periodTotal,
          }
        : null;

  useEffect(() => {
    const updateFloatingState = (event) => {
      const target = event?.target;
      const targetScrollTop = target instanceof Element ? target.scrollTop : 0;
      const pageScrollTop = window.scrollY || document.documentElement.scrollTop || 0;
      setIsPeriodBarFloating(Math.max(targetScrollTop, pageScrollTop) > 36);
    };

    updateFloatingState();
    document.addEventListener('scroll', updateFloatingState, true);
    return () => document.removeEventListener('scroll', updateFloatingState, true);
  }, []);

  return (
    <>
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div className="min-w-0">
          <h1 className="text-3xl font-black tracking-tight text-slate-900 dark:text-white">
            Lighting Network Statistics
          </h1>
          <p className="mt-1 text-sm font-medium text-slate-500 dark:text-slate-400">
            {displayScope} | Live state, energy consumption, and operation compliance
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <button
            onClick={refetch}
            className="inline-flex h-11 items-center gap-2 rounded-lg border border-slate-200 bg-white px-4 text-sm font-black text-slate-700 transition hover:bg-slate-100 dark:border-slate-800 dark:bg-slate-900 dark:text-slate-200 dark:hover:bg-slate-800"
          >
            <RefreshCw className="h-4 w-4" />
            Refresh
          </button>
          <div className="text-right text-xs font-bold text-slate-500 dark:text-slate-400">
            <div>Last updated</div>
            <div className="mt-1 text-slate-500">{formatDateTime(lastUpdated)}</div>
          </div>
        </div>
      </div>

      <div className="sticky top-3 z-[90] -mx-1">
        <div
          className={`flex flex-wrap items-center gap-2 rounded-2xl border px-2 transition-all duration-300 ease-out motion-safe:will-change-transform ${
            isPeriodBarFloating
              ? 'border-amber-400/25 bg-white/90 py-2 shadow-2xl shadow-slate-900/10 backdrop-blur-xl ring-1 ring-slate-900/5 dark:border-amber-400/20 dark:bg-slate-950/90 dark:shadow-slate-950/45 dark:ring-white/5'
              : 'border-transparent bg-transparent py-0 shadow-none'
          }`}
        >
          {periods.map((item) => {
            // A picked night is the calendar's, not "Last Night"'s.
            const isActive = period === item.value && !(item.value === 'night' && nightDate);
            return (
              <button
                key={item.value}
                onClick={() => (item.value === 'night' ? pickNight(null) : setPeriod(item.value))}
                // Pointing at Last Night fetches it ahead of the click.
                onPointerEnter={item.value === 'night' ? () => prefetchNight?.() : undefined}
                onFocus={item.value === 'night' ? () => prefetchNight?.() : undefined}
                className={periodButtonClass(isActive)}
              >
                <span
                  className={`absolute inset-x-3 bottom-0 h-px transition-opacity duration-300 ${
                    isActive
                      ? 'bg-slate-900/25 opacity-100'
                      : 'bg-amber-400/60 opacity-0 group-hover:opacity-100'
                  }`}
                />
                <span className="relative z-10 whitespace-nowrap">{item.label}</span>
              </button>
            );
          })}
          <NightCalendar
            value={nightDate}
            showingNight={isNight}
            onPick={pickNight}
            buttonClassName={periodButtonClass(Boolean(isNight && nightDate))}
          />
          <div className="ml-auto flex flex-wrap items-center justify-end gap-2">
            {/* Says what is still loading, rather than letting one area's
                numbers stand under another's name (useStatisticsData). */}
            {pendingNote && (
              <span
                role="status"
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-sky-400/30 bg-sky-400/10 px-3 text-xs font-bold text-sky-700 dark:text-sky-200"
              >
                <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                {pendingNote}
              </span>
            )}
            {exportConfig && (
              <button
                type="button"
                onClick={exportConfig.onClick}
                disabled={exportConfig.disabled}
                className="inline-flex h-11 items-center gap-2 rounded-lg border border-cyan-400/30 bg-cyan-400/10 px-4 text-sm font-black text-cyan-700 shadow-sm shadow-cyan-900/10 dark:text-cyan-200 dark:shadow-cyan-950/20 transition-all duration-300 hover:-translate-y-0.5 hover:border-cyan-400/50 hover:bg-cyan-400/15 disabled:cursor-not-allowed disabled:opacity-40 disabled:hover:translate-y-0"
              >
                <Download className="h-4 w-4" />
                {exportConfig.label}
              </button>
            )}
          </div>
        </div>
      </div>
    </>
  );
}
