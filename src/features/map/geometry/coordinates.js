/*
|--------------------------------------------------------------------------
| Local planar geometry for map rendering
|--------------------------------------------------------------------------
| Lantern furniture (poles, arms, heads) is drawn at 0.25-2 metre scale, so the
| map converts between metres and degrees on a flat local approximation rather
| than paying for true geodesics. 111320 is the length in metres of one degree
| of latitude; longitude is scaled by cos(latitude) at the point of interest.
|
| These functions were previously duplicated between MapView.jsx and
| Lanterns.jsx. The copies agreed, but nothing enforced that -- and a divergence
| would have drawn the same pole differently on two screens.
|--------------------------------------------------------------------------
*/

/** Metres per degree of latitude; also the equatorial value for longitude. */
export const METERS_PER_DEGREE = 111320;

const toRadians = (degrees) => (degrees * Math.PI) / 180;

/**
 * Planar distance in metres between two [lng, lat] pairs.
 * Accurate enough at city scale; not a geodesic.
 */
export const distanceMeters = ([lngA, latA], [lngB, latB]) => {
  const avgLat = ((latA + latB) / 2) * (Math.PI / 180);
  const dx = (lngB - lngA) * METERS_PER_DEGREE * Math.cos(avgLat);
  const dy = (latB - latA) * METERS_PER_DEGREE;
  return Math.hypot(dx, dy);
};

/** Offset an [lng, lat] origin by a local metre delta. */
export const metersToLngLat = ([lng, lat], dxMeters = 0, dyMeters = 0) => {
  const latOffset = dyMeters / METERS_PER_DEGREE;
  const lngOffset = dxMeters / (METERS_PER_DEGREE * Math.cos((lat * Math.PI) / 180));
  return [lng + lngOffset, lat + latOffset];
};

/** Offset an origin by a distance along a compass bearing (0 = north). */
export const metersToLngLatByBearing = (center, distanceMetersValue = 0, bearingDeg = 90) => {
  const angle = toRadians(bearingDeg);
  return metersToLngLat(
    center,
    Math.sin(angle) * distanceMetersValue,
    Math.cos(angle) * distanceMetersValue,
  );
};

/** Polygon ring approximating a circle of `radiusMeters` around `center`. */
export const circlePolygonMeters = (center, radiusMeters = 0.25, points = 12) => {
  const coords = [];

  for (let i = 0; i <= points; i += 1) {
    const angle = (i / points) * Math.PI * 2;
    const dx = Math.cos(angle) * radiusMeters;
    const dy = Math.sin(angle) * radiusMeters;
    coords.push(metersToLngLat(center, dx, dy));
  }

  return [coords];
};

/** Polygon ring for a rectangle centred on `center` and rotated to `bearingDeg`. */
export const rectanglePolygonMeters = (
  center,
  lengthMeters = 1,
  widthMeters = 0.25,
  bearingDeg = 90,
) => {
  const angle = toRadians(bearingDeg);
  const ux = Math.sin(angle);
  const uy = Math.cos(angle);
  const vx = Math.sin(angle + Math.PI / 2);
  const vy = Math.cos(angle + Math.PI / 2);

  const halfLength = lengthMeters / 2;
  const halfWidth = widthMeters / 2;

  const corners = [
    [-halfLength, -halfWidth],
    [halfLength, -halfWidth],
    [halfLength, halfWidth],
    [-halfLength, halfWidth],
    [-halfLength, -halfWidth],
  ];

  return [
    corners.map(([l, w]) => {
      const dx = ux * l + vx * w;
      const dy = uy * l + vy * w;
      return metersToLngLat(center, dx, dy);
    }),
  ];
};

/** Wrap any bearing into [0, 360). */
export const normalizeBearing = (bearing) => ((bearing % 360) + 360) % 360;

/**
 * Compass bearing of a local metre vector. Returns `fallback` below 1mm, where
 * the direction is numerically meaningless.
 */
export const getBearingFromMeters = (dxMeters = 0, dyMeters = 0, fallback = 90) => {
  if (Math.hypot(dxMeters, dyMeters) < 0.001) return fallback;
  return normalizeBearing((Math.atan2(dxMeters, dyMeters) * 180) / Math.PI);
};

/** Express an [lng, lat] point as local metres relative to an origin. */
export const getLocalMetersFrom = ([originLng, originLat], [lng, lat]) => {
  const avgLat = ((originLat + lat) / 2) * (Math.PI / 180);
  return [
    (lng - originLng) * METERS_PER_DEGREE * Math.cos(avgLat),
    (lat - originLat) * METERS_PER_DEGREE,
  ];
};
