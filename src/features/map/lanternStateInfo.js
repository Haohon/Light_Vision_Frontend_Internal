/*
 * The state a lantern is drawn and listed with on the map, and the swatch
 * classes for it.
 *
 * Moved out of MapView.jsx unchanged.
 */
import {
  FAULT_ISSUE_STATES,
  isConnectivityOnlyState,
  toOperationalStatus,
} from './mapConstants.js';
import {
  getHeartbeatTimeMs,
  getLanternDisplayState,
  getLanternIssueState,
  getLastKnownLanternDisplayState,
  isRecordFreshForDisplay,
  isWithinDayBurnerWindow,
  LIGHT_VISION_OFFLINE_THRESHOLD_MS,
  nextMorningResetMs,
} from '../../utils/lanternStatus.js';

const FAULT_ISSUE_STATE_SET = new Set(FAULT_ISSUE_STATES);

export const isFaultIssueState = (state) => FAULT_ISSUE_STATE_SET.has(state);

export const MAP_LAST_STATUS_RETENTION_MS = 48 * 60 * 60 * 1000;

export const getMapLastKnownLanternDisplayState = (device) => (
  getLastKnownLanternDisplayState(device, { maxAgeMs: MAP_LAST_STATUS_RETENTION_MS })
);

const getMapLanternStateInfo = (device) => {
  if (!device) return { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true };
  // Stale telemetry is connectivity evidence. At night the map can retain the
  // last known state and dim the marker; during daytime the shared projection
  // intentionally resolves every stale/offline result to OFF.
  if (device.__mapStale || !isRecordFreshForDisplay(device)) {
    // A last-known state can have been cached before 09:00. Re-resolve it in
    // the daytime window so stale ON/DIM/fault states cannot survive the
    // morning boundary merely because the map object was reused.
    if (isWithinDayBurnerWindow()) return getMapLastKnownLanternDisplayState(device);
    return device.__mapLastKnownState || getMapLastKnownLanternDisplayState(device);
  }
  return getLanternDisplayState(device);
};

const OFFLINE_STATE_INFO = { state: 'OFFLINE', displayLabel: 'OFFLINE', isStale: true };

// The same device objects are classified by several independent memos
// (parliament rollups, group snapshots, search, issue points, map states), so a
// city-wide commit used to run five separate 38k-lantern classification passes.
// Classification is pure apart from two time thresholds, so the result is
// cached per device object until the earlier of those thresholds is crossed.
const lanternStateInfoCache = new WeakMap();

const computeLanternStateInfo = (device) => (
  device ? getMapLanternStateInfo(device) : OFFLINE_STATE_INFO
);

export const getLanternStateInfo = (device) => {
  if (!device || typeof device !== 'object') return computeLanternStateInfo(device);

  const now = Date.now();
  const cached = lanternStateInfoCache.get(device);
  if (cached && now < cached.expiresAt) return cached.info;

  const info = computeLanternStateInfo(device);
  const heartbeatTime = getHeartbeatTimeMs(device);
  // The morning reset is a deadline like the other two: a retained lit state
  // changes at 09:00 with no new data arriving, so a cache keyed on heartbeat
  // ages alone would show last night's ON all morning in a tab left open.
  const deadlines = [
    ...(Number.isFinite(heartbeatTime)
      ? [
        heartbeatTime + LIGHT_VISION_OFFLINE_THRESHOLD_MS,
        heartbeatTime + MAP_LAST_STATUS_RETENTION_MS,
      ]
      : []),
    nextMorningResetMs(now),
  ].filter((deadline) => Number.isFinite(deadline) && deadline > now);
  lanternStateInfoCache.set(device, {
    info,
    expiresAt: deadlines.length ? Math.min(...deadlines) + 50 : Number.POSITIVE_INFINITY,
  });
  return info;
};

// OFFLINE is not an operational status on this map. A silent lantern -- and a
// lantern the classifier could only call UNKNOWN -- is presented as OFF
// wherever the map and its panels show state, for every role. The real
// connectivity answer is not lost: it is on the lantern's own detail card,
// next to last_seen, which is the one place the question is actually asked.
export const toVisibleMapLanternState = (state) => (
  isConnectivityOnlyState(state) ? 'OFF' : state
);

// The state info the map's own panels render: same collapse as the markers, so
// a row's badge can never say OFFLINE next to a lantern the map drew as OFF.
export const getMapDisplayStateInfo = (device) => {
  const info = getLanternStateInfo(device);
  if (!isConnectivityOnlyState(info.state)) return info;
  return { ...info, state: 'OFF', displayLabel: 'OFF' };
};

// The sweep's twin of getPositionIndexAxes below. Same rule, stated once per
// scope because the sweep runs over raw payload points, before they are ever
// committed as device rows, so it cannot use the memoized state maps.
export const getLanternPositionIndexAxes = (device) => {
  const state = toVisibleMapLanternState(getLanternStateInfo(device).state);
  const issueState = getLanternIssueState(device);
  return { state, issueState: isFaultIssueState(issueState) ? issueState : state };
};

export const matchesAffectedStatus = (device, state, selectedStatus) => {
  if (!selectedStatus) return isFaultIssueState(state);
  return state === selectedStatus;
};

// Status swatches for the map's panels. Three colours, matching the markers:
// ON yellow, OFF blue, FAULT red. OFFLINE and UNKNOWN never reach these from
// the panels (getMapDisplayStateInfo has already presented them as OFF); they
// keep their own neutral treatment for the detail card, which is where
// connectivity is deliberately still shown.
export const getStateDotClass = (state) => {
  // DIM is not shown separately: a dimmed lantern is ON, and the pair uses
  // DIM's amber (LANTERN_ON_COLORS.ui) so the sidebar matches the 3D model.
  if (['ON', 'DIM'].includes(state)) return 'bg-[#e5a50a] shadow-[0_0_8px_rgba(229,165,10,0.8)]';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-300 shadow-[0_0_8px_rgba(209,213,219,0.8)]';
  // Every dispatch category is one FAULT red on this map. The category itself
  // is still named on the row and on the lantern's card.
  if (toOperationalStatus(state) === 'FAULT') return 'bg-[#ff334e] shadow-[0_0_10px_rgba(255,51,78,0.95)]';
  if (state === 'PENDING_CONFIRMATION') return 'bg-amber-300 shadow-[0_0_8px_rgba(252,211,77,0.9)]';

  // OFF, and everything the map presents as OFF.
  return 'bg-[#3b82f6] shadow-[0_0_8px_rgba(59,130,246,0.8)]';
};

export const getStateTextClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'text-[#8f6608] dark:text-[#f0c552]';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'text-gray-300';
  if (toOperationalStatus(state) === 'FAULT') return 'text-rose-500 dark:text-rose-300';
  if (state === 'PENDING_CONFIRMATION') return 'text-amber-500';
  return 'text-blue-600 dark:text-blue-300';
};

export const getStateBadgeClass = (state) => {
  if (['ON', 'DIM'].includes(state)) return 'bg-[#e5a50a] text-slate-950';
  if (state === 'OFFLINE' || state === 'UNKNOWN') return 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
  if (toOperationalStatus(state) === 'FAULT') return 'bg-rose-600 text-white dark:bg-rose-500';
  if (state === 'PENDING_CONFIRMATION') return 'bg-amber-400 text-slate-950';
  return 'bg-blue-600 text-white dark:bg-blue-500';
};
