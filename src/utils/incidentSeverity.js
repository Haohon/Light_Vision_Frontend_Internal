/**
 * Shared severity vocabulary for free-text incident classification.
 *
 * MapView (getIncidentTone) and MapDataPanel (getIncidentStatus) each matched
 * their own copy of these token lists. The copies agreed, but nothing enforced
 * that: adding a new supply-fault token in one panel would silently leave the
 * other panel classifying the same incident differently.
 *
 * These predicates classify loose text from mixed API fields. Authoritative
 * classification of a device *record* belongs in `lanternStatus.js` /
 * `streetlightRulePresentation.js` and is deliberately kept separate.
 */

export const CRITICAL_INCIDENT_TOKENS = Object.freeze([
  'power_loss',
  'power loss',
  'power_cut',
  'power cut',
  'ac_loss',
  'ac loss',
  'critical',
]);

export const SUPPLY_FAULT_INCIDENT_TOKENS = Object.freeze([
  'supply',
  'undervoltage',
  'overvoltage',
]);

export const BLACKOUT_INCIDENT_TOKENS = Object.freeze(['blackout']);

/** Lower-cases and joins any mix of strings into one searchable haystack. */
export const normalizeIncidentText = (...values) => values
  .flat()
  .filter(Boolean)
  .join(' ')
  .toLowerCase();

const matchesAnyToken = (text, tokens) => {
  const normalized = String(text || '').toLowerCase();
  return tokens.some((token) => normalized.includes(token));
};

export const isCriticalIncidentText = (text) => matchesAnyToken(text, CRITICAL_INCIDENT_TOKENS);

export const isSupplyFaultIncidentText = (text) => (
  matchesAnyToken(text, SUPPLY_FAULT_INCIDENT_TOKENS)
);

export const isBlackoutIncidentText = (text) => matchesAnyToken(text, BLACKOUT_INCIDENT_TOKENS);
