/*
 * The Historical map's right panel, laid out like the live one (user spec
 * 2026-10-20). The API classifies every lantern as of the end of the reviewed
 * hour, on the live map's sections (s5-api historicalAreaStateService); this
 * module reads those tokens -- it never re-derives them, since the live
 * classifier reads the clock -- and answers the same questions the live
 * panel asks of stateDimensions.js: which row a lantern counts under, and
 * whether it belongs to a filter.
 */
import { STATE_FILTER, isStackedFilter, supplyLossCount } from './stateDimensions.js';
import { SITE_ISSUE_STATE } from './mapConstants.js';

// One API point -> one record, named as the live points are where the shared
// map helpers read them (lat / lng, field_report_id for the out-of-service X).
// The API's field order (s5-api HISTORICAL_AREA_POINT_FIELDS). Rows in this
// order are decoded by one object literal per lantern: the city is ~40,000
// lanterns, and filling each record field by field from the list took
// 220-300 ms against 11-50 ms (20 Nov 2026, the panel waiting after a row
// was picked). Any other order falls back to the field-by-field fill.
const KNOWN_POINT_FIELDS = Object.freeze([
  'identity_key',
  'lantern_id',
  'node_id',
  'eui64',
  'group_id',
  'lat',
  'lng',
  'operating',
  'inferred',
  'device',
  'site',
  'lifecycle',
  'newly_installed',
  'control_target',
  'control_source',
  'rule_id',
  'fresh',
  'late_power_on_min',
  'field_report_type',
  'blackout_group_id',
  'last_heartbeat_at',
  // Since 27 Nov 2026: a project / accident lantern whose period has ended
  // (the panel's Pending Review row). An API from before then sends the 21
  // fields above, which decode the same way, with no review due.
  'review_due',
]);
const KNOWN_BEFORE_REVIEW_DUE = KNOWN_POINT_FIELDS.length - 1;
const valueOf = (value) => (value === undefined ? null : value);

const isKnownFieldOrder = (fields) =>
  (fields.length === KNOWN_POINT_FIELDS.length || fields.length === KNOWN_BEFORE_REVIEW_DUE) &&
  fields.every((field, column) => field === KNOWN_POINT_FIELDS[column]);

function decodeKnownPoint(row, index) {
  const record = {
    identity_key: valueOf(row[0]),
    lantern_id: valueOf(row[1]),
    node_id: valueOf(row[2]),
    eui64: valueOf(row[3]),
    group_id: valueOf(row[4]),
    lat: valueOf(row[5]),
    lng: valueOf(row[6]),
    operating: valueOf(row[7]),
    inferred: valueOf(row[8]),
    device: valueOf(row[9]),
    site: valueOf(row[10]),
    lifecycle: valueOf(row[11]),
    newly_installed: valueOf(row[12]),
    control_target: valueOf(row[13]),
    control_source: valueOf(row[14]),
    rule_id: valueOf(row[15]),
    fresh: valueOf(row[16]),
    late_power_on_min: valueOf(row[17]),
    field_report_type: valueOf(row[18]),
    blackout_group_id: valueOf(row[19]),
    last_heartbeat_at: valueOf(row[20]),
    review_due: valueOf(row[21]),
    id: valueOf(row[0]),
    lon: valueOf(row[6]),
    historical_index: index,
  };
  if (record.lifecycle) record.field_report_id = true;
  return record;
}

function decodeAnyPoint(fields, row, index) {
  const record = {};
  for (let column = 0; column < fields.length; column += 1) {
    record[fields[column]] = valueOf(row[column]);
  }
  record.id = record.identity_key;
  record.lon = record.lng;
  record.historical_index = index;
  if (record.lifecycle) record.field_report_id = true;
  return record;
}

export function decodeHistoricalPoints(fields = [], points = []) {
  if (!Array.isArray(fields) || !Array.isArray(points)) return [];
  const known = isKnownFieldOrder(fields);
  const records = new Array(points.length);
  for (let index = 0; index < points.length; index += 1) {
    const row = points[index] || [];
    records[index] = known ? decodeKnownPoint(row, index) : decodeAnyPoint(fields, row, index);
  }
  return records;
}

// The fault the lantern is drawn and listed for, in the live map's issue
// states (the marker icons), or null.
export function historicalIssueStateOf(record = {}) {
  if (record.site === 'GROUP_POWER_LOSS') return 'BLACKOUT';
  if (record.site === 'POWER_LOSS') return 'CRITICAL';
  if (record.device === 'LANTERN') return 'LANTERN_FAULT';
  // Node degraded is drawn as the node problem, red, as on the live map.
  if (record.device === 'NODE' || record.device === 'NODE_DEGRADED') return 'NODE_FAULT';
  if (record.site === 'OVER_VOLTAGE') return 'SUPPLY_FAULT';
  return null;
}

const SITE_TOKENS = {
  [STATE_FILTER.SITE_GROUP_POWER_LOSS]: ['GROUP_POWER_LOSS'],
  // Every lantern that lost power, in a group or not (user, 28 Oct).
  [STATE_FILTER.SITE_POWER_LOSS]: ['POWER_LOSS', 'GROUP_POWER_LOSS'],
  [STATE_FILTER.SITE_LATE_POWER_ON]: ['LATE_POWER_ON'],
  [STATE_FILTER.SITE_VOLTAGE]: ['OVER_VOLTAGE', 'UNDER_VOLTAGE'],
};
const LIFECYCLE_TOKENS = {
  [STATE_FILTER.LIFECYCLE_PROJECT]: 'PROJECT',
  [STATE_FILTER.LIFECYCLE_ACCIDENT]: 'ACCIDENT',
  [STATE_FILTER.LIFECYCLE_DECOMMISSIONED]: 'DECOMMISSIONED',
};

// Whether a record belongs to one panel row's filter token.
export function matchesHistoricalFilter(record = {}, token) {
  switch (token) {
    case STATE_FILTER.ON:
    case STATE_FILTER.OFF:
    case STATE_FILTER.UNKNOWN:
      return record.operating === token;
    case STATE_FILTER.OUT_OF_SERVICE:
      return record.operating === 'LIFECYCLE';
    case STATE_FILTER.NEWLY_INSTALLED:
      return record.newly_installed === true;
    case STATE_FILTER.DEVICE_LANTERN:
      return record.device === 'LANTERN';
    case STATE_FILTER.DEVICE_NODE:
      return record.device === 'NODE';
    case STATE_FILTER.DEVICE_NODE_DEGRADED:
      return record.device === 'NODE_DEGRADED';
    case STATE_FILTER.CONTROL_ON:
    case STATE_FILTER.CONTROL_DIM:
    case STATE_FILTER.CONTROL_OFF:
      return record.control_target === token.slice('CONTROL:'.length);
    case STATE_FILTER.CONTROL_TIMETABLE:
    case STATE_FILTER.CONTROL_MANUAL:
      return record.control_source === token.slice('CONTROL:'.length);
    case STATE_FILTER.LIFECYCLE_REVIEW_DUE:
      return record.review_due === true;
    default:
      if (SITE_TOKENS[token]) return SITE_TOKENS[token].includes(record.site);
      if (LIFECYCLE_TOKENS[token]) return record.lifecycle === LIFECYCLE_TOKENS[token];
      return false;
  }
}

/*
 * How the lantern view draws a filter, as the live map does: a Device fault
 * or Site issue row keeps every lantern on the map and marks its own
 * ('highlight'); Group power loss shows only its lanterns, marked; every
 * other row shows only its lanterns ('operating').
 */
export function historicalPresentationFor(tokens = []) {
  if (!tokens.length) return { presentation: 'operating', filters: false };
  const highlightOnly = tokens.every(
    (token) =>
      String(token).startsWith('DEVICE:') ||
      (String(token).startsWith('SITE:') && token !== STATE_FILTER.SITE_GROUP_POWER_LOSS),
  );
  if (highlightOnly) {
    return {
      presentation: 'highlight',
      filters: false,
      fallbackIssueState: tokens.some((token) => String(token).startsWith('SITE:'))
        ? SITE_ISSUE_STATE
        : null,
    };
  }
  if (tokens.every((token) => token === STATE_FILTER.SITE_GROUP_POWER_LOSS)) {
    return { presentation: 'highlight', filters: true, fallbackIssueState: SITE_ISSUE_STATE };
  }
  // Stacked rows (OFF + Lantern fault; user, 18 Nov 2026): every lantern of
  // the Operating state row, the ones that also match the other row marked,
  // as the live map draws them. `filters: 'operating'` -- only that row
  // narrows the lanterns shown.
  if (isStackedFilter(tokens)) {
    return {
      presentation: 'highlight',
      filters: 'operating',
      fallbackIssueState: tokens.some((token) => String(token).startsWith('SITE:'))
        ? SITE_ISSUE_STATE
        : null,
    };
  }
  return { presentation: 'operating', filters: true };
}

/*
 * The panel's counts from records, in the shape MapDataPanel reads (the
 * live countStateDimensions'). Inside an area the panel counts the very
 * records its filters run on, so a row's number is the set it shows.
 */
export function countHistoricalRecords(records = []) {
  const counts = {
    total: 0,
    fresh: 0,
    operating: { ON: 0, OFF: 0, LIFECYCLE: 0, UNKNOWN: 0 },
    inferred: { ON: 0, OFF: 0 },
    device: { LANTERN: 0, NODE: 0, NODE_DEGRADED: 0 },
    site: {
      GROUP_POWER_LOSS: 0,
      POWER_LOSS: 0,
      LATE_POWER_ON: 0,
      OVER_VOLTAGE: 0,
      UNDER_VOLTAGE: 0,
    },
    lifecycle: { PROJECT: 0, ACCIDENT: 0, DECOMMISSIONED: 0 },
    newlyInstalled: 0,
    lifecycleReviewDue: 0,
    blackoutGroups: 0,
    latePowerOnStreets: 0,
    control: { ON: 0, DIM: 0, OFF: 0, TIMETABLE: 0, MANUAL: 0 },
  };
  const groups = new Set();
  const lateStreets = new Set();
  for (const record of records) {
    counts.total += 1;
    if (record.fresh) counts.fresh += 1;
    if (counts.operating[record.operating] !== undefined) counts.operating[record.operating] += 1;
    if (record.inferred && counts.inferred[record.operating] !== undefined)
      counts.inferred[record.operating] += 1;
    if (counts.device[record.device] !== undefined) counts.device[record.device] += 1;
    if (counts.site[record.site] !== undefined) counts.site[record.site] += 1;
    if (record.site === 'GROUP_POWER_LOSS' && record.blackout_group_id)
      groups.add(String(record.blackout_group_id));
    if (record.site === 'LATE_POWER_ON')
      lateStreets.add(String(record.group_id || record.identity_key).toUpperCase());
    if (counts.lifecycle[record.lifecycle] !== undefined) counts.lifecycle[record.lifecycle] += 1;
    if (record.review_due) counts.lifecycleReviewDue += 1;
    if (record.newly_installed) counts.newlyInstalled += 1;
    if (counts.control[record.control_target] !== undefined)
      counts.control[record.control_target] += 1;
    if (counts.control[record.control_source] !== undefined)
      counts.control[record.control_source] += 1;
  }
  counts.blackoutGroups = groups.size;
  counts.latePowerOnStreets = lateStreets.size;
  return counts;
}

// What a lantern's drawer and the map call it at that hour.
const ISSUE_LABELS = {
  BLACKOUT: 'GROUP POWER LOSS',
  CRITICAL: 'POWER LOSS',
  LANTERN_FAULT: 'LANTERN FAULT',
  NODE_FAULT: 'NODE FAULT',
  SUPPLY_FAULT: 'SUPPLY FAULT',
};
export function historicalStateInfoOf(record = {}) {
  const issue = historicalIssueStateOf(record);
  if (issue) return { state: issue, displayLabel: ISSUE_LABELS[issue] };
  if (record.operating === 'LIFECYCLE') return { state: 'OFF', displayLabel: 'OUT OF SERVICE' };
  return { state: record.operating || 'UNKNOWN', displayLabel: record.operating || 'UNKNOWN' };
}

/*
 * The number a panel row shows, from its counts -- what the chart plots per
 * hour for a picked row, so its point at an hour is the row's figure at that
 * hour. Group power loss counts groups, as its row does.
 */
export function countForToken(counts, token) {
  if (!counts) return null;
  const value = (() => {
    switch (token) {
      case STATE_FILTER.ON:
      case STATE_FILTER.OFF:
      case STATE_FILTER.UNKNOWN:
        return counts.operating?.[token];
      case STATE_FILTER.OUT_OF_SERVICE:
        return counts.operating?.LIFECYCLE;
      case STATE_FILTER.NEWLY_INSTALLED:
        return counts.newlyInstalled;
      case STATE_FILTER.DEVICE_LANTERN:
        return counts.device?.LANTERN;
      case STATE_FILTER.DEVICE_NODE:
        return counts.device?.NODE;
      case STATE_FILTER.DEVICE_NODE_DEGRADED:
        return counts.device?.NODE_DEGRADED;
      case STATE_FILTER.SITE_GROUP_POWER_LOSS:
        return counts.blackoutGroups;
      case STATE_FILTER.SITE_POWER_LOSS:
        return supplyLossCount(counts.site);
      case STATE_FILTER.SITE_LATE_POWER_ON:
        return counts.site?.LATE_POWER_ON;
      case STATE_FILTER.SITE_VOLTAGE:
        return Number(counts.site?.OVER_VOLTAGE || 0) + Number(counts.site?.UNDER_VOLTAGE || 0);
      case STATE_FILTER.LIFECYCLE_PROJECT:
        return counts.lifecycle?.PROJECT;
      case STATE_FILTER.LIFECYCLE_ACCIDENT:
        return counts.lifecycle?.ACCIDENT;
      case STATE_FILTER.LIFECYCLE_DECOMMISSIONED:
        return counts.lifecycle?.DECOMMISSIONED;
      case STATE_FILTER.LIFECYCLE_REVIEW_DUE:
        return counts.lifecycleReviewDue;
      default:
        if (String(token).startsWith('CONTROL:'))
          return counts.control?.[token.slice('CONTROL:'.length)];
        return null;
    }
  })();
  return value === null || value === undefined ? null : Number(value) || 0;
}

// The picked rows' combined figure (rows are usually picked one at a time).
export const countForTokens = (counts, tokens = []) => {
  if (!counts || !tokens.length) return null;
  return tokens.reduce((total, token) => total + (countForToken(counts, token) ?? 0), 0);
};
