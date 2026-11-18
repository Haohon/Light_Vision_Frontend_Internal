/* eslint-disable react/prop-types */
/*
 * The lantern drawer's electrical history chart, its tooltip and its schedule band labels.
 *
 * Moved verbatim out of LanternDetailsDrawer.jsx.
 */
import {
  CartesianGrid,
  Label,
  Line,
  LineChart,
  ReferenceArea,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { getMalaysiaDateParts, NIGHT_WINDOW_MS } from '../../../features/map/timetableNightClock';
import { formatHistoryMetric, getNightWindowStart } from './drawerTelemetry';
import { buildScheduleBands, getFixedScale, POWER_SCALE, VOLTAGE_SCALE } from './electricalHistory';
import { ackMeaning, isEventAck } from '../../../features/map/lanternTelemetryTable';

const ElectricalHistoryTooltip = ({ active, payload }) => {
  if (!active || !payload?.length) return null;
  const point = payload[0]?.payload;
  if (!point) return null;

  const readings = [
    ['Voltage', formatHistoryMetric(point.voltage, 2, 'V')],
    ['Current', formatHistoryMetric(point.current, 3, 'A')],
    ['Power', formatHistoryMetric(point.power, 2, 'W')],
    [
      point.powerFactorSource === 'derived' ? 'Power Factor *' : 'Power Factor',
      formatHistoryMetric(point.powerFactor, 3),
    ],
  ];

  // A node event (E1 power up, E2 power cut, E3 fault, E4 manual override)
  // gets a red dot in the card's top-right corner, right of the time (user,
  // 4 Nov); a routine H1 / H2 heartbeat gets none.
  const event = isEventAck(point.ackCode);
  return (
    <div className="min-w-[148px] rounded-lg border border-cyan-400/40 bg-slate-950/95 px-2.5 py-2 text-white shadow-2xl backdrop-blur-md">
      <div className="mb-1.5 flex items-center gap-1.5 border-b border-slate-700 pb-1 text-[10px] font-black uppercase tracking-[0.08em] text-cyan-300">
        <span>
          {point.dateLabel} · {point.timestamp}
        </span>
        {event && (
          <span
            role="img"
            aria-label={`${point.ackCode} ${ackMeaning(point.ackCode) || ''}`.trim()}
            className="ml-auto h-1.5 w-1.5 shrink-0 rounded-full bg-rose-500 shadow-[0_0_6px_rgba(244,63,94,0.8)]"
          />
        )}
      </div>
      <div className="space-y-1">
        {readings.map(([label, value]) => (
          <div key={label} className="flex items-center justify-between gap-3 text-[11px]">
            <span className="font-bold text-slate-300">{label}</span>
            <span className="font-black text-white">{value}</span>
          </div>
        ))}
      </div>
      {point.powerFactorSource === 'derived' && (
        <div className="mt-1.5 border-t border-slate-700 pt-1 text-[9px] font-bold uppercase tracking-[0.05em] text-slate-400">
          * derived from P / (V &times; I)
        </div>
      )}
    </div>
  );
};

/*
 * Recharts centres a ReferenceArea's built-in label whatever `position` it is
 * given, which makes the ON and OFF captions overprint each other as soon as
 * the ON band ends near the middle of a ~360px-wide drawer chart. Rendering
 * the caption ourselves anchors each one to the OUTER edge of its own band and
 * lets it fall back to a shorter wording (or drop out entirely) when the band
 * is too narrow to read.
 */
const BAND_LABEL_CHAR_WIDTH = 5.9;
const BAND_LABEL_PADDING = 5;
const BAND_GLYPH_SIZE = 9;
const BAND_GLYPH_GAP = 3;

/*
 * Drawn as paths rather than as emoji: SVG text in this chart has no
 * guaranteed emoji font, and a tofu box next to the caption reads worse than
 * no glyph at all. Both are on a 24-unit grid so they scale together.
 */
const ScheduleBandGlyph = ({ glyph, x, y, fill }) => (
  <g
    transform={`translate(${x} ${y}) scale(${BAND_GLYPH_SIZE / 24})`}
    fill="none"
    stroke={fill}
    strokeWidth="3"
    strokeLinecap="round"
    strokeLinejoin="round"
  >
    {glyph === 'moon' ? (
      <path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9Z" fill={fill} stroke="none" />
    ) : (
      <>
        <circle cx="12" cy="12" r="5" fill={fill} stroke="none" />
        <path
          strokeWidth="3.2"
          d="M12 1.8v2.6M12 19.6v2.6M4.2 4.2l1.9 1.9M17.9 17.9l1.9 1.9M1.8 12h2.6M19.6 12h2.6M6.1 17.9l-1.9 1.9M19.8 4.2l-1.9 1.9"
        />
      </>
    )}
  </g>
);

const ScheduleBandLabel = ({ viewBox, options = [], fill, align = 'start', glyph = null }) => {
  const { x = 0, y = 0, width = 0 } = viewBox || {};
  const glyphWidth = glyph ? BAND_GLYPH_SIZE + BAND_GLYPH_GAP : 0;
  const usableWidth = width - BAND_LABEL_PADDING * 2 - glyphWidth;
  const text = options.find((option) => option.length * BAND_LABEL_CHAR_WIDTH <= usableWidth);
  if (!text) return null;

  // Glyph and caption are placed as one block so `align` positions both.
  const blockWidth = glyphWidth + text.length * BAND_LABEL_CHAR_WIDTH;
  const blockStart =
    align === 'end' ? x + width - BAND_LABEL_PADDING - blockWidth : x + BAND_LABEL_PADDING;
  /*
   * Above the plot, in the chart's top margin -- not inside the band. Voltage,
   * and a healthy lantern's power, run high across the whole scheduled-ON
   * period, so a caption drawn inside the band is printed straight through
   * the series and their dots.
   */
  const baseline = y - 9;

  return (
    <g>
      {glyph && (
        <ScheduleBandGlyph
          glyph={glyph}
          x={blockStart}
          y={baseline - BAND_GLYPH_SIZE + 1}
          fill={fill}
        />
      )}
      <text
        x={blockStart + glyphWidth}
        y={baseline}
        textAnchor="start"
        fill={fill}
        fontSize={9}
        fontWeight={800}
        letterSpacing="0.06em"
      >
        {text}
      </text>
    </g>
  );
};

function ElectricalHistoryChart({
  rows = [],
  selectedNight = '',
  scheduleOnMinutes = null,
  scheduleOffMinutes = null,
}) {
  const chartRows = rows.filter((row) => !selectedNight || row.nightKey === selectedNight);

  if (!chartRows.length) {
    return (
      <div className="grid min-h-[100px] flex-1 place-items-center rounded-lg border border-slate-200/70 bg-slate-50/60 px-3 text-center text-xs font-bold text-slate-500 dark:border-slate-800 dark:bg-slate-950/40 dark:text-slate-400">
        No electrical readings were recorded in this 18:00 to 18:00 window.
      </div>
    );
  }

  const windowStart = getNightWindowStart(selectedNight || chartRows[0].nightKey);
  const windowEnd = windowStart + NIGHT_WINDOW_MS;
  // Fixed, not fitted to these readings: a faulty lamp's few watts stay along
  // the floor instead of being drawn as high as the supply voltage.
  const voltageScale = getFixedScale(
    chartRows.map((row) => row.voltage),
    VOLTAGE_SCALE,
  );
  const powerScale = getFixedScale(
    chartRows.map((row) => row.power),
    POWER_SCALE,
  );
  // Nine ticks, three hours apart: 18, 21, 00, 03, 06, 09, 12, 15, 18.
  const timeTicks = Number.isFinite(windowStart)
    ? Array.from({ length: 9 }, (_, index) => windowStart + index * 3 * 60 * 60 * 1000)
    : undefined;
  const scheduleBands = Number.isFinite(windowStart)
    ? buildScheduleBands(windowStart, scheduleOnMinutes, scheduleOffMinutes)
    : { on: null, off: null };

  return (
    // Same card as the Active Timetable's chart, so the two read as one family
    // when the tabs are switched: same frame, same 18:00-to-18:00 axis, same
    // legend strip along the bottom.
    <div className="flex min-h-0 flex-1 flex-col overflow-hidden rounded-lg border border-amber-400/25 bg-slate-50/80 px-1 pt-1 dark:bg-slate-950/45">
      {/* The plot takes whatever height is left after the header, the date row
          and the legend, so the panel never scrolls: a fixed height here is
          what pushed the legend below the fold. min-h keeps it readable if the
          drawer is ever made very short. */}
      <div className="min-h-[100px] w-full flex-1">
        {/* A positive initial size: the default (-1 x -1) makes Recharts log a
            "width(-1) and height(-1)" warning on every mount before it has
            measured the box. */}
        <ResponsiveContainer width="100%" height="100%" initialDimension={{ width: 1, height: 1 }}>
          <LineChart data={chartRows} margin={{ top: 20, right: 6, bottom: 8, left: 6 }}>
            {/* Tied to the voltage axis, or the grid finds no y axis and draws
                only the plot's edges. The power ticks are the same five steps,
                so each line serves both axes. */}
            <CartesianGrid
              yAxisId="voltage"
              strokeDasharray="3 3"
              stroke="rgba(148,163,184,0.18)"
            />
            <XAxis
              dataKey="timestampMs"
              type="number"
              domain={
                Number.isFinite(windowStart) ? [windowStart, windowEnd] : ['dataMin', 'dataMax']
              }
              ticks={timeTicks}
              tickFormatter={(value) => getMalaysiaDateParts(Number(value))?.timeLabel || ''}
              tick={{ fill: '#94a3b8', fontSize: 9, fontWeight: 700 }}
              axisLine={{ stroke: 'rgba(148,163,184,0.25)' }}
              tickLine={false}
              /*
               * The nine 3-hourly labels are the point of this axis, so they
               * are pinned with interval={0}: Recharts' own overlap avoidance
               * drops them unevenly at drawer width (18:00, 21:00, 03:00,
               * 09:00 ...), which reads as missing data rather than as a
               * thinned axis. A 9px label keeps all nine clear of each other.
               */
              interval={0}
            />
            <YAxis
              yAxisId="voltage"
              orientation="left"
              domain={voltageScale.domain}
              ticks={voltageScale.ticks}
              interval={0}
              tickFormatter={(value) => `${value}V`}
              tick={{ fill: '#38bdf8', fontSize: 10, fontWeight: 800 }}
              axisLine={{ stroke: '#38bdf8', strokeOpacity: 0.5 }}
              tickLine={false}
              width={46}
            >
              <Label
                value="Voltage (V)"
                angle={-90}
                position="insideLeft"
                style={{ fill: '#38bdf8', fontSize: 9, fontWeight: 800, textAnchor: 'middle' }}
              />
            </YAxis>
            <YAxis
              yAxisId="power"
              orientation="right"
              domain={powerScale.domain}
              ticks={powerScale.ticks}
              interval={0}
              tickFormatter={(value) => `${value}W`}
              tick={{ fill: '#f59e0b', fontSize: 10, fontWeight: 800 }}
              axisLine={{ stroke: '#f59e0b', strokeOpacity: 0.5 }}
              tickLine={false}
              width={46}
            >
              <Label
                value="Power (W)"
                angle={90}
                position="insideRight"
                style={{ fill: '#f59e0b', fontSize: 9, fontWeight: 800, textAnchor: 'middle' }}
              />
            </YAxis>
            {/* Shading sits before the lines so it paints behind them. */}
            {scheduleBands.on && (
              <ReferenceArea
                yAxisId="voltage"
                x1={scheduleBands.on.x1}
                x2={scheduleBands.on.x2}
                fill="#22d3ee"
                fillOpacity={0.1}
                stroke="#22d3ee"
                strokeOpacity={0.28}
                strokeDasharray="3 3"
                label={
                  <ScheduleBandLabel
                    options={['SCHEDULED ON PERIOD', 'SCHEDULED ON', 'ON']}
                    fill="#67e8f9"
                    align="start"
                    glyph="moon"
                  />
                }
              />
            )}
            {scheduleBands.off && (
              <ReferenceArea
                yAxisId="voltage"
                x1={scheduleBands.off.x1}
                x2={scheduleBands.off.x2}
                fill="none"
                stroke="none"
                label={
                  <ScheduleBandLabel
                    options={['SCHEDULED OFF PERIOD', 'SCHEDULED OFF', 'OFF']}
                    fill="#94a3b8"
                    align="end"
                    glyph="sun"
                  />
                }
              />
            )}
            <Tooltip
              content={<ElectricalHistoryTooltip />}
              cursor={{ stroke: '#22d3ee', strokeDasharray: '4 4' }}
              wrapperStyle={{ outline: 'none', zIndex: 50 }}
            />
            <Line
              yAxisId="voltage"
              type="monotone"
              dataKey="voltage"
              stroke="#38bdf8"
              strokeWidth={2}
              dot={{ r: 2.5, fill: '#0f172a', strokeWidth: 1.5 }}
              activeDot={{ r: 5, strokeWidth: 2 }}
              connectNulls
              name="Voltage"
            />
            <Line
              yAxisId="power"
              type="monotone"
              dataKey="power"
              stroke="#f59e0b"
              strokeWidth={2}
              dot={{ r: 2.5, fill: '#0f172a', strokeWidth: 1.5 }}
              activeDot={{ r: 5, strokeWidth: 2 }}
              connectNulls
              name="Power"
            />
          </LineChart>
        </ResponsiveContainer>
      </div>
      <div className="flex shrink-0 flex-wrap items-center gap-x-3 gap-y-1 border-t border-slate-200/70 px-2 py-1 text-[9px] font-black uppercase tracking-[0.06em] text-slate-500 dark:border-slate-800 dark:text-slate-400">
        {[
          ['Voltage (V)', '#38bdf8'],
          ['Power (W)', '#f59e0b'],
        ].map(([label, color]) => (
          <span key={label} className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full" style={{ backgroundColor: color }} />
            {label}
          </span>
        ))}
        <span className="normal-case tracking-normal text-slate-400 dark:text-slate-500">
          Hover a point for current and power factor
        </span>
        <span className="ml-auto normal-case tracking-normal text-slate-400 dark:text-slate-500">
          {chartRows.length} heartbeat{chartRows.length === 1 ? '' : 's'}
        </span>
      </div>
    </div>
  );
}

export { ElectricalHistoryChart };
