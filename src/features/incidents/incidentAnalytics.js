/**
 * Definitions for the Incident Analytics tab.
 *
 * Every number on that tab used to be computed at its point of use, which is
 * how the same word ended up meaning two different things: "recurrence rate"
 * was `repeat_lanterns / episodes` in the Repeated Issues table and
 * `repeat_incidents / incidents` in the Parlimen Hotspots cards, and neither
 * ratio was between comparable quantities. Both rendered as a percentage that
 * was always 0%.
 *
 * A metric shown to an operator needs one definition, in one place, with the
 * sentence that explains it sitting next to the arithmetic. Everything the tab
 * displays is defined here, including which backend window it is honestly able
 * to describe.
 */

/**
 * Reporting windows.
 *
 * `days` is sent to the backend as a real `date_from`/`date_to` filter, so the
 * selector actually changes the query. It previously only changed the label on
 * a fixed all-time number.
 */
export const ANALYTICS_PERIODS = [
  { id: '7d', label: '7 days', days: 7 },
  { id: '30d', label: '30 days', days: 30 },
  { id: '90d', label: '90 days', days: 90 },
  { id: '1y', label: '12 months', days: 365 },
];

export const DEFAULT_PERIOD = '30d';

export const getPeriod = (id) =>
  ANALYTICS_PERIODS.find((period) => period.id === id) || ANALYTICS_PERIODS[1];

/**
 * The episode count at which a lantern stops being a one-off.
 *
 * Shared with the API layer so the repeat-offender query and the badge shown
 * next to each row can never disagree about what "repeat" means.
 */
export const REPEAT_THRESHOLD = 2;

/** `/analytics/repeated-fault-locations` clamps its own scan to 90 days. */
export const HOTSPOT_MAX_DAYS = 90;

/**
 * Labels the backend uses for episodes it could not place in a constituency.
 * Normalised to one label so the tab shows a single "Unattributed" row rather
 * than several spellings of the same gap.
 */
export const UNATTRIBUTED_LABEL = 'Unattributed';
export const TESTBED_LABEL = 'Test & lab equipment';

const UNATTRIBUTED_TAGS = new Set([
  '',
  'UNKNOWN',
  'UNKNOWN PARLIAMENT',
  'PARLIMEN UNKNOWN',
  'NULL',
  'N/A',
  '-',
]);

const TESTBED_PATTERN = /(^|[^A-Z])(RND|R&D|TEST|LAB|BENCH|DEMO|STAGING)([^A-Z]|$)/;

/**
 * Normalises a backend parliament tag to the name used across the product.
 *
 * The API returns "Parlimen Seputeh", and returns "Parlimen Bukit Bintang 2"
 * for what every other screen calls Bukit Bintang, which is why the tab listed
 * a constituency twice. Anything genuinely unplaceable keeps its own label
 * instead of being folded into a real seat.
 */
export const cleanParliamentLabel = (value) => {
  const raw = String(value ?? '').trim();
  const upper = raw.toUpperCase();
  if (UNATTRIBUTED_TAGS.has(upper)) return UNATTRIBUTED_LABEL;
  if (TESTBED_PATTERN.test(upper)) return TESTBED_LABEL;
  const cleaned = raw
    .replace(/^P\.?\s*\d+\s*/i, '')
    .replace(/^Parlimen\s+/i, '')
    .replace(/\s+\d+$/, '')
    .trim();
  return cleaned || UNATTRIBUTED_LABEL;
};

/** True for the two buckets that are not real constituencies. */
export const isUnattributed = (label) => label === UNATTRIBUTED_LABEL || label === TESTBED_LABEL;

export const isTestbedLabel = (label) => label === TESTBED_LABEL;

/**
 * How many fault episodes in the window make a lantern a repeat offender.
 *
 * "Chronic" was rendered as a red flame badge with no definition anywhere on
 * the page, and it was assigned by two different code paths using two different
 * thresholds (>= 3 episodes in one, >= 2 in the other) over two different data
 * sources. One threshold table, applied once.
 */
export const RELIABILITY_BANDS = [
  {
    id: 'CHRONIC',
    label: 'Chronic',
    minEpisodes: 4,
    meaning:
      'Failed 4 or more separate times in this period. Repairs are not holding — this asset needs replacement or a root-cause investigation rather than another callout.',
    badge: 'bg-rose-500 text-white',
    text: 'text-rose-500',
  },
  {
    id: 'REPEAT',
    label: 'Repeat',
    minEpisodes: 2,
    meaning:
      'Failed 2 or 3 separate times in this period. Worth watching — it may be an intermittent fault rather than a one-off.',
    badge: 'bg-amber-400 text-slate-950',
    text: 'text-amber-500',
  },
  {
    id: 'SINGLE',
    label: 'One-off',
    minEpisodes: 1,
    meaning: 'Failed once in this period. Normal wear, handled by the usual maintenance flow.',
    badge: 'bg-slate-200 text-slate-700 dark:bg-white/10 dark:text-slate-300',
    text: 'text-slate-500',
  },
];

export const classifyReliability = (episodes) => {
  const count = Number(episodes) || 0;
  return RELIABILITY_BANDS.find((band) => count >= band.minEpisodes) || RELIABILITY_BANDS[2];
};

export const getBand = (id) =>
  RELIABILITY_BANDS.find((band) => band.id === id) || RELIABILITY_BANDS[2];

/**
 * An "episode" is one fault from the moment the engine confirmed it to the
 * moment telemetry showed it recovered. This wording is reused wherever the
 * word appears so the page never assumes the reader already knows it.
 */
export const EPISODE_DEFINITION =
  'One episode is one fault from the moment the engine confirmed it until telemetry showed the lantern healthy again. A lantern that breaks, gets fixed, then breaks again has two episodes.';

/** Plain-language help for every column and card the Analytics tab renders. */
export const METRIC_HELP = {
  lanterns_with_faults:
    'How many individual lanterns recorded at least one fault in this period. Each lantern is counted once no matter how often it failed.',
  faulty_now:
    'How many of those lanterns are still faulty right now, according to the latest telemetry.',
  episodes: `Total fault episodes recorded in this period. ${EPISODE_DEFINITION}`,
  faults_per_lantern:
    'Episodes divided by the number of lanterns that faulted. Above 2 means the average lantern in this area failed more than once in the period — the area is re-breaking, not just breaking.',
  still_faulty_share:
    "The share of this period's faulted lanterns that have not recovered. High means faults are accumulating faster than they are being cleared.",
  mean_fault_duration:
    'Average time a fault stayed unresolved in this period. Faults that are still open are counted up to now, so this rises while a fault is left unattended.',
  repeat_lanterns: 'Lanterns that failed 2 or more separate times in this period.',
  chronic_lanterns: 'Lanterns that failed 4 or more separate times in this period.',
  active_incidents:
    'Open, Acknowledged or Monitoring incidents in this area right now. An incident can cover many lanterns.',
  hotspot_occurrences:
    'How many fault readings this street or feeder produced in the period. A high count on few lanterns usually points at the supply rather than the lanterns.',
  unattributed:
    'Faults the platform could not place in a constituency, because the record carries no parliament tag and its group code is not recognised. Shown separately rather than being folded into a real seat.',
  testbed:
    "Faults on R&D and bench hardware. Excluded from constituency reporting so lab test cycles do not distort a real seat's figures.",
};

/**
 * Durations here run from minutes to weeks, so raw minutes are unreadable —
 * the page previously printed "9130 min" and "0 min" side by side. Seconds in,
 * largest sensible unit out.
 */
export const formatFaultDuration = (seconds) => {
  const total = Number(seconds);
  if (!Number.isFinite(total) || total <= 0) return '—';
  const minutes = Math.round(total / 60);
  if (minutes < 60) return `${minutes} min`;
  const hours = total / 3600;
  if (hours < 48) return `${hours.toFixed(hours < 10 ? 1 : 0)} h`;
  const days = hours / 24;
  return days < 14 ? `${days.toFixed(1)} days` : `${Math.round(days)} days`;
};

/** Ratios are shown to one decimal below 10 so "1.0" and "2.9" stay distinct. */
export const formatRatio = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number) || number <= 0) return '—';
  return number < 10 ? number.toFixed(1) : String(Math.round(number));
};

export const formatPercent = (value) => {
  const number = Number(value);
  if (!Number.isFinite(number)) return '—';
  return `${Math.round(number)}%`;
};

export const formatCount = (value) => {
  const number = Number(value);
  return Number.isFinite(number) ? number.toLocaleString('en-MY') : '—';
};

/**
 * Severity ramp for a share, used by the "still faulty" bar. A bar needs a
 * defined full-scale value; the old one multiplied the percentage by two, so
 * anything at or above 50% rendered as completely full.
 */
export const shareTone = (percent) => {
  const value = Number(percent) || 0;
  if (value >= 50) return { bar: 'bg-rose-500', text: 'text-rose-500' };
  if (value >= 20) return { bar: 'bg-amber-400', text: 'text-amber-500' };
  return { bar: 'bg-emerald-500', text: 'text-emerald-500' };
};

export default {
  ANALYTICS_PERIODS,
  DEFAULT_PERIOD,
  getPeriod,
  REPEAT_THRESHOLD,
  HOTSPOT_MAX_DAYS,
  UNATTRIBUTED_LABEL,
  TESTBED_LABEL,
  cleanParliamentLabel,
  isUnattributed,
  isTestbedLabel,
  RELIABILITY_BANDS,
  classifyReliability,
  getBand,
  EPISODE_DEFINITION,
  METRIC_HELP,
  formatFaultDuration,
  formatRatio,
  formatPercent,
  formatCount,
  shareTone,
};
