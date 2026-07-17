export function getErrorMessage(error) {
  const body = error?.body;
  if (typeof body === 'string') return body;
  if (body?.error) return body.error;
  if (body?.issues?.[0]?.message) return body.issues[0].message;
  return error?.message || 'Unexpected error';
}

export function formatSimulationDate(value) {
  if (!value) return '—';
  return new Intl.DateTimeFormat('en-MY', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(new Date(value));
}

export async function fetchJsonAsset(path) {
  const baseUrl = (import.meta.env.BASE_URL || '/').replace(/\/$/, '');
  const response = await fetch(`${baseUrl}${path}`);
  if (!response.ok) {
    throw new Error(`Unable to load map boundaries (HTTP ${response.status})`);
  }

  const contentType = response.headers.get('content-type') || '';
  if (!contentType.includes('application/json') && !contentType.includes('geo+json')) {
    throw new Error('The map boundary URL returned HTML instead of GeoJSON');
  }

  return response.json();
}

export function getStatusTotal(counts) {
  return Object.values(counts).reduce((sum, value) => sum + (Number(value) || 0), 0);
}

export function normalizeLanternsPerGroup(value) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return 1;
  return Math.max(1, Math.min(5000, Math.floor(parsed)));
}

export function buildSimulationPayload({
  counts,
  historyDays,
  lanternsPerGroup,
  name,
  selectedFeature,
  selectedParliament,
  spacingMeters,
}) {
  const normalizedLanternsPerGroup = normalizeLanternsPerGroup(lanternsPerGroup);
  const normalizedCount = getStatusTotal(counts);

  return {
    name: name.trim(),
    parliament: selectedParliament,
    geometry: selectedFeature?.geometry,
    count: normalizedCount,
    total_lanterns: normalizedCount,
    status_counts: Object.fromEntries(
      Object.entries(counts).map(([key, value]) => [key, Number(value) || 0])
    ),
    history_days: Number(historyDays),
    spacing_meters: Number(spacingMeters),
    group_size: normalizedLanternsPerGroup,
    groupSize: normalizedLanternsPerGroup,
    max_group_size: normalizedLanternsPerGroup,
    max_lanterns_per_group: normalizedLanternsPerGroup,
    lanterns_per_group: normalizedLanternsPerGroup,
    lanternsPerGroup: normalizedLanternsPerGroup,
  };
}
