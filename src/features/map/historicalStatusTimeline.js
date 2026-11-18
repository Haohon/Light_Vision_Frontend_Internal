/*
 * The Historical page's per-lantern status timeline.
 *
 * One lantern, one 24-hour operational window (18:00 -> 18:00 MYT), and the
 * heartbeats it actually sent inside it. This module turns those heartbeats
 * into the four things the panel draws:
 *
 *   points       - one per heartbeat, carrying the telemetry it was classified
 *                  from, so hovering a marker can show the evidence rather
 *                  than a bare verdict.
 *   segments     - the spans of ON / OFF / FAULT / NO_DATA that tile the whole
 *                  window with no gaps and no overlaps.
 *   transitions  - the boundaries between those spans, with the fault-facing
 *                  ones flagged for emphasis.
 *   summary      - how long each state held, how many fault episodes there
 *                  were, and what the lantern was doing at the end.
 *
 * The band is composed from TWO sources, and which one owns which question
 * is the whole design:
 *
 *   - Whether the lantern was FAULTED is the rule engine's to answer, and
 *     only the engine's. It arrives as closed intervals from
 *     /analytics/lantern-rule-timeline. Raw telemetry cannot stand in for it:
 *     half the workbook needs the commanded state, which a SELMOS-sourced
 *     reading does not carry, and none of it is answerable once the lantern
 *     goes quiet. A lantern the Historical map drew BECAUSE it was faulted
 *     was re-derived here as a calm OFF until this existed -- node 63B1, R08
 *     standing since 20 Sept, drawn as ON/OFF across the whole 21 Sept
 *     review.
 *   - Whether it was LIT is the heartbeats' to answer, through
 *     `getStreetlightV2LiveStatus` -- the browser's single register-level
 *     projection of the workbook -- reduced by `toOperationalStatus`, the
 *     single ON/OFF/FAULT partition the map, the panel counts and the
 *     statistics page all share.
 *
 * An engine fault outranks both the lit projection and silence, exactly as it
 * does on the map: a fault is not cleared by a lantern going dark and is not
 * cleared by it going quiet. Writing a fourth copy of the rule ladder here is
 * how the copies that already exist drifted apart, so nothing in this module
 * classifies anything itself.
 *
 * Two properties are load-bearing and are pinned by
 * test/historical-status-timeline.test.js:
 *
 *   - A heartbeat's state is carried forward for at most CARRY_MS. Silence
 *     does not clear a fault and does not turn a lit lantern off -- the state
 *     stands until a new valid heartbeat replaces it -- but it also is not
 *     evidence about a lantern hours later, so beyond that bound the window
 *     reports NO_DATA rather than inventing 20 hours of "ON".
 *   - Rows before the window are read, never drawn. A lantern whose last
 *     heartbeat landed at 17:50 was in a known state at 18:00, and starting
 *     the window at NO_DATA would report a gap that did not exist.
 */

import { getStreetlightV2LiveStatus } from '../../utils/streetlightRulePresentation.js';
import {
  OPERATIONAL_STATUS_FAULT,
  OPERATIONAL_STATUS_OFF,
  OPERATIONAL_STATUS_ON,
  toOperationalStatus,
} from './mapConstants.js';
import { parseHistoryTimestamp } from './timetableNightClock.js';
import {
  isLanternFaultMonitoringPower,
  LANTERN_FAULT_RULE_IDS,
} from '../../utils/engineLampBand.js';
import { LIGHT_VISION_OFFLINE_THRESHOLD_MS } from '../../utils/lanternStatus.js';

/** The fourth timeline state. The other three are the operational statuses. */
export const TIMELINE_STATE_NO_DATA = 'NO_DATA';

export const TIMELINE_STATES = Object.freeze([
  OPERATIONAL_STATUS_ON,
  OPERATIONAL_STATUS_OFF,
  OPERATIONAL_STATUS_FAULT,
  TIMELINE_STATE_NO_DATA,
]);

/*
 * How long one heartbeat speaks for.
 *
 * The same one hour the rest of the app calls a lantern stale
 * (LIGHT_VISION_OFFLINE_THRESHOLD_MS, the backend's OFFLINE_THRESHOLD_MS).
 * Deliberately the same number: a reading this panel is still drawing a state
 * from is a reading the details card beside it still calls current, and the
 * two must not disagree about that on the same screen.
 */
export const TIMELINE_CARRY_MS = LIGHT_VISION_OFFLINE_THRESHOLD_MS;

export const TIMELINE_STATE_META = Object.freeze({
  [OPERATIONAL_STATUS_ON]: { label: 'ON', color: '#22c55e' },
  [OPERATIONAL_STATUS_OFF]: { label: 'OFF', color: '#94a3b8' },
  [OPERATIONAL_STATUS_FAULT]: { label: 'FAULT', color: '#ff4d61' },
  [TIMELINE_STATE_NO_DATA]: { label: 'No Data', color: '#64748b' },
});

const MALAYSIA_CLOCK = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

const MALAYSIA_STAMP = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hourCycle: 'h23',
});

/** `22:15` on Malaysia's clock -- the only clock this panel's axis uses. */
export const formatTimelineClock = (timestampMs) =>
  Number.isFinite(timestampMs) ? MALAYSIA_CLOCK.format(new Date(timestampMs)) : '--:--';

/** `21 Sep 22:15:03 MYT`, for the heartbeat tooltip. */
export const formatTimelineStamp = (timestampMs) =>
  Number.isFinite(timestampMs) ? `${MALAYSIA_STAMP.format(new Date(timestampMs))} MYT` : '--';

/** `9h 12m` / `48m` / `0m` -- never a bare minute count over an hour. */
export const formatTimelineDuration = (durationMs) => {
  const totalMinutes = Math.max(0, Math.round((Number(durationMs) || 0) / 60_000));
  const hours = Math.floor(totalMinutes / 60);
  const minutes = totalMinutes % 60;
  if (!hours) return `${minutes}m`;
  return `${hours}h ${String(minutes).padStart(2, '0')}m`;
};

const finite = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

/*
 * A heartbeat history row, in the shape the browser's rule projection reads.
 *
 * The endpoint answers with {timestamp, received_at, source, ack_code,
 * power_w, vrms, irms, pf}; `getStreetlightV2LiveStatus` reads `pwr` and never
 * `power_w`, so handing it the row untouched silently drops every power term
 * and classifies a lit lantern as OFF. `timestamp` is kept under its own name
 * because the R04 day-burner window is resolved from it -- without it the
 * 09:00-18:00 test would run against the wall clock and re-classify a whole
 * night against the hour the operator happens to be reviewing it.
 */
export const toRuleRecord = (row = {}) => ({
  timestamp: row.timestamp ?? row.source_timestamp ?? row.reported_time ?? null,
  ack_code: row.ack_code ?? row.ack_code_label ?? null,
  vrms: finite(row.vrms ?? row.voltage),
  irms: finite(row.irms ?? row.current),
  pwr: finite(row.power_w ?? row.pwr ?? row.power ?? row.active_power),
  pf: finite(row.pf ?? row.power_factor),
  /*
   * The control registers, which decide half the workbook.
   *
   * R04 day burner, R05 AC sensor fault, R07 ZCD fault and R18 relay stuck
   * closed all turn on whether the lamp was COMMANDED on, and nothing in the
   * supply or power terms can stand in for that. Without them a lantern the
   * engine has latched as R18 -- commanded off, still drawing lamp load --
   * classifies here as an ordinary ON, and the band would contradict the rule
   * named on the card beside it. They are null on the SELMOS copy of a
   * reading and present on the canonical one, which is the row dedupeByInstant
   * already keeps.
   */
  lamp_ctrl: finite(row.lamp_ctrl),
  zcd: finite(row.zcd),
  on_ctrl: finite(row.on_ctrl),
  off_ctrl: finite(row.off_ctrl),
  dim_ctrl: finite(row.dim_ctrl),
});

/**
 * One heartbeat's verdict plus the registers it was reached from.
 *
 * `telemetry` is what the tooltip prints: it is the classifier's input, not a
 * re-read of the record, so a marker can never show one set of numbers while
 * having been coloured by another.
 */
export const classifyHeartbeatRow = (row = {}) => {
  const record = toRuleRecord(row);
  const verdict = getStreetlightV2LiveStatus(record) || {};
  const rawState = String(verdict.state || 'UNKNOWN').toUpperCase();
  return {
    state: toOperationalStatus(rawState),
    rawState,
    displayLabel: verdict.displayLabel || rawState.replaceAll('_', ' '),
    ruleId: verdict.ruleId || null,
    lifecycle: verdict.lifecycle || null,
    telemetry: {
      vrms: record.vrms,
      irms: record.irms,
      power: record.pwr,
      pf: record.pf,
      pfSource: row.pf_source || null,
      ackCode: record.ack_code,
      lampCtrl: record.lamp_ctrl,
      // "on/dim/off", for naming a reading's own R08 as the node's when its
      // controller held the lamp off. Null on a row with no status byte.
      nodeOutputs: [record.on_ctrl, record.dim_ctrl, record.off_ctrl].every((value) =>
        Number.isFinite(value),
      )
        ? `${record.on_ctrl}/${record.dim_ctrl}/${record.off_ctrl}`
        : null,
      zcd: record.zcd,
      source: row.source || null,
      receivedAt: row.received_at || null,
      /*
       * The rest of the controller's status byte and message header. None of
       * it classifies anything; it is what turns a heartbeat from four
       * electrical numbers into a readable event. Every one of these is null
       * on a SELMOS-sourced row, which carries no status byte, so the card
       * renders only the ones a given reading actually has rather than a
       * column of dashes.
       */
      ackMeaning: row.ack_code_meaning || null,
      messageId: row.message_id ?? null,
      queueMsg: finite(row.queue_msg),
      // The controller's own ~5 V logic rail, NOT the mains. Labelled as such
      // wherever it is shown: read as a mains figure it is alarming nonsense.
      dcRailV: finite(row.dc_v),
      brightnessPct: finite(row.brightness_percent),
      acStatus: finite(row.ac_status),
      vsensor: finite(row.vsensor),
      autoProfile: finite(row.auto_profile),
      gpsTimefix: finite(row.gps_timefix),
      // A raw 4-bit code off the GPS status byte, not a dilution-of-precision
      // value -- passed through with no unit.
      hdop: row.hdop ?? null,
    },
  };
};

/*
 * One point per instant, newest row wins.
 *
 * The same reading reaches this table twice -- once from SELMOS_DB and once
 * from CANONICAL_HEARTBEAT_V1 -- with an identical source_timestamp. Drawing
 * both puts two markers on the same pixel and counts one heartbeat as two.
 * The canonical row is preferred because it is the one that carries ack_code,
 * which is a classification input; the SELMOS copy's ack_code is null.
 */
const dedupeByInstant = (rows) => {
  const byInstant = new Map();
  rows.forEach((row) => {
    const timestampMs = parseHistoryTimestamp(row?.timestamp ?? row?.source_timestamp);
    if (!Number.isFinite(timestampMs)) return;
    const existing = byInstant.get(timestampMs);
    if (existing && (existing.ack_code || !row?.ack_code)) return;
    byInstant.set(timestampMs, row);
  });
  return [...byInstant.entries()]
    .sort(([a], [b]) => a - b)
    .map(([timestampMs, row]) => ({ timestampMs, row }));
};

/**
 * The engine's fault intervals, clipped to the window and merged.
 *
 * An interval with a null `to` was still standing when the window closed and
 * is clipped to the window's end, never dropped.
 *
 * Touching intervals are merged only when they carry the SAME rule -- the
 * engine re-affirming R18 on a later reading is one fault, not two. Two
 * DIFFERENT rules are never merged, even when they abut: node 94D6 hands off
 * R18 to R04 at 08:45, and folding those together made the band report "R18
 * Fault Ended" at the instant an R04 day burner ended. Which rule was
 * standing when is the question this panel exists to answer.
 */
export const normalizeRuleIntervals = (intervals = [], windowStartMs, windowEndMs) => {
  const start = Number(windowStartMs);
  const end = Number(windowEndMs);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const clipped = (Array.isArray(intervals) ? intervals : [])
    .map((interval) => {
      const fromMs = parseHistoryTimestamp(interval?.from);
      if (!Number.isFinite(fromMs)) return null;
      const rawToMs = parseHistoryTimestamp(interval?.to);
      // A null / unparseable end means the engine had not moved the lantern
      // off this rule. Standing, not missing.
      const toMs = Number.isFinite(rawToMs) ? rawToMs : end;
      const spanStart = Math.max(start, fromMs);
      const spanEnd = Math.min(end, toMs);
      if (spanEnd <= spanStart) return null;
      return {
        startMs: spanStart,
        endMs: spanEnd,
        ruleId: interval?.rule_id || null,
        status: interval?.status || null,
        // R08 only: the controller's outputs at the interval's end, which say
        // whether the lamp or the node was at fault (utils/controllerFault.js).
        nodeOutputs: interval?.node_outputs ?? null,
        evidence: interval?.evidence || null,
        dataSource: interval?.data_source || null,
        // True when the fault was already running before the window opened,
        // which is the normal case for a latched fault and is worth saying.
        openedBeforeWindow: fromMs < start,
        stillStanding: !Number.isFinite(rawToMs),
      };
    })
    .filter(Boolean)
    .sort((a, b) => a.startMs - b.startMs);

  const merged = [];
  clipped.forEach((interval) => {
    const previous = merged[merged.length - 1];
    if (previous && previous.ruleId === interval.ruleId && interval.startMs <= previous.endMs) {
      previous.endMs = Math.max(previous.endMs, interval.endMs);
      previous.stillStanding = previous.stillStanding || interval.stillStanding;
      return;
    }
    merged.push({ ...interval });
  });
  return merged;
};

/** The engine fault standing at `timestampMs`, if any. */
export const findStandingInterval = (intervals, timestampMs) =>
  (intervals || []).find(
    (interval) => timestampMs >= interval.startMs && timestampMs < interval.endMs,
  ) || null;

const TRANSITION_LABELS = {
  [`${OPERATIONAL_STATUS_ON}->${OPERATIONAL_STATUS_FAULT}`]: 'Fault Start',
  [`${OPERATIONAL_STATUS_OFF}->${OPERATIONAL_STATUS_FAULT}`]: 'Fault Start',
  [`${TIMELINE_STATE_NO_DATA}->${OPERATIONAL_STATUS_FAULT}`]: 'Fault Start',
  [`${OPERATIONAL_STATUS_FAULT}->${OPERATIONAL_STATUS_ON}`]: 'Recovered',
  [`${OPERATIONAL_STATUS_FAULT}->${OPERATIONAL_STATUS_OFF}`]: 'Fault Ended',
  [`${OPERATIONAL_STATUS_FAULT}->${TIMELINE_STATE_NO_DATA}`]: 'Signal Lost',
  [`${OPERATIONAL_STATUS_OFF}->${OPERATIONAL_STATUS_ON}`]: 'Lamp ON',
  [`${TIMELINE_STATE_NO_DATA}->${OPERATIONAL_STATUS_ON}`]: 'Lamp ON',
  [`${OPERATIONAL_STATUS_ON}->${OPERATIONAL_STATUS_OFF}`]: 'Lamp OFF',
  [`${TIMELINE_STATE_NO_DATA}->${OPERATIONAL_STATUS_OFF}`]: 'Lamp OFF',
  [`${OPERATIONAL_STATUS_ON}->${TIMELINE_STATE_NO_DATA}`]: 'Signal Lost',
  [`${OPERATIONAL_STATUS_OFF}->${TIMELINE_STATE_NO_DATA}`]: 'Signal Lost',
};

/*
 * Spec point 4: a transition into or out of FAULT is what an operator is
 * looking for, so it is drawn brighter and always keeps its label when labels
 * have to be thinned for space. An ordinary ON/OFF switch is ordinary.
 */
const isEmphasized = (from, to) =>
  from === OPERATIONAL_STATUS_FAULT || to === OPERATIONAL_STATUS_FAULT;

/*
 * How many times the lantern was faulted, not how many segments are red.
 *
 * A standing fault is split into several segments by the lamp axis running
 * underneath it (see the merge in the composer), so counting red segments
 * would report one continuous R08 night as four or five separate episodes.
 * A run of adjacent FAULT segments is one episode.
 */
const countFaultRuns = (segments) => {
  let runs = 0;
  let inRun = false;
  segments.forEach((segment) => {
    const isFault = segment.state === OPERATIONAL_STATUS_FAULT;
    if (isFault && !inRun) runs += 1;
    inRun = isFault;
  });
  return runs;
};

/**
 * The whole panel model for one lantern over one operational window.
 *
 * `rows` may extend either side of the window; everything outside it is used
 * only to decide what state the window OPENS in.
 */
export const buildHistoricalStatusTimeline = ({
  rows = [],
  // The rule engine's fault intervals for this lantern over this window, from
  // /analytics/lantern-rule-timeline. Absent (still loading, or the endpoint
  // is unavailable) is NOT the same as "no faults": see `faultAuthority` on
  // the result, which the panel uses to avoid asserting a clean night it
  // cannot actually vouch for.
  ruleIntervals = null,
  windowStartMs,
  windowEndMs,
  carryMs = TIMELINE_CARRY_MS,
} = {}) => {
  const start = Number(windowStartMs);
  const end = Number(windowEndMs);
  const empty = {
    windowStartMs: start,
    windowEndMs: end,
    durationMs: 0,
    points: [],
    segments: [],
    transitions: [],
    faultIntervals: [],
    hasFaultAuthority: Array.isArray(ruleIntervals),
    summary: null,
    heartbeatCount: 0,
  };
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return empty;

  const durationMs = end - start;
  const observations = dedupeByInstant(Array.isArray(rows) ? rows : [])
    .filter(({ timestampMs }) => timestampMs <= end)
    .map(({ timestampMs, row }, index) => ({
      key: `hb-${timestampMs}-${index}`,
      timestampMs,
      ratio: (timestampMs - start) / durationMs,
      withinWindow: timestampMs >= start,
      raw: row,
      ...classifyHeartbeatRow(row),
    }));

  // Everything before the window is context for the opening state only.
  const leadIn = observations.filter((point) => !point.withinWindow).pop() || null;
  const windowIntervals = normalizeRuleIntervals(ruleIntervals, start, end);
  const points = observations
    .filter((point) => point.withinWindow)
    .map((point) => {
      // The engine's verdict at this heartbeat's instant, carried onto the
      // marker so the tooltip can show both: what the registers say, and what
      // the engine had decided while they said it. A reading that reads as a
      // healthy OFF under a standing R08 is not a contradiction to hide -- it
      // is the lantern being dark BECAUSE it is faulted.
      const standing = findStandingInterval(windowIntervals, point.timestampMs);
      return standing
        ? {
            ...point,
            standingRuleId: standing.ruleId,
            standingStatus: standing.status,
            standingNodeOutputs: standing.nodeOutputs,
            // A lantern fault held by a 21 to under 50 W reading: monitored
            // until a reading of 50 W or more clears it (user, 18 Nov 2026).
            monitoring:
              LANTERN_FAULT_RULE_IDS.includes(String(standing.ruleId || '').toUpperCase()) &&
              isLanternFaultMonitoringPower(point.telemetry?.power),
          }
        : {
            ...point,
            standingRuleId: null,
            standingStatus: null,
            standingNodeOutputs: null,
            monitoring: false,
          };
    });

  // Each observation speaks from its own instant until the next one, and for
  // no longer than carryMs. Whatever is left over between them is NO_DATA.
  const spans = [];
  const pushSpan = (from, to, state, point) => {
    const spanStart = Math.max(start, from);
    const spanEnd = Math.min(end, to);
    if (spanEnd <= spanStart) return;
    const previous = spans[spans.length - 1];
    if (previous && previous.state === state && previous.endMs === spanStart) {
      previous.endMs = spanEnd;
      return;
    }
    spans.push({ startMs: spanStart, endMs: spanEnd, state, point: point || null });
  };

  const timeline = leadIn ? [leadIn, ...points] : points;
  let cursor = start;
  timeline.forEach((point, index) => {
    const next = timeline[index + 1];
    const nextMs = next ? next.timestampMs : end;
    // A gap before this reading that no earlier reading still speaks for.
    if (point.timestampMs > cursor)
      pushSpan(cursor, point.timestampMs, TIMELINE_STATE_NO_DATA, null);
    const spoken = Math.min(point.timestampMs + carryMs, nextMs);
    pushSpan(point.timestampMs, spoken, point.state, point);
    cursor = Math.max(cursor, Math.min(spoken, end));
  });
  if (cursor < end) pushSpan(cursor, end, TIMELINE_STATE_NO_DATA, null);
  if (!spans.length) pushSpan(start, end, TIMELINE_STATE_NO_DATA, null);

  /*
   * Compose. The heartbeat spans above say what the lantern was DOING; the
   * engine's intervals say when it was FAULTED, and a fault outranks both a
   * lit projection and silence -- the same precedence toOperationalStatus
   * applies on the map, where a faulted lantern is red whatever its lamp is
   * doing. Cutting on the union of both sets of edges keeps every boundary
   * from either source, so a fault that starts mid-heartbeat-span still
   * produces a transition at the instant the engine recorded it.
   */
  const faultIntervals = normalizeRuleIntervals(ruleIntervals, start, end);
  const edges = [
    ...new Set([
      start,
      end,
      ...spans.flatMap((span) => [span.startMs, span.endMs]),
      ...faultIntervals.flatMap((interval) => [interval.startMs, interval.endMs]),
    ]),
  ]
    .sort((a, b) => a - b)
    .filter((edge) => edge >= start && edge <= end);

  const composed = [];
  for (let index = 0; index < edges.length - 1; index += 1) {
    const sliceStart = edges[index];
    const sliceEnd = edges[index + 1];
    if (sliceEnd <= sliceStart) continue;
    const probe = sliceStart + (sliceEnd - sliceStart) / 2;
    const fault = findStandingInterval(faultIntervals, probe);
    const base = spans.find((span) => probe >= span.startMs && probe < span.endMs) || null;
    const state = fault ? OPERATIONAL_STATUS_FAULT : base?.state || TIMELINE_STATE_NO_DATA;
    const litState = base?.state || TIMELINE_STATE_NO_DATA;
    const previous = composed[composed.length - 1];
    // litState is part of the identity on purpose: a 24-hour standing fault
    // still has a lamp axis underneath it, and merging across it would report
    // whichever lamp state the first slice happened to have for the whole
    // span. Fault EPISODES are counted as contiguous runs below rather than
    // as segments, so this finer split cannot inflate them.
    if (
      previous &&
      previous.state === state &&
      previous.fault === fault &&
      previous.litState === litState &&
      previous.endMs === sliceStart
    ) {
      previous.endMs = sliceEnd;
      continue;
    }
    composed.push({
      startMs: sliceStart,
      endMs: sliceEnd,
      state,
      fault,
      // What the heartbeats said underneath a standing fault. Kept so the
      // band can report "faulted, and dark while it was" rather than losing
      // the lit axis the moment a rule latches.
      litState,
      point: base?.point || null,
    });
  }
  if (!composed.length) {
    composed.push({
      startMs: start,
      endMs: end,
      state: TIMELINE_STATE_NO_DATA,
      fault: null,
      litState: TIMELINE_STATE_NO_DATA,
      point: null,
    });
  }

  const segments = composed.map((span, index) => ({
    key: `seg-${index}-${span.startMs}`,
    ...span,
    ruleId: span.fault?.ruleId || null,
    ruleStatus: span.fault?.status || null,
    nodeOutputs: span.fault?.nodeOutputs ?? null,
    durationMs: span.endMs - span.startMs,
    startRatio: (span.startMs - start) / durationMs,
    endRatio: (span.endMs - start) / durationMs,
  }));

  /*
   * A boundary is a transition only where the STATE actually changes.
   *
   * The composer splits a standing fault wherever the lamp axis underneath it
   * changes, so a continuous R08 night has internal seams between two FAULT
   * segments. Those are not transitions and must not draw a callout.
   */
  const transitions = [];
  for (let index = 1; index < segments.length; index += 1) {
    const previous = segments[index - 1];
    const segment = segments[index];
    const from = previous.state;
    const to = segment.state;
    const stateChanged = from !== to;
    // The engine handing one fault off to another is a transition even though
    // the band stays red: R18 becoming R04 at 08:45 is the single most
    // important thing that happened to that lantern that morning.
    // Both sides must NAME a rule. A register-derived fault carries no rule
    // id, so the seam where the engine's interval picks one up is not a
    // handoff -- the band was already red and nothing changed for whoever is
    // reading it. Node 94D6 drew a spurious "Fault -> R18" at 18:05 for
    // exactly that seam.
    const ruleChanged =
      !stateChanged &&
      to === OPERATIONAL_STATUS_FAULT &&
      Boolean(previous.ruleId) &&
      Boolean(segment.ruleId) &&
      previous.ruleId !== segment.ruleId;
    if (!stateChanged && !ruleChanged) continue;
    transitions.push({
      key: `tr-${segment.startMs}-${from}-${to}-${segment.ruleId || ''}`,
      atMs: segment.startMs,
      ratio: segment.startRatio,
      from,
      to,
      label: ruleChanged
        ? `${previous.ruleId || 'Fault'} → ${segment.ruleId || 'Fault'}`
        : TRANSITION_LABELS[`${from}->${to}`] || `${from} → ${to}`,
      emphasized: ruleChanged || isEmphasized(from, to),
      // The rule being entered, or the one just left, so a callout can name
      // which fault started or ended here. A rule change already names both
      // in its label.
      ruleId: ruleChanged
        ? null
        : to === OPERATIONAL_STATUS_FAULT
          ? segment.ruleId
          : previous.ruleId,
      point: segment.point,
    });
  }

  const totals = TIMELINE_STATES.reduce((acc, state) => ({ ...acc, [state]: 0 }), {});
  segments.forEach((segment) => {
    totals[segment.state] += segment.durationMs;
  });

  const last = segments[segments.length - 1];
  /*
   * Where the CURRENT state actually began, not where its last segment did.
   *
   * The composer splits a standing fault wherever the lamp axis underneath it
   * changes, so on node 63B1 -- faulted for the entire window -- the final
   * segment started at 07:29 and the panel reported "FAULT since 07:29" for a
   * fault that had been running since the previous night.
   */
  let endStateStartIndex = segments.length - 1;
  while (endStateStartIndex > 0 && segments[endStateStartIndex - 1].state === last.state) {
    endStateStartIndex -= 1;
  }
  const summary = {
    totals,
    percentages: TIMELINE_STATES.reduce(
      (acc, state) => ({
        ...acc,
        [state]: (totals[state] / durationMs) * 100,
      }),
      {},
    ),
    // One episode per contiguous FAULT span, which is what "how many times did
    // this lantern break tonight" means -- not how many faulted heartbeats
    // there were. Counted off the COMPOSED segments, so a register-level
    // contradiction with no engine event still counts as an episode.
    faultEpisodes: countFaultRuns(segments),
    // Every rule that held at some point in the window, in the order it first
    // appeared -- what the panel names above the band.
    ruleIds: [...new Set(segments.map((segment) => segment.ruleId).filter(Boolean))],
    // A fault that was already running when the window opened. Worth saying
    // outright: "faulted all night" and "broke at 21:14" read very
    // differently to whoever is deciding what to dispatch.
    faultOpenAtWindowStart: segments[0].state === OPERATIONAL_STATUS_FAULT,
    endState: last.state,
    endStateSinceMs: segments[endStateStartIndex].startMs,
    // True when the current state has held since the window opened, so the
    // panel can say "all window" instead of naming 18:00 as a change point.
    endStateSinceWindowStart: endStateStartIndex === 0,
    // True only when the whole window has already elapsed; the panel says
    // "Final Status" for a closed night and "Current Status" for tonight.
    windowClosed: end <= Date.now(),
  };

  return {
    windowStartMs: start,
    windowEndMs: end,
    durationMs,
    points,
    segments,
    transitions,
    summary,
    faultIntervals,
    /*
     * Whether the engine's verdicts were available to compose at all.
     *
     * False means the rule timeline has not arrived (or the endpoint failed),
     * NOT that the lantern had a clean night. The distinction matters because
     * the Historical map only draws lanterns that HAD an issue, so a band
     * reporting zero fault time on one of those pins is either a real
     * recovery or a missing answer -- and the panel must not present the
     * second as the first.
     */
    hasFaultAuthority: Array.isArray(ruleIntervals),
    heartbeatCount: points.length,
    monitoringCount: points.filter((point) => point.monitoring).length,
    leadInPoint: leadIn,
    /*
     * Whether this window can answer the commanded-state rules at all.
     *
     * The same reading reaches the observation table from two feeds, and only
     * the canonical one carries lamp_ctrl / zcd. A lantern seen all night
     * through the SELMOS copy alone can be classified on its supply and power
     * terms but never on R04 / R05 / R07 / R18, so its band can read a calm
     * ON beside a card naming a relay stuck closed. That is a limit of the
     * stored telemetry, not a disagreement to paper over, and the panel says
     * so rather than letting the two contradict each other silently.
     */
    hasControlRegisters: points.some((point) => point.telemetry.lampCtrl !== null),
  };
};

/**
 * Which heartbeat a pointer at `ratio` across the track is asking about.
 *
 * Resolved by nearest time rather than by a hit target on each marker: at a
 * heartbeat every ~15 minutes the dots sit ~12px apart on a drawer-width
 * track, and overlapping 7px targets make the densest stretches -- the ones
 * worth inspecting -- the hardest to point at. One listener on the track also
 * means the marker count never costs a DOM event handler each.
 */
export const findNearestPointIndex = (points, ratio) => {
  if (!Array.isArray(points) || !points.length) return -1;
  let best = -1;
  let bestDistance = Infinity;
  points.forEach((point, index) => {
    const distance = Math.abs(point.ratio - ratio);
    if (distance < bestDistance) {
      bestDistance = distance;
      best = index;
    }
  });
  return best;
};

/**
 * Axis ticks every `stepHours` across the window, on Malaysia's clock.
 */
export const buildTimelineTicks = (windowStartMs, windowEndMs, stepHours = 3) => {
  const start = Number(windowStartMs);
  const end = Number(windowEndMs);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return [];
  const stepMs = Math.max(1, stepHours) * 60 * 60 * 1000;
  const ticks = [];
  for (let at = start; at <= end; at += stepMs) {
    ticks.push({
      key: `tick-${at}`,
      atMs: at,
      ratio: (at - start) / (end - start),
      label: formatTimelineClock(at),
    });
  }
  return ticks;
};

/*
 * How close to an edge a callout has to be before its chip is clamped inward
 * instead of centred. Shared with the renderer: if the two disagree, labels
 * are placed against positions the chips do not occupy.
 */
export const EDGE_CLAMP_RATIO = 0.08;

/**
 * Greedy left-to-right label placement for the transition callouts.
 *
 * Every transition keeps its tick; only the label chip competes for space.
 * Fault-facing transitions are placed first so a crowded stretch never drops
 * the one boundary the panel exists to show.
 */
export const placeTransitionLabels = (transitions = [], trackWidth = 0, labelWidth = 104) => {
  const keys = new Set();
  if (!trackWidth || !transitions.length) return keys;
  const widthRatio = labelWidth / trackWidth;
  const half = widthRatio / 2;
  /*
   * A chip is centred on its boundary EXCEPT near the panel edges, where the
   * renderer clamps it inward so it is not cut in half. Spacing has to be
   * measured against where the chip actually lands: a clamped 18:52 callout
   * sits a full half-width to the right of its tick, which is how it came to
   * touch its neighbour while this said there was room.
   */
  const drawnCentre = (ratio) => {
    if (ratio < EDGE_CLAMP_RATIO) return ratio + half;
    if (ratio > 1 - EDGE_CLAMP_RATIO) return ratio - half;
    return ratio;
  };
  const placed = [];
  [...transitions]
    .sort((a, b) => {
      if (a.emphasized !== b.emphasized) return a.emphasized ? -1 : 1;
      return a.ratio - b.ratio;
    })
    .forEach((transition) => {
      const centre = drawnCentre(transition.ratio);
      if (placed.every((other) => Math.abs(other - centre) >= widthRatio)) {
        placed.push(centre);
        keys.add(transition.key);
      }
    });
  return keys;
};
