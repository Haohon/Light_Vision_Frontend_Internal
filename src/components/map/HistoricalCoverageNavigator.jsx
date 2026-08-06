import { useEffect, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  Check,
  Minus,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
} from 'lucide-react';
import {
  LineChart,
  Line,
  XAxis,
  YAxis,
  CartesianGrid,
  Tooltip,
  ResponsiveContainer,
  ReferenceDot,
} from 'recharts';
import { useHistoricalTrend } from '../../features/map/hooks/useHistoricalTrend';

export default function HistoricalCoverageNavigator({
  historicalDate,
  historicalHour,
  commitHistoricalHour,
  historicalMapBaseParams,
  parliaments,
  selectedParliament,
  selectParliament,
  showZonesPanel,
  setShowZonesPanel,
}) {
  const listScrollRef = useRef(null);
  const [showTrendPanel, setShowTrendPanel] = useState(true);
  const selectedParliamentData = parliaments.find(p => p.key === selectedParliament);

  const {
    trendData,
    previousTrendData,
    isFetching,
    maxCriticalHour,
  } = useHistoricalTrend(
    historicalDate,
    historicalMapBaseParams,
    selectedParliamentData?.name
  );

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [selectedParliament]);

  const handleChartClick = (state) => {
    if (state && state.activePayload && state.activePayload.length > 0) {
      const payload = state.activePayload[0].payload;
      commitHistoricalHour(payload.hour);
    }
  };

  const formattedDate = historicalDate
    ? new Intl.DateTimeFormat('en-GB', {
      timeZone: 'Asia/Kuala_Lumpur',
      year: 'numeric',
      month: 'short',
      day: 'numeric',
    }).format(new Date(historicalDate))
    : 'Unknown Date';

  const totalCriticalObservations = trendData.reduce((total, point) => {
    const critical = Number(point?.critical);
    return total + (Number.isFinite(critical) ? Math.max(0, critical) : 0);
  }, 0);
  const previousCriticalObservations = previousTrendData?.reduce((total, point) => {
    const critical = Number(point?.critical);
    return total + (Number.isFinite(critical) ? Math.max(0, critical) : 0);
  }, 0);
  const dailyChange = (() => {
    if (!Number.isFinite(previousCriticalObservations)) {
      return { direction: 'pending', label: '—', detail: 'Loading previous day' };
    }
    if (previousCriticalObservations === 0) {
      if (totalCriticalObservations === 0) {
        return { direction: 'flat', label: '0%', detail: 'vs previous day' };
      }
      return { direction: 'up', label: 'New', detail: 'previous day was zero' };
    }
    const percentage = (
      (totalCriticalObservations - previousCriticalObservations)
      / previousCriticalObservations
    ) * 100;
    if (Math.abs(percentage) < 0.05) {
      return { direction: 'flat', label: '0%', detail: 'vs previous day' };
    }
    return {
      direction: percentage > 0 ? 'up' : 'down',
      label: `${Math.abs(percentage).toFixed(1)}%`,
      detail: 'vs previous day',
    };
  })();
  const DailyChangeIcon = dailyChange.direction === 'up'
    ? ArrowUp
    : dailyChange.direction === 'down'
      ? ArrowDown
      : Minus;
  const dailyChangeClass = dailyChange.direction === 'up'
    ? 'text-emerald-300'
    : dailyChange.direction === 'down'
      ? 'text-rose-300'
      : 'text-slate-400';

  const onBackToAreas = () => {
    selectParliament(null);
  };

  return (
    <>
      {/* Left Sidebar: Area Selector */}
      <div className="absolute left-3 top-3 bottom-[56px] z-20 hidden w-[320px] max-w-[calc(100vw-1.5rem)] pointer-events-none lg:block">
        <button
          onClick={() => setShowZonesPanel(true)}
          className={`absolute left-0 top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/90 text-slate-800 shadow-xl backdrop-blur-md transition-[transform,opacity,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 hover:bg-white active:scale-95 dark:border-slate-500/40 dark:bg-[#1e293b] dark:text-slate-200 dark:hover:bg-[#243044]
            ${showZonesPanel ? '-translate-x-5 scale-75 opacity-0 pointer-events-none' : 'translate-x-0 scale-100 opacity-100 delay-150'}`}
          title="Show Areas"
        >
          <PanelLeftOpen className="h-5 w-5 text-slate-500 dark:text-slate-300" />
        </button>

        <section
          className={`absolute inset-0 pointer-events-auto flex origin-left flex-col overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-slate-950 shadow-2xl shadow-slate-950/35 transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-500/50 dark:bg-[#080b10] dark:text-slate-100 dark:shadow-[12px_0_32px_rgba(2,6,23,0.52)] dark:ring-1 dark:ring-white/[0.06]
            ${showZonesPanel ? 'translate-x-0 scale-x-100 opacity-100 blur-0' : '-translate-x-[105%] scale-x-95 opacity-0 blur-[2px] pointer-events-none'}`}
        >
          <div className="flex shrink-0 items-center justify-between border-b border-slate-300 bg-white px-3 py-2 dark:border-slate-500/40 dark:bg-[#080b10]">
            <div className="text-[12px] font-semibold uppercase tracking-[0.14em] text-slate-500 dark:text-slate-400">
              Select Area
            </div>
            <button
              onClick={() => setShowZonesPanel(false)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200/50 bg-slate-100/60 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-slate-500/35 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d] dark:hover:text-white"
              title="Hide Areas"
            >
              <PanelLeftClose className="h-4.5 w-4.5" />
            </button>
          </div>

          <div ref={listScrollRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-100 p-2 dark:bg-black">
            {parliaments.map((parliament) => {
              const isActive = selectedParliament === parliament.key;
              return (
                <button
                  key={parliament.key}
                  onClick={() => selectParliament(parliament)}
                  className={`map-list-row relative mb-1.5 grid w-full grid-cols-[minmax(0,1fr)_auto] items-center gap-3 overflow-hidden rounded-xl border px-3 py-2.5 text-left shadow-sm transition-all duration-200 active:scale-[0.98]
                  ${isActive
                      ? 'border-cyan-400 bg-cyan-100/90 shadow-lg shadow-cyan-500/20 ring-2 ring-inset ring-cyan-400/70 dark:border-cyan-300 dark:bg-cyan-950/70 dark:shadow-cyan-950/70 dark:ring-cyan-400/80'
                      : 'border-slate-300 bg-white hover:-translate-y-[1px] hover:border-slate-400 hover:bg-slate-50 dark:border-slate-500/45 dark:bg-[#243044] dark:hover:border-slate-400/70 dark:hover:bg-[#2b384d]'}`}
                >
                  {isActive && (
                    <span
                      aria-hidden="true"
                      className="absolute inset-y-2 left-0 w-1 rounded-r-full bg-cyan-500 shadow-[0_0_12px_rgba(6,182,212,0.9)] dark:bg-cyan-300"
                    />
                  )}
                  <span className="min-w-0 flex-1">
                    <span className="flex flex-wrap items-center justify-between gap-1.5">
                      <span className={`block break-words text-[14px] font-semibold leading-5 [overflow-wrap:anywhere] ${isActive ? 'text-cyan-950 dark:text-cyan-50' : 'text-slate-900 dark:text-white'
                        }`}>
                        {parliament.name}
                      </span>
                      {isActive && (
                        <span className="inline-flex items-center gap-1 rounded-full border border-cyan-500/50 bg-cyan-500 px-2 py-1 text-[8px] font-black uppercase leading-none tracking-wide text-white shadow-sm dark:border-cyan-200/60 dark:bg-cyan-300 dark:text-cyan-950">
                          <Check className="h-2.5 w-2.5 stroke-[3]" />
                          Selected
                        </span>
                      )}
                    </span>
                    <span className={`mt-1 flex items-center gap-2 text-xs font-medium ${isActive ? 'text-cyan-800 dark:text-cyan-200' : 'text-slate-500 dark:text-slate-400'
                      }`}>
                      <span>{parliament.nodeCount} lanterns total</span>
                    </span>
                  </span>
                </button>
              );
            })}
          </div>
        </section>
      </div>

      {/* Right Sidebar: Historical Trend */}
      <div className="absolute right-3 top-3 bottom-[56px] z-20 hidden w-[320px] max-w-[calc(100vw-1.5rem)] pointer-events-none lg:block">
        <button
          onClick={() => setShowTrendPanel(true)}
          className={`absolute right-0 top-0 pointer-events-auto flex h-12 w-12 items-center justify-center rounded-xl border border-slate-300/50 bg-white/90 text-slate-800 shadow-xl backdrop-blur-md transition-[transform,opacity,background-color] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] hover:scale-105 hover:bg-white active:scale-95 dark:border-slate-500/40 dark:bg-[#1e293b] dark:text-slate-200 dark:hover:bg-[#243044]
            ${showTrendPanel ? 'translate-x-5 scale-75 opacity-0 pointer-events-none' : 'translate-x-0 scale-100 opacity-100 delay-150'}`}
          title="Show Trend"
        >
          <PanelRightOpen className="h-5 w-5 text-slate-500 dark:text-slate-300" />
        </button>

        <section
          className={`absolute inset-0 pointer-events-auto flex origin-right flex-col overflow-hidden rounded-xl border border-slate-300 bg-slate-50 text-slate-950 shadow-2xl shadow-slate-950/35 transition-[transform,opacity,filter] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] dark:border-slate-500/50 dark:bg-[#080b10] dark:text-slate-100 dark:shadow-[-12px_0_32px_rgba(2,6,23,0.52)] dark:ring-1 dark:ring-white/[0.06]
            ${showTrendPanel ? 'translate-x-0 scale-x-100 opacity-100 blur-0' : 'translate-x-[105%] scale-x-95 opacity-0 blur-[2px] pointer-events-none'}`}
        >
          <div className="flex shrink-0 items-center gap-2.5 border-b border-slate-300 bg-white px-3 py-3 dark:border-slate-500/40 dark:bg-[#080b10]">
            <button
              onClick={() => setShowTrendPanel(false)}
              className="grid h-8 w-8 shrink-0 place-items-center rounded-lg border border-slate-200/50 bg-slate-100/60 text-slate-600 transition-all duration-200 hover:bg-slate-200 hover:text-slate-900 active:scale-90 dark:border-slate-500/35 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d] dark:hover:text-white"
              title="Hide Trend"
            >
              <PanelRightClose className="h-4.5 w-4.5" />
            </button>
            <div className="flex min-w-0 items-center gap-2.5">
              {selectedParliamentData && (
                <button
                  onClick={onBackToAreas}
                  className="grid h-8 w-8 shrink-0 place-items-center rounded-lg bg-slate-100/70 text-slate-600 transition-all duration-200 hover:-translate-x-0.5 hover:bg-slate-200 active:scale-90 dark:bg-[#243044] dark:text-slate-300 dark:hover:bg-[#2b384d]"
                  title="Back to all areas"
                >
                  <ArrowLeft className="h-4 w-4" />
                </button>
              )}
              <div className="min-w-0">
                <h2 className="break-words text-[15px] font-semibold leading-tight text-slate-900 [overflow-wrap:anywhere] dark:text-white">
                  {selectedParliamentData ? selectedParliamentData.name : 'Historical Overview'}
                </h2>
                <div className="break-words text-[9px] font-medium uppercase tracking-[0.16em] text-slate-500 [overflow-wrap:anywhere] dark:text-slate-400">
                  {formattedDate}
                </div>
              </div>
            </div>
          </div>

          <div className="shrink-0 border-b border-slate-300 bg-white p-3 dark:border-slate-500/40 dark:bg-[#111a2b]">
            <div className="relative mb-3 overflow-hidden rounded-xl border border-slate-700/80 bg-[#0b1426] px-3.5 py-3 shadow-lg shadow-slate-950/20">
              <span
                aria-hidden="true"
                className="absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full bg-cyan-400"
              />
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">
                Total critical observations
              </div>
              <div className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-1">
                <strong className="text-[25px] font-black leading-none tracking-tight text-white">
                  {totalCriticalObservations.toLocaleString('en-MY')}
                </strong>
                <span className={`inline-flex items-center gap-0.5 text-[10px] font-black ${dailyChangeClass}`}>
                  <DailyChangeIcon className="h-3 w-3 stroke-[2.5]" />
                  {dailyChange.label}
                </span>
                <span className="pb-px text-[9px] font-medium text-slate-500">
                  {dailyChange.detail}
                </span>
              </div>
              <div className="mt-1.5 text-[9px] font-medium text-slate-500">
                Sum of critical counts across all 24 hourly snapshots
              </div>
            </div>

            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  Trend of inbound data
                </span>
                {isFetching && (
                  <span className="flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-500"></span>
                    Syncing
                  </span>
                )}
              </div>
              <div className="flex gap-3 text-[10px] font-medium text-slate-500 dark:text-slate-400">
                <span className="flex items-center gap-1"><div className="h-2 w-2 rounded-full bg-rose-500"></div> Critical Fault</span>
              </div>
            </div>

            <div className="relative h-[160px] w-full">
              {trendData && trendData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 1, height: 1 }}>
                  <LineChart data={trendData} onClick={handleChartClick} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.2)" />
                    <XAxis
                      dataKey="hour"
                      tickFormatter={(hour) => `${hour}`}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                    />
                    <YAxis
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 10, fill: '#64748b' }}
                    />
                    <Tooltip
                      contentStyle={{ backgroundColor: 'rgba(15, 23, 42, 0.9)', borderColor: 'rgba(51, 65, 85, 0.5)', borderRadius: '8px', padding: '8px' }}
                      itemStyle={{ fontSize: '12px' }}
                      labelStyle={{ color: '#94a3b8', fontSize: '10px', marginBottom: '4px' }}
                      labelFormatter={(label) => `${String(label).padStart(2, '0')}:00`}
                    />
                    <Line
                      type="monotone"
                      dataKey="critical"
                      name="Critical Fault"
                      stroke="#f43f5e"
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 0 }}
                      connectNulls={false}
                    />
                    {maxCriticalHour && maxCriticalHour.critical > 0 && (
                      <ReferenceDot
                        x={maxCriticalHour.hour}
                        y={maxCriticalHour.critical}
                        r={4}
                        fill="#f43f5e"
                        stroke="rgba(244, 63, 94, 0.5)"
                        strokeWidth={4}
                      />
                    )}
                    {historicalHour !== undefined && historicalHour !== null && trendData[historicalHour]?.critical !== null && (
                      <ReferenceDot
                        x={historicalHour}
                        y={trendData[historicalHour]?.critical || 0}
                        r={4}
                        fill="#06b6d4"
                        stroke="rgba(6, 182, 212, 0.3)"
                        strokeWidth={6}
                      />
                    )}
                  </LineChart>
                </ResponsiveContainer>
              ) : (
                <div className="absolute inset-0 flex items-center justify-center text-xs text-slate-400">
                  Loading trend data...
                </div>
              )}
            </div>
            {maxCriticalHour && maxCriticalHour.critical > 0 && (
              <div className="mt-2 flex items-center gap-2 rounded-lg bg-rose-500/10 px-2 py-1.5 text-xs text-rose-600 dark:text-rose-300">
                <AlertTriangle className="h-3.5 w-3.5" />
                <span>Highest critical fault at {maxCriticalHour.time} ({maxCriticalHour.critical})</span>
              </div>
            )}
          </div>
        </section>
      </div>
    </>
  );
}
