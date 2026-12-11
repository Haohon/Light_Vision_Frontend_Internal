/* eslint-disable react/prop-types */
import FieldReportPanel from '../../../features/map/components/FieldReportPanel';
import { DetailPanelHeader, DrawerErrorBoundary } from './drawerParts';
import { DETAIL_TAB_FIELD_REPORT } from './drawerTabs';

/*
 * The Field Report view of the right-hand column, opened by the Field Report
 * button on the card's header. Moved verbatim out of LanternDetailsDrawer.jsx
 * (10 Dec 2026, john: "Split the giant files bit by bit"); every value it
 * reads is a prop of the same name.
 */
export default function DrawerFieldReportPanel({
  activeDetailTab,
  canAddFieldReports,
  canManageFieldReports,
  detailPanelDomId,
  fieldReportButtonId,
  fieldReportOnly,
  fieldReports,
  fieldReportsQuery,
  incidentIdentities,
  lastSeenTimeMs,
  onFieldReportsChanged,
  selectedNode,
  selectedNodeKey,
}) {
  return (
    <div
      id={detailPanelDomId(DETAIL_TAB_FIELD_REPORT)}
      role="region"
      aria-labelledby={fieldReportButtonId}
      className="absolute inset-0 flex min-h-0 min-w-0 flex-col"
    >
      <DrawerErrorBoundary
        resetKey={`${selectedNodeKey}:${activeDetailTab}`}
        message="Unable to show the field reports for this lantern."
      >
        {!fieldReportOnly && (
          <DetailPanelHeader
            title="Field Report"
            subtitle="Problems the field team found on site"
          />
        )}
        <FieldReportPanel
          node={selectedNode}
          reports={fieldReports}
          isLoading={fieldReportsQuery.isLoading}
          loadError={fieldReportsQuery.isError ? fieldReportsQuery.error : null}
          canManage={canManageFieldReports}
          canAdd={canAddFieldReports}
          onChanged={onFieldReportsChanged}
          identities={incidentIdentities}
          lastReadingMs={Number.isFinite(lastSeenTimeMs) ? lastSeenTimeMs : null}
        />
      </DrawerErrorBoundary>
    </div>
  );
}
