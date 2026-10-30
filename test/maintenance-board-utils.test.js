import assert from 'node:assert/strict';
import test from 'node:test';

import {
  formatAge,
  parliamentName,
  sortForColumn,
  stillAffectedCount,
  ticketPlace,
  ticketSearchText,
} from '../src/features/maintenance/maintenanceUtils.js';

const NOW = Date.parse('2026-10-08T04:00:00Z');
const ago = (minutes) => new Date(NOW - minutes * 60_000).toISOString();

test('ages read as minutes, hours, then days', () => {
  assert.equal(formatAge(ago(12), NOW), '12 min');
  assert.equal(formatAge(ago(5 * 60), NOW), '5 h');
  assert.equal(formatAge(ago(3 * 24 * 60), NOW), '3 d');
  assert.equal(formatAge(null, NOW), null);
});

test('a card says where the work is, in plain words', () => {
  assert.equal(parliamentName('Parlimen Seputeh'), 'Seputeh');
  assert.equal(
    ticketPlace({ scope: 'lantern', node_id: 'BF0B', group_id: 'SP_JKLM' }),
    'Lantern BF0B · SP_JKLM',
  );
  const street = {
    scope: 'street',
    group_id: 'S_JKL',
    lanterns: [
      { identity_key: 'D12C', active: true },
      { identity_key: 'D12D', active: false },
    ],
  };
  assert.equal(ticketPlace(street), '2 lanterns on S_JKL');
  assert.equal(stillAffectedCount(street), 1);
});

test('open columns put urgent work first, then the oldest; resolved shows the newest close first', () => {
  const tickets = [
    { id: 1, priority: 'P2', opened_at: ago(60) },
    { id: 2, priority: 'P1', opened_at: ago(10) },
    { id: 3, priority: 'P2', opened_at: ago(600) },
  ];
  assert.deepEqual(
    sortForColumn(tickets, 'todo').map((t) => t.id),
    [2, 3, 1],
  );
  const resolved = [
    { id: 4, resolved_at: ago(100) },
    { id: 5, resolved_at: ago(5) },
  ];
  assert.deepEqual(
    sortForColumn(resolved, 'resolved').map((t) => t.id),
    [5, 4],
  );
});

test('search finds a ticket by lantern, street, crew or person', () => {
  const text = ticketSearchText({
    ticket_no: 'MT-00004',
    title: 'No power on S_JKL',
    group_id: 'S_JKL',
    parlimen: 'Parlimen Seputeh',
    crew: { name: 'Night crew' },
    members: [{ name: 'Siti' }],
    lanterns: [{ node_id: 'D12C' }],
  });
  for (const term of ['mt-00004', 'd12c', 'night crew', 'siti', 'seputeh'])
    assert.ok(text.includes(term), term);
});
