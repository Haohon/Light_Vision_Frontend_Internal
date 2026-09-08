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
| status hint. No identity, no telemetry -- a provisional lantern is not
| selectable and must never be mistaken for a record (see
| buildProvisionalLanternGeoJson). At roughly 22 bytes per lantern the entire
| 40k-lantern city costs well under 1 MB.
|--------------------------------------------------------------------------
*/

const KEY_PREFIX = 's5.lantern-positions.v1.';

// Positions are static, so this is not a freshness window -- it only bounds
// how long a decommissioned pole can linger before the entry is rebuilt.
const MAX_AGE_MS = 30 * 24 * 60 * 60 * 1000;

// 6 decimal places is ~11cm. Anything finer is wasted bytes.
const COORD_PRECISION = 6;

// Number(null) is 0, not NaN, so a missing coordinate would otherwise be
// stored and drawn off the coast of Africa. Zero is not a valid position for a
// Kuala Lumpur lantern, which is the same rule getLanternPosition applies.
const isUsableCoordinate = (value) => Number.isFinite(value) && value !== 0;

const STATUS_TO_CODE = { ON: 'N', OFF: 'O', FAULT: 'F' };
const CODE_TO_STATUS = { N: 'ON', O: 'OFF', F: 'FAULT' };

const storage = () => {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    // Access itself throws when site data is blocked.
    return null;
  }
};

const storageKey = (parliament) => `${KEY_PREFIX}${String(parliament || '').trim().toUpperCase()}`;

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
 * @param {Array}  entries          `[{ lat, lon, status }]`, status ON/OFF/FAULT.
 */
export const rememberLanternPositions = (parliament, entries) => {
  const store = storage();
  if (!store || !parliament || !entries?.length) return;

  const rows = [];
  entries.forEach(({ lat, lon, status }) => {
    const latitude = Number(lat);
    const longitude = Number(lon);
    if (!isUsableCoordinate(latitude) || !isUsableCoordinate(longitude)) return;
    rows.push(
      `${latitude.toFixed(COORD_PRECISION)},${longitude.toFixed(COORD_PRECISION)},${STATUS_TO_CODE[status] || 'O'}`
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
 * @returns {Array|null} `[{ lat, lon, status }]`, or null when nothing usable.
 */
export const readLanternPositions = (parliament) => {
  const store = storage();
  if (!store || !parliament) return null;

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
  raw.slice(separator + 1).split(';').forEach((row) => {
    const [lat, lon, code] = row.split(',');
    const latitude = Number(lat);
    const longitude = Number(lon);
    // Also re-checked on read, so an entry written before this rule existed
    // cannot resurrect a null-island lantern.
    if (!isUsableCoordinate(latitude) || !isUsableCoordinate(longitude)) return;
    entries.push({ lat: latitude, lon: longitude, status: CODE_TO_STATUS[code] || 'OFF' });
  });
  return entries.length ? entries : null;
};

// The state token every provisional feature carries. It deliberately belongs to
// no set in mapConstants: not FAULT_ISSUE_STATES, not FAULT_OVERVIEW_STATES, not
// LIVE_HEX_COLUMN_STATES. So a provisional lantern draws its glow from `status`
// and nothing else -- no fault sprite claiming a category the index does not
// know, no hex column, and no chance of being counted as a fault anywhere.
export const PROVISIONAL_LANTERN_STATE = 'PROVISIONAL';

/**
 * Build the placeholder collection the map paints while a parliament's real
 * snapshot is in flight.
 *
 * Feature ids are prefixed and carry no `array_index`, which is what keeps
 * these unselectable: the click handler resolves a lantern by identity or by
 * index into the real device array, and a provisional feature matches neither.
 */
export const buildProvisionalLanternGeoJson = (entries) => ({
  type: 'FeatureCollection',
  features: (entries || []).map((entry, index) => ({
    id: `provisional-${index}`,
    type: 'Feature',
    geometry: { type: 'Point', coordinates: [entry.lon, entry.lat] },
    properties: {
      identity: `provisional-${index}`,
      provisional: true,
      state: PROVISIONAL_LANTERN_STATE,
      status: entry.status || 'OFF',
      stale: true,
      label: '',
    },
  })),
});

export default readLanternPositions;
