/**
 * Plain-language presentation layer for the Incident module.
 *
 * The Incident page shows a lot of domain vocabulary — incident_status,
 * technical_state, maintenance_status, SLA, recurrence — and an operator has no
 * way to know what any of it means from the label alone. Every term rendered on
 * the page resolves its explanation through this file, so the wording stays
 * consistent and stays tied to Incident Management Workflow Specification v1.1.
 */

import {
  INCIDENT_STATUS,
  INCIDENT_SEVERITY,
  MAINTENANCE_STATUS,
  SLA_STATUS,
  TECHNICAL_STATE,
} from './incidentConstants.js';

/** Ordinal suffix: 1st, 2nd, 3rd, 4th, 11th, 21st, 22nd, 23rd. */
export const ordinal = (value) => {
  const number = Math.trunc(Number(value) || 0);
  if (number <= 0) return String(number);
  const lastTwo = number % 100;
  if (lastTwo >= 11 && lastTwo <= 13) return `${number}th`;
  return `${number}${{ 1: 'st', 2: 'nd', 3: 'rd' }[number % 10] || 'th'}`;
};

/**
 * What each lifecycle state means and what the operator is expected to do next.
 * Spec v1.1 §5.
 */
export const INCIDENT_STATUS_HELP = {
  [INCIDENT_STATUS.OPEN]: {
    meaning: 'A new problem the engine confirmed. Nobody has picked it up yet.',
    next: 'Acknowledge it so the team knows it has been seen.',
  },
  [INCIDENT_STATUS.ACKNOWLEDGED]: {
    meaning: 'Operations have seen this and accepted it. The fault is still present.',
    next: 'Send a maintenance crew, or wait for it to recover on its own.',
  },
  [INCIDENT_STATUS.MONITORING]: {
    meaning: 'The lanterns look healthy again. The platform is confirming it stays that way.',
    next: 'Nothing — it resolves by itself once verification passes.',
  },
  [INCIDENT_STATUS.RESOLVED]: {
    meaning: 'Recovery was verified against live telemetry, or an authorised override was used.',
    next: 'Nothing. Kept in History for reporting.',
  },
  [INCIDENT_STATUS.CLOSED]: {
    meaning: 'Filed away for administration. If the fault returns it opens a new incident.',
    next: 'Nothing.',
  },
};

/** Spec v1.1 §3.1 — what the backend currently observes, separate from lifecycle. */
export const TECHNICAL_STATE_HELP = {
  [TECHNICAL_STATE.FAULTY]: 'Live telemetry still shows the fault.',
  [TECHNICAL_STATE.RECOVERING]: 'Telemetry is improving but not yet confirmed healthy.',
  [TECHNICAL_STATE.HEALTHY]: 'Live telemetry looks normal.',
  [TECHNICAL_STATE.UNKNOWN]: 'Not enough valid telemetry to say either way.',
};

/** Spec v1.1 §3.1 — read-only rollup of the linked Maintenance tickets. */
export const MAINTENANCE_STATUS_HELP = {
  [MAINTENANCE_STATUS.NOT_REQUIRED]: 'No field work is needed for this problem.',
  [MAINTENANCE_STATUS.REQUESTED]:
    'Work has been asked for; Maintenance has not opened a ticket yet.',
  [MAINTENANCE_STATUS.TODO]: 'A ticket exists and is waiting in the Maintenance backlog.',
  [MAINTENANCE_STATUS.IN_PROGRESS]: 'A crew is working on it now.',
  [MAINTENANCE_STATUS.ON_HOLD]: 'Work is paused — open the ticket to see why.',
  [MAINTENANCE_STATUS.RESOLVED]:
    'The work is finished. This incident still needs healthy telemetry before it can resolve.',
  [MAINTENANCE_STATUS.MIXED]: 'Several tickets are linked and they are in different states.',
};

export const SLA_STATUS_HELP = {
  [SLA_STATUS.ON_TRACK]: 'Within the time this incident is allowed to stay unresolved.',
  [SLA_STATUS.DUE_SOON]: 'Approaching its allowed resolution time.',
  [SLA_STATUS.BREACHED]: 'Past its allowed resolution time.',
};

/** Severity actually varies the colour instead of every row rendering red. */
export const SEVERITY_TONE = {
  [INCIDENT_SEVERITY.CRITICAL]: {
    badge: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
    dot: 'bg-rose-500',
    rail: 'bg-rose-500',
  },
  [INCIDENT_SEVERITY.HIGH]: {
    badge: 'border-orange-500/30 bg-orange-500/10 text-orange-600 dark:text-orange-300',
    dot: 'bg-orange-500',
    rail: 'bg-orange-500',
  },
  [INCIDENT_SEVERITY.MEDIUM]: {
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    dot: 'bg-amber-500',
    rail: 'bg-amber-500',
  },
  [INCIDENT_SEVERITY.LOW]: {
    badge: 'border-slate-400/30 bg-slate-400/10 text-slate-600 dark:text-slate-300',
    dot: 'bg-slate-400',
    rail: 'bg-slate-400',
  },
};

export const getSeverityTone = (severity) =>
  SEVERITY_TONE[String(severity || '').toUpperCase()] || SEVERITY_TONE[INCIDENT_SEVERITY.LOW];

/**
 * The single most useful thing the operator can do with this incident right
 * now. Returning one action per row keeps the list scannable instead of
 * repeating every permitted verb on every card.
 */
export const getPrimaryAction = (incident = {}) => {
  const status = incident.incident_status;
  const hasTicket = Boolean(incident.maintenance?.ticket_ids?.length);

  if (status === INCIDENT_STATUS.OPEN) {
    return {
      key: 'acknowledge',
      label: 'Acknowledge',
      hint: 'Confirm operations have seen this problem.',
    };
  }
  if (status === INCIDENT_STATUS.ACKNOWLEDGED && !hasTicket) {
    return {
      key: 'request-maintenance',
      label: 'Request maintenance',
      hint: 'Create a work ticket and link it to this incident.',
    };
  }
  return null;
};

/** Human duration used for incident age and longest-active. */
export const formatDuration = (msOrTimestamp) => {
  if (!msOrTimestamp) return '—';
  const ms =
    typeof msOrTimestamp === 'string'
      ? Date.now() - new Date(msOrTimestamp).getTime()
      : msOrTimestamp;
  if (!Number.isFinite(ms)) return '—';
  const minutes = Math.max(1, Math.round(ms / 60000));
  if (minutes < 60) return `${minutes} min`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours}h ${minutes % 60}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

export const formatDateTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) || date.getTime() === 0
    ? '—'
    : date.toLocaleString('en-MY', {
        day: 'numeric',
        month: 'short',
        hour: '2-digit',
        minute: '2-digit',
      });
};

/**
 * One sentence describing the whole board, shown under the page title so the
 * operator knows the situation before reading any number.
 */
export const summariseBoard = ({
  activeCount = 0,
  needsDecisionCount = 0,
  affectedLanterns = 0,
} = {}) => {
  if (!activeCount) return 'No active incidents. Every monitored circuit is reporting normally.';
  const problems = `${activeCount} active ${activeCount === 1 ? 'incident' : 'incidents'}`;
  const lanterns = affectedLanterns
    ? ` affecting ${affectedLanterns} ${affectedLanterns === 1 ? 'lantern' : 'lanterns'}`
    : '';
  const decision = needsDecisionCount
    ? ` · ${needsDecisionCount} waiting on you`
    : ' · nothing waiting on you';
  return `${problems}${lanterns}${decision}.`;
};
