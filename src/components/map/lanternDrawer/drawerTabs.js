/*
 * The lantern drawer's right-hand column: who may see and do what, which tabs
 * it offers, which view is open, and how the keys move between tabs. Plain
 * functions with no React, so test/drawer-tabs.test.js calls them directly.
 * The Lantern Details card on the left never changes with these tabs; only
 * the right-hand column does.
 */
import { hasPermission } from '../../../features/account/accountPermissions.js';

const DETAIL_TAB_PRIMARY = 'primary';
const DETAIL_TAB_HISTORY = 'history';
const DETAIL_TAB_TELEMETRY = 'telemetry';
// Not a tab any more: opened by the Field Report button on the card's header
// (user spec 2026-10-19), into the same right-hand column.
const DETAIL_TAB_FIELD_REPORT = 'field-report';

function drawerAccess(accountUser) {
  const canManageFieldReports = hasPermission(accountUser, 'incidents.manage');
  const isDbkl = accountUser?.role === 'dbkl';
  return {
    canManageFieldReports,
    // Adding a report (DBKL too since 1 Dec 2026); closing, reviewing or hiding
    // one stays with incidents.manage.
    canAddFieldReports: canManageFieldReports || hasPermission(accountUser, 'fieldreports.create'),
    // DBKL sees the card's four tiles and the incident only: the "Lantern
    // Details" header does not open the other details (user, 4 Nov).
    canOpenCardDetails: !isDbkl,
    // Nor the Telemetry tab, Live or Historical (user, 1 Dec 2026); every other
    // role, the administrator included, keeps it.
    canSeeTelemetry: !isDbkl,
  };
}

/*
 * The right-hand column's tabs. The first one is whatever this column showed
 * before it had tabs -- the Active Timetable live, the 24-hour timeline on
 * the Historical page -- and stays mounted when another tab is on top, so it
 * keeps holding the column's height: switching tabs never resizes the
 * drawer or moves the Lantern Details card.
 */
function drawerDetailTabs({ historyContext, isNarrowDrawer, canSeeTelemetry }) {
  return [
    {
      id: DETAIL_TAB_PRIMARY,
      label: historyContext
        ? isNarrowDrawer
          ? 'Timeline'
          : 'Status Timeline'
        : isNarrowDrawer
          ? 'Timetable'
          : 'Active Timetable',
    },
    { id: DETAIL_TAB_HISTORY, label: 'History' },
    ...(canSeeTelemetry ? [{ id: DETAIL_TAB_TELEMETRY, label: 'Telemetry' }] : []),
    // The Incidents tab moved to the Incident details drawer (user, 30 Nov
    // 2026), where it takes the place of the incident's own timeline.
  ];
}

// The view the column shows. Out of service on a field report, the report is
// all there is (fieldReportOnly). A Telemetry tab left selected (an earlier
// session, another account) falls back to the first tab for an account that
// is not shown it.
function drawerActiveTab({ activeDetailTab, canSeeTelemetry, fieldReportOnly }) {
  if (fieldReportOnly) return DETAIL_TAB_FIELD_REPORT;
  return !canSeeTelemetry && activeDetailTab === DETAIL_TAB_TELEMETRY
    ? DETAIL_TAB_PRIMARY
    : activeDetailTab;
}

// With the field report open no tab is selected; the first one keeps the tab
// row reachable from the keyboard.
function drawerTabStop(tabs, activeDetailTab) {
  return tabs.some((tab) => tab.id === activeDetailTab) ? activeDetailTab : DETAIL_TAB_PRIMARY;
}

// The tab a key moves to (arrows wrap around; Home and End jump), or null for
// any other key.
function drawerTabForKey(tabs, activeDetailTab, key) {
  const index = tabs.findIndex((tab) => tab.id === activeDetailTab);
  const nextIndex = {
    ArrowRight: (index + 1) % tabs.length,
    ArrowLeft: (index - 1 + tabs.length) % tabs.length,
    Home: 0,
    End: tabs.length - 1,
  }[key];
  return nextIndex === undefined ? null : tabs[nextIndex].id;
}

export {
  DETAIL_TAB_FIELD_REPORT,
  DETAIL_TAB_HISTORY,
  DETAIL_TAB_PRIMARY,
  DETAIL_TAB_TELEMETRY,
  drawerAccess,
  drawerActiveTab,
  drawerDetailTabs,
  drawerTabForKey,
  drawerTabStop,
};
