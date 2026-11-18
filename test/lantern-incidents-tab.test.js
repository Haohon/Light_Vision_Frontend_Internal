import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildIncidentCards,
  buildIncidentLanes,
  cardWithin,
  eveningOf,
  incidentTitle,
  incidentWindow,
  summarizeIncidents,
} from '../src/components/map/lanternDrawer/lanternIncidents.js';

const DAY = 24 * 60 * 60 * 1000;
// A fault at 22:00-06:00 MYT on the evening of `date`.
const night = (date, id, rule = 'R08') => ({
  id,
  source: 'rule',
  kind: 'device',
  row: 'LANTERN',
  rule_id: rule,
  started_at: `${date}T14:00:00.000Z`,
  ended_at: new Date(Date.parse(`${date}T14:00:00.000Z`) + 8 * 60 * 60 * 1000).toISOString(),
});

test('a night belongs to its evening (18:00 to 18:00 MYT)', () => {
  assert.equal(eveningOf(Date.parse('2026-11-09T14:00:00Z')), '2026-11-09'); // 22:00 MYT
  assert.equal(eveningOf(Date.parse('2026-11-09T20:00:00Z')), '2026-11-09'); // 04:00 MYT next day
  assert.equal(eveningOf(Date.parse('2026-11-10T09:59:00Z')), '2026-11-09'); // 17:59 MYT
  assert.equal(eveningOf(Date.parse('2026-11-10T10:00:00Z')), '2026-11-10'); // 18:00 MYT
});

test('ranges end where the reviewed window ends', () => {
  const start = Date.parse('2026-11-09T10:00:00Z');
  const end = start + DAY;
  assert.deepEqual(incidentWindow('24h', start, end), { fromMs: start, toMs: end });
  assert.deepEqual(incidentWindow('30d', start, end), { fromMs: end - 30 * DAY, toMs: end });
});

test('names are plain words, never rule ids', () => {
  assert.equal(incidentTitle({ row: 'LANTERN', rule_id: 'R08' }), 'Lamp not lighting');
  assert.equal(incidentTitle({ row: 'POWER_LOSS', rule_id: 'R12' }), 'Power cut');
  assert.equal(incidentTitle({ row: 'GROUP_POWER_LOSS' }), 'Lost power with its group');
  assert.equal(incidentTitle({ source: 'late', row: 'LATE_POWER_ON' }), 'Power came on late');
  assert.equal(incidentTitle({ row: 'UNDER_VOLTAGE', rule_id: 'R10' }), 'Voltage too low');
});

test('over 30 days, 12 nights in a row are one card; scattered late nights fold', () => {
  const incidents = [];
  for (let d = 14; d <= 25; d += 1) incidents.push(night(`2026-10-${d}`, `f${d}`));
  for (const d of ['2026-10-18', '2026-10-29', '2026-11-09'])
    incidents.push({
      id: `late-${d}`,
      source: 'late',
      kind: 'site',
      row: 'LATE_POWER_ON',
      night: d,
      started_at: `${d}T11:00:00.000Z`,
      ended_at: `${d}T11:20:00.000Z`,
    });
  incidents.push(night('2026-11-02', 'x1'));
  const cards = buildIncidentCards(incidents, { rangeKey: '30d' });
  const run = cards.find((card) => card.type === 'run');
  assert.equal(run.nights, 12);
  assert.equal(run.title, 'Lamp not lighting');
  assert.equal(run.fromEvening, '2026-10-14');
  const fold = cards.find((card) => card.type === 'fold');
  assert.equal(fold.title, 'Power came on late');
  assert.equal(fold.nights, 3);
  assert.equal(cards.filter((card) => card.type === 'single').length, 1);
  assert.equal(cards[cards.length - 1].type, 'fold', 'folded rows come last');
});

test('24 hours keeps every incident as its own card, newest first', () => {
  const cards = buildIncidentCards([night('2026-11-08', 'a'), night('2026-11-09', 'b')], {
    rangeKey: '24h',
  });
  assert.deepEqual(
    cards.map((card) => card.incident.id),
    ['b', 'a'],
  );
});

test('time in fault is the union of overlapping periods, clipped to the window', () => {
  const fromMs = Date.parse('2026-11-09T10:00:00Z');
  const toMs = fromMs + DAY;
  const data = {
    incidents: [
      { kind: 'device', started_at: '2026-11-09T12:00:00Z', ended_at: '2026-11-09T14:00:00Z' },
      { kind: 'device', started_at: '2026-11-09T13:00:00Z', ended_at: '2026-11-09T15:00:00Z' },
      { kind: 'warning', started_at: '2026-11-09T12:00:00Z', ended_at: '2026-11-09T20:00:00Z' },
    ],
    tickets: [{ id: 1, opened_at: '2026-11-01T00:00:00Z', resolved_at: null }],
  };
  const summary = summarizeIncidents(data, { fromMs, toMs, nowMs: toMs });
  assert.equal(summary.faultMs, 3 * 60 * 60 * 1000);
  assert.equal(summary.tickets, 1);
  const lanes = buildIncidentLanes(data, { fromMs, toMs, nowMs: toMs });
  const ticket = lanes.find((mark) => mark.lane === 'ticket');
  assert.equal(ticket.startMs, fromMs, 'a ticket opened before the window starts at its edge');
});

test('a dragged selection keeps only the cards inside it', () => {
  const card = { incident: { startMs: 100, endMs: 200 } };
  assert.equal(cardWithin(card, { fromMs: 150, toMs: 300 }), true);
  assert.equal(cardWithin(card, { fromMs: 250, toMs: 300 }), false);
  assert.equal(cardWithin(card, null), true);
});

test('a fault standing for weeks counts every night it covered', () => {
  const fromMs = Date.parse('2026-10-12T10:00:00Z');
  const toMs = Date.parse('2026-11-11T10:00:00Z');
  const data = {
    incidents: [
      // 15 Oct 19:00 MYT -> 3 Nov 07:00 MYT: 19 nights.
      { kind: 'device', started_at: '2026-10-15T11:00:00Z', ended_at: '2026-11-02T23:00:00Z' },
    ],
  };
  const summary = summarizeIncidents(data, { fromMs, toMs, nowMs: toMs });
  assert.equal(summary.faultNights, 19);
  assert.equal(summary.longestRun, 19);
});
