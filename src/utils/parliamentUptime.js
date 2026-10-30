/*
|--------------------------------------------------------------------------
| Parliament uptime rows
|--------------------------------------------------------------------------
| Two jobs, both of which exist because of how the night-operation report
| actually arrives:
|
| 1. The backend splits at least one parliament across two name spellings --
|    verified in a live response, which returned both "Seputeh" (44 lanterns)
|    and "Parlimen Seputeh" (4,617), so 12 rows for 11 parliaments. They are
|    canonicalised and merged, weighted by each row's share of the possible
|    minutes rather than averaged, or the 44-lantern fragment would drag a
|    whole parliament's figure down as hard as the 4,617-lantern row.
|
| 2. The percentage has to be recomputed after merging, which needs the
|    denominator -- the minutes a lantern could have been operational for.
|    That comes from the report's own window; see getPossibleMinutesPerLantern.
|--------------------------------------------------------------------------
*/

const asNumber = (value) => {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
};

const canonicalizeParliamentName = (value = '') =>
  String(value || '')
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^PARLIMEN\s+/i, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase();

const displayParliamentName = (canonicalName) => {
  if (!canonicalName || canonicalName === 'UNKNOWN') return 'Unknown';
  const title = canonicalName
    .toLowerCase()
    .replace(/\b\w/g, (character) => character.toUpperCase());
  return `Parlimen ${title}`;
};

// The report's own window, in minutes, or the 12-hour night it has always
// been when the response does not carry one.
//
// This used to be the literal 720. That happened to match -- a live response's
// window is 11:00Z to 23:00Z, exactly 12 hours -- but a hard-coded denominator
// and a backend-computed numerator are two halves of one division that can
// drift apart silently. If the reporting window is ever widened (the historical
// map's operational day was just moved to a 24-hour 18:00-to-18:00 span), every
// percentage here would be wrong by that factor with nothing to signal it.
export const DEFAULT_NIGHT_WINDOW_MINUTES = 720;

export const getPossibleMinutesPerLantern = (window = null) => {
  const from = Date.parse(window?.from ?? window?.start ?? '');
  const to = Date.parse(window?.to ?? window?.end ?? '');
  if (!Number.isFinite(from) || !Number.isFinite(to) || to <= from) {
    return DEFAULT_NIGHT_WINDOW_MINUTES;
  }
  return Math.round((to - from) / 60000);
};

/*
| Whether the backend is sending the evidence-based fields.
|
| The API and this frontend deploy separately, so this must not assume the new
| shape: until the API image carrying `lit_uptime_pct` is rolled out, the old
| aliased figures are all there is and the views fall back to them.
|
| `lit_uptime_pct` is deliberately NULL for a parliament with no heartbeats at
| all, so presence is tested with `in`, not truthiness -- otherwise a fleet
| where the first row happens to be silent would look like an old backend.
*/
export const hasEvidenceBasedUptime = (rows = []) =>
  rows.some((row) => row && typeof row === 'object' && 'lit_uptime_pct' in row);

/*
| Whether the backend is reporting one figure under two names.
|
| In a live response, `operational_uptime_pct` was identical to
| `reporting_availability_pct` in 12 of 12 parliament rows and 250 of 250 jalan
| rows, and the summary's `uptime_pct` (63.7) was identical to its
| `heartbeat_reporting_rate_pct`. So what is labelled operational uptime is
| currently heartbeat reporting rate: `issue_minutes` is accumulated from time
| a lantern did not REPORT, not from time it was not lit.
|
| That distinction decides what the chart can honestly claim, so it is detected
| rather than assumed. When the backend starts computing a real lit-time
| figure the two will diverge, and the labels follow automatically instead of
| needing to be found and changed.
*/
export const isUptimeAliasedToReporting = (rows = []) => {
  const comparable = rows.filter(
    (row) =>
      Number.isFinite(Number(row?.operational_uptime_pct)) &&
      Number.isFinite(Number(row?.reporting_availability_pct)),
  );
  if (comparable.length < 2) return false;
  return comparable.every(
    (row) => Number(row.operational_uptime_pct) === Number(row.reporting_availability_pct),
  );
};

export function combineParliamentUptimeRows(rows = [], window = null) {
  const minutesPerLantern = getPossibleMinutesPerLantern(window);
  const combined = new Map();

  rows.forEach((row = {}) => {
    const rawName = row.name || row.parlimen || row.parliament || 'Unknown';
    const key = canonicalizeParliamentName(rawName) || 'UNKNOWN';
    const lanterns = Math.max(0, asNumber(row.total_lanterns));
    const possibleMinutes = lanterns * minutesPerLantern;
    const issueMinutesValue = Number(row.issue_minutes);
    const uptime = asNumber(row.operational_uptime_pct);
    const reporting = asNumber(row.reporting_availability_pct);
    const issueMinutes = Number.isFinite(issueMinutesValue)
      ? Math.max(0, issueMinutesValue)
      : Math.max(0, possibleMinutes * (1 - uptime / 100));
    // Evidence-based fields. The API sends percentages, so the underlying
    // minutes are reconstructed before merging -- two name fragments of one
    // parliament must combine by weight, not by averaging two percentages.
    const coveragePct = Number(row.observation_coverage_pct);
    const litPct = Number(row.lit_uptime_pct);
    const observedMinutes = Number.isFinite(coveragePct)
      ? possibleMinutes * (coveragePct / 100)
      : 0;
    const litMinutes = Number.isFinite(litPct) ? observedMinutes * (litPct / 100) : 0;
    // Only rows that actually carry evidence contribute to the lit ratio, so a
    // fully silent fragment cannot dilute a reporting one towards zero.
    const hasEvidence = Number.isFinite(litPct);

    const current = combined.get(key) || {
      ...row,
      name: displayParliamentName(key),
      total_lanterns: 0,
      issue_minutes: 0,
      observed_lanterns: 0,
      heartbeat_count: 0,
      _possible_minutes: 0,
      _reporting_minutes: 0,
      _observed_minutes: 0,
      _lit_minutes: 0,
      _evidence_minutes: 0,
    };

    current.total_lanterns += lanterns;
    current.issue_minutes += issueMinutes;
    current.observed_lanterns += Math.max(0, asNumber(row.observed_lanterns));
    current.heartbeat_count += Math.max(0, asNumber(row.heartbeat_count));
    current._possible_minutes += possibleMinutes;
    current._reporting_minutes += possibleMinutes * (reporting / 100);
    current._observed_minutes += observedMinutes;
    if (hasEvidence) {
      current._lit_minutes += litMinutes;
      current._evidence_minutes += observedMinutes;
    }
    combined.set(key, current);
  });

  return Array.from(combined.values()).map((row) => {
    const possibleMinutes = row._possible_minutes;
    const operationalMinutes = Math.max(0, possibleMinutes - row.issue_minutes);
    const result = {
      ...row,
      operational_uptime_pct:
        possibleMinutes > 0 ? Number(((operationalMinutes / possibleMinutes) * 100).toFixed(1)) : 0,
      reporting_availability_pct:
        possibleMinutes > 0
          ? Number(((row._reporting_minutes / possibleMinutes) * 100).toFixed(1))
          : 0,
      // null, never 0, with no evidence: 0 renders as "every lantern dark",
      // which is the misreading this whole metric exists to prevent.
      lit_uptime_pct:
        row._evidence_minutes > 0
          ? Number(((row._lit_minutes / row._evidence_minutes) * 100).toFixed(1))
          : null,
      observation_coverage_pct:
        possibleMinutes > 0
          ? Number(((row._observed_minutes / possibleMinutes) * 100).toFixed(1))
          : 0,
      silent_lantern_pct:
        row.total_lanterns > 0
          ? Number(
              (((row.total_lanterns - row.observed_lanterns) / row.total_lanterns) * 100).toFixed(
                1,
              ),
            )
          : 0,
    };
    delete result._possible_minutes;
    delete result._reporting_minutes;
    delete result._observed_minutes;
    delete result._lit_minutes;
    delete result._evidence_minutes;
    return result;
  });
}

/*
|--------------------------------------------------------------------------
| Night outcome per parliament
|--------------------------------------------------------------------------
| The question the coverage/lit-rate measures above cannot answer: of this
| parliament's lanterns, how many came through last night with nothing wrong?
|
| Those measures are all time-weighted, and two of them are the same number:
| in a live response `operational_uptime_pct`, `reporting_availability_pct`
| and `observation_coverage_pct` were identical in every parliament row. The
| lit rate then sits between 99% and 100% everywhere, because it is measured
| only over the fraction of the night telemetry actually covered. So nothing
| on that panel counts LANTERNS, and an operator asking "how much of this area
| was fine last night" had no figure to read.
|
| This counts them, one bucket per lantern, from the rule engine's own verdict
| for the night (`worst_state`) -- the worst state it reached, so a lantern
| that failed at 02:00 cannot be counted healthy because it recovered. The
| buckets are exhaustive and mutually exclusive, so they always sum to the
| parliament's lantern count and can be drawn as one 100% bar.
|
| Deliberately NOT folded in: `turn_on_status`. 14,139 lanterns were `late_on`
| last night against 8,721 `on_time`, and with telemetry covering ~14% of the
| night that is mostly an artefact of when a heartbeat happened to land, not
| 37% of the city switching on late. Treating it as a fault would make this
| number as misleading as the ones it replaces.
*/
const NIGHT_OUTCOME_BY_WORST_STATE = Object.freeze({
  normal: 'healthy',
  warning: 'warning',
  no_data: 'silent',
  lantern_fault: 'faulted',
  supply_fault: 'faulted',
  sensor_fault: 'faulted',
  critical: 'faulted',
});

// Order is the drawing order of the stacked bar, best outcome first.
export const NIGHT_OUTCOME_BUCKETS = Object.freeze([
  'healthy',
  'warning',
  'faulted',
  'silent',
  // Any worst_state the engine adds that is not mapped above. Kept as its own
  // bucket rather than swept into `faulted`, so a new state shows up as
  // something unclassified instead of silently inflating the fault count.
  'other',
]);

// Faults the engine files that the map above did not name: the controller's
// own faults and the area power cuts are faults too.
const MORE_FAULTED_STATES = new Set([
  'node_fault',
  'day_burner',
  'asset_fault',
  'blackout',
  'power_cut',
]);
const INCIDENT_SITE_CONDITIONS = new Set(['GROUP_POWER_LOSS', 'POWER_LOSS', 'OVER_VOLTAGE']);
const CHECK_SITE_CONDITIONS = new Set(['UNDER_VOLTAGE', 'LATE_POWER_ON']);

/*
 * One lantern's bucket. A row the API has classified the way the live map
 * classifies (nightStateDimensions: operating_state, device_fault,
 * site_condition, lifecycle) is bucketed by that verdict: Faulty is a device
 * fault or a site issue the live map lists as an incident; Needs checking is
 * low voltage or power that came late; No signal is no reading all night.
 * Otherwise the night's worst state decides. Takes a row, or a bare
 * worst_state.
 */
export const getNightOutcomeBucket = (lanternOrState) => {
  const row = lanternOrState && typeof lanternOrState === 'object' ? lanternOrState : null;
  const worstState = String(row ? row.worst_state : lanternOrState || '')
    .trim()
    .toLowerCase();
  if (row?.operating_state) {
    if (row.lifecycle) return 'other';
    if (row.device_fault || INCIDENT_SITE_CONDITIONS.has(row.site_condition)) return 'faulted';
    if (CHECK_SITE_CONDITIONS.has(row.site_condition)) return 'warning';
    if (row.operating_state === 'UNKNOWN') return 'silent';
    return worstState === 'normal' ? 'healthy' : 'other';
  }
  if (MORE_FAULTED_STATES.has(worstState)) return 'faulted';
  return NIGHT_OUTCOME_BY_WORST_STATE[worstState] || 'other';
};

const emptyOutcomeCounts = () =>
  NIGHT_OUTCOME_BUCKETS.reduce((counts, bucket) => ({ ...counts, [bucket]: 0 }), {});

const withOutcomeShares = (row) => {
  const total = row.total;
  const share = (count) => (total > 0 ? Number(((count / total) * 100).toFixed(1)) : 0);
  return {
    ...row,
    healthyPct: share(row.healthy),
    warningPct: share(row.warning),
    faultedPct: share(row.faulted),
    silentPct: share(row.silent),
    otherPct: share(row.other),
  };
};

/**
 * @param {Array} lanterns per-lantern night rows (turn_on_analysis.lanterns)
 * @returns {{rows: Array, fleet: Object}} rows worst-first by healthy share
 */
export function buildParliamentNightOutcomes(lanterns = []) {
  const byParliament = new Map();
  const fleet = { name: 'All Kuala Lumpur', total: 0, ...emptyOutcomeCounts() };

  (Array.isArray(lanterns) ? lanterns : []).forEach((lantern) => {
    if (!lantern || typeof lantern !== 'object') return;
    // Same canonicalisation as the uptime rows: the backend splits at least
    // one parliament across two spellings ("Seputeh" 44 / "Parlimen Seputeh"
    // 4,623), and counting them apart would report a 44-lantern fragment as
    // its own area.
    const key =
      canonicalizeParliamentName(lantern.parlimen || lantern.parliament || lantern.name) ||
      'UNKNOWN';
    const bucket = getNightOutcomeBucket(lantern);

    const current = byParliament.get(key) || {
      key,
      name: displayParliamentName(key),
      total: 0,
      ...emptyOutcomeCounts(),
    };
    current.total += 1;
    current[bucket] += 1;
    byParliament.set(key, current);

    fleet.total += 1;
    fleet[bucket] += 1;
  });

  const rows = Array.from(byParliament.values())
    .map(withOutcomeShares)
    .sort((a, b) => a.healthyPct - b.healthyPct || b.total - a.total);

  return { rows, fleet: withOutcomeShares(fleet) };
}

/*
|--------------------------------------------------------------------------
| Night outcome per road group
|--------------------------------------------------------------------------
| Parliament is too coarse to act on -- nobody is dispatched to "Titiwangsa".
| The report carries a `group_id` per lantern (1,677 of them last night),
| which is the road group a crew is actually sent to, so the same night
| verdict is counted at that level too.
|
| Two lists come out of it, because they are two different jobs:
|
| 1. Road groups with the most FAULTY lanterns. Ranked by the count of broken
|    lamps, deliberately not by a percentage: the percentage charts this
|    replaced put roads with a single heartbeat at the top (FOSS: 1 heartbeat
|    from 11 lanterns, "0.1% coverage"), which is sparse telemetry, not a
|    maintenance target.
|
| 2. Road groups where EVERY lantern went silent. 379 such groups last night,
|    covering 6,576 lanterns. A road where all 110 lamps go quiet at once is
|    almost never 110 lamp failures -- it is one feeder, one comms path or one
|    gateway, so it is one job to investigate rather than 110. Spread across
|    11 parliament bars that signal is invisible.
|
| The gateway is NOT attributed here: `otbr_id` is null on exactly these rows,
| so the shared cause has to be confirmed against the device inventory. The
| clustering is the finding; naming the cause would be a guess.
*/
const MIN_GROUP_FOR_SHARED_CAUSE = 5;

export function buildRoadNightOutcomes(lanterns = [], { limit = 10 } = {}) {
  const groups = new Map();

  (Array.isArray(lanterns) ? lanterns : []).forEach((lantern) => {
    if (!lantern || typeof lantern !== 'object') return;
    const key = String(lantern.group_id || '').trim() || 'Unknown';
    const current = groups.get(key) || {
      key,
      name: key,
      parliament: lantern.parlimen || lantern.parliament || null,
      total: 0,
      ...emptyOutcomeCounts(),
    };
    current.total += 1;
    current[getNightOutcomeBucket(lantern)] += 1;
    groups.set(key, current);
  });

  const all = Array.from(groups.values());

  return {
    groupCount: all.length,
    faulty: all
      .filter((group) => group.faulted > 0)
      .sort((a, b) => b.faulted - a.faulted || b.total - a.total)
      .slice(0, limit),
    faultyTotal: all.reduce((sum, group) => sum + group.faulted, 0),
    // Only groups big enough that "all of them" means something: a 1-lantern
    // group being silent is just a silent lantern.
    silent: all
      .filter((group) => group.total >= MIN_GROUP_FOR_SHARED_CAUSE && group.silent === group.total)
      .sort((a, b) => b.total - a.total)
      .slice(0, limit),
    silentGroupCount: all.filter(
      (group) => group.total >= MIN_GROUP_FOR_SHARED_CAUSE && group.silent === group.total,
    ).length,
    silentLanternCount: all
      .filter((group) => group.total >= MIN_GROUP_FOR_SHARED_CAUSE && group.silent === group.total)
      .reduce((sum, group) => sum + group.total, 0),
  };
}
