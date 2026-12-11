/*
 * Structural sharing, row by row, for the big polled collections that TanStack
 * is told not to deep-compare (`structuralSharing: false` there avoids its
 * walk over the whole response tree).
 *
 * Without any sharing every poll would hand the map new objects for every row,
 * and the map treats a new object as a changed lantern. The latest-heartbeats
 * poll is 2,414 rows keyed by node, of which 2,412 were identical to the poll
 * before; each one still re-merged 2,283 of Seputeh's lanterns, re-classified
 * them and re-uploaded the lantern layer -- a 76 ms block (measured
 * 2026-10-12). Comparing row by row costs a few milliseconds and keeps the
 * unchanged rows as the objects already held, so only the lanterns that
 * reported are touched, and a poll that changed nothing changes nothing.
 *
 * Use as `structuralSharing: shareUnchangedRows`. TanStack also runs it for
 * setQueryData, where the realtime patches already keep unchanged rows, so
 * those compare by reference.
 */

const hasOwn = Object.prototype.hasOwnProperty;

// Equal JSON content: primitives, arrays and plain objects.
export const sameJsonValue = (a, b) => {
  if (a === b) return true;
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false;
  if (Array.isArray(a) !== Array.isArray(b)) return false;
  const keys = Object.keys(a);
  if (keys.length !== Object.keys(b).length) return false;
  for (let index = 0; index < keys.length; index += 1) {
    const key = keys[index];
    if (!hasOwn.call(b, key) || !sameJsonValue(a[key], b[key])) return false;
  }
  return true;
};

/**
 * @param previous the data held now
 * @param next the data arriving: an array of rows, or an object of rows keyed
 *   by id. Rows equal to the ones held are swapped for them in place (`next`
 *   is a fresh response or patch, owned by nobody else yet).
 * @returns `previous` when every row is unchanged, else `next`.
 */
export const shareUnchangedRows = (previous, next) => {
  if (previous === next) return next;
  if (!previous || !next || typeof previous !== 'object' || typeof next !== 'object') return next;
  if (Array.isArray(previous) !== Array.isArray(next)) return next;

  const keys = Array.isArray(next) ? null : Object.keys(next);
  const size = keys ? keys.length : next.length;
  const previousSize = keys ? Object.keys(previous).length : previous.length;
  let kept = 0;
  for (let index = 0; index < size; index += 1) {
    const key = keys ? keys[index] : index;
    if (keys && !hasOwn.call(previous, key)) continue;
    const held = previous[key];
    if (held !== next[key] && !sameJsonValue(held, next[key])) continue;
    next[key] = held;
    kept += 1;
  }
  return kept === size && size === previousSize ? previous : next;
};
