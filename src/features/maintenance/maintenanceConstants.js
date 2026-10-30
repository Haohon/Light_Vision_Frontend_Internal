/**
 * Maintenance tickets: statuses, priorities and the words the board uses.
 * The server owns the tickets (see api/maintenance.js); this is presentation.
 */

import { CONTROLLER_HELD_OFF_PROBLEM_NAME } from '../../utils/controllerFault.js';

export const TICKET_STATUS = {
  TODO: 'todo',
  IN_PROGRESS: 'in_progress',
  ON_HOLD: 'on_hold',
  RESOLVED: 'resolved',
};

export const OPEN_TICKET_STATUSES = Object.freeze([
  TICKET_STATUS.TODO,
  TICKET_STATUS.IN_PROGRESS,
  TICKET_STATUS.ON_HOLD,
]);

// The board's columns, in order, with the one line that says what each means.
export const BOARD_COLUMNS = Object.freeze([
  { id: TICKET_STATUS.TODO, label: 'To-do', hint: 'Waiting for a crew to start' },
  { id: TICKET_STATUS.IN_PROGRESS, label: 'In progress', hint: 'A crew is working on it' },
  { id: TICKET_STATUS.ON_HOLD, label: 'On hold', hint: 'Blocked, waiting on something' },
  { id: TICKET_STATUS.RESOLVED, label: 'Resolved', hint: 'Closed in the last 7 days' },
]);

export const STATUS_LABELS = Object.freeze({
  todo: 'To-do',
  in_progress: 'In progress',
  on_hold: 'On hold',
  resolved: 'Resolved',
});

export const PRIORITY_META = Object.freeze({
  P1: { label: 'Urgent', short: 'P1' },
  P2: { label: 'High', short: 'P2' },
  P3: { label: 'Normal', short: 'P3' },
});
export const PRIORITY_OPTIONS = Object.freeze(['P1', 'P2', 'P3']);

export const HOLD_REASONS = Object.freeze([
  { id: 'ACCESS_RESTRICTED', label: 'Cannot get to the pole (access restricted)' },
  { id: 'UTILITY_COORDINATION', label: 'Waiting for TNB or another utility' },
  { id: 'PARTS_AWAITING', label: 'Waiting for parts' },
  { id: 'SAFETY_HAZARD', label: 'Unsafe to work on site' },
  { id: 'WEATHER_DELAY', label: 'Weather or flooding' },
  { id: 'APPROVAL_PENDING', label: 'Waiting for approval' },
  { id: 'OTHER', label: 'Something else' },
]);
export const holdReasonLabel = (id) =>
  HOLD_REASONS.find((reason) => reason.id === id)?.label || id || null;

// How a crew closes a ticket. fault_cleared is the rule engine's own close.
export const RESOLVE_OUTCOMES = Object.freeze([
  {
    id: 'repaired',
    label: 'Repaired',
    hint: 'The crew fixed it. If a later reading still shows the fault, the ticket reopens.',
  },
  {
    id: 'no_fault_found',
    label: 'No fault found',
    hint: 'Nothing wrong on site. It reopens if the fault is still reported later.',
  },
  { id: 'duplicate', label: 'Duplicate', hint: 'Another ticket covers the same work.' },
  { id: 'cancelled', label: 'Cancelled', hint: 'Not needed, or not our asset.' },
]);
export const RESOLUTION_LABELS = Object.freeze({
  fault_cleared: 'Working again',
  repaired: 'Repaired',
  no_fault_found: 'No fault found',
  duplicate: 'Duplicate',
  cancelled: 'Cancelled',
});

// Crew colours, as Tailwind classes written out in full so they are built.
export const CREW_COLORS = Object.freeze({
  sky: {
    dot: 'bg-sky-500',
    chip: 'bg-sky-50 text-sky-800 ring-sky-200 dark:bg-sky-400/10 dark:text-sky-200 dark:ring-sky-400/30',
  },
  violet: {
    dot: 'bg-violet-500',
    chip: 'bg-violet-50 text-violet-800 ring-violet-200 dark:bg-violet-400/10 dark:text-violet-200 dark:ring-violet-400/30',
  },
  emerald: {
    dot: 'bg-emerald-500',
    chip: 'bg-emerald-50 text-emerald-800 ring-emerald-200 dark:bg-emerald-400/10 dark:text-emerald-200 dark:ring-emerald-400/30',
  },
  amber: {
    dot: 'bg-amber-500',
    chip: 'bg-amber-50 text-amber-900 ring-amber-200 dark:bg-amber-400/10 dark:text-amber-200 dark:ring-amber-400/30',
  },
  rose: {
    dot: 'bg-rose-500',
    chip: 'bg-rose-50 text-rose-800 ring-rose-200 dark:bg-rose-400/10 dark:text-rose-200 dark:ring-rose-400/30',
  },
  teal: {
    dot: 'bg-teal-500',
    chip: 'bg-teal-50 text-teal-800 ring-teal-200 dark:bg-teal-400/10 dark:text-teal-200 dark:ring-teal-400/30',
  },
  indigo: {
    dot: 'bg-indigo-500',
    chip: 'bg-indigo-50 text-indigo-800 ring-indigo-200 dark:bg-indigo-400/10 dark:text-indigo-200 dark:ring-indigo-400/30',
  },
  orange: {
    dot: 'bg-orange-500',
    chip: 'bg-orange-50 text-orange-900 ring-orange-200 dark:bg-orange-400/10 dark:text-orange-200 dark:ring-orange-400/30',
  },
});
export const CREW_COLOR_IDS = Object.freeze(Object.keys(CREW_COLORS));
export const crewColor = (id) => CREW_COLORS[id] || CREW_COLORS.sky;

// What each automatic problem means, for the ticket panel.
// A controller that will not switch the lamp on (R17) has its own ticket
// since 22 Oct; older lamp-not-lighting tickets the API had retitled to it
// read the same, so both say to check the node.
export const CONTROLLER_HELD_OFF_EXPLANATION =
  'The lantern was told to switch on, but its controller never switched the lamp on: its ON output stays off while DIM or OFF is set, and the lamp draws only a few watts. Check the controller (node) first, not the lamp.';

export const problemExplanationOf = (ticket = {}) =>
  ticket.rule_id === 'R17' ||
  (ticket.rule_id === 'R08' && ticket.title === CONTROLLER_HELD_OFF_PROBLEM_NAME)
    ? CONTROLLER_HELD_OFF_EXPLANATION
    : PROBLEM_EXPLANATIONS[ticket.rule_id];

export const PROBLEM_EXPLANATIONS = Object.freeze({
  R04: 'The lantern is lit during the day, when its timetable says it should be off.',
  R08: 'The lantern was told to switch on but draws almost no power, so the lamp or its driver has likely failed.',
  R09: 'The lamp does not light when it is dimmed.',
  R11: 'The supply voltage is above the safe limit for the lantern.',
  R12: 'The lantern reports no mains power during its lit hours.',
  R13: 'A whole area lost power together.',
  R14: 'A sensor on the pole reported an impact, a fall or the pole leaning.',
  R15: 'The power supply is unstable and the lamp flickers.',
  R16: 'The current sensor in the node has failed, so whether the lamp lights cannot be read. Replace or repair the node.',
  R17: 'The lantern was told to switch on, but its controller never switched the lamp on. Check the controller (node) first, not the lamp.',
  R18: 'The lantern stays lit after it was told to switch off.',
  R20: 'Both the controller and its current sensor have failed, so neither switching nor lighting can be checked. Replace the node.',
});
