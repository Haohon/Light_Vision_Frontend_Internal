/*
 * Date logic for the Statistics night calendar.
 *
 * A stored night report is keyed by its operation_date: the MORNING the night
 * ended (2026-10-05 = 4 Oct 19:00 to 5 Oct 07:00). People name a night by the
 * evening it began, so the calendar shows evenings and converts on the way to
 * the API. All keys are YYYY-MM-DD calendar dates, so the arithmetic is done
 * in UTC and never touches the viewer's time zone.
 */
const DATE_KEY = /^\d{4}-\d{2}-\d{2}$/;
const MONTH_KEY = /^\d{4}-\d{2}$/;

const parseKey = (key) =>
  DATE_KEY.test(String(key || '')) ? new Date(`${key}T00:00:00.000Z`) : null;

export function addDaysToKey(key, days) {
  const date = parseKey(key);
  if (!date) return null;
  date.setUTCDate(date.getUTCDate() + days);
  return date.toISOString().slice(0, 10);
}

export const eveningOfOperationDate = (operationDate) => addDaysToKey(operationDate, -1);
export const operationDateOfEvening = (evening) => addDaysToKey(evening, 1);

// Stored operation dates -> the set of evenings the calendar can offer.
export const eveningsWithReports = (operationDates = []) =>
  new Set(
    (Array.isArray(operationDates) ? operationDates : [])
      .map(eveningOfOperationDate)
      .filter(Boolean),
  );

export const monthOfKey = (key) => (DATE_KEY.test(String(key || '')) ? key.slice(0, 7) : null);

export function shiftMonth(monthKey, months) {
  if (!MONTH_KEY.test(String(monthKey || ''))) return null;
  const date = new Date(`${monthKey}-01T00:00:00.000Z`);
  date.setUTCMonth(date.getUTCMonth() + months);
  return date.toISOString().slice(0, 7);
}

// Weeks of a month, Monday first; days outside the month are null.
export function monthGrid(monthKey) {
  if (!MONTH_KEY.test(String(monthKey || ''))) return [];
  const first = new Date(`${monthKey}-01T00:00:00.000Z`);
  const leading = (first.getUTCDay() + 6) % 7;
  const end = new Date(first);
  end.setUTCMonth(end.getUTCMonth() + 1);
  const daysInMonth = Math.round((end - first) / 86_400_000);
  const cells = [
    ...Array(leading).fill(null),
    ...Array.from(
      { length: daysInMonth },
      (_, index) => `${monthKey}-${String(index + 1).padStart(2, '0')}`,
    ),
  ];
  while (cells.length % 7) cells.push(null);
  return Array.from({ length: cells.length / 7 }, (_, week) => cells.slice(week * 7, week * 7 + 7));
}

const format = (key, options) => {
  const date = parseKey(key);
  return date ? new Intl.DateTimeFormat('en-GB', { timeZone: 'UTC', ...options }).format(date) : '';
};

export const monthTitle = (monthKey) =>
  format(`${monthKey}-01`, { month: 'long', year: 'numeric' });

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

// "Sat 3 Oct". Spelled out by hand: Chrome's en-GB short month for September
// is "Sept" while Node's is "Sep".
export const shortDayLabel = (key) => {
  const date = parseKey(key);
  return date
    ? `${WEEKDAYS[date.getUTCDay()]} ${date.getUTCDate()} ${MONTHS[date.getUTCMonth()]}`
    : '';
};

// "Night of Sat 3 Oct" for operation date 2026-10-04; "Last Night" when none is picked.
export const nightTitle = (operationDate) => {
  const evening = eveningOfOperationDate(operationDate);
  return evening ? `Night of ${shortDayLabel(evening)}` : 'Last Night';
};

// "Sat 3 Oct 19:00 to Sun 4 Oct 07:00"
export const nightRangeLabel = (operationDate) => {
  const evening = eveningOfOperationDate(operationDate);
  if (!evening) return '';
  return `${shortDayLabel(evening)} 19:00 to ${shortDayLabel(operationDate)} 07:00`;
};
