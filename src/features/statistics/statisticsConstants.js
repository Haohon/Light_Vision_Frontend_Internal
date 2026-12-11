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

// Badges for the switch-on problem table (switchOnProblems).
const SWITCH_ON_PROBLEM_BADGES = Object.freeze({
  late_on: {
    label: 'Late on',
    status: 'LATE_ON',
    className: 'bg-amber-500/10 text-amber-700 dark:text-amber-300',
  },
  never_on: {
    label: 'Never on all night',
    status: 'NEVER_ON',
    className: 'bg-rose-500/10 text-rose-700 dark:text-rose-300',
  },
  early_off: {
    label: 'Early off',
    status: 'EARLY_OFF',
    className: 'bg-violet-500/10 text-violet-700 dark:text-violet-300',
  },
});

const PERIODS = [
  // Shown as "Now" (user, 2 Dec 2026): everything on this tab is the live
  // state at this moment, not a count since midnight. The value stays 'today'.
  { label: 'Now', value: 'today', range: 'today' },
  // Counted by night, 7 pm to 7 am (user, 2 Dec 2026: "7 Nights", "30 Nights").
  { label: '7 Nights', value: '7days', range: '7d' },
  { label: '30 Nights', value: '30days', range: '30d' },
  // 10 Dec 2026 (john: "forfeit the last night, and replace the test as the
  // real last night"): the charts that were the "Test" tab (17 Nov 2026) are
  // now Last Night; the old Last Night report is gone.
  { label: 'Last Night', value: 'night', range: 'night' },
];

const STATUS_COLORS = {
  on: '#10b981',
  dim: '#facc15',
  off: '#94a3b8',
  critical: '#7f1d1d',
  faulty: '#ef4444',
  day_burner: '#f97316',
  node_fault: '#f97316',
  sensor_fault: '#f59e0b',
  asset_fault: '#f472b6',
  blackout: '#dc2626',
  power_loss: '#3b82f6',
  offline: '#64748b',
};

// The live map's operating-state dots.
const NIGHT_OPERATING_COLORS = Object.freeze({ ON: '#f59e0b', OFF: '#3b82f6', UNKNOWN: '#64748b' });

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
  NIGHT_OPERATING_COLORS,
  PERIODS,
  STATUS_COLORS,
  STATUS_LABELS,
  SWITCH_ON_PROBLEM_BADGES,
};
