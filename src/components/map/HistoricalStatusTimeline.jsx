/* eslint-disable react/prop-types */
/*
 * Historical Status Timeline -- the 24-hour band the Historical page shows for
 * the lantern an operator has opened.
 *
 * Four things, in this order down the panel: the transitions worth noticing,
 * the band itself with one marker per heartbeat, the clock the band runs on,
 * and what it all adds up to. The model behind it lives in
 * features/map/historicalStatusTimeline.js; this file is presentation only.
 *
 * Pointer handling is on the TRACK, not on the markers. See
 * findNearestPointIndex for why: at a heartbeat every ~15 minutes the markers
 * are ~12px apart on a drawer-width track, and per-marker hit targets make the
 * densest stretches the hardest to inspect. Hover previews a heartbeat, click
 * pins it, and the arrow keys walk the pinned selection so the panel is usable
 * without a pointer at all.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Activity } from 'lucide-react';
import {
  EDGE_CLAMP_RATIO,
  TIMELINE_STATES,
  TIMELINE_STATE_META,
  TIMELINE_STATE_NO_DATA,
  buildHistoricalStatusTimeline,
  buildTimelineTicks,
  findNearestPointIndex,
  formatTimelineClock,
  formatTimelineDuration,
  formatTimelineStamp,
  placeTransitionLabels,
} from '../../features/map/historicalStatusTimeline';
import { OPERATIONAL_STATUS_FAULT, OPERATIONAL_STATUS_ON } from '../../features/map/mapConstants';
import { getStreetlightRuleLabelFor } from '../../utils/streetlightRulePresentation';
import { shownRuleId } from '../../utils/controllerFault';
import { LAMP_DARK_BELOW_W, LANTERN_FAULT_CLEAR_W } from '../../utils/engineLampBand';

const NO_DATA_FILL =
  'repeating-linear-gradient(135deg, rgba(100,116,139,0.38) 0 5px, rgba(100,116,139,0.1) 5px 10px)';

const segmentBackground = (state) =>
  state === TIMELINE_STATE_NO_DATA ? NO_DATA_FILL : TIMELINE_STATE_META[state].color;

// How long the band waits for the rule engine's fault spans before it is drawn
// from the heartbeats alone (with a note). They take 20-200 ms, 1.6 s at worst
// seen (6AA2, 27 Nov 2026).
const RULE_WAIT_MS = 5000;

const formatMetric = (value, digits, unit) =>
  Number.isFinite(value) ? `${value.toFixed(digits)}${unit ? ` ${unit}` : ''}` : '--';

function StateLegend() {
  return (
    <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
      {TIMELINE_STATES.map((state) => (
        <span
          key={state}
          className="flex items-center gap-1 text-[9.5px] font-black uppercase tracking-[0.06em] text-slate-500 dark:text-slate-400"
        >
          <span
            className="h-2.5 w-2.5 shrink-0 rounded-full"
            style={{
              background: segmentBackground(state),
              border: state === TIMELINE_STATE_NO_DATA ? '1px solid rgba(100,116,139,0.6)' : 'none',
            }}
          />
          {TIMELINE_STATE_META[state].label}
        </span>
      ))}
      <span className="flex items-center gap-1 text-[9.5px] font-black uppercase tracking-[0.06em] text-cyan-700 dark:text-cyan-300">
        <span className="h-2 w-2 shrink-0 rotate-45 border border-cyan-400 bg-cyan-300/80" />
        Heartbeat
      </span>
    </div>
  );
}

/*
 * The evidence card. Spec point 3: what a marker shows is the telemetry the
 * classifier was handed, read back off the classification itself, so the
 * numbers and the colour of the band under them can never come from two
 * different readings.
 */
/*
 * Rendered into <body>, not into the panel.
 *
 * The drawer clips: its <section> is `overflow-hidden` and its body scrolls,
 * so a tooltip anchored inside the band is cut off by whichever edge it
 * reaches -- above the header on one side, below the summary tiles on the
 * other, and a reader had to scroll a drawer to see a hover. A portal escapes
 * both, which is also what lets the card sit ABOVE the band over the map,
 * where it belongs: the band is at the top of the panel and the space above
 * it is the map, not more panel.
 */
/*
 * Where the portalled card is mounted.
 *
 * NOT document.body. Tailwind's dark mode is class-based and the `dark` class
 * lives on App's root <div>, so a card portalled to <body> renders in light
 * theme inside a dark app. The theme root is also not a clipping context --
 * the drawer is, because `backdrop-filter` makes it a containing block for
 * fixed descendants, which is what cut the card off in the first place.
 */
const resolveTooltipHost = () => {
  if (typeof document === 'undefined') return null;
  return document.querySelector('.theme-dark, .theme-light') || document.body;
};

// Tri-state per the workbook's lamp_ctrl column, not a flag.
const LAMP_CONTROL_LABELS = Object.freeze({ 0: 'OFF', 1: 'ON', 2: 'DIM' });

const TOOLTIP_WIDTH = 214;
const TOOLTIP_GAP = 10;
const VIEWPORT_MARGIN = 8;

function HeartbeatTooltip({ point, pinned, anchor }) {
  const meta = TIMELINE_STATE_META[point.state];
  const t = point.telemetry;
  // lamp_ctrl is TRI-state per the workbook (0 OFF, 1 ON, 2 DIM), not a flag.
  // Reading it as truthy labelled every DIM reading as ON.
  const lampControl =
    LAMP_CONTROL_LABELS[t.lampCtrl] ?? (t.lampCtrl === null ? '--' : `code ${t.lampCtrl}`);
  const rows = [
    ['ACK code', t.ackMeaning ? `${t.ackCode || '--'} · ${t.ackMeaning}` : t.ackCode || '--'],
    // The two registers that decide whether a lit lantern is doing its job or
    // holding a relay closed. Shown because the verdict above turns on them.
    ['Lamp control', lampControl],
    ['ZCD', t.zcd === null ? '--' : String(t.zcd)],
    ['Vrms', formatMetric(t.vrms, 2, 'V')],
    ['Irms', formatMetric(t.irms, 3, 'A')],
    ['Power', formatMetric(t.power, 2, 'W')],
    [t.pfSource === 'derived' ? 'Power factor (derived)' : 'Power factor', formatMetric(t.pf, 3)],
    ['Feed', t.source || '--'],
  ];

  /*
   * The rest of the controller's status byte, rendered only where the reading
   * actually carries it.
   *
   * A SELMOS-sourced row has none of this, and ~93% of stored observations are
   * SELMOS copies -- printing the whole set unconditionally would add eight
   * rows of "--" to the card that is open most of the time. Where the reading
   * IS a controller heartbeat, these are what make it readable as an event.
   */
  const controllerRows = [
    t.acStatus !== null && ['AC supply', t.acStatus ? 'Present' : 'Absent'],
    // The bit as sent: a 0 alone is not a fault (user, 29 Oct). The rule
    // engine's layer 3 decides, and its verdict is the box above.
    t.vsensor !== null && ['Voltage sensor', t.vsensor > 0 ? 'OK' : 'Reports 0'],
    t.brightnessPct !== null && ['Brightness', `${Math.round(t.brightnessPct)} %`],
    t.dcRailV !== null && ['Controller DC rail', formatMetric(t.dcRailV, 3, 'V')],
    t.autoProfile !== null && ['Timetable profile', `P${t.autoProfile}`],
    t.gpsTimefix !== null && [
      'GPS fix',
      t.hdop ? `${t.gpsTimefix} · HDOP ${t.hdop}` : String(t.gpsTimefix),
    ],
    (t.messageId || t.queueMsg !== null) && [
      'Msg / queued',
      `${t.messageId ?? '--'} / ${t.queueMsg ?? '--'}`,
    ],
  ].filter(Boolean);
  const host = resolveTooltipHost();
  if (!anchor || !host) return null;

  // Above the band by default. Flip below only when there is genuinely no
  // room, which on this layout means the drawer has been dragged near the top
  // of the viewport.
  const viewportWidth = window.innerWidth || 0;
  const placeBelow = anchor.top - TOOLTIP_GAP < anchor.estimatedHeight + VIEWPORT_MARGIN;
  const left = Math.min(
    Math.max(anchor.x - TOOLTIP_WIDTH / 2, VIEWPORT_MARGIN),
    Math.max(VIEWPORT_MARGIN, viewportWidth - TOOLTIP_WIDTH - VIEWPORT_MARGIN),
  );

  return createPortal(
    <div
      className={`pointer-events-none fixed z-[210] rounded-lg border-2 bg-white p-2 shadow-[0_18px_48px_-12px_rgba(2,6,23,0.75)] dark:bg-slate-950 ${
        pinned ? 'border-cyan-400' : 'border-cyan-400/60'
      }`}
      style={{
        width: TOOLTIP_WIDTH,
        left,
        ...(placeBelow
          ? { top: anchor.bottom + TOOLTIP_GAP }
          : {
              bottom: Math.max(
                VIEWPORT_MARGIN,
                (window.innerHeight || 0) - anchor.top + TOOLTIP_GAP,
              ),
            }),
      }}
      role="tooltip"
    >
      {/* Points back at the marker. The card is clamped to the viewport, so
          the caret tracks the anchor independently of where the card landed. */}
      <span
        aria-hidden="true"
        className={`absolute h-2.5 w-2.5 rotate-45 bg-white dark:bg-slate-950 ${
          pinned ? 'border-cyan-400' : 'border-cyan-400/60'
        } ${placeBelow ? '-top-[6px] border-l-2 border-t-2' : '-bottom-[6px] border-b-2 border-r-2'}`}
        style={{ left: Math.min(Math.max(anchor.x - left - 4, 10), TOOLTIP_WIDTH - 18) }}
      />
      <div className="flex items-center justify-between gap-2">
        <span className="text-[9px] font-black uppercase tracking-[0.1em] text-cyan-700 dark:text-cyan-300">
          Heartbeat
        </span>
        <span
          className="rounded px-1.5 py-0.5 text-[9px] font-black uppercase tracking-[0.08em]"
          style={{ background: `${meta.color}26`, color: meta.color }}
        >
          {point.displayLabel}
        </span>
      </div>
      <div className="mt-0.5 text-[11px] font-black text-slate-950 dark:text-white">
        {formatTimelineStamp(point.timestampMs)}
      </div>
      {/* The engine's verdict at this instant, when it had one. Shown ABOVE
          the registers, and separately from them, because the two answer
          different questions: a reading that looks like a healthy OFF under a
          standing R08 is the lantern being dark BECAUSE it is faulted, not a
          disagreement. Without this the tooltip claimed "OFF" on a lantern
          the card beside it called an active lantern fault. */}
      {point.standingRuleId && (
        <div className="mt-1 rounded border border-rose-400/40 bg-rose-500/10 px-1.5 py-1">
          <div className="text-[8.5px] font-black uppercase tracking-[0.06em] text-rose-600 dark:text-rose-300">
            Rule engine · fault standing
          </div>
          <div className="text-[10px] font-black text-rose-700 dark:text-rose-200">
            {shownRuleId({ node_outputs: point.standingNodeOutputs }, point.standingRuleId)} ·{' '}
            {getStreetlightRuleLabelFor(
              { node_outputs: point.standingNodeOutputs },
              point.standingRuleId,
            )}
          </div>
          {point.monitoring && (
            <div className="mt-0.5 text-[9.5px] font-black text-amber-600 dark:text-amber-300">
              Monitoring · {formatMetric(point.telemetry?.power, 1, 'W')}, clears from{' '}
              {LANTERN_FAULT_CLEAR_W} W
            </div>
          )}
        </div>
      )}
      {point.ruleId && point.ruleId !== point.standingRuleId && (
        <div className="mt-0.5 text-[9.5px] font-bold text-slate-500 dark:text-slate-400">
          Reading projects{' '}
          {shownRuleId({ node_outputs: point.telemetry?.nodeOutputs }, point.ruleId)} ·{' '}
          {getStreetlightRuleLabelFor({ node_outputs: point.telemetry?.nodeOutputs }, point.ruleId)}
        </div>
      )}
      <div className="mt-1 border-t border-slate-200/70 pt-1 dark:border-slate-800">
        <div className="mb-0.5 text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-400 dark:text-slate-500">
          Registers this point was classified from
        </div>
        {rows.map(([label, value]) => (
          <div key={label} className="flex items-baseline justify-between gap-2 py-[1px]">
            <span className="text-[9px] font-black uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
              {label}
            </span>
            <span className="text-right font-mono text-[10px] font-bold text-slate-800 [overflow-wrap:anywhere] dark:text-slate-200">
              {value}
            </span>
          </div>
        ))}
      </div>
      {controllerRows.length > 0 && (
        <div className="mt-1 border-t border-slate-200/70 pt-1 dark:border-slate-800">
          <div className="mb-0.5 text-[8.5px] font-black uppercase tracking-[0.06em] text-slate-400 dark:text-slate-500">
            Controller status
          </div>
          {controllerRows.map(([label, value]) => (
            <div key={label} className="flex items-baseline justify-between gap-2 py-[1px]">
              <span className="text-[9px] font-black uppercase tracking-[0.05em] text-slate-500 dark:text-slate-400">
                {label}
              </span>
              <span className="text-right font-mono text-[10px] font-bold text-slate-800 [overflow-wrap:anywhere] dark:text-slate-200">
                {value}
              </span>
            </div>
          ))}
        </div>
      )}
      <div className="mt-1 text-[8.5px] font-semibold uppercase tracking-[0.05em] text-slate-400 dark:text-slate-500">
        {pinned ? 'Pinned · click again to release' : 'Click to pin'}
      </div>
    </div>,
    host,
  );
}

function SummaryTile({ label, value, sub, color }) {
  return (
    <div className="min-w-0 rounded-lg border border-slate-200/70 bg-white/55 px-2 py-1.5 dark:border-slate-800 dark:bg-slate-950/45">
      <div className="truncate text-[8.5px] font-black uppercase tracking-[0.07em] text-slate-500 dark:text-slate-400">
        {label}
      </div>
      <div
        className="mt-0.5 truncate text-[13px] font-black leading-tight"
        style={color ? { color } : undefined}
      >
        {value}
      </div>
      {sub && (
        <div className="truncate text-[9px] font-bold text-slate-500 dark:text-slate-400">
          {sub}
        </div>
      )}
    </div>
  );
}

export default function HistoricalStatusTimeline({
  rows,
  // The rule engine's fault intervals. `null` means "not answered yet",
  // which is deliberately distinct from `[]` = "answered: no faults".
  ruleIntervals = null,
  ruleIntervalsLoading = false,
  windowStartMs,
  windowEndMs,
  cursorMs,
  isLoading = false,
  error = null,
  truncated = false,
  // False while the drawer shows another tab over this one. The heartbeat card
  // is portalled out of the drawer, so hiding the drawer's column does not
  // hide it; nothing may be hovered or pinned while this view is not showing.
  interactive = true,
}) {
  const trackRef = useRef(null);
  const trackObserverRef = useRef(null);
  const [trackWidth, setTrackWidth] = useState(0);
  const [hoveredIndex, setHoveredIndex] = useState(-1);
  const [pinnedIndex, setPinnedIndex] = useState(-1);

  const timeline = useMemo(
    () => buildHistoricalStatusTimeline({ rows, ruleIntervals, windowStartMs, windowEndMs }),
    [rows, ruleIntervals, windowStartMs, windowEndMs],
  );
  const ticks = useMemo(
    () => buildTimelineTicks(windowStartMs, windowEndMs, 3),
    [windowStartMs, windowEndMs],
  );

  // The heartbeats usually land first, and alone they draw a night the rule
  // engine may contradict: a lantern the map drew because it was faulted
  // showed a grey band and "0m fault" for half a second, then turned red
  // (user, 27 Nov 2026: "can we just ... show directly the one it shall
  // show"). So the band and its totals wait for the engine's answer as they
  // wait for the heartbeats. Past RULE_WAIT_MS they are drawn anyway, with
  // the note that the fault spans are still to come.
  const awaitingRules = ruleIntervals === null && ruleIntervalsLoading;
  const [ruleWaitOver, setRuleWaitOver] = useState(false);
  useEffect(() => {
    setRuleWaitOver(false);
    if (!awaitingRules) return undefined;
    const timer = globalThis.setTimeout(() => setRuleWaitOver(true), RULE_WAIT_MS);
    return () => globalThis.clearTimeout(timer);
  }, [awaitingRules, rows, windowStartMs, windowEndMs]);
  const holdingForRules = awaitingRules && !ruleWaitOver;

  // A new lantern or a new night invalidates whichever heartbeat was pinned.
  useEffect(() => {
    setPinnedIndex(-1);
    setHoveredIndex(-1);
  }, [timeline]);

  /*
   * A callback ref, not a mount effect. The band is not rendered on the first
   * pass -- the panel shows a loading line until the first heartbeat row
   * arrives -- so a `useLayoutEffect(..., [])` ran against a null ref, never
   * re-ran, and left the track width at 0. Every transition label is placed
   * against that width, so all of them were silently dropped while their
   * ticks still drew.
   */
  const attachTrack = useCallback((node) => {
    trackObserverRef.current?.disconnect();
    trackObserverRef.current = null;
    trackRef.current = node;
    if (!node) return;
    setTrackWidth(node.getBoundingClientRect().width);
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(([entry]) => {
      setTrackWidth(entry?.contentRect?.width || 0);
    });
    observer.observe(node);
    trackObserverRef.current = observer;
  }, []);

  useEffect(() => () => trackObserverRef.current?.disconnect(), []);

  const labelledTransitions = useMemo(
    () => placeTransitionLabels(timeline.transitions, trackWidth),
    [timeline.transitions, trackWidth],
  );

  const resolveIndexFromEvent = useCallback(
    (event) => {
      const node = trackRef.current;
      if (!node || !timeline.points.length) return -1;
      const bounds = node.getBoundingClientRect();
      if (!bounds.width) return -1;
      const ratio = (event.clientX - bounds.left) / bounds.width;
      return findNearestPointIndex(timeline.points, ratio);
    },
    [timeline.points],
  );

  useEffect(() => {
    if (interactive) return;
    setPinnedIndex(-1);
    setHoveredIndex(-1);
  }, [interactive]);

  const activeIndex = !interactive ? -1 : pinnedIndex >= 0 ? pinnedIndex : hoveredIndex;
  const activePoint = activeIndex >= 0 ? timeline.points[activeIndex] : null;

  /*
   * Where the portalled tooltip should point, in viewport coordinates.
   *
   * Recomputed whenever the selection changes and whenever anything moves
   * underneath it: the drawer body scrolls, the drawer itself animates in and
   * out, and the window resizes. Scroll is captured at the root so a scroll
   * inside the drawer -- which does not bubble -- is still seen.
   */
  const [anchor, setAnchor] = useState(null);
  useEffect(() => {
    if (!activePoint) {
      setAnchor(null);
      return undefined;
    }
    const measure = () => {
      const node = trackRef.current;
      if (!node) return;
      const bounds = node.getBoundingClientRect();
      setAnchor({
        x: bounds.left + bounds.width * activePoint.ratio,
        top: bounds.top,
        bottom: bounds.bottom,
        // Enough to decide whether the card fits above; the exact height
        // depends on which rows this point has, and being a little
        // conservative only means flipping slightly early.
        estimatedHeight:
          (activePoint.standingRuleId ? 250 : 210) +
          // The controller-status group only exists on a controller heartbeat.
          (activePoint.telemetry.acStatus !== null ? 110 : 0),
      });
    };
    measure();
    window.addEventListener('scroll', measure, true);
    window.addEventListener('resize', measure);
    return () => {
      window.removeEventListener('scroll', measure, true);
      window.removeEventListener('resize', measure);
    };
  }, [activePoint]);

  const onKeyDown = useCallback(
    (event) => {
      if (!timeline.points.length) return;
      const step = event.key === 'ArrowRight' ? 1 : event.key === 'ArrowLeft' ? -1 : 0;
      if (step) {
        event.preventDefault();
        setPinnedIndex((current) => {
          const base = current >= 0 ? current : hoveredIndex >= 0 ? hoveredIndex : 0;
          return Math.min(timeline.points.length - 1, Math.max(0, base + step));
        });
        return;
      }
      if (event.key === 'Escape') setPinnedIndex(-1);
    },
    [hoveredIndex, timeline.points.length],
  );

  const cursorRatio =
    Number.isFinite(cursorMs) && timeline.durationMs
      ? (cursorMs - timeline.windowStartMs) / timeline.durationMs
      : null;

  const summary = timeline.summary;
  const hasWindow = Boolean(summary);

  return (
    <div className="flex min-h-0 min-w-0 flex-1 flex-col">
      <div className="mb-1 flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <h3 className="flex items-center gap-1.5 text-xs sm:text-sm font-black text-slate-900 dark:text-white">
          <Activity className="h-3.5 w-3.5 text-cyan-600 dark:text-cyan-300" />
          Historical Status Timeline (24 Hours)
        </h3>
        <div className="text-[10px] font-black uppercase tracking-wide text-slate-500 dark:text-slate-400">
          {hasWindow
            ? `${formatTimelineStamp(timeline.windowStartMs).replace(' MYT', '')} – ${formatTimelineStamp(timeline.windowEndMs)}`
            : 'No window selected'}
        </div>
      </div>

      <StateLegend />

      {((isLoading && !timeline.heartbeatCount) ||
        (holdingForRules && !(error && !timeline.heartbeatCount))) && (
        <div className="mt-2 grid flex-1 place-items-center rounded-lg border border-cyan-400/25 bg-cyan-500/5 text-xs font-bold text-cyan-700 dark:text-cyan-300">
          Loading this lantern&rsquo;s heartbeats and faults for the reviewed window…
        </div>
      )}

      {!isLoading && error && !timeline.heartbeatCount && (
        <div className="mt-2 rounded-lg border border-rose-400/30 bg-rose-500/10 p-2 text-xs font-bold text-rose-700 dark:text-rose-200">
          {error}
        </div>
      )}

      {hasWindow &&
        !holdingForRules &&
        (!isLoading || timeline.heartbeatCount > 0) &&
        !(error && !timeline.heartbeatCount) && (
          <>
            {/* Transition callouts. Every boundary keeps a tick; the chips are
              thinned to fit, fault-facing ones first. */}
            <div className="relative mt-2 h-8 select-none" aria-hidden="true">
              {/* The tick is centred on the boundary; the chip is clamped
                against the panel edges, because a callout at 18:52 -- the
                first minutes of the window -- would otherwise be cut in half
                by the drawer. No flex-1 anywhere: this row has no intrinsic
                height, so a grow factor resolves a tick to nothing. */}
              {timeline.transitions.map((transition) => (
                <span
                  key={`tick-${transition.key}`}
                  className={`absolute bottom-0 w-px -translate-x-1/2 ${
                    transition.emphasized ? 'bg-rose-400/70' : 'bg-slate-400/45'
                  }`}
                  style={{
                    left: `${transition.ratio * 100}%`,
                    height: labelledTransitions.has(transition.key) ? 12 : 26,
                  }}
                />
              ))}
              {timeline.transitions
                .filter((transition) => labelledTransitions.has(transition.key))
                .map((transition) => (
                  <span
                    key={`chip-${transition.key}`}
                    className={`absolute top-0 whitespace-nowrap rounded px-1.5 py-0.5 text-[8.5px] font-black uppercase tracking-[0.05em] ${
                      transition.emphasized
                        ? 'border border-rose-400/50 bg-rose-500/15 text-rose-600 dark:text-rose-300'
                        : 'border border-slate-300/60 bg-slate-500/10 text-slate-600 dark:border-slate-700 dark:text-slate-300'
                    }`}
                    style={{
                      left: `${transition.ratio * 100}%`,
                      transform:
                        transition.ratio < EDGE_CLAMP_RATIO
                          ? 'translateX(0)'
                          : transition.ratio > 1 - EDGE_CLAMP_RATIO
                            ? 'translateX(-100%)'
                            : 'translateX(-50%)',
                    }}
                  >
                    {transition.ruleId ? `${transition.ruleId} ` : ''}
                    {transition.label} {formatTimelineClock(transition.atMs)}
                  </span>
                ))}
            </div>

            {/* The band. One listener resolves the nearest heartbeat; the markers
              themselves are painted, not clickable. */}
            <div
              ref={attachTrack}
              role="slider"
              tabIndex={0}
              aria-label="Lantern status over the reviewed 24-hour window"
              aria-valuemin={0}
              aria-valuemax={Math.max(0, timeline.points.length - 1)}
              aria-valuenow={activeIndex >= 0 ? activeIndex : 0}
              aria-valuetext={
                activePoint
                  ? `${formatTimelineStamp(activePoint.timestampMs)} · ${activePoint.displayLabel}`
                  : 'No heartbeat selected'
              }
              onKeyDown={onKeyDown}
              onMouseMove={(event) => setHoveredIndex(resolveIndexFromEvent(event))}
              onMouseLeave={() => setHoveredIndex(-1)}
              onClick={(event) => {
                const index = resolveIndexFromEvent(event);
                setPinnedIndex((current) => (current === index ? -1 : index));
              }}
              className="relative h-9 w-full cursor-crosshair overflow-visible rounded-md border border-slate-300/60 bg-slate-100/60 outline-none focus-visible:ring-2 focus-visible:ring-cyan-400/60 dark:border-slate-700 dark:bg-slate-900/60"
            >
              <div className="absolute inset-0 overflow-hidden rounded-md">
                {timeline.segments.map((segment) => (
                  <div
                    key={segment.key}
                    className="absolute inset-y-0"
                    title={`${TIMELINE_STATE_META[segment.state].label}${
                      segment.ruleId
                        ? ` · ${shownRuleId({ node_outputs: segment.nodeOutputs }, segment.ruleId)} ${getStreetlightRuleLabelFor({ node_outputs: segment.nodeOutputs }, segment.ruleId)}`
                        : ''
                    } · ${formatTimelineClock(segment.startMs)}–${formatTimelineClock(segment.endMs)} (${formatTimelineDuration(segment.durationMs)})${
                      segment.state === OPERATIONAL_STATUS_FAULT &&
                      segment.litState !== OPERATIONAL_STATUS_FAULT
                        ? ` · lamp ${TIMELINE_STATE_META[segment.litState].label.toLowerCase()} while faulted`
                        : ''
                    }`}
                    style={{
                      left: `${segment.startRatio * 100}%`,
                      width: `${Math.max(0, segment.endRatio - segment.startRatio) * 100}%`,
                      background: segmentBackground(segment.state),
                    }}
                  />
                ))}

                {/* Fault edges, drawn over the fill so an ON->FAULT boundary is
                  readable even where the fault span is a few pixels wide. */}
                {timeline.transitions
                  .filter((transition) => transition.emphasized)
                  .map((transition) => (
                    <div
                      key={`edge-${transition.key}`}
                      className="absolute inset-y-0 w-[2px] -translate-x-1/2 bg-white/90 shadow-[0_0_4px_rgba(255,77,97,0.9)] dark:bg-slate-950/90"
                      style={{ left: `${transition.ratio * 100}%` }}
                    />
                  ))}
              </div>

              {Number.isFinite(cursorRatio) && cursorRatio >= 0 && cursorRatio <= 1 && (
                <div
                  className="absolute -inset-y-1 w-[2px] -translate-x-1/2 bg-amber-400"
                  style={{ left: `${cursorRatio * 100}%` }}
                  title={`Reviewed hour · ${formatTimelineClock(cursorMs)}`}
                />
              )}

              {timeline.points.map((point, index) => (
                <span
                  key={point.key}
                  className={`pointer-events-none absolute top-1/2 -translate-x-1/2 -translate-y-1/2 rotate-45 border ${
                    index === activeIndex
                      ? point.monitoring
                        ? 'h-2.5 w-2.5 border-white bg-amber-300 shadow-[0_0_6px_rgba(251,191,36,0.95)]'
                        : 'h-2.5 w-2.5 border-white bg-cyan-300 shadow-[0_0_6px_rgba(34,211,238,0.95)]'
                      : point.monitoring
                        ? 'h-2 w-2 border-amber-100/90 bg-amber-400'
                        : 'h-1.5 w-1.5 border-cyan-200/80 bg-cyan-400/85'
                  }`}
                  style={{ left: `${point.ratio * 100}%` }}
                />
              ))}

              {activePoint && (
                <HeartbeatTooltip point={activePoint} pinned={pinnedIndex >= 0} anchor={anchor} />
              )}
            </div>

            <div className="relative mt-1 h-3.5" aria-hidden="true">
              {ticks.map((tick) => (
                <span
                  key={tick.key}
                  className="absolute -translate-x-1/2 text-[8.5px] font-bold text-slate-500 dark:text-slate-400"
                  style={{
                    left: `${tick.ratio * 100}%`,
                    transform:
                      tick.ratio === 0
                        ? 'translateX(0)'
                        : tick.ratio === 1
                          ? 'translateX(-100%)'
                          : 'translateX(-50%)',
                  }}
                >
                  {tick.label}
                </span>
              ))}
            </div>

            {!timeline.heartbeatCount && (
              <div className="mt-1.5 rounded-lg border border-slate-300/60 bg-slate-500/10 px-2 py-1.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300">
                No heartbeat from this lantern inside the reviewed window. The band shows what its
                last reading before the window still spoke for, and No Data beyond it — a silent
                lantern keeps its state, it is not re-reported as OFF.
              </div>
            )}

            {/* A zero-fault band on a lantern the Historical map only drew
              BECAUSE it had an issue is either a real recovery or a missing
              answer, and the two must never look alike. */}
            {!timeline.hasFaultAuthority && (
              <div className="mt-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2 py-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                {ruleIntervalsLoading
                  ? 'Loading the rule engine’s decisions for this window. Fault spans are not on the band yet.'
                  : 'The rule engine’s decisions for this window are unavailable, so this band shows only what the heartbeats project. Any fault it could not re-derive from those readings is missing — do not read it as a clean night.'}
              </div>
            )}

            {timeline.hasFaultAuthority &&
              timeline.heartbeatCount > 0 &&
              !timeline.hasControlRegisters &&
              !timeline.faultIntervals.length && (
                <div className="mt-1.5 rounded-lg border border-slate-300/60 bg-slate-500/10 px-2 py-1.5 text-[10px] font-bold text-slate-600 dark:border-slate-700 dark:text-slate-300">
                  The rule engine recorded no fault in this window. No heartbeat here carried the
                  lamp-control or ZCD registers either, so the ON/OFF band is projected from supply
                  and power alone.
                </div>
              )}

            {timeline.monitoringCount > 0 && (
              <div className="mt-1.5 rounded-lg border border-amber-400/40 bg-amber-500/10 px-2 py-1.5 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                Monitoring: {timeline.monitoringCount} heartbeat
                {timeline.monitoringCount === 1 ? '' : 's'} (amber) read {LAMP_DARK_BELOW_W} to
                under {LANTERN_FAULT_CLEAR_W} W while the lantern fault stood. It stays a lantern
                fault until a reading of {LANTERN_FAULT_CLEAR_W} W or more.
              </div>
            )}

            {timeline.summary.faultOpenAtWindowStart && (
              <div className="mt-1.5 rounded-lg border border-rose-400/40 bg-rose-500/10 px-2 py-1.5 text-[10px] font-bold text-rose-700 dark:text-rose-200">
                This lantern was already faulted when the window opened
                {timeline.summary.ruleIds.length
                  ? ` (${timeline.summary.ruleIds.join(', ')})`
                  : ''}{' '}
                — the fault did not start tonight.
              </div>
            )}

            {truncated && (
              <div className="mt-1.5 rounded-lg border border-amber-400/30 bg-amber-500/10 px-2 py-1 text-[10px] font-bold text-amber-700 dark:text-amber-200">
                The heartbeat row limit was reached for this window; the earliest part of the night
                may be incomplete.
              </div>
            )}

            <div className="mt-2 grid grid-cols-2 gap-1.5 sm:grid-cols-3 lg:grid-cols-5">
              <SummaryTile
                label="ON Duration"
                value={formatTimelineDuration(summary.totals.ON)}
                sub={`${summary.percentages.ON.toFixed(1)}%`}
                color={TIMELINE_STATE_META[OPERATIONAL_STATUS_ON].color}
              />
              <SummaryTile
                label="OFF Duration"
                value={formatTimelineDuration(summary.totals.OFF)}
                sub={`${summary.percentages.OFF.toFixed(1)}%`}
              />
              <SummaryTile
                label="Fault Duration"
                value={formatTimelineDuration(summary.totals.FAULT)}
                sub={
                  summary.ruleIds.length
                    ? `${summary.percentages.FAULT.toFixed(1)}% · ${summary.ruleIds.join(', ')}`
                    : `${summary.percentages.FAULT.toFixed(1)}%`
                }
                color={TIMELINE_STATE_META[OPERATIONAL_STATUS_FAULT].color}
              />
              <SummaryTile
                label="Fault Episodes"
                value={summary.faultEpisodes}
                sub={`${timeline.heartbeatCount} heartbeat${timeline.heartbeatCount === 1 ? '' : 's'}`}
              />
              <SummaryTile
                label={summary.windowClosed ? 'Status at 18:00' : 'Current Status'}
                value={TIMELINE_STATE_META[summary.endState].label}
                sub={
                  summary.endStateSinceWindowStart
                    ? 'Held all window'
                    : `Since ${formatTimelineClock(summary.endStateSinceMs)}`
                }
                color={TIMELINE_STATE_META[summary.endState].color}
              />
              {summary.totals.NO_DATA > 0 && (
                <SummaryTile
                  label="No Data"
                  value={formatTimelineDuration(summary.totals.NO_DATA)}
                  sub={`${summary.percentages.NO_DATA.toFixed(1)}% · no heartbeat`}
                />
              )}
            </div>
          </>
        )}
    </div>
  );
}
