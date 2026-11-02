/* eslint-disable react/prop-types */
import { memo } from 'react';
import { Landmark } from 'lucide-react';
import { PanelListRow, StatusDot } from './MapPanelPrimitives';

// One area row in a WHERE list, shared by the live and historical navigators
// and drawn with the same primitive the incident navigator uses. `trailing` is
// whatever count the caller wants on the right.
function ParliamentListRow({
  parliament,
  isActive,
  issues = 0,
  meta = null,
  onSelect,
  onPrefetch,
  // The counts are unknown, not zero: a phrase saying why ("Loading
  // lantern count…", "Lantern count unavailable"), or false.
  countsUnavailable = false,
  // The "N lanterns · N issues" line under the name; still in the tooltip.
  showCountLine = true,
  // Share the list's height equally with the other rows (PanelListRow `fill`).
  fill = false,
}) {
  const lanternCount = parliament.nodeCount || parliament.operationalStats?.total || 0;
  const countText = countsUnavailable
    ? String(countsUnavailable)
    : `${lanternCount.toLocaleString()} lanterns${issues > 0 ? ` · ${issues} ${issues === 1 ? 'issue' : 'issues'}` : ''}`;

  return (
    <PanelListRow
      isActive={isActive}
      onSelect={onSelect}
      onPrefetch={onPrefetch}
      label={`${parliament.name}${isActive ? ', selected' : ''}`}
      hint={
        countsUnavailable
          ? `${parliament.name} — ${String(countsUnavailable).toLowerCase()}`
          : `${parliament.name} — ${lanternCount.toLocaleString()} lanterns${issues > 0 ? `, ${issues} ${issues === 1 ? 'issue' : 'issues'}` : ''}`
      }
      lead={
        <span
          className={`relative flex shrink-0 items-center justify-center ${fill ? 'h-5 w-5' : 'h-4 w-4'}`}
        >
          <Landmark className={`${fill ? 'h-5 w-5' : 'h-4 w-4'} text-sky-500 dark:text-sky-400`} />
          {issues > 0 && !countsUnavailable && (
            <StatusDot className="absolute -right-1 -top-1 h-1.5 w-1.5 bg-rose-500 ring-2 ring-white dark:ring-slate-950" />
          )}
        </span>
      }
      title={parliament.name}
      subtitle={showCountLine ? countText : null}
      trailing={meta}
      fill={fill}
    />
  );
}

export default memo(ParliamentListRow);
