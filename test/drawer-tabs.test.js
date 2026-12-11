import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DETAIL_TAB_FIELD_REPORT,
  DETAIL_TAB_HISTORY,
  DETAIL_TAB_PRIMARY,
  DETAIL_TAB_TELEMETRY,
  drawerActiveTab,
  drawerDetailTabs,
  drawerTabForKey,
  drawerTabStop,
} from '../src/components/map/lanternDrawer/drawerTabs.js';

/*
 * 10 Dec 2026, john: "Split the giant files bit by bit" and "make the tests
 * test behaviour". The lantern drawer's tab rules moved out of
 * LanternDetailsDrawer.jsx into drawerTabs.js, so they are called here
 * instead of matched as text.
 */

const labels = (tabs) => tabs.map((tab) => tab.label);
const ALL = drawerDetailTabs({
  historyContext: false,
  isNarrowDrawer: false,
  canSeeTelemetry: true,
});

test('the first tab is the timetable live and the timeline on Historical, shorter when narrow', () => {
  const tabs = (historyContext, isNarrowDrawer) =>
    labels(drawerDetailTabs({ historyContext, isNarrowDrawer, canSeeTelemetry: true }));
  assert.deepEqual(tabs(false, false), ['Active Timetable', 'History', 'Telemetry']);
  assert.deepEqual(tabs(false, true), ['Timetable', 'History', 'Telemetry']);
  assert.deepEqual(tabs(true, false), ['Status Timeline', 'History', 'Telemetry']);
  assert.deepEqual(tabs(true, true), ['Timeline', 'History', 'Telemetry']);
  assert.deepEqual(
    ALL.map((tab) => tab.id),
    [DETAIL_TAB_PRIMARY, DETAIL_TAB_HISTORY, DETAIL_TAB_TELEMETRY],
  );
});

test('out of service on a field report, the column shows only the report', () => {
  for (const activeDetailTab of [DETAIL_TAB_PRIMARY, DETAIL_TAB_HISTORY, DETAIL_TAB_TELEMETRY]) {
    assert.equal(
      drawerActiveTab({ activeDetailTab, canSeeTelemetry: true, fieldReportOnly: true }),
      DETAIL_TAB_FIELD_REPORT,
    );
  }
  assert.equal(
    drawerActiveTab({
      activeDetailTab: DETAIL_TAB_HISTORY,
      canSeeTelemetry: true,
      fieldReportOnly: false,
    }),
    DETAIL_TAB_HISTORY,
  );
});

test('with the field report open, the first tab keeps the row reachable from the keyboard', () => {
  assert.equal(drawerTabStop(ALL, DETAIL_TAB_FIELD_REPORT), DETAIL_TAB_PRIMARY);
  assert.equal(drawerTabStop(ALL, DETAIL_TAB_HISTORY), DETAIL_TAB_HISTORY);
});

test('the arrows wrap round the tabs, Home and End jump, other keys do nothing', () => {
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_PRIMARY, 'ArrowRight'), DETAIL_TAB_HISTORY);
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_TELEMETRY, 'ArrowRight'), DETAIL_TAB_PRIMARY);
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_PRIMARY, 'ArrowLeft'), DETAIL_TAB_TELEMETRY);
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_HISTORY, 'Home'), DETAIL_TAB_PRIMARY);
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_HISTORY, 'End'), DETAIL_TAB_TELEMETRY);
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_HISTORY, 'Enter'), null);
  // From the field report (no tab selected) the right arrow lands on the first tab.
  assert.equal(drawerTabForKey(ALL, DETAIL_TAB_FIELD_REPORT, 'ArrowRight'), DETAIL_TAB_PRIMARY);
});

test('the drawer takes its tabs, view and keys from drawerTabs.js', () => {
  const drawer = readFileSync(
    new URL('../src/components/map/LanternDetailsDrawer.jsx', import.meta.url),
    'utf8',
  );
  assert.match(drawer, /drawerDetailTabs\(\{ historyContext, isNarrowDrawer, canSeeTelemetry \}\)/);
  assert.match(
    drawer,
    /drawerActiveTab\(\{ activeDetailTab, canSeeTelemetry, fieldReportOnly \}\)/,
  );
  assert.match(drawer, /drawerTabForKey\(detailTabs, activeDetailTab, event\.key\)/);
  assert.match(drawer, /<DrawerTabBar\b/);
});
