/*
 * The rule engine's lamp band, in the browser.
 *
 * A lamp under 15 W is dark and from 15 W it is lit, as the engine reads a
 * lamp; a lamp-fault recovery and a lamp lit while told OFF need over 20 W.
 * These are the engine's own numbers (s5-api services/engineLampBand.js, read
 * from the engine's settings); the browser cannot import them, so they are
 * mirrored here, once. test/engine-lamp-band.test.js here and the API's own
 * test/engine-lamp-band.test.js pin them: changing the band on either side
 * fails until both say the same, and no other browser file may draw a lamp
 * line of its own.
 *
 * Until 23 Oct the browser had four: 10 W (the retired V2 engine's) in the
 * live status and the evening hold, 15 W for a fault's ON / OFF, 30 W in the
 * Active Timetable. A 13 W standby reading was lit in one and dark in the next.
 */
export const LAMP_DARK_BELOW_W = 15;
export const LAMP_LIT_ABOVE_W = 20;

const measured = (value) => {
  if (value === null || value === undefined || value === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
};

// Lit by its power, as the engine reads a lamp: from 15 W.
export const isLitByPower = (watts) => {
  const value = measured(watts);
  return value !== null && value >= LAMP_DARK_BELOW_W;
};

// Dark by its power: under 15 W.
export const isDarkByPower = (watts) => {
  const value = measured(watts);
  return value !== null && value < LAMP_DARK_BELOW_W;
};
