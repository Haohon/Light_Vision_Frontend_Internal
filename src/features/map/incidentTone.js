/*
 * How an incident is named and coloured in the map panels.
 *
 * Moved out of MapView.jsx unchanged.
 */
import {
  isBlackoutIncidentText,
  isCriticalIncidentText,
  isSupplyFaultIncidentText,
} from '../../utils/incidentSeverity.js';

export const getIncidentTargetName = (incident = {}) =>
  incident.zone_name ||
  incident.zone ||
  incident.group_id ||
  incident.blackout_group_id ||
  incident.jalan ||
  incident.road_name ||
  incident.road ||
  incident.group_name ||
  '';

export const getIncidentTone = (type = '') => {
  const normalized = String(type || '').toLowerCase();
  if (isCriticalIncidentText(normalized)) {
    return {
      label: 'Critical',
      accent: 'border-l-red-800',
      card: 'border-red-900/45 bg-red-50/70 hover:border-red-900 hover:bg-red-100/80 dark:border-red-900/40 dark:bg-red-950/25 dark:hover:bg-red-950/40',
      selected: 'ring-2 ring-red-800/50',
      badge:
        'bg-red-900/15 text-red-800 ring-1 ring-red-900/35 dark:bg-red-900/15 dark:text-red-300',
    };
  }
  if (isSupplyFaultIncidentText(normalized)) {
    return {
      label: 'Supply fault',
      accent: 'border-l-blue-500',
      card: 'border-blue-500/45 bg-blue-50/70 hover:border-blue-500 hover:bg-blue-100/80 dark:border-blue-500/35 dark:bg-blue-950/20 dark:hover:bg-blue-950/35',
      selected: 'ring-2 ring-blue-400/50',
      badge:
        'bg-blue-500/15 text-blue-700 ring-1 ring-blue-500/35 dark:bg-blue-500/15 dark:text-blue-300',
    };
  }
  if (isBlackoutIncidentText(normalized)) {
    return {
      label: 'Blackout',
      accent: 'border-l-violet-600',
      card: 'border-violet-600/45 bg-violet-50/75 hover:border-violet-600 hover:bg-violet-100/80 dark:border-violet-500/40 dark:bg-violet-950/25 dark:hover:bg-violet-950/40',
      selected: 'ring-2 ring-violet-400/50',
      badge:
        'bg-violet-600/15 text-violet-700 ring-1 ring-violet-600/35 dark:bg-violet-500/15 dark:text-violet-300',
    };
  }
  if (normalized.includes('fault')) {
    return {
      label: 'Faulty',
      accent: 'border-l-rose-500',
      card: 'border-rose-500/45 bg-rose-50/70 hover:border-rose-500 hover:bg-rose-100/80 dark:border-rose-500/35 dark:bg-rose-950/20 dark:hover:bg-rose-950/35',
      selected: 'ring-2 ring-rose-400/50',
      badge:
        'bg-rose-500/15 text-rose-700 ring-1 ring-rose-500/35 dark:bg-rose-500/15 dark:text-rose-300',
    };
  }
  return {
    label: String(type || 'Issue').replace(/_/g, ' '),
    accent: 'border-l-amber-500',
    card: 'border-amber-500/40 bg-amber-50/70 hover:border-amber-500 hover:bg-amber-100/80 dark:border-amber-500/35 dark:bg-amber-950/20 dark:hover:bg-amber-950/35',
    selected: 'ring-2 ring-amber-400/50',
    badge:
      'bg-amber-500/15 text-amber-700 ring-1 ring-amber-500/35 dark:bg-amber-500/15 dark:text-amber-300',
  };
};
