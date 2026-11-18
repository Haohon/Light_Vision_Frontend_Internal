import test from 'node:test';
import assert from 'node:assert/strict';

import {
  EDGE_CLAMP_RATIO,
  TIMELINE_CARRY_MS,
  TIMELINE_STATE_NO_DATA,
  buildHistoricalStatusTimeline,
  buildTimelineTicks,
  classifyHeartbeatRow,
  findNearestPointIndex,
  formatTimelineClock,
  formatTimelineDuration,
  findStandingInterval,
  normalizeRuleIntervals,
  placeTransitionLabels,
  toRuleRecord,
} from '../src/features/map/historicalStatusTimeline.js';

// 21 Sep 2026 18:00 MYT -> 22 Sep 2026 18:00 MYT, the window the Historical
// page reviews and the one the screenshot in the brief is taken from.
const WINDOW_START = Date.parse('2026-09-21T18:00:00+08:00');
const WINDOW_END = WINDOW_START + 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;

const at = (hoursFromStart) => new Date(WINDOW_START + hoursFromStart * HOUR).toISOString();

// A lit lantern: inside the 206-260 V band with real lamp load.
const lit = (hoursFromStart, overrides = {}) => ({
  timestamp: at(hoursFromStart),
  source: 'CANONICAL_HEARTBEAT_V1',
  ack_code: 'H1',
  vrms: 240.1,
  irms: 0.824,
  power_w: 195.4,
  pf: 0.992,
  pf_source: 'reported',
  ...overrides,
});

// Dark and drawing nothing: the workbook's R01 normal off.
const dark = (hoursFromStart, overrides = {}) =>
  lit(hoursFromStart, {
    irms: 0.016,
    power_w: 3,
    pf: null,
    pf_source: null,
    ...overrides,
  });

// Over the 260 V ceiling is R11 -- a supply fault, with no power term in the
// rule at all, so a dark lantern on a bad supply is still a fault.
const overVoltage = (hoursFromStart) => lit(hoursFromStart, { vrms: 281.4, power_w: 0.4, irms: 0 });

// A heartbeat says whether the lamp was lit, by the engine's lamp band; a
// fault on the band is the engine's alone, from its rule intervals. Until
// 23 Oct a reading over 260 V was drawn as an R11 fault here, and one lit
// while told OFF as R18, whether or not the engine had raised either.
test("a heartbeat row shows its lamp from its own reading; a fault is the engine's alone", () => {
  assert.equal(classifyHeartbeatRow(lit(0)).state, 'ON');
  assert.equal(classifyHeartbeatRow(dark(0)).state, 'OFF');

  const overVoltageRow = classifyHeartbeatRow(overVoltage(0));
  assert.equal(overVoltageRow.state, 'OFF', 'dark at 0.4 W, and no fault the engine did not raise');
  assert.equal(overVoltageRow.ruleId, null);
  // 13 W is a powered driver with its lamp dark (the engine's band).
  assert.equal(classifyHeartbeatRow(lit(0, { power_w: 13, irms: 0.14 })).state, 'OFF');
  // Lit from 21 W since 11 Nov (20 W from 6 Nov): 16.9 W and 20 W are dark.
  assert.equal(classifyHeartbeatRow(lit(0, { power_w: 16.9 })).state, 'OFF');
  assert.equal(classifyHeartbeatRow(lit(0, { power_w: 20 })).state, 'OFF');
  assert.equal(classifyHeartbeatRow(lit(0, { power_w: 21 })).state, 'ON');
});

/*
 * A normal ON or OFF reached from a bare telemetry row carries NO rule id,
 * and the timeline must not invent one. The workbook does have rows for them
 * (R01 off, R02 on) and reading those ids out of the catalog would be one
 * line -- but a rule id on this screen reads as "the engine decided this",
 * and for these readings it did not. A fault projection names its rule
 * because the projection IS the workbook row; a normal one only says what the
 * registers show. The tooltip therefore prints the rule line only when the
 * classifier supplied one.
 */
test('a normal ON or OFF from a bare row claims no rule id', () => {
  assert.equal(classifyHeartbeatRow(lit(0)).ruleId, null);
  assert.equal(classifyHeartbeatRow(dark(0)).ruleId, null);
});

/*
 * The endpoint's rows carry `power_w`; the browser rule projection reads
 * `pwr` and nothing else. Handing it the row untouched drops every power term
 * and reports a lantern drawing 195 W as OFF, so the shape adapter is the
 * thing that has to be pinned, not the classifier behind it.
 */
test('the rule record adapter carries power across the endpoint field name', () => {
  const record = toRuleRecord(lit(0));
  assert.equal(record.pwr, 195.4);
  assert.equal(record.vrms, 240.1);
  assert.equal(record.irms, 0.824);
  assert.equal(record.ack_code, 'H1');
  // Kept under its own name: the R04 day-burner window resolves the reading's
  // hour from it, and without it that test would run against the wall clock.
  assert.equal(record.timestamp, at(0));
});

/*
 * R18: commanded OFF, still drawing lamp load, supply healthy. The band has
 * to agree with the rule the card beside it names, and it can only do that if
 * the control registers reach the projection. Before they did, this reading
 * classified as an ordinary ON.
 */
// Workbook R18: lit while commanded OFF, with the node reporting its OFF
// command failed (OFF_CTRL 0 among reported bits).
test('a control stuck ON is a FAULT on the band when the engine raised it', () => {
  // The reading alone: a lit lamp, whatever its registers.
  const relayStuck = classifyHeartbeatRow(
    lit(4, { lamp_ctrl: 0, zcd: 1, off_ctrl: 0, on_ctrl: 1, dim_ctrl: 1 }),
  );
  assert.equal(relayStuck.state, 'ON');
  assert.equal(relayStuck.ruleId, null);
  // The engine's R18 over it is what puts FAULT on the band, named.
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(4, { lamp_ctrl: 0, zcd: 1, off_ctrl: 0, on_ctrl: 1, dim_ctrl: 1 })],
    ruleIntervals: [{ rule_id: 'R18', status: 'NODE_FAULT', from: at(4), to: at(5) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const fault = timeline.segments.find((segment) => segment.state === 'FAULT');
  assert.equal(fault.ruleId, 'R18');
});

test('the control registers survive the rule record adapter', () => {
  const record = toRuleRecord(
    lit(0, { lamp_ctrl: 0, zcd: 1, on_ctrl: 0, off_ctrl: 1, dim_ctrl: 0 }),
  );
  assert.equal(record.lamp_ctrl, 0);
  assert.equal(record.zcd, 1);
  assert.equal(record.on_ctrl, 0);
  assert.equal(record.off_ctrl, 1);
  assert.equal(record.dim_ctrl, 0);
  // A row that carries none of them (the SELMOS copy of a reading) yields
  // nulls, never zeros -- zero is "commanded off" and would invent a fault.
  const bare = toRuleRecord(lit(0));
  assert.equal(bare.lamp_ctrl, null);
  assert.equal(bare.zcd, null);
});

/*
 * lamp_ctrl is TRI-state per the workbook (0 OFF, 1 ON, 2 DIM), not a flag.
 * Carrying it as a number rather than a boolean is what lets the card label a
 * DIM reading as DIM; 524 readings in a two-day window carry the value 2.
 */
test('lamp control is carried as the tri-state value, not a flag', () => {
  const dimmed = classifyHeartbeatRow(lit(2, { lamp_ctrl: 2, zcd: 1 }));
  assert.equal(dimmed.telemetry.lampCtrl, 2);
  const off = classifyHeartbeatRow(lit(2, { lamp_ctrl: 0, zcd: 1 }));
  assert.equal(off.telemetry.lampCtrl, 0);
});

/*
 * The controller's status byte and message header. None of it classifies
 * anything -- it is what makes a heartbeat readable as an event -- and all of
 * it is null on a SELMOS-sourced row, which carries no status byte.
 */
test('the controller status fields reach the point when the reading has them', () => {
  const controller = classifyHeartbeatRow(
    lit(1, {
      ack_code_meaning: 'Power Cut',
      message_id: '10099',
      queue_msg: 0,
      dc_v: 4.899,
      brightness_percent: 0,
      ac_status: 0,
      vsensor: 1,
      auto_profile: 1,
      gps_timefix: 3,
      hdop: '11',
    }),
  );
  assert.equal(controller.telemetry.ackMeaning, 'Power Cut');
  assert.equal(controller.telemetry.messageId, '10099');
  assert.equal(controller.telemetry.queueMsg, 0);
  assert.equal(controller.telemetry.dcRailV, 4.899);
  assert.equal(controller.telemetry.brightnessPct, 0);
  assert.equal(controller.telemetry.acStatus, 0);
  assert.equal(controller.telemetry.vsensor, 1);
  assert.equal(controller.telemetry.autoProfile, 1);
  assert.equal(controller.telemetry.gpsTimefix, 3);
  assert.equal(controller.telemetry.hdop, '11');

  // A SELMOS copy carries none of it, and every one must come back null so
  // the card can leave the whole group out rather than print dashes. Zero is
  // a real reading ("AC absent") and must survive; null is its absence.
  const selmos = classifyHeartbeatRow(lit(1));
  assert.equal(selmos.telemetry.acStatus, null);
  assert.equal(selmos.telemetry.dcRailV, null);
  assert.equal(selmos.telemetry.ackMeaning, null);
  assert.equal(selmos.telemetry.queueMsg, null);
});

test('the telemetry on a point is the telemetry the classifier was handed', () => {
  const point = classifyHeartbeatRow(lit(3));
  assert.deepEqual(
    { vrms: point.telemetry.vrms, irms: point.telemetry.irms, power: point.telemetry.power },
    { vrms: 240.1, irms: 0.824, power: 195.4 },
  );
  assert.equal(point.telemetry.pfSource, 'reported');
  assert.equal(point.telemetry.source, 'CANONICAL_HEARTBEAT_V1');
});

test('segments tile the whole window with no gap and no overlap', () => {
  const { segments, durationMs } = buildHistoricalStatusTimeline({
    rows: [lit(0.5), lit(1), dark(14), dark(14.5)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(segments[0].startMs, WINDOW_START);
  assert.equal(segments[segments.length - 1].endMs, WINDOW_END);
  segments.slice(1).forEach((segment, index) => {
    assert.equal(segment.startMs, segments[index].endMs);
  });
  const covered = segments.reduce((total, segment) => total + segment.durationMs, 0);
  assert.equal(covered, durationMs);
});

test('a heartbeat speaks for at most the carry window, then the band reports No Data', () => {
  const { segments } = buildHistoricalStatusTimeline({
    rows: [lit(1)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const on = segments.find((segment) => segment.state === 'ON');
  assert.equal(on.startMs, WINDOW_START + HOUR);
  assert.equal(on.durationMs, TIMELINE_CARRY_MS);
  // Before the reading and after it has stopped speaking: No Data, never an
  // invented OFF and never 23 hours of ON.
  assert.equal(segments[0].state, TIMELINE_STATE_NO_DATA);
  assert.equal(segments[segments.length - 1].state, TIMELINE_STATE_NO_DATA);
});

/*
 * A lantern that last reported at 17:50 was in a known state at 18:00.
 * Opening the window at No Data would report a gap that did not happen, so
 * rows before the window are read for the opening state and never drawn.
 */
test('the state the window opens in comes from the last reading before it', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(-1 / 6), lit(2)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(timeline.segments[0].state, 'ON');
  assert.equal(timeline.segments[0].startMs, WINDOW_START);
  // Read, not drawn: the lead-in reading is not one of the window's markers.
  assert.equal(timeline.points.length, 1);
  assert.equal(timeline.heartbeatCount, 1);
  assert.equal(timeline.leadInPoint.timestampMs, WINDOW_START - 10 * 60 * 1000);
});

test('a lead-in reading older than the carry window does not open the band', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(-3)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(timeline.segments.length, 1);
  assert.equal(timeline.segments[0].state, TIMELINE_STATE_NO_DATA);
  assert.equal(timeline.heartbeatCount, 0);
});

test('the same instant from both feeds is one heartbeat, and keeps its ack code', () => {
  const canonical = lit(1);
  const selmosCopy = { ...lit(1), source: 'SELMOS_DB', ack_code: null };
  const timeline = buildHistoricalStatusTimeline({
    rows: [selmosCopy, canonical],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(timeline.points.length, 1);
  assert.equal(timeline.points[0].telemetry.ackCode, 'H1');
  assert.equal(timeline.points[0].telemetry.source, 'CANONICAL_HEARTBEAT_V1');
});

test('fault transitions are named and flagged for emphasis', () => {
  // Lit through the evening, the engine's supply fault overnight, lit again,
  // then off.
  const rows = [
    ...[0.25, 1, 2].map((hours) => lit(hours)),
    ...[3, 3.5, 4].map((hours) => overVoltage(hours)),
    ...[5, 5.5].map((hours) => lit(hours)),
    ...[13, 13.5].map((hours) => dark(hours)),
  ];
  const { transitions } = buildHistoricalStatusTimeline({
    rows,
    ruleIntervals: [{ rule_id: 'R11', status: 'SUPPLY_FAULT', from: at(3), to: at(5) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const named = transitions.map(
    (transition) => `${transition.from}->${transition.to}:${transition.label}`,
  );

  assert.ok(named.includes('ON->FAULT:Fault Start'), named.join(' | '));
  assert.ok(named.includes('FAULT->ON:Recovered'), named.join(' | '));
  assert.ok(named.includes('NO_DATA->ON:Lamp ON'), named.join(' | '));

  transitions.forEach((transition) => {
    assert.equal(
      transition.emphasized,
      transition.from === 'FAULT' || transition.to === 'FAULT',
      `${transition.from}->${transition.to}`,
    );
  });
});

test('a No Data to FAULT boundary is a transition in its own right', () => {
  const { transitions } = buildHistoricalStatusTimeline({
    rows: [overVoltage(6)],
    ruleIntervals: [{ rule_id: 'R11', status: 'SUPPLY_FAULT', from: at(6), to: at(7) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const entering = transitions.find((transition) => transition.to === 'FAULT');
  assert.equal(entering.from, TIMELINE_STATE_NO_DATA);
  assert.equal(entering.label, 'Fault Start');
  assert.equal(entering.emphasized, true);
});

/*
 * Only the canonical copy of a reading carries lamp_ctrl. A window seen
 * entirely through the SELMOS copy cannot answer R04 / R18 at all, and the
 * panel has to say so rather than presenting a supply-only verdict as the
 * whole story.
 */
test('the window reports whether it could see the control registers', () => {
  const withoutControls = buildHistoricalStatusTimeline({
    rows: [lit(1), lit(2)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(withoutControls.hasControlRegisters, false);

  const withControls = buildHistoricalStatusTimeline({
    rows: [lit(1), lit(2, { lamp_ctrl: 1, zcd: 1 })],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(withControls.hasControlRegisters, true);
});

test('the summary counts contiguous fault spans, not faulted heartbeats', () => {
  const rows = [
    lit(0.25),
    ...[1, 1.5, 2].map((hours) => overVoltage(hours)),
    lit(3),
    ...[4, 4.5].map((hours) => overVoltage(hours)),
    lit(6),
  ];
  const { summary } = buildHistoricalStatusTimeline({
    rows,
    ruleIntervals: [
      { rule_id: 'R11', status: 'SUPPLY_FAULT', from: at(1), to: at(2.5) },
      { rule_id: 'R11', status: 'SUPPLY_FAULT', from: at(4), to: at(5) },
    ],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(summary.faultEpisodes, 2);
});

test('the summary durations and percentages add up to the whole window', () => {
  const { summary, durationMs } = buildHistoricalStatusTimeline({
    rows: [lit(0.25), lit(1), overVoltage(2), dark(13)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const total = Object.values(summary.totals).reduce((sum, value) => sum + value, 0);
  assert.equal(total, durationMs);
  const percent = Object.values(summary.percentages).reduce((sum, value) => sum + value, 0);
  assert.ok(Math.abs(percent - 100) < 1e-9, String(percent));
});

/*
 * The composer splits a standing fault wherever the lamp axis underneath it
 * changes, so the final SEGMENT of a 24-hour fault starts hours after the
 * fault did. Node 63B1 reported "FAULT since 07:29" for a fault that had been
 * running since the previous night.
 */
test('the current state is dated from when it began, not from its last segment', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(1), dark(8), lit(13), dark(20)],
    ruleIntervals: [STANDING_R08],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.ok(timeline.segments.length > 1, 'the lamp axis should split the fault');
  assert.equal(timeline.summary.endState, 'FAULT');
  assert.equal(timeline.summary.endStateSinceMs, WINDOW_START);
  assert.equal(timeline.summary.endStateSinceWindowStart, true);
});

test('the end state is the last span, with the instant it began', () => {
  const { summary } = buildHistoricalStatusTimeline({
    rows: [lit(0.25), dark(23.5)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(summary.endState, 'OFF');
  assert.equal(summary.endStateSinceMs, WINDOW_START + 23.5 * HOUR);
  assert.equal(summary.endStateSinceWindowStart, false);
  assert.equal(summary.windowClosed, WINDOW_END <= Date.now());
});

test('an empty or inverted window yields nothing rather than throwing', () => {
  assert.equal(buildHistoricalStatusTimeline({}).segments.length, 0);
  assert.equal(
    buildHistoricalStatusTimeline({
      rows: [lit(1)],
      windowStartMs: WINDOW_END,
      windowEndMs: WINDOW_START,
    }).summary,
    null,
  );
});

test('a window with no rows at all is one No Data span', () => {
  const { segments, summary } = buildHistoricalStatusTimeline({
    rows: [],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(segments.length, 1);
  assert.equal(segments[0].state, TIMELINE_STATE_NO_DATA);
  assert.equal(summary.percentages.NO_DATA, 100);
});

test('the nearest heartbeat to a pointer position is the one it selects', () => {
  const { points } = buildHistoricalStatusTimeline({
    rows: [lit(1), lit(6), lit(12)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(findNearestPointIndex(points, 0), 0);
  assert.equal(findNearestPointIndex(points, 6 / 24), 1);
  assert.equal(findNearestPointIndex(points, 1), 2);
  assert.equal(findNearestPointIndex([], 0.5), -1);
});

test('the axis runs the operational clock from 18:00 back to 18:00', () => {
  const ticks = buildTimelineTicks(WINDOW_START, WINDOW_END, 3);
  assert.deepEqual(
    ticks.map((tick) => tick.label),
    ['18:00', '21:00', '00:00', '03:00', '06:00', '09:00', '12:00', '15:00', '18:00'],
  );
  assert.equal(ticks[0].ratio, 0);
  assert.equal(ticks[ticks.length - 1].ratio, 1);
});

test('labels are thinned to fit, and a fault boundary never loses its own', () => {
  const transitions = [
    { key: 'a', ratio: 0.5, emphasized: true },
    { key: 'b', ratio: 0.505, emphasized: false },
    { key: 'c', ratio: 0.9, emphasized: false },
  ];
  const placed = placeTransitionLabels(transitions, 600, 76);
  assert.ok(placed.has('a'));
  assert.ok(!placed.has('b'));
  assert.ok(placed.has('c'));
  assert.equal(placeTransitionLabels(transitions, 0).size, 0);
});

/*
 * A chip at the very start of the window is clamped inward so the drawer does
 * not cut it in half, which puts it a half-width to the RIGHT of its tick.
 * Spacing measured against the tick instead of the drawn chip is how
 * "Lamp OFF 18:52" came to sit against its neighbour.
 */
test('an edge-clamped label is spaced from where it is actually drawn', () => {
  const trackWidth = 600;
  const labelWidth = 104;
  const halfInRatio = labelWidth / trackWidth / 2; // 0.0867
  const transitions = [
    { key: 'edge', ratio: 0.01, emphasized: false },
    // Clear of the edge chip's TICK, but underneath the chip once clamped.
    { key: 'next', ratio: 0.01 + halfInRatio, emphasized: false },
  ];
  const placed = placeTransitionLabels(transitions, trackWidth, labelWidth);
  assert.ok(placed.has('edge'));
  assert.ok(!placed.has('next'));

  // Well clear of it, and both are drawn.
  const spaced = placeTransitionLabels(
    [
      { key: 'edge', ratio: 0.01, emphasized: false },
      { key: 'far', ratio: 0.6, emphasized: false },
    ],
    trackWidth,
    labelWidth,
  );
  assert.equal(spaced.size, 2);
});

test('the renderer and the placement share one edge-clamp threshold', () => {
  assert.equal(EDGE_CLAMP_RATIO, 0.08);
});

test('clock and duration formatting read on Malaysia time', () => {
  assert.equal(formatTimelineClock(WINDOW_START), '18:00');
  assert.equal(formatTimelineClock(WINDOW_START + 8 * HOUR), '02:00');
  assert.equal(formatTimelineDuration(9 * HOUR + 12 * 60 * 1000), '9h 12m');
  assert.equal(formatTimelineDuration(48 * 60 * 1000), '48m');
  assert.equal(formatTimelineDuration(0), '0m');
});

/*
|--------------------------------------------------------------------------
| The engine's verdicts, composed over the heartbeat band
|--------------------------------------------------------------------------
| Node 63B1 is the case these pin. The Historical map drew it BECAUSE it was
| faulted -- R08 ACTIVATED 2026-09-20 19:37 MYT, never resolved -- and the
| band re-derived it from raw telemetry as a calm ON/OFF night with 0m of
| fault. The registers a SELMOS-sourced reading carries cannot express R08 at
| all, and nothing can be derived from a lantern that has gone quiet, so the
| engine's own decisions are the only thing that can answer this.
*/

// R08 standing from two days before the window and never resolved.
const STANDING_R08 = {
  rule_id: 'R08',
  status: 'LANTERN_FAULT',
  from: '2026-09-20T11:37:28.000Z',
  to: null,
};

test('a fault standing before the window covers the whole window', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [dark(1), dark(6), dark(12)],
    ruleIntervals: [STANDING_R08],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  // Every segment is FAULT, and together they are the whole window. The band
  // is split internally by the lamp axis running underneath the fault, which
  // is why this asserts coverage rather than a segment count.
  assert.ok(
    timeline.segments.every((segment) => segment.state === 'FAULT' && segment.ruleId === 'R08'),
  );
  assert.equal(timeline.summary.totals.FAULT, timeline.durationMs);
  // Internal seams between two FAULT segments are not transitions.
  assert.equal(timeline.transitions.length, 0);
  assert.equal(timeline.summary.percentages.FAULT, 100);
  assert.equal(timeline.summary.faultEpisodes, 1);
  assert.deepEqual(timeline.summary.ruleIds, ['R08']);
  assert.equal(timeline.summary.faultOpenAtWindowStart, true);
});

/*
 * The precedence that makes the band agree with the map. A faulted lantern is
 * red there whatever its lamp is doing, and silence never clears a fault --
 * so an engine interval has to outrank BOTH the lit projection and No Data.
 */
test('an engine fault outranks the lit projection and outranks silence', () => {
  const litUnderFault = buildHistoricalStatusTimeline({
    // A reading that projects a healthy ON, inside a standing fault.
    rows: [lit(2)],
    ruleIntervals: [STANDING_R08],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(litUnderFault.segments[0].state, 'FAULT');
  // The lit axis is kept underneath, not lost.
  assert.equal(
    litUnderFault.segments.find(
      (segment) =>
        segment.startMs <= WINDOW_START + 2 * HOUR && segment.endMs > WINDOW_START + 2 * HOUR,
    ).litState,
    'ON',
  );

  // No heartbeat at all in the window: still a fault, never No Data.
  const silentUnderFault = buildHistoricalStatusTimeline({
    rows: [],
    ruleIntervals: [STANDING_R08],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(silentUnderFault.summary.totals.NO_DATA, 0);
  assert.equal(silentUnderFault.summary.totals.FAULT, silentUnderFault.durationMs);
});

test('a fault that opens and closes inside the window bounds its own span', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(0.5), lit(2), lit(4), lit(5.5), lit(7)],
    ruleIntervals: [
      {
        rule_id: 'R18',
        status: 'LANTERN_FAULT',
        from: at(3),
        to: at(6),
      },
    ],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const faultSegments = timeline.segments.filter((segment) => segment.state === 'FAULT');
  assert.equal(faultSegments[0].startMs, WINDOW_START + 3 * HOUR);
  assert.equal(faultSegments[faultSegments.length - 1].endMs, WINDOW_START + 6 * HOUR);
  assert.equal(timeline.summary.totals.FAULT, 3 * HOUR);
  assert.ok(faultSegments.every((segment) => segment.ruleId === 'R18'));
  assert.equal(timeline.summary.faultEpisodes, 1);
  assert.equal(timeline.summary.faultOpenAtWindowStart, false);

  // The boundaries the engine recorded are transitions in their own right,
  // even though no heartbeat landed on either of them.
  const entering = timeline.transitions.find((transition) => transition.to === 'FAULT');
  const leaving = timeline.transitions.find((transition) => transition.from === 'FAULT');
  assert.equal(entering.atMs, WINDOW_START + 3 * HOUR);
  assert.equal(entering.ruleId, 'R18');
  assert.equal(entering.emphasized, true);
  assert.equal(leaving.atMs, WINDOW_START + 6 * HOUR);
  assert.equal(leaving.emphasized, true);
});

/*
 * A register-derived fault carries no rule id. Where the engine's interval
 * starts underneath one, the band was already red and stays red -- that seam
 * is not a handoff and must not draw a callout.
 */
// Until 23 Oct a reading could open an unnamed fault of its own (over 260 V
// here) ahead of the engine's. Every FAULT on the band now names its rule.
test('a reading never opens a fault the engine did not raise', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [overVoltage(-1 / 12), lit(3)],
    ruleIntervals: [{ rule_id: 'R18', status: 'LANTERN_FAULT', from: at(0.1), to: at(4) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(
    timeline.segments[0].state,
    'OFF',
    "the reading before the engine's fault: a dark lamp",
  );
  assert.ok(
    timeline.segments
      .filter((segment) => segment.state === 'FAULT')
      .every((segment) => segment.ruleId === 'R18'),
  );
  assert.equal(
    timeline.transitions.filter(
      (transition) => transition.from === 'FAULT' && transition.to === 'FAULT',
    ).length,
    0,
  );
});

test('a heartbeat inside a standing fault carries the rule it was under', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [dark(1), dark(20)],
    ruleIntervals: [{ rule_id: 'R08', status: 'LANTERN_FAULT', from: at(0.5), to: at(5) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(timeline.points[0].standingRuleId, 'R08');
  assert.equal(timeline.points[0].standingStatus, 'LANTERN_FAULT');
  // The registers still say what they say; the two are reported separately.
  assert.equal(timeline.points[0].state, 'OFF');
  assert.equal(timeline.points[1].standingRuleId, null);
});

/*
 * "Not answered yet" and "answered: no faults" must not look alike. The
 * Historical map only draws lanterns that HAD an issue, so a band showing
 * zero fault time on one of those pins is either a real recovery or a missing
 * answer, and the panel has to be able to tell the reader which.
 */
test('a missing rule timeline is distinguishable from a clean night', () => {
  const unanswered = buildHistoricalStatusTimeline({
    rows: [lit(1)],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(unanswered.hasFaultAuthority, false);

  const answeredClean = buildHistoricalStatusTimeline({
    rows: [lit(1)],
    ruleIntervals: [],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(answeredClean.hasFaultAuthority, true);
  assert.equal(answeredClean.summary.totals.FAULT, 0);

  assert.equal(buildHistoricalStatusTimeline({}).hasFaultAuthority, false);
});

test('rule intervals are clipped to the window and never dropped for standing', () => {
  const intervals = normalizeRuleIntervals([STANDING_R08], WINDOW_START, WINDOW_END);
  assert.equal(intervals.length, 1);
  assert.equal(intervals[0].startMs, WINDOW_START);
  assert.equal(intervals[0].endMs, WINDOW_END);
  assert.equal(intervals[0].openedBeforeWindow, true);
  assert.equal(intervals[0].stillStanding, true);

  // Entirely before the window: nothing to draw.
  assert.equal(
    normalizeRuleIntervals([{ rule_id: 'R08', from: at(-6), to: at(-3) }], WINDOW_START, WINDOW_END)
      .length,
    0,
  );

  assert.equal(normalizeRuleIntervals(null, WINDOW_START, WINDOW_END).length, 0);
});

test('touching intervals merge only when they carry the same rule', () => {
  const sameRule = normalizeRuleIntervals(
    [
      { rule_id: 'R08', from: at(2), to: at(5) },
      { rule_id: 'R08', from: at(5), to: at(8) },
    ],
    WINDOW_START,
    WINDOW_END,
  );
  assert.equal(sameRule.length, 1);
  assert.equal(sameRule[0].startMs, WINDOW_START + 2 * HOUR);
  assert.equal(sameRule[0].endMs, WINDOW_START + 8 * HOUR);

  // Two DIFFERENT rules abutting stay two intervals. Node 94D6 hands R18 off
  // to R04 at 08:45; merging them made the band report "R18 Fault Ended" at
  // the instant an R04 day burner ended.
  const handoff = normalizeRuleIntervals(
    [
      { rule_id: 'R18', from: at(2), to: at(5) },
      { rule_id: 'R04', from: at(5), to: at(8) },
    ],
    WINDOW_START,
    WINDOW_END,
  );
  assert.equal(handoff.length, 2);
  assert.deepEqual(
    handoff.map((interval) => interval.ruleId),
    ['R18', 'R04'],
  );
});

test('one fault handing off to another is its own transition', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(1), lit(4), lit(7)],
    ruleIntervals: [
      { rule_id: 'R18', status: 'LANTERN_FAULT', from: at(2), to: at(5) },
      { rule_id: 'R04', status: 'DAY_BURNER', from: at(5), to: at(8) },
    ],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  const handoff = timeline.transitions.find(
    (transition) => transition.atMs === WINDOW_START + 5 * HOUR,
  );
  assert.equal(handoff.from, 'FAULT');
  assert.equal(handoff.to, 'FAULT');
  assert.equal(handoff.label, 'R18 → R04');
  assert.equal(handoff.emphasized, true);

  // The rule that ENDED at 8h is R04, not the R18 that started the run.
  const ending = timeline.transitions.find(
    (transition) => transition.atMs === WINDOW_START + 8 * HOUR,
  );
  assert.equal(ending.from, 'FAULT');
  assert.equal(ending.ruleId, 'R04');

  // Still one continuous red run, so one episode.
  assert.equal(timeline.summary.faultEpisodes, 1);
  assert.deepEqual(timeline.summary.ruleIds, ['R18', 'R04']);
});

test('the standing interval at an instant is the one containing it', () => {
  const intervals = normalizeRuleIntervals(
    [{ rule_id: 'R08', from: at(2), to: at(5) }],
    WINDOW_START,
    WINDOW_END,
  );
  assert.equal(findStandingInterval(intervals, WINDOW_START + 3 * HOUR).ruleId, 'R08');
  // Half open: the closing instant already belongs to what comes after.
  assert.equal(findStandingInterval(intervals, WINDOW_START + 5 * HOUR), null);
  assert.equal(findStandingInterval(intervals, WINDOW_START + HOUR), null);
});

test('segments still tile the window once engine faults are composed in', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [lit(0.5), dark(3), lit(9), dark(15)],
    ruleIntervals: [
      { rule_id: 'R08', from: at(2), to: at(4) },
      { rule_id: 'R11', from: at(10.5), to: null },
    ],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.equal(timeline.segments[0].startMs, WINDOW_START);
  assert.equal(timeline.segments[timeline.segments.length - 1].endMs, WINDOW_END);
  timeline.segments.slice(1).forEach((segment, index) => {
    assert.equal(segment.startMs, timeline.segments[index].endMs);
  });
  const total = Object.values(timeline.summary.totals).reduce((sum, value) => sum + value, 0);
  assert.equal(total, timeline.durationMs);
  assert.equal(timeline.summary.faultEpisodes, 2);
  assert.deepEqual(timeline.summary.ruleIds, ['R08', 'R11']);
});

// User, 18 Nov 2026: a lantern fault clears only from 50 W; a heartbeat at 21
// to under 50 W while it stands is tagged Monitoring (amber), and stays a
// lantern fault on the band.
test('a lantern fault held at 21-50 W marks its heartbeats monitoring', () => {
  const timeline = buildHistoricalStatusTimeline({
    rows: [
      lit(1, { power_w: 14.2, irms: 0.08 }),
      lit(2, { power_w: 32.5, irms: 0.15 }),
      lit(3, { power_w: 49.9, irms: 0.21 }),
      lit(4, { power_w: 50, irms: 0.22 }),
      lit(6, { power_w: 30, irms: 0.14 }),
    ],
    ruleIntervals: [{ rule_id: 'R08', status: 'LANTERN_FAULT', from: at(1), to: at(4) }],
    windowStartMs: WINDOW_START,
    windowEndMs: WINDOW_END,
  });
  assert.deepEqual(
    timeline.points.map((point) => point.monitoring),
    [false, true, true, false, false],
    'under 21 W is the fault itself; 50 W cleared it; 30 W with no fault standing is a normal ON',
  );
  assert.equal(timeline.monitoringCount, 2);
});
