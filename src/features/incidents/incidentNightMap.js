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

export const INCIDENT_NIGHT_REPEAT_THRESHOLD = 3;
export const INCIDENT_NIGHT_WINDOW_DAYS = 7;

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
  repeated: {
    key: 'repeated',
    label: 'Repeated (3x+)',
    color: '#a855f7',
    dotClass: 'bg-violet-500',
    textClass: 'text-violet-400',
    badgeClass: 'border-violet-500/45 bg-violet-500/12 text-violet-300',
  },
});

// Mirrors INCIDENT_TYPES in the backend incidentNightMapController.
export const INCIDENT_NIGHT_TYPES = Object.freeze({
  lantern_fault: {
    key: 'lantern_fault',
    label: 'Lantern Fault',
    hint: 'Commanded ON/DIM, drew 0.00W',
    color: '#ef4444',
    glyph: 'lantern',
  },
  supply_fault: {
    key: 'supply_fault',
    label: 'Supply Fault / Blackout',
    hint: 'Voltage anomaly or power loss',
    color: '#f59e0b',
    glyph: 'bolt',
  },
  controller_fault: {
    key: 'controller_fault',
    label: 'Controller Fault',
    hint: 'Controller not switching the lamp, GPS time or day burning',
    color: '#a855f7',
    glyph: 'controller',
  },
  telemetry_incomplete: {
    key: 'telemetry_incomplete',
    label: 'Incomplete Telemetry',
    hint: 'Missing required status fields',
    color: '#38bdf8',
    glyph: 'telemetry',
  },
  sensor_fault: {
    key: 'sensor_fault',
    label: 'Sensor Fault',
    hint: 'ZCD or voltage sensor failure',
    color: '#fbbf24',
    glyph: 'sensor',
  },
  other: {
    key: 'other',
    label: 'Other / Unknown',
    hint: 'Unclassified events',
    color: '#94a3b8',
    glyph: 'other',
  },
});

export const INCIDENT_NIGHT_TYPE_ORDER = Object.freeze([
  'lantern_fault',
  'supply_fault',
  'controller_fault',
  'telemetry_incomplete',
  'sensor_fault',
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
      repeated: Boolean(properties.repeated),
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
 * on the network. Selection (parliament/group) narrows the same list.
 */
export const filterIncidentNightRecords = (
  records,
  { parliament = null, groupId = null, type = 'all', state = 'all', query = '' } = {},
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
    if (state === 'repeated' && !record.repeated) return false;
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
      summary.groups.add(`${record.parliament}::${record.group_id}`);
      return summary;
    },
    {
      total: 0,
      still_affected: 0,
      recovered: 0,
      repeated: 0,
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

/**
 * One point per lantern. `pin` picks the marker sprite, `badge` drives the
 * separate "3+" repeat marker layer.
 */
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
      occurrences: record.occurrences_window || 0,
      selected: record.id === selectedId,
      pin: record.repeated
        ? 'incident-night-repeated'
        : record.status === 'recovered'
          ? 'incident-night-recovered'
          : `incident-night-affected-${record.incident_type}`,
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
  filterIncidentNightRecords,
  incidentNightGeoJson,
  normalizeIncidentNightResponse,
};
