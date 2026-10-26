/* eslint-disable react/prop-types */
import { memo } from 'react';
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

/*
 * The confirmation trend, split out so recharts is not on the historical
 * panel's critical path.
 *
 * recharts builds a ~341 kB chunk. While the whole panel imported it, switching
 * to Historical could not render EITHER sidebar until that chunk arrived -- the
 * mode's Suspense boundary had nothing to show and the operator got a bare map.
 * Everything else in the panel (the headline number, the fault-type list, the
 * time control, the area list) needs none of it, so the chart loads on its own
 * and fills in behind them.
 */
function HistoricalTrendChart({
  trendData,
  chartDataKey,
  activeFaultLabel,
  activeColor,
  handleChartClick,
  maxFaultHour,
  maxHourValue,
  historicalHour,
  currentHourCount,
}) {
  return (

              <ResponsiveContainer width="100%" height="100%" minWidth={0} minHeight={0} initialDimension={{ width: 1, height: 1 }}>
                <LineChart data={trendData} onClick={handleChartClick} margin={{ top: 10, right: 10, left: -20, bottom: 0 }}>
                  <CartesianGrid strokeDasharray="3 3" vertical={false} stroke="rgba(148, 163, 184, 0.2)" />
                  <XAxis
                    dataKey="hour"
                    ticks={[18, 21, 0, 3, 6, 12]}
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
                    labelFormatter={(label) => `${String(label).padStart(2, '0')}:00 · V2 heartbeat issues`}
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
                    // No redraw animation: it replayed on every update (an
                    // hour step, a picked row) and cost main-thread time.
                    isAnimationActive={false}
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
  );
}

export default memo(HistoricalTrendChart);
