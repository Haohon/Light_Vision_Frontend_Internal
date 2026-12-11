import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import {
  DETAIL_TAB_HISTORY,
  DETAIL_TAB_PRIMARY,
  DETAIL_TAB_TELEMETRY,
  drawerAccess,
  drawerActiveTab,
  drawerDetailTabs,
} from '../src/components/map/lanternDrawer/drawerTabs.js';

/*
 * User, 1 Dec 2026: the DBKL role is not shown the lantern drawer's Telemetry
 * tab, on the Live map or the Historical one (the same drawer); every other
 * role, the administrator included, still is.
 * Since 10 Dec 2026 the rules live in drawerTabs.js and are called directly.
 */

const tabsFor = (role, historyContext = false) =>
  drawerDetailTabs({
    historyContext,
    isNarrowDrawer: false,
    canSeeTelemetry: drawerAccess({ role }).canSeeTelemetry,
  }).map((tab) => tab.id);

test('only the DBKL role loses the Telemetry tab', () => {
  for (const historyContext of [false, true]) {
    assert.deepEqual(tabsFor('dbkl', historyContext), [DETAIL_TAB_PRIMARY, DETAIL_TAB_HISTORY]);
    for (const role of ['admin', 'manager', 'operator', 'viewer']) {
      assert.deepEqual(tabsFor(role, historyContext), [
        DETAIL_TAB_PRIMARY,
        DETAIL_TAB_HISTORY,
        DETAIL_TAB_TELEMETRY,
      ]);
    }
  }
  assert.equal(drawerAccess(null).canSeeTelemetry, true);
});

test('a Telemetry tab left selected falls back to the first tab for DBKL', () => {
  const shown = (canSeeTelemetry) =>
    drawerActiveTab({
      activeDetailTab: DETAIL_TAB_TELEMETRY,
      canSeeTelemetry,
      fieldReportOnly: false,
    });
  assert.equal(shown(false), DETAIL_TAB_PRIMARY);
  assert.equal(shown(true), DETAIL_TAB_TELEMETRY);
  // The panel itself is drawn only for the tab actually shown.
  const drawer = readFileSync(
    new URL('../src/components/map/LanternDetailsDrawer.jsx', import.meta.url),
    'utf8',
  );
  assert.match(drawer, /\{activeTab === DETAIL_TAB_TELEMETRY && \(/);
});
