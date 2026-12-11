/*
 * The Statistics page's colours, labels, periods and chart constants.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */

const PARLIAMENT_COLORS = {
  'BANDAR TUN RAZAK': '#5eead4',
  BATU: '#22c55e',
  'BUKIT BINTANG': '#38bdf8',
  CHERAS: '#f9a8d4',
  KEPONG: '#e11d48',
  'LEMBAH PANTAI': '#d946ef',
  SEGAMBUT: '#3b82f6',
  SEPUTEH: '#a3e635',
  SETIAWANGSA: '#f97316',
  TITIWANGSA: '#9333ea',
  'WANGSA MAJU': '#facc15',
};

const KL_PARLIAMENTS = Object.keys(PARLIAMENT_COLORS).sort((a, b) => a.localeCompare(b));

const PERIODS = [
  // Shown as "Now": everything on this tab is the live
  // state at this moment, not a count since midnight. The value stays 'today'.
  { label: 'Now', value: 'today', range: 'today' },
  // Counted by night, 7 pm to 7 am.
  { label: '7 Nights', value: '7days', range: '7d' },
  { label: '30 Nights', value: '30days', range: '30d' },
  { label: 'Last Night', value: 'night', range: 'night' },
];

const STATUS_LABELS = {
  on: 'ON',
  dim: 'DIM',
  off: 'OFF',
  critical: 'CRITICAL',
  faulty: 'LANTERN FAULT',
  day_burner: 'DAY BURNER',
  node_fault: 'NODE FAULT',
  sensor_fault: 'SENSOR FAULT',
  blackout: 'BLACKOUT',
  power_loss: 'SUPPLY FAULT',
  offline: 'OFFLINE',
};

// Titles mirror the real cards below, so the section keeps its shape while the
// night rows load instead of collapsing to blank axes.
const NIGHT_HISTORY_CHART_TITLES = [
  'Night Outcome Timeline',
  'Daily Late ON',
  'Daily Operational Uptime',
];

const CHART_TOOLTIP_CURSOR = {
  fill: '#1e293b',
  fillOpacity: 0.72,
  stroke: '#334155',
  strokeOpacity: 0.55,
};

const INITIAL_CHART_DIMENSION = { width: 1, height: 1 };

export {
  CHART_TOOLTIP_CURSOR,
  INITIAL_CHART_DIMENSION,
  KL_PARLIAMENTS,
  NIGHT_HISTORY_CHART_TITLES,
  PERIODS,
  STATUS_LABELS,
};
