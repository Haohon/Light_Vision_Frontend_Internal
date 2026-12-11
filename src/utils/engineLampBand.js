/*
 * The rule engine's lamp band, in the browser.
 *
 * A lamp under 21 W is dark and from 21 W it is lit, as the engine reads a
 * lamp; a lantern-fault recovery needs 50 W.
 * These are the engine's own numbers (s5-api services/engineLampBand.js, read
 * from the engine's settings); the browser cannot import them, so they are
 * mirrored here, once. test/engine-lamp-band.test.js here and the API's own
 * test/engine-lamp-band.test.js pin them: changing the band on either side
 * fails until both say the same, and no other browser file may draw a lamp
 * line of its own, so a reading is never lit in one view and dark in the
 * next.
 */
// Lit from 21 W: the lamp-fault clear line.
export const LAMP_DARK_BELOW_W = 21;
export const LAMP_LIT_ABOVE_W = 21;
// A lantern fault clears only from 50 W; a judging
// reading at 21 to under 50 W holds it, and the card and timeline tag it
// Monitoring. The engine's lanternFaultClearPowerMin.
export const LANTERN_FAULT_CLEAR_W = 50;

const measured = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// Lit by its power, as the engine reads a lamp: from 21 W.
export const isLitByPower = (watts) => {
  const value = measured(watts);
  return value !== null && value >= LAMP_DARK_BELOW_W;
};

// Dark by its power: under 20 W.
export const isDarkByPower = (watts) => {
  const value = measured(watts);
  return value !== null && value < LAMP_DARK_BELOW_W;
};

// In the monitoring band: too bright for a lantern fault, not bright enough to
// clear one (21 to under 50 W). Only says anything about a lantern whose
// lantern fault is standing; a healthy lantern there is a normal ON.
export const isLanternFaultMonitoringPower = (watts) => {
  const value = measured(watts);
  return value !== null && value >= LAMP_DARK_BELOW_W && value < LANTERN_FAULT_CLEAR_W;
};

// The lantern-fault rules a monitoring reading holds (the engine's R08 / R09).
export const LANTERN_FAULT_RULE_IDS = Object.freeze(['R08', 'R09']);
