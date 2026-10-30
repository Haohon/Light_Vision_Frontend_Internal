import test from 'node:test';
import assert from 'node:assert/strict';

import {
  ANALYTICS_PERIODS,
  REPEAT_THRESHOLD,
  classifyReliability,
  cleanParliamentLabel,
  formatFaultDuration,
  formatRatio,
  getPeriod,
  isUnattributed,
  shareTone,
} from '../src/features/incidents/incidentAnalytics.js';
import { attributeParliament, resolveParliament } from '../src/utils/parliamentResolver.js';

test('every period offers a real day count for the backend date filter', () => {
  // The selector used to be decorative: it relabelled the caption while the
  // figures underneath stayed an unwindowed all-time count.
  assert.deepEqual(
    ANALYTICS_PERIODS.map((p) => p.days),
    [7, 30, 90, 365],
  );
  assert.equal(getPeriod('7d').days, 7);
  assert.equal(getPeriod('1y').days, 365);
  // An unknown id must not silently become "all time".
  assert.equal(getPeriod('nonsense').days, 30);
});

test('a constituency is named once, not once per backend spelling', () => {
  // "Parlimen Bukit Bintang" and "Parlimen Bukit Bintang 2" are one seat; the
  // tab used to list them as two rivals.
  assert.equal(cleanParliamentLabel('Parlimen Bukit Bintang'), 'Bukit Bintang');
  assert.equal(cleanParliamentLabel('Parlimen Bukit Bintang 2'), 'Bukit Bintang');
  assert.equal(cleanParliamentLabel('Parlimen Seputeh'), 'Seputeh');
  assert.equal(cleanParliamentLabel('P122 Seputeh'), 'Seputeh');
});

test('unplaceable data is labelled as such instead of being credited to a seat', () => {
  assert.equal(cleanParliamentLabel('Unknown parliament'), 'Unattributed');
  assert.equal(cleanParliamentLabel(null), 'Unattributed');
  assert.equal(cleanParliamentLabel(''), 'Unattributed');
  assert.ok(isUnattributed(cleanParliamentLabel('Unknown parliament')));
  assert.ok(!isUnattributed('Seputeh'));
});

test('bench hardware is kept out of constituency reporting', () => {
  // A single R&D node re-faulting every 15 minutes accumulated 426 episodes and
  // was reported as Seputeh's problem, making it the worst-performing seat.
  const label = cleanParliamentLabel('RND TEST GROUP');
  assert.equal(label, 'Test & lab equipment');
  assert.ok(isUnattributed(label));
});

test('attribution reports a guess as a gap rather than as Seputeh', () => {
  // resolveParliament defaults everything it cannot place to Seputeh, which is
  // fine for drawing a point on a map and wrong for a KPI table.
  assert.equal(resolveParliament({ parliament: 'Unknown parliament' }).parlimen_name, 'Seputeh');
  assert.equal(
    attributeParliament({ parliament: 'Unknown parliament' }).parlimen_name,
    'Unattributed',
  );
  assert.equal(attributeParliament({ parliament: 'Unknown parliament' }).attributed, false);

  // A group code that really does identify a seat is still honoured.
  const fromGroup = attributeParliament({ parliament: 'Unknown parliament', group_id: 'LBHAMPG' });
  assert.equal(fromGroup.parlimen_name, 'Lembah Pantai');
  assert.equal(fromGroup.attributed, true);

  // Including one that identifies Seputeh for a real reason.
  const seputeh = attributeParliament({ parliament: null, group_id: 'SP_KLSI' });
  assert.equal(seputeh.parlimen_name, 'Seputeh');
  assert.equal(seputeh.attributed, true);

  // But an unrecognised code is a gap, not Seputeh.
  assert.equal(attributeParliament({ parliament: null, group_id: 'JKCG' }).attributed, false);
});

test('reliability bands are one consistent threshold table', () => {
  // "Chronic" was assigned by two code paths using >= 3 and >= 2 episodes over
  // two different data sources, and was never defined on screen.
  assert.equal(classifyReliability(1).id, 'SINGLE');
  assert.equal(classifyReliability(2).id, 'REPEAT');
  assert.equal(classifyReliability(3).id, 'REPEAT');
  assert.equal(classifyReliability(4).id, 'CHRONIC');
  assert.equal(classifyReliability(426).id, 'CHRONIC');
  // The API layer filters on the same threshold the badge uses.
  assert.equal(classifyReliability(REPEAT_THRESHOLD).id, 'REPEAT');
  // Every band carries the sentence the UI shows the operator.
  assert.ok(classifyReliability(4).meaning.length > 20);
});

test('durations are readable across the range the estate actually produces', () => {
  // The page printed "9130 min" beside "0 min" and expected the reader to cope.
  assert.equal(formatFaultDuration(45 * 60), '45 min');
  assert.equal(formatFaultDuration(9130 * 60), '6.3 days');
  assert.equal(formatFaultDuration(3 * 3600), '3.0 h');
  // No data must read as no data, not as instant recovery.
  assert.equal(formatFaultDuration(0), '—');
  assert.equal(formatFaultDuration(null), '—');
  assert.equal(formatFaultDuration(undefined), '—');
});

test('a ratio of zero is not printed as a real measurement', () => {
  assert.equal(formatRatio(0), '—');
  assert.equal(formatRatio(2.86), '2.9');
  assert.equal(formatRatio(14.2), '14');
});

test('the share bar escalates on a defined 0-100 scale', () => {
  // The old bar was `width: recurrence_rate_pct * 2`, so 50% filled it
  // completely and any real value above that was indistinguishable.
  assert.equal(shareTone(4).bar, 'bg-emerald-500');
  assert.equal(shareTone(25).bar, 'bg-amber-400');
  assert.equal(shareTone(87).bar, 'bg-rose-500');
});
