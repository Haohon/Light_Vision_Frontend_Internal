export const ROLE_DEFINITIONS = {
  admin: {
    id: 'admin',
    label: 'Administrator',
    description: 'Full system and user-administration access.',
    tone: 'bg-amber-500 text-slate-950',
  },
  manager: {
    id: 'manager',
    label: 'Manager',
    description: 'Operational oversight, configuration, and reporting.',
    tone: 'bg-violet-500 text-white',
  },
  operator: {
    id: 'operator',
    label: 'Operator',
    description: 'Monitoring, maintenance, and incident response.',
    tone: 'bg-cyan-500 text-slate-950',
  },
  control_room: {
    id: 'control_room',
    label: 'Control Room Display',
    description: 'Read-only 24/7 monitoring with a continuously renewed session.',
    tone: 'bg-emerald-500 text-slate-950',
  },
  dbkl: {
    id: 'dbkl',
    label: 'DBKL',
    description:
      'Monitoring and reporting, and can add field reports. The live map shows every issue; statuses not yet confirmed by a heartbeat are not ringed.',
    tone: 'bg-sky-600 text-white',
  },
  viewer: {
    id: 'viewer',
    label: 'Viewer',
    description: 'Read-only monitoring and reporting.',
    tone: 'bg-slate-500 text-white',
  },
};

export const PAGE_PERMISSIONS = {
  map: 'map.view',
  dashboard: 'statistics.view',
  // The Analytic module shows the Statistic figures on a map: the same audience.
  statmap: 'statistics.view',
  lanterns: 'assets.view',
  groups: 'maintenance.view',
  schedules: 'schedules.view',
  alerts: 'incidents.view',
  reports: 'reports.view',
  account: 'account.view',
};

export function hasPermission(user, permission) {
  if (!permission) return true;
  if (!user || String(user.status || '').toLowerCase() !== 'active') return false;
  const permissions = Array.isArray(user.effective_permissions) ? user.effective_permissions : [];
  return permissions.includes('*') || permissions.includes(permission);
}

export const roleDefinition = (role) => ROLE_DEFINITIONS[role] || ROLE_DEFINITIONS.viewer;
