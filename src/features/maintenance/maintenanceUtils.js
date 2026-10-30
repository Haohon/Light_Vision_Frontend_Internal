import { OPEN_TICKET_STATUSES } from './maintenanceConstants.js';

const MINUTE = 60 * 1000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

export const isOpenTicket = (ticket) => OPEN_TICKET_STATUSES.includes(ticket?.status);

// "Parlimen Seputeh" -> "Seputeh"
export const parliamentName = (value) =>
  String(value || '')
    .replace(/^parlimen\s+/i, '')
    .trim() || null;

const toMs = (value) => {
  const parsed = Date.parse(value || '');
  return Number.isFinite(parsed) ? parsed : null;
};

// "12 min", "5 h", "3 d" -- how long ago, for the cards.
export function formatAge(value, nowMs = Date.now()) {
  const at = toMs(value);
  if (at === null) return null;
  const diff = Math.max(0, nowMs - at);
  if (diff < HOUR) return `${Math.max(1, Math.round(diff / MINUTE))} min`;
  if (diff < 2 * DAY) return `${Math.round(diff / HOUR)} h`;
  return `${Math.round(diff / DAY)} d`;
}

const DATE_TIME = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Asia/Kuala_Lumpur',
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
});
export function formatDateTime(value) {
  const at = toMs(value);
  return at === null ? '—' : DATE_TIME.format(new Date(at));
}

export const streetLanterns = (ticket) => (Array.isArray(ticket?.lanterns) ? ticket.lanterns : []);
export const stillAffectedCount = (ticket) =>
  streetLanterns(ticket).filter((lantern) => lantern.active !== false).length;

// One line saying where the work is.
export function ticketPlace(ticket = {}) {
  if (ticket.scope === 'street') {
    const lanterns = streetLanterns(ticket);
    const count = lanterns.length
      ? `${lanterns.length} lantern${lanterns.length === 1 ? '' : 's'}`
      : null;
    return [count, ticket.group_id].filter(Boolean).join(' on ') || 'Street not recorded';
  }
  const lantern =
    ticket.lantern_id && ticket.lantern_id !== ticket.node_id
      ? `${ticket.node_id} (${ticket.lantern_id})`
      : ticket.node_id;
  return (
    [lantern ? `Lantern ${lantern}` : null, ticket.group_id].filter(Boolean).join(' · ') ||
    'Location not recorded'
  );
}

export function ticketSearchText(ticket = {}) {
  return [
    ticket.ticket_no,
    ticket.title,
    ticket.node_id,
    ticket.lantern_id,
    ticket.group_id,
    parliamentName(ticket.parlimen),
    ticket.crew?.name,
    ...(ticket.members || []).map((member) => member.name),
    ...streetLanterns(ticket).map((lantern) => lantern.node_id),
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();
}

// Newest work first inside a column; resolved by when they closed.
export function sortForColumn(tickets, status) {
  const key = status === 'resolved' ? 'resolved_at' : 'opened_at';
  const priorityRank = { P1: 0, P2: 1, P3: 2 };
  return [...tickets].sort((a, b) => {
    if (status !== 'resolved') {
      const byPriority = (priorityRank[a.priority] ?? 3) - (priorityRank[b.priority] ?? 3);
      if (byPriority) return byPriority;
      return (toMs(a[key]) ?? 0) - (toMs(b[key]) ?? 0);
    }
    return (toMs(b[key]) ?? 0) - (toMs(a[key]) ?? 0);
  });
}

// Initials for a member avatar: "Siti Aminah" -> "SA".
export const initials = (name) =>
  String(name || '')
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part[0].toUpperCase())
    .join('') || '?';
