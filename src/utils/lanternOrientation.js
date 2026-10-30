export const LANTERN_ORIENTATION_STORAGE_KEY = 'lantern-visual-rotation-v1';
export const LANTERN_ORIENTATION_EVENT = 'lantern:orientation-change';

export const normalizeLanternBearing = (value) => {
  const bearing = Number(value);
  if (!Number.isFinite(bearing)) return 0;
  return ((bearing % 360) + 360) % 360;
};

export const getLanternOrientationKey = (lantern = {}) =>
  String(
    lantern.lantern_id || lantern.lanternId || lantern.node_id || lantern.eui64 || lantern.id || '',
  ).trim();

export const getLanternCoordinates = (lantern = {}) => {
  const latitude = Number(
    lantern.display_lat ??
      lantern.location_lat ??
      lantern.latitude ??
      lantern.lat ??
      lantern.gps_latitude ??
      lantern.gps_lat ??
      lantern.location?.lat ??
      lantern.gps?.lat,
  );
  const longitude = Number(
    lantern.display_lon ??
      lantern.location_lon ??
      lantern.location_lng ??
      lantern.longitude ??
      lantern.lng ??
      lantern.lon ??
      lantern.gps_longitude ??
      lantern.gps_lng ??
      lantern.location?.lng ??
      lantern.location?.lon ??
      lantern.gps?.lng,
  );

  if (
    !Number.isFinite(latitude) ||
    !Number.isFinite(longitude) ||
    latitude === 0 ||
    longitude === 0
  ) {
    return null;
  }

  return { latitude, longitude };
};

export const normalizeStoredLanternBearings = (value = {}) =>
  Object.fromEntries(
    Object.entries(value || {})
      .filter(([key, bearing]) => key && Number.isFinite(Number(bearing)))
      .map(([key, bearing]) => [key, normalizeLanternBearing(bearing)]),
  );

export const loadLanternBearings = () => {
  if (typeof window === 'undefined') return {};
  try {
    return normalizeStoredLanternBearings(
      JSON.parse(window.localStorage.getItem(LANTERN_ORIENTATION_STORAGE_KEY) || '{}'),
    );
  } catch {
    return {};
  }
};

export const saveLanternBearing = (lantern, bearing) => {
  const key = getLanternOrientationKey(lantern);
  if (!key || typeof window === 'undefined') return null;

  const normalizedBearing = normalizeLanternBearing(bearing);
  const bearings = {
    ...loadLanternBearings(),
    [key]: normalizedBearing,
  };
  window.localStorage.setItem(LANTERN_ORIENTATION_STORAGE_KEY, JSON.stringify(bearings));
  window.dispatchEvent(
    new CustomEvent(LANTERN_ORIENTATION_EVENT, {
      detail: { key, bearing: normalizedBearing, bearings },
    }),
  );
  return normalizedBearing;
};

export const clearLanternBearing = (lantern) => {
  const key = getLanternOrientationKey(lantern);
  if (!key || typeof window === 'undefined') return;

  const bearings = loadLanternBearings();
  delete bearings[key];
  window.localStorage.setItem(LANTERN_ORIENTATION_STORAGE_KEY, JSON.stringify(bearings));
  window.dispatchEvent(
    new CustomEvent(LANTERN_ORIENTATION_EVENT, {
      detail: { key, bearing: null, bearings },
    }),
  );
};
