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
  applyEveningSwitchOnHold,
  getFaultLanternOperatingState,
  getLanternDisplayState,
  getLanternIssueState,
  getLastKnownLanternDisplayState,
  isBeforeEveningSwitchOn,
  isRecordFreshForDisplay,
  isWithinDayBurnerWindow,
  nextClassificationDeadlineMs,
} from '../../utils/lanternStatus.js';
import { getMapAudienceVersion } from '../../utils/mapAudience.js';

const FAULT_ISSUE_STATE_SET = new Set(FAULT_ISSUE_STATES);

export const isFaultIssueState = (state) => FAULT_ISSUE_STATE_SET.has(state);

export const MAP_LAST_STATUS_RETENTION_MS = 48 * 60 * 60 * 1000;

export const getMapLastKnownLanternDisplayState = (device) =>
  getLastKnownLanternDisplayState(device, { maxAgeMs: MAP_LAST_STATUS_RETENTION_MS });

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
    // The state cached on the map object can predate 18:00 or 19:00, so the
    // evening hold is judged again now.
    return device.__mapLastKnownState
      ? applyEveningSwitchOnHold(device, device.__mapLastKnownState)
      : getMapLastKnownLanternDisplayState(device);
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

const computeLanternStateInfo = (device) =>
  device ? getMapLanternStateInfo(device) : OFFLINE_STATE_INFO;

export const getLanternStateInfo = (device) => {
  if (!device || typeof device !== 'object') return computeLanternStateInfo(device);

  const now = Date.now();
  const cached = lanternStateInfoCache.get(device);
  // An entry is also only good for the audience it was computed for: the
  // DBKL role sees a diagnostic lantern by its plain reading.
  const audience = getMapAudienceVersion();
  if (cached && now < cached.expiresAt && cached.audience === audience) return cached.info;

  const info = computeLanternStateInfo(device);
  // The morning reset is a deadline like the reading's own: a retained lit
  // state changes at 09:00 with no new data arriving, so a cache keyed on
  // heartbeat ages alone would show last night's ON all morning in a tab left
  // open. So are 18:00 and 19:00, where the evening switch-on hold starts and
  // ends. Record objects are kept across polls while their content is
  // unchanged (mapData.js), so every deadline has to be here: the snapshot
  // clock grace and a future-stamped reading were once covered only by a new
  // object arriving each minute.
  lanternStateInfoCache.set(device, {
    info,
    audience,
    expiresAt: nextClassificationDeadlineMs(device, now) + 50,
  });
  return info;
};

/*
 * getLanternIssueState, cached on the same entry and so under the same
 * deadlines as getLanternStateInfo: both read one reading, its age and the
 * clock boundaries. The live map classifies every drawn lantern's issue state
 * on each refresh, and most refreshes hand back the same record objects --
 * 7 ms of the ~53 ms a Seputeh refresh cost (4,770 lanterns, 2026-10-12).
 */
export const getCachedLanternIssueState = (device) => {
  if (!device || typeof device !== 'object') return getLanternIssueState(device);
  const info = getLanternStateInfo(device);
  const entry = lanternStateInfoCache.get(device);
  if (entry && entry.info === info && entry.issueState !== undefined) return entry.issueState;
  const issueState = getLanternIssueState(device);
  if (entry && entry.info === info) entry.issueState = issueState;
  return issueState;
};

/*
 * The state a lantern is COUNTED under: its fault when it has one, else its
 * operating state.
 *
 * In daytime a stale fault is OFF as an operating state but keeps its fault as
 * its issue state (getLanternIssueState), which is what the map's fault markers
 * and the API's area counters show. Counting group rows from the operating
 * state dropped those faults: SEPUTEH's card read 63 while its group rows
 * summed to 1. Every count of "issues" must go through here.
 *
 * Cached on the same entry, and so under the same deadlines, as
 * getLanternStateInfo. Only stale non-fault records pay for the second pass.
 */
export const getLanternCountedState = (device) => {
  const info = getLanternStateInfo(device);
  if (!device || typeof device !== 'object' || !info.isStale || isFaultIssueState(info.state)) {
    return info.state;
  }
  const entry = lanternStateInfoCache.get(device);
  if (entry && entry.info === info && entry.countedState !== undefined) return entry.countedState;
  const issueState = getCachedLanternIssueState(device);
  const counted = isFaultIssueState(issueState) ? issueState : info.state;
  if (entry && entry.info === info) entry.countedState = counted;
  return counted;
};

/*
 * The lantern's operating state, ON or OFF, whatever its health (user rule
 * 2026-10-13: operating state is kept apart from health state).
 *
 * A healthy lantern is ON when it is presented lit. A faulty one -- a fault
 * on the issue axis, the one getLanternCountedState counts -- is lit or not
 * by its own reading (getFaultLanternOperatingState), which for most faults
 * is OFF. This is what the live map draws inside an area until Fault is
 * picked, and what its ON / OFF figures count; the fault is still counted
 * under Fault, so a faulty lantern is in both.
 *
 * Cached on the same entry as getLanternStateInfo, under the same deadlines.
 */
// The API's stored operating state (lanternStateService), when the point
// carries one: ON / OFF / UNKNOWN / LIFECYCLE (Project / Construction /
// Accident). This raw value is kept for details and transition context.
const STORED_OPERATING_STATES = new Set(['ON', 'OFF', 'UNKNOWN', 'LIFECYCLE']);
export const getStoredOperatingState = (device) => {
  const value =
    typeof device?.operating_state === 'string' ? device.operating_state.toUpperCase() : '';
  return STORED_OPERATING_STATES.has(value) ? value : null;
};

export const getLanternOperatingState = (device, at = Date.now()) => {
  const stored = getStoredOperatingState(device);
  // A recent heartbeat can leave the stored state ON while the timetable says
  // the lamp should be dark. Match the live map's daytime and pre-switch
  // projection. A confirmed daytime fault remains ON when its reading says it
  // is lit (for example, an R04 day burner).
  if (stored === 'UNKNOWN' || stored === 'LIFECYCLE') return stored;
  if (stored && isWithinDayBurnerWindow(at)) {
    const info = getLanternStateInfo(device);
    const counted = getLanternCountedState(device);
    return isFaultIssueState(counted)
      ? getFaultLanternOperatingState(device, {
          issueState: counted,
          isStale: info.isStale === true,
        })
      : 'OFF';
  }
  if (stored && isBeforeEveningSwitchOn(at)) {
    const held = applyEveningSwitchOnHold(device, { state: stored, displayLabel: stored }, at);
    return ['ON', 'DIM'].includes(held?.state) ? 'ON' : 'OFF';
  }
  if (stored) return stored;
  const info = getLanternStateInfo(device);
  if (!device || typeof device !== 'object') {
    return toOperationalStatus(info.state) === 'ON' ? 'ON' : 'OFF';
  }
  const entry = lanternStateInfoCache.get(device);
  if (entry && entry.info === info && entry.operatingState !== undefined)
    return entry.operatingState;
  const counted = getLanternCountedState(device);
  const operating = isFaultIssueState(counted)
    ? getFaultLanternOperatingState(device, { issueState: counted, isStale: info.isStale === true })
    : toOperationalStatus(toVisibleMapLanternState(info.state)) === 'ON'
      ? 'ON'
      : 'OFF';
  if (entry && entry.info === info) entry.operatingState = operating;
  return operating;
};

// Faulty lanterns split by operating state, for figures that come from the
// API: its ON counts no fault, so its lit faults join ON from here, and the
// dark ones are OFF's "Off with a fault" row.
export const countFaultsByOperatingState = (devices = []) => {
  let onFault = 0;
  let offFault = 0;
  (Array.isArray(devices) ? devices : []).forEach((device) => {
    if (!device || !isFaultIssueState(getLanternCountedState(device))) return;
    if (getLanternOperatingState(device) === 'ON') onFault += 1;
    else offFault += 1;
  });
  return { onFault, offFault };
};

// OFFLINE is not an operational status on this map. A silent lantern -- and a
// lantern the classifier could only call UNKNOWN -- is presented as OFF
// wherever the map and its panels show state, for every role. The real
// connectivity answer is not lost: it is on the lantern's own detail card,
// next to last_seen, which is the one place the question is actually asked.
export const toVisibleMapLanternState = (state) => (isConnectivityOnlyState(state) ? 'OFF' : state);

// The state info the map's own panels render: same collapse as the markers, so
// a row's badge can never say OFFLINE next to a lantern the map drew as OFF.
// A stale fault is listed under its fault, as it is counted and as its marker
// is drawn (see getLanternCountedState), never as the OFF its daytime
// operating state reads.
export const getMapDisplayStateInfo = (device) => {
  const info = getLanternStateInfo(device);
  const counted = getLanternCountedState(device);
  if (counted !== info.state && isFaultIssueState(counted)) {
    return { ...info, state: counted, displayLabel: counted.replaceAll('_', ' ') };
  }
  if (!isConnectivityOnlyState(info.state)) return info;
  return { ...info, state: 'OFF', displayLabel: 'OFF' };
};

// The sweep's twin of getPositionIndexAxes below. Same rule, stated once per
// scope because the sweep runs over raw payload points, before they are ever
// committed as device rows, so it cannot use the memoized state maps.
//
// `state` is the operating state (ON / OFF): the index paints an area's first
// layer, which shows nothing else. `issueState` still records the fault.
export const getLanternPositionIndexAxes = (device) => {
  const state = getLanternOperatingState(device);
  const issueState = getCachedLanternIssueState(device);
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
  if (['ON', 'DIM'].includes(state)) return 'bg-[#eab308] shadow-[0_0_8px_rgba(234,179,8,0.8)]';
  if (state === 'OFFLINE' || state === 'UNKNOWN')
    return 'bg-gray-300 shadow-[0_0_8px_rgba(209,213,219,0.8)]';
  // Every dispatch category is one FAULT red on this map. The category itself
  // is still named on the row and on the lantern's card.
  if (toOperationalStatus(state) === 'FAULT')
    return 'bg-[#ff334e] shadow-[0_0_10px_rgba(255,51,78,0.95)]';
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
  if (['ON', 'DIM'].includes(state)) return 'bg-[#eab308] text-slate-950';
  if (state === 'OFFLINE' || state === 'UNKNOWN')
    return 'bg-gray-200 text-gray-800 dark:bg-gray-700 dark:text-gray-200';
  if (toOperationalStatus(state) === 'FAULT') return 'bg-rose-600 text-white dark:bg-rose-500';
  if (state === 'PENDING_CONFIRMATION') return 'bg-amber-400 text-slate-950';
  return 'bg-blue-600 text-white dark:bg-blue-500';
};
