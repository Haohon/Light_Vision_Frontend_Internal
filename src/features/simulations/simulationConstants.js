export const STATUS_FIELDS = [
  ['on', 'On', 'text-emerald-300'],
  ['dim', 'Dim', 'text-cyan-300'],
  ['off', 'Off', 'text-slate-300'],
  ['critical', 'Critical', 'text-red-300'],
  ['fault', 'Lantern fault', 'text-rose-300'],
  ['supply_fault', 'Supply fault', 'text-blue-300'],
  ['node_fault', 'Node fault', 'text-orange-300'],
  ['sensor_fault', 'Sensor fault', 'text-amber-300'],
  ['blackout', 'Blackout', 'text-violet-300'],
  ['offline', 'Offline', 'text-slate-400'],
];

export const STATUS_FIELD_ALIASES = {
  faulty: ['Lantern fault', 'text-rose-300'],
  power_loss: ['Supply fault', 'text-blue-300'],
  power_cut: ['Supply fault', 'text-blue-300'],
};

export const INITIAL_COUNTS = {
  on: 35,
  dim: 5,
  off: 5,
  critical: 0,
  fault: 2,
  supply_fault: 1,
  node_fault: 1,
  sensor_fault: 1,
  blackout: 1,
  offline: 1,
};
