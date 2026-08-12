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

export function combineParliamentUptimeRows(rows = []) {
  const combined = new Map();

  rows.forEach((row = {}) => {
    const rawName = row.name || row.parlimen || row.parliament || 'Unknown';
    const key = canonicalizeParliamentName(rawName) || 'UNKNOWN';
    const lanterns = Math.max(0, asNumber(row.total_lanterns));
    const possibleMinutes = lanterns * 720;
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
