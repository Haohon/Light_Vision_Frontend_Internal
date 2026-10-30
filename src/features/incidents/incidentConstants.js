/**
 * S5 Street Light Platform - Incident Management Domain Models & Constants
 * Specification: v1.1 (Revised operational & implementation specification)
 */

export const INCIDENT_STATUS = {
  OPEN: 'OPEN',
  ACKNOWLEDGED: 'ACKNOWLEDGED',
  MONITORING: 'MONITORING',
  RESOLVED: 'RESOLVED',
  CLOSED: 'CLOSED',
};

export const TECHNICAL_STATE = {
  FAULTY: 'FAULTY',
  RECOVERING: 'RECOVERING',
  HEALTHY: 'HEALTHY',
  UNKNOWN: 'UNKNOWN',
};

export const MEMBER_STATE = {
  AFFECTED: 'AFFECTED',
  RECOVERED: 'RECOVERED',
  UNKNOWN: 'UNKNOWN',
};

export const MAINTENANCE_STATUS = {
  NOT_REQUIRED: 'NOT_REQUIRED',
  REQUESTED: 'REQUESTED',
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  ON_HOLD: 'ON_HOLD',
  RESOLVED: 'RESOLVED',
  MIXED: 'MIXED',
};

export const RESOLUTION_SOURCE = {
  AUTO_RECOVERY: 'AUTO_RECOVERY',
  MAINTENANCE: 'MAINTENANCE',
  UPSTREAM_RESTORATION: 'UPSTREAM_RESTORATION',
  CONFIGURATION_CHANGE: 'CONFIGURATION_CHANGE',
  OPERATOR_OVERRIDE: 'OPERATOR_OVERRIDE',
  FALSE_POSITIVE: 'FALSE_POSITIVE',
  OTHER: 'OTHER',
};

export const SCOPE_TYPE = {
  NODE: 'NODE',
  GROUP: 'GROUP',
  FEEDER: 'FEEDER',
  CIRCUIT: 'CIRCUIT',
  CABINET: 'CABINET',
  ZONE: 'ZONE',
  OTBR: 'OTBR',
  AREA: 'AREA',
  PARLIMEN: 'PARLIMEN',
};

export const CORRELATION_STATUS = {
  NONE: 'NONE',
  SUSPECTED: 'SUSPECTED',
  PROBABLE: 'PROBABLE',
  CONFIRMED: 'CONFIRMED',
};

export const SLA_STATUS = {
  ON_TRACK: 'ON_TRACK',
  DUE_SOON: 'DUE_SOON',
  BREACHED: 'BREACHED',
};

export const INCIDENT_SEVERITY = {
  CRITICAL: 'CRITICAL',
  HIGH: 'HIGH',
  MEDIUM: 'MEDIUM',
  LOW: 'LOW',
};

export const INCIDENT_STATUS_COLORS = {
  [INCIDENT_STATUS.OPEN]: {
    badge: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
    dot: 'bg-rose-500',
    label: 'Open',
  },
  [INCIDENT_STATUS.ACKNOWLEDGED]: {
    badge: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
    dot: 'bg-amber-500',
    label: 'Acknowledged',
  },
  [INCIDENT_STATUS.MONITORING]: {
    badge: 'border-cyan-500/30 bg-cyan-500/10 text-cyan-700 dark:text-cyan-300',
    dot: 'bg-cyan-500',
    label: 'Monitoring',
  },
  [INCIDENT_STATUS.RESOLVED]: {
    badge: 'border-emerald-500/30 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300',
    dot: 'bg-emerald-500',
    label: 'Resolved',
  },
  [INCIDENT_STATUS.CLOSED]: {
    badge: 'border-slate-500/30 bg-slate-500/10 text-slate-700 dark:text-slate-300',
    dot: 'bg-slate-500',
    label: 'Closed',
  },
};

export const TECHNICAL_STATE_COLORS = {
  [TECHNICAL_STATE.FAULTY]: 'text-rose-500 bg-rose-500/10 border-rose-500/20',
  [TECHNICAL_STATE.RECOVERING]: 'text-amber-500 bg-amber-500/10 border-amber-500/20',
  [TECHNICAL_STATE.HEALTHY]: 'text-emerald-500 bg-emerald-500/10 border-emerald-500/20',
  [TECHNICAL_STATE.UNKNOWN]: 'text-slate-400 bg-slate-400/10 border-slate-400/20',
};

export const MAINTENANCE_STATUS_COLORS = {
  [MAINTENANCE_STATUS.NOT_REQUIRED]:
    'border-slate-300 bg-slate-100 text-slate-600 dark:border-white/10 dark:bg-white/5 dark:text-slate-400',
  [MAINTENANCE_STATUS.REQUESTED]:
    'border-amber-500/30 bg-amber-500/10 text-amber-600 dark:text-amber-300',
  [MAINTENANCE_STATUS.TODO]: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
  [MAINTENANCE_STATUS.IN_PROGRESS]:
    'border-cyan-500/30 bg-cyan-500/10 text-cyan-600 dark:text-cyan-300',
  [MAINTENANCE_STATUS.ON_HOLD]:
    'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  [MAINTENANCE_STATUS.RESOLVED]:
    'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  [MAINTENANCE_STATUS.MIXED]:
    'border-violet-500/30 bg-violet-500/10 text-violet-600 dark:text-violet-300',
};

export const SLA_STATUS_COLORS = {
  [SLA_STATUS.ON_TRACK]:
    'border-emerald-500/30 bg-emerald-500/10 text-emerald-600 dark:text-emerald-300',
  [SLA_STATUS.DUE_SOON]: 'border-amber-500/30 bg-amber-500/10 text-amber-700 dark:text-amber-300',
  [SLA_STATUS.BREACHED]: 'border-rose-500/30 bg-rose-500/10 text-rose-600 dark:text-rose-300',
};

export const formatIncidentStatus = (status) => {
  return INCIDENT_STATUS_COLORS[status]?.label || String(status || '').replace(/_/g, ' ');
};

export const formatResolutionSource = (source) => {
  const map = {
    [RESOLUTION_SOURCE.AUTO_RECOVERY]: 'Auto Recovery',
    [RESOLUTION_SOURCE.MAINTENANCE]: 'Field Maintenance',
    [RESOLUTION_SOURCE.UPSTREAM_RESTORATION]: 'Upstream Restoration',
    [RESOLUTION_SOURCE.CONFIGURATION_CHANGE]: 'Config Change',
    [RESOLUTION_SOURCE.OPERATOR_OVERRIDE]: 'Operator Override',
    [RESOLUTION_SOURCE.FALSE_POSITIVE]: 'False Positive',
    [RESOLUTION_SOURCE.OTHER]: 'Other',
  };
  return map[source] || String(source || '—').replace(/_/g, ' ');
};
