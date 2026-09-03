/* eslint-disable react/prop-types */
import { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Minus,
  Layers,
} from 'lucide-react';
import MapSidePanel, { SidebarSearchInput } from './MapSidePanel';
import ParliamentListRow from './ParliamentListRow';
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
import { useHistoricalTrend, getPointFaultCount } from '../../features/map/hooks/useHistoricalTrend';
import { getHistoricalTrendPoint } from '../../features/map/historicalNight';

const HISTORICAL_FAULT_OPTIONS = [
  { key: 'ALL_FAULTS', label: 'All Faults', color: '#06b6d4', badge: 'bg-cyan-500/15 text-cyan-300 border-cyan-500/40', activeBg: 'bg-cyan-500 text-white shadow-[0_0_12px_rgba(6,182,212,0.7)]', dot: 'bg-cyan-400' },
  { key: 'CRITICAL', label: 'Critical Fault', color: '#ef4444', badge: 'bg-rose-500/15 text-rose-300 border-rose-500/40', activeBg: 'bg-rose-500 text-white shadow-[0_0_12px_rgba(239,68,68,0.7)]', dot: 'bg-rose-500' },
  { key: 'BLACKOUT', label: 'Blackout', color: '#8b5cf6', badge: 'bg-violet-500/15 text-violet-300 border-violet-500/40', activeBg: 'bg-violet-500 text-white shadow-[0_0_12px_rgba(139,92,246,0.7)]', dot: 'bg-violet-400' },
  { key: 'SUPPLY_FAULT', label: 'Supply Fault', color: '#3b82f6', badge: 'bg-blue-500/15 text-blue-300 border-blue-500/40', activeBg: 'bg-blue-500 text-white shadow-[0_0_12px_rgba(59,130,246,0.7)]', dot: 'bg-blue-500' },
  { key: 'LANTERN_FAULT', label: 'Lantern Fault', color: '#f43f5e', badge: 'bg-pink-500/15 text-pink-300 border-pink-500/40', activeBg: 'bg-pink-500 text-white shadow-[0_0_12px_rgba(244,63,94,0.7)]', dot: 'bg-pink-500' },
  { key: 'DAY_BURNER', label: 'Day Burner', color: '#f97316', badge: 'bg-orange-500/15 text-orange-300 border-orange-500/40', activeBg: 'bg-orange-500 text-white shadow-[0_0_12px_rgba(249,115,22,0.7)]', dot: 'bg-orange-500' },
  { key: 'SENSOR_FAULT', label: 'Sensor Fault', color: '#facc15', badge: 'bg-amber-500/15 text-amber-300 border-amber-500/40', activeBg: 'bg-amber-400 text-slate-950 shadow-[0_0_12px_rgba(250,204,21,0.7)]', dot: 'bg-amber-400' },
  { key: 'NODE_FAULT', label: 'Node Fault', color: '#c084fc', badge: 'bg-purple-500/15 text-purple-300 border-purple-500/40', activeBg: 'bg-purple-500 text-white shadow-[0_0_12px_rgba(192,132,252,0.7)]', dot: 'bg-purple-400' },
  { key: 'ASSET_FAULT', label: 'Asset Event', color: '#ec4899', badge: 'bg-pink-500/15 text-pink-300 border-pink-500/40', activeBg: 'bg-pink-500 text-white shadow-[0_0_12px_rgba(236,72,153,0.7)]', dot: 'bg-pink-400' },
];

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
  showTrendPanel,
  setShowTrendPanel,
  selectedFaultType,
  setSelectedFaultType,
}) {
  const listScrollRef = useRef(null);
  const [searchQuery, setSearchQuery] = useState('');
  const selectedParliamentData = parliaments.find(p => p.key === selectedParliament);

  const filteredParliaments = useMemo(() => {
    const q = searchQuery.toLowerCase().trim();
    if (!q) return parliaments;
    return parliaments.filter(p => p.name.toLowerCase().includes(q));
  }, [parliaments, searchQuery]);

  const {
    trendData,
    previousTrendData,
    isFetching,
    maxFaultHour,
    summary,
    previousSummary,
    authority,
  } = useHistoricalTrend(
    historicalDate,
    historicalMapBaseParams,
    selectedParliamentData?.name,
    selectedFaultType
  );

  useEffect(() => {
    if (listScrollRef.current) {
      listScrollRef.current.scrollTop = 0;
    }
  }, [selectedParliament]);

  const handleChartClick = (state) => {
    if (state && state.activePayload && state.activePayload.length > 0) {
      const payload = state.activePayload[0].payload;
      if (payload && payload.hour !== undefined && payload.all_faults !== null) {
        commitHistoricalHour(payload.hour);
      }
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

  const activeOption = HISTORICAL_FAULT_OPTIONS.find(o => o.key === selectedFaultType) || null;
  const activeFaultLabel = activeOption?.label || 'Fault';
  const activeColor = activeOption?.color || '#06b6d4';

  const latestNonFuturePoint = useMemo(() => {
    if (!trendData || trendData.length === 0) return null;
    for (let i = trendData.length - 1; i >= 0; i -= 1) {
      if (trendData[i]?.all_faults !== null && trendData[i]?.all_faults !== undefined) {
        return trendData[i];
      }
    }
    return null;
  }, [trendData]);

  const totalSelectedObservations = Math.max(
    0,
    Number(getPointFaultCount(summary || latestNonFuturePoint, selectedFaultType) || 0)
  );

  const previousSelectedObservations = previousSummary || previousTrendData?.at(-1)
    ? Math.max(0, Number(getPointFaultCount(previousSummary || previousTrendData.at(-1), selectedFaultType) || 0))
    : null;

  const dailyChange = (() => {
    if (!Number.isFinite(previousSelectedObservations)) {
      return { direction: 'pending', label: '—', detail: 'Loading previous day' };
    }
    if (previousSelectedObservations === 0) {
      if (totalSelectedObservations === 0) {
        return { direction: 'flat', label: '0%', detail: 'vs previous day' };
      }
      return { direction: 'up', label: 'New', detail: 'previous day was zero' };
    }
    const percentage = (
      (totalSelectedObservations - previousSelectedObservations)
      / previousSelectedObservations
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

  const chartDataKey = selectedFaultType
    ? (selectedFaultType === 'ALL_FAULTS' ? 'all_faults' : selectedFaultType.toLowerCase())
    : 'total';

  const currentHourPoint = historicalHour !== undefined && historicalHour !== null
    ? getHistoricalTrendPoint(trendData, historicalHour)
    : null;
  const currentHourCount = currentHourPoint ? getPointFaultCount(currentHourPoint, selectedFaultType) : null;

  const maxHourValue = maxFaultHour ? Math.max(0, Number(getPointFaultCount(maxFaultHour, selectedFaultType) || 0)) : 0;

  return (
    <>
      {/* Floating Vertical Fault Perspective Menu / Legend */}
      <div
        className={`absolute top-3 z-20 flex w-44 flex-col gap-1 rounded-xl border border-slate-700/80 bg-[#080b10]/95 p-2 shadow-2xl backdrop-blur-md dark:border-slate-600/50 transition-[left] duration-500 ease-[cubic-bezier(0.16,1,0.3,1)] ${
          showZonesPanel ? 'left-[340px]' : 'left-[68px]'
        }`}
      >
        <div className="flex items-center justify-between border-b border-slate-800/80 pb-1.5 pt-0.5">
          <div className="flex items-center gap-1.5 text-[10px] font-black uppercase tracking-[0.15em] text-slate-400">
            <Layers className="h-3.5 w-3.5 text-cyan-400" />
            <span>Perspective</span>
          </div>
          {selectedFaultType && (
            <button
              onClick={() => setSelectedFaultType?.(null)}
              className="rounded px-1.5 py-0.5 text-[9px] font-bold text-slate-400 transition hover:bg-slate-800 hover:text-white"
              title="Clear 3D Hexagon Bars (Default clean view)"
            >
              Clear
            </button>
          )}
        </div>

        <div className="flex flex-col gap-1 pt-1">
          {HISTORICAL_FAULT_OPTIONS.map((opt) => {
            const isSelected = selectedFaultType === opt.key;
            return (
              <button
                key={opt.key}
                onClick={() => setSelectedFaultType?.(isSelected ? null : opt.key)}
                className={`flex w-full items-center gap-2 rounded-lg border px-2.5 py-1 text-left text-xs font-bold transition-all duration-200 active:scale-95 ${
                  isSelected
                    ? `${opt.activeBg} border-transparent font-black ring-1 ring-white/40`
                    : `${opt.badge} hover:bg-white/10 hover:text-white`
                }`}
                title={`Toggle 3D Hexagon Bars for ${opt.label}`}
              >
                <span className={`h-2 w-2 shrink-0 rounded-full ${isSelected ? 'bg-white' : opt.dot}`} />
                <span className="truncate">{opt.label}</span>
              </button>
            );
          })}
        </div>
      </div>

      {/* Left Sidebar: Area Selector */}
      <MapSidePanel
        side="left"
        width={320}
        isOpen={showZonesPanel}
        onOpen={() => setShowZonesPanel(true)}
        onClose={() => setShowZonesPanel(false)}
        onBack={selectedParliamentData ? onBackToAreas : null}
        title={selectedParliamentData ? selectedParliamentData.name : 'Select Area'}
        subtitle={selectedParliamentData
          ? `${(selectedParliamentData.nodeCount || selectedParliamentData.operationalStats?.total || 0).toLocaleString()} lanterns`
          : `${parliaments.length} areas · Historical`}
        openLabel="Show Areas"
        closeLabel="Hide Areas"
        surfaceClassName="dark:bg-[#080b10]"
      >
        {!selectedParliamentData && (
          <div className="shrink-0 border-b border-slate-300 bg-slate-100 p-2 dark:border-slate-500/40 dark:bg-black">
            <SidebarSearchInput
              value={searchQuery}
              onChange={setSearchQuery}
              placeholder="Search area..."
            />
          </div>
        )}

        <div ref={listScrollRef} className="custom-scrollbar min-h-0 flex-1 overflow-y-auto bg-slate-100 p-2 dark:bg-black">
          {filteredParliaments.map((parliament) => {
            const isSelected = selectedParliament === parliament.key;
            return (
              <ParliamentListRow
                key={parliament.key}
                parliament={parliament}
                isActive={isSelected}
                onSelect={() => selectParliament(isSelected ? null : parliament)}
              />
            );
          })}
        </div>
      </MapSidePanel>

      {/* Right Sidebar: Historical Trend & Overview */}
      <MapSidePanel
        side="right"
        width={340}
        isOpen={showTrendPanel}
        onOpen={() => setShowTrendPanel(true)}
        onClose={() => setShowTrendPanel(false)}
        onBack={selectedParliamentData ? onBackToAreas : null}
        title={selectedParliamentData ? selectedParliamentData.name : 'Historical Overview'}
        subtitle={formattedDate}
        openLabel="Show Trend"
        closeLabel="Hide Trend"
        surfaceClassName="dark:bg-[#080b10]"
      >
          <div className="shrink-0 border-b border-slate-300 bg-white p-3 dark:border-slate-500/40 dark:bg-[#111a2b]">
            <div className="relative mb-3 overflow-hidden rounded-xl border border-slate-700/80 bg-[#0b1426] px-3.5 py-3 shadow-lg shadow-slate-950/20">
              <span
                aria-hidden="true"
                className="absolute bottom-3 left-0 top-3 w-0.5 rounded-r-full"
                style={{ backgroundColor: activeColor }}
              />
              <div className="text-[9px] font-bold uppercase tracking-[0.16em] text-slate-400">
                {selectedFaultType ? `Confirmed ${activeFaultLabel} Outcomes` : 'Confirmed V2 Fault Outcomes'}
              </div>
              <div className="mt-1 flex flex-wrap items-end gap-x-3 gap-y-1">
                <strong className="text-[25px] font-black leading-none tracking-tight text-white">
                  {totalSelectedObservations.toLocaleString('en-MY')}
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
                Unique lanterns confirmed during the 24-hour period
                {authority === 'streetlight_rule_engine_v2' ? ' · Rule Engine V2' : ''}
              </div>
            </div>

            <div className="mb-2 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <span className="text-xs font-semibold uppercase tracking-wider text-slate-600 dark:text-slate-300">
                  {selectedFaultType ? `${activeFaultLabel} Confirmation Trend` : 'V2 Confirmation Trend'}
                </span>
                {isFetching && (
                  <span className="flex items-center gap-1.5 rounded-full bg-cyan-500/10 px-2 py-0.5 text-[9px] font-bold uppercase tracking-wider text-cyan-600 dark:text-cyan-400">
                    <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-cyan-500"></span>
                    Syncing
                  </span>
                )}
              </div>
              <div className="flex gap-2 text-[10px] font-bold">
                <span className="flex items-center gap-1">
                  <div className="h-2 w-2 rounded-full" style={{ backgroundColor: activeColor }} />
                  <span style={{ color: activeColor }}>{activeFaultLabel}</span>
                </span>
              </div>
            </div>

            <div className="relative h-[160px] w-full">
              {trendData && trendData.length > 0 ? (
                <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 1, height: 1 }}>
                  <LineChart data={trendData} onClick={handleChartClick} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                    <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.2)" />
                    <XAxis
                      dataKey="hour"
                      ticks={[7, 12, 18, 0, 6]}
                      tickFormatter={(hour) => `${String(hour).padStart(2, '0')}:00`}
                      axisLine={false}
                      tickLine={false}
                      tick={{ fontSize: 9, fill: '#64748b' }}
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
                      dataKey={chartDataKey}
                      name={activeFaultLabel}
                      stroke={activeColor}
                      strokeWidth={2}
                      dot={false}
                      activeDot={{ r: 4, strokeWidth: 0 }}
                      connectNulls={false}
                    />
                    {maxFaultHour && maxHourValue > 0 && (
                      <ReferenceDot
                        x={maxFaultHour.hour}
                        y={maxHourValue}
                        r={4}
                        fill={activeColor}
                        stroke="rgba(255, 255, 255, 0.5)"
                        strokeWidth={4}
                      />
                    )}
                    {historicalHour !== undefined && historicalHour !== null && currentHourCount !== null && (
                      <ReferenceDot
                        x={historicalHour}
                        y={Number(currentHourCount || 0)}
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
            {maxFaultHour && maxHourValue > 0 && (
              <div className="mt-2 flex items-center gap-2 rounded-lg bg-slate-800/80 px-2.5 py-1.5 text-xs text-slate-200 border border-slate-700">
                <AlertTriangle className="h-3.5 w-3.5" style={{ color: activeColor }} />
                <span>Peak confirmed at {maxFaultHour.time}: {maxHourValue} {activeFaultLabel.toLowerCase()}</span>
              </div>
            )}
            {!selectedFaultType && (
              <div className="mt-2 flex items-center gap-2 rounded-lg bg-cyan-950/30 border border-cyan-500/20 px-2.5 py-1.5 text-[11px] text-cyan-300">
                <span>💡 Click any fault type in the top-left menu to display 3D hexagon bars.</span>
              </div>
            )}
        </div>
      </MapSidePanel>
    </>
  );
}
