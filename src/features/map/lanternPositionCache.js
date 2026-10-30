/*
|--------------------------------------------------------------------------
| Lantern position index
|--------------------------------------------------------------------------
| Selecting a parliament used to show an empty boundary for as long as its
| scoped snapshot took to arrive. Nothing could be drawn in the meantime: the
| bootstrap overview carries only issue points (points_scope=issues), so on a
| fleet with few active faults there were no coordinates in hand at all, and a
| hard refresh empties TanStack's cache along with them.
|
| The way out is that a lantern's POSITION is not live data. Poles do not move.
| Status changes every few minutes; the 40k coordinates behind it are the same
| today as they were last week. So the coordinates are worth keeping across
| sessions -- localStorage, not sessionStorage -- and a parliament that has been
| opened once can paint its whole network instantly, forever after, while the
| live snapshot revalidates behind it.
|
| Only what the map layers need is stored: a coordinate and a one-character
| STATE code. No identity, no telemetry -- a provisional lantern is not
| selectable and must never be mistaken for a record (see
| buildProvisionalLanternGeoJson). At roughly 22 bytes per lantern the entire
| 40k-lantern city costs well under 1 MB.
|
| The codes are the lantern's own state tokens -- BOTH axes, display and issue
| (see state-vs-freshness: a stale fault is OFF on the display axis and keeps
| its fault on the issue axis, and nearly the whole fleet is stale in
| daylight). Two characters, one per axis. That is what lets a click repaint
| the area's real appearance -- each fault's own sprite, the glow, the shadow
| treatment each state gets -- rather than a field of featureless discs.
|
| Both axes, not one, because the point layers read them separately and
| carrying only one makes the handover visible: v2 stored a single collapsed
| ON/OFF/FAULT status, which drew every remembered fault as an anonymous red
| disc where the real feature for the same stale pole draws an OFF-coloured
| disc under a red sprite. Storing the pair means the provisional feature is
| built from the same three properties as the real one, so when the scoped
| snapshot lands a second later nothing on screen jumps.
|--------------------------------------------------------------------------
*/

import {
  hasCrossedMorningReset,
  isBeforeEveningSwitchOn,
  isPastOperatingWindowReset,
} from '../../utils/lanternStatus.js';
import { toOperationalStatus } from './mapConstants.js';
import { areMapDiagnosticsVisible, MAP_DIAGNOSTIC_STATES } from '../../utils/mapAudience.js';

/*
 * v3, and every bump here has been load-bearing for the same reason: this
 * index is read BEFORE any request is made, so a browser holding entries from
 * an older writer shows them to an operator first, and no amount of fixing the
 * write sites retires them.
 *
 * v1 -> v2: v1 stored the DISPLAY axis, which is OFF for every stale fault and
 * so recorded no faults at all during the day, and it keyed the entry on the
 * area being LEFT during a switch, so one area's index could hold another's
 * coordinates and paint poles outside its own boundary.
 *
 * v2 -> v3: v2 stored one collapsed ON/OFF/FAULT status, so a remembered fault
 * could only be drawn as a featureless red disc, and a clicked area stayed
 * featureless until its scoped snapshot landed.
 *
 * Bumping the prefix retires every stale entry without asking anybody to clear
 * site data; PURGED_KEY_PREFIXES then reclaims the space. If the write rules
 * change again, bump it in the same commit.
 */
const KEY_PREFIX = 's5.lantern-positions.v3.';

// Retired prefixes, cleared once per session. Add to this list rather than
// silently leaving a few hundred KB of dead entries per browser behind.
//
// v3 stores a pair of state tokens where v2 stored one collapsed status. The
// codes overlap ('N' and 'O' mean the same in both), but every v2 fault was
// written as 'F' -- a code v3 does not define -- so a v2 entry read as v3
// would paint its whole fault population as OFF. Bumping is what keeps a
// browser that already holds v2 entries from showing a healthier area than it
// has.
const PURGED_KEY_PREFIXES = ['s5.lantern-positions.v1.', 's5.lantern-positions.v2.'];
let hasPurgedRetiredKeys = false;

// Positions are static, so this is not a freshness window -- it only bounds
// how long a decommissioned pole can linger before the entry is rebuilt.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// 6 decimal places is ~11cm. Anything finer is wasted bytes.
const COORD_PRECISION = 6;

// Number(null) is 0, not NaN, so a missing coordinate would otherwise be
// stored and drawn off the coast of Africa. Zero is not a valid position for a
// Kuala Lumpur lantern, which is the same rule getLanternPosition applies.
const isUsableCoordinate = (value) => Number.isFinite(value) && value !== 0;

/*
 * One character per state the index can hold: the fault categories the map
 * draws a sprite for, plus the two lit states and OFF.
 *
 * Every state that reaches here comes from getPositionIndexState (and its
 * sweep twin) -- an issue state when the lantern is faulted, the visible
 * display state otherwise -- so this table has to cover FAULT_ISSUE_STATES
 * and ON/DIM/OFF and nothing else. An unknown state stores as OFF rather
 * than inventing a category, and DEFINED_STATE_CODES is asserted against
 * FAULT_ISSUE_STATES in test/parliament-instant-paint.test.js so adding a
 * fault category cannot silently fall through to that default.
 */
const STATE_TO_CODE = {
  ON: 'N',
  DIM: 'D',
  OFF: 'O',
  CRITICAL: 'C',
  LANTERN_FAULT: 'L',
  SUPPLY_FAULT: 'S',
  DAY_BURNER: 'B',
  NODE_FAULT: 'X',
  SENSOR_FAULT: 'E',
  BLACKOUT: 'K',
  ASSET_FAULT: 'A',
  // The stored operating state's other two values (lanternStateService).
  UNKNOWN: 'U',
  LIFECYCLE: 'P',
};
const CODE_TO_STATE = Object.fromEntries(
  Object.entries(STATE_TO_CODE).map(([state, code]) => [code, state]),
);

// Exported for the test that pins this table against FAULT_ISSUE_STATES.
export const DEFINED_STATE_CODES = Object.freeze({ ...STATE_TO_CODE });

const LIT_HINT_STATES = new Set(['ON', 'DIM']);

const storage = () => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Access itself throws when site data is blocked.
    return null;
  }
};

const storageKey = (parliament) =>
  `${KEY_PREFIX}${String(parliament || '')
    .trim()
    .toUpperCase()}`;

const purgeRetiredKeys = (store) => {
  if (hasPurgedRetiredKeys) return;
  hasPurgedRetiredKeys = true;
  try {
    const keys = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key && PURGED_KEY_PREFIXES.some((prefix) => key.startsWith(prefix))) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch {
    // Dead entries that cannot be removed are still never read: they are
    // under a prefix nothing looks up any more.
  }
};

const purgeAll = (store) => {
  try {
    const keys = [];
    for (let index = 0; index < store.length; index += 1) {
      const key = store.key(index);
      if (key && key.startsWith(KEY_PREFIX)) keys.push(key);
    }
    keys.forEach((key) => store.removeItem(key));
  } catch {
    // Nothing further to do; the caller falls back to the network.
  }
};

/**
 * Store one parliament's coordinates.
 *
 * @param {string} parliament       Canonical parliament key.
 * @param {Array}  entries          `[{ lat, lon, state, issueState }]` --
 *                                  state is the VISIBLE display token
 *                                  (ON/DIM/OFF), issueState the issue axis
 *                                  (a FAULT_ISSUE_STATES token, or the display
 *                                  token when the lantern is not faulted).
 *                                  Neither is an ON/OFF/FAULT status.
 */
export const rememberLanternPositions = (parliament, entries) => {
  const store = storage();
  if (!store || !parliament || !entries?.length) return;

  const rows = [];
  entries.forEach(({ lat, lon, state, issueState }) => {
    const latitude = Number(lat);
    const longitude = Number(lon);
    if (!isUsableCoordinate(latitude) || !isUsableCoordinate(longitude)) return;
    const displayCode = STATE_TO_CODE[state] || 'O';
    const issueCode = STATE_TO_CODE[issueState] || displayCode;
    rows.push(
      `${latitude.toFixed(COORD_PRECISION)},${longitude.toFixed(COORD_PRECISION)},${displayCode}${issueCode}`,
    );
  });
  if (!rows.length) return;

  const value = `${Date.now()}|${rows.join(';')}`;
  try {
    store.setItem(storageKey(parliament), value);
  } catch {
    // Over quota. Every entry here is rebuildable from the network, so drop
    // the whole index and keep the area currently being viewed.
    purgeAll(store);
    try {
      store.setItem(storageKey(parliament), value);
    } catch {
      // Storage is unavailable; first paint falls back to the network.
    }
  }
};

/**
 * Read one parliament's coordinates.
 *
 * @returns {Array|null} `[{ lat, lon, state, issueState }]`, or null when
 *                        nothing usable.
 */
export const readLanternPositions = (parliament) => {
  const store = storage();
  if (!store || !parliament) return null;
  purgeRetiredKeys(store);

  let raw;
  try {
    raw = store.getItem(storageKey(parliament));
  } catch {
    return null;
  }
  if (!raw) return null;

  const separator = raw.indexOf('|');
  if (separator < 1) return null;
  const storedAt = Number(raw.slice(0, separator));
  if (!Number.isFinite(storedAt) || Date.now() - storedAt > MAX_AGE_MS) {
    try {
      store.removeItem(storageKey(parliament));
    } catch {
      // Ignored: a stale entry that cannot be removed is still not returned.
    }
    return null;
  }

  const entries = [];
  raw
    .slice(separator + 1)
    .split(';')
    .forEach((row) => {
      const [lat, lon, code] = row.split(',');
      const latitude = Number(lat);
      const longitude = Number(lon);
      // Also re-checked on read, so an entry written before this rule existed
      // cannot resurrect a null-island lantern.
      if (!isUsableCoordinate(latitude) || !isUsableCoordinate(longitude)) return;
      // One character is an entry written before the issue axis was stored; it
      // stands for both, which is what it meant.
      const displayState = CODE_TO_STATE[code?.[0]];
      const storedIssue = CODE_TO_STATE[code?.[1]] || displayState;
      // The index is per browser, so it can hold a diagnostic written while
      // another account was signed in. The DBKL role sees the lantern's plain
      // state instead (utils/mapAudience.js).
      const issueState =
        !areMapDiagnosticsVisible() && MAP_DIAGNOSTIC_STATES.has(storedIssue)
          ? displayState
          : storedIssue;
      entries.push({
        lat: latitude,
        lon: longitude,
        // hintState only touches the LIT states, so a fault on the issue axis
        // passes through untouched while a lit reading from before the morning
        // reset is retired on both.
        state: hintState(displayState, storedAt),
        issueState: hintState(issueState, storedAt),
      });
    });
  return entries.length ? entries : null;
};

/**
 * The key a coordinate is matched on. Rounded to the same precision the index
 * is stored at, so a stored entry and the live feature built from the same
 * pole produce the same key.
 */
export const lanternPositionKey = (lon, lat) => {
  const longitude = Number(lon);
  const latitude = Number(lat);
  if (!isUsableCoordinate(longitude) || !isUsableCoordinate(latitude)) return null;
  return `${latitude.toFixed(COORD_PRECISION)},${longitude.toFixed(COORD_PRECISION)}`;
};

/*
 * A stored state is a hint from whenever the area was last open, and the LIT
 * half of it does not survive the morning: past the reset every lantern is
 * commanded off, so replaying an ON written before it would paint back exactly
 * the leftover the reset exists to remove. Positions are static; lit state is
 * not.
 *
 * Faults are deliberately NOT expired here. A stale fault stands -- it is OFF
 * on the operational axis and keeps its last issue state (the same rule the
 * morning reset itself applies, lit states only), and a fault that has since
 * cleared is corrected within a second or two by the scoped snapshot that is
 * already in flight behind this paint.
 *
 * Judged against when the hint was written, not against the clock alone, for
 * the same reason the lantern reset is (hasCrossedMorningReset): a hint stored
 * last night is no more current at 19:00 tonight than it was at noon. The
 * clock-only test remains the fallback for an entry handed in without its
 * storage timestamp.
 */
const hintState = (state, storedAt = null) => {
  if (!state) return 'OFF';
  if (!LIT_HINT_STATES.has(state)) return state;
  // Nothing is shown lit before the 19:00 switch-on (isBeforeEveningSwitchOn).
  if (isBeforeEveningSwitchOn()) return 'OFF';
  const expired = Number.isFinite(storedAt)
    ? hasCrossedMorningReset(storedAt)
    : isPastOperatingWindowReset();
  return expired ? 'OFF' : state;
};

/*
 * Retired as a feature property, kept as the name of the thing it marked.
 *
 * Provisional features used to carry this token as their `state` precisely so
 * they would match no set in mapConstants and therefore draw no fault sprite
 * and no hex column. The cost was that a remembered fault reached the operator
 * as an anonymous red disc, and a whole clicked area came up featureless until
 * its scoped snapshot landed -- which is the complaint this format answers.
 *
 * What made that safe is unchanged and does not depend on the state token:
 * `provisional: true` plus no `array_index` and a prefixed identity, so the
 * click handler can resolve none of these to a record, and the badge says on
 * screen that the statuses are from the area's last snapshot. Nothing counts
 * faults from map features -- every figure beside the map is built from device
 * rows, which provisional entries never enter (see the note on
 * displayedMapLanterns in MapView).
 */
export const PROVISIONAL_LANTERN_STATE = 'PROVISIONAL';

/**
 * Build the placeholder collection the map paints while a parliament's real
 * snapshot is in flight.
 *
 * Feature ids are prefixed and carry no `array_index`, which is what keeps
 * these unselectable: the click handler resolves a lantern by identity or by
 * index into the real device array, and a provisional feature matches neither.
 */
export const buildProvisionalLanternGeoJson = (entries, { skipPositions = null } = {}) => {
  const features = [];
  (entries || []).forEach((entry, index) => {
    // A pole the real snapshot already carries is drawn from that record --
    // with its live status, and as the selectable hit-test target. Leaving a
    // placeholder underneath it would double the shadow and could win the
    // click, so the index only ever fills what is genuinely missing.
    if (skipPositions?.size && skipPositions.has(lanternPositionKey(entry.lon, entry.lat))) return;
    // hintState runs a second time on the way out so an entry handed in
    // without its storage timestamp -- a caller's own list, or a test -- still
    // gets the morning-reset rule. readLanternPositions has already applied it
    // with the timestamp, and hintState is idempotent.
    const state = hintState(entry.state);
    // Placeholders are only ever drawn on an area's first layer (no filter is
    // applied while they show, see selectLiveLanternCollection), and that
    // layer is ON or OFF only, with no fault markers (user rule 2026-10-13).
    // The index stores the operating state; an entry written before it did
    // can still hold a fault, and a lantern last seen faulty is almost always
    // dark, so it is drawn OFF until the snapshot says otherwise.
    const status =
      state === 'UNKNOWN' || state === 'LIFECYCLE'
        ? state
        : toOperationalStatus(state) === 'ON'
          ? 'ON'
          : 'OFF';
    features.push({
      id: `provisional-${index}`,
      type: 'Feature',
      geometry: { type: 'Point', coordinates: [entry.lon, entry.lat] },
      properties: {
        identity: `provisional-${index}`,
        provisional: true,
        state,
        // The three properties the point layers actually read, built exactly
        // as buildLanternPointsGeoJson builds them for a real device row on
        // the first layer: `status` drives the disc colour and glow, and
        // `issueState` repeats it, so no fault sprite is drawn and no shadow
        // steps aside for one; `stale` fades it, which is honest -- this
        // reading is from the last visit.
        issueState: status,
        status,
        stale: true,
        label: '',
      },
    });
  });
  return { type: 'FeatureCollection', features };
};

/**
 * The same placeholders as lantern-shaped records, so the 3D pole builder can
 * stand a pole on each one.
 *
 * The collection above was only half the paint. At pole zoom the map draws a
 * pole for every lantern RECORD in view, and a placeholder is not a record --
 * so while an area's snapshot was in flight the ground filled with remembered
 * discs and only the few faults the city bootstrap carries got a pole. On a
 * slow response, or a timed-out one that waits for the next refetch, that was
 * the whole close-up: a field of flat marks with one pole standing among them.
 *
 * Only what the builder and the pole paint read: a position, the display
 * `state` and `status`, and staleness (the dot is faded for the same reason).
 * No identity and no pole/arm/street fields, so nothing can resolve one of
 * these to a device, and placeholders on one pole still merge into a multi-arm
 * structure by proximity, as the real records do.
 *
 * @param {Array} features       Map features; only `provisional` ones are used.
 * @param {Array} bounds         Optional `[west, south, east, north]` box.
 * @param {Set}   skipPositions  lanternPositionKey()s a real record already
 *                               stands on -- that pole is built from the record.
 */
export const buildProvisionalPoleLanterns = (
  features,
  { bounds = null, skipPositions = null } = {},
) => {
  const lanterns = [];
  (features || []).forEach((feature) => {
    if (feature?.properties?.provisional !== true) return;
    const [lon, lat] = feature.geometry?.coordinates || [];
    const key = lanternPositionKey(lon, lat);
    if (!key || skipPositions?.has(key)) return;
    if (bounds) {
      const [west, south, east, north] = bounds;
      if (lon < west || lon > east || lat < south || lat > north) return;
    }
    const state = feature.properties.state || 'OFF';
    lanterns.push({
      latitude: Number(lat),
      longitude: Number(lon),
      state,
      status: feature.properties.status || toOperationalStatus(state),
      __provisional: true,
      __mapStale: true,
    });
  });
  return lanterns;
};

export default readLanternPositions;
