import test from 'node:test';
import assert from 'node:assert/strict';

import {
  DAY_MS,
  HOUR_MS,
  buildFieldReportTimeline,
  faultWindowFor,
  filterTimelineEvents,
  reportHistory,
  spanText,
} from '../src/features/map/fieldReportTimeline.js';

/*
 * The Field Report timeline (user, 23 Nov 2026): one report's life on one
 * axis, what its dates say, and its events newest first.
 */

const NOW = Date.parse('2026-11-23T03:00:00.000Z'); // 11:00 MYT

// Lantern 7304 as stored: found 12 May 2024, entered 21 Oct 2026 as
// decommissioned, a photo with it, no history lines (entered before they were
// kept). Its last reading is the minute it was "found".
const lantern7304 = {
  id: 31,
  identity_key: '7304',
  lantern_id: '7304',
  node_id: '7304',
  pole_id: 'JKM-36',
  jalan: 'SP_SJKM',
  parlimen: 'Parlimen Seputeh',
  problem_type: 'decommissioned',
  note: 'Converted to Telco pole',
  found_at: '2024-05-12T15:12:00+00:00',
  status: 'open',
  reported_by_name: 'Development Administrator',
  reported_at: '2026-10-21T07:06:55.745+00:00',
  extended_count: 0,
  hidden_from_map: false,
  photos: [
    {
      id: 9,
      kind: 'report',
      uploaded_at: '2026-10-21T07:06:55.844+00:00',
      uploaded_by_name: 'Dev',
    },
  ],
  events: [],
};
const reading7304 = Date.parse('2024-05-12T15:12:51+00:00');

test('7304: out of service, decommissioned, and the figure is the days without a reading', () => {
  const timeline = buildFieldReportTimeline({
    report: lantern7304,
    lastReadingMs: reading7304,
    nowMs: NOW,
  });
  assert.equal(timeline.headline.title, 'Out of service');
  assert.equal(timeline.headline.tag, 'Decommissioned');
  assert.equal(timeline.headline.sub, 'Permanent, no review date');
  assert.deepEqual(timeline.headline.figure, { value: '924 days', caption: 'without a reading' });
});

test('7304: the findings say it was recorded 892 days late, and that the found time is the reading', () => {
  const timeline = buildFieldReportTimeline({
    report: lantern7304,
    lastReadingMs: reading7304,
    nowMs: NOW,
  });
  const texts = timeline.findings.map((finding) => finding.text);
  assert.equal(texts[0], 'Recorded 891 days after it was found');
  assert.equal(timeline.findings[0].tone, 'warn');
  assert.ok(texts.includes('Found at the minute of its last reading: check the found date'));
  assert.ok(texts.includes('No reading since it was found'));
});

test('7304: the bar reports up to the found date, is pending until it was entered, then grey', () => {
  const timeline = buildFieldReportTimeline({
    report: lantern7304,
    lastReadingMs: reading7304,
    nowMs: NOW,
  });
  const tones = timeline.bar.segments.map((segment) => segment.tone);
  assert.deepEqual([...new Set(tones)], ['reporting', 'decommissioned', 'pending']);
  const pending = timeline.bar.segments.find((segment) => segment.tone === 'pending');
  assert.equal(pending.startMs, Date.parse(lantern7304.found_at));
  assert.equal(pending.endMs, Date.parse(lantern7304.reported_at));
  // Found and the last reading are one pin; Recorded its own.
  assert.deepEqual(
    timeline.bar.pins.map((pin) => [pin.label, pin.dateLabel]),
    [
      ['Found · Last reading', '12 May 2024'],
      ['Recorded', '21 Oct 2026'],
    ],
  );
  assert.ok(timeline.bar.ticks.some((tick) => tick.today));
  assert.ok(timeline.bar.nowPct > 90 && timeline.bar.nowPct < 100);
});

test('7304: events newest first, the photo on the line it was entered with', () => {
  const timeline = buildFieldReportTimeline({
    report: lantern7304,
    lastReadingMs: reading7304,
    nowMs: NOW,
  });
  const report = filterTimelineEvents(timeline.events, 'report');
  assert.deepEqual(
    report.map((event) => event.title),
    ['Still out of service', 'Recorded as Decommissioned', 'Found on site'],
  );
  const recorded = report[1];
  assert.equal(recorded.detail, 'By Development Administrator · “Converted to Telco pole”');
  assert.equal(recorded.photos.length, 1);
  assert.equal(recorded.derived, true);
  assert.equal(report[2].detail, 'Pole JKM-36 · SP_SJKM · Parlimen Seputeh');
  const readings = filterTimelineEvents(timeline.events, 'readings').filter((e) => !e.today);
  assert.equal(readings[0].title, 'Last reading from this lantern');
});

test('7304: no fault history this far back, said rather than left blank', () => {
  const window = faultWindowFor(lantern7304, NOW);
  // The store starts 27 Aug 2026, after it was found: the window starts there.
  assert.equal(new Date(window.fromMs).toISOString(), '2026-08-26T16:00:00.000Z');
  const timeline = buildFieldReportTimeline({
    report: lantern7304,
    lastReadingMs: reading7304,
    faults: { state: 'ready', data: { incidents: [] }, window },
    nowMs: NOW,
  });
  const note = timeline.events.find((event) => event.kind === 'fault-note');
  assert.equal(note.title, 'No fault raised by the system');
  assert.equal(note.detail, "Since 27 Aug 2026, when the system's fault history starts, to today");
  // Decommissioned: the system is not expected to have seen it.
  assert.ok(!timeline.findings.some((finding) => finding.key === 'system-missed'));
});

// An accident pole with its history kept: found 2 Nov 10:15, entered 11:02,
// the system raised a lantern fault the evening before, extended on 20 Nov.
const accident = {
  id: 40,
  identity_key: 'AB12',
  node_id: 'AB12',
  problem_type: 'accident',
  note: 'Pole hit by a lorry',
  found_at: '2026-11-02T02:15:00.000Z',
  reported_at: '2026-11-02T03:02:00.000Z',
  reported_by_name: 'Ops',
  status: 'open',
  lifecycle_days: 30,
  lifecycle_ends_at: '2027-01-01T02:15:00.000Z',
  review_due: false,
  extended_count: 1,
  lifecycle_action: 'extended',
  lifecycle_action_at: '2026-11-20T06:30:00.000Z',
  lifecycle_action_by_name: 'Lead',
  lifecycle_note: 'Waiting for a new pole',
  photos: [
    { id: 1, kind: 'report', uploaded_at: '2026-11-02T03:02:04.000Z' },
    { id: 2, kind: 'report', uploaded_at: '2026-11-02T03:02:09.000Z' },
  ],
  events: [
    {
      id: 1,
      action: 'reported',
      at: '2026-11-02T03:02:00.000Z',
      by_name: 'Ops',
      note: 'Pole hit by a lorry',
      data: {
        problem_type: 'accident',
        lifecycle_days: 30,
        lifecycle_ends_at: '2026-12-02T02:15:00.000Z',
      },
    },
    {
      id: 2,
      action: 'extended',
      at: '2026-11-20T06:30:00.000Z',
      by_name: 'Lead',
      note: 'Waiting for a new pole',
      data: {
        days: 30,
        from_ends_at: '2026-12-02T02:15:00.000Z',
        to_ends_at: '2027-01-01T02:15:00.000Z',
      },
    },
  ],
};
const accidentFaults = {
  state: 'ready',
  window: faultWindowFor(accident, NOW),
  data: {
    data_from: { events: '2026-08-27' },
    incidents: [
      {
        id: 'rule-1',
        source: 'rule',
        kind: 'device',
        row: 'LANTERN',
        rule_id: 'R08',
        started_at: '2026-11-01T11:42:00.000Z',
        ended_at: null,
        episodes: 1,
      },
    ],
  },
};

test('accident: days until review, the period then the extension, the review date ahead', () => {
  const timeline = buildFieldReportTimeline({
    report: accident,
    lastReadingMs: Date.parse('2026-11-01T11:31:00.000Z'),
    faults: accidentFaults,
    nowMs: NOW,
  });
  assert.deepEqual(timeline.headline.figure, {
    value: '39 days',
    caption: 'until review · 1 Jan 2027',
  });
  const period = timeline.bar.segments.filter((segment) => segment.tone === 'period');
  const extension = timeline.bar.segments.filter((segment) => segment.tone === 'extension');
  assert.equal(period[0].startMs, Date.parse(accident.found_at));
  assert.equal(period[period.length - 1].endMs, Date.parse('2026-12-02T02:15:00.000Z'));
  assert.equal(extension[0].startMs, Date.parse('2026-12-02T02:15:00.000Z'));
  assert.equal(extension[extension.length - 1].endMs, Date.parse('2027-01-01T02:15:00.000Z'));
  // Everything after now is the part still to come.
  assert.ok(extension.every((segment) => segment.future));
  assert.ok(timeline.bar.segments.some((segment) => segment.tone === 'fault'));
  assert.equal(timeline.events[0].title, 'Review due');
  assert.equal(timeline.events[0].upcoming, true);
});

test('accident: the system saw it before the crew, and it was entered within the hour', () => {
  const timeline = buildFieldReportTimeline({
    report: accident,
    lastReadingMs: Date.parse('2026-11-01T11:31:00.000Z'),
    faults: accidentFaults,
    nowMs: NOW,
  });
  const byKey = Object.fromEntries(timeline.findings.map((finding) => [finding.key, finding]));
  assert.equal(byKey.recorded.text, 'Recorded 47 min after it was found');
  assert.equal(byKey.recorded.tone, 'good');
  assert.match(byKey['system-first'].text, /^The system saw it 15 h before the crew/);
  assert.deepEqual(
    timeline.events.map((event) => event.title),
    [
      'Review due',
      'Still out of service',
      'Period extended by 30 days',
      'Recorded as Accident pole',
      'Found on site',
      'System: Lamp not lighting',
      'Last reading from this lantern',
    ],
  );
  // The fault runs in its own lane, under the report's phases.
  const fault = timeline.bar.segments.find((segment) => segment.tone === 'fault');
  assert.equal(fault.lane, 'faults');
  const recorded = timeline.events.find((event) => event.title === 'Recorded as Accident pole');
  assert.equal(recorded.photos.length, 2);
  assert.equal(recorded.derived, false);
  const extended = timeline.events.find((event) => event.action === 'extended');
  assert.equal(extended.detail, 'Next review 1 Jan 2027 · By Lead · “Waiting for a new pole”');
});

test('a report from before the history was kept: its last extension is rebuilt, earlier ones counted', () => {
  const older = {
    ...accident,
    events: [],
    extended_count: 3,
    lifecycle_action_at: '2026-11-20T06:30:00.000Z',
  };
  const history = reportHistory(older);
  assert.deepEqual(
    history.map((event) => [event.action, event.derived]),
    [
      ['reported', true],
      ['extended', true],
    ],
  );
  assert.equal(history[1].data.earlier_unrecorded, 2);
  const timeline = buildFieldReportTimeline({ report: older, nowMs: NOW });
  const extended = timeline.events.find((event) => event.action === 'extended');
  assert.match(extended.detail, /Extended 2 more times before; those dates were not kept/);
  // The rebuilt first period ends a period-length before the review date.
  const period = timeline.bar.segments.filter((segment) => segment.tone === 'period');
  assert.equal(period[period.length - 1].endMs, Date.parse('2026-12-02T02:15:00.000Z'));
});

test('a type change splits the bar; decommissioning from project shows both', () => {
  const report = {
    ...lantern7304,
    found_at: '2026-09-01T02:00:00.000Z',
    reported_at: '2026-09-01T03:00:00.000Z',
    lifecycle_action: 'decommissioned',
    lifecycle_action_at: '2026-10-20T02:00:00.000Z',
    previous_problem_type: 'project',
    lifecycle_note: 'Pole removed for good',
    photos: [],
  };
  const timeline = buildFieldReportTimeline({ report, nowMs: NOW });
  const recorded = timeline.events.find((event) => event.action === 'reported');
  assert.equal(recorded.title, 'Recorded as Project / Construction');
  const decommissioned = timeline.events.find((event) => event.action === 'decommissioned');
  assert.equal(decommissioned.detail, 'Was Project / Construction · “Pole removed for good”');
  const tones = timeline.bar.segments.map((segment) => segment.tone);
  assert.ok(
    tones.includes('outOfService') || tones.includes('period') || tones.includes('overdue'),
  );
  assert.ok(tones.includes('decommissioned'));
  assert.ok(timeline.bar.pins.some((pin) => pin.label.includes('Decommissioned')));
});

test('a repaired report: closed, and readings came back after it', () => {
  const report = {
    id: 5,
    node_id: 'C0FE',
    problem_type: 'node_fault',
    status: 'repaired',
    found_at: '2026-11-10T13:00:00.000Z',
    reported_at: '2026-11-10T13:20:00.000Z',
    closed_at: '2026-11-12T04:00:00.000Z',
    closed_by_name: 'Crew lead',
    close_note: 'Node replaced',
    events: [],
    photos: [{ id: 3, kind: 'repair', uploaded_at: '2026-11-12T03:59:58.000Z' }],
  };
  const timeline = buildFieldReportTimeline({
    report,
    lastReadingMs: Date.parse('2026-11-23T02:58:00.000Z'),
    nowMs: NOW,
  });
  assert.equal(timeline.headline.title, 'Repaired');
  assert.equal(timeline.headline.figure.caption, 'open, found to closed');
  assert.ok(timeline.findings.some((finding) => finding.key === 'working'));
  const closed = timeline.events.find((event) => event.action === 'repaired');
  assert.equal(closed.title, 'Marked as repaired');
  assert.equal(closed.photos.length, 1);
  assert.ok(timeline.bar.segments.some((segment) => segment.tone === 'service'));
  assert.ok(timeline.bar.segments.some((segment) => segment.tone === 'issue'));
});

test('a reported issue with no fault in the 30 days before: the system missed it', () => {
  const report = {
    id: 6,
    node_id: 'D00D',
    problem_type: 'lantern_fault',
    status: 'open',
    found_at: '2026-11-15T02:00:00.000Z',
    reported_at: '2026-11-15T02:10:00.000Z',
    events: [],
    photos: [],
  };
  const timeline = buildFieldReportTimeline({
    report,
    lastReadingMs: NOW - 5 * 60 * 1000,
    faults: { state: 'ready', data: { incidents: [] }, window: faultWindowFor(report, NOW) },
    nowMs: NOW,
  });
  assert.equal(timeline.headline.title, 'Reported issue');
  assert.ok(timeline.findings.some((finding) => finding.key === 'system-missed'));
  const latest = timeline.events.find((event) => event.kind === 'reading');
  assert.equal(latest.title, 'Latest reading');
});

test('durations read in one plain unit', () => {
  assert.equal(spanText(47 * 60 * 1000), '47 min');
  assert.equal(spanText(15 * HOUR_MS), '15 h');
  assert.equal(spanText(892 * DAY_MS + HOUR_MS), '892 days');
  assert.equal(spanText(DAY_MS * 2), '2 days');
});

test('the fault window stays inside what the endpoint accepts', () => {
  const longOpen = {
    found_at: '2026-09-01T00:00:00.000Z',
    reported_at: '2026-09-01T01:00:00.000Z',
    status: 'open',
  };
  const window = faultWindowFor(longOpen, Date.parse('2027-06-01T00:00:00.000Z'));
  assert.ok(window.toMs - window.fromMs <= 181 * DAY_MS);
  const ancient = {
    found_at: '2023-01-01T00:00:00.000Z',
    reported_at: '2023-01-02T00:00:00.000Z',
    status: 'repaired',
    closed_at: '2023-02-01T00:00:00.000Z',
  };
  assert.equal(faultWindowFor(ancient, NOW), null);
});
