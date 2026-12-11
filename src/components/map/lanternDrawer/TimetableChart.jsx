/* eslint-disable react/prop-types */
/*
 * The lantern drawer's timetable chart.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */
import { useState } from 'react';
import {
  bucketTimetablePointsByHour,
  TIMETABLE_WINDOW_START_MIN,
} from '../../../features/map/timetableNightClock';
import {
  resolveFullLoadWatts,
  resolveTimetableNightKey,
  shouldUseDerivedDutySeries,
  toOutputPercent,
} from '../../../features/map/timetableActualSeries';
import {
  buildExpectedDayPoints,
  formatAxisTime,
  getRawActualHistoryPoints,
  getRawDerivedDutyPoints,
  TIMETABLE_WINDOW_END_MIN,
} from './drawerTelemetry';

function TimetableChart({
  stages,
  actualHistory,
  actualNode,
  actualAt,
  actualSeriesLabel = 'Reported dim',
  dutyHistoryRows,
  isNarrow,
}) {
  const [hoveredPoint, setHoveredPoint] = useState(null);

  const expectedPoints = buildExpectedDayPoints(stages);
  const reportedRaw = getRawActualHistoryPoints(actualHistory, actualNode, actualAt);
  const derivedRaw = getRawDerivedDutyPoints(dutyHistoryRows);
  /*
   * ONE night on the chart, chosen before anything is bucketed into hours.
   *
   * The heartbeat history window is two days wide, so these rows routinely
   * span two nights; the x axis is a single 18:00-to-18:00 clock and cannot
   * represent both. The night is taken from the newest STORED reading, so the
   * chart follows the data rather than the wall clock, and the live reading
   * joins it only when it falls in that same night -- it is one dot, and it
   * must not be able to discard a whole night of readings that predates it.
   */
  const nightKey = resolveTimetableNightKey({
    rowNightKeys: [...derivedRaw, ...reportedRaw.filter((point) => !point.synthetic)].map(
      (point) => point.nightKey,
    ),
    liveNightKey: reportedRaw.find((point) => point.synthetic)?.nightKey || null,
  });
  const onChartNight = (point) => !nightKey || point.nightKey === nightKey;
  const reportedPoints = bucketTimetablePointsByHour(
    reportedRaw.filter(onChartNight),
    'actual-hour',
  );
  const derivedPoints = bucketTimetablePointsByHour(derivedRaw.filter(onChartNight), 'duty-hour');
  /*
   * Whichever series actually covers the night wins. Both are bucketed to one
   * point per hour, so their lengths ARE the hours each one covers -- except
   * that the reported series also carries one synthetic point for the live
   * reading (see getRawActualHistoryPoints), which is not history and so does
   * not count towards its coverage.
   *
   * A reported dim level is better than LIT/UNLIT inferred from watts, so the
   * reported series still wins the moment it genuinely spans more hours. What
   * it may not do is replace a night of readings with the current one.
   *
   * A plain `reportedPoints.length <= 1` would count the synthetic point: a
   * lantern whose only stored dim level is the live one would score 2 and
   * win. Since that stored row lands a beat after the derived track (SELMOS
   * telemetry resolves to a single canonical row, and the non-SELMOS heartbeat
   * history yields almost nothing per lantern), the chart would draw the full
   * night and then drop to two dots at the live reading a second later.
   */
  const usingDerivedSeries = shouldUseDerivedDutySeries(reportedPoints, derivedPoints);
  /*
   * The derived track goes on the dim-level axis as percent of this lantern's
   * full output, scaled by its own draw during the profile's 100% hours (the
   * raw readings, not the hourly buckets, so every reading is a sample).
   *
   * Without that reference a lit reading has no honest percentage. An all-dark
   * night needs none -- standby is 0% at any scale -- but lit readings with no
   * reference leave the axis entirely and become an ON/OFF strip under the
   * plot, rather than a 0/100 line that reads as a dim level.
   */
  const fullLoadWatts = usingDerivedSeries
    ? resolveFullLoadWatts(derivedRaw.filter(onChartNight), expectedPoints)
    : null;
  const derivedAsStrip =
    usingDerivedSeries && fullLoadWatts === null && derivedPoints.some((point) => point.lit);
  const stripPoints = derivedAsStrip ? derivedPoints : [];
  const actualPoints = !usingDerivedSeries
    ? reportedPoints
    : derivedAsStrip
      ? []
      : derivedPoints.map((point) => ({
          ...point,
          value: toOutputPercent(point.watts, fullLoadWatts) ?? 0,
        }));
  const seriesLabel = !usingDerivedSeries
    ? actualSeriesLabel
    : derivedAsStrip
      ? 'Lit (from power)'
      : fullLoadWatts === null
        ? 'Output (from power)'
        : `Output ≈ power ÷ ${Math.round(fullLoadWatts)}W`;
  const viewWidth = 620;
  const viewHeight = 165;
  const stripHeight = 8;
  const padding = {
    top: 10,
    right: 14,
    bottom: derivedAsStrip ? 22 + stripHeight + 4 : 22,
    left: 38,
  };
  const plotWidth = viewWidth - padding.left - padding.right;
  const plotHeight = viewHeight - padding.top - padding.bottom;

  if (expectedPoints.length < 2) {
    return (
      <div className="rounded-lg border border-slate-200/70 bg-slate-50/60 px-2.5 py-5 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        Not enough timetable points to draw chart.
      </div>
    );
  }

  const start = TIMETABLE_WINDOW_START_MIN;
  const end = TIMETABLE_WINDOW_END_MIN;
  const span = Math.max(1, end - start);
  const xFor = (minutes) => padding.left + ((minutes - start) / span) * plotWidth;
  const yFor = (value) => padding.top + ((100 - value) / 100) * plotHeight;
  const stepped = expectedPoints.reduce((path, point, index) => {
    const x = xFor(point.minutes);
    const y = yFor(point.value);
    if (index === 0) return `M ${x} ${y}`;
    return `${path} H ${xFor(point.minutes)} V ${y}`;
  }, '');
  const baselineY = yFor(0);
  const areaPath = `${stepped} V ${baselineY} H ${xFor(expectedPoints[0].minutes)} Z`;
  // Stepped, like the expected line: a reading holds until the next one. A
  // straight segment between an unlit hour and a lit one would draw a ramp
  // that looks like a dimming curve and is only interpolation.
  const actualPath = actualPoints.reduce((path, point, index) => {
    const x = xFor(point.minutes);
    const y = yFor(point.value);
    return index === 0 ? `M ${x} ${y}` : `${path} H ${x} V ${y}`;
  }, '');
  const stripY = baselineY + 4;
  const stripSegments = stripPoints.map((point, index) => {
    const next = stripPoints[index + 1];
    const until = next ? next.minutes : Math.min(end, point.minutes + 60);
    return { point, x: xFor(point.minutes), width: Math.max(1, xFor(until) - xFor(point.minutes)) };
  });
  const yTicks = [100, 75, 50, 25, 0];
  const xTicks = Array.from({ length: 9 }, (_, index) => start + index * 180).filter(
    (_, index, array) => !isNarrow || index === 0 || index === array.length - 1 || index % 2 === 0,
  );
  const latestActual = actualPoints[actualPoints.length - 1] || null;
  const latestStrip = stripPoints[stripPoints.length - 1] || null;

  return (
    <div className="flex h-full min-h-[140px] sm:min-h-0 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 dark:bg-slate-950/45">
      <svg
        viewBox={`0 0 ${viewWidth} ${viewHeight}`}
        className="block min-h-0 flex-1 w-full"
        role="img"
        aria-label="24 hour expected profile and actual output chart"
      >
        <defs>
          <linearGradient id="timetable-area" x1="0" x2="0" y1="0" y2="1">
            <stop offset="0%" stopColor="#38bdf8" stopOpacity="0.42" />
            <stop offset="100%" stopColor="#f59e0b" stopOpacity="0.08" />
          </linearGradient>
        </defs>
        <rect x="0" y="0" width={viewWidth} height={viewHeight} rx="14" fill="transparent" />
        {yTicks.map((tick) => (
          <g key={`y-${tick}`}>
            <line
              x1={padding.left}
              x2={viewWidth - padding.right}
              y1={yFor(tick)}
              y2={yFor(tick)}
              stroke="currentColor"
              className="text-slate-300/70 dark:text-slate-800"
              strokeWidth="1"
            />
            <text
              x={padding.left - 8}
              y={yFor(tick) + 3.5}
              textAnchor="end"
              className="fill-slate-500 text-[10px] font-extrabold dark:fill-slate-400"
            >
              {tick}%
            </text>
          </g>
        ))}
        {xTicks.map((tick) => (
          <g key={`x-${tick}`}>
            <line
              x1={xFor(tick)}
              x2={xFor(tick)}
              y1={padding.top}
              y2={baselineY}
              stroke="currentColor"
              className="text-slate-300/50 dark:text-slate-800/80"
              strokeWidth="1"
            />
            <text
              x={xFor(tick)}
              y={viewHeight - 6}
              textAnchor="middle"
              className="fill-slate-400 dark:fill-slate-200 text-[10px] font-bold"
            >
              {formatAxisTime(tick)}
            </text>
          </g>
        ))}

        <path d={areaPath} fill="url(#timetable-area)" />
        <path
          d={stepped}
          fill="none"
          stroke="#22d3ee"
          strokeWidth="3"
          strokeLinecap="round"
          strokeLinejoin="round"
        />

        {actualPath && (
          <path
            d={actualPath}
            fill="none"
            stroke="#f59e0b"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        )}
        {actualPoints.map((point) => {
          const isHovered = hoveredPoint?.key === point.key;
          return (
            <circle
              key={point.key}
              cx={xFor(point.minutes)}
              cy={yFor(point.value)}
              r={isHovered ? '5' : '3.5'}
              fill="#020617"
              stroke="#f59e0b"
              strokeWidth={isHovered ? '2.5' : '2'}
              className="transition-all duration-200 ease-out"
            />
          );
        })}

        {latestActual && (
          <g>
            <line
              x1={xFor(latestActual.minutes)}
              x2={xFor(latestActual.minutes)}
              y1={padding.top}
              y2={baselineY}
              stroke="#f59e0b"
              strokeWidth="1.5"
              strokeDasharray="5 5"
              strokeLinecap="round"
            />
            <circle
              cx={xFor(latestActual.minutes)}
              cy={yFor(latestActual.value)}
              r="6"
              fill="#020617"
              stroke="#f59e0b"
              strokeWidth="2.5"
            />
            <text
              x={xFor(latestActual.minutes)}
              y={Math.max(padding.top + 10, yFor(latestActual.value) - 8)}
              textAnchor="middle"
              className="fill-amber-400 text-[10px] font-black"
            >
              Latest
            </text>
          </g>
        )}

        {/* Render Points & Interaction Layers */}
        {expectedPoints.map((point) => {
          const isHovered = hoveredPoint?.key === point.key;
          return (
            <g key={`point-${point.label}-${point.minutes}`}>
              {/* Visible Chart Dot */}
              <circle
                cx={xFor(point.minutes)}
                cy={yFor(point.value)}
                r={isHovered ? '5.5' : '4'}
                fill="#020617"
                stroke="#22d3ee"
                strokeWidth={isHovered ? '2.5' : '2'}
                className="transition-all duration-200 ease-out"
              />

              {/* Invisible Hover Target (Larger radius for easier targeting) */}
              <circle
                cx={xFor(point.minutes)}
                cy={yFor(point.value)}
                r="14"
                fill="transparent"
                className="cursor-pointer"
                onMouseEnter={() =>
                  setHoveredPoint({ ...point, x: xFor(point.minutes), y: yFor(point.value) })
                }
                onMouseLeave={() => setHoveredPoint(null)}
              />
            </g>
          );
        })}

        {actualPoints.map((point) => (
          <circle
            key={`actual-hit-${point.key}`}
            cx={xFor(point.minutes)}
            cy={yFor(point.value)}
            r="13"
            fill="transparent"
            className="cursor-pointer"
            onMouseEnter={() =>
              setHoveredPoint({
                ...point,
                x: xFor(point.minutes),
                y: yFor(point.value),
                // A derived point states the reading it was derived FROM, so it
                // can never be read as a dim level the lantern reported.
                label: point.derived ? `P = ${point.watts.toFixed(1)}W` : 'Actual',
                dim: point.derived && !point.lit ? `${point.value}% (standby)` : `${point.value}%`,
                series: 'actual',
              })
            }
            onMouseLeave={() => setHoveredPoint(null)}
          />
        ))}

        {stripSegments.map(({ point, x, width }) => (
          <rect
            key={`strip-${point.key}`}
            x={x}
            y={stripY}
            width={width}
            height={stripHeight}
            rx="1.5"
            fill={point.lit ? '#f59e0b' : '#334155'}
            className="cursor-pointer"
            onMouseEnter={() =>
              setHoveredPoint({
                ...point,
                x: x + width / 2,
                y: stripY,
                value: 0,
                label: `P = ${point.watts.toFixed(1)}W`,
                dim: point.lit ? 'Lit' : 'Unlit',
                series: 'actual',
              })
            }
            onMouseLeave={() => setHoveredPoint(null)}
          />
        ))}

        {/* Dynamic Tooltip inside SVG */}
        {hoveredPoint &&
          (() => {
            const tooltipWidth = 170;
            const isHigh = hoveredPoint.value > 80; // Detect if point is too close to the top
            const isActual = hoveredPoint.series === 'actual';

            // Edge detection to prevent clipping off the sides
            let tooltipX = hoveredPoint.x - tooltipWidth / 2;
            if (tooltipX < 10) tooltipX = 10;
            if (tooltipX + tooltipWidth > viewWidth - 10) tooltipX = viewWidth - tooltipWidth - 10;

            // Flip the tooltip below the point if it's near 100% brightness
            const tooltipY = isHigh ? hoveredPoint.y + 10 : hoveredPoint.y - 56;

            return (
              <foreignObject
                x={tooltipX}
                y={tooltipY}
                width={tooltipWidth}
                height="52"
                className="pointer-events-none transition-all duration-100 ease-out"
              >
                <div
                  className={`flex h-full w-full px-2 ${isHigh ? 'items-start' : 'items-end'} ${tooltipX === 10 ? 'justify-start' : tooltipX === viewWidth - tooltipWidth - 10 ? 'justify-end' : 'justify-center'}`}
                >
                  <div className="flex flex-col gap-1 rounded-md border border-slate-700/80 bg-[#1e2330]/95 px-2 py-1.5 shadow-xl backdrop-blur-md dark:border-slate-700/80 dark:bg-slate-900/95">
                    <div className="text-[11px] font-black leading-none text-white">
                      {hoveredPoint.dateLabel
                        ? `${hoveredPoint.dateLabel} ${hoveredPoint.time}`
                        : hoveredPoint.time}
                    </div>
                    <div className="flex items-center gap-1.5 text-[9px] font-bold text-slate-300">
                      <span
                        className={`h-2 w-2 shrink-0 rounded-[2px] ${isActual ? 'bg-amber-500' : 'bg-[#38bdf8]'}`}
                      ></span>
                      <span>
                        {isActual ? seriesLabel : 'Expected'}: {hoveredPoint.dim}{' '}
                        <span className="font-normal text-slate-400">({hoveredPoint.label})</span>
                      </span>
                    </div>
                  </div>
                </div>
              </foreignObject>
            );
          })()}
      </svg>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-0.5 border-t border-slate-200/70 px-2 py-1 text-[9px] font-black uppercase tracking-[0.06em] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        <span className="inline-flex items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-cyan-400" />
          Expected dim
        </span>
        <span className="inline-flex min-w-0 items-center gap-1.5">
          <span className="h-2 w-2 shrink-0 rounded-full bg-amber-500" />
          <span className="min-w-0">
            {seriesLabel}
            <span className="normal-case tracking-normal text-slate-400 dark:text-slate-500">
              {derivedAsStrip ? (
                <>
                  {' · '}
                  {stripPoints.length} point{stripPoints.length === 1 ? '' : 's'} · no 100% reading
                  to scale by
                  {latestStrip
                    ? ` · latest ${latestStrip.lit ? 'lit' : 'unlit'} @ ${latestStrip.dateLabel ? `${latestStrip.dateLabel} ` : ''}${latestStrip.time}`
                    : ''}
                </>
              ) : (
                <>
                  {' · '}
                  {actualPoints.length
                    ? `${actualPoints.length} point${actualPoints.length === 1 ? '' : 's'}`
                    : '--'}
                  {latestActual
                    ? ` · latest ${latestActual.value}% @ ${latestActual.dateLabel ? `${latestActual.dateLabel} ` : ''}${latestActual.time}`
                    : ''}
                </>
              )}
            </span>
          </span>
        </span>
      </div>
    </div>
  );
}

export { TimetableChart };
