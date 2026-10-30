/*
|--------------------------------------------------------------------------
| Lantern mark radius
|--------------------------------------------------------------------------
| The disc radius expressions the lantern point layers paint with. Pure zoom
| maths, kept out of LanternLayers because its failure modes are silent: a
| zoom expression nested one level down makes Mapbox drop the whole layer
| without an error, and a discontinuity in the curve is invisible in the
| numbers and obvious on screen.
|--------------------------------------------------------------------------
*/

import { LIVE_3D_LANTERN_MIN_ZOOM } from './mapConstants.js';

/*
 * A mark that shares its pole is drawn at a GROUND-LOCKED size.
 *
 * Marks on a shared pole sit a fixed 1.75m out from the pole centre, so
 * adjacent marks on a cross-arm are ~2.4m apart -- measured at 14.8px at zoom
 * 19.6, a distance that doubles with every zoom level. The normal radius
 * curves grow far slower, so at the zoom the 3D model appears the discs were
 * around four times wider than the gap they had to fit in (34.6px against
 * 14.8px): four lanterns on one pole rendered as two overlapping blobs, and
 * where a red FAULT disc lapped over a blue OFF core it read as one
 * mis-coloured lantern.
 *
 * The shared radius doubles per zoom level -- the same rate as the gap -- so
 * the mark keeps a fixed size in metres and neighbours hold their spacing at
 * every zoom. Anchors are set to roughly half the gap (a third for the core),
 * so marks read as separate without becoming pinpricks.
 *
 * CRITICAL: the zoom expression has to stay OUTERMOST. Mapbox rejects a zoom
 * expression nested inside another (`['case', ..., ['interpolate', ['zoom']…]]`),
 * addLayer then fails SILENTLY, and the layer never appears at all -- the same
 * failure mode as an undefined maxzoom. So the curve is built the other way
 * round: one interpolate over zoom whose every stop value is the data-driven
 * choice. Check getStyle().layers for the id after touching any of this.
 */
const SHARED_MARK_MIN_RADIUS = 1.2;
const SHARED_MARK_ANCHOR_ZOOM = 18;
const SHARED_MARK_TOP_ZOOM = 22;

/*
 * The ground-locked size is RAMPED IN, and the ramp is the whole reason this
 * module is tested.
 *
 * The two curves are legitimately far apart -- at zoom 18.5 the normal shadow
 * is ~8m across the ground where a shared mark has to fit inside a 2.4m arm
 * gap -- so a mark that switches from one to the other switches by ~8x. It
 * used to do that in a single frame, at the moment `shared_pole` appeared in
 * the data, which is the same moment the 3D model appears: the operator saw
 * an evenly spread glow collapse into a small dot with nothing in between,
 * reported as "not smooth transition ... suddenly becoming a small dot when
 * we able to visible the 3d lantern moment".
 *
 * So the change is spread over a zoom RANGE. The range starts at the zoom the
 * ground marks separate at (LIVE_3D_LANTERN_MIN_ZOOM - 0.35, MapView's own
 * hysteresis) and runs upwards, so BELOW it every lantern is drawn at the same
 * size as every other one -- which is the second thing that was reported:
 * "some shadows is super small, like just a dot, but others is evenly equal
 * ... follow the majority size for every lantern". A ramp placed below that
 * zoom is free of overlap (the marks are still coincident down there) but it
 * buys that by making a shared pole a pinprick among full discs for a zoom
 * level and a half, on the street views where uniformity is what an operator
 * reads coverage from.
 *
 * Running upwards instead, the marks come apart while they are still full
 * size -- one blob, exactly as below -- and shrink onto their own heads as the
 * gap between them widens. The end of the ramp is set where the original
 * measurement was taken (zoom 19.6, arms 14.8px apart): from there on a mark
 * is about half the gap and neighbours on one pole are cleanly separate. The
 * cost is the stretch below it, where two marks on one pole overlap as they
 * did before any of this -- an operator wanting to click one of them
 * individually zooms in, which is where the 3D model tells them apart anyway.
 *
 * It only works because `shared_pole` is set at every zoom the points are
 * drawn at (isSharedPoleMark in MapView, from coincident coordinates rather
 * than from the 3D structures, which exist only at close zoom). While the
 * flag itself appeared at a threshold, no ramp could help: the value jumped
 * because the BRANCH changed, not because the curve did -- and the structure
 * threshold commits after a gesture settles, so that jump could land anywhere.
 */
export const SHARED_MARK_RAMP_START_ZOOM = LIVE_3D_LANTERN_MIN_ZOOM - 0.35;
export const SHARED_MARK_RAMP_END_ZOOM = 19.6;

// Extra stops so both curves stay accurate once their values are merged, and
// so the ramp is sampled at both ends and in the middle.
const SHARED_MARK_RAMP_STOPS = 6;
const SHARED_MARK_EXTRA_STOPS = [
  ...Array.from(
    { length: SHARED_MARK_RAMP_STOPS + 1 },
    (_, step) =>
      SHARED_MARK_RAMP_START_ZOOM +
      (SHARED_MARK_RAMP_END_ZOOM - SHARED_MARK_RAMP_START_ZOOM) * (step / SHARED_MARK_RAMP_STOPS),
  ),
  19,
  20,
  21,
  22,
];

export const sharedMarkRadiusAt = (anchor, zoom) => {
  const clamped = Math.min(Math.max(zoom, SHARED_MARK_ANCHOR_ZOOM), SHARED_MARK_TOP_ZOOM);
  return Math.max(SHARED_MARK_MIN_RADIUS, anchor * 2 ** (clamped - SHARED_MARK_ANCHOR_ZOOM));
};

// 0 below the ramp (the mark is drawn exactly as a lone mark is), 1 from the
// zoom the marks separate onwards (fully ground-locked).
export const sharedMarkRampAt = (zoom) => {
  if (!(zoom > SHARED_MARK_RAMP_START_ZOOM)) return 0;
  if (zoom >= SHARED_MARK_RAMP_END_ZOOM) return 1;
  return (
    (zoom - SHARED_MARK_RAMP_START_ZOOM) / (SHARED_MARK_RAMP_END_ZOOM - SHARED_MARK_RAMP_START_ZOOM)
  );
};

// Evaluate ['interpolate', ['exponential', b] | ['linear'], ['zoom'], z, v, …]
// so an inserted stop lands exactly on the existing curve.
export const evaluateZoomCurve = (curve, zoom) => {
  if (typeof curve === 'number') return curve;
  const base = curve[1][0] === 'exponential' ? curve[1][1] : 1;
  const stops = [];
  for (let index = 3; index < curve.length; index += 2) {
    stops.push([curve[index], curve[index + 1]]);
  }
  if (zoom <= stops[0][0]) return stops[0][1];
  if (zoom >= stops[stops.length - 1][0]) return stops[stops.length - 1][1];
  for (let index = 0; index < stops.length - 1; index += 1) {
    const [z0, v0] = stops[index];
    const [z1, v1] = stops[index + 1];
    if (zoom < z0 || zoom > z1) continue;
    const t =
      base === 1 ? (zoom - z0) / (z1 - z0) : (base ** (zoom - z0) - 1) / (base ** (z1 - z0) - 1);
    return v0 + t * (v1 - v0);
  }
  return stops[stops.length - 1][1];
};

/*
 * `shared_pole` is set per feature by buildLanternPointsGeoJson, from the
 * WeakSet MapView's isSharedPoleMark reads. `statusFactors` folds the ON/OFF
 * scaling in here rather than through statusShadowScale, which cannot walk a
 * stop whose value is already an expression.
 *
 * The shared branch ends up status-neutral in radius -- the ON glow's extra
 * reach is the very thing that makes neighbouring marks merge -- but it gets
 * there gradually: while the ramp is still running the mark is mostly a normal
 * disc and keeps most of its glow, which is what keeps the handover invisible.
 * Colour and opacity always vary by status, so a lit lantern on a shared pole
 * still reads as lit at every zoom.
 */
export const sharedAwareRadius = (normalCurve, sharedAnchor, statusFactors = null) => {
  const zooms = new Set(SHARED_MARK_EXTRA_STOPS);
  for (let index = 3; index < normalCurve.length; index += 2) zooms.add(normalCurve[index]);

  const expression = ['interpolate', normalCurve[1], ['zoom']];
  [...zooms]
    .sort((a, b) => a - b)
    .forEach((zoom) => {
      const normal = evaluateZoomCurve(normalCurve, zoom);
      const grounded = sharedMarkRadiusAt(sharedAnchor, zoom);
      const ramp = sharedMarkRampAt(zoom);
      const { on = 1, off = 1 } = statusFactors || {};
      /*
       * Both branches are plain numbers by the time they reach the expression,
       * so the ONE zoom interpolate stays outermost -- see the note above.
       *
       * The ramp is GEOMETRIC, not linear. The two ends are ~10x apart, and a
       * linear blend spends most of the range near the top and then drops the
       * remaining difference in the last fraction of a zoom level -- which is
       * the snap again, just narrower (measured: 1.24x between z18.10 and
       * z18.15, against 1.08x here). Interpolating the RATIO gives the same
       * proportional change per zoom level all the way down, which is what
       * reads as one continuous movement while the camera descends.
       */
      const sharedAt = (factor) => {
        const from = normal * factor;
        if (!(from > 0) || !(grounded > 0)) return grounded;
        return from * (grounded / from) ** ramp;
      };
      const byStatus = (pick) =>
        on === 1 && off === 1
          ? pick(1)
          : ['match', ['get', 'status'], 'ON', pick(on), 'OFF', pick(off), pick(1)];
      expression.push(zoom, [
        'case',
        ['boolean', ['get', 'shared_pole'], false],
        byStatus(sharedAt),
        byStatus((factor) => normal * factor),
      ]);
    });
  return expression;
};
