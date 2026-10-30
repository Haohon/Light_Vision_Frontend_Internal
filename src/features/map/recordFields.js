/*
 * Field access shared by the lantern record helpers: API payloads spell the same
 * field several ways, and the first one present wins.
 *
 * Moved out of MapView.jsx unchanged.
 */
export const normalizeIdentifier = (value) => String(value ?? '').trim();

export const firstPresent = (...values) =>
  values.find((value) => value !== null && value !== undefined && value !== '');
