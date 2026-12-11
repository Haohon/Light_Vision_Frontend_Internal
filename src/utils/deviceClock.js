/*
 * How far ahead of the clock a reading's own timestamp may be and still be a
 * reading of now, not a broken clock. The API uses the same figure for every
 * such check (s5-api src/utils/deviceClock.js); test/device-clock.test.js
 * pins both to 120 s, so change them together.
 *
 * Node clocks run a second or two ahead of ours, and an operator's PC clock
 * can run behind. A 0 s allowance turns a reading that has just arrived into
 * "from the future": the rule engine held 3,470 such readings on 21 Oct
 * (D1A8's power-up never cleared its "No power"), and here it would draw the
 * lantern OFFLINE.
 */
export const DEVICE_CLOCK_AHEAD_TOLERANCE_MS = 120_000;

// A timestamp too far ahead of `nowMs` to be a reading of now.
export const isAheadOfClock = (stampMs, nowMs = Date.now()) =>
  Number.isFinite(stampMs) &&
  Number.isFinite(nowMs) &&
  stampMs > nowMs + DEVICE_CLOCK_AHEAD_TOLERANCE_MS;
