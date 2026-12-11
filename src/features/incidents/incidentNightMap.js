/*
|--------------------------------------------------------------------------
| Incident Night Map
|--------------------------------------------------------------------------
| Shared model for the historical, per-lantern incident view.
|
| One operation night (19:00 -> 07:00 Malaysia time) produces one incident
| record per lantern.  Markers are never clustered: every lantern that faulted
| keeps its own pin so operators can tell which individual asset is still
| affected, which recovered, and which keeps repeating.
|--------------------------------------------------------------------------
*/

import { HISTORICAL_OPERATION_START_HOUR } from '../map/historicalNight.js';
import { isRealParliament, VALID_PARLIAMENT_NAMES } from '../../utils/parliamentResolver.js';

export const INCIDENT_NIGHT_REPEAT_THRESHOLD = 3;
export const INCIDENT_NIGHT_WINDOW_DAYS = 7;

const DAY_MS = 24 * 60 * 60 * 1000;

/**
 * The 24 h the incident drawer's Incidents chart opens on: the operation
 * night's day, 18:00 to 18:00 Malaysia time -- the window the Historical
 * drawer's Incidents tab opened on before it moved (user, 30 Nov 2026).
 */
export const incidentNightWindow = (date) => {
  const hour = String(HISTORICAL_OPERATION_START_HOUR).padStart(2, '0');
  const startMs = Date.parse(`${date}T${hour}:00:00.000+08:00`);
  return Number.isFinite(startMs)
    ? { startMs, endMs: startMs + DAY_MS }
    : { startMs: null, endMs: null };
};

/**
 * Every alias the rule engine may have filed the incident's lantern under,
 * upper-cased and comma-joined as the lantern drawer passes them.
 */
export const incidentLanternIdentities = (incident) =>
  [
    ...new Set(
      [
        incident?.identity_key,
        incident?.id,
        incident?.node_id,
        incident?.eui64,
        incident?.lantern_id,
      ]
        .map((value) =>
          String(value ?? '')
            .trim()
            .toUpperCase(),
        )
        .filter(Boolean),
    ),
  ].join(',');

export const INCIDENT_NIGHT_STATUS = Object.freeze({
  affected: {
    key: 'affected',
    label: 'Still affected',
    color: '#ef4444',
    dotClass: 'bg-rose-500',
    textClass: 'text-rose-400',
    badgeClass: 'border-rose-500/45 bg-rose-500/12 text-rose-300',
  },
  recovered: {
    key: 'recovered',
    label: 'Recovered',
    color: '#22c55e',
    dotClass: 'bg-emerald-500',
    textClass: 'text-emerald-400',
    badgeClass: 'border-emerald-500/45 bg-emerald-500/12 text-emerald-300',
  },
});

/*
 * Each lantern's last nights (user, 3 Dec 2026), from the API's
 * `night_pattern`: one character per night, oldest first, the selected night
 * last -- F a fault night, . a clean night, ? no data. A run is a stretch of
 * fault nights with no clean night between them; a night with no data never
 * ends a run.
 *   new          one run, started on the selected night
 *   continuous   one run, started on an earlier night
 *   reoccurring  two runs or more: faulty, a clean night, faulty again
 * Each lantern has one, so the three add up to all incidents, as Still
 * affected and Recovered do.
 */
export const INCIDENT_NIGHT_HISTORY = Object.freeze({
  new: {
    key: 'new',
    label: 'New',
    hint: 'No fault on earlier nights',
    color: '#06b6d4',
    text: 'N',
  },
  continuous: {
    key: 'continuous',
    label: 'Continuous',
    hint: 'Faulty with no clean night between',
    color: '#ea580c',
    text: 'C',
  },
  reoccurring: {
    key: 'reoccurring',
    label: 'Reoccurring',
    hint: 'Faulty, a clean night, faulty again',
    color: '#7c3aed',
    text: '2+',
  },
});
export const INCIDENT_NIGHT_HISTORY_ORDER = Object.freeze(['new', 'continuous', 'reoccurring']);

const historyOf = (value) => (INCIDENT_NIGHT_HISTORY[value] ? value : 'new');

/**
 * The night strip of the details card: one cell per night, oldest first, each
 * with its operation date (`date` is the selected night, the last cell).
 */
export const incidentNightPatternCells = (pattern, date) => {
  const text = String(pattern || '');
  const base = Date.parse(`${date}T12:00:00+08:00`);
  return text.split('').map((mark, index) => {
    const day = Number.isFinite(base) ? new Date(base - (text.length - 1 - index) * DAY_MS) : null;
    return {
      state: mark === 'F' ? 'fault' : mark === '.' ? 'clean' : 'unknown',
      label: day
        ? day.toLocaleDateString('en-GB', {
            timeZone: 'Asia/Kuala_Lumpur',
            day: 'numeric',
            month: 'short',
          })
        : '',
      selected: index === text.length - 1,
    };
  });
};

/**
 * The history in words: "Faulty 25 Nov to 26 Nov, clean 29 Nov to 30 Nov,
 * faulty again 1 Dec." Nights with no data are left out of the sentence, as
 * they are out of the runs.
 */
export const incidentNightHistoryWords = (record, date) => {
  const cells = incidentNightPatternCells(record?.night_pattern, date).filter(
    (cell) => cell.state !== 'unknown',
  );
  if (!cells.length) return '';
  const runs = [];
  for (const cell of cells) {
    const last = runs[runs.length - 1];
    if (last && last.state === cell.state) last.to = cell.label;
    else runs.push({ state: cell.state, from: cell.label, to: cell.label });
  }
  const span = (run) => (run.from === run.to ? run.from : `${run.from} to ${run.to}`);
  const history = historyOf(record?.history);
  if (history === 'new') {
    const clean = cells.filter((cell) => cell.state === 'clean').map((cell) => cell.label);
    return clean.length
      ? `First fault in this window. Clean on ${clean.join(', ')}.`
      : 'First fault in this window.';
  }
  if (history === 'continuous') {
    return `Faulty on every night with data since ${runs[runs.length - 1].from}, with no clean night in between.`;
  }
  let seenFault = false;
  const words = runs
    .map((run) => {
      if (run.state === 'clean') return `clean ${span(run)}`;
      const text = `${seenFault ? 'faulty again' : 'faulty'} ${span(run)}`;
      seenFault = true;
      return text;
    })
    .join(', ');
  const comebacks = Math.max(1, Number(record?.fault_runs || 2) - 1);
  return `${words.charAt(0).toUpperCase()}${words.slice(1)}. Came back ${comebacks} time${comebacks === 1 ? '' : 's'} after a clean night.`;
};

/*
 * Mirrors INCIDENT_TYPES in the backend incidentNightMapController: the
 * Historical / live panel's Device faults and Site issues rows, in its words
 * (user, 30 Nov 2026), filed as the Historical classifier files them. One
 * type per lantern -- a power loss first, then the device faults, then the
 * other site issues.
 */
export const INCIDENT_NIGHT_SECTIONS = Object.freeze([
  { key: 'device', label: 'Device faults' },
  { key: 'site', label: 'Site issues' },
]);

export const INCIDENT_NIGHT_TYPES = Object.freeze({
  lantern_fault: {
    key: 'lantern_fault',
    section: 'device',
    label: 'Lantern fault',
    hint: 'Lamp not lighting when told ON, or a fault found on its node',
    color: '#ef4444',
    glyph: 'lantern',
  },
  node_fault: {
    key: 'node_fault',
    section: 'device',
    label: 'Node fault',
    hint: 'Reported from the field (Field report tab)',
    color: '#a855f7',
    glyph: 'controller',
  },
  node_degraded: {
    key: 'node_degraded',
    section: 'device',
    label: 'Node degraded',
    hint: 'Voltage sensor reads 0 V while the supply is on',
    color: '#fbbf24',
    glyph: 'sensor',
  },
  group_power_loss: {
    key: 'group_power_loss',
    section: 'site',
    label: 'Group power loss / Blackout',
    hint: 'Lanterns on one street that lost power together',
    color: '#f43f5e',
    glyph: 'blackout',
  },
  supply_loss: {
    key: 'supply_loss',
    section: 'site',
    label: 'Individual supply loss',
    hint: 'A lantern that lost power on its own (power cut / E2)',
    color: '#f59e0b',
    glyph: 'bolt',
  },
  late_power_on: {
    key: 'late_power_on',
    section: 'site',
    label: 'Late power ON',
    hint: "Power came after the lantern's timetable switch-on",
    color: '#38bdf8',
    glyph: 'clock',
  },
  voltage: {
    key: 'voltage',
    section: 'site',
    label: 'Under-voltage / Over-voltage',
    hint: 'Supply below 206 V or above 260 V, or unstable',
    color: '#eab308',
    glyph: 'wave',
  },
  other: {
    key: 'other',
    section: null,
    label: 'Other / Unknown',
    hint: 'Unclassified events',
    color: '#94a3b8',
    glyph: 'other',
  },
});

export const INCIDENT_NIGHT_TYPE_ORDER = Object.freeze([
  'lantern_fault',
  'node_fault',
  'node_degraded',
  'group_power_loss',
  'supply_loss',
  'late_power_on',
  'voltage',
  'other',
]);

export const incidentNightType = (key) => INCIDENT_NIGHT_TYPES[key] || INCIDENT_NIGHT_TYPES.other;

export const incidentNightStatusMeta = (record) => {
  if (!record) return INCIDENT_NIGHT_STATUS.affected;
  return record.status === 'recovered'
    ? INCIDENT_NIGHT_STATUS.recovered
    : INCIDENT_NIGHT_STATUS.affected;
};

const text = (value) => String(value ?? '').trim();

/*
 * A usable position.
 *
 * Number(null) is 0, not NaN, so a record whose coordinate never arrived would
 * otherwise pass a plain isFinite check and plot off the west coast of Africa.
 * Two of 4,470 features in a live night did exactly that. Zero is not a valid
 * position for a Kuala Lumpur lantern, which is the same rule getLanternPosition
 * and lanternPositionCache already apply.
 */
export const hasUsableIncidentCoordinates = (record) =>
  Number.isFinite(record?.lon) &&
  Number.isFinite(record?.lat) &&
  record.lon !== 0 &&
  record.lat !== 0;
const lower = (value) => text(value).toLowerCase();

export const normalizeIncidentNightResponse = (response) => {
  const features = Array.isArray(response?.data?.features) ? response.data.features : [];
  const records = features.map((feature) => {
    const properties = feature?.properties || {};
    const coordinates = feature?.geometry?.coordinates || [];
    return {
      ...properties,
      id: properties.id,
      lon: Number(properties.lon ?? coordinates[0]),
      lat: Number(properties.lat ?? coordinates[1]),
      status: properties.status === 'recovered' ? 'recovered' : 'affected',
      incident_type: INCIDENT_NIGHT_TYPES[properties.incident_type]
        ? properties.incident_type
        : 'other',
      history: historyOf(properties.history),
      fault_runs: Number(properties.fault_runs || 0),
      night_pattern: String(properties.night_pattern || ''),
      // Repeated now means Reoccurring; the API sends both.
      repeated: historyOf(properties.history) === 'reoccurring',
      occurrences_window: Number(properties.occurrences_window || 0),
    };
  });

  return {
    date: response?.date || null,
    window: response?.window || null,
    recurrenceWindow: response?.recurrence_window || null,
    repeatThreshold: Number(response?.repeat_threshold || INCIDENT_NIGHT_REPEAT_THRESHOLD),
    summary: response?.summary || {
      still_affected: 0,
      recovered: 0,
      repeated: 0,
      new: 0,
      continuous: 0,
      reoccurring: 0,
      no_signal: 0,
      total_incidents: 0,
      mapped_groups: 0,
      impacted_groups: 0,
    },
    hierarchy: Array.isArray(response?.hierarchy) ? response.hierarchy : [],
    records,
  };
};

/**
 * Sidebar/legend filters applied client-side so switching a filter never waits
 * on the network. Selection (parliament/group) narrows the same list. `state`
 * is how the night ended, `history` the last nights; one of each combines.
 */
export const filterIncidentNightRecords = (
  records,
  {
    parliament = null,
    groupId = null,
    type = 'all',
    state = 'all',
    history = 'all',
    query = '',
  } = {},
) => {
  const search = lower(query);
  const parliamentKey = lower(parliament);
  const groupKey = lower(groupId);

  return records.filter((record) => {
    if (parliamentKey && lower(record.parliament) !== parliamentKey) return false;
    if (groupKey && lower(record.group_id) !== groupKey) return false;
    if (type !== 'all' && record.incident_type !== type) return false;
    if (state === 'affected' && record.status !== 'affected') return false;
    if (state === 'recovered' && record.status !== 'recovered') return false;
    if (history !== 'all' && record.history !== history) return false;
    if (!search) return true;
    return [
      record.lantern_id,
      record.node_id,
      record.group_id,
      record.parliament,
      record.type_label,
      record.rule_label,
      record.rule_id,
    ].some((value) => lower(value).includes(search));
  });
};

export const summarizeIncidentNightRecords = (records) =>
  records.reduce(
    (summary, record) => {
      summary.total += 1;
      if (record.status === 'affected') summary.still_affected += 1;
      else summary.recovered += 1;
      if (record.repeated) summary.repeated += 1;
      summary[historyOf(record.history)] += 1;
      summary.groups.add(`${record.parliament}::${record.group_id}`);
      return summary;
    },
    {
      total: 0,
      still_affected: 0,
      recovered: 0,
      repeated: 0,
      new: 0,
      continuous: 0,
      reoccurring: 0,
      groups: new Set(),
    },
  );

/**
 * Rebuild the parliament -> group -> type hierarchy from the currently visible
 * records so the navigator counts always agree with the markers on screen.
 */
export const buildIncidentNightHierarchy = (records) => {
  const parliaments = new Map();

  records.forEach((record) => {
    const parliamentKey = record.parliament || 'Unknown';
    if (!parliaments.has(parliamentKey)) {
      parliaments.set(parliamentKey, {
        parliament: parliamentKey,
        still_affected: 0,
        recovered: 0,
        repeated: 0,
        total: 0,
        groups: new Map(),
      });
    }
    const parliament = parliaments.get(parliamentKey);

    const groupKey = record.group_id || 'UNGROUPED';
    if (!parliament.groups.has(groupKey)) {
      parliament.groups.set(groupKey, {
        group_id: groupKey,
        parliament: parliamentKey,
        still_affected: 0,
        recovered: 0,
        repeated: 0,
        total: 0,
        types: new Map(),
      });
    }
    const group = parliament.groups.get(groupKey);

    const typeKey = record.incident_type;
    if (!group.types.has(typeKey)) {
      const meta = incidentNightType(typeKey);
      group.types.set(typeKey, {
        type: typeKey,
        label: meta.label,
        hint: meta.hint,
        color: meta.color,
        still_affected: 0,
        recovered: 0,
        repeated: 0,
        total: 0,
      });
    }
    const type = group.types.get(typeKey);

    [parliament, group, type].forEach((bucket) => {
      bucket.total += 1;
      if (record.status === 'affected') bucket.still_affected += 1;
      else bucket.recovered += 1;
      if (record.repeated) bucket.repeated += 1;
    });
  });

  return [...parliaments.values()]
    .map((parliament) => ({
      ...parliament,
      groups: [...parliament.groups.values()]
        .map((group) => ({
          ...group,
          types: [...group.types.values()].sort((left, right) => right.total - left.total),
        }))
        .sort(
          (left, right) => right.still_affected - left.still_affected || right.total - left.total,
        ),
    }))
    .sort((left, right) => right.still_affected - left.still_affected || right.total - left.total);
};

// 'Parlimen Seputeh', 'P121 Seputeh' and 'SEPUTEH' are one place.
const parliamentKeyOf = (name) =>
  lower(name)
    .replace(/^p\.?\s*\d+\s*/, '')
    .replace(/^parlimen\s+/, '')
    .trim();

/**
 * The navigator's area list (user, 1 Dec 2026): every one of Kuala Lumpur's
 * eleven parliaments, at 0 when it had no incident that night, and no row for
 * records whose parliament is not one of them ("Unknown"). Areas with
 * incidents keep their order; the empty ones follow, A-Z. While a search is
 * typed, only the empty areas whose name matches it are added.
 */
export const incidentNightAreaList = (hierarchy, query = '') => {
  const search = lower(query);
  const areas = hierarchy.filter((entry) => isRealParliament(entry.parliament));
  const present = new Set(areas.map((entry) => parliamentKeyOf(entry.parliament)));
  const empty = VALID_PARLIAMENT_NAMES.filter(
    (name) => !present.has(parliamentKeyOf(name)) && (!search || lower(name).includes(search)),
  )
    .sort((left, right) => left.localeCompare(right))
    .map((name) => ({
      parliament: name,
      still_affected: 0,
      recovered: 0,
      repeated: 0,
      total: 0,
      groups: [],
    }));
  return [...areas, ...empty];
};

/**
 * One point per lantern. `pin` picks the marker sprite from how the night
 * ended; `history` drives the ring layer (violet Reoccurring, cyan New).
 */
/** "19:09" in Malaysia time, or '' when the time is missing or unreadable. */
export const incidentNightClock = (value) => {
  if (!value) return '';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '';
  return date.toLocaleTimeString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
};

export const incidentNightGeoJson = (records, selectedId = null) => ({
  type: 'FeatureCollection',
  features: records.filter(hasUsableIncidentCoordinates).map((record) => ({
    type: 'Feature',
    id: undefined,
    geometry: { type: 'Point', coordinates: [record.lon, record.lat] },
    properties: {
      // `incident_lantern` keeps the shared map tooltip working.
      marker_kind: 'incident_lantern',
      incident_id: record.id,
      asset_id: record.lantern_id,
      lantern_id: record.lantern_id,
      group_id: record.group_id,
      parliament: record.parliament,
      status: record.status,
      state: record.status === 'recovered' ? 'Recovered' : 'Still affected',
      incident_type: record.incident_type,
      type_label: record.type_label,
      warning_type: record.rule_label,
      rule_id: record.rule_id,
      voltage: record.evidence?.vrms ?? null,
      sampled_at: record.detected_at,
      repeated: Boolean(record.repeated),
      history: historyOf(record.history),
      occurrences: record.occurrences_window || 0,
      selected: record.id === selectedId,
      // The white glyph inside the status light at street zoom
      // (incidentNightIcons INCIDENT_NIGHT_ICON_IDS).
      glyph:
        record.status === 'recovered'
          ? 'incident-night-glyph-recovered'
          : `incident-night-glyph-${record.incident_type}`,
      // When the fault began, for the New and Reoccurring labels ("19:09 SP_RAMAH").
      clock: incidentNightClock(record.detected_at),
    },
  })),
});

export const incidentNightBounds = (records) => {
  const points = records.filter(hasUsableIncidentCoordinates);
  if (!points.length) return null;
  return points.reduce(
    (bounds, record) => ({
      west: Math.min(bounds.west, record.lon),
      east: Math.max(bounds.east, record.lon),
      south: Math.min(bounds.south, record.lat),
      north: Math.max(bounds.north, record.lat),
    }),
    {
      west: points[0].lon,
      east: points[0].lon,
      south: points[0].lat,
      north: points[0].lat,
    },
  );
};

export const formatIncidentNightTime = (value) => {
  if (!value) return '—';
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return '—';
  return date.toLocaleString('en-MY', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
};

export const formatIncidentNightDuration = (seconds) => {
  const total = Math.max(0, Number(seconds) || 0);
  if (!total) return '—';
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  const remainder = minutes % 60;
  if (hours < 24) return `${hours}h ${remainder}m`;
  return `${Math.floor(hours / 24)}d ${hours % 24}h`;
};

export const formatOperationNightLabel = (date) => {
  if (!date) return 'Select a night';
  const start = new Date(`${date}T00:00:00+08:00`);
  if (Number.isNaN(start.getTime())) return date;
  return start.toLocaleDateString('en-GB', {
    timeZone: 'Asia/Kuala_Lumpur',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
  });
};

export default {
  INCIDENT_NIGHT_TYPES,
  INCIDENT_NIGHT_TYPE_ORDER,
  INCIDENT_NIGHT_STATUS,
  buildIncidentNightHierarchy,
  incidentNightAreaList,
  filterIncidentNightRecords,
  incidentNightClock,
  incidentNightGeoJson,
  normalizeIncidentNightResponse,
};
