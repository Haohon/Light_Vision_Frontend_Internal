/*
 * The live lantern points summed for the Statistics page, and the parliament options built from them.
 *
 * Moved verbatim out of StatisticsPage.jsx.
 */
import { asArray } from '../../api/client';
import { number } from './statisticsFormatters';
import { getLanternDisplayState } from '../../utils/lanternStatus';
import { countActiveBlackoutGroups } from '../../utils/overviewZones';
import { KL_PARLIAMENTS } from './statisticsConstants';
import { normalizeName, stateKeyFromDisplayState } from './statisticsNormalize';

const getPointParliament = (point) =>
  point?.parlimen || point?.parliament || point?.region || 'Unknown';
const getPointState = (point) => {
  const displayState = getLanternDisplayState(point);
  if (displayState) return stateKeyFromDisplayState(displayState.state);
  return 'offline';
};
const getRowParliament = (row) =>
  row?.parlimen || row?.parliament || row?.zone || row?.name || 'Unknown';

const summarizeLivePoints = (points, fallbackSummary = {}, zones = []) => {
  const counts = {
    total: points.length || number(fallbackSummary.total_lanterns),
    on: 0,
    dim: 0,
    off: 0,
    critical: 0,
    faulty: 0,
    day_burner: 0,
    node_fault: 0,
    incomplete_telemetry: 0,
    sensor_fault: 0,
    asset_fault: 0,
    blackout: 0,
    power_loss: 0,
    offline: 0,
  };

  points.forEach((point) => {
    const state = getPointState(point);
    if (counts[state] !== undefined) counts[state] += 1;
    else counts.offline += 1;
  });

  const canonical = fallbackSummary.status_counts;
  if (!points.length && canonical && typeof canonical === 'object') {
    counts.on = number(canonical.on);
    counts.dim = number(canonical.dim);
    counts.off = number(canonical.off);
    counts.critical = number(canonical.critical);
    counts.faulty = number(canonical.lantern_fault);
    counts.power_loss = number(canonical.supply_fault);
    counts.day_burner = number(canonical.day_burner);
    counts.node_fault = number(canonical.node_fault);
    counts.incomplete_telemetry = number(canonical.incomplete_telemetry);
    counts.sensor_fault = number(canonical.sensor_fault);
    counts.asset_fault = number(canonical.asset_fault);
    counts.offline = number(canonical.offline);
  }

  if (!points.length && !canonical && zones.length) {
    counts.total = 0;
    counts.on = 0;
    counts.dim = 0;
    counts.off = 0;
    counts.critical = 0;
    counts.faulty = 0;
    counts.day_burner = 0;
    counts.node_fault = 0;
    counts.incomplete_telemetry = 0;
    counts.sensor_fault = 0;
    counts.asset_fault = 0;
    counts.blackout = 0;
    counts.power_loss = 0;
    counts.offline = 0;

    zones.forEach((zone) => {
      counts.total += number(zone.total);
      counts.on += number(zone.on);
      counts.dim += number(zone.dim);
      counts.off += number(zone.off);
      counts.critical += number(zone.critical) + number(zone.power_loss) + number(zone.power_cut);
      counts.faulty += number(
        zone.lantern_faults ?? zone.lantern_faulty ?? zone.lantern_fault ?? zone.faulty,
      );
      counts.day_burner += number(zone.day_burner ?? zone.day_burners);
      counts.node_fault += number(zone.node_fault);
      counts.sensor_fault += number(zone.sensor_fault);
      counts.asset_fault += number(zone.asset_fault);
      counts.blackout += number(zone.blackout);
      counts.power_loss += number(zone.supply_fault);
      counts.offline += number(zone.offline);
    });
  }

  if (zones.length) {
    counts.blackout = countActiveBlackoutGroups(zones);
  } else if (
    fallbackSummary.blackout_zone_count != null ||
    fallbackSummary.blackout_areas != null
  ) {
    counts.blackout = number(fallbackSummary.blackout_zone_count ?? fallbackSummary.blackout_areas);
  }

  if (!points.length && !zones.length) {
    counts.offline = number(fallbackSummary.offline);
    counts.power_loss = number(fallbackSummary.supply_fault);
    counts.critical = number(fallbackSummary.critical ?? fallbackSummary.power_loss);
    counts.day_burner = number(fallbackSummary.day_burner ?? fallbackSummary.day_burners);
    counts.node_fault = number(fallbackSummary.node_fault);
    counts.sensor_fault = number(fallbackSummary.sensor_fault);
    counts.asset_fault = number(fallbackSummary.asset_fault);
    counts.blackout = number(fallbackSummary.blackout || fallbackSummary.lantern_blackout);
    counts.faulty = number(
      fallbackSummary.lantern_faults ??
        fallbackSummary.lantern_faulty ??
        fallbackSummary.lantern_fault,
    );
    counts.on = number(fallbackSummary.active_tonight);
  }

  // Every fault detected on a node is the lantern's (user rule 6 Nov 2026,
  // blameNodeOnLantern.js). Points are already classified that way; the API's
  // counts are folded here.
  counts.faulty += counts.node_fault;
  counts.node_fault = 0;

  counts.active = counts.on + counts.dim;
  counts.issues =
    counts.critical +
    counts.faulty +
    counts.day_burner +
    counts.node_fault +
    counts.sensor_fault +
    counts.asset_fault +
    counts.blackout +
    counts.power_loss;
  counts.ruleCounts =
    fallbackSummary.rule_counts && typeof fallbackSummary.rule_counts === 'object'
      ? fallbackSummary.rule_counts
      : {};
  counts.candidateRuleCounts =
    fallbackSummary.candidate_rule_counts &&
    typeof fallbackSummary.candidate_rule_counts === 'object'
      ? fallbackSummary.candidate_rule_counts
      : {};
  counts.availability =
    counts.total > 0 ? Math.round(((counts.total - counts.offline) / counts.total) * 100) : 0;
  return counts;
};

const makeEmptyParliament = (name) => ({
  name,
  total: 0,
  active: 0,
  on: 0,
  dim: 0,
  off: 0,
  offline: 0,
  issues: 0,
  power_loss: 0,
  critical: 0,
  faulty: 0,
  node_fault: 0,
  sensor_fault: 0,
  blackout: 0,
  kwh: 0,
  missing: 0,
});

const buildParliamentOptions = (overview, dashboard = {}) => {
  const byParliament = new Map(KL_PARLIAMENTS.map((name) => [name, makeEmptyParliament(name)]));
  const zoneBackedParliaments = new Set();

  const ensureBucket = (rawName) => {
    const normalized = normalizeName(rawName);
    const canonical =
      KL_PARLIAMENTS.find((name) => normalizeName(name) === normalized) ||
      String(rawName || 'Unknown').trim() ||
      'Unknown';
    if (!byParliament.has(canonical)) byParliament.set(canonical, makeEmptyParliament(canonical));
    return byParliament.get(canonical);
  };

  asArray(overview.zones).forEach((zone) => {
    const bucket = ensureBucket(zone.parlimen);
    zoneBackedParliaments.add(normalizeName(bucket.name));
    const active = number(zone.active) || number(zone.on) + number(zone.dim);
    bucket.total += number(zone.total);
    bucket.active += active;
    bucket.on += number(zone.on);
    bucket.dim += number(zone.dim);
    bucket.off += number(zone.off);
    bucket.offline += number(zone.offline);
    const critical = number(zone.critical) + number(zone.power_loss) + number(zone.power_cut);
    const lanternFault = number(
      zone.lantern_faults ?? zone.lantern_faulty ?? zone.lantern_fault ?? zone.faulty,
    );
    const nodeFault = number(zone.node_fault);
    const sensorFault = number(zone.sensor_fault);
    const blackout = number(zone.blackout);
    const supplyFault = number(zone.supply_fault);
    bucket.critical += critical;
    bucket.faulty += lanternFault;
    bucket.node_fault += nodeFault;
    bucket.sensor_fault += sensorFault;
    bucket.blackout += blackout;
    bucket.power_loss += supplyFault;
    bucket.issues += critical + lanternFault + nodeFault + sensorFault + blackout + supplyFault;
  });

  asArray(overview.points).forEach((point) => {
    const bucket = ensureBucket(getPointParliament(point));
    if (zoneBackedParliaments.has(normalizeName(bucket.name))) return;
    bucket.total += 1;
    const state = getPointState(point);
    if (bucket[state] !== undefined) bucket[state] += 1;
    else bucket.offline += 1;
    bucket.active = bucket.on + bucket.dim;
    bucket.issues =
      bucket.critical +
      bucket.faulty +
      bucket.node_fault +
      bucket.sensor_fault +
      bucket.blackout +
      bucket.power_loss;
  });

  asArray(dashboard.energy_by_parlimen || dashboard.parliament_stats).forEach((row) => {
    const bucket = ensureBucket(getRowParliament(row));
    bucket.total = Math.max(bucket.total, number(row.total));
    bucket.kwh = number(row.period_kwh ?? row.kwh);
    bucket.missing = number(row.missing_reports);
    if (bucket.issues === 0) {
      bucket.issues =
        number(row.critical) +
        number(row.lantern_faults ?? row.lantern_faulty ?? row.lantern_fault ?? row.faulty) +
        number(row.node_fault) +
        number(row.sensor_fault) +
        number(row.power_cut_events) +
        number(row.lantern_blackout);
    }
  });

  return [...byParliament.values()]
    .map((item) => ({
      ...item,
      health: item.total > 0 ? Math.round((item.active / item.total) * 100) : 0,
    }))
    .filter((item) => normalizeName(item.name) !== 'UNKNOWN' || item.total > 0)
    .sort((a, b) => {
      const ak = KL_PARLIAMENTS.includes(a.name) ? 0 : 1;
      const bk = KL_PARLIAMENTS.includes(b.name) ? 0 : 1;
      return ak - bk || a.name.localeCompare(b.name);
    });
};

export { buildParliamentOptions, getPointParliament, getPointState, summarizeLivePoints };
