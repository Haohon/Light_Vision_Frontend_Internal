/*
 * The Incidents map's click steps, the pure part (useIncidentMapSteps holds the
 * rest): the box an area's view frames, and where a right click leads.
 */

/** [[w, s], [e, n]] around both boxes, either of which may be missing. */
export const unionBounds = (a, b) => {
  if (!a) return b || null;
  if (!b) return a;
  return [
    [Math.min(a[0][0], b[0][0]), Math.min(a[0][1], b[0][1])],
    [Math.max(a[1][0], b[1][0]), Math.max(a[1][1], b[1][1])],
  ];
};

/** One step back from where the operator is; what it leads to. */
export const incidentStepBack = ({ area, deeper, stillFlying }) =>
  area && deeper && !stillFlying ? 'area' : 'city';
