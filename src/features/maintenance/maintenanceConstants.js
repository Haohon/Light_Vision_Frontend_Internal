/**
 * S5 Street Light Platform - Maintenance Operations Domain Models & Constants
 * Specification: v1.0 (Work-ticket creation, consolidation, Kanban execution, field activity & Incident integration)
 */

export const TICKET_STATUS = {
  TODO: 'open', // mapping 'TODO' internally to 'open' for backward compatibility or explicit TODO
  IN_PROGRESS: 'in_progress',
  ON_HOLD: 'on_hold',
  RESOLVED: 'resolved',
};

export const CANONICAL_TICKET_STATUS = {
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  ON_HOLD: 'ON_HOLD',
  RESOLVED: 'RESOLVED',
};

export const CREATION_SOURCE = {
  INCIDENT_AUTO: 'INCIDENT_AUTO',
  INCIDENT_MANUAL_REQUEST: 'INCIDENT_MANUAL_REQUEST',
  LIVE_ALERT_POLICY: 'LIVE_ALERT_POLICY',
  MANUAL_MAINTENANCE: 'MANUAL_MAINTENANCE',
  SCHEDULE: 'SCHEDULE',
};

export const TICKET_RESOLUTION_SOURCE = {
  FIELD_WORK_COMPLETED: 'FIELD_WORK_COMPLETED',
  SOURCE_INCIDENT_AUTO_RESOLVED: 'SOURCE_INCIDENT_AUTO_RESOLVED',
  NO_FAULT_FOUND: 'NO_FAULT_FOUND',
  DUPLICATE_MERGED: 'DUPLICATE_MERGED',
  CANCELLED_BY_POLICY: 'CANCELLED_BY_POLICY',
  OTHER: 'OTHER',
};

export const RELATIONSHIP_TYPE = {
  PRIMARY_WORK: 'PRIMARY_WORK',
  SUPPORTING_WORK: 'SUPPORTING_WORK',
  SHARED_VISIT: 'SHARED_VISIT',
  FOLLOW_UP: 'FOLLOW_UP',
};

export const PRIORITY_CODE = {
  P1: 'P1',
  P2: 'P2',
  P3: 'P3',
  P4: 'P4',
};

export const PRIORITY_META = {
  P1: { label: 'P1 Critical', badge: 'bg-rose-500 text-white', tone: 'rose' },
  P2: { label: 'P2 High', badge: 'bg-amber-500 text-white', tone: 'amber' },
  P3: { label: 'P3 Medium', badge: 'bg-cyan-500 text-slate-950', tone: 'cyan' },
  P4: { label: 'P4 Low', badge: 'bg-slate-400 text-slate-950', tone: 'slate' },
};

export const HOLD_REASONS = [
  { id: 'ACCESS_RESTRICTED', label: 'Access Restricted / Gated Area' },
  { id: 'UTILITY_COORDINATION', label: 'TNB / Upstream Utility Coordination' },
  { id: 'PARTS_AWAITING', label: 'Awaiting Replacement Parts / Driver' },
  { id: 'SAFETY_HAZARD', label: 'Site Safety Hazard / Electrical Hazard' },
  { id: 'WEATHER_DELAY', label: 'Inclement Weather / Flood' },
  { id: 'APPROVAL_PENDING', label: 'Supervisory / Municipal Approval' },
  { id: 'OTHER', label: 'Other Blocker' },
];

export const ROOT_CAUSE_TAXONOMY = [
  { id: 'RC_POWER_SUPPLY_LOSS', label: 'Upstream Feeder / Mains Power Cut' },
  { id: 'RC_LED_DRIVER_FAILURE', label: 'LED Driver / Power Supply Failure' },
  { id: 'RC_LANTERN_MODULE_BURN', label: 'LED Array / Lamp Module Burnout' },
  { id: 'RC_CONTROLLER_OFFLINE', label: 'Zigbee/Mesh Node Failure / Controller Fault' },
  { id: 'RC_WIRING_SHORT_CIRCUIT', label: 'Internal Cable Short / Broken Neutral' },
  { id: 'RC_PHYSICAL_IMPACT_POLE', label: 'Vehicle Collision / Structural Pole Damage' },
  { id: 'RC_FUSE_TRIPPED', label: 'MCB / Cutout Fuse Tripped' },
  { id: 'RC_PHOTOCELL_DAYBURN', label: 'Photocell Sensor Sticking / Dayburner' },
  { id: 'RC_NO_FAULT_FOUND', label: 'No Fault Found / Intermittent Transient' },
  { id: 'RC_OTHER', label: 'Other Unclassified Fault' },
];

export const CORRECTIVE_ACTION_TAXONOMY = [
  { id: 'ACT_REPLACED_DRIVER', label: 'Replaced LED Driver' },
  { id: 'ACT_REPLACED_LANTERN', label: 'Replaced Complete Lantern Fixture' },
  { id: 'ACT_REPLACED_NODE', label: 'Replaced Smart Node / Controller' },
  { id: 'ACT_RESET_BREAKER', label: 'Reset MCB / Replaced Cutout Fuse' },
  { id: 'ACT_REPAIRED_WIRING', label: 'Repaired Underground / Pole Wiring' },
  { id: 'ACT_ALIGNED_POLE', label: 'Re-aligned Leaning Pole / Structural Repair' },
  { id: 'ACT_UTILITY_RESTORED', label: 'Coordinated with Utility Provider' },
  { id: 'ACT_INSPECTED_HEALTHY', label: 'Inspected and Confirmed Healthy' },
  { id: 'ACT_RECONFIGURED', label: 'Remote / Local Configuration Correction' },
  { id: 'ACT_OTHER', label: 'Other Corrective Work' },
];

export const MAINTENANCE_TEAMS = [
  { id: 'TEAM-ALPHA', name: 'Alpha Fast-Response Crew (KL Central)' },
  { id: 'TEAM-BRAVO', name: 'Bravo Heavy-Duty / Pole Crew' },
  { id: 'TEAM-CHARLIE', name: 'Charlie Electrical & Feeder Specialists' },
  { id: 'TEAM-DELTA', name: 'Delta Night Shift Patrol' },
];
