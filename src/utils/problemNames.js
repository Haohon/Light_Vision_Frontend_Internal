// Rule ids mean nothing to the people reading the screens; name the problem.
// Shared by the Statistics "Broken lights" section and the heartbeat
// simulator.
export const PROBLEM_NAMES = Object.freeze({
  R04: 'Light on during the day',
  R05: 'Sensor problem',
  R06: 'Controller clock problem',
  R07: 'Sensor problem',
  R08: 'Lamp not lighting',
  R09: 'Lamp not lighting when dimmed',
  R11: 'Voltage too high',
  R12: 'No power',
  R13: 'Area blackout',
  R14: 'Pole or equipment problem',
  R15: 'Unstable power (flickering)',
  // Rule numbers are the user's workbook's since 21 Oct 2026: R17 is the
  // controller failing to switch the lamp ON, R18 failing to switch it OFF.
  R16: 'Current sensor problem',
  R17: "Controller won't switch lamp on",
  R18: "Light won't switch off",
  R19: 'Sensor problem',
  R20: 'Controller and current sensor problem',
  // Node degraded (27 Oct): the controller says the command failed, but the
  // lamp did what it was told.
  R21: 'Node degraded: says switch-on failed, lamp is lit',
  R22: 'Node degraded: says switch-off failed, lamp is off',
});

// The rules that are not problems, and the warning, in the same plain words.
export const NORMAL_STATE_NAMES = Object.freeze({
  R01: 'Off, working normally',
  R02: 'On, working normally',
  R03: 'Dimmed, working normally',
  R10: 'Voltage too low',
});

export function ruleDisplayName(ruleId) {
  const key = String(ruleId || '').toUpperCase();
  return PROBLEM_NAMES[key] || NORMAL_STATE_NAMES[key] || null;
}
