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

const canonicalizeParliamentName = (value = '') => String(value || '')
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
  const comparable = rows.filter((row) => (
    Number.isFinite(Number(row?.operational_uptime_pct))
    && Number.isFinite(Number(row?.reporting_availability_pct))
  ));
  if (comparable.length < 2) return false;
  return comparable.every((row) => (
    Number(row.operational_uptime_pct) === Number(row.reporting_availability_pct)
  ));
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
      : Math.max(0, possibleMinutes * (1 - (uptime / 100)));
    const current = combined.get(key) || {
      ...row,
      name: displayParliamentName(key),
      total_lanterns: 0,
      issue_minutes: 0,
      _possible_minutes: 0,
      _reporting_minutes: 0,
    };

    current.total_lanterns += lanterns;
    current.issue_minutes += issueMinutes;
    current._possible_minutes += possibleMinutes;
    current._reporting_minutes += possibleMinutes * (reporting / 100);
    combined.set(key, current);
  });

  return Array.from(combined.values()).map((row) => {
    const possibleMinutes = row._possible_minutes;
    const operationalMinutes = Math.max(0, possibleMinutes - row.issue_minutes);
    const result = {
      ...row,
      operational_uptime_pct: possibleMinutes > 0
        ? Number(((operationalMinutes / possibleMinutes) * 100).toFixed(1))
        : 0,
      reporting_availability_pct: possibleMinutes > 0
        ? Number(((row._reporting_minutes / possibleMinutes) * 100).toFixed(1))
        : 0,
    };
    delete result._possible_minutes;
    delete result._reporting_minutes;
    return result;
  });
}
