import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

import { drawerAccess } from '../src/components/map/lanternDrawer/drawerTabs.js';

/*
 * User, 1 Dec 2026: the DBKL role can add a field report. The lantern
 * drawer's Field report tab offers the new-report form to anyone holding
 * fieldreports.create (the API grants it to DBKL, operators and managers) or
 * incidents.manage; closing, reviewing and hiding a report stay with
 * incidents.manage.
 */

const readSource = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('the drawer lets fieldreports.create add a report, and only manage the rest', () => {
  // Since 10 Dec 2026 the rule is in drawerTabs.js, called here directly.
  const access = (effective_permissions, status = 'active') =>
    drawerAccess({ status, effective_permissions });
  const rights = (user) => [user.canAddFieldReports, user.canManageFieldReports];
  assert.deepEqual(rights(access(['fieldreports.create'])), [true, false]);
  assert.deepEqual(rights(access(['incidents.manage'])), [true, true]);
  assert.deepEqual(rights(access(['*'])), [true, true]);
  assert.deepEqual(rights(access(['map.view'])), [false, false]);
  assert.deepEqual(rights(access(['fieldreports.create'], 'disabled')), [false, false]);
  // The drawer hands both rights to the Field report view unchanged.
  const panel = readSource('src/components/map/lanternDrawer/DrawerFieldReportPanel.jsx');
  assert.match(panel, /canManage=\{canManageFieldReports\}\s*canAdd=\{canAddFieldReports\}/);
  assert.match(
    readSource('src/components/map/LanternDetailsDrawer.jsx'),
    /canAddFieldReports=\{canAddFieldReports\}\s*canManageFieldReports=\{canManageFieldReports\}/,
  );
});

test('the Field report tab shows the new-report form on canAdd, management on canManage', () => {
  const panel = readSource('src/features/map/components/FieldReportPanel.jsx');
  assert.match(panel, /canAdd = canManage,/);
  assert.match(panel, /!openReport && !loadError && canAdd && \(/);
  assert.match(panel, /!openReport && !loadError && !canAdd && \(/);
  assert.match(panel, /needs an operator, manager or DBKL\s+account/);
  // Closing and reviewing the open report keep their own gate.
  assert.match(panel, /\{canManage && !closing && \(/);
  assert.match(panel, /\{canManage && showReview && \(/);
});
